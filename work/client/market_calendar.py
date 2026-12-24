"""Selected US releases. A timetable is never evidence of an actual result."""
import csv
import html
import re
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from feeds import _fetch_text, FeedError

NY = ZoneInfo('America/New_York')
CN = ZoneInfo('Asia/Shanghai')
BLS = 'https://www.bls.gov/schedule/news_release/bls.ics'
BEA = 'https://www.bea.gov/news/schedule'
BEA_NEXT = BEA + '/next-year'
MONTHS = 'January February March April May June July August September October November December'.split()
# Key, title and scope. Match by release family and reporting period, not just timestamp.
TOPICS = {
    'jolts': ('Job Openings and Labor Turnover','职位空缺与劳动力流动','统计职位空缺、招聘、离职和裁员人数。'),
    'empsit': ('Employment Situation','非农就业报告','包括非农就业人数变化、失业率和平均时薪。'),
    'prod2': ('Productivity and Costs','生产率与成本','衡量每小时产出和单位劳动成本的变化。'),
    'cpi': ('Consumer Price Index','消费者价格指数 CPI','衡量城市消费者购买商品和服务的价格变化。核心 CPI 剔除食品和能源。'),
    'realer': ('Real Earnings','实际收入','扣除消费价格变化后的平均时薪和周薪。'),
    'ppi': ('Producer Price Index','生产者价格指数 PPI','衡量美国国内生产者出售商品和服务所收价格的变化，重点是最终需求。'),
    'ecec': ('Employer Costs for Employee Compensation','雇主薪酬成本','统计美国非军职雇员每工作一小时，雇主承担的工资、薪金和福利支出。'),
    'ximpim': ('U.S. Import and Export Price Indexes','进出口价格指数','衡量美国进口和出口商品及部分服务的价格变化。'),
    'eci': ('Employment Cost Index','雇佣成本指数','按固定的职业和行业构成衡量工资与福利成本的季度变化。'),
    'laus': ('State Employment and Unemployment','各州就业与失业','按州公布失业率、就业人数及其变化。'),
    'metro': ('Metropolitan Area Employment and Unemployment','都市区就业与失业','按都市区公布失业率、劳动人口和就业情况。'),
    'ita': ('U.S. International Transactions','国际交易与投资头寸','包括经常账户收支和美国对外金融资产与负债。'),
    'gdp': ('GDP','国内生产总值 GDP','包括实际 GDP 增速、消费和投资等分项，以及价格指数。'),
    'pce': ('Personal Income and Outlays','个人收入与支出 PCE','包括个人收入、消费支出、PCE 价格指数和剔除食品与能源的核心指数。')
}
BEA_KEYS = {'ita','gdp','pce'}
# Official release times in New York. The dated fallback covers selected BLS
# and BEA releases through December 2027. No future results are inferred.
# https://www.bls.gov/schedule/2027/home.htm and https://www.bea.gov/news/schedule/next-year
AS_OF = '2026-12-21'
with Path(__file__).with_name('calendar_schedule.csv').open(encoding='utf-8',newline='') as fp:
    SCHEDULE = tuple((d, clock, k, period) for d, clock, k, period in list(csv.reader(fp))[1:])

