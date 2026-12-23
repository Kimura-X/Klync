"""Embed the pinned Sparkle distribution and build signed stable or offline test feeds."""
from pathlib import Path
import base64
import hashlib
import os
import plistlib
import pwd
import shutil
import socket
import subprocess as sp
import tempfile
import xml.etree.ElementTree as ET

HERE = Path(__file__).resolve().parent
CACHE = HERE / "module-cache"
URL = "https://github.com/sparkle-project/Sparkle/releases/download/2.10.1/Sparkle-for-Swift-Package-Manager.zip"
SHA256 = "4c2e48a3e50ebcc2c88a58a4c7264a1a99c3c31857ce754357afb9cdb323022a"
RELEASES = "https://github.com/Kimura-X/Klync/releases"
ACCOUNT = "Klync-macOS-stable"
ARCHIVE = "Klync-macOS-arm64.zip"
NS = "http://www.andymatuschak.org/xml-namespaces/sparkle"
ET.register_namespace("sparkle", NS)


def framework():
    import re
    CACHE.mkdir(exist_ok=True)
    artifact = CACHE / "Sparkle-2.10.1.zip"
    if not artifact.exists():
        # Offline regression suites use a temporary HOME. Read only this exact public SwiftPM artifact.
        swiftpm = Path(pwd.getpwuid(os.getuid()).pw_dir) / "Library/Caches/org.swift.swiftpm/artifacts"
        cached = swiftpm / re.sub('[^a-zA-Z0-9]', '_', URL)
        with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
            part = Path(tmp) / "download"
            if cached.is_file():
                shutil.copyfile(cached, part)
            else:
                sp.run(["curl", "-fsSL", "--proto", "=https", "--proto-redir", "=https", "--max-time", "90",
                        "-o", str(part), URL], check=True)
            part.replace(artifact)
    if hashlib.sha256(artifact.read_bytes()).hexdigest() != SHA256:
        raise ValueError("Invalid Sparkle 2.10.1 artifact checksum")
    sdk = CACHE / "SparkleSDK"
    if sdk.exists():
        shutil.rmtree(sdk)
    sp.run(["ditto", "-x", "-k", str(artifact), str(sdk)], check=True)
    return sdk


def embed(contents):
    sdk = framework()
    frameworks = contents / "Frameworks"
    frameworks.mkdir(exist_ok=True)
    bundled = frameworks / "Sparkle.framework"
    if bundled.exists():
        shutil.rmtree(bundled)
    shutil.copytree(sdk / "Sparkle.xcframework/macos-arm64_x86_64/Sparkle.framework", bundled, symlinks=True)
    sp.run(["codesign", "--verify", "--deep", "--strict", str(bundled)], check=True)
    shutil.copyfile(sdk / "LICENSE", contents / "Resources/licenses/Sparkle-LICENSE")
    return sdk / "bin"


def public_key(tools):
    # Read only. Generating or replacing a stable signing identity is never a side effect of building.
    key = sp.check_output([str(tools / "generate_keys"), "--account", ACCOUNT, "-p"]).decode().strip()
    if len(base64.b64decode(key, validate=True)) != 32:
        raise ValueError("Missing Klync signing public key")
    return key


def configure(info, key, url):
    info.update(SUFeedURL=url, SUPublicEDKey=key, SUEnableAutomaticChecks=True,
                SUScheduledCheckInterval=43200, SUAutomaticallyUpdate=False, SUAllowsAutomaticUpdates=False,
                SUVerifyUpdateBeforeExtraction=True, SURequireSignedFeed=True, SUSendProfileInfo=False,
                SUShowReleaseNotes=True, SUAllowsKeyRotationBeforeExtraction=False)


def sign_app(app):
    sp.run(["codesign", "--force", "--sign", "-", "--timestamp=none", str(app)], check=True)
    sp.run(["codesign", "--verify", "--deep", "--strict", str(app)], check=True)


