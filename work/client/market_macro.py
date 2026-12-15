"""Dated, public reference series. No account credentials or projections."""
import csv
import io
import math
import re
from datetime import date, datetime, timezone
from html.parser import HTMLParser
from xml.etree import ElementTree as ET
from zoneinfo import ZoneInfo

from feeds import FeedError, _fetch_text

NY = ZoneInfo('America/New_York')
CN = ZoneInfo('Asia/Shanghai')
FED = 'https://www.federalreserve.gov/monetarypolicy/openmarket.htm'
ECB = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml'
BLS = 'https://www.bls.gov/schedule/news_release/bls.ics'
TREASURY = ('https://home.treasury.gov/resource-center/data-chart-center/interest-rates/'
            'daily-treasury-rates.csv/{0}/all?type=daily_treasury_yield_curve&field_tdr_date_value={0}&page&_format=csv')
TENORS = [('1M','1 Mo'),('3M','3 Mo'),('6M','6 Mo'),('1Y','1 Yr'),('2Y','2 Yr'),
          ('3Y','3 Yr'),('5Y','5 Yr'),('7Y','7 Yr'),('10Y','10 Yr'),('20Y','20 Yr'),('30Y','30 Yr')]

# Board of Governors, Open Market Operations. Effective dates and lower bounds in bp.
# The historical range is 25 bp wide throughout this snapshot. Live widths are parsed.
FED_AS_OF = '2026-12-15'
FED_HISTORY = [
    ('2015-12-17',25),('2016-12-15',50),('2017-03-16',75),('2017-06-15',100),
    ('2017-12-14',125),('2018-03-22',150),('2018-06-14',175),('2018-09-27',200),
    ('2018-12-20',225),('2019-08-01',200),('2019-09-19',175),('2019-10-31',150),
    ('2020-03-04',100),('2020-03-16',0),('2022-03-17',25),('2022-05-05',75),
    ('2022-06-16',150),('2022-07-28',225),('2022-09-22',300),('2022-11-03',375),
    ('2022-12-15',425),('2023-02-02',450),('2023-03-23',475),('2023-05-04',500),
    ('2023-07-27',525),('2024-09-19',475),('2024-11-08',450),('2024-12-19',425),
    ('2025-09-18',400),('2025-10-30',375),('2025-12-11',350),
    ('2026-09-17',375),('2026-12-10',400),
]
# Issuance is a separate fact, never inferred from the effective date.
ANNOUNCED = {'2026-12-10':'2026-12-09T14:00:00-05:00'}
MONTH = {name:i+1 for i,name in enumerate(
    'January February March April May June July August September October November December'.split())}


class PolicyRows(HTMLParser):
    """Extract only dated rows from the Board's year-by-year policy tables."""
    def __init__(self):
        super().__init__()
        self.year = self.tag = None
        self.cells, self.text, self.rows = [], [], {}

    def handle_starttag(self, tag, attrs):
        if tag == 'tr':
            self.cells = []
        if tag in ('h2','h3','h4','h5','h6','caption','td','th'):
            self.tag, self.text = tag, []

    def handle_data(self, text):
        if self.tag:
            self.text.append(text)

    def handle_endtag(self, tag):
        if tag == self.tag:
            value = ' '.join(''.join(self.text).split())
            if tag in ('td','th'):
                self.cells.append(value)
            elif re.fullmatch(r'20\d{2}', value):
                self.year = int(value)
            self.tag = None
        if tag != 'tr' or len(self.cells) != 4 or not self.year or self.year < 2015:
            return
        day, inc, dec, level = self.cells
        match = re.fullmatch(r'([A-Za-z]+)\s+(\d{1,2})\s*\*?',day)
        rng = re.fullmatch(r'(\d+(?:\.\d+)?)\s*[-–—−]\s*(\d+(?:\.\d+)?)',level)
        if not match or match[1] not in MONTH:
            return
        if not rng or not inc.isdecimal() or not dec.isdecimal():
            raise FeedError('美联储公告格式变化')
        d = date(self.year, MONTH[match[1]], int(match[2])).isoformat()
        low, high = [round(float(v)*100) for v in rng.groups()]
        self.rows[d] = (low,high,int(inc)-int(dec))