BEA_REPORTS = {
    ('ita','20260924'):'us-international-transactions-and-investment-position-2nd-quarter-2026',
    ('gdp','20261125'):'gdp-second-estimate-and-corporate-profits-3rd-quarter-2026',
    ('pce','20261125'):'personal-income-and-outlays-october-2026',
}
# Publication-day figures. Join only to the exact official issue and reporting period.
RESULTS = {
    ('ita','20260924'): [('经常账户逆差','2,460 亿美元'),('占当季 GDP','3.0%')],
    ('ximpim','20261117'): [('进口价格环比','+1.1%'),('出口价格环比','+1.1%')],
    ('laus','20261120'): [('失业率下降','3 个州及华盛顿特区'),('失业率上升','1 个州'),('基本持平','46 个州')],
    ('gdp','20261125'): [('实际 GDP 环比折年率','+4.3%'),('上季度','+2.2%')],
    ('pce','20261125'): [('PCE 价格指数同比','+3.8%'),('核心 PCE 同比','+3.3%'),('PCE 环比','+0.3%'),('核心 PCE 环比','+0.3%')],
    ('metro','20261202'): [('低于全国失业率','228 个都市区'),('高于全国失业率','151 个都市区'),('全国失业率（未季调）','3.9%')],
    ('ecec','20261216'): [('每小时雇主成本','50.10 美元'),('其中工资和薪金','34.28 美元'),('其中福利','15.81 美元')],
    ('jolts','20261201'): [('职位空缺','约 770 万个'),('职位空缺率','4.6%')],
    ('empsit','20261204'): [('非农就业变动','−6,000 人'),('失业率','4.0%')],
    ('prod2','20261208'): [('非农商业生产率','+4.9%'),('单位劳动成本','−2.0%'),('统计口径','环比折年率')],
    ('cpi','20261210'): [('季调环比','−0.1%'),('上月环比','+0.4%'),('未季调同比','+3.7%'),('核心季调环比','+0.2%'),('核心未季调同比','+2.9%')],
    ('realer','20261210'): [('实际平均时薪环比','+0.3%'),('同比','−0.7%')],
    ('ppi','20261215'): [('季调环比','−0.1%'),('上月环比','+0.1%'),('未季调同比','+5.7%')]
}


def _topic(title, agency):
    title = ' '.join(title.split())
    for key,(prefix,_,_) in TOPICS.items():
        if (key in BEA_KEYS)!=(agency=='BEA') or not title.startswith(prefix):
            continue
        if key=='empsit' and title!=prefix and not title.startswith(prefix+' for '):
            continue
        if key=='gdp' and title.startswith('GDP by '):
            continue
        return key
    if agency=='BEA' and title.startswith('Gross Domestic Product'):
        return 'gdp'


def _period(title):
    result = ''
    for month,name in enumerate(MONTHS,1):
        match = re.search(name+r'\s+(20\d\d)', title)
        if match:
            result = f'{match[1]}年{month}月'
            break
    for number,word in enumerate(('First|1st','Second|2nd','Third|3rd','Fourth|4th')):
        match = re.search(r'(?:'+word+r') Quarter(?: and Year)? (20\d\d)',title,re.I)
        if match:
            result = match[1]+'年第'+'一二三四'[number]+'季度'
            break
    for en,cn in [('(R)','修订值'),('(P)','初值'),('Advance Estimate','首次估算'),
                  ('Second Estimate','第二次估算'),('Third Estimate','第三次估算')]:
        if result and en in title:
            return result+' · '+cn
    return result


def parse_bls(text):
    for block in re.sub(r'\r?\n[ \t]', '', text).split('BEGIN:VEVENT')[1:]:
        if 'END:VEVENT' not in block:
            continue
        lines = block.partition('END:VEVENT')[0].splitlines()
        fields = {s.partition(':')[0].split(';')[0]:s.partition(':')[2].strip() for s in lines}
        title = fields.get('SUMMARY','').replace(r'\,',',')
        key = _topic(title,'BLS')
        stamp = fields.get('DTSTART','')
        if not key or not re.fullmatch(r'\d{8}T\d{6}Z?',stamp):
            continue
        try:
            zone = timezone.utc if stamp.endswith('Z') else NY
            dt = datetime.strptime(stamp.rstrip('Z'),'%Y%m%dT%H%M%S').replace(tzinfo=zone)
        except ValueError:
            continue
        period = _period(title) or _period(fields.get('DESCRIPTION',''))
        yield dt.astimezone(NY), key, period, fields.get('STATUS','').upper()=='CANCELLED'


def _plain(markup):
    return ' '.join(html.unescape(re.sub(r'<[^>]+>', ' ', markup)).split())


def parse_bls_year(text):
    # BLS also publishes a yearly HTML list. It remains useful when an ICS
    # download is unavailable or lacks the reporting periods.
    for row in re.findall(r'<tr\b[^>]*>(.*?)</tr>',text,re.I|re.S):
        match = re.match(r'\w+, (\w+) (\d{1,2}), (20\d\d) (\d{1,2}):(\d\d) ([AP]M) (.+)',_plain(row))
        if not match:
            continue
        key = _topic(match[7],'BLS')
        if not key:
            continue
        try:
            # The upstream month names are English, regardless of the Windows locale.
            if not 1 <= int(match[4]) <= 12:
                continue
            hour = int(match[4]) % 12 + (12 if match[6] == 'PM' else 0)
            dt = datetime(int(match[3]), MONTHS.index(match[1])+1, int(match[2]), hour, int(match[5]), tzinfo=NY)
        except ValueError:
            continue
        yield dt,key,_period(match[7]),False


