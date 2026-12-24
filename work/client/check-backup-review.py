"""Round-trip real backup files using only fixture directories and the bundled codec."""
import json
import os
from contextlib import closing
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

import local_backup as backup
import paper


class BackupTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        build = tempfile.TemporaryDirectory()
        cls.addClassCleanup(build.cleanup)
        helper = Path(build.name) / 'BackupCrypto'
        subprocess.run(['xcrun', 'swiftc', '-module-cache-path', build.name + '/modules',
                        str(Path(__file__).with_name('BackupCrypto.swift')), '-o', str(helper)], check=True)
        codec = patch.object(backup, 'CRYPTO', helper)
        codec.start()
        cls.addClassCleanup(codec.stop)

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name)
        self.store = self.home / 'Library/Application Support/KLineChart Local'
        self.config = self.home / '.config/klinechart'
        self.config.mkdir(parents=True)
        self.store.mkdir(parents=True)
        self.workspace = self.store / 'workspace.json'
        self.sample = {'watch': [{'source': 'binance', 'symbol': 'ETH/USDT'}],
                       'watchGroups': [{'id': 'a', 'name': '我的分组', 'members': ['binance:ETH/USDT']}],
                       'appearance': {'theme': 'nord'}, 'drawings': {'abc': [{'type': 'line'}]},
                       'hubLayout': {'version': 1}, 'alerts': [{'source': 'binance', 'symbol': 'ETH/USDT'}],
                       'positions': {'binance:ETH/USDT': {'qty': 3, 'cost': 1}}, 'activeScripts': ['test']}
        self.workspace.write_text(json.dumps(self.sample))
        self.path = self.home / '换机.klyncbackup'
        self.pw = '一份备份-测试2026!'
        self.report = self.store / 'ai-reports/示例/研报.md'
        self.report.parent.mkdir(parents=True)
        self.report.write_text('示例报告\n')
        self.ai = self.config / 'ai-config.json'
        self.ai.write_text('{"apiKey":"sample-key-789","provider":"custom"}')
        (self.config / 'scripts.json').write_text('{"items":[{"name":"样例","id":"test","code":"sample"}]}')
        (self.config / 'sources.json').write_text('{"ashare_provider":"auto"}')
        (self.config / 'dingtalk.json').write_text('{"enabled":false,"webhook":"fixture-webhook"}')
        (self.config / 'custom-sources.json').write_text('{"items":{},"removedBuiltins":["metal"]}')
        (self.config / 'paper-example.json').write_text('{"key_id":"sample","secret_key":"fixture"}')
        (self.config / 'unmanaged.json').write_text('local only')

    def run_op(self, op, **args):
        if op == 'export' and 'targetState' not in args:
            args.update(backup.transfer(dict(op='export_target', path=str(self.path)), self.home))
        return backup.transfer(dict({'op': op, 'path': str(self.path), 'password': self.pw}, **args), self.home)

    def test_exclusive_publish_rejects_last_instant_creation(self):
        staged = self.home / 'staged'
        staged.write_bytes(b'new')
        self.path.write_bytes(b'other')
        with self.assertRaisesRegex(backup.BackupError, '目标文件'):
            backup.publish_new(staged, self.path)
        self.assertEqual(self.path.read_bytes(), b'other')

    def test_export_requires_previous_target_confirmation(self):
        self.path.write_bytes(b'previous')
        for fields in ({}, {'targetState': '0' * 64}):
            with self.subTest(fields=bool(fields)), self.assertRaisesRegex(backup.BackupError, '目标文件'):
                backup.transfer(dict(op='export', path=str(self.path), password=self.pw, **fields), self.home)
            self.assertEqual(self.path.read_bytes(), b'previous')

    def test_cancel_reselect_and_replace(self):
        self.path.write_bytes(b'unchanged')
        request = dict(op='export_target', path=str(self.path))
        choice = backup.transfer(request, self.home)
        self.assertIs(choice['targetExists'], True)
        # Cancelling at the native prompt sends no export request.
        self.assertEqual(self.path.read_bytes(), b'unchanged')
        self.assertEqual(backup.transfer(request, self.home), choice)
        self.run_op('export', targetState=choice['targetState'])
        self.assertNotEqual(backup.transfer(request, self.home)['targetState'], choice['targetState'])
        self.assertTrue(self.run_op('preview')['digest'])

    def test_export_rechecks_file_after_encryption(self):
        crypt = backup.crypt
        for exists in (False, True):
            self.path = self.home / ('race-%s.klyncbackup' % exists)
            if exists:
                self.path.write_bytes(b'earlier')
            def concurrent_write(*args):
                self.path.write_bytes(b'changed')
                return crypt(*args)
            with self.subTest(exists=exists), patch.object(backup, 'crypt', concurrent_write):
                with self.assertRaisesRegex(backup.BackupError, '目标文件'):
                    self.run_op('export')
                self.assertEqual(self.path.read_bytes(), b'changed')

    def test_system_temporary_paths_keep_their_identity(self):
        for name in ('tmp', 'var'):
            path = Path('/') / name / 'placeholder.klyncbackup'
            expected = (Path('/private') / name).stat()
            self.assertEqual(backup.check_archive_parent(path), (expected.st_dev, expected.st_ino))
            self.assertEqual(backup.archive_folder(path), Path('/private') / name)

    def test_nested_archive_link_does_not_redirect_a_transfer(self):
        real = self.home / '目标目录'
        folder = real / '子目录'
        folder.mkdir(parents=True)
        link = self.home / '链接'
        link.symlink_to(real, target_is_directory=True)
        self.path = folder / '本地.klyncbackup'
        self.run_op('export')
        preview = self.run_op('preview')
        old = self.path.read_bytes()
        self.path = link / folder.name / self.path.name
        for op in ('export_target', 'preview', 'restore'):
            with self.subTest(op=op), self.assertRaisesRegex(backup.BackupError, '链接|目录'):
                self.run_op(op, digest=preview['digest'])
        self.assertEqual(list(folder.iterdir()), [folder / self.path.name])
        self.assertEqual(self.path.read_bytes(), old)
        self.assertFalse((self.store / 'Backups').exists())

    def test_directory_change_while_creating_an_archive(self):
        for when in ('snapshot', 'crypt', 'write_file'):
            with self.subTest(when=when):
                parent = self.home / when
                parent.mkdir()
                self.path = parent / '全新.klyncbackup'
                moved = self.home / (when + '-original')
                original = getattr(backup, when)

                def change_directory(*args, **kwargs):
                    result = original(*args, **kwargs)
                    parent.rename(moved)
                    parent.mkdir()
                    return result

                with patch.object(backup, when, change_directory), self.assertRaisesRegex(
                        backup.BackupError, '目录|目标文件已更改'):
                    self.run_op('export')
                self.assertEqual(list(parent.iterdir()), [])
                self.assertEqual(list(moved.iterdir()), [])

    def test_directory_link_added_during_encryption(self):
        chosen = self.home / '已选'
        chosen.mkdir()
        other = self.home / '其他'
        other.mkdir()
        self.path = chosen / '新建.klyncbackup'
        crypto = backup.crypt

        def redirect(*args):
            sealed = crypto(*args)
            chosen.rename(self.home / '原件')
            chosen.symlink_to(other, target_is_directory=True)
            return sealed

        with patch.object(backup, 'crypt', redirect), self.assertRaisesRegex(backup.BackupError, '目录|链接'):
            self.run_op('export')
        self.assertFalse(list(other.iterdir()))

    def test_password_prompt_protects_new_file_and_equal_size_rewrite(self):
        for exists in (False, True):
            self.path = self.home / ('prompt-%s.klyncbackup' % exists)
            if exists:
                self.path.write_bytes(b'earlier')
            before = self.path.stat() if exists else None
            selection = backup.transfer(dict(op='export_target', path=str(self.path)), self.home)
            self.assertEqual(set(selection), {'targetState', 'targetExists'})
            self.assertIs(selection['targetExists'], exists)
            self.assertRegex(selection['targetState'], r'^[0-9a-f]{64}$')
            self.path.write_bytes(b'changed')
            if exists:
                os.utime(self.path, ns=(before.st_atime_ns, before.st_mtime_ns))
            with self.subTest(exists=exists), self.assertRaisesRegex(backup.BackupError, '目标文件'):
                self.run_op('export', **selection)
            self.assertEqual(self.path.read_bytes(), b'changed')

    def make_ledger(self):
        folder = self.store / 'Paper'
        folder.mkdir()
        ledger = folder / 'ledger.sqlite3'
        with closing(sqlite3.connect(ledger)) as db:
            paper.schema(db)
            db.commit()
        return ledger

    def test_wal_busy_then_idle_restore_and_undo(self):
        self.run_op('export')
        digest = self.run_op('preview')['digest']
        ledger = self.make_ledger()
        with closing(sqlite3.connect(ledger)) as db:
            self.assertEqual(db.execute('PRAGMA journal_mode=WAL').fetchone(), ('wal',))
            db.execute('PRAGMA wal_autocheckpoint=0')
            db.execute("INSERT INTO accounts VALUES ('USDT','200','0','0',1)")
            db.commit()
            for begin in ('BEGIN IMMEDIATE', 'BEGIN'):
                db.execute(begin)
                db.execute('SELECT * FROM accounts').fetchall()
                with self.assertRaisesRegex(backup.BackupError, '正被使用'):
                    self.run_op('restore', digest=digest)
                self.assertEqual(db.execute('PRAGMA journal_mode').fetchone(), ('wal',))
                db.rollback()
        data = backup.read_ledger(ledger)
        self.assertIn(['USDT', '200', '0', '0', 1], data['accounts'])
        undo = self.run_op('restore', digest=digest)['recovery']
        for suffix in ('', '-wal', '-shm', '-journal'):
            self.assertFalse(Path(str(ledger) + suffix).exists())
        self.path = self.store / 'Backups' / undo
        self.run_op('restore', digest=self.run_op('preview')['digest'])
        self.assertEqual(backup.read_ledger(ledger), data)

    def test_reserved_lock_and_edits_after_recovery_snapshot(self):
        new = backup.snapshot(self.home, False)
        ledger = self.make_ledger()
        old = backup.snapshot(self.home, False)
        with closing(sqlite3.connect(ledger)) as db:
            db.execute('BEGIN IMMEDIATE')
            with self.assertRaisesRegex(backup.BackupError, '正被使用'):
                backup.install(self.home, old, new)
            db.execute("INSERT INTO accounts VALUES ('USDT','100','0','0',1)")
            db.commit()
        with self.assertRaisesRegex(backup.BackupError, '已更改'):
            backup.install(self.home, old, new)
        self.assertEqual(backup.read_ledger(ledger)['accounts'][0][1], '100')

    def test_wal_writer_exit_and_restore_rollback(self):
        new = backup.snapshot(self.home, False)
        ledger = self.make_ledger()
        child = subprocess.run([sys.executable, '-I', '-B', '-c', """
import os, sqlite3, sys
db = sqlite3.connect(sys.argv[1])
assert db.execute('PRAGMA journal_mode=WAL').fetchone() == ('wal',)
db.execute('PRAGMA wal_autocheckpoint=0')
db.execute("INSERT INTO accounts VALUES ('USDT','125','0','0',1)")
db.commit()
db.execute("UPDATE accounts SET cash='1'")
os._exit(74)
""", str(ledger)], timeout=15)
        self.assertEqual(child.returncode, 74)
        self.assertGreater(Path(str(ledger) + '-wal').stat().st_size, 32)
        old = backup.snapshot(self.home, False)
        self.assertEqual(old['ledger']['accounts'][0][1], '125')
        replace = os.replace
        def fail_one_write(source, dest):
            if Path(dest) == self.workspace and not str(source).endswith('.old'):
                raise OSError('synthetic write failure')
            return replace(source, dest)
        with patch.object(os, 'replace', fail_one_write), self.assertRaisesRegex(OSError, 'synthetic'):
            backup.install(self.home, old, new)
        self.assertEqual(backup.read_ledger(ledger), old['ledger'])
        self.assertEqual(json.loads(self.workspace.read_text()), self.sample)

    def test_wal_unknown_index_not_opened_by_snapshot(self):
        ledger = self.make_ledger()
        with closing(sqlite3.connect(ledger)) as db:
            self.assertEqual(db.execute('PRAGMA journal_mode=WAL').fetchone(), ('wal',))
            db.execute('SELECT * FROM accounts').fetchall()
        index = Path(str(ledger) + '-shm')
        index.write_bytes(b'?' * 32768)
        with self.assertRaises(backup.BackupError):
            backup.snapshot(self.home, False)
        self.assertEqual(index.read_bytes(), b'?' * 32768)

    def test_unrecognized_ledger_sidecars_are_preserved(self):
        new = backup.snapshot(self.home, False)
        ledger = self.make_ledger()
        old = backup.snapshot(self.home, False)
        for suffix in ('-wal', '-shm', '-journal'):
            sidecar = Path(str(ledger) + suffix)
            sidecar.write_bytes(b'x' * 32768)
            with self.assertRaises(backup.BackupError):
                backup.install(self.home, old, new)
            self.assertEqual(sidecar.read_bytes(), b'x' * 32768)
            sidecar.unlink()
            sidecar.symlink_to(self.workspace)
            with self.assertRaises(backup.BackupError):
                backup.snapshot(self.home, False)
            self.assertTrue(sidecar.is_symlink())
            sidecar.unlink()

    def test_full_migration_and_undo(self):
        folder = self.store / 'Paper'
        order = dict(op='paper_confirm', source='binance', symbol='ETH/USDT', ccy='USDT',
                     side='buy', price='100', qty='2', revision=0, quoteAt=time.time_ns()//1000000)
        paper.request(order, folder)
        paper.request(dict(order, revision=1, kind='limit', limitPrice='50'), folder)
        self.run_op('export', connections=True)
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o600)
        for private in ['ETH/USDT', '我的分组', 'sample-key-789', self.pw, 'fixture-webhook', '研报.md']:
            self.assertNotIn(private.encode(), self.path.read_bytes())
        self.workspace.write_text('{"watch":[]}')
        self.ai.write_text('{"apiKey":"destination"}')
        (self.config / 'paper-example.json').unlink()
        (self.config / 'alpaca.json').write_text('{"key_id":"old","secret_key":"secret"}')
        (self.config / 'unmanaged.json').write_text('stay')
        self.report.unlink()
        stale = self.report.with_name('本机.md')
        stale.write_text('existing')
        (folder / 'ledger.sqlite3').unlink()
        preview = self.run_op('preview')
        self.assertEqual((preview['watch'], preview['trades'], preview['reports'], preview['scripts']), (1, 1, 1, 1))
        self.assertTrue(preview['connections'])
        self.assertEqual(json.loads(self.workspace.read_text()), {'watch': []})
        result = self.run_op('restore', digest=preview['digest'])
        self.assertEqual(json.loads(self.workspace.read_text()), dict(self.sample, activeScripts=[]))
        self.assertEqual(json.loads(self.ai.read_text())['apiKey'], 'sample-key-789')
        self.assertEqual(self.ai.stat().st_mode & 0o777, 0o600)
        self.assertTrue((self.config / 'paper-example.json').is_file())
        self.assertFalse((self.config / 'alpaca.json').exists())
        self.assertEqual((self.config / 'unmanaged.json').read_text(), 'stay')
        self.assertEqual(self.report.read_text(), '示例报告\n')
        self.assertFalse(stale.exists())
        snap = paper.request({'op':'paper_snapshot', 'ccy':'USDT'}, folder)
        self.assertEqual(len(snap['trades']), 1)
        self.assertEqual(len(paper.request({'op':'paper_pending'}, folder)['pending']), 1)
        self.path = self.store / 'Backups' / result['recovery']
        self.run_op('restore', digest=self.run_op('preview')['digest'])
        self.assertEqual(json.loads(self.workspace.read_text()), {'watch': []})
        self.assertFalse((folder / 'ledger.sqlite3').exists())
        self.assertEqual(stale.read_text(), 'existing')
        self.assertEqual(json.loads(self.ai.read_text())['apiKey'], 'destination')

    def test_fresh_machine(self):
        (self.config / 'alpaca.json').write_text('{"key_id":"id","secret_key":"app-key"}')
        self.run_op('export', connections=True)
        dest = self.home / '新电脑'
        dest.mkdir()
        request = {'path': str(self.path), 'password': self.pw}
        preview = backup.transfer(dict(request, op='preview'), dest)
        self.assertEqual(list(dest.iterdir()), [])
        result = backup.transfer(dict(request, op='restore', digest=preview['digest']), dest)
        store, config = backup.roots(dest)
        self.assertEqual(json.loads((store / 'workspace.json').read_text()), dict(self.sample, activeScripts=[]))
        self.assertEqual(json.loads(self.workspace.read_text()), self.sample)
        self.assertEqual((store / 'ai-reports/示例/研报.md').read_text(), self.report.read_text())
        for source in self.config.glob('*.json'):
            if source.name != 'unmanaged.json':
                self.assertEqual(json.loads((config / source.name).read_text()), json.loads(source.read_text()))
        self.assertFalse((config / 'unmanaged.json').exists())
        undo, _ = backup.load_archive(store / 'Backups' / result['recovery'], self.pw)
        self.assertEqual(undo['workspace'], {'watch': []})
        self.assertEqual(undo['configs'], {})

    def test_report_case_change(self):
        self.report.rename(self.report.with_name('Report.md'))
        self.run_op('export')
        self.report.with_name('Report.md').unlink()
        self.report.with_name('report.md').write_text('previous report')
        self.run_op('restore', digest=self.run_op('preview')['digest'])
        self.assertEqual(self.report.with_name('Report.md').read_text(), '示例报告\n')
        self.assertEqual(len(list(self.report.parent.glob('*.md'))), 1)

    def test_private_connections_opt_in(self):
        self.run_op('export')
        self.ai.write_text('{"apiKey":"local-only"}')
        (self.config / 'dingtalk.json').unlink()
        (self.config / 'sources.json').unlink()
        (self.config / 'scripts.json').unlink()
        preview = self.run_op('preview')
        self.assertFalse(preview['connections'])
        self.run_op('restore', digest=preview['digest'])
        self.assertEqual(json.loads(self.ai.read_text())['apiKey'], 'local-only')
        self.assertFalse((self.config / 'dingtalk.json').exists())
        self.assertTrue((self.config / 'sources.json').exists())
        self.assertTrue((self.config / 'scripts.json').exists())

    def test_password_tampering_and_changed_file(self):
        with self.assertRaises(backup.BackupError):
            self.run_op('export', password='123')
        self.run_op('export')
        token = self.run_op('preview')['digest']
        self.run_op('export')
        data = self.path.read_bytes()
        with self.assertRaises(backup.BackupError):
            self.run_op('restore', digest=token)
        with self.assertRaises(backup.BackupError):
            self.run_op('preview', password='incorrect-password')
        for broken in [b'', data[:-1], bytes([data[0]^1])+data[1:], data[:-1]+bytes([data[-1]^1])]:
            self.path.write_bytes(broken)
            with self.assertRaises(backup.BackupError):
                self.run_op('preview')
        self.assertEqual(json.loads(self.workspace.read_text()), self.sample)
        self.assertFalse((self.store / 'Backups').exists())

    def test_reject_bad_content_and_paths(self):
        original = backup.snapshot(self.home, False)
        for invalid in [dict(original, version=99), dict(original, workspace={'watch':'no'}),
                        dict(original, reports={'../workspace.json': 'oops'}),
                        dict(original, reports={'/tmp/evil.md':'oops'}),
                        dict(original, reports={'foo/../../bar.md':'oops'}),
                        dict(original, reports={'abc/x.py':'oops'}),
                        dict(original, configs={'ai-config.json':{}}),
                        dict(original, connections=True, configs={'dingtalk.json':{'webhook':[]}}),
                        dict(original, connections=True, configs={'custom-sources.json':{'removedBuiltins':[{}]}}),
                        dict(original, connections=True, configs={'custom-sources.json':{'items':{'feed':{'config':{'headers':[]}}}}}),
                        dict(original, configs={'../../unknown':{}}),
                        dict(original, ledger={'accounts':[]})]:
            with self.assertRaises(backup.BackupError):
                backup.validate(invalid)
        self.report.unlink()
        self.report.symlink_to(self.ai)
        with self.assertRaises(backup.BackupError):
            self.run_op('export')
        self.assertFalse(self.path.exists())

    def test_rollback_on_io_error(self):
        self.run_op('export', connections=True)
        token = self.run_op('preview')['digest']
        self.ai.write_text('{"apiKey":"latest"}')
        self.workspace.write_text('{"watch":[]}')
        self.report.write_text('latest')
        replace = os.replace
        failed = []
        def fail_once(src, dst):
            if Path(dst) == self.workspace and not failed:
                failed.append(True)
                raise OSError('disk full')
            return replace(src, dst)
        with patch.object(os, 'replace', fail_once), self.assertRaises((OSError, backup.BackupError)):
            self.run_op('restore', digest=token)
        self.assertTrue(failed)
        self.assertEqual(json.loads(self.ai.read_text())['apiKey'], 'latest')
        self.assertEqual(self.report.read_text(), 'latest')
        self.assertEqual(json.loads(self.workspace.read_text()), {'watch': []})
        self.assertEqual(len(list((self.store / 'Backups').glob('*.klyncbackup'))), 1)


if __name__ == '__main__':
    unittest.main()
