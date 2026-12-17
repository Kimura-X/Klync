"""Deterministic, offline checks for Market Hub reference data."""
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'market'))
import feeds
import market_calendar as cal
import market_macro as macro
import market_overview as hub


class HubReview(unittest.TestCase):
    def setUp(self):
        no_net = patch.object(feeds, '_http_fetch', side_effect=AssertionError('unexpected HTTP'))
        no_net.start()
        self.addCleanup(no_net.stop)
        hub._CACHE.clear()

    def test_dated_snapshots_and_scheduled_releases(self):
        data = macro.snapshot(datetime(2026,12,15,8,tzinfo=timezone.utc))
        self.assertEqual(set(data), set(macro.PUBLIC_SERIES))
        last = data['fed']['history'][-1]
        self.assertEqual([last['date'],last['previous'],last['low'],last['high'],last['bp']],
                         ['2026-12-10',[375,400],400,425,25])
        self.assertAlmostEqual(data['yieldCurve']['spread10_2'],.14)
        self.assertAlmostEqual(data['fx']['items'][0]['price'],7.1966/1.0754,5)
        self.assertNotIn('checkedAt',data['fed'])
        past = macro.snapshot(datetime(2026,10,10,tzinfo=timezone.utc))
        self.assertEqual(set(past),{'fed','calendar'})
        self.assertEqual(past['fed']['history'][-1]['low'],375)
        self.assertEqual([e['key'] for e in past['calendar']['items'] if e['results']],['ita'])
        self.assertFalse(any(e['results'] for e in cal.calendar(datetime(2026,9,1,tzinfo=timezone.utc))['items']))
        dates = data['calendar']['items']
        self.assertEqual(len([e for e in dates if e['time']=='2026-12-23 21:30']),2)
        self.assertEqual(next(e for e in dates if e['key']=='ppi')['results'],[])
        self.assertEqual(next(e for e in dates if e['key']=='cpi')['results'][0][1],'−0.1%')
        self.assertTrue(any(e['time']=='2026-12-16 23:00' for e in dates))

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
               'BEGIN:VEVENT\nDTSTART:20990101T123000Z\nSUMMARY:Producer Price Index for December 2098\nEND:VEVENT\n'
               'BEGIN:VEVENT\nDTSTART:20240101T123000Z\nSUMMARY:Employment Situation\nSTATUS:CANCELLED\nEND:VEVENT')
        rows = list(cal.parse_bls(ics))
        self.assertEqual(len(rows),3)
        self.assertTrue(rows[-1][-1])
        dates = [e for e in cal.calendar(updates=rows)['items'] if e['live']]
        self.assertEqual([e['time'] for e in dates],['2024-06-14 20:30','2099-01-01 20:30'])
        bea = '<tr><th>Year 2026</th></tr><tr><td><div>December 24</div><small>8:30 AM</small></td><td>Personal Income and Outlays, November 2026</td></tr>'
        with patch.object(cal,'_last',{}), patch.object(cal,'_fetch_text',side_effect=lambda url:bea if url==cal.BEA else ''):
            data = macro.fetch_calendar()
            self.assertEqual(data['offline'],['BLS'])
            self.assertEqual([e['time'] for e in data['items'] if e['key']=='pce' and e['period']=='2026年11月'],['2026-12-24 21:30'])
            with patch.object(cal,'_fetch_text',side_effect=feeds.FeedError('offline')):
                self.assertEqual([e['time'] for e in macro.fetch_calendar()['items'] if e['key']=='pce' and e['period']=='2026年11月'],['2026-12-24 21:30'])
        cancelled = 'BEGIN:VEVENT\nDTSTART:20270113T083000\nSUMMARY:Consumer Price Index for December 2026\nSTATUS:CANCELLED\nEND:VEVENT'
        keep = [e['key'] for e in cal.calendar(updates=cal.parse_bls(cancelled))['items'] if e['time']=='2027-01-13 21:30']
        self.assertEqual(keep,['realer'])

    def test_new_york_clock_and_snapshot_release_boundary(self):
        past = datetime(2026,12,10,13,29,tzinfo=timezone.utc)
        utc = datetime(2026,12,10,13,30,tzinfo=timezone.utc)
        before = cal.calendar(past)['items']
        after = cal.calendar(utc)['items']
        self.assertFalse(any(e['results'] for e in before if e['key']=='cpi'))
        self.assertEqual([e['key'] for e in after if e['time']=='2026-12-10 21:30' and e['results']],['cpi','realer'])
        self.assertTrue(any(e['time']=='2027-03-17 20:30' for e in after))
        self.assertEqual(len(set((e['key'],e['period']) for e in after)),len(after))
        self.assertTrue(all(e['key'] in cal.TOPICS and e['archive'].startswith('https://www.') for e in after))

    def test_changed_and_cancelled_dates(self):
        old = datetime(2026,12,10,8,30,tzinfo=cal.NY)
        new = datetime(2026,12,11,8,30,tzinfo=cal.NY)
        events = [(old,'cpi','2026年11月',False),(old,'cpi','2026年11月',True),(new,'cpi','2026年11月',False)]
        data = cal.calendar(datetime(2026,12,20,tzinfo=cal.NY),events)
        issue = [e for e in data['items'] if e['key']=='cpi' and e['period']=='2026年11月']
        self.assertEqual([(e['time'],e['results']) for e in issue],[('2026-12-11 21:30',[])])
        self.assertTrue(any(e['key']=='realer' and e['time']=='2026-12-10 21:30' for e in data['items']))
        year = ('<tr><td>Friday, March 05, 2027</td><td>08:30 AM</td><td>Employment Situation '
                'for February 2027</td></tr>')
        with patch.object(cal,'_last',{}),patch.object(cal,'_fetch_text',side_effect=lambda u:year if u.endswith('home.htm') else ''):
            result = cal.fetch_calendar()
            self.assertEqual(result['offline'],['BEA'])
            self.assertEqual([e['period'] for e in result['items'] if e['live']],['2027年2月'])

    def test_release_only_uses_a_dated_official_issue(self):
        item = next(e for e in cal.calendar()['items'] if e['key']=='ximpim')
        args = {'only':'release','key':item['key'],'ts':item['ts'],'url':'https://example.invalid/'}
        sample = ('8:30 a.m. (ET) Tuesday, November 17, 2026 <pre>U.S. import prices increased 1.1 percent, '
                  'the U.S. Bureau of Labor Statistics reported today.</pre>')
        with patch.object(cal,'_fetch_text',return_value=sample) as get, patch.object(hub.time,'time',return_value=item['ts']/1000+1):
            self.assertIn('reported today.',hub.get_overview(args)['release']['summary'])
            get.assert_called_once_with(item['archive'])
            with self.assertRaises(feeds.FeedError):
                hub.get_overview(dict(args,ts=1))
            with patch.object(hub.time,'time',return_value=item['ts']/1000-1),self.assertRaises(feeds.FeedError):
                hub.get_overview(args)
        with patch.object(cal,'_fetch_text',return_value=sample.replace('17,','18,')),self.assertRaises(feeds.FeedError):
            cal.fetch_release(item)
        bea = next(e for e in cal.calendar()['items'] if e['key']=='gdp')
        index = ('<tr><td><a href="/news/2026/gdp-2">GDP (Second Estimate), 3rd Quarter 2026</a></td>'
                 '<td>November 25, 2026</td></tr>')
        text = '8:30 a.m. EST, Wednesday, November 25, 2026 Real gross domestic product (GDP) increased 4.3 percent.'
        with patch.object(cal,'_fetch_text',side_effect=[index,text]):
            self.assertEqual(cal.fetch_release(bea)['archive'],'https://www.bea.gov/news/2026/gdp-2')
        with patch.object(cal,'_fetch_text',return_value=index.replace('Second','Third')), self.assertRaises(feeds.FeedError):
            cal.fetch_release(bea)

    def test_permissions_and_independent_refresh(self):
        self.assertEqual(set(hub.get_overview({})['boards']),{'cn','us','crypto'})
        for part in ['news','movers','forecast']:
            with self.assertRaises(feeds.FeedError):
                hub.get_overview({'only':part,'moverMarket':'unlisted','authorized':True})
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