def parse_bea(text):
    year = None
    for row in re.findall(r'<tr\b[^>]*>(.*?)</tr>',text,re.I|re.S):
        cells = [_plain(c)
                 for c in re.findall(r'<t[dh]\b[^>]*>(.*?)</t[dh]>',row,re.I|re.S)]
        while cells and not cells[-1]:
            cells.pop()
        if not cells:
            continue
        if re.fullmatch(r'Year 20\d\d',cells[0]):
            year = int(cells[0][-4:])
            continue
        match = re.fullmatch(r'(\w+) (\d{1,2}) (\d{1,2}):(\d\d) (AM|PM)',cells[0])
        key = _topic(cells[-1],'BEA')
        if not key or not year or not match or match[1] not in MONTHS or not 1 <= int(match[3]) <= 12:
            continue
        try:
            hour = int(match[3])%12 + (12 if match[5]=='PM' else 0)
            dt = datetime(year,MONTHS.index(match[1])+1,int(match[2]),hour,int(match[4]),tzinfo=NY)
        except ValueError:
            continue
        yield dt, key, _period(cells[-1]), False


def calendar(now=None, updates=None, offline=()):
    now = now or datetime.now(timezone.utc)
    events = {}
    for day,clock,key,period in SCHEDULE:
        dt = datetime.strptime(day+clock,'%Y%m%d%H%M').replace(tzinfo=NY)
        events[key,period] = (dt,False)
    originals = dict(events)
    incoming = list(updates or [])
    cancelled_slots = {(dt,key) for dt,key,_,cancelled in incoming if cancelled}
    for dt,key,period,cancelled in sorted(incoming,key=lambda item:not item[3]):
        same_day = next((p for (k,p),(d,_) in originals.items() if key==k and d.date()==dt.date()),'')
        if not period or same_day.startswith(period+' · '):
            period = same_day
        idx = key,period or dt.date().isoformat()
        if cancelled:
            events.pop(idx,None)
        elif (dt,key) not in cancelled_slots:
            events[idx] = (dt,True)
    items = []
    for (key,period),(dt,live) in events.items():
        bea = key in BEA_KEYS
        issue = key,dt.strftime('%Y%m%d')
        known = originals.get((key,period),(None,))[0] == dt and dt<=now
        results = RESULTS.get(issue,[]) if known else []
        url = BEA if bea else dt.strftime('https://www.bls.gov/schedule/%Y/%m_sched_list.htm')
        if bea:
            if dt.year == now.astimezone(NY).year + 1:
                url = BEA_NEXT
            slug = BEA_REPORTS.get(issue) if known else None
            archive = f'https://www.bea.gov/news/{dt.year}/{slug}' if slug else 'https://www.bea.gov/news/archive'
        else:
            archive = 'https://www.bls.gov/news.release/archives/'+key+dt.strftime('_%m%d%Y.htm')
        _,title,detail = TOPICS[key]
        items.append(dict(title=title, key=key, detail=detail, agency='BEA' if bea else 'BLS',
                          period=period if '年' in period else '', live=live,
                          ts=int(dt.timestamp()*1000), time=dt.astimezone(CN).strftime('%Y-%m-%d %H:%M'),
                          schedule=url, archive=archive, results=results))
    return dict(items=sorted(items,key=lambda x:(x['ts'],x['key'])), date=now.astimezone(CN).date().isoformat(),
                snapshotDate=AS_OF, offline=sorted(offline))


_last = {}
_lock = threading.Lock()


