"""Compare the two real build outputs. The native bridges must stay separate."""
from pathlib import Path
import json
import sys

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / 'work'))
import desktop_assets as assets
from windows.prepare import translate

mac = root / 'work/client/staged/Klync.app/Contents/Resources'
win = root / 'work/windows/Host/bin/Release/net10.0-windows/win-x64/Resources'
files = [Path('theme-catalog.json'), *(Path('backend') / name for name in (*assets.BACKEND, 'feeds.py')),
         *(Path('web') / name for name in (*assets.STYLES, 'chart.js')),
         *(Path('licenses') / name for name in ('LICENSE', 'NOTICE', 'Klync-LICENSE', 'LICENSE-lightweight-charts'))]
plugin = Path('ai_berkshire')
names = {'manifest.json', *json.loads((assets.CLIENT / plugin / 'manifest.json').read_text(encoding='utf-8'))['files']}
for folder in (mac, win):
    actual = {p.relative_to(folder / plugin).as_posix() for p in (folder / plugin).rglob('*') if p.is_file()}
    assert actual == names, actual ^ names
files.extend(plugin / name for name in sorted(names))
for rel in files:
    assert (mac / rel).read_bytes() == (win / rel).read_bytes(), rel
for name in assets.SCRIPTS:
    src = (assets.UI / name).read_text(encoding='utf-8')
    assert (mac / 'web' / name).read_text(encoding='utf-8') == src, name
    assert (win / 'web' / name).read_text(encoding='utf-8') == translate(src), name
assert (mac / 'web/menubar.js').read_bytes() == (win / 'tray/menubar.js').read_bytes()
assert not (mac / 'web/bridge.js').exists() and not (mac / 'backend/windows_tool.py').exists()
assert (win / 'web/bridge.js').is_file() and (win / 'backend/windows_tool.py').is_file()
assert not (win / 'web/menubar.js').exists() and not (win / 'MacOS').exists()
print('PASS desktop resource parity:', len(files), 'unchanged files,', len(assets.SCRIPTS), 'localized scripts, tray and host isolation')
