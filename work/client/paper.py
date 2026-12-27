"""Local practice ledger. No broker, network, workspace, or strategy dependencies."""
import os
import re
import sqlite3
import time
from contextlib import closing
from decimal import Decimal, ROUND_HALF_UP, localcontext
import local_paths

import paper_markets as markets
from paper_markets import STOCKS

START = Decimal("100000")
FEE = Decimal("0.001")
UNIT = Decimal("0.00000001")
PAGE = 20
MAX_AGE_MS = 15000
CURRENCIES = ("USDT", "USDC", "USD", "CNY", "HKD")



WINDOWS = os.name == 'nt'


def connect_ledger(path, mode='rw', *, timeout=4):
    """Open an existing database only. Quote file characters separately from SQLite options."""
    if mode not in ('ro', 'rw'):
        raise ValueError('无效的账本访问模式')
    path = path.absolute()
    url = path.as_uri() + '?mode=' + mode
    if WINDOWS and len(str(path).encode('utf-16-le')) >= 2 * 240:
        # Reserve room for SQLite journal suffixes. Never use a no-lock VFS.
        try:
            return sqlite3.connect(url + '&vfs=win32-longpath', uri=True, timeout=timeout)
        except sqlite3.OperationalError as exc:
            if 'no such vfs: win32-longpath' not in str(exc):
                raise
    return sqlite3.connect(url, uri=True, timeout=timeout)


def currency(source, symbol):
    if not isinstance(source, str) or not isinstance(symbol, str):
        raise ValueError("请选择标的")
    if source in STOCKS:
        name, pattern = STOCKS[source]
        if re.fullmatch(pattern, symbol):
            return name
    if source in ("binance", "okx", "kraken") and re.fullmatch(r"[A-Z0-9]{1,20}/(USDT|USDC|USD)", symbol):
        return symbol.split("/")[1]
    raise ValueError("该标的暂不支持模拟交易")


def positive(value, places):
    if not isinstance(value, str) or not re.fullmatch(r"\d{1,12}(?:\.\d{1,%d})?" % places, value):
        raise ValueError("数量或报价精度超出范围")
    number = Decimal(value)
    if number <= 0:
        raise ValueError("数量和报价必须大于零")
    return number


def rounded(value):
    return value.quantize(UNIT, rounding=ROUND_HALF_UP)


