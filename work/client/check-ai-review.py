"""Run python3 -B check-ai-review.py. No local credentials, services or portfolio files."""
import io
import sys
import types
import unittest
from unittest.mock import patch

with patch.dict(sys.modules, {"feeds": types.SimpleNamespace(
    FeedError=ValueError, load=None, fetch_crypto_index_quotes=None, supports_chart_period=lambda *_: True
)}):
    import ai_research as ai


class ResearchReview(unittest.TestCase):
    def setUp(self):
        self.config = {"provider": "deepseek", "apiKey": "placeholder-only"}
        for target, attrs in (
            (ai, {"_read_json": lambda _: dict(self.config),
                  "_write_secure_json": lambda _, record: self.config.update(record),
                  "feeds_load": self.load_bars}),
            (ai.urllib.request, {"urlopen": self.mock_request}),
        ):
            override = patch.multiple(target, **attrs)
            override.start()
            self.addCleanup(override.stop)
        self.requests, self.periods = [], []

    def mock_request(self, request, **kwargs):
        self.requests.append(request)
        if request.get_method() == "GET":
            return io.BytesIO(b'{"data":[{"id":"fixture"}]}')
        return io.BytesIO(b'data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n')

    def load_bars(self, source, symbol, period, *args):
        self.periods.append(period)
        return {"bars": [{"high": 105, "low": 97, "close": 102}] * 24}

    def test_30_key_bound_to_service(self):
        ai.list_ai_models({"apiKey": "", "baseUrl": "https://api.deepseek.com/v1/"})
        original = self.requests[0]
        self.assertEqual(original.get_header("Authorization"), "Bearer placeholder-only")
        self.assertNotIn("Authorization", original.headers)  # never forward on redirects
        for form in ({"provider": "openai"}, {"protocol": "gemini"},
                     {"baseUrl": "https://other.invalid/v1"}, {"baseUrl": "https://api.deepseek.com/other"}):
            with self.subTest(form=form):
                with self.assertRaises(ValueError):
                    ai.list_ai_models(form)
                with self.assertRaises(ValueError):
                    ai.test_ai_config(form)
        self.assertEqual(len(self.requests), 1)
        ai.save_ai_config({"provider": "openai", "apiKey": ""})
        self.assertEqual(self.config["apiKey"], "")
        ai.save_ai_config({"baseUrl": "https://other.invalid/v1", "apiKey": "new-placeholder"})
        ai.save_ai_config({"defaultSkill": "test"})
        self.assertEqual(self.config["apiKey"], "new-placeholder")
        ai.save_ai_config({"baseUrl": "https://next.invalid/v1"})
        self.assertEqual(self.config["apiKey"], "")

    def test_36_local_switch_without_secret(self):
        for previous_key in ("", "placeholder-only"):
            self.config["apiKey"] = previous_key
            for form in ({"provider": "ollama"}, {"provider": "custom", "fastModel": "local",
                                                  "baseUrl": "http://127.0.0.1:8000/v1"}):
                self.assertEqual(ai.list_ai_models(form)["models"], ["fixture"])
                self.assertEqual(ai.test_ai_config(form)["reply"], "OK")
                self.assertNotIn("apiKey", ai.get_ai_config())
                self.assertEqual(self.config["apiKey"], previous_key)
        self.assertTrue(all(not r.has_header("Authorization") for r in self.requests))
        ai.save_ai_config({"provider": "ollama"})
        self.assertFalse(ai.get_ai_config()["requiresKey"])
        self.assertEqual(self.config["apiKey"], "")

    def test_31_32_freshness_and_timeframe(self):
        ctx = {"source": "alpaca", "symbol": "AAPL", "period": "15m", "quote": {"price": 115}}
        packed = ai.pack_context(ctx)
        self.assertEqual(self.periods, ["15m"])
        self.assertTrue(ai._matches_ai_snapshot(packed, ctx))
        for changed in ({"symbol": "MSFT"}, {"period": "1h"}, {"source": "other"},
                        {"quote": {"price": 100}}, {"bars": [{"close": 110}]}):
            self.assertFalse(ai._matches_ai_snapshot(packed, dict(ctx, **changed)))
        packed["packedAt"] -= 31000
        self.assertFalse(ai._matches_ai_snapshot(packed, ctx))
        with patch.object(ai, "feeds_load", side_effect=ValueError):
            self.assertIn("15m 周期 K 线不足", ai.pack_context(ctx)["markdown"])

    def test_34_35_all_positions_and_privacy(self):
        portfolio = [{"symbol": "P" + str(i), "qty": 1, "cost": 50} for i in range(1, 32)]
        ctx = {"source": "alpaca", "symbol": "AAPL", "period": "1h"}
        packed = ai.pack_context(dict(ctx, portfolio=portfolio))
        self.assertIn("P31 (", packed["markdown"])
        self.assertIn("31仓", packed["badges"][-1]["label"])
        self.assertFalse(ai._matches_ai_snapshot(packed, ctx))
        self.assertNotIn("持仓", ai.pack_context(ctx)["markdown"])


if __name__ == "__main__":
    unittest.main()
