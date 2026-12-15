"""Deterministic, offline checks for Market Hub reference data."""
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'market'))
import feeds
import market_macro as macro
import market_overview as hub


class HubReview(unittest.TestCase):
    def setUp(self):
        no_net = patch.object(feeds, '_http_fetch', side_effect=AssertionError('unexpected HTTP'))
        no_net.start()
        self.addCleanup(no_net.stop)
        hub._CACHE.clear()

    def test_dated_snapshots_and_historical_only(self):
        data = macro.snapshot(datetime(2026,12,15,8,tzinfo=timezone.utc))
        self.assertEqual(set(data), set(macro.PUBLIC_SERIES))
        last = data['fed']['history'][-1]
        self.assertEqual([last['date'],last['previous'],last['low'],last['high'],last['bp']],
                         ['2026-12-10',[375,400],400,425,25])
        self.assertAlmostEqual(data['yieldCurve']['spread10_2'],.14)
        self.assertAlmostEqual(data['fx']['items'][0]['price'],7.1966/1.0754,5)
        self.assertNotIn('checkedAt',data['fed'])
        past = macro.snapshot(datetime(2026,10,10,tzinfo=timezone.utc))
        self.assertEqual(set(past),{'fed'})
        self.assertEqual(past['fed']['history'][-1]['low'],375)
        self.assertNotIn('calendar',macro.snapshot(datetime(2026,12,1,14,tzinfo=timezone.utc)))

    def test_policy_requires_matching_anchor_and_real_change(self):
        parser = macro.PolicyRows()
        parser.feed('<h4><a>2026</a></h4><table><tr><td>December 10</td><td>25</td>'
                    '<td>0</td><td>4.00&ndash;4.25</td></tr></table>')
        parser.close()
        self.assertEqual(parser.rows,{'2026-12-10':(400,425,25)})
        rows = {**parser.rows,'2027-01-22':(400,425,0),'2027-02-18':(375,400,-25)}
        self.assertEqual(macro.policy(rows,'2027-01-30')['history'][-1]['date'],'2026-12-10')
        self.assertEqual(macro.policy(rows,'2027-02-18')['history'][-1]['bp'],-25)
        for invalid in ({},{**rows,'2027-02-18':(375,400,25)}):
            with self.assertRaises(feeds.FeedError):
                macro.policy(invalid,'2027-02-18')

    def test_public_parsers(self):
        csv = 'Date,10 Yr,2 Yr\n12/31/2099,10.1,10\n02/09/2024,4.4,4.5\n02/08/2024,4.1,4.6\n'
        with patch.object(macro,'_fetch_text',return_value=csv):
            curve = macro.fetch_curve()
            self.assertEqual(curve['date'],'2024-02-09')
            self.assertEqual(curve['points'][1]['diffBp'],30)
            self.assertEqual(curve['spread10_2'],-.1)
        xml = '<Cube><Cube time="2024-02-09"><Cube currency="USD" rate="1.2"/><Cube currency="CNY" rate="8.4"/></Cube></Cube>'
        with patch.object(macro,'_fetch_text',return_value=xml):
            self.assertEqual(macro.fetch_fx()['items'][0]['price'],7.0)
        ics = ('BEGIN:VEVENT\nDTSTART;TZID=America/New_York:20240614T083000\nSUMMARY:Employment Situation\nEND:VEVENT\n'
               'BEGIN:VEVENT\nDTSTART:20990101T123000Z\nSUMMARY:future\nEND:VEVENT\n'
               'BEGIN:VEVENT\nDTSTART:20240101T123000Z\nSUMMARY:removed\nSTATUS:CANCELLED\nEND:VEVENT')
        with patch.object(macro,'_fetch_text',return_value=ics):
            self.assertEqual(macro.fetch_calendar()['items'],[{'time':'2024-06-14 20:30','title':'就业报告'}])

    def test_permissions_and_independent_refresh(self):
        self.assertEqual(hub.get_overview({})['boards'],{})
        for part in ['news','movers','forecast']:
            with self.assertRaises(feeds.FeedError):
                hub.get_overview({'only':part,'moverMarket':'cn','authorized':True})
        values = []
        def fed():
            values.append(1)
            return {'date':'2024-01-02'}
        with patch.dict(macro.PUBLIC_SERIES,{'fed':fed,'fx':lambda:1/0}):
            with self.assertRaises(ZeroDivisionError):
                hub.get_overview({'only':'fx'})
            for force in [False,False,True]:
                self.assertIn('checkedAt',hub.get_overview({'only':'fed','force':force})['fed'])
            self.assertEqual(len(values),2)


if __name__ == '__main__':
    unittest.main()