def schema(db):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS accounts(
        ccy TEXT PRIMARY KEY, cash TEXT NOT NULL, realized TEXT NOT NULL,
        fees TEXT NOT NULL, revision INTEGER NOT NULL);
    -- SQLite silently promotes a 64-bit overflow to REAL. Roll back the entire
    -- simulated operation, including fills, if its revision would lose precision.
    CREATE TEMP TRIGGER IF NOT EXISTS integer_revision BEFORE UPDATE OF revision ON main.accounts
        WHEN typeof(NEW.revision) != 'integer' OR NEW.revision < 0
        BEGIN SELECT RAISE(ABORT, 'invalid revision'); END;
    CREATE TABLE IF NOT EXISTS positions(
        ccy TEXT, source TEXT, symbol TEXT, qty TEXT NOT NULL, basis TEXT NOT NULL,
        PRIMARY KEY(ccy,source,symbol));
    CREATE TABLE IF NOT EXISTS trades(
        id INTEGER PRIMARY KEY, ccy TEXT, at INTEGER, source TEXT, symbol TEXT, side TEXT,
        qty TEXT, price TEXT, fee TEXT, delta TEXT, pnl TEXT, cash TEXT, quoteAt INTEGER);
    CREATE INDEX IF NOT EXISTS day_trades ON trades(ccy,source,side,at);
    CREATE INDEX IF NOT EXISTS currency_log ON trades(ccy,id);
    CREATE TABLE IF NOT EXISTS orders(
        id INTEGER PRIMARY KEY AUTOINCREMENT, ccy TEXT, source TEXT, symbol TEXT, side TEXT,
        kind TEXT, qty TEXT, limitPrice TEXT, created INTEGER, status TEXT,
        updated INTEGER, fillPrice TEXT, reserve TEXT);
    CREATE INDEX IF NOT EXISTS order_log ON orders(ccy,status,id);
    """)


def fmt(value):
    return format(value, "f")


def cost(qty, price):
    amount = rounded(qty * price)
    if amount <= 0:
        raise ValueError("成交金额太小")
    return amount, rounded(amount * FEE)


def pending(db, ccy=None):
    sql = "SELECT * FROM orders WHERE status='open'"
    if ccy:
        return [dict(r) for r in db.execute(sql+" AND ccy=? ORDER BY id", (ccy,))]
    return [dict(r) for r in db.execute(sql+" ORDER BY id")]


def with_expiry(order):
    if order['source'] in STOCKS:
        order['expiresAt'] = markets.expiry(order['source'], order['created'])
    return order


def expire(db, now, ccy=None, closed=None):
    changed = set()
    for order in pending(db, ccy):
        src = order['source']
        if src not in STOCKS:
            continue
        if (src,order['symbol']) != closed and now < markets.expiry(src, order['created']):
            continue
        db.execute("UPDATE orders SET status='expired',updated=? WHERE id=?",
                   (min(now,markets.expiry(src,order['created'])),order['id']))
        changed.add(order['ccy'])
    for unit in changed:
        db.execute("UPDATE accounts SET revision=revision+1 WHERE ccy=?", (unit,))


def today_buys(db, ccy, now):
    if ccy != 'CNY':
        return {}
    start = markets.session('ashare', now)['dayStart']
    totals = {}
    for row in db.execute("""SELECT symbol,qty FROM trades WHERE ccy='CNY' AND source='ashare'
                             AND side='buy' AND at>=?""", (start,)):
        key = ('ashare', row['symbol'])
        totals[key] = totals.get(key, Decimal(0)) + Decimal(row['qty'])
    return totals


def reserved(orders):
    cash, units = Decimal(0), {}
    for order in orders:
        if order["side"] == "buy":
            cash += Decimal(order["reserve"])
        else:
            key = (order["source"], order["symbol"])
            units[key] = units.get(key, Decimal(0)) + Decimal(order["qty"])
    return cash, units


def snapshot(db, account, now, offset=0):
    ccy = account["ccy"]
    if type(offset) is not int or not 0 <= offset <= 10**9:
        raise ValueError("页码无效")
    orders = [with_expiry(o) for o in pending(db, ccy)]
    locked = today_buys(db, ccy, now)
    frozen, quantities = reserved(orders)
    positions = [dict(r) for r in db.execute(
        "SELECT source,symbol,qty,basis FROM positions WHERE ccy=? ORDER BY source,symbol", (ccy,))]
    for pos in positions:
        qty = quantities.get((pos["source"], pos["symbol"]), 0)
        held = Decimal(pos["qty"])
        bought = min(held, locked.get((pos["source"], pos["symbol"]), Decimal(0)))
        pos["locked"] = fmt(bought)
        pos["available"] = fmt(max(Decimal(0), held - qty - bought))
    rows = [dict(r) for r in db.execute(
        "SELECT * FROM trades WHERE ccy=? ORDER BY id DESC LIMIT ? OFFSET ?", (ccy, PAGE+1, offset))]
    history = [dict(r) for r in db.execute(
        "SELECT * FROM orders WHERE ccy=? AND status!='open' ORDER BY updated DESC,id DESC LIMIT ? OFFSET ?",
        (ccy, PAGE+1, offset))]
    return dict(account, session=markets.for_currency(ccy, now), positions=positions, trades=rows[:PAGE], more=len(rows)>PAGE,
                pending=orders, frozen=fmt(frozen), available=fmt(Decimal(account["cash"])-frozen),
                history=history[:PAGE], moreHistory=len(history)>PAGE,
                offset=offset, pageSize=PAGE, start=str(START), feeRate=str(FEE))


def statistics(db, account):
    """A sale is one realization, even when it only closes part of a position."""
    ccy = account['ccy']
    fills, sells = db.execute("SELECT count(*), count(CASE WHEN side='sell' THEN 1 END) "
                              "FROM trades WHERE ccy=?", (ccy,)).fetchone()
    wins = losses = 0
    running = gain = loss = Decimal(0)
    best = worst = None
    curve = ['0']
    interval = max(1, (sells + 95) // 96)
    rows = db.execute("SELECT pnl FROM trades WHERE ccy=? AND side='sell' ORDER BY id", (ccy,))
    for index, (pnl,) in enumerate(rows, 1):
        value = Decimal(pnl)
        running += value
        if value > 0:
            wins += 1
            gain += value
        elif value < 0:
            losses += 1
            loss += value
        best = value if best is None else max(best, value)
        worst = value if worst is None else min(worst, value)
        if index % interval == 0 or index == sells:
            curve.append(fmt(running))
    return dict(ccy=ccy, fills=fills, sells=sells, wins=wins, losses=losses,
                realized=account['realized'], fees=account['fees'],
                best=fmt(best) if sells else None, worst=fmt(worst) if sells else None,
                gain=fmt(gain), loss=fmt(loss), curve=curve)


def quote(req, now):
    stamp = req.get("quoteAt")
    if type(stamp) is not int or not 0 <= now-stamp <= MAX_AGE_MS:
        raise ValueError("报价已失效，请重新预览")
    return positive(req.get("price"), 12), stamp


def crossed(side, price, limit):
    return price <= limit if side == "buy" else price >= limit


def settle(db, account, order, price, stamp, now, preview=False):
    """All fills share the same ledger. Only this order may use its own reservation."""
    ccy, source, symbol, side = (order[k] for k in ("ccy","source","symbol","side"))
    qty = Decimal(order["qty"])
    amount, fee = cost(qty, price)
    key = (ccy, source, symbol)
    pos = db.execute("SELECT qty,basis FROM positions WHERE ccy=? AND source=? AND symbol=?", key).fetchone()
    held, basis = (Decimal(pos["qty"]), Decimal(pos["basis"])) if pos else (Decimal(0), Decimal(0))
    frozen, reserved_qty = reserved(o for o in pending(db, ccy) if o["id"] != order.get("id"))
    pnl = Decimal(0)
    if side == "buy":
        delta = -amount-fee
        held += qty
        basis -= delta
    else:
        locked = today_buys(db, ccy, now).get((source, symbol), 0)
        if qty > held-locked and locked:
            raise ValueError("A 股 T+1，当日买入部分暂不可卖")
        if qty > held-locked-reserved_qty.get((source, symbol), 0):
            raise ValueError("可卖数量不足，请检查未成交委托")
        removed = basis if held == qty else rounded(basis * qty / held)
        delta = amount-fee
        pnl = delta-removed
        held -= qty
        basis -= removed
    cash = Decimal(account["cash"])+delta
    if cash < frozen:
        raise ValueError("可用余额不足，需预留手续费")
    if preview:
        return dict(amount=fmt(amount),fee=fmt(fee),delta=fmt(delta),cash=fmt(cash),
                    pnl=fmt(pnl),expires=stamp+MAX_AGE_MS)
    if held:
        db.execute("INSERT OR REPLACE INTO positions VALUES (?,?,?,?,?)", (*key, fmt(held), fmt(basis)))
    else:
        db.execute("DELETE FROM positions WHERE ccy=? AND source=? AND symbol=?", key)
    db.execute("UPDATE accounts SET cash=?,realized=?,fees=?,revision=revision+1 WHERE ccy=?",
               (fmt(cash), fmt(Decimal(account["realized"])+pnl), fmt(Decimal(account["fees"])+fee), ccy))
    db.execute("""INSERT INTO trades(ccy,at,source,symbol,side,qty,price,fee,delta,pnl,cash,quoteAt)
                  VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
               (ccy, now, source, symbol, side, fmt(qty), fmt(price), fmt(fee), fmt(delta), fmt(pnl), fmt(cash), stamp))
    db.execute("UPDATE orders SET status='filled',updated=?,fillPrice=? WHERE id=?", (now,fmt(price),order["id"]))


