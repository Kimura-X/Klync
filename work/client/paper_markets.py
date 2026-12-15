"""Local equity practice sessions. All decisions use exchange time, never the chart time zone."""
from datetime import datetime, timedelta
from decimal import Decimal
import re
from zoneinfo import ZoneInfo

STOCKS = {
    'ashare': ('CNY', r'(?:60[0135]|688|00[0-3]|30[01])[0-9]{3}'),
    'hkstock': ('HKD', r'[0-9]{5}'),
    'alpaca': ('USD', r'[A-Z][A-Z0-9.-]{0,11}'),
}
ZONES = {'ashare': ZoneInfo('Asia/Shanghai'), 'hkstock': ZoneInfo('Asia/Hong_Kong'),
         'alpaca': ZoneInfo('America/New_York')}
# Weekday closures. Published calendars: SSE closed/, SEHK CT/075/25 and CT/077/26, NYSE hours-calendars.
HOLIDAYS = {
    'ashare': {2026: '0101 0102 0216 0217 0218 0219 0220 0223 0406 0501 0504 0505 0619 0925 1001 1002 1005 1006 1007'},
    'hkstock': {2026: '0101 0217 0218 0219 0403 0406 0407 0501 0525 0619 0701 1001 1019 1225',
                2027: '0101 0208 0209 0326 0329 0405 0513 0609 0701 0916 1001 1008 1227'},
    'alpaca': {2026: '0101 0119 0216 0403 0525 0619 0703 0907 1126 1225',
               2027: '0101 0118 0215 0326 0531 0618 0705 0906 1125 1224'},
}
HALF_DAYS = {
    'hkstock': {'20260216','20261224','20261231','20270205','20271224','20271231'},
    'alpaca': {'20261127','20261224','20271126'},
}

def local(source, ms):
    return datetime.fromtimestamp(ms/1000, ZONES[source])

def at(day, hhmm):
    start = day.replace(hour=0, minute=0, second=0, microsecond=0)
    return int((start + timedelta(hours=hhmm//100, minutes=hhmm%100)).timestamp()*1000)

def close_time(source, day):
    short = day.strftime('%Y%m%d') in HALF_DAYS.get(source, ())
    if source == 'ashare':
        return 1500
    if short:
        return 1200 if source == 'hkstock' else 1300
    return 1600

def expiry(source, created):
    day = local(source, created)
    # Keep reservations through a brief window for the 15:00 close print, never into tomorrow.
    return at(day, close_time(source, day)) + (60000 if source == 'ashare' else 0)

def session(source, ms):
    day = local(source, ms)
    hhmm = day.hour*100+day.minute
    holidays = HOLIDAYS[source].get(day.year)
    closed = day.weekday() >= 5 or day.strftime('%m%d') in (holidays or '').split()
    end = close_time(source, day)
    spans = []
    if not closed:
        if source == 'ashare':
            spans = [(915, 'closed', '未开盘 · 09:15 集合竞价'),
                     (920, 'auction', '开盘竞价 · 可撤单'),
                     (925, 'locked', '开盘竞价 · 不可撤单'),
                     (930, 'openPrint', '等待开盘 · 09:30 连续竞价'),
                     (1130, 'regular', '连续竞价'),
                     (1300, 'break', '午休 · 13:00 继续'),
                     (1457, 'regular', '连续竞价'),
                     (1500, 'locked', '收盘竞价 · 不可撤单'),
                     (1501, 'closePrint', '收盘 · 等待收盘价')]
        elif source == 'hkstock':
            spans = [(930,'closed','未开盘 · 09:30 开始'), (1200,'regular','港股早市')]
            if end > 1200:
                spans += [(1300,'break','午休 · 13:00 继续'), (1600,'regular','港股午市')]
        else:
            spans = [(930,'closed','盘外 · 美东 09:30 开始'), (end,'regular','美股常规时段')]
    spans.append((2400, 'closed', '休市' if closed else ('半日市已结束' if end < 1500 else '已收盘')))
    start = 0
    for until, phase, label in spans:
        if hhmm < until:
            return dict(phase=phase, label=label, dayStart=at(day,0), start=at(day,start),
                        nextAt=at(day,until), known=holidays is not None,
                        canCancel=phase in ('regular','auction') or (phase=='break' and source=='hkstock'),
                        canLimit=phase in ('regular','auction','locked'), canMarket=phase=='regular')
        start = until

def for_currency(ccy, now):
    return next((session(k,now) for k,(unit,_) in STOCKS.items() if unit==ccy), None)

def check_quote(source, req, now, stamp, match=False):
    """A quote received now may still be a delayed, previous-session or indicative price."""
    s = session(source, now)
    phase = s['phase']
    if not match and not s['canLimit']:
        raise ValueError(s['label']+'，暂不可委托')
    if not match and req.get('kind','market') == 'market' and not s['canMarket']:
        raise ValueError('集合竞价仅接受限价委托')
    if match and phase not in ('regular','openPrint','closePrint'):
        return False
    exchange = req.get('exchangeAt')
    if (type(exchange) is not int or not s['start'] <= stamp <= now or
            not s['start'] <= exchange <= now or now-exchange > 90000):
        if match:
            return False
        raise ValueError('等待当前时段的有效行情')
    if phase in ('openPrint','closePrint'):
        return req.get('printType') == phase
    if phase == 'regular':
        if req.get('printType') == 'trade':
            return True
        if not match:
            raise ValueError('缺少当前时段成交价')
    return False

def check_size(source, symbol, kind, side, qty, available, limit, req):
    if qty != int(qty):
        raise ValueError('股票模拟仅支持整数股')
    if source != 'ashare':
        return
    if limit is not None and limit % Decimal('0.01'):
        raise ValueError('A 股限价最小变动单位为 0.01 元')
    star = symbol.startswith('688')
    cap = (100000 if kind=='limit' else 50000) if star else 1000000
    if symbol.startswith('30'):
        cap = 300000 if kind=='limit' else 150000
    if qty > cap:
        raise ValueError(f'单笔不得超过 {cap} 股')
    if star:
        if qty < 200 and not (side=='sell' and qty==available):
            raise ValueError('科创板单笔至少 200 股，余股不足时一次卖出')
    elif qty % 100 and not (side=='sell' and qty % 100 == available % 100):
        raise ValueError('以 100 股为单位，零股须一次卖出')
    # Only enforce daily bounds supplied by the feed. Do not infer a band for IPOs or special cases.
    if limit is not None:
        lo, hi = req.get('lower'), req.get('upper')
        if all(isinstance(x,str) and re.fullmatch(r'[0-9]{1,12}(?:\.[0-9]{1,4})?',x) for x in (lo,hi)):
            if 0 < Decimal(lo) < Decimal(hi) and not Decimal(lo) <= limit <= Decimal(hi):
                raise ValueError(f'限价超出行情涨跌停区间 {lo}–{hi} 元')
