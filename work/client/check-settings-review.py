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
