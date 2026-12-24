"""Isolated Windows source configuration and failure paths. No network or actual credentials."""
from io import BytesIO
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import threading
from concurrent.futures import ThreadPoolExecutor
import unittest
from unittest.mock import Mock, patch
from urllib.error import URLError

temp = tempfile.TemporaryDirectory()
root = Path(temp.name) / '行情配置 #2'
os.environ.update(HOME=temp.name, USERPROFILE=temp.name, KLYNC_WINDOWS_ROOT=str(root))
for key in ('KLINE_ALPACA_FILE', 'APCA_API_KEY_ID', 'APCA_API_SECRET_KEY'):
    os.environ.pop(key, None)
sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixture_links import make_link
sys.path.insert(0, str(Path(sys.argv.pop(1)).resolve() / 'backend'))
import market_request as worker
import feeds

SECRET = 'fake-credential-never-send'
URL = 'https://fixture.invalid/series/{symbol}?interval={period}'


class SourceTests(unittest.TestCase):
    def setUp(self):
        guard = patch.object(socket.socket, 'connect', side_effect=AssertionError('offline only'))
        guard.start()
        self.addCleanup(guard.stop)
        testroot = root / self._testMethodName
        self.config = testroot / 'config'
        self.config.mkdir(parents=True)
        for item in [patch.dict(os.environ, {'KLYNC_WINDOWS_ROOT': str(testroot)}),
                     patch.object(worker, 'CONFIG_DIR', self.config)]:
            item.start()
            self.addCleanup(item.stop)

    def save(self, **config):
        return worker._safe_request(dict(op='save_source_item', id='offline', name='模拟行情',
            tickers=['ABC'], kind='custom_json', zone='Asia/Shanghai', config=dict(url=URL, **config)
            if 'url' not in config else config))

    def test_us_snapshot_provider_and_trade_time(self):
        from datetime import datetime
        from zoneinfo import ZoneInfo
        asset = dict(source='alpaca', symbol='AAPL')
        zone = ZoneInfo('America/New_York')
        parts = [''] * 27
        parts[1], parts[2], parts[26] = '100', '1', '99'
        parts[21], parts[22], parts[25] = '101', '1', 'Dec 22 04:00 PM'
        now = datetime(2026, 12, 23, 5, 15, tzinfo=zone)
        for ext, hour, expected, day in [('Dec 23 04:02 AM', 4, 101, 23), ('Dec 22 09:00 AM', 16, 100, 22)]:
            parts[24] = ext
            with self.subTest(ext=ext), patch.object(worker, '_fetch_text', return_value='var hq_str_gb_aapl="' + ','.join(parts) + '";'), \
                    patch.object(worker.time, 'time', return_value=now.timestamp()):
                row = worker._quote_chunk([asset], {}, {}, 'utc0')['alpaca:AAPL']
                self.assertEqual(row['price'], expected)
                self.assertEqual(row.get('exchangeAt'), int(datetime(2026, 12, day, hour, 2 if day == 23 else 0, tzinfo=zone).timestamp()*1000))
                self.assertEqual(row.get('provider'), '新浪美股')
        parts[24], parts[25] = 'Jan 04 04:02 AM', 'Dec 31 04:00 PM'
        with patch.object(worker, '_fetch_text', return_value='var hq_str_gb_aapl="' + ','.join(parts) + '";'), \
                patch.object(worker.time, 'time', return_value=datetime(2027, 1, 4, 5, tzinfo=zone).timestamp()):
            row = worker._quote_chunk([asset], {}, {}, 'utc0')['alpaca:AAPL']
            self.assertEqual(row['price'], 101)
            self.assertEqual(row['exchangeAt'], int(datetime(2027, 1, 4, 4, 2, tzinfo=zone).timestamp()*1000))
        for feed in ['iex', 'sip']:
            with self.subTest(feed=feed), patch.object(worker, '_fetch_text', return_value=''), \
                    patch.object(worker, 'use_local_paper_key'), patch.object(worker, 'credentials', return_value=(SECRET, SECRET)), \
                    patch.object(worker, 'get_json', return_value={'AAPL': {'latestTrade': {'p': 102}}}):
                row = worker._quote_chunk([asset], {}, {'alpaca_feed': feed}, 'utc0')['alpaca:AAPL']
                self.assertEqual(row['price'], 102)
                self.assertEqual(row.get('provider'), 'Alpaca ' + feed.upper())

    def test_yahoo_close_snapshot_with_a_later_trade_timestamp(self):
        # New York 15:30 actual bar, then a separate 16:00 price snapshot.
        start = 1797971400
        quote = dict(open=[10, 11], high=[13, 11], low=[9, 11], close=[12, 11], volume=[72, 0])
        meta = dict(regularMarketTime=start + 1801, dataGranularity='1h')
        data = dict(meta=meta, timestamp=[start, start + 1800], indicators={'quote': [quote]})
        with patch.object(feeds, 'get_json', return_value={'chart': {'result': [data]}}):
            for period in ('1h', '2h', '4h', '6h', '8h', '12h'):
                with self.subTest(period=period):
                    bars = feeds.load('yahoo', 'AAPL', period)['bars']
                    self.assertEqual([(r['close'], r['volume']) for r in bars], [(12, 72)])
            # A real trade, another minute or the next full interval must be kept.
            for delta, lag, volume in [(1800, 1, 3), (1800, 60, 0), (3600, 1, 0)]:
                data['timestamp'][-1] = start + delta
                meta['regularMarketTime'] = start + delta + lag
                quote['volume'][-1] = volume
                self.assertEqual(len(feeds.load('yahoo', 'AAPL', '1h')['bars']), 2)

    def test_yahoo_incomplete_latest_bar_is_not_a_fresh_close(self):
        stamps = [1797863400, 1797949800]
        quote = dict(open=[10, 11], high=[13, 15], low=[9, 8], close=[12, None], volume=[72, 42])
        data = dict(meta={'regularMarketPrice': 13}, timestamp=stamps, indicators={'quote': [quote]})
        with patch.object(feeds, 'get_json', return_value={'chart': {'result': [data]}}):
            for field in ['close', 'open', 'high', 'low']:
                q = dict(quote, close=[12, 13])
                q[field] = q[field][:-1] if field != 'close' else [12, None]
                data['indicators']['quote'] = [q]
                with self.subTest(field=field):
                    result = feeds.load('yahoo', 'AAPL', '1d')
                    self.assertIn('末根数据不完整', result['label'])
                    self.assertEqual(result['bars'], [feeds.bar(stamps[0]*1000, 10, 13, 9, 12, 72)])
            data['indicators']['quote'] = [dict(quote, close=[12, 13])]
            result = feeds.load('yahoo', 'AAPL', '1d')
            self.assertEqual(result['label'], 'Yahoo Finance')
            self.assertEqual(len(result['bars']), 2)

    def test_missing_tzdata_reports_startup_reason_before_accessing_files(self):
        # Embedded Python still sees tzdata beside python.exe under -S. Hide
        # the package only in this subprocess, before any ZoneInfo lookup.
        probe = ('import runpy,sys,zoneinfo; zoneinfo.reset_tzpath(()); sys.modules["tzdata"]=None; '
                 'sys.argv=sys.argv[1:]; runpy.run_path(sys.argv[0], run_name="__main__")')
        pending = self.config.parent / '.restore-pending'
        pending.mkdir()
        transaction = pending / 'transaction.json'
        transaction.write_bytes(b'private-fixture')
        raw = json.dumps(dict(id=28, req=dict(op='desktop_ready'))) + '\n'
        result = subprocess.run([sys.executable, '-I', '-B', '-S', '-X', 'utf8', '-c', probe,
                                 worker.__file__, '--daemon'], input=raw, capture_output=True,
                                 encoding='utf-8', timeout=15)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stderr, '')
        self.assertEqual(json.loads(result.stdout), dict(id=28, res=dict(ready=False, reason='timeZones')))
        self.assertEqual(transaction.read_bytes(), b'private-fixture')
        self.assertFalse(list(self.config.iterdir()))

    def test_corrupt_preferences_still_allow_offline_startup_probe(self):
        broken = self.config / 'dingtalk.json'
        broken.write_bytes(b'{"webhook":')
        self.assertIn('error', worker._safe_request(dict(op='get_settings')))
        result = worker._safe_request(dict(op='desktop_ready'))
        self.assertTrue(result.get('ready'))
        self.assertGreaterEqual(result['timeZones'], 7)
        self.assertEqual(broken.read_bytes(), b'{"webhook":')

    def test_batch_preserves_individual_observation_and_provider_times(self):
        start = 1800000000000
        clock = [start]
        calls = []

        def reply(url, params):
            symbol, = json.loads(params['symbols'])
            calls.append(symbol)
            if len(calls) == 2:
                clock[0] += 16000
            return [dict(symbol=symbol, lastPrice='1.5', closeTime=start-500)]

        items = [dict(source='binance', symbol='ETH/USDT')] * 80 + [dict(source='binance', symbol='BTC/USDT')]
        with patch.object(worker.time, 'time', lambda: clock[0] / 1000), \
                patch.object(worker, 'get_json', reply), patch.object(worker, '_get_fx_rates', return_value={}):
            result = worker._batch_quotes(dict(items=items))
        self.assertEqual(calls, ['ETHUSDT', 'BTCUSDT'])
        self.assertEqual(result['ts'], start+16000)
        first = result['quotes']['binance:ETH/USDT']
        self.assertEqual(first.get('observedAt'), start)
        self.assertEqual(first.get('exchangeAt'), start-500)
        self.assertEqual(result['quotes']['binance:BTC/USDT']['exchangeAt'], start-500)

    def test_old_fetch_and_live_tail_cannot_cross_a_source_edit(self):
        for refresh in (False, True):
            worker._clear_bar_cache()
            started, finish = threading.Event(), threading.Event()
            calls = []

            def delayed(*args):
                calls.append(args)
                close = len(calls)
                if close == 1:
                    started.set()
                    if not finish.wait(5):
                        raise AssertionError('new quotes blocked behind obsolete source')
                return {'bars': [{'timestamp': 123, 'close': close}]}

            params = ('offline', 'ABC', '1h', None)
            with self.subTest(refresh=refresh), patch.object(worker, 'load', side_effect=delayed), \
                 ThreadPoolExecutor(max_workers=2) as pool:
                stale = pool.submit(worker._cached_load, *params, refresh)
                self.assertTrue(started.wait(3))
                try:
                    self.assertNotIn('error', self.save())
                    current = pool.submit(worker._cached_load, *params, False)
                    self.assertEqual(current.result(timeout=2)['bars'][0]['close'], 2)
                finally:
                    finish.set()
                with self.assertRaises(worker.FeedError):
                    stale.result(timeout=2)
                self.assertEqual(worker._cached_load(*params, False)['bars'][0]['close'], 2)
                self.assertEqual(len(calls), 2)

    def test_source_switch_wakes_existing_waiters(self):
        worker._clear_bar_cache()
        signal = threading.Event()
        worker._INFLIGHT['test-only'] = [signal, None, None]
        worker._clear_bar_cache()
        self.assertTrue(signal.is_set())

    def test_coalescing_kept_within_unchanged_source(self):
        worker._clear_bar_cache()
        with patch.object(worker, 'load', return_value={'bars': [{'timestamp': 12}]}) as loader:
            with ThreadPoolExecutor(max_workers=4) as pool:
                calls = [pool.submit(worker._cached_load, 'okx', 'ETH/USDT', '1d', None, False) for _ in range(12)]
                self.assertTrue(all(c.result(timeout=3)['bars'][0]['timestamp'] == 12 for c in calls))
            loader.assert_called_once()

    def test_endpoint_binding_and_masking(self):
        result = self.save(apiKey=SECRET, headers={'X-Research-Token': SECRET})
        self.assertNotIn(SECRET, str(result))
        self.assertNotIn('error', result)
        file = self.config / 'custom-sources.json'
        self.assertTrue(self.save()['ok'])
        self.assertEqual(file.read_text().count(SECRET), 2)
        self.assertTrue(self.save(url='https://other.invalid/bars')['ok'])
        self.assertNotIn(SECRET, file.read_text())

    def test_template_authority_and_schemes(self):
        for bad in ('http://localhost.example/', 'http://127.0.0.1.example/', 'https://user:pass@host/',
                    'https://{symbol}/bars', 'https://fixture.invalid:wrong/', 'file:///fake', 'http://localhost:9000@other.invalid'):
            self.assertIn('error', self.save(url=bad))
            with patch.object(feeds, '_http_fetch', return_value=(200, b'[]')) as request:
                with self.assertRaises(feeds.FeedError):
                    feeds.load_custom_json('ABC', '1d', None, 5, {'url': bad}, 'test')
                request.assert_not_called()
        for allowed in ('http://localhost:8090/quotes', 'http://127.0.0.1:9080/data', URL):
            self.assertTrue(self.save(url=allowed).get('ok'))

    def test_damaged_configuration_never_replaced_on_save(self):
        for name, args, payload in [
                ('custom-sources.json', dict(op='restore_builtin_sources'), b'{"items":['),
                ('custom-sources.json', dict(op='delete_source_item', id='test'), b'{"items":[]}'),
                ('dingtalk.json', dict(op='save_dingtalk', enabled=False), b'{"secret":'),
                ('sources.json', dict(op='save_sources', ashare_fqt=2), b'{"fqt":0,"fqt":1}'),
                ('alpaca.json', dict(op='save_sources', alpacaKeyId='fake', alpacaSecretKey=SECRET), b'[]')]:
            config = self.config / name
            config.write_bytes(payload)
            result = worker._safe_request(args)
            self.assertIn('error', result, name)
            self.assertEqual(config.read_bytes(), payload)
            config.unlink()

    def test_temp_file_collision_and_linked_credentials(self):
        other = self.config.parent / '保留.json'
        original = json.dumps({'key_id': SECRET, 'secret_key': SECRET}).encode()
        other.write_bytes(original)
        link = self.config / 'sources.json.tmp'
        make_link(link, other)
        self.assertTrue(worker._safe_request(dict(op='save_sources', ashare_fqt=1)).get('ok'))
        self.assertEqual(other.read_bytes(), original)
        self.assertTrue(link.is_symlink())
        make_link(self.config / 'alpaca.json', other)
        self.assertRaises((ValueError, feeds.FeedError), feeds.credentials)
        self.assertIn('error', worker._safe_request(dict(op='save_sources',clearAlpacaCustom=True)))
        self.assertTrue((self.config / 'alpaca.json').is_symlink())

    def test_sibling_config_directory_never_written(self):
        sibling = self.config.parent.parent / '保留文件夹'
        sibling.mkdir()
        self.config.rmdir()
        make_link(self.config, sibling, target_is_directory=True)
        for op in ('save_dingtalk', 'save_sources', 'restore_builtin_sources'):
            self.assertIn('error', worker._safe_request(dict(op=op)))
        self.assertEqual(list(sibling.iterdir()), [])

    def test_http_failure_never_forwards_private_headers_to_other_origin(self):
        resp = Mock(status=302, will_close=True)
        resp.read.return_value = b''
        resp.getheader.side_effect = lambda name: 'https://other.invalid/data' if name == 'Location' else ''
        conn = Mock()
        conn.getresponse.return_value = resp
        with patch.object(feeds, '_active_proxies', return_value={}), \
             patch.object(feeds, '_checkout_conn', return_value=conn):
            with self.assertRaises((feeds.FeedError, URLError)):
                feeds._http_fetch('https://fixture.invalid/api', {'X-Private': SECRET})
            self.assertEqual(conn.request.call_count, 1)

    def test_proxy_private_headers_are_not_redirectable(self):
        reply = BytesIO(b'[]')
        reply.status, reply.headers = 200, {}
        with patch.object(feeds, '_active_proxies', return_value={'https': 'fixture'}), \
             patch.object(feeds, 'urlopen', return_value=reply) as opener:
            feeds._http_fetch('https://fixture.invalid/data', {'X-Private': SECRET})
            req = opener.call_args.args[0]
            self.assertNotIn(SECRET, str(req.headers))
            self.assertEqual(req.get_header('X-private'), SECRET)


if __name__ == '__main__':
    try:
        unittest.main(verbosity=2)
    finally:
        temp.cleanup()
