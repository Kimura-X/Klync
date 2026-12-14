"""Aggregated market overview feed for Klync Market Hub (zero API keys, TTL-cached)."""
import csv
import io
import json
import math
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from feeds import (
    FeedError, _fetch_text, fetch_crypto_index_quotes, get_json,
    load_crypto_index, load_forex, load_metal, load_tencent, load_yahoo,
)

_LOCK = threading.Lock()
_CACHE = {}


def _cached(key, ttl, fn, force=False):
    now = time.monotonic()
    if not force:
        with _LOCK:
            hit = _CACHE.get(key)
            if hit and now - hit[0] < ttl:
                return hit[1]
    val = fn()
    with _LOCK:
        _CACHE[key] = (time.monotonic(), val)
    return val


def _fnum(v, default=None):
    try:
        n = float(v)
        return n if math.isfinite(n) else default
    except (TypeError, ValueError):
        return default


def _parse_sina_lines(txt):
    out = {}
    for line in txt.splitlines():
        if '="' not in line:
            continue
        lhs, rhs = line.split('="', 1)
        code = lhs.split("hq_str_")[-1].strip()
        out[code] = rhs.rstrip('"; \r\n').split(",")
    return out


def _fetch_indices():
    defs = [
        ("s_sh000001", "sh000001", "上证综指", "SH000001", "cn", "ashare", "SH000001"),
        ("s_sz399001", "sz399001", "深证成指", "SZ399001", "cn", "ashare", "SZ399001"),
        ("hkHSI", "hsi", "恒生指数", "HSI", "hk", "hkstock", "HSI"),
        ("gb_$inx", "sp500", "S&P 500", "SPX", "us", "yahoo", "^GSPC"),
        ("gb_$ndx", "ndx", "Nasdaq 100", "NDX", "us", "yahoo", "^NDX"),
        ("int_nikkei", "nikkei", "日经 225", "NI225", "jp", "yahoo", "^N225"),
        ("int_ftse", "ftse", "FTSE 100", "UKX", "eu", "yahoo", "^FTSE"),
        ("int_dax", "dax", "德国 DAX", "DAX", "eu", "yahoo", "^GDAXI"),
    ]
    codes = ",".join(d[0] for d in defs)
    txt = _fetch_text("https://hq.sinajs.cn/list=" + codes,
                      {"Referer": "https://finance.sina.com.cn/"}, encoding="gbk")
    parsed = _parse_sina_lines(txt)
    items = []
    for sina_code, key, name, ticker, region, chart_src, chart_sym in defs:
        p = parsed.get(sina_code)
        if not p or len(p) < 4:
            continue
        price = pct = diff = None
        if sina_code.startswith("s_"):
            price, diff, pct = _fnum(p[1]), _fnum(p[2]), _fnum(p[3])
        elif sina_code.startswith("hk"):
            if len(p) >= 9:
                price, diff, pct = _fnum(p[6]), _fnum(p[7]), _fnum(p[8])
        elif sina_code.startswith("gb_"):
            if len(p) >= 5:
                price, pct, diff = _fnum(p[1]), _fnum(p[2]), _fnum(p[4])
        elif sina_code.startswith("int_"):
            price, diff, pct = _fnum(p[1]), _fnum(p[2]), _fnum(p[3])
        if price is None or price <= 0:
            continue
        items.append({
            "key": key, "name": name, "ticker": ticker, "region": region,
            "price": price, "diff": diff, "pct": pct,
            "source": chart_src, "symbol": chart_sym,
        })
    return items


