"""Exercise failure paths on a real, isolated SQLite file. No production profiles or services."""
from contextlib import closing, contextmanager, nullcontext
import errno
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

backend = Path(sys.argv.pop(1)).resolve() / 'backend'
sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixture_links import make_link
sys.path.insert(0, str(backend))
import local_backup as backup
import paper


def crash_install(root):
    old = backup.snapshot(root, True)
    new = dict(old, workspace={'watch': []}, configs={'ai-config.json': {'apiKey': 'new'}},
               reports={'新文件.md': 'replacement'}, ledger=None)
    move = os.replace

    def crash_on_workspace(src, dst):
        # A process disappearing between the old and new workspace is the worst case.
        if Path(dst) == root / 'workspace.json':
            os._exit(73)
        return move(src, dst)

    with patch.object(os, 'replace', crash_on_workspace):
        backup.install(root, old, new)


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)
        self.root = self.base / 'Windows 中文 # 空格'
        self.root.mkdir()
        env = patch.dict(os.environ, {'KLYNC_WINDOWS_ROOT': str(self.root), 'HOME': str(self.base),
                                     'USERPROFILE': str(self.base)})
        env.start()
        self.addCleanup(env.stop)
        self.workspace = self.root / 'workspace.json'
        self.workspace.write_bytes(b'{"watch":[],"old":true}')
        self.key = self.root / 'config/ai-config.json'
        self.key.parent.mkdir()
        self.key.write_bytes(b'{"apiKey":"OLD-ONLY"}')
        self.report = self.root / 'ai-reports/本地.md'
        self.report.parent.mkdir()
        self.report.write_bytes('保留中文\n'.encode())
        self.ledger = self.root / 'Paper/ledger.sqlite3'
        paper.request(dict(op='paper_snapshot', ccy='USDT'))
        self.old = backup.snapshot(self.root, True)
        self.new = dict(self.old, workspace={'watch': []}, reports={'替换.md': 'text'}, configs={}, ledger=None)

    def assert_original(self):
        self.assertEqual(backup.snapshot(self.root, True), dict(self.old, created=unittest.mock.ANY))
        self.assertEqual(self.workspace.read_bytes(), b'{"watch":[],"old":true}')
        self.assertEqual(self.key.read_bytes(), b'{"apiKey":"OLD-ONLY"}')
        self.assertFalse((self.root / 'ai-reports/新文件.md').exists())

    def test_long_chinese_path_with_percent_spaces_and_fragment_marker(self):
        root = self.base
        while len(str(root)) < 270:
            root = root / ('长目录 + %23 # 研究 ' + 'a' * 50)
        root.mkdir(parents=True)
        with patch.dict(os.environ, {'KLYNC_WINDOWS_ROOT': str(root)}):
            ledger = root / 'Paper/ledger.sqlite3'
            paper.request(dict(op='paper_snapshot', ccy='CNY'))
            self.assertTrue(ledger.is_file())
            local = backup.snapshot(root, True)
            self.assertEqual(local['ledger']['accounts'][0][0], 'CNY')
            backup.install(root, local, self.old)
            self.assertEqual(backup.snapshot(root, True), dict(self.old, created=unittest.mock.ANY))
            backup.install(root, backup.snapshot(root, True), local)
            self.assertEqual(backup.snapshot(root, True), dict(local, created=unittest.mock.ANY))
            self.assertFalse((root / backup.PENDING).exists())

    def test_unsupported_and_ambiguous_paths(self):
        for rel in ['con.md', 'LPT².md', 'a/aux .md', 'COM9.x.md', 'NUL/file.md', 'conout$.md',
                    'invalid./test.md', 'bad /test.md', 'a|b.md', 'a?b.md', 'a:b.md', 'a<b.md',
                    '../report.md', 'C:/foo.md', '\\\\host\\share\\file.md', 'bad*.md']:
            with self.subTest(rel=rel), self.assertRaises(backup.BackupError):
                backup.validate(dict(self.new, reports={rel: 'bad'}))
        for first, second in [('a.md', 'A.md'), ('e\u0301.md', 'É.md'), ('a.md', 'A.md/b.md')]:
            with self.subTest(second=second), self.assertRaises(backup.BackupError):
                backup.validate(dict(self.new, reports={first: 'bad', second: 'bad'}))
        self.assert_original()

    def test_duplicate_json_key_and_version(self):
        with self.assertRaises(backup.BackupError):
            backup.validate(dict(self.old, version=2))
        archive = self.base / 'synthetic.klyncbackup'
        archive.write_bytes(backup.MAGIC + bytes(100))
        body = backup.encode(self.old).replace(b'"reports":{', b'"reports":{"x.md":"one","x.md":"two",')
        with patch.object(backup, 'crypt', return_value=body), self.assertRaises(backup.BackupError):
            backup.load_archive(archive, 'test-only')
        self.assert_original()

    def test_nested_workspace_errors_rejected_during_preview(self):
        cases = Path(__file__).with_name('invalid-workspaces.json')
        for bad in json.loads(cases.read_text(encoding='utf-8')):
            with self.subTest(bad=bad), self.assertRaises(backup.BackupError):
                backup.validate(dict(self.new, workspace=bad))
        self.assert_original()

    def test_workspace_fits_the_v1_archive_limit(self):
        backup.validate(dict(self.new, workspace={'watch': [], 'value': '汉' * (6 * 1024 * 1024)}))
        with patch.object(backup, 'MAX_BYTES', 4096), self.assertRaises(backup.BackupError):
            backup.validate(dict(self.new, workspace={'watch': [], 'value': 'x' * 4096}))
        self.assert_original()

    def test_non_decimal_ledger_cannot_replace_usable_book(self):
        for bad in ['NaN', 'unknown', 'Infinity', '1e9999999']:
            ledger = dict(self.old['ledger'], accounts=[['USDT', bad, '0', '0', 0]])
            with self.subTest(bad=bad), self.assertRaises(backup.BackupError):
                backup.validate(dict(self.new, ledger=ledger))
        self.assert_original()

    def test_incomplete_ledger_rejected_before_any_replacement(self):
        stamp = 1760000000000
        order = [1, 'USDT', 'binance', 'ETH/USDT', 'buy', 'limit', '1', '50', stamp, 'open', stamp, None, '50.05']
        valid = dict(self.old['ledger'], orders=[order], sequence=1)
        backup.validate(dict(self.new, ledger=valid))
        for index, value in [(1, 'EUR'), (1, 'USDC'), (2, None), (3, ''), (6, '-1'), (6, '0'),
                             (7, None), (7, '0'), (8, None), (8, 2**62), (9, 'filled'),
                             (10, None), (11, '1'), (12, '-5')]:
            bad = order.copy()
            bad[index] = value
            with self.subTest(index=index, value=value), self.assertRaises(backup.BackupError):
                backup.validate(dict(self.new, ledger=dict(valid, orders=[bad])))
        market = order.copy()
        market[5], market[7] = 'market', None
        for extra in (dict(accounts=[]), dict(accounts=[['USDT', '1', '0', '0', -1]]),
                      dict(orders=[market]), dict(positions=[['USD','kraken','ETH/USD','1','1']]),
                      dict(positions=[['USDT','binance','ETH/USDT','0','10']])):
            with self.subTest(extra=extra), self.assertRaises(backup.BackupError):
                backup.validate(dict(self.new, ledger=dict(valid, **extra)))
        self.assert_original()

    def test_wal_snapshot_includes_committed_rows_and_blocks_open_readers(self):
        self.check_busy_wal('BEGIN')

    def test_wal_blocks_open_writer(self):
        self.check_busy_wal('BEGIN IMMEDIATE')

    def test_wal_writer_locked_prefetch(self):
        self.check_busy_wal('BEGIN IMMEDIATE', readable=96)

    def test_wal_writer_locked_header(self):
        self.check_busy_wal('BEGIN IMMEDIATE', readable=0)

    def check_busy_wal(self, sql, readable=None):
        original = Path.open
        reads = []

        @contextmanager
        def guarded(path, *args, **kwargs):
            with original(path, *args, **kwargs) as stream:
                if path != Path(str(self.ledger) + '-shm'):
                    yield stream
                    return

                def read(size=-1):
                    reads.append((kwargs.get('buffering'), size))
                    if kwargs.get('buffering') != 0 or not 0 <= size <= readable:
                        raise PermissionError(errno.EACCES, 'locked')
                    return stream.read(size)

                yield unittest.mock.Mock(read=read)

        with closing(sqlite3.connect(self.ledger)) as db:
            self.assertEqual(db.execute('PRAGMA journal_mode=WAL').fetchone(), ('wal',))
            db.execute('PRAGMA wal_autocheckpoint=0')
            db.execute("UPDATE accounts SET cash='201.001200'")
            db.commit()
            updated = backup.snapshot(self.root, True)
            self.assertEqual(updated['ledger']['accounts'][0][1], '201.001200')
            db.execute(sql)
            db.execute('SELECT * FROM accounts').fetchall()
            guard = patch.object(Path, 'open', guarded) if readable is not None else nullcontext()
            with guard, self.assertRaisesRegex(backup.BackupError, '模拟账本正被使用或日志异常'):
                backup.install(self.root, updated, self.new)
            if readable is not None:
                self.assertEqual(reads, [(0, 96)])
            self.assertEqual(db.execute('PRAGMA quick_check').fetchone(), ('ok',))
            db.rollback()
            self.assertEqual(db.execute('PRAGMA journal_mode').fetchone(), ('wal',))
            self.assertFalse((self.root / backup.PENDING).exists())
            self.old = updated
            self.assert_original()
        # A read-only SQLite snapshot may leave WAL files after the last handle closed.
        updated = backup.snapshot(self.root, True)
        backup.install(self.root, updated, self.new)
        for suffix in ('', '-shm', '-wal', '-journal'):
            self.assertFalse(Path(str(self.ledger) + suffix).exists())
        replacement = backup.snapshot(self.root, True)
        backup.install(self.root, replacement, updated)
        self.assertEqual(backup.snapshot(self.root, True)['ledger'], updated['ledger'])

    def test_crashed_wal_writer_then_interrupted_restore_preserves_latest_commit(self):
        child = subprocess.run([sys.executable, '-I', '-B', '-X', 'utf8', '-c', """
import os, sqlite3, sys
db = sqlite3.connect(sys.argv[1])
assert db.execute('PRAGMA journal_mode=WAL').fetchone() == ('wal',)
db.execute('PRAGMA wal_autocheckpoint=0')
db.execute("UPDATE accounts SET cash='150.00005001'")
db.commit()
db.execute("UPDATE accounts SET cash='1'")
os._exit(74)
""", str(self.ledger)], timeout=15)
        self.assertEqual(child.returncode, 74)
        self.assertGreater(Path(str(self.ledger) + '-wal').stat().st_size, 32)
        updated = backup.snapshot(self.root, True)
        self.assertEqual(updated['ledger']['accounts'][0][1], '150.00005001')
        args = [sys.executable, '-I', '-B', '-X', 'utf8', __file__, str(backend.parent), '--crash']
        self.assertEqual(subprocess.run(args, timeout=15).returncode, 73)
        self.assertFalse(self.workspace.exists())
        backup.recover_pending(self.root)
        backup.recover_pending(self.root)
        self.assertEqual(backup.snapshot(self.root, True)['ledger'], updated['ledger'])

    def test_unrecognized_sqlite_sidecars_never_deleted(self):
        for suffix in ('-shm', '-wal', '-journal'):
            sidecar = Path(str(self.ledger) + suffix)
            sidecar.write_bytes(b'preserve')
            with self.subTest(suffix=suffix), self.assertRaises(backup.BackupError):
                backup.install(self.root, self.old, self.new)
            self.assertEqual(sidecar.read_bytes(), b'preserve')
            sidecar.unlink()
        self.assert_original()

    def test_unknown_shared_memory_file_next_to_wal_database_survives(self):
        with closing(sqlite3.connect(self.ledger)) as db:
            db.execute('PRAGMA journal_mode=WAL')
        index = Path(str(self.ledger) + '-shm')
        for raw in (b'unknown' * 3, b'X' * 32768):
            index.write_bytes(raw)
            with self.subTest(size=len(raw)), self.assertRaises(backup.BackupError):
                backup.install(self.root, self.old, self.new)
            self.assertEqual(index.read_bytes(), raw)
            self.assertTrue(self.ledger.is_file())

    def test_locked_sqlite_without_journal(self):
        with closing(sqlite3.connect(self.ledger)) as db:
            db.execute('BEGIN IMMEDIATE')
            with self.assertRaises(backup.BackupError):
                backup.install(self.root, self.old, self.new)
            db.rollback()
        self.assert_original()

    def test_linked_sqlite_sidecar_rejected_before_open(self):
        journal = self.ledger.with_name(self.ledger.name + '-journal')
        make_link(journal, self.base / 'missing')
        try:
            with self.assertRaises(backup.BackupError):
                backup.snapshot(self.root, True)
        finally:
            journal.unlink()
        self.assert_original()

    def test_incomplete_recovery_blocks_further_ledger_writes(self):
        import market_request as worker
        pending = self.root / '.restore-pending'
        pending.mkdir()
        # A failed rollback must not allow fresh paper/config writes onto mixed data.
        self.assertIn('error', worker._safe_request({'op': 'paper_snapshot', 'ccy': 'USD'}))
        self.assertIn('error', worker._safe_request({'op': 'save_sources', 'ashare_provider': 'sina'}))
        self.assert_original()

    def test_export_preserves_previous_archive_on_full_disk(self):
        output = self.base / '现有.klyncbackup'
        output.write_bytes(b'previous')
        with patch.object(backup, 'crypt', side_effect=lambda op, pw, header, data: bytes(28 + len(data))), \
             patch.object(backup, 'write_file', side_effect=OSError(errno.ENOSPC, 'disk full')):
            with self.assertRaises(OSError):
                backup.save_archive(output, self.old, 'test-only')
        self.assertEqual(output.read_bytes(), b'previous')
        self.assert_original()

    @unittest.skipUnless(os.name == 'nt', 'requires a Windows directory junction')
    def test_backup_rejects_junction_above_the_selected_directory(self):
        import _winapi
        target = self.base / '目标目录'
        folder = target / '子目录'
        folder.mkdir(parents=True)
        link = self.base / '联接'
        try:
            _winapi.CreateJunction(str(target), str(link))
        except PermissionError:
            self.skipTest('Windows refused creating a test junction')
        self.addCleanup(link.rmdir)
        sample = folder / '原件.klyncbackup'
        sample.write_bytes(b'unchanged')
        for op in ('export_target', 'preview', 'restore'):
            path = link / folder.name / ('新建.klyncbackup' if op == 'export_target' else sample.name)
            with self.subTest(op=op), self.assertRaisesRegex(backup.BackupError, '链接|重解析点'):
                backup.transfer(dict(op=op, path=str(path), password='test-only'), self.root)
        self.assertEqual(list(folder.iterdir()), [sample])
        self.assertEqual(sample.read_bytes(), b'unchanged')
        self.assert_original()

    def test_recreated_export_directory_does_not_receive_new_backup(self):
        folder = self.base / '保存位置'
        folder.mkdir()
        moved = self.base / '原位置'
        output = folder / '全新.klyncbackup'
        selected = backup.transfer(dict(op='export_target', path=str(output)), self.root)

        def change_directory(op, password, header, data):
            folder.rename(moved)
            folder.mkdir()
            return bytes(28 + len(data))

        with patch.object(backup, 'crypt', change_directory), self.assertRaisesRegex(
                backup.BackupError, '目录|目标文件已更改'):
            backup.transfer(dict(op='export', path=str(output), password='test-only', **selected), self.root)
        self.assertEqual(list(moved.iterdir()), [])
        self.assertEqual(list(folder.iterdir()), [])
        self.assert_original()

    def test_export_accepts_prior_edits_but_not_a_rewrite_after_selection(self):
        output = self.base / '修改过的备份.klyncbackup'
        output.touch()
        # Give creation and last change distinct timestamps on Windows.
        time.sleep(0.02)
        output.write_bytes(b'earlier')
        old = output.stat()
        select = dict(op='export_target', path=str(output))
        selected = backup.transfer(select, self.root)
        self.assertTrue(selected['targetExists'])
        self.assertEqual(backup.transfer(select, self.root), selected)
        output.write_bytes(b'changed')
        os.utime(output, ns=(old.st_atime_ns, old.st_mtime_ns))
        with self.assertRaisesRegex(backup.BackupError, '输入密码期间目标文件已更改'):
            backup.transfer(dict(select, op='export', password='test-only', **selected), self.root)
        self.assertEqual(output.read_bytes(), b'changed')
        self.assert_original()

    def test_export_does_not_replace_a_new_or_modified_destination(self):
        output = self.base / '上次导出.klyncbackup'
        request = dict(op='export', path=str(output), password='test-only')
        for existing in (False, True):
            if existing:
                output.write_bytes(b'earlier')
            old = output.stat() if output.exists() else None
            selected = backup.transfer(dict(op='export_target', path=str(output)), self.root)
            self.assertIs(selected.get('targetExists'), existing)
            request.update(selected)

            def concurrent_write(op, password, header, data):
                output.write_bytes(b'changed')
                if old:
                    os.utime(output, ns=(old.st_atime_ns, old.st_mtime_ns))
                return bytes(28 + len(data))

            with self.subTest(existing=existing), patch.object(backup, 'crypt', side_effect=concurrent_write):
                with self.assertRaises(backup.BackupError):
                    backup.transfer(request, self.root)
                self.assertEqual(output.read_bytes(), b'changed')
            output.unlink(missing_ok=True)
        self.assert_original()

    def test_export_can_replace_an_unchanged_archive_but_undo_cannot_clobber_one(self):
        output = self.base / '同一位置.klyncbackup'
        output.write_bytes(b'previous')
        with patch.object(backup, 'crypt', side_effect=lambda op, pw, header, data: bytes(28 + len(data))):
            request = dict(op='export', path=str(output), password='test-only')
            with self.assertRaisesRegex(backup.BackupError, '目标文件已更改'):
                backup.transfer(request, self.root)
            request.update(backup.transfer(dict(op='export_target', path=str(output)), self.root))
            backup.transfer(request, self.root)
            first = output.read_bytes()
            self.assertTrue(first.startswith(backup.MAGIC))
            # The internal automatic backup always expects a new destination.
            with self.assertRaises(backup.BackupError):
                backup.save_archive(output, self.old, 'test-only')
            self.assertEqual(output.read_bytes(), first)
        self.assert_original()

    def test_aliases_of_managed_files_are_not_silently_omitted_or_replaced(self):
        alias = self.root / 'config/SOURCES.JSON'
        alias.write_bytes(b'{"preferred":"keep"}')
        with self.assertRaises(backup.BackupError):
            backup.snapshot(self.root, False)
        self.assertEqual(alias.read_bytes(), b'{"preferred":"keep"}')
        alias.unlink()
        # This upper-case extension is outside v1, but aliases the destination
        # report on the case-insensitive volume used by Windows.
        other = self.report.parent / 'LOCAL.MD'
        other.write_bytes(b'outside v1')
        new = dict(self.new, reports={'local.md': 'new'})
        with self.assertRaises(backup.BackupError):
            backup.install(self.root, self.old, new)
        self.assertEqual(other.read_bytes(), b'outside v1')
        self.assert_original()

    def test_case_only_rename_replaces_one_report(self):
        self.report.rename(self.report.with_name('Report.md'))
        old = backup.snapshot(self.root, True)
        new = dict(self.new, reports={'report.md': 'new'})
        backup.install(self.root, old, new)
        self.assertEqual((self.report.parent / 'report.md').read_bytes(), b'new')
        self.assertEqual(len(list(self.report.parent.iterdir())), 1)

    def test_external_change_after_automatic_backup_kept(self):
        # Replacing what was saved five seconds earlier could lose a concurrent edit.
        self.report.write_bytes(b'edited by another process')
        with self.assertRaises(backup.BackupError):
            backup.install(self.root, self.old, self.new)
        self.assertEqual(self.report.read_bytes(), b'edited by another process')
        self.assertEqual(self.workspace.read_bytes(), b'{"watch":[],"old":true}')
        self.assertFalse((self.root / backup.PENDING).exists())

    def test_rollback_stops_for_missing_or_changed_original(self):
        pending = self.root / backup.PENDING
        pending.mkdir()
        move = pending / '0.old'
        digest = backup.file_hash(self.workspace)
        self.workspace.replace(move)
        self.workspace.write_bytes(b'{"watch":[]}')
        plan = [['workspace.json', True, backup.file_hash(self.workspace), digest]]
        (pending / 'transaction.json').write_bytes(backup.encode(plan))
        original = move.read_bytes()
        move.write_bytes(b'incomplete')
        with self.assertRaises(backup.BackupError):
            backup.recover_pending(self.root)
        move.unlink()
        with self.assertRaises(backup.BackupError):
            backup.recover_pending(self.root)
        self.assertTrue(pending.is_dir())
        move.write_bytes(original)
        backup.recover_pending(self.root)
        self.assert_original()

    def test_injected_journal_file_never_removed(self):
        pending = self.root / backup.PENDING
        pending.mkdir()
        plan = [['workspace.json', True, None]]
        (pending / 'transaction.json').write_bytes(backup.encode(plan))
        extra = pending / '378.old'
        extra.write_bytes(b'unknown')
        with self.assertRaises(backup.BackupError):
            backup.recover_pending(self.root)
        self.assertEqual(extra.read_bytes(), b'unknown')

    def test_cleanup_failure_after_commit_is_not_a_failed_restore(self):
        from tempfile import TemporaryDirectory
        cleanup = TemporaryDirectory.cleanup

        def locked(tmp):
            cleanup(tmp)
            raise PermissionError('directory in use')

        with patch.object(TemporaryDirectory, 'cleanup', locked):
            self.assertTrue(backup.install(self.root, self.old, self.new))
        self.assertEqual(json.loads(self.workspace.read_bytes()), {'watch': []})
        self.assertFalse((self.root / backup.PENDING).exists())

    def test_key_rescan_failure_cannot_hide_successful_commit(self):
        import market_request as worker
        with patch.object(backup, 'transfer', return_value={'recovery': 'fixture.klyncbackup'}), \
             patch.object(worker, 'use_local_paper_key', side_effect=ValueError('invalid config')):
            reply = worker._native_transfer({'op': 'restore'})
        self.assertEqual(reply.get('recovery'), 'fixture.klyncbackup')
        self.assertTrue(reply.get('checkSettings'))
        self.assertNotIn('error', reply)

    def test_disk_full_before_install(self):
        with patch.object(backup, 'write_file', side_effect=OSError(errno.ENOSPC, 'disk full')):
            with self.assertRaises((OSError, backup.BackupError)):
                backup.install(self.root, self.old, self.new)
        self.assert_original()

    def test_file_in_use_mid_install(self):
        original = os.replace
        calls = []

        def fail_once(src, dst):
            if Path(dst) == self.workspace and not calls:
                calls.append(True)
                raise PermissionError('file in use')
            return original(src, dst)
        with patch.object(os, 'replace', fail_once), self.assertRaises((OSError, backup.BackupError)):
            backup.install(self.root, self.old, self.new)
        self.assertTrue(calls)
        self.assert_original()

    def test_every_move_can_be_interrupted_during_install_and_rollback(self):
        class PowerLoss(BaseException):
            pass

        move = os.replace
        pending = self.root / backup.PENDING

        def interrupt(operation, after):
            seen = []

            def stop(src, dst):
                if len(seen) == after or (after is None and Path(src) == pending):
                    raise PowerLoss()
                seen.append(Path(dst))
                move(src, dst)

            try:
                with patch.object(os, 'replace', stop):
                    operation()
            except PowerLoss:
                return True
            return False

        def install():
            backup.install(self.root, self.old, self.new)

        def recover():
            backup.recover_pending(self.root)

        # Cut the power before every move, including journal activation and commit.
        for i in range(64):
            if not interrupt(install, i):
                self.assertGreater(i, 5)
                break
            recover()
            recover()
            self.assert_original()
        else:
            self.fail('installation never committed')

        # The completed data is now the starting point. Crash the reverse transfer
        # immediately before commit, and interrupt every step of its own rollback.
        newer = backup.snapshot(self.root, True)
        for i in range(64):
            self.assertTrue(interrupt(lambda: backup.install(self.root, newer, self.old), None))
            cut = interrupt(recover, i)
            recover()
            recover()
            self.assertEqual(backup.snapshot(self.root, True), dict(newer, created=unittest.mock.ANY))
            self.assertFalse(pending.exists())
            if not cut:
                self.assertGreater(i, 5)
                break
        else:
            self.fail('rollback never finished')

    def test_crash_then_worker_start_recovers_before_serving(self):
        args = [sys.executable, '-I', '-B', '-X', 'utf8']
        child = subprocess.run([*args, __file__, str(backend.parent), '--crash'], timeout=15)
        self.assertEqual(child.returncode, 73)
        self.assertFalse(self.workspace.exists())
        daemon = [*args, str(backend / 'market_request.py'), '--daemon']
        for _ in range(2):
            line = json.dumps({'id': 1, 'req': {'op': 'get_settings'}}).encode() + b'\n'
            result = subprocess.run(daemon, input=line, stdout=subprocess.PIPE, check=True, timeout=15)
            self.assertIn('catalog', json.loads(result.stdout)['res'])
            self.assert_original()


if __name__ == '__main__':
    if sys.argv[1:] == ['--crash']:
        root = Path(os.environ['KLYNC_WINDOWS_ROOT'])
        if root.name != 'Windows 中文 # 空格' or root.parent != Path(os.environ['HOME']):
            raise SystemExit('isolated fixture required')
        crash_install(root)
    else:
        unittest.main(verbosity=2)
