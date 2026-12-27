"""Offline paper ledger tests. No network, account or production directories."""
import concurrent.futures
from decimal import Decimal
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch
from datetime import datetime
from zoneinfo import ZoneInfo

import paper


class PaperTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)
        self.order = dict(source='binance', symbol='ETH/USDT', ccy='USDT', side='buy',
                          price='100', qty='2', revision=0, quoteAt=time.time_ns()//1000000)

    def fill(self, **kw):
        return paper.request(dict(self.order, op='paper_confirm', **kw), self.path)

    def read(self, ccy='USDT', offset=0):
        return paper.request(dict(ccy=ccy, op='paper_snapshot', offset=offset), self.path)

    def test_statistics_cover_all_fills_and_reset_by_currency(self):
        def report():
            return paper.request(dict(ccy='USDT', op='paper_snapshot', statistics=True), self.path)['statistics']
        self.assertEqual(report()['sells'], 0)
        for i in range(12):
            self.fill(revision=i*2)
            self.fill(revision=i*2+1, side='sell', price='110' if i%2 else '90')
        self.assertTrue(self.read()['more'])
        self.assertNotIn('statistics', self.read())
        s = report()
        self.assertEqual((s['fills'], s['sells'], s['wins'], s['losses']), (24, 12, 6, 6))
        self.assertEqual(Decimal(s['curve'][-1]), Decimal('-4.8'))
        self.assertEqual(Decimal(s['realized']), Decimal(self.read()['realized']))
        self.assertEqual(Decimal(s['fees']), Decimal('4.8'))
        self.assertEqual(Decimal(s['best']), Decimal('19.58'))
        self.assertEqual(Decimal(s['worst']), Decimal('-20.38'))
        self.assertEqual(self.read()['revision'], 24)
        paper.request(dict(op='paper_reset', ccy='USDT', resetCurrency='USDT', revision=24), self.path)
        self.assertEqual(report()['fills'], 0)

    def test_cost_basis_fees_roundtrip_and_reopen(self):
        before = self.read()
        preview = paper.request(dict(self.order, op='paper_preview'), self.path)
        self.assertEqual(self.read(), before)
        self.assertEqual(self.fill()['cash'], preview['cash'])
        self.fill(price='200', revision=1)
        partial = self.fill(side='sell', price='180', qty='1', revision=2)
        self.assertEqual(Decimal(partial['realized']), Decimal('29.67'))
        self.assertEqual(Decimal(partial['positions'][0]['basis']), Decimal('450.45'))
        self.fill(side='sell', price='200', qty='3', revision=3)
        saved = self.read()
        self.assertEqual(saved['positions'], [])
        self.assertEqual(len(saved['trades']), 4)
        self.assertEqual(Decimal(saved['cash']), Decimal('100178.62'))
        self.assertEqual(Decimal(saved['realized']), Decimal('178.62'))
        self.assertEqual(Decimal(saved['fees']), Decimal('1.38'))
        self.assertEqual((self.path/'ledger.sqlite3').stat().st_mode & 0o777, 0o600)

    def test_bad_orders_have_no_effect(self):
        for invalid in [dict(qty=x) for x in ('', '0', '-1', 'NaN', 'Inf', '1e-8', '0.000000001', '1000', 1.5)] + [
            dict(kind='stop'), dict(kind='limit'), dict(kind='limit',limitPrice='0'),
            dict(kind='limit',limitPrice='-10'), dict(side='sell'), dict(side='hold'), dict(source='hkstock'), dict(symbol='ETH/BTC'),
            dict(price='NaN'), dict(price='-1'), dict(price=None), dict(quoteAt=1),
            dict(quoteAt=self.order['quoteAt']+90000), dict(revision=None), dict(ccy='USD'),
            dict(source='ashare',symbol='SH000001',ccy='CNY'),
            dict(source='alpaca',symbol='AAPL',ccy='USD',qty='1.2')]:
            with self.subTest(invalid), self.assertRaises(ValueError):
                self.fill(**invalid)
        self.assertEqual(self.read()['revision'], 0)

    def test_isolation_and_reset(self):
        self.fill()
        self.fill(source='okx',revision=1)
        self.fill(source='kraken',symbol='ETH/USD',ccy='USD')
        t = int(datetime(2026,12,15,10,tzinfo=ZoneInfo('Asia/Shanghai')).timestamp()*1000)
        with patch('paper.time.time_ns', return_value=t*1000000):
            self.fill(source='hkstock',symbol='00700',ccy='HKD',quoteAt=t,exchangeAt=t,printType='trade')
            self.fill(source='ashare',symbol='600519',ccy='CNY',qty='100',quoteAt=t,exchangeAt=t,printType='trade')
        self.assertEqual(len(self.read()['positions']), 2)
        with self.assertRaises(ValueError):
            self.fill(revision=2, qty='3', side='sell')
        reset = dict(op='paper_reset', ccy='USDT', revision=2)
        with self.assertRaises(ValueError):
            paper.request(reset, self.path)
        paper.request(dict(reset,resetCurrency='USDT'), self.path)
        self.assertFalse(self.read()['trades'])
        self.assertEqual(self.read()['cash'],'100000')
        for currency in ('USD','HKD','CNY'):
            self.assertEqual(len(self.read(currency)['trades']),1)
        with self.assertRaises(ValueError):
            self.fill()

    def tick(self, price, **kw):
        req = dict(op='paper_match', source='binance', symbol='ETH/USDT', ccy='USDT',
                   price=price, quoteAt=time.time_ns()//1000000)
        return paper.request(dict(req, **kw), self.path)

    def cancel(self, order, revision, ccy='USDT'):
        return paper.request(dict(op='paper_cancel', ccy=ccy, orderId=order['id'],
                                  revision=revision), self.path)

    def test_pending_reservation_reopen_and_cancel(self):
        self.assertEqual(paper.request(dict(op='paper_pending'), self.path)['pending'], [])
        self.assertFalse((self.path/'ledger.sqlite3').exists())
        state = self.fill(kind='limit', limitPrice='90')
        order, = state['pending']
        self.assertEqual(state['outcome'], 'open')
        self.assertEqual(Decimal(state['available']), Decimal('99819.82'))
        self.assertEqual(Decimal(state['frozen']), Decimal('180.18'))
        self.assertFalse(state['trades'] or state['positions'] or state['history'])
        self.assertEqual(paper.request(dict(op='paper_pending'), self.path)['pending'], [order])
        with self.assertRaises(ValueError):
            self.fill(qty='998', revision=1)
        with self.assertRaises(ValueError):
            self.cancel(order, 0, 'USD')
        self.assertEqual(self.tick('90', quoteAt=order['created']-1)['matched'], 0)
        with self.assertRaises(ValueError):
            self.tick('70', quoteAt=1)
        for data in (self.tick('91'), self.tick('80',source='okx'), self.tick('80',symbol='BTC/USDT')):
            self.assertEqual(data['matched'], 0)
        released = self.cancel(order, 1)
        self.assertEqual(released['available'], '100000')
        self.assertEqual(released['history'][0]['status'], 'canceled')
        with self.assertRaises(ValueError):
            self.cancel(order, 2)
        self.assertEqual(self.tick('75')['matched'], 0)
        self.assertEqual(self.read(), released)

    def test_fill_better_price_and_freeze_sales(self):
        self.fill(kind='limit', limitPrice='90')
        self.fill(kind='limit', limitPrice='80', revision=1)
        filled = self.tick('89')
        self.assertEqual(filled['matched'], 1)
        self.assertEqual(filled['trades'][0]['price'], '89')
        self.assertEqual(Decimal(filled['available']), Decimal('99661.662'))
        self.assertEqual(self.tick('89')['matched'], 0)
        self.assertEqual(self.tick('80')['matched'], 1)
        sale = self.fill(side='sell',kind='limit',limitPrice='105',qty='3',revision=4)
        self.assertEqual(sale['positions'][0]['available'], '1')
        with self.assertRaises(ValueError):
            self.fill(side='sell',qty='2',revision=5)
        self.fill(side='sell',qty='1',revision=5)
        done = self.tick('106')
        self.assertEqual(done['matched'], 1)
        self.assertFalse(done['positions'] or done['pending'])
        self.assertEqual(Decimal(done['cash'])-paper.START, Decimal(done['realized']))
        marketable = self.fill(kind='limit',limitPrice='102',revision=7)
        self.assertEqual(marketable['outcome'], 'filled')
        self.assertEqual(marketable['history'][0]['fillPrice'], '100')
        sale = self.fill(side='sell',kind='limit',limitPrice='105',revision=8)
        released = self.cancel(sale['pending'][0], 9)
        self.assertEqual(released['positions'][0]['available'], '2')

    def test_reset_only_this_currency_and_multiple_fills(self):
        self.fill(kind='limit', limitPrice='90', ccy='USD', symbol='ETH/USD')
        self.fill(kind='limit', limitPrice='90')
        self.fill(kind='limit', limitPrice='85', revision=1)
        self.assertEqual(self.tick('85')['matched'],2)
        self.fill(kind='limit', limitPrice='80', revision=4)
        result = paper.request(dict(op='paper_reset', ccy='USDT', revision=5,
                                    resetCurrency='USDT'), self.path)
        self.assertEqual(result['available'], '100000')
        self.assertFalse(result['positions'] or result['trades'] or result['history'] or result['pending'])
        self.assertEqual(self.tick('79')['matched'],0)
        self.assertEqual(len(self.read('USD')['pending']),1)

    def test_cancel_racing_a_fill_is_atomic(self):
        order, = self.fill(kind='limit', limitPrice='90')['pending']
        with concurrent.futures.ThreadPoolExecutor(2) as pool:
            tick = pool.submit(self.tick, '90')
            try:
                self.cancel(order, 1)
                canceled = True
            except ValueError:
                canceled = False
            self.assertEqual(tick.result()['matched'], int(not canceled))
        after = self.read()
        self.assertEqual(after['revision'], 2)
        self.assertEqual(len(after['trades']), int(not canceled))
        self.assertFalse(after['pending'])
        self.assertEqual(after['cash'], after['available'])

    def test_concurrent_confirmation(self):
        def submit(_):
            try:
                self.fill()
                return True
            except ValueError:
                return False
        with concurrent.futures.ThreadPoolExecutor(6) as pool:
            self.assertEqual(sum(pool.map(submit, range(8))),1)
        self.assertEqual(len(self.read()['trades']),1)

    def test_small_lots_and_history_paging(self):
        for i in range(22):
            self.fill(revision=i,qty='0.00000001',price='3099.99')
        self.assertTrue(self.read()['more'])
        self.assertTrue(self.read()['moreHistory'])
        self.assertEqual(len(self.read(offset=20)['history']),2)
        self.assertEqual(len(self.read(offset=20)['trades']),2)
        result = self.fill(revision=22,side='sell',qty='0.00000022',price='3099.99')
        self.assertEqual(result['positions'],[])
        self.assertEqual(Decimal(result['cash'])-paper.START,Decimal(result['realized']))


if __name__ == '__main__':
    unittest.main()
