"""Exercise the built overview, calendar and offline cache using only local fixtures."""
from datetime import datetime, timezone
import os
import json
from pathlib import Path
import socket
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

temp = tempfile.TemporaryDirectory()
root = Path(temp.name) / '中文 工作台'
root.mkdir()
os.environ.update(HOME=temp.name, USERPROFILE=temp.name, KLYNC_WINDOWS_ROOT=str(root))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixture_links import make_link
sys.path.insert(0, str(Path(sys.argv.pop(1)).resolve() / 'backend'))
import market_request as worker
hub = worker.market_overview
calendar = hub.market_calendar


def fixture(market, symbol=None):
    return hub._rank(market, [dict(source=hub.BOARD_SOURCES[market], symbol=symbol or 'SH600111',
                         name='示例', pct=1.5, price=10.5)], '合成行情')


class OverviewTests(unittest.TestCase):
    def setUp(self):
        for name in ('getaddrinfo', 'socket.connect'):
            guard = patch('socket.' + name, side_effect=AssertionError("offline only"))
            guard.start()
            self.addCleanup(guard.stop)
        hub._BOARD_STATE.clear()
        hub._CACHE.clear()
        self.cache = root / self._testMethodName / '榜单'

    def test_symlink_cache_never_read_or_written(self):
        target = root.parent / '保留'
        target.mkdir()
        payload = dict(blocked={}, board=dict(fixture('cn', 'UNRELATED'),
                       ts=int(time.time() * 1000), provider=hub.BOARD_LABELS['sina']))
        (target / 'cn.json').write_text(json.dumps(payload), encoding='utf-8')
        original = (target / 'cn.json').read_bytes()
        self.cache.parent.mkdir()
        make_link(self.cache, target, target_is_directory=True)
        self.addCleanup(self.cache.unlink)
        with patch.object(hub, '_ranked_stock', return_value=fixture('cn')):
            self.assertEqual(hub._board('cn', False, self.cache)['gainers'][0]['symbol'], 'SH600111')
            hub._board('us', False, self.cache)
        self.assertEqual(original, (target / 'cn.json').read_bytes())
        self.assertFalse((target / 'us.json').exists())

    def test_provider_failover_restart_offline_and_expiry(self):
        stamp = 1780000000
        query = dict(only='movers', moverMarket='cn')
        def read():
            return hub.get_overview(query, board_cache_dir=self.cache)['movers']
        with patch.object(hub.time, 'time', return_value=stamp), \
                patch.object(hub, '_ranked_stock', side_effect=[hub.FeedError('429'), fixture('cn')]):
            board = read()
            self.assertTrue(board['fallback'])
            self.assertEqual(board['provider'], '东方财富')
        self.assertTrue((self.cache / 'cn.json').is_file())
        hub._BOARD_STATE.clear()
        with patch.object(hub, '_ranked_stock', side_effect=OSError), \
                patch.dict(hub.BOARD_LOADERS, {'zz': lambda: (_ for _ in ()).throw(OSError())}):
            with patch.object(hub.time, 'time', return_value=stamp + 500):
                stale = read()
                self.assertTrue(stale['stale'])
                self.assertEqual(stale['ts'], board['ts'])
            with patch.object(hub.time, 'time', return_value=stamp + 97 * 3600):
                self.assertRaises(hub.FeedError, read)

    def test_calendar_dst_offline_and_future_data(self):
        now = datetime(2026, 12, 18, tzinfo=timezone.utc)
        data = hub.market_macro.snapshot(now)
        for series in ('calendar', 'fx', 'yieldCurve', 'fed'):
            self.assertTrue(data[series]['date'])
        items = data['calendar']['items']
        self.assertTrue(any(row['results'] for row in items))
        self.assertTrue(any(row['ts'] > now.timestamp()*1000 for row in items))
        offsets = set()
        for event in items:
            t = datetime.fromtimestamp(event['ts']/1000, timezone.utc)
            self.assertEqual(event['time'], t.astimezone(calendar.CN).strftime('%Y-%m-%d %H:%M'))
            offsets.add(t.astimezone(calendar.NY).utcoffset().total_seconds()/3600)
            if t > now:
                self.assertFalse(event['results'])
        self.assertEqual(offsets, {-4, -5})
        with patch.object(calendar, '_fetch_text', side_effect=hub.FeedError('断网')):
            self.assertEqual(set(calendar.fetch_calendar()['offline']), {'BLS', 'BEA'})

    def test_bea_calendar_covers_2027_across_annual_estimates_and_dst(self):
        now = datetime(2026, 12, 21, tzinfo=timezone.utc)
        items = [row for row in calendar.calendar(now)['items'] if row['time'].startswith('2027-')]
        self.assertEqual(len([e for e in items if e['agency'] == 'BLS']), 111)
        rows = [e for e in items if e['agency'] == 'BEA']
        self.assertEqual(len(rows), 28)
        self.assertEqual(len({(e['key'], e['period']) for e in rows}), 28)
        self.assertTrue(all(not row['results'] and row['schedule'] == calendar.BEA + '/next-year' for row in rows))
        when = {e['period']:e['time'] for e in rows}
        self.assertEqual(when['2026年第四季度 · 首次估算'], '2027-01-28 21:30')
        self.assertEqual(when['2026年第四季度 · 第三次估算'], '2027-03-31 20:30')
        self.assertEqual(when['2027年第二季度'], '2027-09-22 20:30')
        self.assertEqual(when['2027年11月'], '2027-12-22 21:30')
        markup = ('<tr><th>Year 2027</th></tr><tr><td>January 29 8:30 AM</td>'
                  '<td>GDP (Advance Estimate), 4th Quarter and Year 2026</td><td></td></tr>')
        updated = calendar.calendar(now, list(calendar.parse_bea(markup)))['items']
        same = [r for r in updated if r['period'] == '2026年第四季度 · 首次估算']
        self.assertEqual([row['time'] for row in same], ['2027-01-29 21:30'])
        self.assertTrue(same[0]['live'])
        current = calendar.calendar(datetime(2027, 1, 2, tzinfo=timezone.utc))['items']
        self.assertTrue(all(e['schedule'] == calendar.BEA for e in current if e['agency'] == 'BEA'))

    def test_next_year_override_cache_and_new_year_rollover(self):
        late = datetime(2026, 12, 21, tzinfo=timezone.utc)
        early = datetime(2027, 1, 4, tzinfo=timezone.utc)
        updated = ('<tr><td>Year 2027</td></tr><tr><td>January 29 8:30 AM</td>'
                   '<td>GDP (Advance Estimate), 4th Quarter and Year 2026</td></tr>')
        def dates(now):
            return [row['time'] for row in calendar.fetch_calendar(now)['items']
                    if row['key']=='gdp' and row['period']=='2026年第四季度 · 首次估算']
        lookup = {calendar.BEA_NEXT: updated}
        with patch.object(calendar, '_last', {}), patch.object(calendar, '_fetch_text',
                side_effect=lambda url: lookup.get(url, '')) as get:
            self.assertEqual(dates(late), ['2027-01-29 21:30'])
            lookup.clear()
            self.assertEqual(dates(late), ['2027-01-29 21:30'])
            self.assertEqual(dates(early), ['2027-01-29 21:30'])
            lookup[calendar.BEA] = updated.replace('29 8:30', '26 9:00')
            get.reset_mock()
            self.assertEqual(dates(early), ['2027-01-26 22:00'])
            self.assertNotIn(calendar.BEA_NEXT, [call.args[0] for call in get.call_args_list])

    def test_unknown_release_and_disabled_provider(self):
        self.assertIn('error', worker._safe_request(dict(op='market_overview', only='release', key='other', ts=1)))
        self.assertIn('error', worker._safe_request(dict(op='market_overview', only='movers', moverMarket='../')))
        with patch.object(worker, '_effective_catalog', return_value=([], None)):
            result = worker._safe_request(dict(op='market_overview', only='movers', moverMarket='cn'))
            self.assertIn('未启用', result['error'])


if __name__ == '__main__':
    try:
        unittest.main(verbosity=2)
    finally:
        temp.cleanup()