def _fetch_hero_series(hero_key):
    hk = str(hero_key or "sh000001").lower()
    series = []
    title = "上证综合指数"
    ticker = "000001"
    source = "ashare"
    symbol = "000001"
    unit = ""

    def from_rows(rows):
        return [[int(r["timestamp"]), float(r["close"])] for r in rows[-90:] if r.get("close")]

    if hk == "sh000001":
        title, ticker, source, symbol = "上证综合指数", "SH000001", "ashare", "SH000001"
        rows, _, _ = load_tencent("sh000001", "1d", None, 90, {"fqt": "raw"})
        series = from_rows(rows)
    elif hk == "sz399001":
        title, ticker, source, symbol = "深证成指", "SZ399001", "ashare", "SZ399001"
        rows, _, _ = load_tencent("sz399001", "1d", None, 90, {"fqt": "raw"})
        series = from_rows(rows)
    elif hk == "hsi":
        title, ticker, source, symbol = "恒生指数", "HSI", "hkstock", "HSI"
        rows, _, _ = load_tencent("hkHSI", "1d", None, 90, {"fqt": "raw"})
        series = from_rows(rows)
    elif hk == "sp500":
        title, ticker, source, symbol = "标普 500 指数", "SPX", "yahoo", "^GSPC"
        rows, _, _ = load_yahoo(symbol, "1d", None, 90)
        series = from_rows(rows)
    elif hk == "ndx":
        title, ticker, source, symbol = "纳斯达克 100", "NDX", "yahoo", "^NDX"
        rows, _, _ = load_yahoo(symbol, "1d", None, 90)
        series = from_rows(rows)
    elif hk == "total":
        title, ticker, source, symbol, unit = "加密货币总市值", "TOTAL", "crypto_index", "TOTAL", "B"
        rows, _, _ = load_crypto_index("TOTAL", "1d", None, 90)
        series = from_rows(rows)
    elif hk == "usdcny":
        title, ticker, source, symbol = "美元兑人民币", "USDCNY", "forex", "USDCNY"
        rows, _, _ = load_forex("USDCNY", "1d", None, 90)
        series = from_rows(rows)
    elif hk == "gold":
        title, ticker, source, symbol = "现货黄金", "GOLD", "metal", "GOLD"
        rows, _, _ = load_metal("GOLD", "1d", None, 90)
        series = from_rows(rows)
    else:
        title, ticker, source, symbol = "上证综合指数", "000001", "tencent", "sh000001"
        rows, _, _ = load_tencent("sh000001", "1d", None, 90, {"fqt": "raw"})
        series = from_rows(rows)

    last = series[-1][1] if series else None
    prev = series[-2][1] if len(series) >= 2 else None
    pct = ((last / prev - 1.0) * 100.0) if (last and prev) else None
    return {
        "key": hk, "title": title, "ticker": ticker, "source": source, "symbol": symbol,
        "unit": unit, "price": last, "pct": pct, "series": series,
    }


def _fetch_crypto_summary():
    quotes = fetch_crypto_index_quotes()
    total_spark = []
    try:
        rows, _, _ = load_crypto_index("TOTAL", "1d", None, 35)
        total_spark = [float(r["close"]) for r in rows[-30:]]
    except Exception:
        pass
    spot = []
    try:
        arr = get_json("https://data-api.binance.vision/api/v3/ticker/24hr",
                       {"symbols": '["BTCUSDT","ETHUSDT","SOLUSDT"]'})
        names = {"BTCUSDT": ("BTC/USDT", "比特币"), "ETHUSDT": ("ETH/USDT", "以太坊"), "SOLUSDT": ("SOL/USDT", "Solana")}
        for r in (arr if isinstance(arr, list) else []):
            sym = r.get("symbol")
            if sym in names:
                s, cn = names[sym]
                spot.append({
                    "symbol": s, "name": cn, "source": "binance",
                    "price": _fnum(r.get("lastPrice")),
                    "pct": _fnum(r.get("priceChangePercent")),
                })
    except Exception:
        pass

    def item(sym):
        d = quotes.get(sym) or {}
        p, pv = _fnum(d.get("price")), _fnum(d.get("prev"))
        pct = ((p / pv - 1.0) * 100.0) if (p and pv) else None
        return {"symbol": sym, "price": p, "pct": pct}

    return {
        "total": item("TOTAL"),
        "total3": item("TOTAL3"),
        "btcD": item("BTC.D"),
        "ethD": item("ETH.D"),
        "stableC": item("STABLE.C"),
        "stableCD": item("STABLE.C.D"),
        "totalSpark": total_spark,
        "spot": spot,
    }


