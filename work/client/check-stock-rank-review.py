"""Stock pickers use only the provider's market-wide data. No live requests."""
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'market'))
import market_request as mr


def rank(market='ashare'):
    return mr.request(dict(op='stock_ranking', market=market))


def primary(*rows):
    return {'data': {'diff': [dict(f12=code, f14=name, f20=cap) for code, name, cap in rows]}}


class CapRanking(unittest.TestCase):
    def setUp(self):
        mr._CAP_CACHE.clear()
        self.addCleanup(mr._CAP_CACHE.clear)

    def test_sort_dedupe_tie_and_invalid(self):
        rows = primary(('600002','乙',90), ('600001','甲','90'), ('600003','丙',100),
                       ('600003','丙',20), ('300001','丁','-'), ('300004','',99),
                       ('SH000001','指数',999), ('09988','其他市场',1000), ('600004','戊',True),
                       ('600005','己','NaN'), ('600006','庚',-1), ('600007','辛','Infinity'))
        with patch.object(mr, 'get_json', return_value=rows) as feed:
            got = rank()
            self.assertEqual([i['symbol'] for i in got['items']], ['600003','600001','600002'])
            self.assertTrue(all(i['source']=='ashare' for i in got['items']))
            self.assertEqual(feed.call_args.args[1]['fid'], 'f20')
            self.assertEqual(feed.call_args.args[1]['po'], 1)
            self.assertNotIn('128', feed.call_args.args[1]['fs'])
            self.assertFalse(got['stale'])
            self.assertGreater(got['fetchedAt'], 0)

    def test_market_isolation_ten_and_cache_expiry(self):
        cn = primary(*[(str(600000+i), '样本'+str(i), i) for i in range(1,15)])
        hk = primary((700,'港股样本',200), ('00000','无效',30), ('002475','其他市场',1000))
        with patch.object(mr, 'get_json', side_effect=[cn,hk]) as feed:
            a = rank()
            self.assertEqual(len(a['items']), 10)
            self.assertEqual(a['items'][-1]['symbol'], '600005')
            b = rank('hkstock')
            self.assertEqual([i['symbol'] for i in b['items']], ['00700'])
            self.assertIn('m:128',feed.call_args.args[1]['fs'])
            self.assertEqual(a, rank())
            self.assertEqual(b, rank('hkstock'))
            self.assertEqual(feed.call_count, 2)
        with patch.object(mr,'get_json',side_effect=mr.FeedError('offline')):
            mr._CAP_CACHE['ashare'] = (mr.time.monotonic()-301,a)
            self.assertEqual(rank(),dict(a,stale=True))
            mr._CAP_CACHE['ashare'] = (mr.time.monotonic()-86401,a)
            self.assertEqual(rank(),{'items':[]})

    def test_backup_and_no_static_picks(self):
        backup=[dict(code='002475',name='立讯精密',mktcap=80),dict(code='000001',name='样本',mktcap=75)]
        with patch.object(mr,'get_json',side_effect=[{},backup,{},[dict(symbol='00001',cname='中文名',market_value='100')]]) as feed:
            got = rank()
            self.assertEqual(got['provider'],'新浪财经')
            self.assertEqual(got['items'][0]['symbol'],'002475')  # no blacklist either
            self.assertEqual(feed.call_args.args[1]['sort'],'mktcap')
            self.assertEqual(rank('hkstock')['items'][0]['name'],'中文名')
            self.assertEqual(feed.call_args.args[1]['sort'],'market_value')
        mr._CAP_CACHE.clear()
        with patch.object(mr,'get_json',side_effect=[{},backup[::-1],{},None]) as feed:
            self.assertEqual(rank(),{'items':[]})  # ignored sort column
            self.assertEqual(rank('hkstock'),{'items':[]})
            with self.assertRaises(ValueError):
                rank('alpaca')
            self.assertEqual(feed.call_count,4)

    def test_legacy_encoding(self):
        response=json.dumps([dict(code='600001',name='中文名',mktcap=123)],ensure_ascii=False)
        with patch('feeds._http_fetch',side_effect=[(200,b'{}'),(200,response.encode('gb18030'))]):
            self.assertEqual(rank()['items'][0]['name'],'中文名')


if __name__ == '__main__':
    unittest.main()
