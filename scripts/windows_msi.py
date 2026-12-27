"""Build a Klync x64 MSI from pinned offline inputs on Windows.

See docs/windows-msi.md. This tool neither signs, installs nor publishes.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import uuid
import xml.etree.ElementTree as ET
import zipfile

ROOT = Path(__file__).resolve().parents[1]
UI_SOURCE = Path(__file__).with_name("windows_installer_ui.wxs")
COMPONENTS = r"Software\Kimura-X\Klync\Components"
SDK = "10.0.405"
RUNTIME = "10.0.16"
WEBVIEW = "1.0.4402.50"
PROVIDER = r"Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
UPGRADE = uuid.UUID("f0322a1b-49d7-4501-a44f-33bfe01c5051")
# Digests of original vendor archives. Do not harvest DLLs from a user's environment.
PINS = {
    "sdk": ("dotnet-sdk-10.0.405-win-x64.zip",
            "0f6f74b00a3a610520f722ae54ef00fdd5039df797eae23f42ed705a0d7d1567"
            "59ca4aedbf888f5039d60d75e9a547e330e03e3f73a567a06c519fb09237c282"),
    "python": ("python-3.14.11-embed-amd64.zip",
               "52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964"),
    "tz": ("tzdata-2026.6-py2.py3-none-any.whl",
           "0a10eec6e13ef16b627fabed9a5f2ba61a62b1c67f327305f4e7e412a70b4aec"),
    "wix": ("wix.5.0.2.nupkg",
            "f30ef0c74e2a986126539c5780be93ac24e8136eaf723b1937b26272703ae173"),
}
HOST = ("Klync.exe", "Klync.dll", "Klync.Core.dll", "Klync.deps.json", "Klync.runtimeconfig.json",
        "WebView2Loader.dll", "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.Wpf.dll",
        "Microsoft.Web.WebView2.WinForms.dll")
FILENAME = "Klync-Windows-x64.msi"
# Public SubjectPublicKeyInfo only. The release signer keeps the private key offline.
STABLE_PUBLIC_KEY = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEJFgiPG5IRwQg1K/AFmWggJc/KWApSQ1rfZMnfsAYnb9yhFe5zYgZdIRw8qJYL7dJWzyx98NrnwvyzgQzo1Merw=="


def digest(path, algorithm="sha256"):
    result = hashlib.new(algorithm)
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            result.update(block)
    return result.hexdigest()


def inputs(directory):
    files = {}
    for key, (name, pin) in PINS.items():
        path = directory / name
        if digest(path, "sha512" if len(pin) == 128 else "sha256") != pin:
            raise ValueError("Wrong input digest: " + name)
        files[key] = path
    return files


def local_version(version):
    if not re.fullmatch(r"0\.1\.[1-9][0-9]{0,4}", version) or int(version.split(".")[-1]) > 65535:
        raise ValueError("Use a unique local 0.1.N candidate, 1 <= N <= 65535")
    return version


def stable_version(version):
    if not re.fullmatch(r"[1-9][0-9]{0,2}\.(?:0|[1-9][0-9]{0,2})\.(?:0|[1-9][0-9]{0,4})", version):
        raise ValueError("Expected a stable three-component MSI version")
    major, minor, patch = map(int, version.split("."))
    if major > 255 or minor > 255 or patch > 65535:
        raise ValueError("Version exceeds Windows Installer limits")
    return version


def package_properties(version, *, stable=False):
    if stable:
        return ["-p:Version=" + stable_version(version), "-p:KlyncUpdatePublicKey=" + STABLE_PUBLIC_KEY]
    return ["-p:KlyncUpdatePublicKey=", "-p:KlyncLocalPackage=" + local_version(version)]


def files_below(folder):
    return sorted((p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file()), key=str.casefold)


def audit(folder, expected):
    names = files_below(folder)
    if set(names) != expected or len(names) != len(set(n.casefold() for n in names)):
        raise ValueError("Unexpected, missing or colliding payload files")
    for name in names:
        path = folder / name
        if (path.suffix.lower() in {".pdb", ".pem", ".key", ".pfx", ".pyc", ".klyncbackup", ".db", ".sqlite"}
                or "testupdates" in name.lower().split("/")
                or path.name.lower() in {"workspace.json", "windows-update.json", ".env", "desktop-updates.json"}
                or path.resolve() != path.absolute() or path.is_symlink()):
            raise ValueError("Forbidden content: " + name)
    return {n: digest(folder / n) for n in names}


def identifier(prefix, rel):
    return prefix + hashlib.sha256(rel.casefold().encode("utf-8")).hexdigest()[:24]


def author(payload, version, *, stable=False):
    """Generate relative sources. Only MSI-owned files and empty private folders are removed."""
    (stable_version if stable else local_version)(version)
    wix = ET.Element("Wix", xmlns="http://wixtoolset.org/schemas/v4/wxs")
    add = ET.SubElement
    package = add(wix, "Package", Name="Klync", Manufacturer="Kimura-X", Scope="perUser",
                  Language="2052", Codepage="936", InstallerVersion="500", Compressed="yes",
                  Version=version, UpgradeCode=str(UPGRADE), ProductCode=str(uuid.uuid5(UPGRADE, version)))
    description = "Klync Windows x64" if stable else "Klync Windows x64 local candidate"
    add(package, "SummaryInformation", Description=description, Manufacturer="Kimura-X")
    # Keep the old registration intact if the new files cannot be installed.
    # Do not reuse even one old payload path. On a non-elevated machine
    # rollback itself may fail to copy files back from Config.Msi (error 1310).
    add(package, "MajorUpgrade", Schedule="afterInstallExecute",
        DowngradeErrorMessage="已安装新版 Klync。请先退出程序，并使用相同或更高版本的安装包。")
    add(package, "MediaTemplate", EmbedCab="yes", CompressionLevel="medium")
    add(package, "Property", Id="ARPNOMODIFY", Value="1")
    add(package, "Property", Id="ARPPRODUCTICON", Value="Klync.ico")
    add(package, "Icon", Id="Klync.ico", SourceFile=r"payload\Klync.exe")
    add(package, "UIRef", Id="KlyncInstaller")
    for scope in ("HKLM", "HKCU"):
        prop = add(package, "Property", Id="WEBVIEW_" + scope)
        add(prop, "RegistrySearch", Id="Edge" + scope, Root=scope, Key=PROVIDER,
            Name="pv", Type="raw", Bitness="always32")
    add(package, "Launch",
        Condition='Installed OR ((WEBVIEW_HKLM AND WEBVIEW_HKLM <> "0.0.0.0") OR '
                  '(WEBVIEW_HKCU AND WEBVIEW_HKCU <> "0.0.0.0"))',
        Message="需要 Microsoft Edge WebView2 运行时。请先安装或修复运行时，再安装 Klync。")
    prop = add(package, "Property", Id="OS_BUILD")
    add(prop, "RegistrySearch", Id="GetBuild", Root="HKLM", Key=r"SOFTWARE\Microsoft\Windows NT\CurrentVersion",
        Name="CurrentBuildNumber", Type="raw", Bitness="always64")
    add(package, "Launch", Condition="Installed OR (VersionNT64 AND OS_BUILD >= 22000)",
        Message="Klync 需要 Windows 11 x64。")
    local = add(package, "StandardDirectory", Id="LocalAppDataFolder")
    programs = add(local, "Directory", Id="UserPrograms", Name="Programs")
    install = add(programs, "Directory", Id="INSTALLFOLDER", Name="Klync")
    app = add(install, "Directory", Id="AppVersionDir", Name=version)
    menu = add(package, "StandardDirectory", Id="ProgramMenuFolder")
    feature = add(package, "Feature", Id="Application", Title="Klync", Level="1")
    directories = {Path("."): app}

    def component(parent, rel, *, marker_type="integer"):
        key = identifier("C", rel)
        c = add(parent, "Component", Id=key, Guid=str(uuid.uuid5(UPGRADE, "component/" + rel.casefold())),
                Bitness="always64")
        add(c, "RegistryValue", Root="HKCU", Key=COMPONENTS,
            Name=key, Value="1", Type=marker_type, KeyPath="yes")
        add(feature, "ComponentRef", Id=key)
        return c

    def dir_node(d):
        if d not in directories:
            directories[d] = add(dir_node(d.parent), "Directory", Id=identifier("D", d.as_posix()), Name=d.name)
        return directories[d]

    grouped = {}
    for name in files_below(payload):
        grouped.setdefault(Path(name).parent, []).append(name)
    if "Klync.exe" not in grouped.get(Path("."), ()):
        raise ValueError("Missing application entry point")
    root_component = component(app, "build/" + version + "/.")
    if stable:
        # Legacy installs did not record their version. Retain only the related
        # product code found by MajorUpgrade, removed with this version's files.
        add(root_component, "RegistryValue", Root="HKCU", Key=COMPONENTS,
            Name="UpgradeFrom." + version, Type="string", Value="[WIX_UPGRADE_DETECTED]")
    for d, names in grouped.items():
        c = root_component if d == Path(".") else component(dir_node(d), "build/" + version + "/" + d.as_posix())
        for name in names:
            file_id = "KlyncExe" if name == "Klync.exe" else identifier("F", name)
            add(c, "File", Id=file_id, Source="payload\\" + name.replace("/", "\\"))

    def add_link(owner, link_id):
        link = add(owner, "Shortcut", Id=link_id, Name="Klync", Target="[#KlyncExe]",
                   WorkingDirectory="AppVersionDir", Icon="Klync.ico", Advertise="no")
        add(link, "ShortcutProperty", Key="System.AppUserModel.ID", Value="KimuraX.Klync.Desktop")

    shortcut = component(menu, "start-menu")
    add_link(shortcut, "KlyncShortcut")
    add(shortcut, "RemoveFolder", Id="RemoveKlyncRoot", Directory="INSTALLFOLDER", On="uninstall")
    # AppSearch runs before the options page and also on passive upgrades. Reuse
    # the component's own HKCU key path so uninstall removes the preference too.
    desktop = component(add(package, "StandardDirectory", Id="DesktopFolder"),
                        "desktop-shortcut", marker_type="string")
    desktop.set("Condition", 'KLYNC_DESKTOP = "1"')
    add_link(desktop, "KlyncDesktopShortcut")
    choice = add(package, "Property", Id="KLYNC_DESKTOP", Secure="yes")
    add(choice, "RegistrySearch", Id="PreviousDesktopChoice", Root="HKCU", Key=COMPONENTS,
        Name=desktop.get("Id"), Type="raw", Bitness="always64")
    for d, directory in directories.items():
        add(root_component, "RemoveFolder", Id=identifier("R", d.as_posix()),
            Directory=directory.get("Id"), On="uninstall")
    return ET.tostring(wix, encoding="utf-8", xml_declaration=True)


def stage(out, packages, source, version, *, stable=False):
    pub = out / "publish"
    payload = out / "payload"
    payload.mkdir()
    # Give the installer its own artifacts tree. Never import a developer's bin/, obj/ or TestUpdates.
    subprocess.run(["dotnet", "publish", "work/windows/Host", "-c", "Release", "-r", "win-x64",
                    "--no-self-contained", "--source", str(source), "-o", str(pub),
                    "-p:ArtifactsPath=" + str(out / "obj"), "-p:RestoreLockedMode=true",
                    "-p:NuGetAudit=false", "-p:AppHostDotNetSearch=AppRelative",
                    "-p:AppHostRelativeDotNet=dotnet", "-p:DebugType=None", "-p:DebugSymbols=false",
                    "-p:UseSharedCompilation=false", *package_properties(version, stable=stable),
                    "-p:PathMap=" + str(ROOT) + "=Klync", "-p:PythonExe=" + sys.executable],
                   cwd=ROOT, check=True)
    expected = set()

    def put(name, data):
        dest = payload / name
        dest.parent.mkdir(exist_ok=True, parents=True)
        with dest.open("xb") as f:
            f.write(data)
        expected.add(name)

    for name in HOST:
        put(name, (pub / name).read_bytes())
    loader = "runtimes/win-x64/native/WebView2Loader.dll"
    if (pub / loader).is_file():
        put(loader, (pub / loader).read_bytes())
    product = version if stable else "0.1.0-dev"
    if "Klync/" + product not in json.loads((pub / "Klync.deps.json").read_text(encoding="utf-8"))["libraries"]:
        raise ValueError("Compiled application version does not match the requested package")
    if (STABLE_PUBLIC_KEY.encode("utf-8") in (pub / "Klync.dll").read_bytes()) != stable:
        raise ValueError("Unexpected embedded update key")
    subprocess.run([sys.executable, "-I", "-B", "-X", "utf8", str(ROOT / "work/windows/prepare.py"),
                    str(payload / "Resources")], check=True)
    expected.update("Resources/" + name for name in files_below(payload / "Resources"))
    with zipfile.ZipFile(source / f"microsoft.web.webview2.{WEBVIEW}.nupkg") as z:
        for name in ("LICENSE.txt", "NOTICE.txt"):
            put("Resources/licenses/WebView2-" + name, z.read(name))
    with zipfile.ZipFile(packages["sdk"]) as z:
        for name in z.namelist():
            if not name.endswith("/") and (name in ("LICENSE.txt", "ThirdPartyNotices.txt") or
                    name.startswith((f"host/fxr/{RUNTIME}/", f"shared/Microsoft.NETCore.App/{RUNTIME}/",
                                     f"shared/Microsoft.WindowsDesktop.App/{RUNTIME}/"))):
                put("dotnet/" + name, z.read(name))
    for key in ("python", "tz"):
        with zipfile.ZipFile(packages[key]) as z:
            for name in z.namelist():
                if not name.endswith("/") and name != "pythonw.exe":
                    put("runtime/" + name, z.read(name))
    for name in (f"dotnet/host/fxr/{RUNTIME}/hostfxr.dll", f"dotnet/shared/Microsoft.NETCore.App/{RUNTIME}/coreclr.dll",
                 f"dotnet/shared/Microsoft.WindowsDesktop.App/{RUNTIME}/PresentationFramework.dll",
                 "runtime/python.exe", "runtime/python314._pth", "runtime/tzdata/zoneinfo/Asia/Shanghai",
                 "Resources/backend/market_request.py", "Resources/web/index.html", "Resources/tray/menubar.html"):
        if name not in expected:
            raise ValueError("Missing runtime or resource: " + name)
    return payload, expected


def build():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stable", action="store_true", help="package an official version with the pinned update key")
    parser.add_argument("--version", required=True)
    parser.add_argument("--inputs", type=Path, required=True, help="directory containing the four pinned archives")
    parser.add_argument("--nuget", type=Path, required=True, help="local offline/nuget for locked restore")
    parser.add_argument("--out", type=Path, required=True, help="new build directory outside the checkout")
    args = parser.parse_args()
    try:
        package_properties(args.version, stable=args.stable)
    except ValueError as error:
        parser.error(str(error))
    out = args.out.resolve()
    if os.name != "nt" or out.is_relative_to(ROOT) or out.exists() or not args.nuget.is_dir():
        parser.error("Use Windows, an offline NuGet folder and a fresh output outside the source tree")
    if subprocess.check_output(["dotnet", "--version"], cwd=ROOT, text=True).strip() != SDK:
        parser.error("Expected x64 .NET SDK " + SDK)
    packages = inputs(args.inputs.resolve())
    subprocess.run(["dotnet", "nuget", "verify", "--all", str(packages["wix"]), "--verbosity", "quiet"],
                   cwd=ROOT, check=True)
    out.mkdir(parents=True)
    with zipfile.ZipFile(packages["wix"]) as z:
        z.extractall(out / "wix")
    payload, expected = stage(out, packages, args.nuget.resolve(), args.version, stable=args.stable)
    inventory = audit(payload, expected)
    (out / "payload.json").write_text(json.dumps(inventory, indent=2), encoding="utf-8")
    (out / "package.wxs").write_bytes(author(payload, args.version, stable=args.stable))
    command = ["dotnet", "--roll-forward", "Major", "wix/tools/net6.0/any/wix.dll", "build",
               "-arch", "x64", "-pdbtype", "none", "-out", FILENAME, "package.wxs", str(UI_SOURCE)]
    subprocess.run(command, cwd=out, check=True)
    print("MSI", args.version, len(inventory), "files", (out / FILENAME).stat().st_size, "bytes",
          digest(out / FILENAME))


if __name__ == "__main__":
    build()