def policy(rows=None, today=None):
    today = today or datetime.now(NY).date().isoformat()
    merged = {d:(low,low+25,None) for d,low in FED_HISTORY}
    if rows is not None:
        # Require a known overlap before trusting the parsed year headings.
        anchor = FED_HISTORY[-1][0]
        if rows.get(anchor, ())[:2] != merged[anchor][:2]:
            raise FeedError('无法核对美联储历史区间')
        merged.update(rows)
    history, prev = [], (0,25)
    for d,(lo,hi,delta) in sorted(merged.items()):
        if d > today:
            continue
        if not (0 <= lo < hi <= 5000) or (delta is not None and (lo-prev[0] != delta or hi-prev[1] != delta)):
            raise FeedError('目标区间与调整幅度不符')
        if (lo,hi) == prev:
            continue
        history.append(dict(date=d,low=lo,high=hi,previous=list(prev),bp=lo-prev[0],announced=ANNOUNCED.get(d)))
        prev = lo,hi
    if not history:
        raise FeedError('暂无已生效的政策利率')
    return dict(date=today if rows is not None else min(today,FED_AS_OF),history=history)


def fetch_policy():
    parser = PolicyRows()
    parser.feed(_fetch_text(FED))
    parser.close()
    return policy(parser.rows)


def number(v):
    try:
        n = float(v)
        return n if math.isfinite(n) else None
    except (ValueError,TypeError):
        return None


def yield_curve(daily):
    dates = sorted(d for d,row in daily.items() if row[4] is not None and row[8] is not None)
    if not dates:
        raise FeedError('美债曲线数据缺失')
    cur = daily[dates[-1]]
    prev = daily[dates[-2]] if len(dates)>1 else [None]*len(TENORS)
    points = [dict(tenor=label,prev=p,diffBp=round((n-p)*100,1) if p is not None else None,
                   **{'yield':n}) for (label,_),n,p in zip(TENORS,cur,prev) if n is not None]
    return dict(date=dates[-1],points=points,y10=cur[8],spread10_2=round(cur[8]-cur[4],2),
                series=[[d,daily[d][8]] for d in dates[-90:]])


def fetch_curve():
    today = datetime.now(NY).date()
    daily = {}
    for year in (today.year,today.year-1):
        try:
            raw = _fetch_text(TREASURY.format(year)).lstrip('\ufeff')
        except FeedError:
            if daily:
                break
            if today.month==1:
                continue
            raise
        for row in csv.DictReader(io.StringIO(raw)):
            try:
                d = datetime.strptime(row['Date'],'%m/%d/%Y').date()
            except (ValueError,TypeError,KeyError):
                continue
            if d <= today:
                daily[d.isoformat()] = [number(row.get(k)) for _,k in TENORS]
        if len(daily) >= 2:
            break
    return yield_curve(daily)


def exchange(daily):
    # ECB euro reference rates. Crosses and percent changes are calculated locally.
    pairs = [('USD','CNY'),('HKD','CNY'),('EUR','USD'),('USD','JPY'),('GBP','USD')]
    out = []
    for left,right in pairs:
        series = [[d,round(r[right]/r[left],6)] for d,r in sorted(daily.items())
                  if r.get(left) and r.get(right) and r[left]>0 and r[right]>0]
        if not series:
            continue
        price = series[-1][1]
        out.append(dict(symbol=left+right,price=price,date=series[-1][0],series=series,
                        pct=(price/series[-2][1]-1)*100 if len(series)>1 else None))
    if not out:
        raise FeedError('未收到欧洲央行参考汇率')
    return {'date':max(row['date'] for row in out),'items':out}