def submit(db, account, req, now):
    source, symbol, side = req.get("source"), req.get("symbol"), req.get("side")
    ccy = currency(source, symbol)
    kind = req.get("kind", "market")
    if ccy != account["ccy"] or side not in ("buy","sell") or kind not in ("market","limit"):
        raise ValueError("标的、币种或委托类型不匹配")
    price, stamp = quote(req, now)
    limit = positive(req.get("limitPrice"), 12) if kind == "limit" else None
    qty = positive(req.get("qty"), 8)
    can_fill = True
    if source in STOCKS:
        can_fill = markets.check_quote(source, req, now, stamp)
        available = Decimal(0)
        if side == 'sell':
            pos = db.execute("SELECT qty FROM positions WHERE ccy=? AND source=? AND symbol=?",
                             (ccy, source, symbol)).fetchone()
            _, frozen = reserved(pending(db, ccy))
            key = (source, symbol)
            available = (Decimal(pos["qty"]) if pos else Decimal(0)) - frozen.get(key,0) - today_buys(db,ccy,now).get(key,0)
        markets.check_size(source, symbol, kind, side, qty, available, limit, req)
    order = dict(ccy=ccy,source=source,symbol=symbol,side=side,qty=fmt(qty),kind=kind,
                 limitPrice=fmt(limit) if limit else None,created=now)
    # Reserve up to the entered limit, even if a better price is currently visible.
    preview = settle(db, account, order, limit or price, stamp, now, preview=True)
    immediate = can_fill and (limit is None or crossed(side, price, limit))
    if req["op"] == "paper_preview":
        return dict(preview, marketable=immediate)
    order["reserve"] = fmt(-Decimal(preview["delta"])) if side == "buy" else "0"
    order["id"] = db.execute("""INSERT INTO orders
        (ccy,source,symbol,side,kind,qty,limitPrice,created,status,updated,reserve)
        VALUES (:ccy,:source,:symbol,:side,:kind,:qty,:limitPrice,:created,'open',:created,:reserve)""", order).lastrowid
    if immediate:
        settle(db, account, order, price, stamp, now)
        return "filled"
    db.execute("UPDATE accounts SET revision=revision+1 WHERE ccy=?", (ccy,))
    return "open"


