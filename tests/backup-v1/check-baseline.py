"""Round-trip a fresh export from the exact, unchanged Mac v1.3.2 backend.

Only the pinned local Git object is used. No checkout, network, user profile, GUI or installer.
Both endpoints see only synthetic data and all native transfer messages use pipes.
"""
import base64
from contextlib import closing
import json
import os
from pathlib import Path
import platform
import sqlite3
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
MAC = '44f07caf45d10ee9dd1841bcee5603bbbcf738c0'
BRIDGE = ROOT / 'tests/windows/bin/Release/net10.0/Klync.Smoke.dll'
RES = ROOT / 'work/windows/Host/bin/Release/net10.0-windows/win-x64/Resources'
SAMPLES = json.loads((HERE / 'mac-v1.3.2.json').read_text(encoding='utf-8'))
PASSWORD = '跨平台 本地备份🧭e\u0301  '
BIG = 2 ** 53 + 17


def build_original(folder):
    def original(name):
        return subprocess.check_output(['git', '--no-replace-objects', 'show', MAC + ':work/' + name],
                                       cwd=ROOT, timeout=10)
    backend = folder / 'Resources/backend'
    backend.mkdir(parents=True)
    for filename in ('ai_research.py', 'strategy_engine.py', 'paper.py', 'paper_markets.py',
                     'market_macro.py', 'market_overview.py', 'market_calendar.py', 'calendar_schedule.csv',
                     'market_request.py', 'local_backup.py'):
        (backend / filename).write_bytes(original('client/' + filename))
    (backend / 'feeds.py').write_bytes(original('market/feeds.py'))
    native = folder / 'MacOS'
    native.mkdir()
    source = folder / 'BackupCrypto.swift'
    source.write_bytes(original('client/BackupCrypto.swift'))
    subprocess.run(['xcrun', 'swiftc', '-O', '-target', platform.machine() + '-apple-macosx13.0',
                    '-module-cache-path', str(folder / 'cache'), str(source),
                    '-o', str(native / 'BackupCrypto')], check=True, env=dict(os.environ, HOME=str(folder)),
                   timeout=150)
    return backend / 'market_request.py'


def transfer(worker, home, path, op, password=PASSWORD, **opts):
    req = dict(id=1, localTransfer=True, req=dict(op=op, path=str(path), password=password, **opts))
    result = subprocess.check_output(['/usr/bin/python3', '-I', '-B', str(worker), '--daemon'],
                                     input=json.dumps(req).encode() + b'\n', timeout=30, cwd=home,
                                     env=dict(HOME=str(home), TMPDIR=str(home), PATH='/usr/bin:/bin'))
    reply = json.loads(result)['res']
    assert 'error' not in reply, reply.get('error')
    return reply


def restore(worker, home, archive, password=PASSWORD):
    info = transfer(worker, home, archive, 'preview', password)
    result = transfer(worker, home, archive, 'restore', password, digest=info['digest'])
    return storage(home) / 'Backups' / result['recovery']


def storage(home):
    return home / 'Library/Application Support/KLineChart Local'


def save(path, value):
    path.parent.mkdir(exist_ok=True, parents=True)
    path.write_text(json.dumps(value, ensure_ascii=False), encoding='utf-8')


def snapshot(home):
    folder = storage(home)
    configs = {p.name: json.loads(p.read_text('utf-8')) for p in (home / '.config/klinechart').glob('*.json')}
    reports = {p.relative_to(folder): p.read_bytes() for p in (folder / 'ai-reports').rglob('*.md')}
    ledger = folder / 'Paper/ledger.sqlite3'
    with closing(sqlite3.connect(ledger.as_uri() + '?mode=ro', uri=True)) as db:
        assert db.execute('PRAGMA integrity_check').fetchall() == [('ok',)]
        tables = {name: db.execute('SELECT * FROM ' + name + ' ORDER BY 1, 2').fetchall() for name in
                  ('accounts', 'positions', 'trades', 'orders', 'sqlite_sequence')}
    workspace = json.loads((folder / 'workspace.json').read_text('utf-8'))
    return workspace, configs, reports, tables