def _fetch_fx_metals():
    codes = "fx_susdcny,fx_sjpycny,fx_shkdcny,fx_seurusd,hf_CL,hf_NG,hf_XAU,hf_XAG,hf_GC,hf_HG"
    txt = _fetch_text("https://hq.sinajs.cn/list=" + codes,
                      {"Referer": "https://finance.sina.com.cn/"}, encoding="gbk")
    parsed = _parse_sina_lines(txt)

    fx_defs = [
        ("fx_susdcny", "USDCNY", "美元/人民币"),
        ("fx_sjpycny", "JPYCNY", "日元/人民币"),
        ("fx_shkdcny", "HKDCNY", "港元/人民币"),
        ("fx_seurusd", "EURUSD", "欧元/美元"),
    ]
    fx = []
    for code, sym, name in fx_defs:
        p = parsed.get(code)
        if p and len(p) >= 11:
            val = _fnum(p[8] or p[1])
            pct = _fnum(p[10])
            if val:
                fx.append({"symbol": sym, "name": name, "source": "forex", "price": val, "pct": pct})

    comm_defs = [
        ("hf_XAU", "GOLD", "现货黄金", "美元/盎司"),
        ("hf_XAG", "XAGUSD", "现货白银", "美元/盎司"),
        ("hf_CL", "CL", "轻质原油", "美元/桶"),
        ("hf_NG", "NG", "天然气", "美元/MMBtu"),
        ("hf_HG", "HG", "COMEX 铜", "美元/磅"),
    ]
    commodities = []
    for code, sym, name, unit in comm_defs:
        p = parsed.get(code)
        if p and len(p) >= 8:
            val, prev = _fnum(p[0]), _fnum(p[7])
            if val:
                pct = ((val / prev - 1.0) * 100.0) if (prev and prev > 0) else None
                commodities.append({"symbol": sym, "name": name, "unit": unit, "source": "metal", "price": val, "pct": pct})

    usdcny_spark = []
    try:
        rows, _, _ = load_forex("USDCNY", "1d", None, 35)
        usdcny_spark = [float(r["close"]) for r in rows[-30:]]
    except Exception:
        pass

    return {"fx": fx, "commodities": commodities, "usdcnySpark": usdcny_spark}


def _fetch_yield_curve():
    year = datetime.now(timezone.utc).year
    url = (
        f"https://home.treasury.gov/resource-center/data-chart-center/interest-rates/"
        f"daily-treasury-rates.csv/{year}/all?type=daily_treasury_yield_curve&field_tdr_date_value={year}&page&_format=csv"
    )
    txt = _fetch_text(url)
    reader = csv.DictReader(io.StringIO(txt))
    rows = list(reader)
    if not rows:
        return {"date": "", "points": [], "spread10_2": None}
    latest = rows[0]
    prev = rows[1] if len(rows) > 1 else {}
    tenors = [
        ("1M", "1 Mo"), ("3M", "3 Mo"), ("6M", "6 Mo"), ("1Y", "1 Yr"),
        ("2Y", "2 Yr"), ("3Y", "3 Yr"), ("5Y", "5 Yr"), ("7Y", "7 Yr"),
        ("10Y", "10 Yr"), ("20Y", "20 Yr"), ("30Y", "30 Yr"),
    ]
    points = []
    v2 = v10 = None
    for label, col in tenors:
        cur = _fnum(latest.get(col))
        prv = _fnum(prev.get(col))
        if cur is None:
            continue
        if label == "2Y":
            v2 = cur
        elif label == "10Y":
            v10 = cur
        points.append({
            "tenor": label,
            "yield": cur,
            "prev": prv,
            "diffBp": round((cur - prv) * 100.0, 1) if prv is not None else None,
        })
    spread = round(v10 - v2, 2) if (v10 is not None and v2 is not None) else None
    return {"date": str(latest.get("Date") or ""), "points": points, "spread10_2": spread, "y10": v10}


def _rank_stock_sample(market, active, gainers, losers):
    # Keep the full fetched sample for derived rankings. Only clip for display.
    pool = {r["symbol"]: r for r in (losers + gainers + active)}
    volatile = sorted((r for r in pool.values() if r["amp"] is not None),
                      key=lambda r: r["amp"], reverse=True)
    if market == "us":
        # The provider ranks shares traded; dollar amounts here are estimates.
        active = sorted((r for r in pool.values() if r["amount"] > 0),
                        key=lambda r: r["amount"], reverse=True)
    return {"market": market, "sampleSize": len(pool), "active": active[:6],
            "gainers": gainers[:6], "losers": losers[:6], "volatile": volatile[:6]}


