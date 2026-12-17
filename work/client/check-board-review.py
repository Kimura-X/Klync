"""Offline regression checks for live movers, rate limits and restart recovery."""
import json
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'market'))
import feeds
import market_overview as hub
import market_request as worker


def eastmoney(url,params,*args,**kwargs):
    assert 'eastmoney.com' in url and params['fid']=='f3'
    up = params['po']==1
    us = '105' in params['fs']
    code = ('USA' if up else 'USB') if us else ('688001' if up else '300001')
    row = dict(f12=code,f13=105 if us else int(up),f14='Company',f2='10.26',f3=2.6 if up else -1)
    return {'data':{'diff':{'0':row}}}


def sina(url,params,*args,**kwargs):
    assert params['node']=='hs_a' and params['sort']=='changepercent'
    up = params['asc']==0
    return [dict(code='601234' if up else '000001',trade='9.9',changepercent='1.5' if up else '-7.1',name='测试')]


class BoardTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.folder = Path(self.tmp.name)
        for mock in (patch.object(feeds,'_http_fetch',side_effect=AssertionError('unexpected HTTP')),
                     patch.dict(hub._BOARD_STATE,clear=True)):
            mock.start()
            self.addCleanup(mock.stop)
        clock = patch.object(hub.time,'time',return_value=1800000000)
        self.now = clock.start()
        self.addCleanup(clock.stop)

    def board(self,market='cn',force=False):
        return hub.get_overview({'only':'movers','moverMarket':market,'force':force},
                                board_cache_dir=self.folder)['movers']

    def test_429_skips_source_and_persists_retry_after(self):
        def fake(url,*args,**kwargs):
            if 'sina.com' in url:
                raise HTTPError(url,429,'',{'Retry-After':'1800'},None)
            if 'eastmoney.com' in url:
                return 200,json.dumps(eastmoney(url,{'fid':'f3','fs':'m:1','po':int('po=1' in url)})).encode()
            self.fail(url)
        with patch.object(feeds,'_http_fetch',side_effect=fake) as http:
            result = self.board()
            self.assertEqual(result['provider'],'东方财富')
            self.assertTrue(result['fallback'])
            self.assertNotIn('sampleSize',result)
            self.assertEqual(result['gainers'][0]['symbol'],'688001')
            self.assertEqual(result['losers'][0]['symbol'],'300001')
            self.assertEqual(http.call_count,4)
            hub._BOARD_STATE.clear()
            self.now.return_value+=1000
            http.reset_mock()
            self.assertEqual(self.board(force=True)['provider'],'东方财富')
            self.assertEqual(http.call_count,2)
            self.assertTrue(all('eastmoney.com' in c.args[0] for c in http.call_args_list))
        self.now.return_value+=801
        with patch.object(hub,'get_json',side_effect=sina):
            self.assertFalse(self.board()['fallback'])

    def test_malformed_us_response_switches_to_both_sides_of_one_feed(self):
        with patch.object(hub,'_fetch_text',return_value='<html>service unavailable</html>'), \
                patch.object(hub,'get_json',side_effect=eastmoney):
            b = self.board('us')
        self.assertEqual(b['provider'],'东方财富')
        self.assertEqual([b[k][0]['symbol'] for k in ('gainers','losers')],['USA','USB'])
        self.assertEqual(b['gainers'][0]['source'],'alpaca')

    def test_invalid_or_unsorted_pair_falls_back_without_combining_sources(self):
        def fake(url,params,*args,**kwargs):
            if 'sina.com' in url:
                rows = sina(url,params)
                if params['asc']==1:
                    rows.append(dict(code='000012',trade=1,changepercent=-9))
                return rows
            return eastmoney(url,params)
        with patch.object(hub,'get_json',side_effect=fake):
            result = self.board()
        self.assertEqual(result['provider'],'东方财富')
        self.assertNotIn('601234',str(result))
        with patch.object(hub,'get_json',return_value=sina('',dict(asc=0,node='hs_a',sort='changepercent'))), \
                self.assertRaisesRegex(feeds.FeedError,'重复'):
            hub._ranked_stock('cn','sina')

    def test_full_snapshot_routes_after_ranked_feeds_fail(self):
        def fake(url,params,*args,**kwargs):
            if 'nasdaq.com' in url:
                return {'data':{'rows':[dict(symbol='TEST',pctchange='1.3%',lastsale='$9.32')]}}
            if 'zizizaizai' in url:
                return {'code':200,'data':{'columns':['ts_code','name','close','pre_close'],
                                           'count':1,'rows':[['600001.SH','测试',9,10]]}}
            raise feeds.FeedError('数据源响应超时')
        with patch.object(hub,'get_json',side_effect=fake),patch.object(hub,'_fetch_text',return_value=''):
            self.assertEqual(self.board('us')['provider'],'Nasdaq 股票筛选器')
            self.assertEqual(self.board()['provider'],'自在量化')

    def test_concurrent_and_manual_refresh_coalesce_and_reuse_disk(self):
        with patch.object(hub,'get_json',side_effect=sina) as get:
            with ThreadPoolExecutor(max_workers=6) as pool:
                boards = list(pool.map(lambda _:self.board(force=True),range(8)))
            self.assertEqual(get.call_count,2)
            self.assertTrue(all(b==boards[0] for b in boards))
            hub._BOARD_STATE.clear()
            self.now.return_value+=90
            self.assertEqual(self.board(),boards[0])
            self.assertEqual(get.call_count,2)
            self.now.return_value+=35
            self.assertGreater(self.board()['ts'],boards[0]['ts'])
            self.assertEqual(get.call_count,4)

    def test_all_unavailable_stale_label_and_cutoff(self):
        with patch.object(hub,'get_json',side_effect=sina):
            saved = self.board()
        hub._BOARD_STATE.clear()
        self.now.return_value+=125
        with patch.object(hub,'get_json',side_effect=feeds.FeedError('数据源 HTTP 429')) as get:
            result = self.board()
            self.assertTrue(result['stale'])
            self.assertEqual(result['ts'],saved['ts'])
            self.assertEqual(get.call_count,5)
            hub._BOARD_STATE.clear()
            self.assertTrue(self.board(force=True)['stale'])
            self.assertEqual(get.call_count,5)
            self.now.return_value+=96*3600
            with self.assertRaisesRegex(feeds.FeedError,'429'):
                self.board()
            with self.assertRaisesRegex(feeds.FeedError,'秒后可重试'):
                self.board(force=True)

    def test_bad_cache_and_cross_market_cache_are_ignored(self):
        file = self.folder/'cn.json'
        file.write_text('corrupt')
        with patch.object(hub,'get_json',side_effect=sina):
            self.board()
        (self.folder/'us.json').write_bytes(file.read_bytes())
        with patch.object(hub,'_fetch_text',return_value=''),patch.object(hub,'get_json',side_effect=feeds.FeedError('offline')):
            with self.assertRaises(feeds.FeedError):
                self.board('us')

    def test_ranked_us_filters_security_types_and_keeps_four_letter_symbols(self):
        def text(url,*args,**kwargs):
            pairs = [('AMODW',316.67),('BZAIW',132.91),('AMOD',131.72),('ABCD.U',100),('SNOW',4)] \
                if 'asc=0' in url else [('FOFO',-66.16),('TRIB',-64.2),('QUMSR',-37.9)]
            return 'var('+json.dumps({'data':[dict(symbol=c,name='Issuer',chg=p,price=10) for c,p in pairs]})+');'
        with patch.object(hub,'_fetch_text',side_effect=text):
            result = self.board('us')
        self.assertEqual([r['symbol'] for r in result['gainers']],['AMOD','SNOW'])
        self.assertEqual([r['symbol'] for r in result['losers']],['FOFO','TRIB'])

    def test_diagnostics_and_disabled_source(self):
        for failure, message in [(TimeoutError(),'超时'),(ConnectionResetError(),'连接失败'),(None,'格式异常')]:
            with patch.object(feeds,'_http_fetch',side_effect=failure,return_value=(200,b'not json')), \
                    self.assertRaisesRegex(feeds.FeedError,message):
                feeds.get_json('https://example.invalid',{})
        with patch.object(worker,'_effective_catalog',return_value=([],None)), \
                patch.object(hub,'get_overview') as get, self.assertRaisesRegex(feeds.FeedError,'未启用'):
            worker.request({'op':'market_overview','only':'movers','moverMarket':'us'})
        get.assert_not_called()


if __name__=='__main__':
    unittest.main()
