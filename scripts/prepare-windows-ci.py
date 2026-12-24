"""Prepare pinned vendor inputs for the ephemeral GitHub-hosted Windows builder."""
import json
import os
from pathlib import Path
import subprocess
import sys
from urllib.parse import urlsplit
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
from windows_msi import PINS, SDK, WEBVIEW, inputs


def fetch(url, dest):
    print("Downloading", dest.name, flush=True)
    subprocess.run(["curl.exe", "--fail", "--silent", "--show-error", "--location",
                    "--proto", "=https", "--proto-redir", "=https", "--retry", "3",
                    "--max-time", "360", "--output", str(dest), url], check=True)


def prepare(directory):
    if sys.platform != "win32" or os.getenv("GITHUB_ACTIONS") != "true":
        raise RuntimeError("Use the Windows packaging workflow")
    files, nuget = directory / "inputs", directory / "nuget"
    directory.mkdir()
    files.mkdir()
    nuget.mkdir()
    tz, digest = PINS["tz"]
    tz_version = tz.split("-")[1]
    meta = directory / "tzdata.json"
    fetch(f"https://pypi.org/pypi/tzdata/{tz_version}/json", meta)
    url, = [x["url"] for x in json.loads(meta.read_bytes())["urls"]
            if x["filename"] == tz and x["digests"]["sha256"] == digest
            and urlsplit(x["url"]).hostname == "files.pythonhosted.org"]
    fetch(url, files / tz)
    sdk, python, wix = (PINS[k][0] for k in ("sdk", "python", "wix"))
    fetch(f"https://www.python.org/ftp/python/{python.split('-')[1]}/{python}", files / python)
    feed = "https://api.nuget.org/v3-flatcontainer"
    fetch(f"{feed}/wix/{wix[4:-6]}/{wix}", files / wix)
    webview = f"microsoft.web.webview2.{WEBVIEW}.nupkg"
    # The checked-in packages.lock.json pins the WebView2 NuGet content hash.
    fetch(f"{feed}/microsoft.web.webview2/{WEBVIEW}/{webview}", nuget / webview)
    fetch(f"https://builds.dotnet.microsoft.com/dotnet/Sdk/{SDK}/{sdk}", files / sdk)
    verified = inputs(files)
    with zipfile.ZipFile(verified["sdk"]) as sdk_zip:
        sdk_zip.extractall(directory / "sdk")


if __name__ == "__main__":
    prepare(Path(sys.argv[1]).resolve())