def _fetch_movers_cn():
    def query(sort_key, asc):
        arr = get_json(
            "https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData",
            {"page": 1, "num": 12, "sort": sort_key, "asc": asc, "node": "hs_a"},
            {"Referer": "https://finance.sina.com.cn/"},
        )
        out = []
        for r in (arr if isinstance(arr, list) else []):
            code = str(r.get("code") or "").strip()
            if not re.fullmatch(r"\d{6}", code) or code[0] not in "0236":
                continue
            price = _fnum(r.get("trade"))
            pct = _fnum(r.get("changepercent"))
            if not price or price <= 0:
                continue
            hi, lo, st = _fnum(r.get("high")), _fnum(r.get("low")), _fnum(r.get("settlement"))
            amp = ((hi - lo) / st * 100.0) if (hi and lo and st and st > 0) else None
            out.append({
                "symbol": code, "name": str(r.get("name") or "").strip(),
                "source": "ashare", "price": price, "pct": pct,
                "amount": _fnum(r.get("amount"), 0.0), "amp": amp,
            })
        return out

    with ThreadPoolExecutor(max_workers=3) as ex:
        f_vol = ex.submit(query, "amount", 0)
        f_gain = ex.submit(query, "changepercent", 0)
        f_lose = ex.submit(query, "changepercent", 1)
        active = f_vol.result()
        gainers = f_gain.result()
        losers = f_lose.result()
    return _rank_stock_sample("cn", active, gainers, losers)


def _fetch_movers_crypto():
    arr = get_json("https://data-api.binance.vision/api/v3/ticker/24hr", {})
    rows = []
    skip = {"USDCUSDT", "FDUSDUSDT", "TUSDUSDT", "USDPUSDT", "EURUSDT", "BFUSDUSDT", "USDEUSDT", "USD1USDT"}
    for r in (arr if isinstance(arr, list) else []):
        sym = str(r.get("symbol") or "")
        if not sym.endswith("USDT") or sym in skip:
            continue
        qvol = _fnum(r.get("quoteVolume"), 0.0)
        price = _fnum(r.get("lastPrice"))
        pct = _fnum(r.get("priceChangePercent"))
        hi, lo, op = _fnum(r.get("highPrice")), _fnum(r.get("lowPrice")), _fnum(r.get("openPrice"))
        if not price or price <= 0 or qvol < 8_000_000:
            continue
        base = sym[:-4]
        amp = ((hi - lo) / op * 100.0) if (hi and lo and op and op > 0) else 0.0
        rows.append({
            "symbol": f"{base}/USDT", "name": base, "source": "binance",
            "price": price, "pct": pct, "amount": qvol, "amp": amp,
        })
    active = sorted(rows, key=lambda x: x["amount"], reverse=True)[:6]
    gainers = sorted(rows, key=lambda x: x["pct"] or 0.0, reverse=True)[:6]
    losers = sorted(rows, key=lambda x: x["pct"] or 0.0)[:6]
    volatile = sorted(rows, key=lambda x: x["amp"], reverse=True)[:6]
    return {"market": "crypto", "active": active, "gainers": gainers, "losers": losers, "volatile": volatile}


def _fetch_movers_us():
    def query(sort_key, asc):
        url = (
            "https://stock.finance.sina.com.cn/usstock/api/jsonp.php/var/US_CategoryService.getList"
            f"?page=1&num=80&sort={sort_key}&asc={asc}&market=&id="
        )
        txt = _fetch_text(url, {"Referer": "https://finance.sina.com.cn/"}, encoding="gbk")
        m = re.search(r"var\((\{.*\})\)", txt, re.S)
        if not m:
            return []
        data = json.loads(m.group(1)).get("data") or []
        out = []
        for r in data:
            sym = str(r.get("symbol") or "").strip().upper()
            if not re.fullmatch(r"[A-Z]{1,5}", sym):
                continue
            price = _fnum(r.get("price"))
            pct = _fnum(r.get("chg"))
            vol = _fnum(r.get("volume"), 0.0)
            mcap = _fnum(r.get("mktcap"), 0.0)
            if not price or price < 2.0 or (sort_key == "chg" and mcap < 1e8 and vol < 1e5):
                continue
            hi, lo, pre = _fnum(r.get("high")), _fnum(r.get("low")), _fnum(r.get("preclose"))
            amp = ((hi - lo) / pre * 100.0) if (hi and lo and pre and pre > 0) else None
            out.append({
                "symbol": sym, "name": str(r.get("cname") or r.get("name") or sym).strip()[:24],
                "source": "alpaca", "price": price, "pct": pct, "amount": vol * price, "amp": amp,
            })
        return out

    with ThreadPoolExecutor(max_workers=3) as ex:
        f_vol = ex.submit(query, "volume", 0)
        f_gain = ex.submit(query, "chg", 0)
        f_lose = ex.submit(query, "chg", 1)
        active = f_vol.result()
        gainers = f_gain.result()
        losers = f_lose.result()
    return _rank_stock_sample("us", active, gainers, losers)


