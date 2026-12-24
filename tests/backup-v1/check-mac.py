"""Verify the inverse direction against a built Mac app. Only synthetic data under temporary HOME."""
import base64
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
from contextlib import closing

here = Path(__file__).resolve().parent
root = here.parents[1]
windows = '--windows' in sys.argv
app = (Path(sys.argv[1]) if len(sys.argv) == 2 and not windows else root / 'work/client/staged/Klync.app').resolve()
backend = app / 'Contents/Resources/backend/market_request.py'
if not backend.is_file():
    raise SystemExit('Build the Mac app or pass a path to the trusted Klync.app build.')

samples = json.loads((here / 'mac-v1.3.2.json').read_text(encoding='utf-8'))
if windows:
    resources = root / 'work/windows/Host/bin/Release/net10.0-windows/win-x64/Resources'
    smoke = root / 'tests/windows/bin/Release/net10.0/Klync.Smoke.dll'
    command = ['dotnet', str(smoke), str(resources), '--export-fixtures', str(here / 'mac-v1.3.2.json')]
else:
    command = ['node', str(here / 'check.cjs'), '--emit-synthetic']
with tempfile.TemporaryDirectory() as isolated:
    env = dict(os.environ, HOME=isolated, USERPROFILE=isolated)
    env.pop('KLYNC_WINDOWS_ROOT', None)
    independent = json.loads(subprocess.check_output(command, env=env, timeout=120))


if windows:
    print('PASS Mac v1.3.2 → Windows Core, both scopes, file and preview cancellation, wrong password, tampering, file swap, restore, stale save, export and undo')


def restore(scope, encoded):
    with tempfile.TemporaryDirectory() as temp:
        home = Path(temp)
        storage = home / 'Library/Application Support/KLineChart Local'
        workspace = storage / 'workspace.json'
        config = home / '.config/klinechart/ai-config.json'
        config.parent.mkdir(parents=True)
        config.write_text('{"apiKey":"LOCAL-TEST-ONLY"}', encoding='utf-8')
        file = home / '模拟换机.klyncbackup'
        file.write_bytes(base64.b64decode(encoded, validate=True))
        req = dict(path=str(file), password=samples['testPassword'])
        # Exercise the shipping daemon and its real native crypto helper without network calls.
        with subprocess.Popen(['/usr/bin/python3', '-I', '-B', str(backend), '--daemon'],
                              env={'HOME': temp, 'TMPDIR': temp, 'PATH': '/usr/bin:/bin'},
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, encoding='utf-8') as process:
            def send(op, **extra):
                payload = dict(id=1, localTransfer=True, req=dict(req, op=op, **extra))
                process.stdin.write(json.dumps(payload) + '\n')
                process.stdin.flush()
                response = json.loads(process.stdout.readline())['res']
                assert 'error' not in response, response.get('error')
                return response
            try:
                info = send('preview')
                assert info['connections'] == (scope == 'connections')
                assert (info['watch'], info['trades'], info['reports']) == (2, 1, 1)
                assert not workspace.exists()
                result = send('restore', digest=info['digest'])
                restored = json.loads(workspace.read_text(encoding='utf-8'))
                assert restored['watchGroups'][0]['name'] == '中文分组'
                assert restored['activeScripts'] == []
                assert restored['appearance']['privacyMode'] is True
                assert restored['drawings']['binance:ETH/USDT'][0]['type'] == 'line'
                assert restored['positions']['binance:ETH/USDT'] == {'qty': 2, 'cost': 100}
                assert restored['alerts'][0]['price'] == 200
                assert json.loads((config.parent / 'scripts.json').read_text())['items'][0]['id'] == 'example'
                if windows:
                    assert restored['hubLayout']['order'] == ['calendar', 'ranks']
                    assert restored['hubLayout']['settings']['calendar'] == {'mode': 'past', 'limit': 8}
                    assert restored['indicatorTemplates'][0]['name'] == '我的模板'
                assert json.loads(config.read_text())['apiKey'] == (
                    'EXAMPLE-ONLY-NO-CREDENTIAL' if info['connections'] else 'LOCAL-TEST-ONLY')
                assert (storage / 'ai-reports/示例/样例.md').read_text(encoding='utf8') == '期末示例\n第二行\n'
                ledger = storage / 'Paper/ledger.sqlite3'
                with closing(sqlite3.connect(ledger.as_uri() + '?mode=ro', uri=True)) as db:
                    assert db.execute("PRAGMA integrity_check").fetchone() == ('ok',)
                    assert db.execute("SELECT id,fee,cash FROM trades").fetchall() == [(1, '0.20000000', '99799.80000000')]
                    assert db.execute("SELECT seq FROM sqlite_sequence WHERE name='orders'").fetchone() == (2,)
                    assert db.execute("SELECT qty,basis FROM positions").fetchone() == ('2', '200.20000000')
                    assert db.execute("SELECT count(*) FROM orders WHERE status='open'").fetchone() == (1,)
                req['path'] = str(storage / 'Backups' / result['recovery'])
                send('restore', digest=send('preview')['digest'])
                assert json.loads(config.read_text())['apiKey'] == 'LOCAL-TEST-ONLY'
                assert json.loads(workspace.read_text())['watch'] == []
                assert not ledger.exists()
            finally:
                process.stdin.close()
                process.wait(timeout=10)
            assert process.returncode == 0


for name in ('standard', 'connections'):
    restore(name, independent[name])
    print('PASS', 'Windows Core' if windows else 'independent writer', '→ macOS preview, restore, ledger, key scope and undo', name)