def round_trip(folder, current=False):
    worker = (ROOT / 'work/client/staged/Klync.app/Contents/Resources/backend/market_request.py'
              if current else build_original(folder))
    label = 'current Mac' if current else 'original Mac v1.3.2 (44f07ca)'
    source = folder / '临时来源 #1'
    source.mkdir()
    initial = folder / '原始样本.klyncbackup'
    initial.write_bytes(base64.b64decode(SAMPLES['connections'], validate=True))
    restore(worker, source, initial, SAMPLES['testPassword'])
    config = source / '.config/klinechart'
    save(config / 'sources.json', {'preferred': {'crypto': 'binance'}})
    save(config / 'paper-development.json', {'key_id': 'FAKE-PAPER', 'secret_key': 'FIXTURE'})
    save(config / 'dingtalk.json', {'webhook': 'https://example.invalid/', 'secret': 'FIXTURE'})
    save(config / 'alpaca.json', {'key_id': 'FAKE-ALPACA', 'secret_key': 'FIXTURE'})
    save(config / 'custom-sources.json', {'items': {'mock': {'config': {
        'url': 'https://example.invalid/', 'apiKey': 'FIXTURE', 'headers': {'X-Local': 'sample'}}}},
        'removedBuiltins': ['unused']})
    workspace = storage(source) / 'workspace.json'
    w = json.loads(workspace.read_text('utf-8'))
    w['tabs'] = [dict(id='标签📊', layout='1', activePane=0, panes=[
        dict(source='binance', symbol='ETH/USDT', period='1h')])]
    sample = Path(__file__).resolve().parents[2] / 'docs/themes'
    ink, ice = [json.loads((sample / (name + '.klync-theme.json')).read_text('utf-8'))
                for name in ('InkGold', 'Glacier')]
    mist = json.loads((sample / 'Mist.klync-palette.json').read_text('utf-8'))
    reading = json.loads((sample / 'Reading.klync-style.json').read_text('utf-8'))
    paired = {k: v for k, v in reading.items() if k != 'kind'}
    paired.update(schemaVersion=2, base=mist['base'], colors=mist['colors'], name=mist['name'])
    w['themeWorkshop'] = dict(items=[dict(id='t-1', theme=ink), dict(id='t-2', theme=ice),
                                      dict(id='t-3', theme=mist)],
                              styleItems=[dict(id='s-1', theme=reading)],
                              active=dict(id='t-3', styleId='s-1', look=paired),
                              previous=dict(id='t-2', look={**ink, 'colors': ice['colors'], 'base': ice['base']}))
    w['activeScripts'] = ['example']  # intentionally cleared on both platforms
    w['unknownField'] = {'opaque': '原样保留 🎈', 'value': BIG}
    # Exercise real v1 interoperability above the former 16 MiB Windows workspace ceiling.
    w['unknownField']['large'] = '画线' * (3 * 1024 * 1024)
    save(workspace, w)
    assert workspace.stat().st_size > 16 * 1024 * 1024
    with closing(sqlite3.connect(storage(source) / 'Paper/ledger.sqlite3')) as db:
        db.execute("UPDATE orders SET id=? WHERE status='open'", (BIG,))
        db.execute("UPDATE sqlite_sequence SET seq=? WHERE name='orders'", (BIG + 1,))
        db.commit()
    expected, settings, reports, tables = snapshot(source)
    expected['activeScripts'] = []
    expected['hubLayout'] = dict(order=['calendar', 'ranks'],
                                 settings=dict(calendar=dict(mode='past', limit=8), ranks=dict(scope='us')))
    expected['indicatorTemplates'] = [dict(name='我的模板', indicators={'MA': [5, 20]})]
    samples = {'testPassword': PASSWORD}
    for scope in ('standard', 'connections'):
        archive = folder / (scope + '.klyncbackup')
        selection = {}
        if current:
            selection = transfer(worker, source, archive, 'export_target')
            assert selection['targetExists'] is False
        info = transfer(worker, source, archive, 'export', connections=scope == 'connections', **selection)
        assert info['connections'] == (scope == 'connections')
        samples[scope] = base64.b64encode(archive.read_bytes()).decode('ascii')
    fixture = folder / '动态测试.json'
    save(fixture, samples)
    env = dict(os.environ, HOME=str(folder), USERPROFILE=str(folder))
    for var in ('KLYNC_WINDOWS_ROOT', 'KLINE_ALPACA_FILE', 'APCA_API_KEY_ID', 'APCA_API_SECRET_KEY'):
        env.pop(var, None)
    command = ['dotnet', str(BRIDGE), str(RES), '--export-fixtures', str(fixture)]
    response = json.loads(subprocess.check_output(command, timeout=240, env=env))
    for scope in ('standard', 'connections'):
        target = folder / ('测试目标 ' + scope)
        local = target / '.config/klinechart/ai-config.json'
        previous = {'apiKey': 'BEFORE'}
        save(local, previous)
        output = folder / ('Windows-' + scope + '.klyncbackup')
        output.write_bytes(base64.b64decode(response[scope], validate=True))
        recovery = restore(worker, target, output)
        actual, cfg, restored, ledger = snapshot(target)
        assert actual == expected, [k for k in set(actual) | set(expected) if actual.get(k) != expected.get(k)]
        assert restored == reports and ledger == tables
        if scope == 'standard':
            assert cfg == {'ai-config.json': previous, 'scripts.json': settings['scripts.json'],
                           'sources.json': settings['sources.json']}
        else:
            assert cfg == settings
        restore(worker, target, recovery)
        assert json.loads(local.read_text(encoding='utf-8')) == previous
        assert not (storage(target) / 'Paper/ledger.sqlite3').exists()
        assert not list((storage(target) / 'ai-reports').rglob('*.md'))
        assert not (local.parent / 'scripts.json').exists()
        print('PASS', label, '→ Windows Core →', label, scope,
              'fresh export, 18 MiB workspace edited via page packets, Unicode password, scope, 64-bit IDs, all tables, reports, undo')


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('--current', action='store_true', help='exercise the staged Mac app instead of the frozen baseline')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='Klync-backup-') as temporary:
        round_trip(Path(temporary), current=args.current)
