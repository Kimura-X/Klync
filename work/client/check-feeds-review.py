"""Offline regression checks. Run with python3 -B work/client/check-feeds-review.py."""
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "market"))
import feeds
import market_overview as hub


class MarketReview(unittest.TestCase):
    def setUp(self):
        # Fail before contacting an upstream even if a mock is missed.
        guard = patch.object(feeds, "_http_fetch", side_effect=AssertionError("unexpected HTTP"))
        guard.start()
        self.addCleanup(guard.stop)

    def test_proxy_discovery_on_first_request(self):
        with patch.object(feeds, '_PROXY_CACHE', dict(feeds._PROXY_CACHE)), \
             patch.object(feeds.time, 'monotonic', side_effect=[0.02, 1, 16]), \
             patch.object(feeds, 'getproxies', side_effect=[{'https': 'example'}, {}]) as discover:
            self.assertEqual(feeds._active_proxies(), {'https': 'example'})
            self.assertEqual(feeds._active_proxies(), {'https': 'example'})
            self.assertEqual(feeds._active_proxies(), {})
            self.assertEqual(discover.call_count, 2)

    def test_sina_china_calendar(self):
        samples = [("2026-11-27", 101), ("2026-11-30", 112),
                   ("2026-12-01", 123), ("2026-12-02", 134)]
        raw = [dict(day=day, open=v, high=v, low=v, close=v, volume=10) for day, v in samples]
        with patch.object(feeds, "get_json", return_value=raw):
            for period, boundary, close, volume in (
                ("1w", "2026-11-23", 101, 10),
                ("1M", "2026-11-01", 112, 20),
            ):
                bars, _, _ = feeds.load_china("002475", period, None, 500, {"ashare_provider": "sina"})
                self.assertEqual(len(bars), 2)
                self.assertEqual(bars[0], feeds.bar(feeds.cn_ms(boundary), 101, close, 101, close, volume))
                self.assertEqual(bars[1]["close"], 134)
                older, _, _ = feeds.load_china("002475", period, bars[1]["timestamp"], 500,
                                               {"ashare_provider": "sina"})
                self.assertEqual(older, bars[:1])

    def test_quarter_boundary_and_utc(self):
        samples = [("2026-03-31", 105), ("2026-04-01", 110)]
        data = [dict(day=d, open=v, close=v, high=v, low=v, volume=10) for d, v in samples]
        with patch.object(feeds, "get_json", return_value=data):
            bars, _, _ = feeds.load_china("002475", "3M", None, 500, {"ashare_provider": "sina"})
        self.assertEqual([b["timestamp"] for b in bars],
                         [feeds.cn_ms("2026-01-01"), feeds.cn_ms("2026-04-01")])
        # The same instants both fall in Q1 on a UTC exchange.
        utc_bars = feeds._aggregate_daily_bars(
            [feeds.bar(feeds.cn_ms(d), v, v, v, v, 10) for d, v in samples], "3M")
        self.assertEqual(len(utc_bars), 1)
        self.assertEqual(utc_bars[0]["volume"], 20)

    def test_spot_does_not_request_futures(self):
        with patch.object(feeds, "load_yahoo", return_value=([], False, "")) as yahoo:
            for symbol in ("GOLD", "XAU", "XAU/USD", "XAUUSD", "SILVER", "XAG", "XAG/USD", "XAGUSD"):
                for period in ("5m", "1h", "4h"):
                    with self.assertRaisesRegex(ValueError, "现货"):
                        feeds.load_metal(symbol, period, None, 500)
            yahoo.assert_not_called()
            for symbol in ("GC", "SI"):
                feeds.load_metal(symbol, "1h", None, 500)
                yahoo.assert_called_with(symbol + "=F", "1h", None, 500)
        raw = 'var([{"d":"2026-12-14","o":100,"c":101,"l":100,"h":102,"v":0}])'
        with patch.object(feeds, "_fetch_text", return_value=raw) as fetch:
            for symbol, spot in (("GOLD", "XAU"), ("XAGUSD", "XAG")):
                bars, _, label = feeds.load_metal(symbol, "1d", None, 500)
                self.assertIn("symbol=" + spot, fetch.call_args.args[0])
                self.assertEqual(bars[-1]["close"], 101)
                self.assertIn("现货", label)

    def test_yahoo_history_paging(self):
        stamps = [1780000000 + i * 300 for i in range(900)]

        def response(url, params, headers):
            subset = [t for t in stamps if params.get("period1") is None
                      or int(params["period1"]) <= t < int(params["period2"])]
            quote = {key: [10] * len(subset) for key in ("open", "close", "high", "low", "volume")}
            return {"chart": {"result": [{"timestamp": subset, "indicators": {"quote": [quote]}}]}}

        with patch.object(feeds, "get_json", side_effect=response):
            newest, more, _ = feeds.load_yahoo("AAPL", "5m", None, 500)
            self.assertTrue(more)
            self.assertEqual(len(newest), 500)
            older, more, _ = feeds.load_yahoo("AAPL", "5m", newest[0]["timestamp"], 500)
            self.assertFalse(more)
            self.assertEqual([bar["timestamp"] for bar in older + newest], [t * 1000 for t in stamps])

    def test_index_identity(self):
        raw = 'var hq_str_gb_$inx="SPX,101,1,,1";\nvar hq_str_gb_$ndx="NDX,202,1,,2";'
        with patch.object(hub, "_fetch_text", return_value=raw):
            summaries = {row["key"]: row for row in hub._fetch_indices()}
        with patch.object(hub, "load_yahoo", return_value=([], False, "")) as yahoo:
            for key, symbol in (("sp500", "^GSPC"), ("ndx", "^NDX")):
                hero = hub._fetch_hero_series(key)
                yahoo.assert_called_with(symbol, "1d", None, 90)
                for row in (hero, summaries[key]):
                    self.assertEqual((row["source"], row["symbol"]), ("yahoo", symbol))

    def test_public_us_market_movers(self):
        def row(sym, change, name="Common Stock", price="$1.234"):
            return dict(symbol=sym,pctchange=change,name=name,lastsale=price,netchange="-20")
        data = {"rows":[row("AAA","1.24%"),row("CCC","0.0%"),row("BBB","-2.7%",price="$1,234.00"),
                        row("DDDW","89%","Example Warrants"),row("EEE","N/A"),row("FFF","+2%",price="N/A"),
                        row("GGG","NaN%"),row("HHH","5.6%"),row("ABC.U","25%","Example Units")]}
        with patch.object(hub, "get_json", return_value={"data":data}) as get:
            result = hub._fetch_movers_us()
            self.assertEqual(get.call_args.args[1]["download"],"true")
            self.assertNotIn("APCA-API-KEY-ID",get.call_args.args[2])
            self.assertEqual([r["symbol"] for r in result["gainers"]],["HHH","AAA"])
            self.assertEqual(result["losers"][0]["price"],1234)
            self.assertEqual(result["sampleSize"],4)
            data["totalrecords"]=9000
            with self.assertRaises(hub.FeedError):
                hub._fetch_movers_us()
        with patch.object(hub, "get_json",return_value={"data":{"table":{"rows":[]}}}):
            with self.assertRaises(hub.FeedError):
                hub._fetch_movers_us()

    def test_cn_full_sample(self):
        rows = [[str(600000+i)+".SH","公司",10,i+7] for i in range(17)]
        rows.extend([["123456.BJ","错市",1,100],["000001.SH","指数",1,100],
                     ["300001.SZ","停牌",9,0],["000005.SZ","异常",0,12]])
        data = dict(rows=rows,count=len(rows),columns=["ts_code","name","pre_close","close"])
        with patch.object(hub,"get_json",return_value={"code":200,"data":data}):
            result = hub._fetch_movers_cn()
            self.assertEqual(result["sampleSize"],17)
            self.assertEqual(result["gainers"][0]["symbol"],"600016")
            self.assertEqual(len(result["gainers"]),10)
            self.assertEqual([r["pct"] for r in result["losers"]],[-30,-20,-10])
            data["count"]+=1
            with self.assertRaises(hub.FeedError):
                hub._fetch_movers_cn()

    def test_crypto_sample(self):
        def q(sym,pct,delta=0):
            return dict(symbol=sym,priceChangePercent=pct,quoteVolume="10",count=2,lastPrice=2,closeTime=1000000+delta)
        data=[q("FOOUSDT",1),q("BARUSDT",-1),q("OLDUSDT",30,-960000),q("ABCUSDC",21),q("BADUSDT","NaN")]
        with patch.object(hub,"get_json",return_value=data),patch.object(hub.time,"time",return_value=1000):
            result = hub._fetch_movers_crypto()
        self.assertEqual(result["sampleSize"],2)
        self.assertEqual(result["losers"][0]["symbol"],"BAR/USDT")
        self.assertEqual(result["gainers"][0]["symbol"],"FOO/USDT")


if __name__ == "__main__":
    unittest.main()
