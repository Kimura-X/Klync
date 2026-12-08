import json
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from feeds import load


def check(item):
    source, symbol, period = item
    try:
        result = load(source,symbol,period)
        bars = result['bars']
        assert all(a['timestamp']<b['timestamp'] for a,b in zip(bars,bars[1:]))
        return dict(source=source,symbol=symbol,ok=True,count=len(bars),lastBar=bars[-1]['timestamp'],feed=result['label'])
    except Exception as exc:
        return dict(source=source,symbol=symbol,ok=False,error=str(exc))


def run():
    pairs = [('binance','ETH/USDT','1h'),('okx','ETH/USDT','1h'),('kraken','ETH/USD','1h'),
             ('alpaca','AAPL','1d'),('ashare','002475','1d')]
    with ThreadPoolExecutor(max_workers=5) as pool:
        results = list(pool.map(check,pairs))
    report = {'at':datetime.now(timezone.utc).isoformat(),'feeds':results}
    for item in results:
        print(item['source'], item['symbol'], str(item['count'])+' 根' if item['ok'] else item['error'], flush=True)
    if os.getenv('KLINE_REPORT'):
        file=Path(os.environ['KLINE_REPORT'])
        tmp=file.with_suffix('.tmp-'+str(os.getpid()))
        tmp.write_text(json.dumps(report,ensure_ascii=False))
        os.replace(tmp,file)
    return all(item['ok'] for item in results)


if __name__=='__main__':
    raise SystemExit(0 if run() else 1)
