from pathlib import Path
import plistlib
import platform
import shutil
import subprocess
import argparse
import sys
import mac_updates
import mac_runtime

parser = argparse.ArgumentParser()
mode = parser.add_mutually_exclusive_group()
mode.add_argument('--preview-update', action='store_true')
mode.add_argument('--release', action='store_true')
mode.add_argument('--local-install', action='store_true')
args = parser.parse_args()

src = Path(__file__).resolve().parent
sys.path.insert(0, str(src.parent))
import desktop_assets
app = src / 'staged/Klync.app'
contents = app / 'Contents'
resources = contents / 'Resources'
web = resources / 'web'
exe = contents / 'MacOS/Klync'
if app.exists():
    shutil.rmtree(app)
exe.parent.mkdir(parents=True, exist_ok=True)
desktop_assets.copy_resources(resources)
tools = mac_updates.embed(contents)
mac_runtime.embed(resources)
shutil.copyfile(src / 'ui/menubar.js', web / 'menubar.js')
for name in desktop_assets.ICONS:
    icon = desktop_assets.icon_file(name)
    shutil.copyfile(icon, resources / icon.name)

index = (src/'ui/index.html').read_text()
csp = """<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' file:; style-src 'self' file: 'unsafe-inline'; img-src 'self' file: data:; connect-src wss://data-stream.binance.vision wss://ws.okx.com:8443 wss://ws.kraken.com; base-uri 'none'; form-action 'none'">"""
(web/'index.html').write_text(index.replace('<meta charset="utf-8">','<meta charset="utf-8">'+csp))
mb_html = (src/'ui/menubar.html').read_text()
(web/'menubar.html').write_text(mb_html.replace('<meta charset="utf-8">','<meta charset="utf-8">'+csp))
info = dict(CFBundleExecutable='Klync', CFBundleIdentifier='local.kimura.klync.market',
            CFBundleName='Klync', CFBundleDisplayName='Klync', CFBundlePackageType='APPL',
            CFBundleInfoDictionaryVersion='6.0', CFBundleVersion='19', CFBundleShortVersionString='1.5.2',
            CFBundleIconFile='AppIcon', CFBundleDevelopmentRegion='zh_CN', NSHighResolutionCapable=True,
            LSMinimumSystemVersion='13.0', LSApplicationCategoryType='public.app-category.finance',
            NSPrincipalClass='NSApplication', NSHumanReadableCopyright='Klync · Chart engine powered by KLineChart © lihu, Apache-2.0')
if args.release:
    mac_updates.configure_stable(info, tools)
elif args.local_install:
    mac_updates.configure_install(info)
(contents/'Info.plist').write_bytes(plistlib.dumps(info))
subprocess.run(['xcrun', 'swiftc', '-O', '-target', platform.machine()+'-apple-macosx13.0',
                '-module-cache-path', str(src/'module-cache/swift'), str(src/'BackupCrypto.swift'),
                '-o', str(exe.parent/'BackupCrypto')], check=True)
subprocess.run(['xcrun','clang','-Os','-fobjc-arc','-fmodules','-mmacosx-version-min=13.0',
                '-fmodules-cache-path='+str(src/'module-cache'),'-framework','AppKit','-framework','WebKit',
                '-F'+str(contents/'Frameworks'), '-framework', 'Sparkle', '-Wl,-rpath,@executable_path/../Frameworks',
                *(['-DKLYNC_PREVIEW'] if args.preview_update else []),
                '-lcompression', str(src/'PythonRuntime.m'), str(src/'Main.m'),str(src/'PNGExport.m'),str(src/'WorkspaceFile.m'),str(src/'BackupFlow.m'),str(src/'AppUpdates.m'),'-o',str(exe)],check=True)
if args.preview_update:
    mac_updates.preview(app, tools, info)
