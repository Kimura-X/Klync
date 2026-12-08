#!/usr/bin/env python3
import json
import os
import sys
import time
import webbrowser
from collections import OrderedDict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock, Timer
from urllib.parse import parse_qs, urlsplit

from feeds import FeedError, load

ROOT = Path(__file__).resolve().parent
ASSETS = {'/': ('index.html','text/html; charset=utf-8'), '/app.js': ('app.js','text/javascript'),
          '/style.css': ('style.css','text/css'), '/chart.js': ('vendor/klinecharts.min.js','text/javascript')}
CACHE = OrderedDict()
LOCK = Lock()


def bars(params):
    source,symbol,period = [params.get(k,[''])[0] for k in ('source','symbol','period')]
    before = int(params['before'][0]) if 'before' in params else None
    if before is not None and not 1 <= before <= int(time.time()*1000)+86400000:
        raise ValueError('日期范围无效')
    refresh = params.get('refresh') == ['1']
    key = source,symbol,period,before,refresh
    ttl = 300 if before else 8 if source=='ashare' else 3
    with LOCK:
        hit = CACHE.get(key)
        if hit and time.monotonic()-hit[0]<ttl:
            return hit[1]
    value = load(source,symbol,period,before,refresh)
    with LOCK:
        CACHE[key] = time.monotonic(),value
        CACHE.move_to_end(key)
        while len(CACHE)>160:
            CACHE.popitem(last=False)
    return value


class Handler(BaseHTTPRequestHandler):
    def send(self, code, data, mime='application/json; charset=utf-8'):
        self.send_response(code)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' wss://data-stream.binance.vision wss://ws.okx.com:8443 wss://ws.kraken.com; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.headers.get('Host','').split(':')[0] not in ('127.0.0.1','localhost'):
            self.send(403,b'{}')
            return
        url = urlsplit(self.path)
        if url.path in ASSETS:
            name, mime = ASSETS[url.path]
            self.send(200,(ROOT/name).read_bytes(),mime)
            return
        try:
            if url.path=='/api/status':
                value = {'service':'klinechart-local-market','version':'10.1.1'}
            elif url.path=='/api/bars':
                value = bars(parse_qs(url.query))
            else:
                self.send(404,b'{}')
                return
        except (ValueError, FeedError, KeyError, IndexError, TypeError) as exc:
            reason = str(exc) if isinstance(exc,(FeedError,ValueError)) else '数据源响应字段异常'
            self.send(400 if isinstance(exc,ValueError) else 502,json.dumps({'error':reason},ensure_ascii=False).encode())
            return
        self.send(200,json.dumps(value,allow_nan=False,ensure_ascii=False).encode())

    def log_message(self, format, *args):
        pass


def main():
    port = int(os.getenv('KLINE_PORT','18772'))
    url = f'http://127.0.0.1:{port}/'
    try:
        server = ThreadingHTTPServer(('127.0.0.1',port), Handler)
    except OSError as error:
        sys.exit(f'本机端口 {port} 无法启动：{error}')
    print(f'KLineChart 正在运行 {url}  按 Ctrl+C 停止。', flush=True)
    if '--no-browser' not in sys.argv:
        Timer(0.4,webbrowser.open,args=[url]).start()
    server.serve_forever()


if __name__=='__main__':
    main()
