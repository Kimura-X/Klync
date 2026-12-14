"""Offline regressions for #23, #25–27. No network or real script store."""
import math
import unittest
from unittest.mock import patch

import strategy_engine as engine


def bars(prices):
    return [
        dict(timestamp=1700000000000 + i * 60000, open=p, high=p, low=p, close=p, volume=1)
        for i, p in enumerate(prices)
    ]


def evaluate(script, prices):
    return engine.execute_script(script, lambda *args: {"bars": bars(prices)})


BOLL = next(s for s in engine.DEFAULT_TEMPLATES if s["id"] == "tpl_py_boll")


class StrategyReview(unittest.TestCase):
    def test_flat_bollinger_no_trade(self):
        result = evaluate(BOLL, [100] * 40)
        self.assertEqual(result["markers"], [])
        self.assertIsNone(result["backtest"])

    def test_bollinger_entry_and_exit(self):
        result = evaluate(BOLL, [100] * 25 + [75, 100, 110, 130, 140, 150])
        self.assertEqual([(m["index"] + 1, m["text"]) for m in result["markers"]], [(27, "低吸"), (29, "止盈")])
        bt = result["backtest"]
        self.assertEqual(bt["totalReturnPct"], 29.9)
        self.assertEqual(bt["tradeCount"], 1)
        self.assertIsNone(bt["openPosition"])

    def test_only_pristine_saved_bollinger_is_upgraded(self):
        old_code = BOLL["code"].replace("upper, lower = upper.values, lower.values\n", "").replace("range(20,", "range(21,")
        for suffix in ("", "\n# customization"):
            saved = {**BOLL, "name": "my version", "code": old_code + suffix}
            with patch.object(engine, "_read_scripts_store", return_value=[saved]):
                item = next(t for t in engine.list_scripts()["items"] if t["id"] == saved["id"])
            self.assertEqual(item["name"], "my version")
            self.assertEqual(item["code"], saved["code"] if suffix else BOLL["code"])

    def test_ambiguous_series_truth_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "series.values"):
            engine.run_python("if ta.sma(close, 2) > 0:\n    ctx.buy(0)", bars([100] * 5))

    def test_conditional_assignment_is_rejected_with_line_number(self):
        for assignment in ("ok := true", "ok = true", "[m,u,l] = ta.bb(close, 2, 1)"):
            with self.subTest(assignment=assignment), self.assertRaisesRegex(ValueError, "第 3 行.*条件赋值"):
                engine.run_pine('ok = false\nif close < 0\n    ' + assignment + '\nif ok\n    strategy.entry("L", strategy.long)', bars([100, 95, 90, 85, 80]))

    def test_short_orders_are_not_closes(self):
        with self.assertRaisesRegex(ValueError, "第 2 行.*做空"):
            engine.run_pine('if bar_index == 0\n    strategy.entry("S", strategy.short)\nif bar_index == 4\n    strategy.close("S")', bars([100, 95, 90, 85, 80]))

    def test_when_is_combined_with_if(self):
        script = 'if close > 0\n    strategy.entry("L", strategy.long, when=bar_index == 2)\nif close > 0\n    strategy.close("L", when=bar_index == 4)'
        result = engine.run_pine(script, bars([100, 95, 90, 85, 80]))
        self.assertEqual([m["index"] for m in result["markers"]], [2, 4])

    def test_small_net_win_and_loss(self):
        for price, delta in [(100.104, 4), (100.096, -4)]:
            with self.subTest(price=price):
                bt = engine.run_python("ctx.buy(0)\nctx.sell(4)", bars([100] * 4 + [price]))["backtest"]
                self.assertEqual(bt["finalEquity"], 100000 + delta)
                self.assertEqual(bt["trades"][0]["pnlPct"], delta / 1000)
                self.assertEqual((bt["winCount"], bt["lossCount"]), (1, 0) if delta > 0 else (0, 1))
                self.assertEqual(bt["winRatePct"], 100 if delta > 0 else 0)

    def test_every_bundled_template(self):
        for item in engine.DEFAULT_TEMPLATES:
            with self.subTest(template=item["id"]):
                result = evaluate(item, [100 + 10 * math.sin(t / 10) for t in range(500)])
                self.assertEqual(result["barCount"], 500)
                self.assertTrue(result["plots"] or result["segments"])


if __name__ == "__main__":
    unittest.main()
