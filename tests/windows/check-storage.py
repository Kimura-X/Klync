"""Run only against built resources, a synthetic HOME and an independent Windows data tree."""
from contextlib import closing
from datetime import datetime, timezone
from unittest.mock import patch
import json
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest

tmp = tempfile.TemporaryDirectory()
home = Path(tmp.name) / 'Mac 占位目录'
home.mkdir()
root = Path(tmp.name) / '本机 用户 #1' / 'Klync'
root.mkdir(parents=True)
os.environ.update(HOME=str(home), USERPROFILE=str(home), KLYNC_WINDOWS_ROOT=str(root))
for key in ('APCA_API_KEY_ID', 'APCA_API_SECRET_KEY', 'KLINE_ALPACA_FILE'):
    os.environ.pop(key, None)
sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixture_links import make_link
sys.path.insert(0, str(Path(sys.argv.pop(1)).resolve() / 'backend'))
import market_request as worker


class StorageTests(unittest.TestCase):
    def test_reparse_attribute_alone_prevents_file_access(self):
        from types import SimpleNamespace
        import local_paths
        import stat
        # Junctions and other NTFS reparse entries need no POSIX symlink bit.
        item = SimpleNamespace(st_mode=stat.S_IFDIR, st_file_attributes=stat.FILE_ATTRIBUTE_REPARSE_POINT)
        with patch.object(Path, 'lstat', return_value=item), self.assertRaises(ValueError):
            local_paths.check_path(root, root / 'Paper/ledger.sqlite3')

    def test_no_posix_open_flag_required(self):
        import paper
        flag = getattr(os, 'O_NOFOLLOW', None)
        try:
            if flag is not None:
                del os.O_NOFOLLOW
            state = paper.request({'op': 'paper_snapshot', 'ccy': 'USD'}, root / '无标志')
            self.assertEqual(state['cash'], '100000')
        finally:
            if flag is not None:
                os.O_NOFOLLOW = flag

    def test_ledger_does_not_follow_linked_parent(self):
        import paper
        dest = root / '其他目录'
        dest.mkdir()
        path = root / '账本链接'
        make_link(path, dest, target_is_directory=True)
        with self.assertRaises(ValueError):
            paper.request({'op': 'paper_snapshot', 'ccy': 'USD'}, path)
        self.assertEqual(list(dest.iterdir()), [])

    def test_reject_ambiguous_or_noncanonical_wide_order_ids(self):
        import paper
        import time
        isolated = root / '委托编号'
        with patch.dict(os.environ, KLYNC_WINDOWS_ROOT=str(isolated)):
            paper.request(dict(op='paper_snapshot', ccy='USDT'))
            ledger = isolated / 'Paper/ledger.sqlite3'
            with closing(paper.connect_ledger(ledger)) as db, db:
                db.execute("INSERT INTO sqlite_sequence(name,seq) VALUES ('orders',?)", (2**53 - 1,))
            order = dict(op='paper_confirm', ccy='USDT', source='binance', symbol='ETH/USDT',
                         side='buy', qty='1', kind='limit', limitPrice='1', price='100',
                         quoteAt=int(time.time() * 1000), revision=0)
            result = worker.request(order)
            self.assertEqual(result['pending'][0]['id'], str(2**53))
            cancel = dict(op='paper_cancel', ccy='USDT', revision=1)
            for bad in [2**53, float(2**53), True, None, '+9007199254740992', '09007199254740992',
                        ' 9007199254740992', '9e18', str(2**63), '1', '1' * 5000]:
                with self.subTest(bad=str(bad)[:25]), self.assertRaises(ValueError):
                    worker.request(dict(cancel, orderId=bad))
            self.assertEqual(worker.request(dict(op='paper_pending'))['pending'][0]['id'], str(2**53))
            result = worker.request(dict(cancel, orderId=str(2**53)))
            self.assertEqual(result['pending'], [])
            self.assertEqual(result['history'][0]['id'], str(2**53))
            with closing(paper.connect_ledger(ledger, 'ro')) as db:
                self.assertEqual(db.execute('SELECT id, status FROM orders').fetchone(), (2**53, 'canceled'))

    def test_revision_overflow_cannot_change_sqlite_integer_to_real(self):
        import paper
        isolated = root / '账户版本'
        with patch.dict(os.environ, KLYNC_WINDOWS_ROOT=str(isolated)):
            paper.request(dict(op='paper_snapshot', ccy='USDT'))
            ledger = isolated / 'Paper/ledger.sqlite3'
            with closing(paper.connect_ledger(ledger)) as db, db:
                db.execute("UPDATE accounts SET cash='18', revision=?", (2**63 - 1,))
            with self.assertRaises(ValueError):
                worker.request(dict(op='paper_reset', ccy='USDT', resetCurrency='USDT', revision=str(2**63-1)))
            with closing(paper.connect_ledger(ledger, 'ro')) as db:
                self.assertEqual(db.execute("SELECT cash, revision, typeof(revision) FROM accounts").fetchone(),
                                 ('18', 2**63 - 1, 'integer'))

    def test_exchange_clock_and_dst_boundaries(self):
        from paper_markets import session
        def stamp(s):
            return int(datetime.fromisoformat(s).replace(tzinfo=timezone.utc).timestamp() * 1000)
        for day, utc in [('2026-03-06', '14:30'), ('2026-03-09', '13:30'),
                         ('2026-10-30', '13:30'), ('2026-11-02', '14:30')]:
            opened = stamp(day + 'T' + utc)
            self.assertFalse(session('alpaca', opened - 1)['canMarket'])
            self.assertTrue(session('alpaca', opened)['canMarket'])
        self.assertEqual(session('ashare', stamp('2026-12-15T01:20'))['phase'], 'locked')
        self.assertEqual(session('hkstock', stamp('2026-12-15T04:30'))['phase'], 'break')
        self.assertFalse(session('hkstock', stamp('2026-12-24T04:00'))['canMarket'])
        self.assertFalse(session('alpaca', stamp('2026-12-24T18:00'))['canMarket'])

    def test_stock_fill_requires_exchange_timestamp_and_t_plus_one(self):
        import paper
        folder = root / '股票练习'
        start = int(datetime(2026, 12, 15, 2, tzinfo=timezone.utc).timestamp() * 1000)
        order = dict(op='paper_confirm', source='ashare', symbol='600519', ccy='CNY',
                     side='buy', qty='100', price='10', quoteAt=start, exchangeAt=start,
                     printType='trade', revision=0)
        with patch.object(paper.time, 'time_ns', return_value=start * 1000000):
            with self.assertRaises(ValueError):
                paper.request(dict(order, exchangeAt=start - 91000), folder)
            state = paper.request(order, folder)
            self.assertEqual(state['positions'][0]['available'], '0')
            with self.assertRaises(ValueError):
                paper.request(dict(order, side='sell', revision=1), folder)
        tomorrow = start + 86400000
        with patch.object(paper.time, 'time_ns', return_value=tomorrow * 1000000):
            self.assertEqual(paper.request(dict(order, side='sell', revision=1,
                                              quoteAt=tomorrow, exchangeAt=tomorrow), folder)['positions'], [])

    def test_windows_long_path_uses_locking_vfs_and_safe_uri(self):
        import paper
        path = root / ('中文 %23# ' + 'x' * 150) / ('用户' * 39) / 'ledger.sqlite3'
        with patch.object(paper, 'WINDOWS', True), patch.object(paper.sqlite3, 'connect') as open_db:
            paper.connect_ledger(path, 'ro', timeout=3)
            url = path.as_uri() + '?mode=ro&vfs=win32-longpath'
            self.assertIn('%2523%23', url)
            open_db.assert_called_once_with(url, uri=True, timeout=3)
            open_db.reset_mock()
            open_db.side_effect = [sqlite3.OperationalError('no such vfs: win32-longpath'), object()]
            paper.connect_ledger(path, 'rw', timeout=0)
            self.assertEqual(open_db.call_count, 2)
            open_db.assert_called_with(path.as_uri() + '?mode=rw', uri=True, timeout=0)
            open_db.reset_mock()
            open_db.side_effect = sqlite3.OperationalError('database is locked')
            with self.assertRaises(sqlite3.OperationalError):
                paper.connect_ledger(path)
            self.assertEqual(open_db.call_count, 1)
            open_db.reset_mock()
            open_db.side_effect = None
            paper.connect_ledger(Path('/short/ledger.sqlite3'))
            self.assertNotIn('vfs=', open_db.call_args[0][0])
            with self.assertRaises(ValueError):
                paper.connect_ledger(path, 'rw&nolock=1')

    def test_windows_data_isolation(self):
        self.assertEqual(worker.CONFIG_DIR, root / 'config')
        self.assertEqual(worker.CACHE_DIR, root / 'cache')
        self.assertEqual(worker.ai_research.REPORTS_DIR, root / 'ai-reports')
        self.assertEqual(worker.ai_research.AI_CONFIG_PATH, root / 'config/ai-config.json')
        self.assertEqual(worker.strategy_engine.SCRIPTS_FILE, root / 'config/scripts.json')
        import local_backup
        self.assertEqual(local_backup.roots(root), (root, root / 'config'))
        worker.request({'op': 'paper_snapshot', 'ccy': 'USDT'})
        with closing(sqlite3.connect((root / 'Paper/ledger.sqlite3').as_uri() + '?mode=ro', uri=True)) as db:
            self.assertEqual(db.execute('PRAGMA integrity_check').fetchone(), ('ok',))
        self.assertEqual(list(home.iterdir()), [])


if __name__ == '__main__':
    try:
        unittest.main(verbosity=2)
    finally:
        tmp.cleanup()