def _tag_news(text, tags):
    raw = (text or "") + " " + " ".join(str(t.get("name") or "") for t in (tags or []) if isinstance(t, dict))
    if any(k in raw for k in ("比特币", "以太坊", "加密", "币安", "BTC", "ETH", "稳定币", "Web3")):
        return "crypto"
    if any(k in raw for k in ("美股", "纳斯达克", "标普", "道琼斯", "英伟达", "苹果", "特斯拉", "美联储", "美债")):
        return "us"
    if any(k in raw for k in ("A股", "沪指", "深成指", "创业板", "科创板", "沪深", "北向", "涨停", "港股", "恒生")):
        return "cn"
    return "macro"


def _fetch_news():
    d = get_json("https://zhibo.sina.com.cn/api/zhibo/feed", {"page": 1, "page_size": 30, "zhibo_id": 152})
    lst = (((d.get("result") or {}).get("data") or {}).get("feed") or {}).get("list") or []
    items = []
    for row in lst:
        if not isinstance(row, dict):
            continue
        txt = re.sub(r"<[^>]+>", "", str(row.get("rich_text") or "")).strip()
        if not txt:
            continue
        ctime = str(row.get("create_time") or "")
        tags = row.get("tag") if isinstance(row.get("tag"), list) else []
        imp = any(isinstance(t, dict) and str(t.get("name") or "") in ("焦点", "重要") for t in tags)
        items.append({
            "id": str(row.get("id") or ""),
            "time": ctime[11:16] if len(ctime) >= 16 else ctime,
            "fullTime": ctime,
            "text": txt,
            "cat": _tag_news(txt, tags),
            "important": imp,
        })
    return items


def _fetch_calendar():
    arr = get_json("https://nfs.faireconomy.media/ff_calendar_thisweek.json", {})
    if not isinstance(arr, list):
        return []
    out = []
    for r in arr:
        if not isinstance(r, dict):
            continue
        imp = str(r.get("impact") or "Low")
        if imp == "Holiday":
            continue
        out.append({
            "title": str(r.get("title") or "").strip(),
            "country": str(r.get("country") or "").strip(),
            "date": str(r.get("date") or ""),
            "impact": imp,
            "forecast": str(r.get("forecast") or ""),
            "previous": str(r.get("previous") or ""),
        })
    return out


def get_overview(args):
    args = args or {}
    force = bool(args.get("force"))
    mover_market = str(args.get("moverMarket") or "cn").lower()
    if mover_market not in ("cn", "crypto", "us"):
        mover_market = "cn"
    hero_key = str(args.get("heroKey") or "sh000001").lower()
    only = str(args.get("only") or "").strip()

    if only == "hero":
        return {"hero": _cached(f"hero:{hero_key}", 60.0, lambda: _fetch_hero_series(hero_key), force), "ts": int(time.time() * 1000)}
    if only == "movers":
        fn = {"cn": _fetch_movers_cn, "crypto": _fetch_movers_crypto, "us": _fetch_movers_us}[mover_market]
        return {"movers": _cached(f"movers:{mover_market}", 30.0, fn, force), "ts": int(time.time() * 1000)}

    jobs = {
        "indices": lambda: _cached("indices", 20.0, _fetch_indices, force),
        "hero": lambda: _cached(f"hero:{hero_key}", 60.0, lambda: _fetch_hero_series(hero_key), force),
        "crypto": lambda: _cached("crypto", 30.0, _fetch_crypto_summary, force),
        "fxMetals": lambda: _cached("fxMetals", 20.0, _fetch_fx_metals, force),
        "yieldCurve": lambda: _cached("yieldCurve", 600.0, _fetch_yield_curve, force),
        "movers": lambda: _cached(
            f"movers:{mover_market}", 30.0,
            {"cn": _fetch_movers_cn, "crypto": _fetch_movers_crypto, "us": _fetch_movers_us}[mover_market],
            force,
        ),
        "news": lambda: _cached("news", 45.0, _fetch_news, force),
        "calendar": lambda: _cached("calendar", 300.0, _fetch_calendar, force),
    }

    res = {"ts": int(time.time() * 1000), "errors": {}}
    with ThreadPoolExecutor(max_workers=len(jobs)) as ex:
        futs = {k: ex.submit(fn) for k, fn in jobs.items()}
        for k, fut in futs.items():
            try:
                res[k] = fut.result(timeout=10.0)
            except Exception as exc:
                res[k] = None
                res["errors"][k] = str(exc)
    return res
