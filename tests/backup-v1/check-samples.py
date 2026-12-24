"""Verify that the offline sample writer only creates new folders and known synthetic files."""
import base64
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

base = Path(__file__).resolve().parent
fixture = json.loads((base / 'mac-v1.3.2.json').read_text(encoding='utf-8'))
with tempfile.TemporaryDirectory() as t:
    root = Path(t)
    env = dict(os.environ, HOME=t, USERPROFILE=t, LOCALAPPDATA=t, APPDATA=t)
    dest = root / '样例 # % 中文'
    command = [sys.executable, '-I', '-B', '-X', 'utf8', str(base / 'export-samples.py'), '--output', str(dest)]
    subprocess.run(command, check=True, env=env, stdout=subprocess.PIPE)
    expected = base64.b64decode(fixture['standard'])
    assert (dest / '01-Mac-常规.klyncbackup').read_bytes() == expected
    assert (dest / '02-Mac-含连接.klyncbackup').read_bytes() == base64.b64decode(fixture['connections'])
    broken = (dest / '03-损坏样本-应拒绝.klyncbackup').read_bytes()
    assert broken[:-1] == expected[:-1] and broken[-1] != expected[-1]
    assert fixture['testPassword'] in (dest / '验收说明.txt').read_text(encoding='utf-8-sig')
    (dest / '01-Mac-常规.klyncbackup').write_bytes(b'preserve')
    replay = subprocess.run(command, env=env, capture_output=True)
    assert replay.returncode and (dest / '01-Mac-常规.klyncbackup').read_bytes() == b'preserve'
    assert not (root / 'Klync').exists()
    assert len(list(dest.iterdir())) == 4
print('PASS offline fixture writer, Unicode path, both scopes, damaged sample and no overwrites')
