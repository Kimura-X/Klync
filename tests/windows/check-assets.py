"""Inspect the actual cross-build resource set without loading a native Windows UI."""
import json
from pathlib import Path
import struct
import sys
import unittest

assets = Path(sys.argv.pop(1)).resolve()
client = Path(__file__).resolve().parents[2] / 'work/client'


class AssetTests(unittest.TestCase):
    def test_desktop_check_scripts_remain_executable_with_windows_checkout(self):
        # A CR in the shebang or "set -euo pipefail" breaks Git Bash.
        scripts = client.parents[1] / 'scripts'
        for name in ('check-windows.sh', 'check-review.sh', 'check-desktop.sh'):
            with self.subTest(name=name):
                raw = (scripts / name).read_bytes()
                self.assertTrue(raw.startswith(b'#!/usr/bin/env bash\n'), name)
                self.assertNotIn(b'\r', raw, name)

    def test_icons_use_the_six_original_styles_with_unchanged_png_frames(self):
        names = ['dark', 'light', 'dark-red', 'dark-green', 'light-red', 'light-green']
        for name in names:
            original = (client / ('AppIcon' + ('' if name == 'dark' else '-' + name) + '.icns')).read_bytes()
            data = (assets / 'icons' / (name + '.ico')).read_bytes()
            self.assertEqual(struct.unpack_from('<HHH', data), (0, 1, 4))
            for index, side in enumerate([32, 64, 128, 256]):
                width, height, _, _, planes, bits, count, start = struct.unpack_from('<4B2H2I', data, 6 + 16 * index)
                self.assertEqual((width or 256, height or 256, planes, bits), (side, side, 1, 32))
                frame = data[start:start+count]
                self.assertTrue(frame.startswith(b'\x89PNG\r\n\x1a\n'))
                self.assertEqual(struct.unpack_from('>II', frame, 16), (side, side))
                self.assertTrue(frame in original)

    def test_quote_copy_is_a_workbench_resource(self):
        web = assets / 'web'
        page = (web / 'index.html').read_text(encoding='utf-8')
        self.assertLess(page.index('features.js'), page.index('quote-copy.js'))
        self.assertLess(page.index('quote-copy.js'), page.index('app.js'))
        self.assertTrue((web / 'quote-copy.js').is_file())

    def test_tray_has_separate_origin_and_no_network_access(self):
        directory = assets / 'tray'
        self.assertEqual({p.name for p in directory.iterdir()}, {'menubar.html', 'menubar.js', 'tray.js', 'chart.js', 'focus.js', 'theme-engine.js', 'themes.css'})
        for asset in ('focus.js', 'theme-engine.js', 'themes.css'):
            self.assertEqual((directory / asset).read_bytes(), (client / 'ui' / asset).read_bytes())
        html = (directory / 'menubar.html').read_text(encoding='utf-8')
        self.assertIn("connect-src 'none'", html)
        self.assertIn('Content-Security-Policy', html)
        self.assertNotIn('bridge.js', html)
        self.assertLess(html.index('tray.js'), html.index('menubar.js'))
        self.assertEqual((directory / 'menubar.js').read_bytes(), (client / 'ui/menubar.js').read_bytes())

    def test_real_host_and_webview_loader_are_x64(self):
        for name in ('Klync.exe', 'WebView2Loader.dll'):
            data = (assets.parent / name).read_bytes()
            self.assertEqual(data[:2], b'MZ')
            pe, = struct.unpack_from('<I', data, 0x3c)
            self.assertEqual(data[pe:pe+4], b'PE\0\0')
            self.assertEqual(struct.unpack_from('<H', data, pe+4)[0], 0x8664, name)
            self.assertEqual(struct.unpack_from('<H', data, pe+24)[0], 0x20b, name)
            if name == 'Klync.exe':
                self.assertEqual(struct.unpack_from('<H', data, pe+24+68)[0], 2, 'Windows GUI host')

    def test_host_contains_native_dpi_and_path_manifest(self):
        exe = (assets.parent / 'Klync.exe').read_bytes()
        self.assertTrue(b'SetHighDpiMode' in (assets.parent / 'Klync.dll').read_bytes())
        for setting in (b'longPathAware', b'asInvoker'):
            self.assertTrue(setting in exe, setting)

    def test_vendored_files_and_licenses_match(self):
        pkg = assets / 'ai_berkshire'
        files = json.loads((client / 'ai_berkshire/manifest.json').read_text(encoding='utf-8'))['files']
        for name in ['manifest.json', *files]:
            self.assertTrue((pkg / name).read_bytes() == (client / 'ai_berkshire' / name).read_bytes())
        self.assertEqual((assets / 'licenses/Klync-LICENSE').read_bytes(), (client.parents[1] / 'LICENSE').read_bytes())
        self.assertFalse(any(p.suffix in ('.dylib', '.icns', '.pyc') for p in assets.rglob('*')))


if __name__ == '__main__':
    unittest.main(verbosity=2)