def match(db, ccy, req, now):
    """Only match already accepted orders, in placement order, on a newly received tick."""
    source, symbol = req.get("source"), req.get("symbol")
    if currency(source, symbol) != ccy:
        raise ValueError("报价币种不匹配")
    price, stamp = quote(req, now)
    if source in STOCKS and not markets.check_quote(source, req, now, stamp, match=True):
        return 0
    count = 0
    for order in pending(db, ccy):
        if (source, symbol) != (order["source"], order["symbol"]) or stamp < order["created"]:
            continue
        if not crossed(order["side"],price,Decimal(order["limitPrice"])):
            continue
        if rounded(price*Decimal(order["qty"])) <= 0:
            continue
        account = db.execute("SELECT * FROM accounts WHERE ccy=?", (ccy,)).fetchone()
        settle(db, account, order, price, stamp, now)
        count += 1
    if source == 'ashare' and req.get('printType') == 'closePrint':
        expire(db, now, ccy, (source,symbol))
    return count


def web_request(req):
    """Keep SQLite integers exact through both WebKit and WebView2 JSON bridges."""
    safe_max = 2**53 - 1
    req = dict(req)
    for key in ('orderId', 'revision'):
        if key not in req:
            continue
        value = req[key]
        if type(value) is int and 0 <= value <= safe_max:
            continue
        if (isinstance(value, str) and re.fullmatch(r'[1-9][0-9]{15,18}', value)
                and safe_max < int(value) < 2**63):
            req[key] = int(value)
        else:
            # An oversized JSON number may already refer to a different order.
            raise ValueError("委托编号或账户版本无效，请刷新后重试")
    data = request(req)
    if data.get('revision', 0) > safe_max:
        data['revision'] = str(data['revision'])
    for section in ('trades', 'pending', 'history'):
        for row in data.get(section, []):
            if row['id'] > safe_max:
                row['id'] = str(row['id'])
    return data


