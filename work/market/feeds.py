import gzip
import http.client
import json
import math
import os
import re
import ssl
import threading
import time
import zlib
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from zoneinfo import ZoneInfo
from urllib.error import HTTPError, URLError
from urllib.parse import quote_plus, urlencode, urljoin, urlsplit
from urllib.request import Request, getproxies, urlopen

UTC = timezone.utc
CN = timezone(timedelta(hours=8))
PERIODS = {
    '1m': 1, '3m': 3, '5m': 5, '15m': 15, '30m': 30,
    '1h': 60, '2h': 120, '4h': 240, '6h': 360, '8h': 480, '12h': 720,
    '1d': 1440, '3d': 4320, '1w': 10080, '1M': 43200, '3M': 129600, '12M': None,  # calendar year, never a fixed minute count
}
DEFAULT_BAR_LIMIT = 500
CRYPTO = {'binance', 'okx', 'kraken'}
_CRYPTO_QUOTES = ('USDT', 'USDC', 'FDUSD', 'BUSD', 'TUSD', 'USD', 'BTC', 'ETH', 'BNB', 'EUR', 'GBP', 'JPY', 'TRY', 'SOL')
_METAL_ALIASES = {'GOLD': 'XAU', 'XAUUSD': 'XAU', 'XAU/USD': 'XAU', 'SILVER': 'XAG', 'XAGUSD': 'XAG', 'XAG/USD': 'XAG'}
_METAL_YAHOO = {'GC': 'GC=F', 'SI': 'SI=F', 'CL': 'CL=F', 'OIL': 'BZ=F', 'HG': 'HG=F', 'NG': 'NG=F'}
_CI_ALIASES = {
    'BTC.D': 'BTC.D', 'BTCD': 'BTC.D',
    'ETH.D': 'ETH.D', 'ETHD': 'ETH.D',
    'TOTAL': 'TOTAL', 'TOTAL2': 'TOTAL2', 'TOTAL3': 'TOTAL3',
    'STABLE.C': 'STABLE.C', 'STABLE': 'STABLE.C',
    'STABLE.C.D': 'STABLE.C.D', 'STABLE.D': 'STABLE.C.D',
}
_CI_LOCK = threading.Lock()
_CI_CACHE = {}


def normalize_crypto_symbol(symbol):
    s = str(symbol or '').strip().upper().replace('-', '/').replace('_', '/')
    if '/' in s:
        return s
    for q in _CRYPTO_QUOTES:
        if len(s) > len(q) + 1 and s.endswith(q):
            return f'{s[:-len(q)]}/{q}'
    return s


def normalize_metal_symbol(symbol):
    s = str(symbol or '').strip().upper()
    return _METAL_ALIASES.get(s, s)


def normalize_forex_symbol(symbol):
    s = str(symbol or '').strip().upper().replace('/', '').replace('-', '').replace('=X', '')
    if s.startswith('FX_S'):
        s = s[4:]
    return s


def normalize_crypto_index_symbol(symbol):
    s = str(symbol or '').strip().upper()
    return _CI_ALIASES.get(s, s)


# Only advertise audited routes. The value is the actual feed interval.
# A-shares choose native/aggregated data inside load_china, respecting provider settings.
_CHART_INTERVALS = {
    '8h': {'binance': '8h', 'alpaca': '8h', 'okx': '4h', 'kraken': '4h',
           'coinbase': '1h', 'yahoo': '1h', 'metal': '1h'},
    '12M': {'alpaca': '12M', 'ashare': '12M', 'binance': '1M',
            'okx': '1M', 'coinbase': '1d', 'hkstock': '1M', 'tencent': '1M',
            'sina': '1d', 'naver': '1M', 'forex': '12M', 'metal': '1M', 'crypto_index': '1M'},
}


def supports_chart_period(kind, period, symbol=None):
    if period not in _CHART_INTERVALS:
        return period in PERIODS
    if kind not in _CHART_INTERVALS[period]:
        return False
    if symbol is not None:
        if kind == 'metal' and period == '8h':
            # Only the international futures use exchange timestamps, via Yahoo.
            return normalize_metal_symbol(symbol) in _METAL_YAHOO
        if kind == 'crypto_index':
            # CMC quotes have rolling 24h volume and only 365 days of history.
            return normalize_crypto_index_symbol(symbol) == 'STABLE.C'
    return True


