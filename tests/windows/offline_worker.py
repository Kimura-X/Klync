"""Deterministic market responses below the real desktop dispatcher. Never contact any service."""
from pathlib import Path
import math
import os
import socket
import sys

root = Path(__file__).resolve().parents[2]
backend = root / 'work/windows/Host/bin/Release/net10.0-windows/win-x64/Resources/backend'
sys.path.insert(0, str(backend))
assert Path(os.environ['KLYNC_WINDOWS_ROOT']).name == '新用户 Klync'


def offline(*args, **kwargs):
    raise OSError('Network unavailable in offline UI pass')


socket.getaddrinfo = offline
socket.socket.connect = offline
import market_request as worker


def candles(source, symbol, period, before=None, refresh=False):
    if symbol == 'OFFLINE/USDT':
        raise worker.FeedError('网络不可用，请检查连接')
    bars = []
    previous = 96
    for i in range(130):
        opened = round(previous + .16 * math.sin(2 * i), 2)
        close = 102 if i == 129 else round(96 + i * .05 + 1.8 * math.sin(i / 9)
                                            + .6 * math.cos(i / 3) + .4 * math.sin(i * 1.5), 2)
        bars.append(dict(timestamp=1750000000000 + i * 3600000, open=opened,
                         high=round(max(opened, close) + .08 * (1 + i % 6), 2),
                         low=round(min(opened, close) - .07 * (1 + i % 7), 2),
                         close=close, volume=70 + (43 * i) % 151))
        previous = close
    return dict(bars=bars, more=False, label='测试行情')


def fixture_request(req, *args, **kwargs):
    from io import BytesIO
    import json
    if req.full_url == 'https://fixture.invalid/v1/models':
        return BytesIO(b'{"data":[{"id":"fixture"}]}')
    if req.full_url != 'https://fixture.invalid/v1/chat/completions':
        return offline()
    chunk = {'choices': [{'delta': {'content': '合成报告 <script>ignored</script>。\n' * 4}}]}
    return BytesIO(b'data: ' + json.dumps(chunk).encode() + b'\n\ndata: [DONE]\n')


worker.ai_research.urllib.request.urlopen = fixture_request
worker.ai_research.feeds_load = candles
worker.ai_research.fetch_crypto_index_quotes = lambda *a, **kw: {}
worker._fetch_ashare_timeshare = lambda symbol: dict(symbol=symbol, preClose=10, phase='trading',
    points=[dict(time=t, price=p, avg=10, volume=100) for t, p in
            [('09:30', 10.0), ('11:30', 10.1), ('13:01', 10.2), ('14:55', 10.15)]])
worker._cached_load = candles
worker._batch_quotes = lambda args: {'items': []}
def ranked(market, provider=None):
    if provider == 'sina':
        raise worker.FeedError('429')
    symbol = dict(cn='SH600111', us='AAPL', crypto='ETH/USDT')[market]
    name = dict(cn='沪深样例', us='Apple', crypto='ETH')[market]
    return hub._rank(market, [dict(symbol=symbol, name=name, price=12, pct=3.25,
                                   source=hub.BOARD_SOURCES[market])], '合成行情')


from datetime import datetime, timezone
hub = worker.market_overview
hub._ranked_stock = ranked
hub.BOARD_LOADERS['binance'] = lambda: ranked('crypto')
fixture_time = datetime(2026, 12, 20, tzinfo=timezone.utc)
snapshot = hub.market_macro.snapshot
hub.market_macro.snapshot = lambda: snapshot(fixture_time)
hub.market_macro.PUBLIC_SERIES = dict(fx=offline, calendar=lambda: hub.market_calendar.calendar(
    now=fixture_time, offline=('BLS', 'BEA')), fed=lambda: snapshot(fixture_time)['fed'],
    yieldCurve=lambda: snapshot(fixture_time)['yieldCurve'])
# Two imported pending orders that collapse to the same JavaScript Number.
if os.environ.get('KLYNC_TEST_WIDE_IDS') == '1':
    from contextlib import closing
    import paper
    import time
    paper.request(dict(op='paper_snapshot', ccy='USDT'))
    with closing(paper.connect_ledger(Path(os.environ['KLYNC_WINDOWS_ROOT']) / 'Paper/ledger.sqlite3')) as db, db:
        db.execute("INSERT INTO sqlite_sequence(name,seq) VALUES ('orders',?)", (2**53 - 1,))
        db.execute("UPDATE accounts SET revision=? WHERE ccy='USDT'", (10**16 - 4,))
    for n in (0, 1):
        paper.request(dict(op='paper_confirm', ccy='USDT', source='binance', symbol='ETH/USDT',
                           side='buy', qty='1', kind='limit', limitPrice=str(n + 1), price='100',
                           quoteAt=int(time.time() * 1000), revision=10**16 - 4 + n))
worker._run_daemon()