def request(req, folder=None):
    op, ccy = req.get("op"), req.get("ccy")
    if op != "paper_pending" and (op not in ("paper_snapshot","paper_preview","paper_confirm",
            "paper_reset","paper_cancel","paper_match") or ccy not in CURRENCIES):
        raise ValueError("模拟账户请求无效")
    root = folder or local_paths.roots()[0] / "Paper"
    path = root / "ledger.sqlite3"
    try:
        local_paths.check_local(path)
        for suffix in ('-wal', '-shm', '-journal'):
            local_paths.check_local(path.with_name(path.name + suffix))
        if op == "paper_pending" and not path.exists():
            return {"pending":[]}
        root.mkdir(mode=0o700, parents=True, exist_ok=True)
        os.close(os.open(path, os.O_CREAT | os.O_WRONLY | getattr(os, "O_NOFOLLOW", 0), 0o600))
        with closing(connect_ledger(path)) as db, db, localcontext() as ctx:
            ctx.prec = 60
            db.row_factory = sqlite3.Row
            schema(db)
            db.execute("BEGIN IMMEDIATE")
            now = time.time_ns() // 1_000_000
            if op == "paper_pending":
                expire(db, now)
                return {"pending":[with_expiry(o) for o in pending(db)]}
            if ccy in ("CNY", "HKD", "USD"):
                expire(db, now, ccy)
            db.execute("INSERT OR IGNORE INTO accounts VALUES (?,?,'0','0',0)", (ccy, str(START)))
            def current():
                return db.execute("SELECT * FROM accounts WHERE ccy=?", (ccy,)).fetchone()
            if op == "paper_snapshot":
                account = current()
                result = snapshot(db, account, now, req.get("offset", 0))
                if req.get("statistics") is True:
                    result["statistics"] = statistics(db, account)
                return result
            if op == "paper_match":
                count = match(db, ccy, req, now)
                return dict(snapshot(db, current(), now), matched=count)
            account = current()
            if type(req.get("revision")) is not int or req["revision"] != account["revision"]:
                raise ValueError("模拟账户已变化，请刷新后重新确认")
            if op == "paper_reset":
                if req.get("resetCurrency") != ccy:
                    raise ValueError("请确认要重置的币种")
                db.execute("DELETE FROM orders WHERE ccy=?", (ccy,))
                db.execute("DELETE FROM trades WHERE ccy=?", (ccy,))
                db.execute("DELETE FROM positions WHERE ccy=?", (ccy,))
                db.execute("UPDATE accounts SET cash=?,realized='0',fees='0',revision=revision+1 WHERE ccy=?",
                           (str(START), ccy))
            elif op == "paper_cancel":
                oid=req.get("orderId")
                if type(oid) is not int or not 0 < oid < 2**63:
                    raise ValueError("请选择委托")
                order=db.execute("SELECT source FROM orders WHERE ccy=? AND id=? AND status='open'",(ccy,oid)).fetchone()
                if order and order['source'] in STOCKS:
                    session=markets.session(order['source'],now)
                    if not session['canCancel']:
                        raise ValueError(session['label']+'，当前时段不可撤单')
                changed=db.execute("UPDATE orders SET status='canceled',updated=? WHERE ccy=? AND id=? AND status='open'",
                                   (time.time_ns()//1_000_000,ccy,oid)).rowcount
                if not changed:
                    raise ValueError("该委托已成交或已撤销")
                db.execute("UPDATE accounts SET revision=revision+1 WHERE ccy=?", (ccy,))
            else:
                result=submit(db,account,req,now)
                if op == "paper_preview":
                    return result
                return dict(snapshot(db,current(),now), outcome=result)
            return snapshot(db,current(),now)
    except (sqlite3.Error, OSError) as exc:
        raise ValueError("无法读写本机模拟账本，请检查磁盘或重新打开") from exc
