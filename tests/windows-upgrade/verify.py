"""Disposable Windows runner only. Exercise published binaries without opening a user's workbench."""
import hashlib
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import tempfile


def run(*args, **options):
    return subprocess.run(args, check=True, timeout=360, **options)


def install(package, digest):
    if hashlib.sha256(package.read_bytes()).hexdigest() != digest:
        raise ValueError("Unexpected MSI digest")
    run("msiexec.exe", "/package", package, "/qn", "/norestart")


def probe(root, version, current, digest, scratch):
    installed = root / version
    host = installed / "Klync.exe"
    # Exercise the installed WinExe on synthetic data only, including after the upgrade.
    prefix = secrets.token_bytes(32) + b"KLYNCB1\n" + secrets.token_bytes(16)
    plain = b"upgrade check"
    sealed = run(host, "--backup-crypto", "seal", input=prefix + plain, stdout=subprocess.PIPE).stdout
    if run(host, "--backup-crypto", "open", input=prefix + sealed, stdout=subprocess.PIPE).stdout != plain:
        raise ValueError("Installed executable failed its round trip")
    # Keep the probe outside the installation so Windows Installer can remove the prior version.
    out = scratch / version
    run("dotnet", "build", Path(__file__).with_name("Probe.csproj"), "-o", out,
        "-p:Installed=" + str(installed), "-p:NuGetAudit=false", "-p:UseSharedCompilation=false",
        "-p:ArtifactsPath=" + str(scratch / ("obj-" + version)))
    for name in ("Klync.exe", "Klync.dll", "Klync.Core.dll", "Klync.deps.json", "Klync.runtimeconfig.json"):
        shutil.copyfile(installed / name, out / name)
    shutil.copytree(installed / "dotnet", out / "dotnet")
    run("dotnet", out / "Klync.DesktopChecks.dll", version, current, digest, host, cwd=scratch)


def main():
    if os.name != "nt" or os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted":
        raise RuntimeError("Run only on an ephemeral GitHub-hosted Windows machine")
    old, new, before, after = (os.environ[k] for k in ("PREVIOUS", "CURRENT", "OLD_SHA", "NEW_SHA"))
    if not all(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", v) for v in (old, new)) or not all(
            re.fullmatch(r"[0-9a-f]{64}", v) for v in (before, after)):
        raise ValueError("Invalid release arguments")
    home = Path(os.environ["LOCALAPPDATA"])
    root = home / "Programs/Klync"
    if root.exists() or (home / "Klync").exists() or tuple(map(int, old.split("."))) >= tuple(map(int, new.split("."))):
        raise ValueError("Expected a clean runner and an increasing version")
    with tempfile.TemporaryDirectory() as tmp:
        scratch = Path(tmp)
        package = scratch / "previous.msi"
        run("curl.exe", "--proto", "=https", "--proto-redir", "=https", "-fsSL", "--retry", "3",
            f"https://github.com/Kimura-X/Klync/releases/download/windows-v{old}/Klync-Windows-x64.msi",
            "-o", package)
        install(package, before)
        probe(root, old, new, after, scratch)
        staged, target = map(Path, (scratch / "stage.txt").read_text(encoding="utf-8").splitlines())
        if target != root / new / "Klync.exe" or staged.parent.parent != home / "Klync/Updates":
            raise ValueError("Unexpected staging or restart location")
        install(staged, after)
        if (root / old / "Klync.exe").exists() or not target.is_file():
            raise ValueError("Windows Installer did not switch versions")
        if old in ("1.0.0", "1.0.1", "1.1.0") and new == "1.1.1":
            import uuid
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Kimura-X\Klync\Components",
                                0, winreg.KEY_READ | winreg.KEY_WOW64_64KEY) as key:
                previous, _ = winreg.QueryValueEx(key, "UpgradeFrom." + new)
            if uuid.UUID(previous) != uuid.uuid5(uuid.UUID("f0322a1b-49d7-4501-a44f-33bfe01c5051"), old):
                raise ValueError("Upgrade did not record the previous product")
            print("PASS installed upgrade announcement origin", old)
        probe(root, new, new, after, scratch)
        print("PASS per-user MSI upgrade, restart path and installed WinExe", old, "->", new)


if __name__ == "__main__":
    main()