def feed(tools, folder, info, prefix, notes, seed=None):
    # Explicit, single full archive per stable release. Never sign the previous dist/ contents.
    cmd = [str(tools / "sign_update")] + (["--account", ACCOUNT] if seed is None else ["--ed-key-file", "-"])
    def invoke(*args):
        return sp.check_output([*cmd, *map(str, args)], input=seed).decode().strip()
    archive = folder / ARCHIVE
    rss = ET.Element("rss", version="2.0")
    channel = ET.SubElement(rss, "channel")
    ET.SubElement(channel, "title").text = "Klync"
    if archive.exists():
        signature = invoke("-p", archive)
        invoke("--verify", archive, signature)
        item = ET.SubElement(channel, "item")
        ET.SubElement(item, "title").text = "Klync " + info["CFBundleShortVersionString"]
        ET.SubElement(item, f"{{{NS}}}version").text = info["CFBundleVersion"]
        ET.SubElement(item, f"{{{NS}}}shortVersionString").text = info["CFBundleShortVersionString"]
        ET.SubElement(item, f"{{{NS}}}minimumSystemVersion").text = info["LSMinimumSystemVersion"]
        ET.SubElement(item, "description", {f"{{{NS}}}format": "plain-text"}).text = notes
        ET.SubElement(item, "enclosure", {"url": prefix + ARCHIVE, "length": str(archive.stat().st_size),
                      "type": "application/octet-stream", f"{{{NS}}}edSignature": signature})
    elif seed is None:
        raise ValueError("Missing release ZIP")
    xml = folder / "appcast.xml"
    ET.ElementTree(rss).write(xml, encoding="utf-8", xml_declaration=True)
    invoke(xml)
    invoke("--verify", xml)


def preview(app, tools, info):
    """Create a second, ad-hoc signed local build. Its one-use signing seed stays in memory."""
    script = """import CryptoKit
import Foundation
let key = Curve25519.Signing.PrivateKey()
print(key.rawRepresentation.base64EncodedString())
print(key.publicKey.rawRepresentation.base64EncodedString())
"""
    seed, key = sp.check_output(["xcrun", "swift", "-module-cache-path", str(CACHE / "swift"), "-e", script]).splitlines()
    with socket.socket() as port:
        port.bind(("127.0.0.1", 0))
        prefix = "http://127.0.0.1:%d/" % port.getsockname()[1]
    configure(info, key.decode(), prefix + "appcast.xml")
    info["KlyncUpdatePreview"] = True
    contents = app / "Contents"
    data = contents / "Resources/UpdatePreview"
    data.mkdir()
    shutil.copyfile(HERE / "preview_feed.py", data / "serve.py")
    current = contents / "Info.plist"
    new = dict(info, CFBundleVersion=info["CFBundleVersion"] + ".1")
    # The second build has a signed empty channel, with no nested archive.
    current.write_bytes(plistlib.dumps(new))
    feed(tools, data, new, prefix, "", seed)
    sign_app(app)
    with tempfile.TemporaryDirectory() as tmp:
        archive = Path(tmp) / ARCHIVE
        sp.run(["ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", str(app), str(archive)], check=True)
        shutil.move(str(archive), data / ARCHIVE)
    current.write_bytes(plistlib.dumps(info))
    feed(tools, data, new, prefix, "仅供本机测试。此更新将安装相同功能的测试构建 " + new["CFBundleVersion"] +
         "，并重新启动 Klync。版本号和本地工作区保持不变。", seed)
    sign_app(app)


def release_feed(app, dist, notes):
    info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
    tools = CACHE / "SparkleSDK/bin"
    if info.get("KlyncUpdatePreview") or info.get("SUPublicEDKey") != public_key(tools):
        raise ValueError("Refusing to sign a development build")
    feed(tools, dist, info, RELEASES + "/download/v" + info["CFBundleShortVersionString"] + "/", notes)


if __name__ == "__main__":
    import sys
    release_feed(HERE / "staged/Klync.app", HERE.parents[1] / "dist", Path(sys.argv[1]).read_text().strip())