def fetch_fx():
    root = ET.fromstring(_fetch_text(ECB))
    daily = {}
    for node in root.iter():
        if 'time' not in node.attrib:
            continue
        day = date.fromisoformat(node.attrib['time'])
        if day <= datetime.now(ZoneInfo('Europe/Brussels')).date():
            daily[str(day)] = {'EUR':1,**{x.get('currency'):number(x.get('rate')) for x in node if x.get('currency')}}
    return exchange(daily)


def calendar(events, now=None):
    now = now or datetime.now(timezone.utc)
    entries = sorted((d,title) for d,title in events if d<=now)
    if not entries:
        raise FeedError('日历未返回已公布记录')
    return dict(date=entries[-1][0].astimezone(CN).date().isoformat(),
                items=[dict(time=d.astimezone(CN).strftime('%Y-%m-%d %H:%M'),title=t)
                       for d,t in entries[-8:][::-1]])


def fetch_calendar():
    raw = re.sub(r'\r?\n[ \t]', '', _fetch_text(BLS))
    events = []
    names = {'Consumer Price Index':'消费者价格指数','Producer Price Index':'生产者价格指数',
             'Employment Situation':'就业报告','Job Openings and Labor Turnover Survey':'职位空缺与劳动力流动',
             'U.S. Import and Export Price Indexes':'进出口价格指数','Real Earnings':'实际收入',
             'Productivity and Costs':'生产率与成本'}
    for block in raw.split('BEGIN:VEVENT')[1:]:
        lines = block.partition('END:VEVENT')[0].splitlines()
        fields = {line.partition(':')[0].split(';')[0]:line.partition(':')[2].strip() for line in lines}
        if fields.get('STATUS')=='CANCELLED':
            continue
        ts,title = fields.get('DTSTART',''),fields.get('SUMMARY','').replace(r'\,',',')
        if not title or not re.fullmatch(r'\d{8}T\d{6}Z?',ts):
            continue
        zone = timezone.utc if ts.endswith('Z') else NY
        d = datetime.strptime(ts.rstrip('Z'),'%Y%m%dT%H%M%S').replace(tzinfo=zone)
        label = next((cn for en,cn in names.items() if title.startswith(en)),title)
        events.append((d,label[:140]))
    return calendar(events)


def snapshot(now=None):
    """Return only official archive entries already published on this device's date."""
    now = now or datetime.now(timezone.utc)
    eastern = now.astimezone(NY)
    data = {}
    if eastern.date() >= date(2015,12,17):
        data['fed'] = policy(today=eastern.date().isoformat())
    curves = {
        '2026-12-11':[4.29,4.37,4.55,4.69,4.74,4.72,4.73,4.80,4.88,5.30,5.26],
        '2026-12-14':[4.29,4.39,4.58,4.69,4.72,4.70,4.70,4.76,4.86,5.28,5.24]}
    closed = {k:v for k,v in curves.items() if k < eastern.date().isoformat()}
    if closed:
        data['yieldCurve'] = yield_curve(closed)
    if now.astimezone(ZoneInfo('Europe/Brussels')).date() > date(2026,12,14):
        data['fx'] = exchange({'2026-12-14':{'EUR':1,'USD':1.0754,'JPY':174.07,
                                             'GBP':.83538,'CNY':7.1966,'HKD':8.4236}})
    dates = [(datetime(2026,12,d,h,m,tzinfo=NY),title) for d,h,m,title in [
        (1,10,0,'职位空缺与劳动力流动'),(4,8,30,'就业报告'),(8,8,30,'生产率与成本修订值'),
        (10,8,30,'消费者价格指数'),(10,8,30,'实际收入')]]
    if dates[0][0] <= now:
        data['calendar'] = calendar(dates,now)
    return data


PUBLIC_SERIES = {'fed':fetch_policy,'yieldCurve':fetch_curve,'fx':fetch_fx,'calendar':fetch_calendar}