def _aggregate_daily_bars(rows, period, cn_session=False, *, zone=None):
    if not rows:
        return rows
    # Calendar boundaries must use the same zone as the incoming trading dates.
    zone = zone or (CN if cn_session else UTC)
    buckets = {}
    order = []
    for r in rows:
        ts_ms = int(r['timestamp'])
        dt = datetime.fromtimestamp(ts_ms / 1000, zone)
        if period == '3m':
            m = (dt.minute // 3) * 3
            key = (dt.year, dt.month, dt.day, dt.hour, m)
            bts = int(dt.replace(minute=m, second=0, microsecond=0).timestamp() * 1000)
        elif period == '2h' and cn_session:
            # A 股半日线：上午盘 (<=11:35) 与下午盘 (>=12:00) 各合并为 1 根 2h K 线
            half = 0 if (dt.hour < 12) else 1
            key = (dt.year, dt.month, dt.day, half)
            bts = int(dt.replace(hour=11 if half == 0 else 15, minute=30 if half == 0 else 0, second=0, microsecond=0).timestamp() * 1000)
        elif period in ('2h', '4h', '6h', '8h', '12h'):
            step = int(period[:-1])
            h = (dt.hour // step) * step
            key = (dt.year, dt.month, dt.day, h)
            bts = int(dt.replace(hour=h, minute=0, second=0, microsecond=0).timestamp() * 1000)
        elif period == '3d':
            day_idx = int(ts_ms // 86400000) // 3
            key = ('3d', day_idx)
            bts = day_idx * 3 * 86400000
        elif period == '1w':
            monday = dt - timedelta(days=dt.weekday())
            key = (monday.year, monday.month, monday.day)
            bts = int(datetime(monday.year, monday.month, monday.day, tzinfo=zone).timestamp() * 1000)
        elif period == '1M':
            key = (dt.year, dt.month)
            bts = int(datetime(dt.year, dt.month, 1, tzinfo=zone).timestamp() * 1000)
        elif period == '12M':
            key = dt.year
            bts = int(datetime(dt.year, 1, 1, tzinfo=zone).timestamp() * 1000)
        elif period == '3M':
            q_month = ((dt.month - 1) // 3) * 3 + 1
            key = (dt.year, q_month)
            bts = int(datetime(dt.year, q_month, 1, tzinfo=zone).timestamp() * 1000)
        else:
            return rows
        cur = buckets.get(key)
        if cur is None:
            buckets[key] = dict(timestamp=bts, open=r['open'], high=r['high'], low=r['low'], close=r['close'], volume=r['volume'])
            if 'turnover' in r:
                buckets[key]['turnover'] = r['turnover']
            order.append(key)
        else:
            cur['high'] = max(cur['high'], r['high'])
            cur['low'] = min(cur['low'], r['low'])
            cur['close'] = r['close']
            cur['volume'] += r['volume']
            if 'turnover' in cur and 'turnover' in r:
                cur['turnover'] += r['turnover']
            else:
                cur.pop('turnover', None)
    return [buckets[k] for k in order]

_SSL_CTX = ssl.create_default_context()
_POOL_LOCK = threading.Lock()
_CONN_POOL = {}
_PROXY_CACHE = {'ts': None, 'proxies': {}}

# 轻量源健康度与熔断择优器：按真实请求耗时 EWMA 自动选最快源，失败源短时熔断避免重复卡顿
_HEALTH_LOCK = threading.Lock()
_SOURCE_HEALTH = {}


def health_is_open(name):
    now = time.monotonic()
    with _HEALTH_LOCK:
        st = _SOURCE_HEALTH.get(name)
        return bool(st and st['cooldown_until'] > now)


def health_record(name, ok, ms=0.0):
    now = time.monotonic()
    with _HEALTH_LOCK:
        st = _SOURCE_HEALTH.setdefault(name, {'ewma_ms': 200.0, 'fails': 0, 'cooldown_until': 0.0})
        if ok:
            st['fails'] = 0
            st['cooldown_until'] = 0.0
            st['ewma_ms'] = st['ewma_ms'] * 0.65 + max(1.0, float(ms)) * 0.35
        else:
            st['fails'] += 1
            st['cooldown_until'] = now + (180.0 if st['fails'] >= 2 else 90.0)


def health_rank(candidates):
    """Order candidate providers: healthy first by fastest EWMA latency, tripped cooldown ones last."""
    now = time.monotonic()
    with _HEALTH_LOCK:
        def _key(idx_name):
            idx, name = idx_name
            st = _SOURCE_HEALTH.get(name)
            if not st:
                return (0, 200.0 + idx * 10.0)
            tripped = 1 if st['cooldown_until'] > now else 0
            return (tripped, st['ewma_ms'] + idx * 15.0)
        return [n for _, n in sorted(enumerate(candidates), key=_key)]


def health_snapshot():
    now = time.monotonic()
    with _HEALTH_LOCK:
        return {
            k: {
                'ewmaMs': round(v['ewma_ms'], 1),
                'fails': v['fails'],
                'tripped': v['cooldown_until'] > now,
            }
            for k, v in _SOURCE_HEALTH.items()
        }


class FeedError(Exception):
    status = None
    retry_after = 0


def _http_error(exc, message):
    err = FeedError(message)
    err.status = exc.code
    raw = (exc.headers or {}).get('Retry-After', '').strip()
    if raw and exc.code in (429, 503):
        try:
            err.retry_after = max(0, int(raw) if raw.isdigit() else
                                  math.ceil(parsedate_to_datetime(raw).timestamp() - time.time()))
        except (TypeError, ValueError, OverflowError, OSError):
            pass
    return err


def _active_proxies():
    now = time.monotonic()
    # A monotonic clock may start close to zero in a fresh process.
    if _PROXY_CACHE['ts'] is None or now - _PROXY_CACHE['ts'] > 15.0:
        try:
            _PROXY_CACHE['proxies'] = getproxies() or {}
        except Exception:
            _PROXY_CACHE['proxies'] = {}
        _PROXY_CACHE['ts'] = now
    return _PROXY_CACHE['proxies']


def _decompress(raw, encoding):
    enc = (encoding or '').lower()
    if 'gzip' in enc:
        return gzip.decompress(raw)
    if 'deflate' in enc:
        try:
            return zlib.decompress(raw)
        except zlib.error:
            return zlib.decompress(raw, -zlib.MAX_WBITS)
    return raw


def _checkout_conn(key, scheme, host, port, timeout):
    now = time.monotonic()
    with _POOL_LOCK:
        bucket = _CONN_POOL.get(key)
        while bucket:
            conn, used_at = bucket.pop()
            if now - used_at < 45.0:
                conn.timeout = timeout
                return conn
            try:
                conn.close()
            except Exception:
                pass
    if scheme == 'https':
        return http.client.HTTPSConnection(host, port, timeout=timeout, context=_SSL_CTX)
    return http.client.HTTPConnection(host, port, timeout=timeout)


def _checkin_conn(key, conn):
    with _POOL_LOCK:
        bucket = _CONN_POOL.setdefault(key, [])
        if len(bucket) < 6:
            bucket.append((conn, time.monotonic()))
            return
    try:
        conn.close()
    except Exception:
        pass


def _http_fetch(full_url, headers, timeout=9):
    """Persistent HTTP/1.1 Keep-Alive + gzip fetch; falls back to urlopen when system proxies exist."""
    parsed = urlsplit(full_url)
    proxies = _active_proxies()
    if proxies.get(parsed.scheme) or proxies.get('all'):
        req = Request(full_url, headers={'Accept-Encoding': 'gzip, deflate'})
        # A proxy must not cause urllib to replay custom credentials on a redirect.
        for name, value in headers.items():
            if name.lower() in ('accept', 'user-agent'):
                req.add_header(name, value)
            else:
                req.add_unredirected_header(name, value)
        with urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
            return resp.status, _decompress(raw, resp.headers.get('Content-Encoding'))

    url = full_url
    for _ in range(3):
        p = urlsplit(url)
        host = p.hostname
        port = p.port or (443 if p.scheme == 'https' else 80)
        path = (p.path or '/') + (('?' + p.query) if p.query else '')
        key = (p.scheme, host, port)
        req_headers = {'Accept-Encoding': 'gzip, deflate', 'Connection': 'keep-alive', **headers}
        for attempt in range(2):
            conn = _checkout_conn(key, p.scheme, host, port, timeout)
            try:
                conn.request('GET', path, headers=req_headers)
                resp = conn.getresponse()
                body = resp.read()
                status = resp.status
                enc = resp.getheader('Content-Encoding')
                loc = resp.getheader('Location')
                conn_hdr = (resp.getheader('Connection') or '').lower()
                if conn_hdr == 'close' or resp.will_close or status == 429:
                    conn.close()
                else:
                    _checkin_conn(key, conn)
                if status == 429:
                    # Keep Retry-After for direct connections as well as proxied requests.
                    raise HTTPError(url, status, 'Too Many Requests', resp.headers, None)
                if status in (301, 302, 303, 307, 308) and loc:
                    new_url = urljoin(url, loc)
                    target = urlsplit(new_url)
                    if target.scheme not in ('https', 'http') or (p.scheme == 'https' and target.scheme != 'https'):
                        raise URLError('unsafe redirect')
                    if (target.scheme, target.netloc) != (p.scheme, p.netloc) and any(
                            key.lower() not in ('accept', 'user-agent') for key in headers):
                        raise URLError('private headers cannot be redirected to a different service')
                    url = new_url
                    break
                return status, _decompress(body, enc)
            except (http.client.RemoteDisconnected, http.client.BadStatusLine, BrokenPipeError, ConnectionResetError):
                try:
                    conn.close()
                except Exception:
                    pass
                if attempt == 0:
                    continue
                raise
            except Exception:
                try:
                    conn.close()
                except Exception:
                    pass
                raise
    raise URLError('too many redirects')


def get_json(url, params, headers=None, *, timeout=9, fallback_encoding=None):
    full_url = url + ('?' + urlencode(params) if params else '')
    hdrs = {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) MarketViewer/1.0',
        'Accept': 'application/json', **(headers or {})
    }
    try:
        status, body = _http_fetch(full_url, hdrs, timeout=timeout)
        if status >= 400:
            raise HTTPError(full_url, status, '', {}, None)
        try:
            return json.loads(body)
        except UnicodeDecodeError:
            if not fallback_encoding:
                raise
            return json.loads(body.decode(fallback_encoding))
    except HTTPError as exc:
        details = {401: '身份验证失败，请检查 Paper Key', 403: '当前权限或地区不可用',
                   429: '请求频率受限', 451: '当前地区不可用'}
        raise _http_error(exc, f'数据源 HTTP {exc.code} · {details.get(exc.code, "请求失败")}') from None
    except TimeoutError:
        raise FeedError('数据源响应超时') from None
    except (ValueError, gzip.BadGzipFile, EOFError, zlib.error):
        raise FeedError('数据源响应格式异常') from None
    except (URLError, http.client.HTTPException, OSError) as exc:
        if isinstance(getattr(exc, 'reason', None), TimeoutError):
            raise FeedError('数据源响应超时') from None
        raise FeedError('数据源连接失败') from None


def bar(ts, o, h, l, c, v, turnover=None):
    item = dict(zip(('timestamp', 'open', 'high', 'low', 'close', 'volume'),
                    (int(ts), float(o), float(h), float(l), float(c), float(v))))
    if turnover is not None:
        amount = float(turnover)
        if math.isfinite(amount) and amount >= 0:
            item['turnover'] = amount
    return item


def normalize(rows, before=None):
    by_time = {}
    for row in rows:
        if (not all(math.isfinite(x) for x in row.values()) or
                row['low'] <= 0 or row['high'] < max(row['open'], row['close']) or
                row['low'] > min(row['open'], row['close']) or row['volume'] < 0):
            continue
        if before is None or row['timestamp'] < before:
            by_time[row['timestamp']] = row
    return [by_time[t] for t in sorted(by_time)]


def config_directory():
    """Keep the standalone and macOS locations unless the Windows host provides its private root."""
    root = os.environ.get("KLYNC_WINDOWS_ROOT")
    return Path(root) / "config" if root else Path.home() / ".config" / "klinechart"


def credentials():
    if os.getenv('APCA_API_KEY_ID') and os.getenv('APCA_API_SECRET_KEY'):
        return os.environ['APCA_API_KEY_ID'], os.environ['APCA_API_SECRET_KEY']
    location = Path(os.environ.get('KLINE_ALPACA_FILE', str(config_directory() / 'alpaca.json')))
    try:
        if os.environ.get('KLYNC_WINDOWS_ROOT'):
            from local_paths import read_object
            data = read_object(location)
        else:
            data = json.loads(location.read_text(encoding='utf-8'))
        if data['key_id'] and data['secret_key']:
            return data['key_id'], data['secret_key']
    except (OSError, ValueError, KeyError, TypeError):
        pass
    raise FeedError('请先配置 Alpaca 模拟账户的行情密钥')


def load_custom_registry():
    if os.environ.get('KLYNC_WINDOWS_ROOT'):
        from local_paths import read_object
        return read_object(config_directory() / 'custom-sources.json')
    try:
        data = json.loads((config_directory() / 'custom-sources.json').read_text(encoding='utf-8'))
        if isinstance(data, dict):
            return data
    except (OSError, ValueError, TypeError):
        pass
    return {}


def load_source_prefs():
    if os.environ.get('KLYNC_WINDOWS_ROOT'):
        from local_paths import read_object
        return read_object(config_directory() / 'sources.json')
    try:
        data = json.loads((config_directory() / 'sources.json').read_text(encoding='utf-8'))
        if isinstance(data, dict):
            return data
    except (OSError, ValueError, TypeError):
        pass
    return {}


def _extract_path(obj, path):
    cur = obj
    for part in (p for p in str(path or '').split('.') if p):
        if isinstance(cur, dict):
            cur = cur.get(part)
        elif isinstance(cur, list) and part.isdigit():
            idx = int(part)
            cur = cur[idx] if 0 <= idx < len(cur) else None
        else:
            return None
    return cur


def _extract_field(item, spec):
    if spec is None or spec == '':
        return None
    key = str(spec).strip()
    if isinstance(item, list):
        if key.isdigit():
            idx = int(key)
            return item[idx] if 0 <= idx < len(item) else None
        return None
    if isinstance(item, dict):
        return item.get(key)
    return None


def _parse_ts(raw, unit='ms'):
    if raw is None or raw == '':
        return None
    if isinstance(raw, (int, float)):
        val = float(raw)
        if unit == 's' or (unit == 'auto' and val < 1e11):
            return int(val * 1000)
        return int(val)
    text = str(raw).strip()
    if re.fullmatch(r'\d+(\.\d+)?', text):
        val = float(text)
        if unit == 's' or (unit == 'auto' and val < 1e11):
            return int(val * 1000)
        return int(val)
    norm = text.replace('/', '-').replace('Z', '+00:00')
    if len(norm) == 10:
        return int(datetime.fromisoformat(norm).replace(tzinfo=CN).timestamp() * 1000)
    dt = datetime.fromisoformat(norm)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return int(dt.timestamp() * 1000)


def _fetch_text(url, headers=None, encoding='utf-8', *, timeout=9):
    hdrs = {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept': '*/*', **(headers or {})
    }
    try:
        status, body = _http_fetch(url, hdrs, timeout=timeout)
        if status >= 400:
            raise HTTPError(url, status, '', {}, None)
        return body.decode(encoding, errors='replace')
    except HTTPError as exc:
        raise _http_error(exc, f'数据源 HTTP {exc.code}') from None
    except TimeoutError:
        raise FeedError('数据源响应超时') from None
    except (URLError, http.client.HTTPException, OSError, EOFError, zlib.error):
        raise FeedError('数据源连接失败或超时') from None


def _tencent_fetch_series(code, unit, end_str, req_count, fqt):
    param = f'{code},{unit},,{end_str},{req_count}' + (f',{fqt}' if fqt != 'raw' else '')
    raw = get_json('https://web.ifzq.gtimg.cn/appstock/app/fqkline/get', {'param': param},
                   {'Referer': 'https://gu.qq.com/'})
    node = (raw.get('data') or {}).get(code) or {}
    series = node.get(f'{fqt}{unit}') or node.get(unit) or []
    if not isinstance(series, list) or not series:
        # 指数代码（如 hkHSI、sh000001）走标准 kline 接口
        raw2 = get_json('https://web.ifzq.gtimg.cn/appstock/app/kline/kline',
                        {'param': f'{code},{unit},,{end_str},{req_count}'},
                        {'Referer': 'https://gu.qq.com/'})
        node2 = (raw2.get('data') or {}).get(code) or {}
        series = node2.get(unit) or []
    return series if isinstance(series, list) else []


def load_tencent(symbol, period, before, limit, cfg=None):
    cfg = cfg or {}
    pmap = {'1d': 'day', '1w': 'week', '1M': 'month', '3M': 'month'}
    if period not in pmap:
        raise ValueError('腾讯财经支持日线、周线、月线、季线')
    sym = symbol.strip()
    low = sym.lower()
    candidates = []
    is_cn = False
    if re.fullmatch(r'(sh|sz)\d{6}', low):
        candidates, is_cn = [low], True
    elif re.fullmatch(r'\d{6}', sym):
        mkt = 'sh' if sym.startswith('6') else 'sz' if sym[0] in '023' else None
        if not mkt:
            raise ValueError('沪深 A 股请输入 6 位股票代码')
        candidates, is_cn = [mkt + sym], True
    elif re.fullmatch(r'hk[a-z0-9]{2,8}', low):
        candidates = ['hk' + sym[2:].upper()] if not sym[2:].isdigit() else [low]
    elif re.fullmatch(r'\d{4,5}(\.hk)?', low):
        digits = low.replace('.hk', '').zfill(5)
        candidates = ['hk' + digits]
    elif low in ('hsi', 'hscei', 'hstech'):
        candidates = ['hk' + sym.upper()]
    elif re.fullmatch(r'us[a-z][a-z0-9.\-]{0,14}', low):
        base = 'us' + sym[2:].upper()
        candidates = [base] if '.' in base else [base + '.OQ', base + '.N', base]
    elif re.fullmatch(r'[A-Z][A-Z0-9.\-]{0,11}', sym.upper()):
        up = sym.upper()
        candidates = ['us' + up] if '.' in up else ['us' + up + '.OQ', 'us' + up + '.N', 'us' + up]
    else:
        raise ValueError('请输入 6 位 A 股代码、5 位港股代码或美股代码')

    fqt = cfg.get('fqt') if cfg.get('fqt') in ('qfq', 'hfq', 'raw') else 'qfq'
    unit = pmap[period]
    end_str = datetime.fromtimestamp((before - 1) / 1000, CN).strftime('%Y-%m-%d') if before else ''
    req_count = min(640, limit + 40)
    series = []
    for code in candidates:
        try:
            series = _tencent_fetch_series(code, unit, end_str, req_count, fqt)
        except FeedError:
            series = []
        if series:
            break
    if not series:
        raise FeedError('腾讯财经未返回该标的 K 线，请检查代码')
    rows = []
    for r in series:
        if not isinstance(r, list) or len(r) < 6:
            continue
        # 腾讯数组列序：[date, open, close, high, low, volume]
        ts = _parse_ts(r[0], 'iso')
        if ts is None:
            continue
        vol = float(r[5]) * (100.0 if is_cn else 1.0)
        rows.append(bar(ts, r[1], r[3], r[4], r[2], vol))
    valid = normalize(rows, before)
    if period == '3M':
        valid = _aggregate_daily_bars(valid, '3M', cn_session=True)
    fqt_label = {'qfq': '前复权', 'hfq': '后复权', 'raw': '不复权'}[fqt]
    return valid[-limit:], len(series) >= req_count and bool(valid), f'腾讯财经 · {fqt_label}'


def _native_years(rows, zone):
    seen = set()
    years = []
    for row in rows:
        year = datetime.fromtimestamp(row['timestamp'] / 1000, zone).year
        if year in seen:
            raise FeedError('行情源返回的周期与年线不符')
        seen.add(year)
        years.append({**row, 'timestamp': int(datetime(year, 1, 1, tzinfo=zone).timestamp() * 1000)})
    return years


def _tencent_years(symbol, before, limit, cfg):
    count = min(limit * 12, 600)
    rows, more, label = load_tencent(symbol, '1M', before, count, cfg)
    years = _aggregate_daily_bars(rows, '12M', cn_session=True)
    if years and (more or len(rows) >= count) and datetime.fromtimestamp(rows[0]['timestamp']/1000, CN).month != 1:
        years = years[1:]
    return years[-limit:], more or len(years) > limit, label


def load_hkstock(symbol, period, before, limit, cfg=None):
    sym = symbol.strip().upper().replace('.HK', '')
    if sym.isdigit() and 1 <= len(sym) <= 5:
        sym = 'hk' + sym.zfill(5)
    elif sym in ('HSI', 'HSCEI', 'HSTECH'):
        sym = 'hk' + sym
    elif not re.fullmatch(r'HK([0-9]{5}|HSI|HSCEI|HSTECH)', sym):
        raise ValueError('请输入港股代码或指数代码')
    rows, more, _ = load_tencent(sym, period, before, limit, cfg)
    fqt = (cfg or {}).get('fqt', 'qfq')
    fqt_label = {'qfq': '前复权', 'hfq': '后复权', 'raw': '不复权'}.get(fqt, '前复权')
    return rows, more, f'港股 · 腾讯 ({fqt_label})'


def load_metal(symbol, period, before, limit):
    sym = normalize_metal_symbol(symbol)
    is_inner = bool(re.fullmatch(r'[A-Z]{1,2}\d{1,4}', sym))
    is_global = bool(re.fullmatch(r'[A-Z]{1,4}', sym))
    if not (is_inner or is_global):
        raise ValueError('贵金属/期货代码示例：GOLD（现货黄金）、XAGUSD（现货白银）、AU0（沪金）、AG0（沪银）、GC、SI、CL')
    if is_inner:
        if period in ('1d', '1w', '1M', '3M'):
            url = f'https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var/InnerFuturesNewService.getDailyKLine?symbol={sym}'
        elif period in ('5m', '15m', '30m', '1h', '2h', '4h'):
            mins = {'5m': '5', '15m': '15', '30m': '30', '1h': '60', '2h': '60', '4h': '60'}[period]
            url = f'https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var/InnerFuturesNewService.getFewMinLine?symbol={sym}&type={mins}'
        else:
            raise ValueError('国内贵金属期货支持 5m~4h、日、周、月、季周期')
    else:
        if period not in ('1d', '1w', '1M', '3M'):
            if sym in ('XAU', 'XAG'):
                name, future = ('现货黄金', 'GC') if sym == 'XAU' else ('现货白银', 'SI')
                raise ValueError(f'{name}当前仅支持日、周、月、季、年线。查看期货分时行情请另选 {future}。')
            y_sym = _METAL_YAHOO.get(sym)
            if y_sym:
                rows, more, _ = load_yahoo(y_sym, period, before, limit)
                return rows, more, f'国际期货 · Yahoo ({y_sym})'
            raise ValueError('该品种暂不支持分钟或小时线，请切换到日、周、月、季线')
        url = f'https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var/GlobalFuturesService.getGlobalFuturesDailyKLine?symbol={sym}'
    txt = _fetch_text(url, {'Referer': 'https://finance.sina.com.cn/'})
    m = re.search(r'var\((.*)\)', txt, re.S)
    if not m:
        raise FeedError('新浪期货未返回有效 K 线，请检查品种代码')
    try:
        arr = json.loads(m.group(1))
    except ValueError:
        raise FeedError('新浪期货返回格式异常') from None
    if not isinstance(arr, list) or not arr:
        raise FeedError('未找到该贵金属/期货合约的 K 线')
    rows = []
    for r in arr:
        if not isinstance(r, dict):
            continue
        ts_raw = r.get('d') or r.get('date')
        ts = _parse_ts(ts_raw, 'iso')
        o = r.get('o') if r.get('o') is not None else r.get('open')
        h = r.get('h') if r.get('h') is not None else r.get('high')
        l = r.get('l') if r.get('l') is not None else r.get('low')
        c = r.get('c') if r.get('c') is not None else r.get('close')
        v = r.get('v') if r.get('v') is not None else r.get('volume', 0)
        if ts is None or None in (o, h, l, c):
            continue
        try:
            rows.append(bar(ts, o, h, l, c, v or 0))
        except (ValueError, TypeError):
            continue
    valid = normalize(rows, before)
    if period in ('2h', '4h', '1w', '1M', '3M'):
        valid = _aggregate_daily_bars(valid, period, cn_session=period in ('1w', '1M', '3M'))
    if not valid and not before:
        raise FeedError('该合约在所选周期暂无有效 K 线')
    label = '国内贵金属 · 新浪' if is_inner else ('伦敦现货贵金属 · 新浪' if sym in ('XAU', 'XAG') else '国际贵金属 · 新浪')
    return valid[-limit:], len(valid) > limit, label


def load_forex(symbol, period, before, limit):
    pair = normalize_forex_symbol(symbol)
    if not re.fullmatch(r'[A-Z]{6}', pair):
        raise ValueError('外汇代码格式示例：USDCNY、JPYCNY、HKDCNY、EURUSD')
    sina_code = 'fx_s' + pair.lower()
    rows = []
    if period in ('1d', '3d', '1w', '1M', '3M', '12M'):
        try:
            url = f'https://vip.stock.finance.sina.com.cn/forex/api/jsonp.php/var/NewForexService.getDayKLine?symbol={sina_code}'
            txt = _fetch_text(url, {'Referer': 'https://finance.sina.com.cn/'})
            m = re.search(r'var\("(.*)"\)', txt, re.S)
            if m:
                for seg in m.group(1).split('|'):
                    parts = [p.strip() for p in seg.split(',')]
                    if len(parts) < 5:
                        continue
                    ts = _parse_ts(parts[0], 'iso')
                    if ts is None:
                        continue
                    # 新浪外汇日线列序：date, open, low, high, close
                    try:
                        o, l, h, c = float(parts[1]), float(parts[2]), float(parts[3]), float(parts[4])
                        rows.append(bar(ts, o, max(h, o, c), min(l, o, c), c, 0))
                    except (ValueError, TypeError):
                        continue
        except FeedError:
            rows = []
        if rows:
            valid = normalize(rows, before)
            if period in ('3d', '1w', '1M', '3M', '12M'):
                valid = _aggregate_daily_bars(valid, period, cn_session=period in ('1w', '1M', '3M', '12M'))
            if valid:
                return valid[-limit:], len(valid) > limit, '外汇 · 新浪财经'
    elif period in ('5m', '15m', '30m', '1h', '2h', '4h', '6h', '12h'):
        mins = {'5m': '5', '15m': '15', '30m': '30', '1h': '60', '2h': '60', '4h': '60', '6h': '60', '12h': '60'}[period]
        try:
            url = f'https://vip.stock.finance.sina.com.cn/forex/api/jsonp.php/var/NewForexService.getMinKLine?symbol={sina_code}&scale={mins}&datalen={min(limit, 500)}'
            txt = _fetch_text(url, {'Referer': 'https://finance.sina.com.cn/'})
            m = re.search(r'var\((\[.*\])\)', txt, re.S)
            if m:
                arr = json.loads(m.group(1))
                for r in arr:
                    if not isinstance(r, dict):
                        continue
                    ts = _parse_ts(r.get('d'), 'iso')
                    if ts is None or None in (r.get('o'), r.get('h'), r.get('l'), r.get('c')):
                        continue
                    try:
                        o, h, l, c = float(r['o']), float(r['h']), float(r['l']), float(r['c'])
                        rows.append(bar(ts, o, max(h, o, c), min(l, o, c), c, 0))
                    except (ValueError, TypeError):
                        continue
        except (FeedError, ValueError):
            rows = []
        if rows:
            valid = normalize(rows, before)
            if period in ('2h', '4h', '6h', '12h'):
                valid = _aggregate_daily_bars(valid, period)
            if valid:
                return valid[-limit:], False, '外汇 · 新浪财经'
    # Yahoo may silently switch to quarterly data or append a daily snapshot.
    if period == '12M':
        if before:
            return [], False, '外汇 · 新浪财经'
        raise FeedError('新浪外汇暂无有效年线数据')
    # 1m / 4h 或新浪无数据时自动切至 Yahoo Finance 外汇源
    y_rows, more, _ = load_yahoo(f'{pair}=X', period, before, limit)
    return y_rows, more, '外汇 · Yahoo Finance'


def _ci_cached(key, ttl, fetcher):
    now = time.monotonic()
    with _CI_LOCK:
        hit = _CI_CACHE.get(key)
        if hit and now - hit[0] < ttl:
            return hit[1]
    val = fetcher()
    with _CI_LOCK:
        _CI_CACHE[key] = (time.monotonic(), val)
    return val


def _fetch_cmc_latest():
    def _load():
        d = get_json('https://api.coinmarketcap.com/data-api/v3/global-metrics/quotes/latest', {})
        data = d.get('data') or {}
        q = (data.get('quotes') or [{}])[0] if isinstance(data.get('quotes'), list) else {}
        total = float(q.get('totalMarketCap') or 0)
        total_y = float(q.get('totalMarketCapYesterday') or 0)
        btc_d = float(data.get('btcDominance') or 0)
        btc_d_y = float(data.get('btcDominanceYesterday') or 0)
        eth_d = float(data.get('ethDominance') or 0)
        eth_d_y = float(data.get('ethDominanceYesterday') or 0)
        vol24 = float(q.get('totalVolume24H') or 0)
        ts_raw = q.get('last_updated') or data.get('last_updated')
        ts = _parse_ts(ts_raw, 'iso') if ts_raw else int(time.time() * 1000)
        return {
            'ts': ts, 'total_b': total / 1e9, 'total_y_b': total_y / 1e9,
            'btc_d': btc_d, 'btc_d_y': btc_d_y,
            'eth_d': eth_d, 'eth_d_y': eth_d_y,
            'alt_b': float(q.get('altcoinMarketCap') or 0) / 1e9,
            'stable_cmc_b': float(data.get('stablecoinMarketCap') or q.get('stablecoinMarketCap') or 0) / 1e9,
            'vol24': vol24,
        }
    return _ci_cached('cmc_latest', 15.0, _load)


def _fetch_cmc_history(interval):
    def _load():
        now = int(time.time())
        span = 365 * 86400 if interval == '1d' else (45 * 86400 if interval == '4h' else 10 * 86400)
        d = get_json('https://api.coinmarketcap.com/data-api/v3/global-metrics/quotes/historical', {
            'format': 'chart', 'interval': interval,
            'timeStart': str(now - span), 'timeEnd': str(now),
        })
        qs = (d.get('data') or {}).get('quotes') or []
        out = []
        for item in qs:
            ts = _parse_ts(item.get('timestamp'), 'iso')
            q_list = item.get('quote') or []
            q = q_list[0] if isinstance(q_list, list) and q_list else {}
            total = float(q.get('totalMarketCap') or 0)
            btc_d = float(item.get('btcDominance') or 0)
            eth_d = float(item.get('ethDominance') or 0)
            if ts is None or total <= 0:
                continue
            alt = float(q.get('altcoinMarketCap') or 0)
            total_b = total / 1e9
            total2_b = (alt / 1e9) if alt > 0 else total_b * max(0.0, 1.0 - btc_d / 100.0)
            total3_b = total_b * max(0.0, 1.0 - (btc_d + eth_d) / 100.0)
            out.append({
                'ts': ts, 'day': datetime.fromtimestamp(ts / 1000, UTC).strftime('%Y-%m-%d'),
                'BTC.D': btc_d, 'ETH.D': eth_d,
                'TOTAL': total_b, 'TOTAL2': total2_b, 'TOTAL3': total3_b,
                'vol': float(q.get('totalVolume24H') or 0),
            })
        return out
    return _ci_cached(f'cmc_hist_{interval}', 60.0, _load)


def _fetch_defillama_stables():
    def _load():
        arr = get_json('https://stablecoins.llama.fi/stablecoincharts/all', {})
        if not isinstance(arr, list):
            return []
        out = []
        for r in arr:
            if not isinstance(r, dict):
                continue
            ts = _parse_ts(r.get('date'), 's')
            circ = r.get('totalCirculatingUSD') or {}
            if ts is None or not isinstance(circ, dict):
                continue
            tot = sum(float(v) for v in circ.values() if isinstance(v, (int, float)) and math.isfinite(v) and v > 0)
            if tot > 0:
                out.append({
                    'ts': ts,
                    'day': datetime.fromtimestamp(ts / 1000, UTC).strftime('%Y-%m-%d'),
                    'val_b': tot / 1e9,
                })
        return out
    return _ci_cached('llama_stables', 120.0, _load)


def fetch_crypto_index_quotes():
    """Return latest live quotes + 24h change for BTC.D, ETH.D, TOTAL, TOTAL2, TOTAL3, STABLE.C, STABLE.C.D."""
    latest = _fetch_cmc_latest()
    out = {}
    t = latest['total_b']
    ty = latest['total_y_b']
    bd, bdy = latest['btc_d'], latest['btc_d_y']
    ed, edy = latest['eth_d'], latest['eth_d_y']
    if bd > 0:
        out['BTC.D'] = {'price': bd, 'prev': bdy if bdy > 0 else None}
    if ed > 0:
        out['ETH.D'] = {'price': ed, 'prev': edy if edy > 0 else None}
    if t > 0:
        out['TOTAL'] = {'price': t, 'prev': ty if ty > 0 else None}
        t2 = latest['alt_b'] if latest['alt_b'] > 0 else t * max(0.0, 1.0 - bd / 100.0)
        t2y = ty * max(0.0, 1.0 - bdy / 100.0) if (ty > 0 and bdy > 0) else None
        out['TOTAL2'] = {'price': t2, 'prev': t2y}
        t3 = t * max(0.0, 1.0 - (bd + ed) / 100.0)
        t3y = ty * max(0.0, 1.0 - (bdy + edy) / 100.0) if (ty > 0 and bdy > 0 and edy > 0) else None
        out['TOTAL3'] = {'price': t3, 'prev': t3y}
    try:
        st = _fetch_defillama_stables()
        if st:
            sc = st[-1]['val_b']
            scy = st[-2]['val_b'] if len(st) >= 2 else None
            out['STABLE.C'] = {'price': sc, 'prev': scy}
            if t > 0:
                scd = (sc / t) * 100.0
                scdy = (scy / ty) * 100.0 if (scy and ty > 0) else None
                out['STABLE.C.D'] = {'price': scd, 'prev': scdy}
    except FeedError:
        sc = latest['stable_cmc_b']
        if sc > 0:
            out['STABLE.C'] = {'price': sc, 'prev': None}
            if t > 0:
                out['STABLE.C.D'] = {'price': (sc / t) * 100.0, 'prev': None}
    return out


def _points_to_bars(points):
    rows = []
    prev_c = None
    for ts, val, vol in points:
        if val is None or not math.isfinite(val) or val <= 0:
            continue
        o = prev_c if prev_c is not None else val
        rows.append(bar(ts, o, max(o, val), min(o, val), val, vol or 0))
        prev_c = val
    return rows


def load_crypto_index(symbol, period, before, limit):
    sym = normalize_crypto_index_symbol(symbol)
    if sym not in ('BTC.D', 'ETH.D', 'TOTAL', 'TOTAL2', 'TOTAL3', 'STABLE.C', 'STABLE.C.D'):
        raise ValueError('加密指数代码示例：BTC.D、ETH.D、TOTAL、TOTAL3、STABLE.C、STABLE.C.D')
    if sym in ('STABLE.C', 'STABLE.C.D'):
        if period not in ('1d', '1w', '1M'):
            raise ValueError('稳定币市值指数（STABLE.C / STABLE.C.D）支持日线、周线、月线')
        st = _fetch_defillama_stables()
        if not st:
            raise FeedError('DefiLlama 未返回稳定币历史数据')
        if sym == 'STABLE.C':
            pts = [(r['ts'], r['val_b'], 0) for r in st]
            label = '稳定币总市值 · DefiLlama (十亿美元 B)'
        else:
            cmc_days = {r['day']: r['TOTAL'] for r in _fetch_cmc_history('1d')}
            pts = []
            for r in st:
                tot_b = cmc_days.get(r['day'])
                if tot_b and tot_b > 0:
                    pts.append((r['ts'], (r['val_b'] / tot_b) * 100.0, 0))
            try:
                latest = _fetch_cmc_latest()
                if latest['total_b'] > 0 and st:
                    pts.append((latest['ts'], (st[-1]['val_b'] / latest['total_b']) * 100.0, 0))
            except FeedError:
                pass
            label = '稳定币市占率 · DefiLlama / CMC (%)'
        rows = normalize(_points_to_bars(pts), before)
        if period in ('1w', '1M'):
            rows = _aggregate_daily_bars(rows, period)
        if not rows and not before:
            raise FeedError('稳定币指数暂无有效 K 线')
        return rows[-limit:], len(rows) > limit, label

    if period not in ('1h', '4h', '1d', '1w', '1M'):
        raise ValueError('加密市占率与总市值指数支持 1h、4h、1d、1w、1M 周期')
    cmc_iv = '1d' if period in ('1d', '1w', '1M') else period
    hist = _fetch_cmc_history(cmc_iv)
    pts = [(r['ts'], r[sym], r['vol']) for r in hist]
    try:
        q = fetch_crypto_index_quotes().get(sym)
        latest = _fetch_cmc_latest()
        if q and q.get('price'):
            pts.append((latest['ts'], q['price'], latest['vol24']))
    except FeedError:
        pass
    rows = normalize(_points_to_bars(pts), before)
    if period in ('1w', '1M'):
        rows = _aggregate_daily_bars(rows, period)
    if not rows and not before:
        raise FeedError('CoinMarketCap 暂未返回该指数走势')
    unit = '(%)' if sym.endswith('.D') else '(十亿美元 B)'
    return rows[-limit:], len(rows) > limit, f'加密指数 · CMC {unit}'


def load_yahoo(symbol, period, before, limit, cfg=None):
    sym = symbol.strip().upper()
    if not re.fullmatch(r'[\^A-Z0-9.\-=]{1,18}', sym):
        raise ValueError('Yahoo 代码示例：AAPL、0700.HK、GC=F、^IXIC、2330.TW')
    imap = {'1m': ('1m', '5d'), '3m': ('1m', '5d'), '5m': ('5m', '1mo'), '15m': ('15m', '1mo'), '30m': ('30m', '1mo'),
            '1h': ('60m', '3mo'), '2h': ('60m', '6mo'), '4h': ('60m', '6mo'), '6h': ('60m', '6mo'), '12h': ('60m', '1y'),
            '1d': ('1d', '2y'), '3d': ('1d', '5y'), '1w': ('1wk', '5y'), '1M': ('1mo', '10y'), '3M': ('1mo', '15y')}
    if period not in imap:
        raise ValueError('Yahoo Finance 不支持该周期')
    interval, rng = imap[period]
    params = {'interval': interval, 'range': rng, 'includePrePost': 'false'}
    if before:
        end_s = int((before - 1) / 1000)
        span_days = {'1m': 5, '60m': 120, '1d': 900, '1wk': 3650, '1mo': 3650}.get(interval, 14)
        params = {'interval': interval, 'includePrePost': 'false',
                  'period1': str(max(0, end_s - span_days * 86400)), 'period2': str(end_s)}
    data = None
    last_err = None
    for host in ('query1.finance.yahoo.com', 'query2.finance.yahoo.com'):
        try:
            data = get_json(f'https://{host}/v8/finance/chart/{quote_plus(sym)}', params,
                            {'Accept-Language': 'en-US,en;q=0.9'})
            break
        except FeedError as exc:
            last_err = exc
    if data is None:
        # 自动故障转移：当 Yahoo 限流 (429) 时，美股/港股日周月线自动切至腾讯免费源。
        if period in ('1d', '1w', '1M') and (sym.endswith('.HK') or re.fullmatch(r'[A-Z]{1,6}', sym)):
            try:
                rows, more, _ = load_tencent(sym, period, before, limit, cfg)
                return rows, more, 'Yahoo (已自动切至腾讯备用)'
            except (FeedError, ValueError):
                pass
        raise last_err or FeedError('Yahoo Finance 暂时不可用')
    res = ((data.get('chart') or {}).get('result') or [None])[0]
    if not res:
        raise FeedError('Yahoo Finance 未返回该标的 K 线，请检查代码')
    stamps = res.get('timestamp') or []
    quote = ((res.get('indicators') or {}).get('quote') or [{}])[0]
    opens, highs, lows, closes, vols = quote.get('open') or [], quote.get('high') or [], quote.get('low') or [], quote.get('close') or [], quote.get('volume') or []
    rows = []
    label = 'Yahoo Finance'
    prices = (opens, highs, lows, closes)
    for i, ts in enumerate(stamps):
        if ts is None or any(i >= len(column) or column[i] is None for column in prices):
            if not before and i == len(stamps) - 1:
                label += ' · 末根数据不完整，已略过'
            continue
        rows.append(bar(int(ts) * 1000, opens[i], highs[i], lows[i], closes[i], vols[i] if i < len(vols) and vols[i] is not None else 0))
    valid = normalize(rows, before)
    if interval == '60m':
        meta = res.get('meta') or {}
        if meta.get('dataGranularity') not in (None, '1h', '60m'):
            raise FeedError('Yahoo Finance 返回的小时周期不符')
        # A 16:00 snapshot can carry a 16:00:01 trade time. Allow a partial
        # interval in the same minute, never a later full bar, before resampling.
        if len(valid) > 1 and not valid[-1]['volume'] and valid[-1]['high'] == valid[-1]['low']:
            stamp = valid[-1]['timestamp'] // 1000
            trade = meta.get('regularMarketTime')
            partial = valid[-1]['timestamp'] - valid[-2]['timestamp'] < 3_600_000
            if trade == stamp or (partial and isinstance(trade, int) and stamp < trade and stamp // 60 == trade // 60):
                valid.pop()
    if period in ('3m', '2h', '4h', '6h', '12h', '3d', '3M'):
        valid = _aggregate_daily_bars(valid, period)
    if not valid and not before:
        raise FeedError('Yahoo Finance 在所选周期无有效 K 线')
    return valid[-limit:], len(valid) > limit, label


def load_coinbase(symbol, period, before, limit):
    gmap = {'1m': 60, '5m': 300, '15m': 900, '1h': 3600, '1d': 86400}
    if period not in gmap:
        raise ValueError('Coinbase 支持 1m、5m、15m、1h、1d 周期')
    sym = normalize_crypto_symbol(symbol).replace('/', '-')
    if not re.fullmatch(r'[A-Z0-9]{2,12}-[A-Z0-9]{2,10}', sym):
        raise ValueError('Coinbase 交易对格式示例：BTC/USD、ETH/USD、ETH/BTC')
    gran = gmap[period]
    params = {'granularity': str(gran)}
    if before:
        end_dt = datetime.fromtimestamp((before - 1) / 1000, UTC)
        start_dt = end_dt - timedelta(seconds=gran * min(limit, 280))
        params['start'] = start_dt.isoformat()
        params['end'] = end_dt.isoformat()
    raw = get_json(f'https://api.exchange.coinbase.com/products/{sym}/candles', params)
    if not isinstance(raw, list) or not raw:
        raise FeedError('Coinbase 未返回该交易对 K 线')
    # Coinbase 数组列序：[time_sec, low, high, open, close, volume]
    rows = [bar(int(r[0]) * 1000, r[3], r[2], r[1], r[4], r[5]) for r in raw if isinstance(r, list) and len(r) >= 6]
    valid = normalize(rows, before)
    return valid[-limit:], len(raw) >= 200 and bool(valid), 'Coinbase 现货'


def load_naver(symbol, period, before, limit):
    pmap = {'1d': 'day', '1w': 'week', '1M': 'month'}
    if period not in pmap:
        raise ValueError('Naver 韩股支持日线、周线、月线')
    sym = symbol.strip().upper().replace('.KS', '').replace('.KQ', '')
    if not re.fullmatch(r'\d{6}', sym):
        raise ValueError('韩股请输入 6 位代码，如 005930（三星电子）、000660（SK海力士）')
    end_dt = datetime.fromtimestamp((before - 1) / 1000, CN) if before else datetime.now(CN)
    span_days = 1800 if period in ('1w', '1M') else 540
    start_dt = end_dt - timedelta(days=span_days)
    if period == '1M':
        start_dt = start_dt.replace(month=1, day=1)
    url = 'https://api.finance.naver.com/siseJson.naver?' + urlencode({
        'symbol': sym, 'requestType': '1',
        'startTime': start_dt.strftime('%Y%m%d'), 'endTime': end_dt.strftime('%Y%m%d'),
        'timeframe': pmap[period]
    })
    txt = _fetch_text(url, {'Referer': 'https://finance.naver.com/'})
    rows = []
    for m in re.finditer(r'\[\s*"(\d{8})"\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)', txt):
        d_str = m.group(1)
        ts = _parse_ts(f'{d_str[:4]}-{d_str[4:6]}-{d_str[6:8]}', 'iso')
        if ts is not None:
            rows.append(bar(ts, m.group(2), m.group(3), m.group(4), m.group(5), m.group(6)))
    valid = normalize(rows, before)
    if not valid and not before:
        raise FeedError('Naver 未返回该韩股 K 线，请核对 6 位代码')
    return valid[-limit:], len(valid) > limit, '韩国股市 · Naver'


def load_sina_only(symbol, period, before, limit):
    if not re.fullmatch(r'\d{6}', symbol) or period not in ('5m', '15m', '30m', '1h', '1d'):
        raise ValueError('新浪财经支持 6 位沪深 A 股代码，周期可选 5 分至日线')
    market = 'sh' if symbol.startswith('6') else 'sz' if symbol[0] in '023' else None
    if market is None:
        raise ValueError('新浪财经仅支持沪深 A 股代码')
    raw = get_json('https://quotes.sina.cn/cn/api/json_v2.php/CN_MarketDataService.getKLineData',
                   dict(symbol=market + symbol, scale=240 if period == '1d' else PERIODS[period],
                        ma='no', datalen=1023 if before else limit),
                   {'Referer': 'https://finance.sina.com.cn/'})
    if not isinstance(raw, list) or not raw:
        raise FeedError('新浪财经未返回该股票 K 线')
    rows = normalize([bar(cn_ms(r['day'][:10] if period == '1d' else r['day']), r['open'], r['high'],
                          r['low'], r['close'], r['volume'], r.get('amount')) for r in raw], before)
    return rows[-limit:], (len(rows) > limit if before else len(raw) == limit), '新浪财经 · 不复权'


def valid_custom_url(url):
    """Placeholders can change the data request, never its origin or credentials."""
    try:
        parsed = urlsplit(url)
        return (bool(parsed.hostname) and not any(c in parsed.netloc for c in '{}\\%') and
                parsed.username is None and (parsed.port is None or parsed.port > 0) and
                not any(c.isspace() for c in url) and not parsed.fragment and
                (parsed.scheme == 'https' or (parsed.scheme == 'http' and
                 parsed.hostname in ('127.0.0.1', 'localhost', '::1'))))
    except (ValueError, TypeError):
        return False


def load_custom_json(symbol, period, before, limit, cfg, source_name):
    cfg = cfg or {}
    tpl = str(cfg.get('url') or '').strip()
    if not tpl:
        raise FeedError('自定义数据源未配置接口 URL')
    if not valid_custom_url(tpl):
        raise FeedError('自定义接口仅支持 https:// 或本机 http://127.0.0.1 / localhost')
    pmap = cfg.get('periodMap') if isinstance(cfg.get('periodMap'), dict) else {}
    mapped_period = str(pmap.get(period, period))
    url = (tpl.replace('{symbol}', symbol)
              .replace('{symbol_lower}', symbol.lower())
              .replace('{symbol_nodash}', symbol.replace('/', '').replace('-', ''))
              .replace('{period}', mapped_period)
              .replace('{limit}', str(limit)))
    api_key = str(cfg.get('apiKey') or '').strip()
    api_key_mode = cfg.get('apiKeyMode') if cfg.get('apiKeyMode') in ('none', 'header_bearer', 'header_x_api_key', 'query_apikey') else 'header_bearer'
    if '{apikey}' in url:
        url = url.replace('{apikey}', quote_plus(api_key))
    elif api_key and api_key_mode == 'query_apikey':
        url += ('&' if '?' in url else '?') + 'apikey=' + quote_plus(api_key)
    headers = {}
    if api_key:
        if api_key_mode == 'header_bearer':
            headers['Authorization'] = f'Bearer {api_key}'
        elif api_key_mode == 'header_x_api_key':
            headers['X-API-Key'] = api_key
    if isinstance(cfg.get('headers'), dict):
        for k, v in cfg['headers'].items():
            if isinstance(k, str) and isinstance(v, str) and k.strip():
                headers[k.strip()] = v.strip()
    hdrs = {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) MarketViewer/1.0',
        'Accept': 'application/json', **headers
    }
    try:
        status, body = _http_fetch(url, hdrs, timeout=9)
        if status >= 400:
            raise HTTPError(url, status, '', {}, None)
        payload = json.loads(body)
    except HTTPError as exc:
        raise FeedError(f'{source_name} HTTP {exc.code}') from None
    except (URLError, http.client.HTTPException, TimeoutError, ValueError, OSError):
        raise FeedError(f'{source_name} 连接失败或返回非 JSON 数据') from None

    arr = _extract_path(payload, cfg.get('dataPath', '')) if cfg.get('dataPath') else payload
    if not isinstance(arr, list) or not arr:
        raise FeedError(f'{source_name} 未在路径 "{cfg.get("dataPath") or "(根)"}" 找到 K 线数组')
    fields = cfg.get('fields') if isinstance(cfg.get('fields'), dict) else {}
    f_ts = fields.get('ts', '0')
    f_o = fields.get('o', '1')
    f_h = fields.get('h', '2')
    f_l = fields.get('l', '3')
    f_c = fields.get('c', '4')
    f_v = fields.get('v', '5')
    ts_unit = cfg.get('tsUnit') if cfg.get('tsUnit') in ('ms', 's', 'iso', 'auto') else 'auto'
    rows = []
    for item in arr:
        ts = _parse_ts(_extract_field(item, f_ts), ts_unit)
        o = _extract_field(item, f_o)
        h = _extract_field(item, f_h)
        l = _extract_field(item, f_l)
        c = _extract_field(item, f_c)
        v = _extract_field(item, f_v)
        if ts is None or None in (o, h, l, c):
            continue
        try:
            rows.append(bar(ts, o, h, l, c, 0 if v is None else v))
        except (ValueError, TypeError):
            continue
    valid = normalize(rows, before)
    if not valid and not before:
        raise FeedError(f'{source_name} 解析后无有效 K 线，请检查字段映射')
    return valid[-limit:], False, source_name


def load(source, symbol, period, before=None, refresh=False):
    registry = load_custom_registry()
    custom_items = registry.get('items') if isinstance(registry.get('items'), dict) else {}
    item_cfg = custom_items.get(source) if isinstance(custom_items.get(source), dict) else None
    kind = item_cfg.get('kind') if item_cfg else source
    if period not in PERIODS:
        raise ValueError('不支持的周期')
    if not supports_chart_period(kind, period, symbol):
        raise ValueError('该标的当前不支持' + (' 8 小时线' if period == '8h' else '年线'))
    unit = _CHART_INTERVALS.get(period, {}).get(kind, period)
    if unit == period:
        return _load_source(kind, item_cfg, symbol, period, before, refresh, 3 if refresh else DEFAULT_BAR_LIMIT)

    # Rebuild complete buckets even on a tail refresh. Three raw months cannot
    # reproduce the current year's open, extremes, volume or turnover.
    ratio = {'1h': 8, '4h': 2, '1M': 12, '1d': 366}[unit]
    count = 3 * ratio if refresh else DEFAULT_BAR_LIMIT
    if kind == 'kraken':
        count = 720
    if kind == 'sina':
        count = 1023
    result = _load_source(kind, item_cfg, symbol, unit, before, refresh, count)
    rows = normalize(result['bars'], before)
    if kind == 'coinbase' and period == '12M' and rows:
        # Each response covers fewer than a full year. Complete the oldest
        # calendar year before handing its Jan 1 timestamp to the page cursor.
        for _ in range(2):
            start = datetime.fromtimestamp(rows[0]['timestamp'] / 1000, UTC)
            if (start.month, start.day) == (1, 1) or not result['more']:
                break
            older, more, _ = load_coinbase(symbol, unit, rows[0]['timestamp'], 280)
            if not older:
                result['more'] = False
                break
            rows = normalize(older + rows, before)
            result['more'] = more
    # These markets trade continuously. Missing base candles would understate
    # volume or hide price extremes. Never combine data across a missing slot.
    if kind in CRYPTO or kind == 'coinbase':
        def slot(row):
            ts = row['timestamp']
            if unit == '1M':
                month = datetime.fromtimestamp(ts / 1000, UTC)
                return month.year * 12 + month.month
            return ts // (PERIODS[unit] * 60000)
        if any(slot(right) != slot(left) + 1 for left, right in zip(rows, rows[1:])):
            raise FeedError('基础 K 线存在缺口，无法合成该周期')
    zone = CN if period == '12M' and kind in ('hkstock', 'tencent', 'sina', 'metal', 'naver') else UTC
    bars = _aggregate_daily_bars(rows, period, zone=zone)
    # A capped response can start midway through a bucket. Leave that bucket
    # for the next page instead of presenting a truncated first bar.
    if len(bars) > 1 and (result['more'] or len(rows) >= count):
        first = datetime.fromtimestamp(rows[0]['timestamp'] / 1000, zone)
        partial = first.month != 1 if unit == '1M' else rows[0]['timestamp'] != bars[0]['timestamp']
        if partial:
            bars = bars[1:]
    if refresh:
        bars = bars[-3:]
    if not bars and not before:
        raise FeedError('该标的在所选周期没有有效 K 线')
    return {'bars': bars, 'more': bool(bars) and result['more'], 'label': result['label']}


def _load_source(kind, item_cfg, symbol, period, before, refresh, limit):
    cfg = item_cfg.get('config') if item_cfg and isinstance(item_cfg.get('config'), dict) else {}
    custom_name = item_cfg.get('name') if item_cfg else kind
    if kind == 'tencent':
        rows, more, label = load_tencent(symbol, period, before, limit, cfg)
        if not rows and not before:
            raise FeedError('该标的在所选周期没有有效 K 线，请核对代码或稍后重试')
        return {'bars': rows, 'more': more and bool(rows), 'label': custom_name if item_cfg else label}
    if kind == 'hkstock':
        rows, more, label = load_hkstock(symbol, period, before, limit, cfg)
        if not rows and not before:
            raise FeedError('该港股在所选周期没有有效 K 线，请核对代码或稍后重试')
        return {'bars': rows, 'more': more and bool(rows), 'label': label}
    if kind == 'metal':
        rows, more, label = load_metal(symbol, period, before, limit)
        return {'bars': rows, 'more': more and bool(rows), 'label': label}
    if kind == 'forex':
        rows, more, label = load_forex(symbol, period, before, limit)
        return {'bars': rows, 'more': more and bool(rows), 'label': label}
    if kind == 'crypto_index':
        rows, more, label = load_crypto_index(symbol, period, before, limit)
        return {'bars': rows, 'more': more and bool(rows), 'label': label}
    if kind == 'yahoo':
        rows, more, label = load_yahoo(symbol, period, before, limit, cfg)
        return {'bars': rows, 'more': more and bool(rows), 'label': label}
    if kind == 'coinbase':
        rows, more, label = load_coinbase(symbol, period, before, limit)
        return {'bars': rows, 'more': more and bool(rows), 'label': label}
    if kind == 'naver':
        rows, more, label = load_naver(symbol, period, before, limit)
        return {'bars': rows, 'more': more and bool(rows), 'label': label}
    if kind == 'sina':
        rows, more, label = load_sina_only(symbol, period, before, limit)
        if not rows and not before:
            raise FeedError('该标的在所选周期没有有效 K 线，请核对代码或稍后重试')
        return {'bars': rows, 'more': more and bool(rows), 'label': custom_name if item_cfg else label}
    if kind == 'custom_json':
        rows, more, label = load_custom_json(symbol, period, before, limit, cfg, custom_name)
        return {'bars': rows, 'more': more and bool(rows), 'label': label}

    if (kind=='kraken' and period in ('1M', '3M', '3m', '2h', '6h', '12h', '3d')) or (
        kind=='ashare' and period not in ('1m','5m','15m','30m','1h','2h','1d','1w','1M','3M','12M')
    ):
        raise ValueError('当前数据源不支持该周期')
    prefs = load_source_prefs()
    if cfg:
        prefs = {**prefs, **cfg}
    source = kind
    if source in CRYPTO:
        symbol = normalize_crypto_symbol(symbol)
        if not re.fullmatch(r'[A-Z0-9]{2,12}/[A-Z0-9]{2,10}', symbol):
            raise ValueError('交易对格式示例：ETH/USDT、ETH/BTC 或 ETH/USD')
        base, quote = symbol.split('/')
        if source == 'binance':
            req_iv = '1M' if period == '3M' else period
            args = dict(symbol=base+quote, interval=req_iv, limit=limit)
            if before:
                args['endTime'] = before-1
            raw = get_json('https://data-api.binance.vision/api/v3/klines', args)
            if not isinstance(raw, list):
                raise FeedError('币安没有返回 K 线，请检查交易对')
            rows = [bar(r[0], *r[1:6], turnover=r[7] if len(r)>7 and r[7] else None) for r in raw]
            if period == '3M':
                rows = _aggregate_daily_bars(normalize(rows, before), '3M')
            more = len(raw) == limit
        elif source == 'okx':
            bar_param = {
                '1h':'1H','2h':'2H','4h':'4H','6h':'6Hutc','12h':'12Hutc',
                '1d':'1Dutc','3d':'3Dutc','1w':'1Wutc','1M':'1Mutc','3M':'3Mutc',
            }.get(period, period)
            req_lim = min(limit, 100 if before else 300)
            args = dict(instId=base+'-'+quote, bar=bar_param, limit=req_lim)
            if before:
                args['after'] = before
            raw = get_json('https://www.okx.com/api/v5/market/' +
                           ('history-candles' if before else 'candles'), args)
            if raw.get('code') != '0':
                raise FeedError('OKX 请求失败，请检查交易对及访问地区')
            rows = [bar(r[0], *r[1:6], turnover=r[7] if len(r)>7 and r[7] else None) for r in raw['data']]
            more = len(rows) == req_lim
            # OKX candles 单次上限 300；首屏若目标为 500 根，自动向前补 2 页 history-candles 满足 MA365
            if not before and not refresh and limit > 300 and more and rows:
                for _ in range(2):
                    if len(rows) >= limit:
                        break
                    oldest_ts = min(x['timestamp'] for x in rows)
                    h_lim = min(100, limit - len(rows))
                    try:
                        hraw = get_json('https://www.okx.com/api/v5/market/history-candles',
                                        dict(instId=base+'-'+quote, bar=bar_param, after=oldest_ts, limit=h_lim))
                        if hraw.get('code') != '0' or not hraw.get('data'):
                            more = False
                            break
                        extra = [bar(r[0], *r[1:6], turnover=r[7] if len(r)>7 and r[7] else None) for r in hraw['data']]
                        rows.extend(extra)
                        more = len(extra) == h_lim
                        if not more:
                            break
                    except Exception:
                        break
        else:
            raw = get_json('https://api.kraken.com/0/public/OHLC', {
                'pair': ('XBT' if base == 'BTC' else base) + quote, 'interval': PERIODS[period]})
            if raw.get('error'):
                raise FeedError('Kraken 未返回行情：' + ', '.join(raw['error'])[:120])
            values = next((v for k, v in raw['result'].items() if k != 'last'), [])
            rows = [bar(int(r[0])*1000, *r[1:5], r[6], float(r[5])*float(r[6])) for r in values]
            if refresh:
                rows = rows[-limit:]
            more = False
        label = dict(binance='币安现货', okx='OKX 现货', kraken='Kraken 现货')[source]
    elif source == 'alpaca':
        if not re.fullmatch(r'[A-Z][A-Z0-9.\-]{0,11}', symbol):
            raise ValueError('请输入美股代码，如 AAPL')
        key, secret = credentials()
        end = datetime.now(UTC) if not before else datetime.fromtimestamp((before-1)/1000, UTC)
        start = end-timedelta(days=3650 if period in ('1w','1M','3M') else 900 if period in ('1d','3d') else 180 if period in ('1h','2h','4h','6h','8h','12h') else 35)
        if period == '1M' and not refresh:
            start = start.replace(month=1, day=1, hour=0, minute=0, second=0, microsecond=0)
        if period == '12M':
            # Fetch whole calendar years; the normal intraday window is only 35 days.
            start = datetime(end.year - (3 if refresh else 50), 1, 1, tzinfo=ZoneInfo('America/New_York'))
        feed = prefs.get('alpaca_feed') if prefs.get('alpaca_feed') in ('iex', 'sip') else 'iex'
        adj = prefs.get('alpaca_adjustment') if prefs.get('alpaca_adjustment') in ('raw', 'split', 'all') else 'raw'
        tf_map = {
            '1h':'1Hour','2h':'2Hour','4h':'4Hour','6h':'6Hour','8h':'8Hour','12h':'12Hour',
            '1d':'1Day','3d':'1Day','1w':'1Week','1M':'1Month','3M':'1Month','12M':'12Month',
        }
        args = dict(symbols=symbol, timeframe=tf_map.get(period, period[:-1]+'Min'),
                    start=start.isoformat(), end=end.isoformat(), limit=limit, sort='desc', feed=feed,
                    adjustment=adj)
        raw = get_json('https://data.alpaca.markets/v2/stocks/bars', args,
                       {'APCA-API-KEY-ID':key,'APCA-API-SECRET-KEY':secret})
        rows = [bar(datetime.fromisoformat(r['t'].replace('Z','+00:00')).timestamp()*1000,
                    r['o'],r['h'],r['l'],r['c'],r['v'],r['vw']*r['v'] if r.get('vw') is not None else None) for r in (raw.get('bars') or {}).get(symbol, [])]
        if period == '12M':
            rows = _native_years(normalize(rows, before), ZoneInfo('America/New_York'))
        elif period in ('3d', '3M'):
            rows = _aggregate_daily_bars(normalize(rows, before), period)
        more = bool(raw.get('next_page_token')) or len(rows) == limit
        adj_label = {'raw': '不复权', 'split': '拆股复权', 'all': '前复权'}[adj]
        label = f'Alpaca · {feed.upper()} · {adj_label}'
    elif source == 'ashare':
        rows, more, label = load_china(symbol, period, before, limit, prefs)
    else:
        raise ValueError('不支持的市场')
    rows = normalize(rows, before)
    if not rows and not before:
        raise FeedError('该标的在所选周期没有有效 K 线，请核对代码或稍后重试')
    return {'bars': rows, 'more': more and bool(rows), 'label': label}


def cn_ms(value):
    return int(datetime.fromisoformat(value).replace(tzinfo=CN).timestamp()*1000)


def load_china(symbol, period, before, limit, prefs=None):
    prefs = prefs or {}
    sym_up = str(symbol or '').strip().upper()
    if period not in ('1m', '5m', '15m', '30m', '1h', '2h', '1d', '1w', '1M', '3M', '12M'):
        raise ValueError('沪深 A 股支持 1m~2h、日、周、月、季、年线')
    if re.fullmatch(r'(SH|SZ)\d{6}', sym_up):
        market, symbol = sym_up[:2].lower(), sym_up[2:]
    elif re.fullmatch(r'\d{6}', sym_up):
        symbol = sym_up
        market = 'sh' if symbol.startswith('6') else 'sz' if symbol[0] in '023' else None
        if market is None:
            raise ValueError('此行情入口支持沪深 A 股')
    else:
        raise ValueError('请输入六位沪深 A 股代码，周期可选 1 分钟至年线')
    provider = prefs.get('ashare_provider') if prefs.get('ashare_provider') in ('auto', 'tencent', 'sina', 'eastmoney') else 'auto'
    fqt = prefs.get('ashare_fqt') if prefs.get('ashare_fqt') in (0, 1, 2) else 0
    fqt_label = {0: '不复权', 1: '前复权', 2: '后复权'}[fqt]
    fqt_tx = {0: 'raw', 1: 'qfq', 2: 'hfq'}[fqt]

    def _try_tencent():
        if period == '12M':
            return _tencent_years(market + symbol, before, limit, {'fqt': fqt_tx})
        return load_tencent(market + symbol, period, before, limit, {'fqt': fqt_tx})

    def _try_eastmoney():
        klt_map = {'1m': '1', '5m': '5', '15m': '15', '30m': '30', '1h': '60', '2h': '60', '1d': '101', '1w': '102', '1M': '103', '3M': '103', '12M': '106'}
        klt = klt_map[period]
        end = datetime.fromtimestamp((before-1)/1000, CN).strftime('%Y%m%d') if before else '20500101'
        req_lmt = min(1000, limit * 2 if period == '2h' else (limit * 3 if period == '3M' else limit))
        args = dict(secid=('1.' if market=='sh' else '0.')+symbol, klt=klt, fqt=fqt, end=end,
                    lmt=req_lmt+(250 if before and period not in ('1d','1w','1M','3M','12M') else 0), fields1='f1,f2,f3,f4,f5,f6',
                    fields2='f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61',
                    ut='7eea3edcaed734bea9cbfc24409ed989')
        data = get_json('https://push2his.eastmoney.com/api/qt/stock/kline/get', args,
                        {'Referer':'https://quote.eastmoney.com/'})
        candles = (data.get('data') or {}).get('klines', [])
        rows = []
        for line in candles:
            t,o,c,h,l,v,*extra = line.split(',')
            amount = extra[0] if extra and extra[0] not in ('','-') else None
            rows.append(bar(cn_ms(t), o,h,l,c,float(v)*100,amount))
        valid = normalize(rows,before)
        if period == '12M':
            # Eastmoney labels annual candles by the last trading day (today for
            # the current year). Use a stable Jan 1 key across refreshes/sources.
            valid = _native_years(valid, CN)
        elif period in ('2h', '3M'):
            valid = _aggregate_daily_bars(valid, period, cn_session=True)
        if not valid:
            raise FeedError('东方财富未返回该股票的 K 线')
        return valid[-limit:], len(candles) >= args['lmt'] or len(valid)>limit, f'东方财富 · {fqt_label}'

    def _try_sina():
        if period == '1m':
            # 当日 1 分钟实时 K 线兜底（新浪官方分时转 1m OHLCV）
            txt = _fetch_text(f'https://cn.finance.sina.com.cn/minline/getMinlineData?symbol={market+symbol}&version=7.11.0&dpc=1',
                              {'Referer':'https://finance.sina.com.cn/'})
            arr = ((json.loads(txt).get('result') or {}).get('data')) or []
            if not arr:
                raise FeedError('新浪 1 分钟线暂无数据')
            day_str = datetime.now(CN).strftime('%Y-%m-%d')
            rows = []
            prev_c = None
            for r in arr:
                tm = str(r.get('m') or '').strip()
                if len(tm) < 5:
                    continue
                px = float(r.get('p') or 0)
                if px <= 0:
                    continue
                o = prev_c if prev_c is not None else px
                rows.append(bar(cn_ms(f'{day_str} {tm[:8]}'), o, max(o, px), min(o, px), px, float(r.get('v') or 0)))
                prev_c = px
            valid = normalize(rows, before)
            if not valid:
                raise FeedError('新浪 1 分钟线无有效 K 线')
            return valid[-limit:], False, '新浪财经 · 今日 1 分钟'
        scale = 240 if period in ('1d', '1w', '1M', '3M', '12M') else (60 if period == '2h' else PERIODS[period])
        req_len = 1023 if (before or period in ('2h', '1w', '1M', '3M', '12M')) else limit
        raw = get_json('https://quotes.sina.cn/cn/api/json_v2.php/CN_MarketDataService.getKLineData',
                       dict(symbol=market+symbol, scale=scale, ma='no', datalen=req_len),
                       {'Referer':'https://finance.sina.com.cn/'})
        if not isinstance(raw, list) or not raw:
            raise FeedError('新浪未返回该股票的 K 线')
        is_daily = period in ('1d', '1w', '1M', '3M', '12M')
        rows = normalize([bar(cn_ms(r['day'][:10] if is_daily else r['day']), r['open'],r['high'],
                              r['low'],r['close'],r['volume'],r.get('amount')) for r in raw],before)
        if period == '12M':
            rows = _aggregate_daily_bars(rows, period, cn_session=True)
            if len(raw) == req_len and rows:
                rows = rows[1:]  # Sina caps daily history and cannot page before the cutoff.
            if not rows and not before:
                raise FeedError('新浪年线历史不足')
            return rows[-limit:], len(rows) > limit, '新浪财经 · 不复权'
        if period in ('2h', '1w', '1M', '3M'):
            rows = _aggregate_daily_bars(rows, period, cn_session=True)
        if not rows:
            raise FeedError('新浪未返回有效 K 线')
        return rows[-limit:], (len(rows)>limit if before else len(raw)==req_len), '新浪财经 · 不复权'

    runners = {'tencent': _try_tencent, 'sina': _try_sina, 'eastmoney': _try_eastmoney}
    tx_ok = period in ('1d', '1w', '1M', '3M', '12M')
    if provider != 'auto':
        if provider == 'tencent' and not tx_ok:
            order = ['sina', 'eastmoney'] if period != '1m' else ['eastmoney', 'sina']
        else:
            order = [provider]
    elif period == '12M':
        # Prefer native years regardless of the latency ranking. Sina has no
        # adjustment option, so it cannot substitute for adjusted A-shares.
        order = ['eastmoney', 'tencent'] + (['sina'] if fqt == 0 else [])
    else:
        if period == '1m':
            base = ['eastmoney', 'sina']
        elif tx_ok:
            base = ['tencent', 'sina', 'eastmoney']
        else:
            base = ['sina', 'eastmoney']
        order = health_rank([f'cn_{p}' for p in base])
        order = [n[3:] for n in order]

    last_err = None
    for p_name in order:
        hkey = f'cn_{p_name}'
        t0 = time.monotonic()
        try:
            res = runners[p_name]()
            health_record(hkey, True, (time.monotonic() - t0) * 1000.0)
            return res
        except (FeedError, ValueError, TypeError) as exc:
            health_record(hkey, False)
            last_err = exc
    raise FeedError(str(last_err) if last_err else '腾讯、新浪与东方财富均未返回该股票的 K 线') from None
