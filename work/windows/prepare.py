"""Copy the shared client into the Windows development build. No user data or Mac binaries."""
from pathlib import Path
import shutil
import struct
import sys

windows = Path(__file__).resolve().parent
client = windows.parent / 'client'
sys.path.insert(0, str(windows.parent))
import desktop_assets

policy = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
          "img-src 'self' data:; connect-src wss://data-stream.binance.vision "
          "wss://ws.okx.com:8443 wss://ws.kraken.com; base-uri 'none'; form-action 'none'; "
          "frame-src 'none'; object-src 'none'")


def translate(text):
    for old, new in [('重做画线 (⇧⌘Z)', '重做画线 (Ctrl+Y / Ctrl+Shift+Z)'),
                     ('⇧⌘', 'Ctrl+Shift+'), ('⌘', 'Ctrl+'), ('⌃', 'Ctrl+'),
                     ('⌥', 'Alt+'), ('⇧+', 'Shift+'), ('⇧', 'Shift+'), ('Mac 客户端', 'Windows 客户端'),
                     ('备份这台 Mac', '备份这台电脑'),
                     ('应用图标 (Dock · 黑白底 × 红绿柱)', '应用图标（窗口、任务栏和托盘）'),
                     ('常驻顶部菜单栏', '常驻系统托盘（关闭窗口后继续运行）'),
                     ('顶部菜单栏展示', '托盘悬停提示'),
                     ('~/.config/klinechart/dingtalk.json（权限 0600）', r'%LOCALAPPDATA% 下当前工作区的 config\\dingtalk.json'),
                     ('~/.config/klinechart/ (0600)', r'%LOCALAPPDATA% 下当前工作区的 config'),
                     ('~/.config/klinechart (0600)', r'%LOCALAPPDATA% 下当前工作区的 config')]:
        text = text.replace(old, new)
    return text


def prepare_icons(target):
    """Reuse the embedded PNG frames verbatim, with a Windows ICO directory."""
    folder = target / 'icons'
    folder.mkdir(exist_ok=True)
    for name in desktop_assets.ICONS:
        raw = desktop_assets.icon_file(name).read_bytes()
        if raw[:4] != b'icns' or int.from_bytes(raw[4:8], 'big') != len(raw):
            raise ValueError(f'Invalid icon {name}')
        frames = {}
        i = 8
        while i < len(raw):
            size = int.from_bytes(raw[i+4:i+8], 'big')
            if size < 8 or i + size > len(raw):
                raise ValueError(f'Invalid frame {name}')
            png = raw[i+8:i+size]
            if png.startswith(b'\x89PNG\r\n\x1a\n'):
                w, h = struct.unpack_from('>II', png, 16)
                if w == h:
                    frames[w] = png
            i += size
        sizes = (32, 64, 128, 256)
        index = bytearray(struct.pack('<HHH', 0, 1, len(sizes)))
        payload = bytearray()
        for side in sizes:
            offset = 6 + len(sizes)*16 + len(payload)
            index.extend(struct.pack('<4B2H2I', side % 256, side % 256, 0, 0, 1, 32,
                                     len(frames[side]), offset))
            payload.extend(frames[side])
        (folder / f'{name}.ico').write_bytes(index + payload)


def prepare(target):
    desktop_assets.copy_resources(target, translate=translate)
    web = target / 'web'
    prepare_icons(target)
    shutil.copyfile(windows / 'windows_tool.py', target / 'backend/windows_tool.py')
    for name in ('bridge.js', 'windows.css'):
        shutil.copyfile(windows / 'Host' / name, web / name)
    index = (client / 'ui/index.html').read_text(encoding='utf-8')
    anchor = '<meta charset="utf-8">'
    if index.count(anchor) != 1:
        raise ValueError("Missing UI charset element, cannot set content policy")
    index = index.replace(anchor, anchor + '\n  <meta http-equiv="Content-Security-Policy" content="' + policy + '">')
    chart = '<script defer src="chart.js"></script>'
    if index.count(chart) != 1:
        raise ValueError("Missing chart script")
    index = index.replace(chart, '<link rel="stylesheet" href="windows.css">\n  '
                          '<script defer src="bridge.js"></script>\n  ' + chart)
    (web / 'index.html').write_text(translate(index), encoding='utf-8')
    tray = target / 'tray'
    tray.mkdir(exist_ok=True)
    html = (client / 'ui/menubar.html').read_text(encoding='utf-8')
    if html.count(anchor) != 1 or html.count(chart) != 1:
        raise ValueError("Unexpected tray entry point")
    restrict = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " \
               "img-src 'self' data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'"
    html = html.replace(anchor, anchor + '\n  <meta http-equiv="Content-Security-Policy" content="' + restrict + '">')
    html = html.replace(chart, '<script defer src="tray.js"></script>\n  ' + chart)
    html = html.replace('-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC"',
                        '"Segoe UI Variable Text","Segoe UI","Microsoft YaHei UI"')
    (tray / 'menubar.html').write_text(translate(html), encoding='utf-8')
    for asset in ('chart.js', 'focus.js', 'theme-engine.js', 'themes.css'):
        shutil.copyfile(web / asset, tray / asset)
    shutil.copyfile(client / 'ui/menubar.js', tray / 'menubar.js')
    shutil.copyfile(windows / 'Host/tray.js', tray / 'tray.js')


if __name__ == '__main__':
    prepare(Path(sys.argv[1]).resolve())
