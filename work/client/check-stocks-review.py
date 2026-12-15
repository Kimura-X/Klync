"""Deterministic exchange clocks and offline quote fixtures. Never uses a real ledger or credentials."""
import tempfile
import unittest
import sys
from datetime import datetime
from decimal import Decimal
from pathlib import Path
from unittest.mock import patch
from zoneinfo import ZoneInfo

sys.path.insert(0,str(Path(__file__).resolve().parent.parent/'market'))
import market_request
import paper
import paper_markets as markets


def ms(when, zone='Asia/Shanghai'):
    return int(datetime.fromisoformat(when).replace(tzinfo=ZoneInfo(zone)).timestamp()*1000)


class MarketTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)

    def call(self, when, op='paper_confirm', **opts):
        if len(when) <= 8:
            when = '2026-12-15 '+when
        now = ms(when)
        payload = dict(op=op,source='ashare',symbol='600519',ccy='CNY',side='buy',qty='100',
                       price='10',kind='limit',limitPrice='10',quoteAt=now,exchangeAt=now,
                       printType='trade',revision=0)
        payload.update(opts)
        with patch('paper.time.time_ns',return_value=now*1000000):
            return paper.request(payload,self.path)

    def test_schedule_and_timestamps(self):
        for when in ('09:14:59','09:25','09:29','11:30','12:59','15:00','15:15',
                     '2026-12-13 10:00','2026-10-01 10:00','2026-02-20 10:00'):
            with self.subTest(when=when), self.assertRaises(ValueError):
                self.call(when)
        for invalid in [dict(exchangeAt=1),dict(exchangeAt=None),dict(printType='indicative'),
                        dict(exchangeAt=ms('2026-12-15 09:29:59')),dict(quoteAt=ms('2026-12-15 09:29:58'))]:
            with self.subTest(**invalid), self.assertRaises(ValueError):
                self.call('09:30',**invalid)
        self.assertEqual(self.call('09:30',kind='market')['outcome'],'filled')

    def test_open_call_uses_only_result_and_cannot_cancel_late(self):
        a = self.call('09:15',printType='indicative')
        self.assertEqual(a['outcome'],'open')
        self.assertEqual(Decimal(a['frozen']),Decimal('1001'))
        self.call('09:19:59','paper_cancel',orderId=a['pending'][0]['id'],revision=1)
        b = self.call('09:20',revision=2)
        with self.assertRaisesRegex(ValueError,'不可撤单'):
            self.call('09:21','paper_cancel',revision=3,orderId=b['pending'][0]['id'])
        with self.assertRaisesRegex(ValueError,'仅接受限价'):
            self.call('09:22',kind='market',revision=3)
        for stage in ('09:24:59','09:25:01'):
            self.assertEqual(self.call(stage,'paper_match',price='9')['matched'],0)
        done = self.call('09:25:03','paper_match',price='9.78',printType='openPrint')
        self.assertEqual(done['matched'],1)
        self.assertEqual(done['trades'][0]['price'],'9.78')
        self.assertEqual(done['positions'][0]['available'],'0')

    def test_lunch_close_auction_and_daily_expiry(self):
        a = self.call('11:29',limitPrice='9')
        self.assertEqual(self.call('11:45','paper_match',price='8')['matched'],0)
        self.assertEqual(self.call('13:00','paper_match',price='9.90')['matched'],0)
        b = self.call('14:57',printType='indicative',revision=1)
        self.assertEqual(b['outcome'],'open')
        with self.assertRaises(ValueError):
            self.call('14:58','paper_cancel',orderId=a['pending'][0]['id'],revision=2)
        self.assertEqual(self.call('14:59','paper_match',price='9')['matched'],0)
        result = self.call('15:00:02','paper_match',price='9.33',printType='closePrint')
        self.assertEqual(result['matched'],1)
        self.assertEqual(len(result['pending']),0)
        self.assertEqual({o['status'] for o in result['history']},{'expired','filled'})
        self.assertEqual(result['cash'],result['available'])

    def test_missing_closing_quote_no_forward_fill(self):
        self.call('14:59',limitPrice='9')
        self.assertEqual(self.call('15:01','paper_pending')['pending'],[])
        result = self.call('2026-12-16 10:00','paper_match',price='8')
        self.assertFalse(result['trades'])
        self.assertEqual(result['available'],'100000')
        self.assertEqual(result['history'][0]['status'],'expired')

    def test_t_plus_one_mixed_holdings_and_reservations(self):
        self.call('2026-12-14 14:01',qty='200')
        a = self.call('10:00',revision=1)
        self.assertEqual(a['positions'][0]['locked'],'100')
        self.assertEqual(a['positions'][0]['available'],'200')
        b = self.call('10:02',side='sell',limitPrice='11',revision=2)
        self.assertEqual(b['positions'][0]['available'],'100')
        with self.assertRaises(ValueError):
            self.call('10:04',side='sell',qty='200',revision=3)
        self.call('10:05',side='sell',revision=3)
        with self.assertRaises(ValueError):
            self.call('10:06',side='sell',revision=4)
        c = self.call('10:10','paper_match',price='11.23')
        self.assertEqual(c['positions'][0]['available'],'0')
        with self.assertRaisesRegex(ValueError,'T\\+1'):
            self.call('10:15',side='sell',revision=5)
        d = self.call('2026-12-16 10:00',side='sell',revision=5)
        self.assertFalse(d['positions'])

    def test_sizes_ticks_and_bands(self):
        for invalid in [dict(symbol='SH000001'),dict(symbol='399001'),dict(symbol='200001'),
                        dict(symbol='510300'),dict(qty='101'),dict(qty='0.1'),dict(limitPrice='10.001'),
                        dict(symbol='688001',qty='199'),dict(symbol='300001',qty='300100',limitPrice='0.01'),
                        dict(lower='9.0',upper='11.0',limitPrice='11.01')]:
            with self.subTest(**invalid), self.assertRaises(ValueError):
                self.call('10:00',**invalid)
        a = self.call('10:00',symbol='688001',qty='201')
        self.assertEqual(a['outcome'],'filled')
        self.call('2026-12-16 10:00',symbol='688001',qty='200',side='sell',revision=1)
        result = self.call('2026-12-16 10:01',symbol='688001',qty='1',side='sell',revision=2)
        self.assertFalse(result['positions'])

    def test_hk_half_day_us_dst_and_crypto_independent(self):
        hk = dict(source='hkstock',ccy='HKD',symbol='00700',qty='1')
        us = dict(source='alpaca',ccy='USD',symbol='AAPL',qty='1')
        for when, item in [('12:30',hk),('2026-12-24 13:01',hk),('2026-12-25 10:00',hk),
                           ('22:29',us),('2026-11-28 02:00',us),('2026-07-03 23:00',us)]:
            with self.subTest(when=when), self.assertRaises(ValueError):
                self.call(when,**item)
        self.assertEqual(self.call('13:01',**hk)['outcome'],'filled')
        self.assertEqual(self.call('22:30',**us)['outcome'],'filled')
        self.assertTrue(markets.session('alpaca',ms('2026-06-16 21:30'))['canMarket'])
        self.assertFalse(markets.session('alpaca',ms('2026-06-16 21:29'))['canMarket'])
        self.assertEqual(self.call('2026-12-26 08:00',source='kraken',ccy='USD',symbol='ETH/USD',revision=1)['outcome'],'filled')

    def test_quote_metadata_preserves_book_vs_trade(self):
        row = ['']*49
        row[3:7] = ['10','10','9.87','2300']
        row[47:49] = ['11','9']
        for hms, kind in [('091733','indicative'),('092501','openPrint'),('093011','trade'),
                          ('145701','indicative'),('150002','closePrint')]:
            row[30] = '20261215'+hms
            v = market_request._stock_print(row,True)
            self.assertEqual(v['printType'],kind)
            self.assertEqual(v['upper'],'11.0')
            if kind=='openPrint':
                self.assertEqual(v['printPrice'],9.87)
        row[6]='0'
        self.assertEqual(market_request._stock_print(row,True)['printType'],'indicative')
        self.assertEqual(market_request._local_quote_time('2026/12/15 10:01:00','Asia/Hong_Kong'),ms('2026-12-15 10:01'))
        self.assertEqual(market_request._us_quote_time('2026-12-15T15:00:00.000000000Z'),ms('2026-12-15 23:00'))

if __name__ == '__main__':
    unittest.main()
