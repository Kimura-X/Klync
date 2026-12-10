import sys
from unittest.mock import patch
from pathlib import Path
import json
sys.path.insert(0,str(Path(__file__).parent/'market'))
import feeds
t=1700000000000
def example(url,params,headers=None):
    if 'binance' in url:
        return [[t,10,12,9,11,7],[t+60000,11,13,10,12,4]]
    if 'okx.com' in url:
        return {'code':'0','data':[[t+60000,11,13,10,12,4,'','',1],[t,10,12,9,11,7,'','',1]]}
    if 'kraken' in url:
        return {'error':[],'result':{'XETHZUSD':[[t//1000,10,12,9,11,10.5,7,2]],'last':t//1000}}
    if 'alpaca' in url:
        assert headers=={'APCA-API-KEY-ID':'fixture','APCA-API-SECRET-KEY':'fixture'}
        return {'bars':{'AAPL':[{'t':'2023-11-14T22:13:20Z','o':10,'h':12,'l':9,'c':11,'v':7}]}}
    if 'gtimg.cn' in url:
        return {'data':{'sz002475':{'day':[['2023-11-14','10','11','12','9','7']]}}}
    if 'eastmoney' in url:
        assert params['secid']=='0.002475'
        return {'data':{'klines':['2023-11-14,10,11,12,9,7,0']}}
    raise AssertionError(url)
with patch('feeds.get_json',side_effect=example),patch('feeds.credentials',return_value=('fixture','fixture')):
    for source,sym in [('binance','ETH/USDT'),('okx','ETH/USDT'),('kraken','ETH/USD'),('alpaca','AAPL'),('ashare','002475')]:
        res=feeds.load(source,sym,'1d')
        bars=res['bars']
        assert bars and bars[0]['volume']==(700 if source=='ashare' else 7)
        assert all(b['high']>=b['close']>=b['low'] for b in bars)
        older=feeds.load(source,sym,'1d',before=t+500)
        assert all(b['timestamp']<t+500 for b in older['bars'])
        print(source,'✓ schema and history boundary')
# 5m 分钟线默认新浪优先，失败自动熔断降级到东财
with patch('feeds.get_json',side_effect=[feeds.FeedError(),{'data':{'klines':['2023-11-14 09:35,5,6,7,4,120,0']}}]):
    v=feeds.load('ashare','600519','5m');assert v['label'].startswith('东方财富') and v['bars'][0]['volume']==12000
assert feeds.health_is_open('cn_sina')
assert feeds.health_rank(['cn_sina','cn_eastmoney'])[0]=='cn_eastmoney'
print('A 股腾讯优先与自动熔断切换 ✓')
