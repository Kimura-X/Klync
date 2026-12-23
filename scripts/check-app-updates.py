"""Run against a --preview-update build. Never launch the real workbench or install anything."""
from pathlib import Path
import plistlib
import subprocess as sp
import tempfile
from urllib.parse import urlsplit
import uuid
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "work/client/staged/Klync.app"


def info(app):
    return plistlib.loads((app / "Contents/Info.plist").read_bytes())


def run_probe(app, expected):
    with tempfile.TemporaryDirectory() as tmp:
        clone = Path(tmp) / "Probe.app"
        sp.run(["ditto", app, clone], check=True)
        contents = clone / "Contents"
        config = info(clone)
        endpoint = urlsplit(config["SUFeedURL"])
        assert config["KlyncUpdatePreview"] and endpoint.hostname == "127.0.0.1" and endpoint.port
        assert config["SUVerifyUpdateBeforeExtraction"] and config["SURequireSignedFeed"]
        assert config["SUScheduledCheckInterval"] == 43200 and config["SUEnableAutomaticChecks"]
        assert not config["SUAutomaticallyUpdate"] and not config["SUAllowsAutomaticUpdates"]
        config["CFBundleIdentifier"] = "local.klync.updateprobe." + uuid.uuid4().hex
        config["SUEnableAutomaticChecks"] = False
        (contents / "Info.plist").write_bytes(plistlib.dumps(config))
        exe = contents / "MacOS/Klync"
        exe.unlink()
        sp.run(["xcrun", "clang", "-Os", "-fobjc-arc", "-mmacosx-version-min=13.0",
                "-framework", "AppKit", "-F" + str(contents / "Frameworks"), "-framework", "Sparkle",
                "-Wl,-rpath,@executable_path/../Frameworks", ROOT / "scripts/update-probe.m", "-o", exe], check=True)
        sp.run(["codesign", "--force", "--sign", "-", "--timestamp=none", clone], check=True)
        data = contents / "Resources/UpdatePreview"
        with sp.Popen(["/usr/bin/python3", "-I", "-B", data / "serve.py", str(endpoint.port)],
                      stdin=sp.PIPE, stdout=sp.PIPE) as server:
            assert server.stdout.readline().strip() == b"ready"

            def check(code):
                result = sp.run([exe], env={"HOME": tmp, "CFFIXED_USER_HOME": tmp,
                                "PATH": "/usr/bin:/bin", "NO_PROXY": "127.0.0.1"},
                                capture_output=True, timeout=15)
                assert result.returncode == code, result.stderr
                if code == 11:
                    assert b"3002" in result.stderr, result.stderr
                if code == 0:
                    assert expected.encode() in result.stdout

            check(0 if expected else 10)
            xml = data / "appcast.xml"
            xml.write_bytes(xml.read_bytes().replace(b"Klync", b"Klynd"))
            check(11)


def main():
    with tempfile.TemporaryDirectory() as tmp:
        data = APP / "Contents/Resources/UpdatePreview"
        package = data / "Klync-macOS-arm64.zip"
        xml = ET.parse(data / "appcast.xml")
        entry = xml.find("channel/item/enclosure")
        assert entry.attrib["url"] == info(APP)["SUFeedURL"].replace("appcast.xml", package.name)
        assert int(entry.attrib["length"]) == package.stat().st_size
        signature = entry.attrib["{http://www.andymatuschak.org/xml-namespaces/sparkle}edSignature"]
        verify = """import CryptoKit
import Foundation
let bytes = try Data(contentsOf:URL(fileURLWithPath:CommandLine.arguments[1]))
let pk = try Curve25519.Signing.PublicKey(rawRepresentation:Data(base64Encoded:CommandLine.arguments[2])!)
let signature = Data(base64Encoded:CommandLine.arguments[3])!
guard pk.isValidSignature(signature, for:bytes), !pk.isValidSignature(signature, for:bytes.dropLast()) else {exit(3)}
"""
        sp.run(["xcrun", "swift", "-module-cache-path", str(ROOT / "work/client/module-cache/swift"),
                "-e", verify, str(package), info(APP)["SUPublicEDKey"], signature], check=True)
        sp.run(["ditto", "-x", "-k", package, tmp], check=True)
        new = Path(tmp) / "Klync.app"
        for build in (APP, new):
            sp.run(["codesign", "--verify", "--deep", "--strict", build], check=True)
        for key in ("CFBundleIdentifier", "CFBundleShortVersionString", "SUPublicEDKey", "SUFeedURL"):
            assert info(APP)[key] == info(new)[key]
        run_probe(APP, info(new)["CFBundleVersion"])
        run_probe(new, None)
        print("PASS Sparkle preview, no update on target, tampered feed and ZIP rejection, both app signatures")


if __name__ == "__main__":
    main()
