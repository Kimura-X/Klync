"""Run with python3 -B work/client/check-settings-review.py. Offline only."""
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent
sys.path[:0] = [str(ROOT), str(ROOT.parent / "market")]
import market_request as worker
import feeds


class JoiningPool(ThreadPoolExecutor):
    def shutdown(self, **kwargs):
        super().shutdown(wait=True)


class SettingsTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name) / ".config" / "klinechart"
        for p in (patch.dict(os.environ, {"HOME": temp.name}, clear=True),
                  patch.object(worker, "CONFIG_DIR", self.folder),
                  patch.object(worker, "_ALPACA_ENV_FILE", None),
                  patch("socket.getaddrinfo", side_effect=AssertionError("No network in tests"))):
            p.start()
            self.addCleanup(p.stop)
        self.catalog = {x["id"]: x for x in worker.BUILTIN_CATALOG}

    def test_05_10_nonfinite_and_chunks(self):
        sizes = []

        def fake_tencent(url, *args, **kwargs):
            codes = url.split("=")[-1].split(",")
            sizes.append(len(codes))
            lines = []
            for code in codes:
                fields = [""] * 33
                fields[1], fields[3], fields[4] = "test", "105", "100"
                fields[32] = "NaN" if code.endswith("0000") else "5"
                lines.append(f'v_{code}="' + "~".join(fields) + '";')
            return "\n".join(lines)

        items = [{"source": "ashare", "symbol": str(600000 + i)} for i in range(161)]
        with patch.object(worker, "_fetch_text", fake_tencent), patch.object(worker, "_get_fx_rates", return_value={}):
            result = worker.request({"op": "batch_quotes", "items": items})
        json.dumps(result, allow_nan=False)
        self.assertEqual(sizes, [80, 80, 1])
        self.assertEqual(len(result["quotes"]), 161)
        self.assertAlmostEqual(result["quotes"]["ashare:600000"]["pct"], 5)
        self.assertEqual(result["quotes"]["ashare:600160"]["price"], 105)

    def test_turnover_only_for_dated_market_observations(self):
        parts = [''] * 50
        parts[3], parts[6], parts[30], parts[37] = '100', '12', '20261211111530', '213.50'
        tick = worker._stock_print(parts, True)
        self.assertEqual((tick['dayTurnover'], tick['turnoverDay']), (213.5, '20261211'))
        parts[30] = '2026-12-11 11:15:30'
        self.assertEqual(worker._stock_print(parts, False)['turnoverDay'], '20261211')
        for value in ['NaN', '-1', '']:
            parts[37] = value
            self.assertNotIn('dayTurnover', worker._stock_print(parts, False))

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
                    patch.object(worker, 'use_local_paper_key'), patch.object(worker, 'credentials', return_value=('fixture', 'fixture')), \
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

    def test_05_every_daemon_id_gets_a_reply(self):
        def mock_request(args):
            if args["n"] == 1:
                return {"invalid": float("nan")}
            if args["n"] == 2:
                raise RuntimeError("adapter failure")
            return {"ok": True}

        stream = "".join(json.dumps({"id": i, "req": {"n": i}}) + "\n" for i in (1, 2, 3))
        output = io.StringIO()
        with patch.object(worker, "ThreadPoolExecutor", JoiningPool), patch.object(worker, "request", mock_request), \
                patch.object(sys, "stdin", io.StringIO(stream)), patch.object(sys, "stdout", output):
            worker._run_daemon()
        lines = [json.loads(line) for line in output.getvalue().splitlines()]
        self.assertEqual(len(lines), 3)
        responses = {item["id"]: item["res"] for item in lines}
        self.assertTrue(responses[1]["error"] and responses[2]["error"] and responses[3]["ok"])

    def test_40_last_source(self):
        for item in list(self.catalog.values())[1:]:
            worker._save_source_item({**item, "enabled": False})
        with self.assertRaisesRegex(ValueError, "至少"):
            worker._save_source_item({**self.catalog["binance"], "enabled": False})
        enabled = [c["id"] for c in worker._effective_catalog()[0] if c["enabled"]]
        self.assertEqual(enabled, ["binance"])

    def test_41_restore_only_removed_source(self):
        prefs = {"ashare_provider": "eastmoney", "ashare_fqt": 1}
        worker._save_source_item({**self.catalog["ashare"], "name": "custom", "config": prefs})
        worker._save_source_item({**self.catalog["okx"], "enabled": False})
        worker._delete_source_item({"id": "kraken"})
        restored = {x["id"]: x for x in worker._restore_builtin_sources()["catalog"]}
        self.assertEqual(restored["ashare"]["config"], prefs)
        self.assertEqual(restored["ashare"]["name"], "custom")
        self.assertFalse(restored["okx"]["enabled"])
        self.assertTrue(restored["kraken"]["enabled"])

    def test_42_save_forex_and_index(self):
        for sid in ("forex", "crypto_index"):
            before = self.catalog[sid]
            saved = worker._save_source_item({**before, "name": "Renamed"})
            after = next(item for item in saved["catalog"] if item["id"] == sid)
            self.assertEqual(after["name"], "Renamed")
            for key in ("kind", "group", "periods"):
                self.assertEqual(before[key], after[key])

    def test_43_test_message_never_saves(self):
        prefix = worker.DINGTALK_PREFIX + "?access_token="
        worker._save_dingtalk({"enabled": True, "webhook": prefix + "live", "keyword": "live"})
        path = self.folder / "dingtalk.json"
        before = path.read_bytes()
        for code in (0, 1):
            response = io.BytesIO(json.dumps({"errcode": code}).encode())
            with patch.object(worker, "urlopen", return_value=response) as send:
                result = worker._safe_request({"op": "test_dingtalk", "webhook": prefix + "test", "keyword": "draft"})
                request = send.call_args.args[0]
            self.assertEqual(request.full_url, prefix + "test")
            self.assertIn(b"draft", request.data)
            self.assertEqual("error" in result, bool(code))
            self.assertEqual(path.read_bytes(), before)

    def test_44_refresh_and_clear_alpaca(self):
        worker._write_secure_json(self.folder / "paper-local.json", {"key_id": "old-paper-id", "secret_key": "test"})
        worker.use_local_paper_key()
        self.assertEqual(worker.credentials()[0], "old-paper-id")
        saved = worker._save_sources({"alpacaKeyId": "new-local-id", "alpacaSecretKey": "test"})
        self.assertEqual(saved["alpaca"]["keyMask"], worker._mask("new-local-id"))
        self.assertEqual(worker.credentials()[0], "new-local-id")
        worker.use_local_paper_key()
        self.assertEqual(worker.credentials()[0], "new-local-id")
        worker._save_sources({"clearAlpacaCustom": True})
        self.assertEqual(worker.credentials()[0], "old-paper-id")


if __name__ == "__main__":
    unittest.main(verbosity=2)
