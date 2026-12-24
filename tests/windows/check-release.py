"""Check the exact Windows payload produced by the release builder without starting the workbench."""
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import windows_msi as msi


def check(out, version):
    msi.stable_version(version)
    payload = out / "payload"
    hashes = json.loads((out / "payload.json").read_bytes())
    assert msi.audit(payload, set(hashes)) == hashes
    assert (out / msi.FILENAME).read_bytes()[:8] == bytes.fromhex("D0CF11E0A1B11AE1")
    host = payload / "Klync.exe"
    assert msi.STABLE_PUBLIC_KEY.encode() in (payload / "Klync.dll").read_bytes()
    assert "Klync/" + version in json.loads((payload / "Klync.deps.json").read_bytes())["libraries"]
    command = [host, "--backup-crypto"]
    prefix = secrets.token_bytes(32) + b"KLYNCB1\n" + secrets.token_bytes(16)
    message = b"synthetic release check"
    encrypted = subprocess.check_output([*command, "seal"], input=prefix + message, timeout=30)
    assert subprocess.check_output([*command, "open"], input=prefix + encrypted, timeout=30) == message
    (out / "synthetic").mkdir()
    probe = subprocess.run([payload / "runtime/python.exe", "-I", "-B", "-X", "utf8",
                            payload / "Resources/backend/market_request.py", "--daemon"],
                           input=b'{"id":1,"req":{"op":"desktop_ready"}}\n',
                           env=dict(os.environ, KLYNC_WINDOWS_ROOT=str(out / "synthetic")),
                           capture_output=True, timeout=45, check=True)
    assert json.loads(probe.stdout.splitlines()[0])["res"]["ready"] is True
    print("PASS Windows MSI, application version, update key, WinExe round trip and embedded worker",
          version, len(hashes), msi.digest(out / msi.FILENAME))


if __name__ == "__main__":
    check(Path(sys.argv[1]).resolve(), sys.argv[2])
