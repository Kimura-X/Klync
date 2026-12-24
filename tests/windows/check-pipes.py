"""Run public v1 vectors through redirected binary pipes, including the real WinExe on Windows."""
import base64
from contextlib import closing
import sqlite3
from unittest.mock import patch, ANY
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

resources = Path(sys.argv.pop(1)).resolve()
sys.path.insert(0, str(resources / 'backend'))
here = Path(__file__).resolve().parent
fixtures = json.loads((here.parent / 'backup-v1/mac-v1.3.2.json').read_text(encoding='utf-8'))
if os.name == 'nt':
    command = [str(resources.parent / 'Klync.exe')]
else:
    command = [str(Path(shutil.which('dotnet')).absolute()), str(here / 'bin/Release/net10.0/Klync.Smoke.dll')]
command.append('--backup-crypto')


class HelperTests(unittest.TestCase):
    def test_mac_to_native_pipe_to_mac_format(self):
        import local_backup as backup
        password = fixtures['testPassword']
        for scope in ('standard', 'connections'):
            with self.subTest(scope=scope):
                sample = root / ('中文 # ' + scope + '.klyncbackup')
                sample.write_bytes(base64.b64decode(fixtures[scope]))
                value, _ = backup.load_archive(sample, password)
                self.assertEqual(value['connections'], scope == 'connections')
                self.assertEqual(value['workspace']['watchGroups'][0]['name'], '中文分组')
                dest = root / ('重新导出 ' + scope + '.klyncbackup')
                backup.save_archive(dest, value, password)
                self.assertNotEqual(dest.read_bytes(), sample.read_bytes())
                self.assertEqual(backup.load_archive(dest, password)[0], value)
                with self.assertRaises(backup.BackupError):
                    backup.load_archive(dest, password + '-wrong')

    def test_busy_recovery_backups_retry_and_reopen(self):
        import local_backup as backup
        import market_request
        import paper
        password = fixtures['testPassword']
        sample = root / 'source.klyncbackup'
        sample.write_bytes(base64.b64decode(fixtures['connections']))

        def preview(path):
            request = dict(op='preview', path=str(path), password=password)
            reply = market_request._native_transfer(request)
            self.assertIn('digest', reply)
            return dict(request, op='restore', digest=reply['digest'])

        for sql in ('BEGIN', 'BEGIN IMMEDIATE'):
            profile = root / sql
            profile.mkdir()
            with self.subTest(sql=sql), patch.dict(os.environ, KLYNC_WINDOWS_ROOT=str(profile)):
                workspace = profile / 'workspace.json'
                workspace.write_bytes(b'{"old":1,"watch":[]}')
                (profile / 'config').mkdir()
                config = profile / 'config/ai-config.json'
                config.write_bytes(b'{}')
                (profile / 'ai-reports').mkdir()
                report = profile / 'ai-reports/test.md'
                report.write_bytes(b'old\n')
                paper.request(dict(op='paper_snapshot', ccy='USDT'))
                ledger = profile / 'Paper/ledger.sqlite3'
                with closing(sqlite3.connect(ledger)) as db:
                    self.assertEqual(db.execute('PRAGMA journal_mode=WAL').fetchone(), ('wal',))
                    db.execute('PRAGMA wal_autocheckpoint=0')
                    db.execute("UPDATE accounts SET cash='202.0012'")
                    db.commit()
                    old = dict(backup.snapshot(profile, True), created=ANY)
                    request = preview(sample)
                    db.execute(sql)
                    db.execute('SELECT * FROM accounts').fetchall()
                    self.assertEqual(market_request._native_transfer(request),
                                     {'error': '模拟账本正被使用或日志异常，已保留原文件，请检查后重试'})
                    self.assertFalse((profile / backup.PENDING).exists())
                    self.assertEqual(db.execute('PRAGMA quick_check').fetchone(), ('ok',))
                    self.assertEqual(backup.snapshot(profile, True), old)
                    self.assertEqual((workspace.read_bytes(), config.read_bytes(), report.read_bytes()),
                                     (b'{"old":1,"watch":[]}', b'{}', b'old\n'))
                    saved, = (profile / 'Backups').glob('*.klyncbackup')
                    preview(saved)
                    self.assertEqual(backup.load_archive(saved, password)[0], old)
                    db.rollback()
                reply = market_request._native_transfer(request)
                self.assertIn('recovery', reply)
                imported = backup.load_archive(sample, password)[0]['ledger']
                for _ in range(2):
                    self.assertEqual(backup.snapshot(profile, True)['ledger'], imported)
                undo = preview(profile / 'Backups' / reply['recovery'])
                self.assertIn('recovery', market_request._native_transfer(undo))
                for _ in range(2):
                    self.assertEqual(backup.snapshot(profile, True), old)

    def test_incomplete_input_exits_silently_without_creating_a_profile(self):
        probe = subprocess.run(command + ['open'], input=b'incomplete', capture_output=True,
                               timeout=20, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        self.assertNotEqual(probe.returncode, 0)
        self.assertEqual(probe.stdout, b'')
        self.assertEqual(probe.stderr, b'')
        self.assertFalse((root / 'Klync').exists())
        self.assertFalse((root / 'WebView2').exists())


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        os.environ.update(HOME=temp, USERPROFILE=temp, APPDATA=temp, LOCALAPPDATA=temp,
                          KLYNC_WINDOWS_ROOT=temp, KLYNC_BACKUP_HELPER=json.dumps(command))
        print('v1 pipe endpoint:', 'Klync.exe (native Windows GUI binary)' if os.name == 'nt' else
              'Klync.Smoke.dll (portable core only)', flush=True)
        unittest.main(verbosity=2)