def fetch_calendar(now=None):
    now = (now or datetime.now(timezone.utc)).astimezone(NY)

    def fetch(name, url, parse):
        try:
            rows = list(parse(_fetch_text(url)))
        except (FeedError,ValueError,OSError):
            rows = []
        if not rows and name=='BLS':
            year = now.year
            try:
                rows = list(parse_bls_year(_fetch_text(f'https://www.bls.gov/schedule/{year}/home.htm')))
            except (FeedError,ValueError,OSError):
                pass
        missing_current = not rows
        if name == 'BEA' and now.month >= 10 and not any(row[0].year > now.year for row in rows):
            # BEA posts the following year's calendar on a separate page in Q4.
            try:
                rows.extend(row for row in parse_bea(_fetch_text(BEA_NEXT)) if row[0].year == now.year + 1)
            except (FeedError, ValueError, OSError):
                pass
        with _lock:
            if not rows:
                return _last.get(name,[]), True
            # The BEA schedule drops events after publication. Retain those
            # in this session, including any changes to the published date.
            years = {r[0].year for r in rows}
            history = [r for r in _last.get(name,[]) if r[0]<=now or r[3] or
                       (name == 'BEA' and r[0].year not in years)]
            seen = {(k,p or d.date()) for d,k,p,_ in rows}
            _last[name] = [r for r in history if (r[1],r[2] or r[0].date()) not in seen]+rows
            return _last[name], missing_current

    with ThreadPoolExecutor(max_workers=2) as pool:
        jobs = {name:pool.submit(fetch,name,url,parser) for name,url,parser in
                [('BLS',BLS,parse_bls),('BEA',BEA,parse_bea)]}
        updates, offline = [], []
        for name,job in jobs.items():
            rows,failed = job.result()
            updates.extend(rows)
            if failed:
                offline.append(name)
    return calendar(now=now,updates=updates,offline=offline)


# Fetch just the selected release on demand. Keep the original wording and units
# instead of inferring numeric values from unrelated figures in the same report.
LEADS = {
    'jolts': r'The number of job openings',
    'empsit': r'Total nonfarm payroll employment',
    'prod2': r'Nonfarm business sector labor productivity',
    'cpi': r'The Consumer Price Index for All Urban Consumers',
    'realer': r'Real average hourly earnings for all employees',
    'ppi': r'The Producer Price Index for final demand',
    'ecec': r'Employer costs for employee compensation for civilian workers',
    'ximpim': r'(?:U\.S\. import prices|Prices for U\.S\. imports)',
    'eci': r'Compensation costs for civilian workers',
    'laus': r'Unemployment rates were',
    'metro': r'Unemployment rates were',
    'gdp': r'Real gross domestic product \(GDP\)',
    'pce': r'Personal income (?:increased|decreased|was|rose|fell)',
    'ita': r'The U\.S\. current-account (?:deficit|surplus)',
}


def _bea_url(event, stamp):
    # BEA slugs change between estimates. Match the official issue index before
    # following a relative link on this single host.
    index = _fetch_text('https://www.bea.gov/news/current-releases')
    for row in re.findall(r'<tr\b[^>]*>(.*?)</tr>',index,re.I|re.S):
        if stamp not in _plain(row):
            continue
        for path,heading in re.findall(r'<a\b[^>]*href=["\'](?:https://www\.bea\.gov)?(/news/20\d\d/[a-z0-9-]+)["\'][^>]*>(.*?)</a>',row,re.I|re.S):
            title = _plain(heading)
            if (_topic(title,'BEA')==event['key'] and event['period']
                    and _period(title)==event['period']):
                return 'https://www.bea.gov'+path
    raise FeedError('未找到当期官方公告')


def fetch_release(event):
    # event is selected from the backend schedule, never from a user-supplied URL.
    dt = datetime.fromtimestamp(event['ts']/1000,NY)
    stamp = f'{MONTHS[dt.month-1]} {dt.day}, {dt.year}'
    url = _bea_url(event,stamp) if event['agency']=='BEA' else event['archive']
    text = _plain(_fetch_text(url))
    # Match the dated release heading, not a date inside a subsequent data table.
    match = re.search(r'\b(?:a\.m\.|p\.m\.)\s+(?:\(ET\)|E[SD]T,?)\s+\w+,\s+'+re.escape(stamp)+r'\b',text,re.I)
    if match:
        header = text[match.end():match.end()+2400]
        lead = re.search(r'\b'+LEADS[event['key']]+r'.{1,460}?(?<!U\.S)\.(?=\s+[A-Z(]|$)',header)
        if lead and re.search(r'\d',lead[0]):
            return dict(key=event['key'],ts=event['ts'],summary=lead[0],archive=url)
    raise FeedError('未核实当期公告摘要')
