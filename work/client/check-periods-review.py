"""Offline reference candles for native and aggregated 8h / 12M intervals."""
from datetime import datetime
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'market'))
import feeds as f
import market_request as mr


def ms(date, zone=f.UTC):
    return int(datetime.fromisoformat(date).replace(tzinfo=zone).timestamp()*1000)


def kline(ts, value):
    return [ts, value, value+2, value-1, value+1, 3, '0', 10]


class Intervals(unittest.TestCase):
    def setUp(self):
        for name, kwargs in [('load_custom_registry',dict(return_value={})),
                             ('load_source_prefs',dict(return_value={})),
                             ('_http_fetch',dict(side_effect=AssertionError('unexpected HTTP')))]:
            stub = patch.object(f,name,**kwargs)
            stub.start()
            self.addCleanup(stub.stop)

    def test_binance_native_and_annual_refresh(self):
        t = ms('2026-12-01')
        with patch.object(f,'get_json',return_value=[kline(t,100)]) as request:
            self.assertEqual(f.load('binance','BTC/USDT','8h')['bars'][0]['timestamp'], t)
            self.assertEqual(request.call_args.args[1]['interval'],'8h')
        months = [kline(ms(f'{y}-{m:02d}-01'), m+100) for y in range(2022,2027) for m in range(1,13)]
        months[-12][2] = 300
        months[-8][3] = 40

        def endpoint(url, params):
            self.assertEqual(params['interval'],'1M')
            return [r for r in months if r[0]<=params.get('endTime',t)][-params['limit']:]

        with patch.object(f,'get_json',side_effect=endpoint):
            full = f.load('binance','BTC/USDT','12M')['bars']
            tail = f.load('binance','BTC/USDT','12M',refresh=True)['bars']
            older = f.load('binance','BTC/USDT','12M',before=ms('2026-01-01'))['bars']
        self.assertEqual(len(full),5)
        self.assertEqual(tail,full[-3:])
        self.assertEqual(older,full[:-1])
        self.assertEqual(full[-1], f.bar(ms('2026-01-01'),101,300,40,113,36,120))

    def test_no_combining_across_missing_crypto_candles(self):
        start=ms('2026-01-01')
        with patch.object(f,'get_json',return_value=[kline(start,100),kline(ms('2026-03-01'),120)]):
            with self.assertRaisesRegex(f.FeedError,'缺口'):
                f.load('binance','BTC/USDT','12M')
        with patch.object(f,'get_json',return_value={'code':'0','data':[kline(start,100),kline(start+28800000,120)]}):
            with self.assertRaisesRegex(f.FeedError,'缺口'):
                f.load('okx','BTC/USDT','8h',refresh=True)

    def test_okx_boundaries_and_exclusive_pages(self):
        t = ms('2026-12-01')
        data = [kline(t+i*14400000,30+i) for i in range(7)]
        def endpoint(url, params):
            self.assertEqual(params['bar'],'4H')
            return {'code':'0','data':[r for r in data[::-1] if r[0]<params.get('after',t+86400000*2)][:params['limit']]}
        with patch.object(f,'get_json',side_effect=endpoint):
            full = f.load('okx','ETH/USDT','8h')['bars']
            tail = f.load('okx','ETH/USDT','8h',refresh=True)['bars']
            earlier = f.load('okx','ETH/USDT','8h',before=full[2]['timestamp'])['bars']
        self.assertEqual([b['timestamp'] for b in full],[t+i*28800000 for i in range(4)])
        self.assertEqual(full[0],f.bar(t,30,33,29,32,6,20))
        self.assertEqual(tail,full[-3:])
        self.assertEqual(earlier,full[:2])
        with patch.object(f,'get_json',return_value={'code':'0','data':[kline(t,20)]}) as req:
            self.assertEqual(f.load('okx','ETH/USDT','12M')['bars'][0]['timestamp'],ms('2026-01-01'))
            self.assertEqual(req.call_args.args[1]['bar'],'1Mutc')

    def test_shanghai_hong_kong_and_us_years(self):
        data = [['2025-12-31',10,11,12,9,6],['2026-01-01',11,13,14,10,7]]
        with patch.object(f,'_tencent_fetch_series',return_value=data),patch.object(f,'load_source_prefs',return_value={'ashare_provider':'tencent'}):
            for source,sym in [('ashare','SH000001'),('hkstock','00700')]:
                rows = f.load(source,sym,'12M')['bars']
                self.assertEqual([r['timestamp'] for r in rows],[ms(f'{y}-01-01',f.CN) for y in [2025,2026]])
                with self.assertRaises(ValueError):
                    f.load(source,sym,'8h')
        data={'bars':{'AAPL':[dict(t='2026-01-01T05:00:00Z',o=10,h=12,l=9,c=11,v=8)]}}
        with patch.object(f,'credentials',return_value=('fixture','fixture')),patch.object(f,'get_json',return_value=data) as req:
            f.load('alpaca','AAPL','8h')
            self.assertEqual(req.call_args.args[1]['timeframe'],'8Hour')
            annual=f.load('alpaca','AAPL','12M')['bars']
            self.assertEqual(req.call_args.args[1]['timeframe'],'12Month')
            self.assertLess(int(req.call_args.args[1]['start'][:4]),2020)
            self.assertEqual(req.call_args.args[1]['adjustment'],'raw')
            self.assertEqual(annual[0]['volume'],8)
            self.assertEqual(annual[0]['timestamp'],ms('2026-01-01',ZoneInfo('America/New_York')))

    def test_kraken_local_rollup(self):
        t=ms('2026-01-01')
        data={'result':{'XBTUSD':[[t//1000+14400*i,100,120,90,110,105,10,0] for i in range(4)]}}
        with patch.object(f,'get_json',return_value=data) as req:
            rows=f.load('kraken','BTC/USD','8h')['bars']
            self.assertEqual(req.call_args.args[1]['interval'],240)
            self.assertEqual([r['volume'] for r in rows],[20,20])
            with self.assertRaises(ValueError):
                f.load('kraken','BTC/USD','12M')
            self.assertEqual(req.call_count,1)

    def test_mainland_native_priority_dates_and_refresh(self):
        raw = ['2025-12-31,10,11,13,8,1234,23000', '2026-12-15,11,13,14,10,1200,24200']
        def endpoint(url, params, headers):
            self.assertIn('eastmoney.com',url)
            self.assertEqual((params['klt'],params['fqt']),('106',1))
            selected=[line for line in raw if line[:10].replace('-','')<=params['end']]
            return {'data':{'klines':selected}}
        with patch.object(f,'load_source_prefs',return_value={'ashare_fqt':1}), \
             patch.object(f,'get_json',side_effect=endpoint), \
             patch.object(f,'_tencent_fetch_series',side_effect=AssertionError('should use native 106')):
            rows=f.load('ashare','600000','12M')['bars']
            self.assertEqual(rows[1],f.bar(ms('2026-01-01',f.CN),11,14,10,13,120000,24200))
            raw[-1]=raw[-1].replace('12-15','12-16')
            self.assertEqual(f.load('ashare','600000','12M',refresh=True)['bars'],rows)
            self.assertEqual(f.load('ashare','600000','12M',before=rows[1]['timestamp'])['bars'],rows[:1])

    def test_fallback_uses_matching_adjustment_and_whole_year(self):
        series=[[f'2026-{m:02d}-01',10+m,11+m,12+m,9+m,1] for m in range(1,13)]
        with patch.object(f,'load_source_prefs',return_value={'ashare_fqt':2}), \
             patch.object(f,'get_json',side_effect=f.FeedError('offline')), \
             patch.object(f,'_tencent_fetch_series',return_value=series) as backup:
            res=f.load('ashare','600000','12M',refresh=True)
            self.assertEqual(backup.call_args.args[1],'month')
            self.assertEqual(backup.call_args.args[-1],'hfq')
            self.assertEqual(res['bars'],[f.bar(ms('2026-01-01',f.CN),11,24,10,23,1200)])
        with patch.object(f,'load_source_prefs',return_value={'ashare_provider':'eastmoney'}), \
             patch.object(f,'get_json',return_value={'data':{'klines':['2026-01-31,1,2,3,1,100','2026-02-28,2,3,4,2,111']}}):
            with self.assertRaisesRegex(f.FeedError,'周期'):
                f.load('ashare','600000','12M')

    def test_unavailable_including_saved_sources(self):
        with patch.object(f,'load_custom_registry',return_value={'items':{'saved':{'kind':'forex','periods':['8h','12M']}}}):
            for kind,sym,p in [
              ('forex','USDCNY','8h'),('saved','EURUSD','8h'),('metal','AU0','8h'),
              ('metal','AG0','8h'),('metal','XAU/USD','8h'),('crypto_index','TOTAL3','8h'),
              ('crypto_index','BTC.D','12M'),('crypto_index','STABLE.D','12M'),
              ('crypto_index','STABLE.C.D','12M'),('crypto_index','STABLE','8h'),
              ('custom_json','ABC','12M'),('custom_json','ABC','8h')]:
                with self.subTest(kind=kind,symbol=sym,period=p),self.assertRaises(ValueError):
                    f.load(kind,sym,p)
        with patch.object(mr,'_read_json',return_value={'items':{'saved':{'kind':'forex','periods':['1d','8h','12M']}}}):
            entry=next(x for x in mr._effective_catalog()[0] if x['id']=='saved')
            self.assertEqual(entry['periods'],['1d','12M'])
        self.assertEqual(mr.ai_research._norm_period('年线','kraken',symbol='BTC/USD'),'1d')
        self.assertEqual(mr.ai_research._norm_period('8小时','metal',symbol='AU0'),'1d')
        self.assertEqual(mr.ai_research._norm_period('8小时','metal',symbol='GC'),'8h')

    def test_international_futures_and_stable_supply(self):
        start=ms('2026-01-01')
        hours=[f.bar(start+i*3600000,10+i,12+i,9+i,11+i,2) for i in range(8)]
        with patch.object(f,'load_yahoo',return_value=(hours,False,'test')) as req:
            rows=f.load('metal','GC','8h')['bars']
            self.assertEqual(req.call_args.args[:2],('GC=F','1h'))
            self.assertEqual(rows,[f.bar(start,10,19,9,18,16)])
        with patch.object(f,'_fetch_defillama_stables',return_value=[{'ts':start,'val_b':10},{'ts':start+86400000,'val_b':12}]):
            self.assertEqual(f.load('crypto_index','STABLE.C','12M')['bars'],[f.bar(start,10,12,10,12,0)])

    def test_yahoo_rejects_bad_intervals_and_ignores_extra_snapshot(self):
        start=ms('2026-12-01')//1000
        ts=[start+3600*i for i in range(9)]
        quote=dict(open=[10]*9, high=[12]*8+[10], low=[9]*8+[10], close=[11]*8+[10], volume=[5]*8+[0])
        result=dict(meta={'regularMarketTime':ts[-1],'dataGranularity':'1h'},timestamp=ts,indicators={'quote':[quote]})
        with patch.object(f,'get_json',return_value={'chart':{'result':[result]}}) as req:
            with self.assertRaises(ValueError):
                f.load('yahoo','AAPL','12M')
            req.assert_not_called()
            self.assertEqual(f.load('yahoo','AAPL','8h')['bars'],[f.bar(start*1000,10,12,9,11,40)])
            result['meta']['dataGranularity']='1d'
            with self.assertRaises(f.FeedError):
                f.load('yahoo','AAPL','8h')

    def test_forex_annual_uses_sina_daily_only(self):
        data='var("2025-12-31,2,1,3,2|2026-01-02,3,1,4,3|2026-12-14,4,2,6,5")'
        with patch.object(f,'_fetch_text',return_value=data),patch.object(f,'load_yahoo') as yahoo:
            self.assertEqual(f.load('forex','USDCNY','12M',refresh=True)['bars'][-1],
                             f.bar(ms('2026-01-01',f.CN),3,6,1,5,0))
            with patch.object(f,'_fetch_text',side_effect=f.FeedError('offline')),self.assertRaises(f.FeedError):
                f.load('forex','USDCNY','12M')
            yahoo.assert_not_called()

    def test_coinbase_fetches_the_start_of_the_year(self):
        start=ms('2024-01-01')
        days=[[start//1000+i*86400,10,14,12,13,2] for i in range(366)]
        def page(url,params):
            end=datetime.fromisoformat(params['end']).timestamp() if 'end' in params else days[-1][0]
            return [r for r in days[::-1] if r[0]<=end][:300]
        with patch.object(f,'get_json',side_effect=page):
            for refresh in (False, True):
                rows=f.load('coinbase','BTC/USD','12M',refresh=refresh)['bars']
                self.assertEqual(rows,[f.bar(start,12,14,10,13,732)])

    def test_catalog_and_mixed_turnover(self):
        with patch.object(mr,'_read_json',return_value={'items':{'okx':{'periods':['1d']}}}):
            for item in mr._effective_catalog()[0]:
                self.assertEqual('12M' in item['periods'],item['id'] not in ('kraken','yahoo'))
                self.assertEqual('8h' in item['periods'],item['id'] in ('binance','okx','kraken','alpaca','yahoo','metal'))
        samples = [f.bar(ms('2024-02-29'),10,15,8,12,1,12), f.bar(ms('2024-12-31'),11,16,9,13,5)]
        self.assertEqual(f._aggregate_daily_bars(samples,'12M'),[f.bar(ms('2024-01-01'),10,16,8,13,6)])


if __name__=='__main__':
    unittest.main()
