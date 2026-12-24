"""Local Klync migration. Called only by the native file/password panels.

v1 = KLYNCB1 LF | 16 random salt bytes | AES-256-GCM (nonce | ciphertext | tag).
The first 24 bytes are authenticated. The plaintext is UTF-8 JSON containing
logical records, never an archive to extract, executable plugins or SQL to run.
"""
import errno
import hashlib
import json
import os
import re
import sqlite3
import stat
import sys
import subprocess
import tempfile
import unicodedata
from contextlib import ExitStack, closing
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

import paper
import local_paths
from local_paths import roots

CRYPTO = Path(__file__).resolve().parents[2] / 'MacOS' / 'BackupCrypto'
MAGIC = b'KLYNCB1\n'
MAX_BYTES = 128 * 1024 * 1024
MAX_FILES = 10000
BASIC = {'scripts.json', 'sources.json'}
CONNECTIONS = {'ai-config.json', 'dingtalk.json', 'alpaca.json', 'custom-sources.json'}
TABLES = ('accounts', 'positions', 'trades', 'orders')


class BackupError(ValueError):
    pass


def require(condition, message='备份内容不完整或格式无效'):
    if not condition:
        raise BackupError(message)


def encode(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode('utf-8')


def decode(data):
    def unique(pairs):
        result = dict(pairs)
        require(len(result) == len(pairs), 'JSON 中存在重复的字段或文件名')
        return result
    return json.loads(data.decode('utf-8'), object_pairs_hook=unique)


def crypt(op, password, header, data):
    key = hashlib.pbkdf2_hmac('sha256', password.encode('utf-8'), header[8:], 600000, dklen=32)
    command = [str(CRYPTO)]
    if local_paths.windows_root():
        command = json.loads(os.environ['KLYNC_BACKUP_HELPER'])
        require(isinstance(command, list) and Path(command[0]).is_absolute() and command[-1] == '--backup-crypto')
    result = subprocess.run([*command, op], input=key + header + data, stdout=subprocess.PIPE,
                            stderr=subprocess.DEVNULL, timeout=60,
                            creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    require(result.returncode == 0 and result.stdout,
            '密码错误或备份已损坏' if op == 'open' else '加密失败，未写入备份')
    return result.stdout


def read_bytes(path, limit=MAX_BYTES):
    require(not local_paths.is_link(path) and path.is_file(), '仅支持本机普通文件，请检查文件或链接')
    require(path.stat().st_size <= limit, '数据超过 128 MB 上限，未更改本机数据')
    with path.open('rb') as f:
        result = f.read(limit + 1)
    require(len(result) <= limit, '文件过大')
    return result


def write_file(path, data, *, dir_fd=None):
    flags = os.O_CREAT | os.O_EXCL | os.O_WRONLY | getattr(os, 'O_BINARY', 0)
    fd = os.open(path, flags, 0o600, dir_fd=dir_fd)
    try:
        with os.fdopen(fd, 'wb') as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
    except OSError:
        if dir_fd is not None:  # Other callers own a temporary directory.
            os.unlink(path, dir_fd=dir_fd)
        raise


TARGET_CHANGED = '导出期间目标文件已更改，已保留现有文件，请重新选择'
DIRECTORY_CHANGED = '备份目录已更改或移走，请重新选择保存位置'


def archive_folder(path):
    # Only normalize the fixed macOS aliases, never arbitrary linked parents.
    folder = path.parent
    if sys.platform == 'darwin' and len(folder.parts) > 1 and folder.parts[1] in ('var', 'tmp', 'etc'):
        alias = Path('/') / folder.parts[1]
        real = Path('/private') / alias.name
        if alias.resolve() == real:
            return real / folder.relative_to(alias)
    return folder


def check_archive_parent(path, expected=None):
    # A plain file can be inside a linked or replaced directory.
    folder = archive_folder(path)
    try:
        local_paths.check_path(Path(folder.anchor), folder)
        info = folder.stat()
    except ValueError as exc:
        raise BackupError('备份目录包含链接或路径无效，请选择实际文件夹') from exc
    except (FileNotFoundError, NotADirectoryError) as exc:
        raise BackupError(DIRECTORY_CHANGED) from exc
    identity = info.st_dev, info.st_ino
    require(stat.S_ISDIR(info.st_mode) and (expected is None or identity == expected), DIRECTORY_CHANGED)
    return identity


def archive_state(path):
    check_archive_parent(path)
    require(not local_paths.is_link(path), '备份目标是链接，请重新选择')
    try:
        info = path.lstat()
    except FileNotFoundError:
        return None
    require(stat.S_ISREG(info.st_mode), '备份目标不是普通文件，请重新选择')
    require(info.st_size <= MAX_BYTES, '无法核对过大的备份目标，请重新选择')

    def identity(s):
        # Windows Python can expose creation time via lstat().st_ctime_ns
        # but change time via fstat(). Compare like clocks across the two.
        stamp = s.st_birthtime_ns if os.name == 'nt' and hasattr(s, 'st_birthtime_ns') else s.st_ctime_ns
        return s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, stamp

    # Equal-size writes may preserve the modification time. Stream the digest
    # without trusting a replaced path or reading a symlink.
    digest = hashlib.sha256()
    flags = os.O_RDONLY | getattr(os, 'O_NOFOLLOW', 0) | getattr(os, 'O_NONBLOCK', 0) | getattr(os, 'O_BINARY', 0)
    with os.fdopen(os.open(path, flags), 'rb') as stream:
        opened = os.fstat(stream.fileno())
        require(identity(opened) == identity(info), TARGET_CHANGED)
        for block in iter(lambda: stream.read(256 * 1024), b''):
            digest.update(block)
        finished, current = os.fstat(stream.fileno()), path.lstat()
        require(identity(finished) == identity(info) == identity(current), TARGET_CHANGED)
        require(opened.st_ctime_ns == finished.st_ctime_ns and info.st_ctime_ns == current.st_ctime_ns, TARGET_CHANGED)
    return identity(info) + (info.st_ctime_ns, opened.st_ctime_ns, digest.hexdigest())


def publish_new(staged, path, *, dir_fd=None):
    if sys.platform != 'darwin':
        try:
            if os.name == 'nt':
                os.rename(staged, path)  # Windows refuses overwrite.
            else:
                os.link(staged, path, src_dir_fd=dir_fd, dst_dir_fd=dir_fd)
        except FileExistsError as exc:
            raise BackupError(TARGET_CHANGED) from exc
        return
    # renameatx_np(RENAME_EXCL) is relative to the verified directory and
    # cannot overwrite a file that appeared after the final check.
    import ctypes
    rename = ctypes.CDLL(None, use_errno=True).renameatx_np
    rename.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
    rename.restype = ctypes.c_int
    folder = -2 if dir_fd is None else dir_fd  # Darwin AT_FDCWD
    if rename(folder, os.fsencode(staged), folder, os.fsencode(path), 0x00000004):
        code = ctypes.get_errno()
        require(code != errno.EEXIST, TARGET_CHANGED)
        raise OSError(code, os.strerror(code))


def save_archive(path, value, password, *, original=None, parent=None):
    parent = check_archive_parent(path, parent)
    plain = encode(value)
    require(len(plain) <= MAX_BYTES - 52, '数据超过 128 MB，无法完成备份')
    header = MAGIC + os.urandom(16)
    sealed = header + crypt('seal', password, header, plain)
    require(len(sealed) == len(plain) + 52, '加密失败，未写入备份')
    check_archive_parent(path, parent)
    with ExitStack() as cleanup:
        # On POSIX pin the directory for staging, cleanup and the final rename.
        # Never resolve the temp file through a potentially replaced pathname.
        fd = None
        if os.name == 'nt':
            temp = cleanup.enter_context(tempfile.TemporaryDirectory(dir=path.parent))
            staged, target = Path(temp) / 'backup', path
        else:
            fd = os.open(archive_folder(path), os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
            cleanup.callback(os.close, fd)
            held = os.fstat(fd)
            require((held.st_dev, held.st_ino) == parent, DIRECTORY_CHANGED)
            staged, target = '.klync-' + os.urandom(16).hex() + '.tmp', path.name
        write_file(staged, sealed, dir_fd=fd)
        try:
            require(archive_state(path) == original, TARGET_CHANGED)
            check_archive_parent(path, parent)
            if original is None:
                publish_new(staged, target, dir_fd=fd)
            elif fd is None:
                os.replace(staged, target)
            else:
                os.replace(staged, target, src_dir_fd=fd, dst_dir_fd=fd)
            if sys.platform == 'darwin':
                staged = None  # rename consumed the temporary entry.
        finally:
            if fd is not None and staged is not None:
                try:
                    os.unlink(staged, dir_fd=fd)
                except FileNotFoundError:
                    pass


def load_archive(path, password):
    data = read_bytes(path)
    require(data.startswith(MAGIC) and len(data) > 52, '文件类型或版本不受支持，请选择 Klync 备份')
    raw = crypt('open', password, data[:24], data[24:])
    try:
        value = decode(raw)
        validate(value)
        encode(value)  # reject NaN, infinities and invalid Unicode before writing anything
    except BackupError:
        raise
    except (ValueError, TypeError, RecursionError, OverflowError, sqlite3.Error) as exc:
        raise BackupError('备份内容不完整或格式无效') from exc
    return value, hashlib.sha256(data).hexdigest()


def is_config(name, connections):
    return name in BASIC or (connections and (name in CONNECTIONS or
           re.fullmatch(r'paper-[^/\\:\x00-\x1f]+[.]json', name)))


def report_name(name):
    parts = name.split('/')
    if local_paths.windows_root() and not all(map(local_paths.portable_name, parts)):
        return False
    return (1 <= len(parts) <= 8 and name.endswith('.md') and
            all(p and not p.startswith('.') and len(p.encode()) <= 255 and
                not re.search(r'[\\:\x00-\x1f]', p) for p in parts))


def check_path(root, path):
    try:
        local_paths.check_path(root, path)
    except ValueError as exc:
        raise BackupError('数据目录包含链接或路径无效，请先检查本机文件') from exc


def managed_paths(home, connections, incoming_reports=()):
    store, config = roots(home)
    for root in (config, store, store / 'Paper', store / 'ai-reports'):
        check_path(home, root)
    configs = {}
    if config.is_dir():
        for path in config.iterdir():
            if is_config(path.name, connections):
                configs[path.name] = path
            elif local_paths.windows_root() and is_config(path.name.casefold(), connections):
                raise BackupError('本机配置文件名大小写不一致，请先核对配置目录，原文件已保留')
    # An unmanaged .MD file must not disappear when a .md file from a backup
    # is installed on a case-insensitive volume. Such files are absent from undo.
    destination = {unicodedata.normalize('NFC', k).casefold() for k in incoming_reports}
    reports = {}
    base = store / 'ai-reports'
    if base.is_dir():
        for folder, dirs, files in os.walk(base, onerror=raise_io):
            for d in dirs:
                check_path(base, Path(folder) / d)
            for f in files:
                if f.endswith('.md') and not f.startswith('.'):
                    p = Path(folder) / f
                    rel = p.relative_to(base).as_posix()
                    require(report_name(rel), '研报文件名不支持迁移，请先检查研报目录')
                    reports[rel] = p
                    require(len(reports) <= MAX_FILES, '研报数量超过上限')
                elif destination:
                    other = (Path(folder) / f).relative_to(base).as_posix()
                    require(unicodedata.normalize('NFC', other).casefold() not in destination,
                            '本机已有未纳入自动备份的同名文件，已取消恢复')
    return configs, reports


def raise_io(exc):
    raise exc


LEDGER_BUSY = '模拟账本正被使用或日志异常，已保留原文件，请检查后重试'
LEDGER_CHANGED = '模拟账本在自动备份后已更改，已取消恢复，请重试'


def ledger_files(path):
    sidecars = tuple(Path(str(path) + suffix) for suffix in ('-wal', '-shm', '-journal'))
    for item in (path, *sidecars):
        try:
            meta = item.lstat()
        except FileNotFoundError:
            continue
        require(stat.S_ISREG(meta.st_mode) and meta.st_nlink == 1, LEDGER_BUSY)
    # A read-only connection may still rebuild the shared index. Reject links
    # and unknown sidecars before allowing SQLite to open the database.
    wal, shm, journal = sidecars
    require(not journal.exists(), LEDGER_BUSY)
    if wal.exists() and wal.stat().st_size:
        with wal.open('rb', buffering=0) as stream:
            header = stream.read(32)
        require(len(header) == 32 and header[:4] in (b'\x37\x7f\x06\x82', b'\x37\x7f\x06\x83'), LEDGER_BUSY)
    prior = shm.stat() if shm.exists() else None
    if prior:
        require(prior.st_size > 0 and prior.st_size % 32768 == 0, LEDGER_BUSY)
        with shm.open('rb', buffering=0) as stream:
            index = stream.read(96)
        require(len(index) == 96 and index[:48] == index[48:] and
                int.from_bytes(index[:4], sys.byteorder) == 3007000, LEDGER_BUSY)
    return wal, shm, journal, prior


def ledger_rows(db):
    require(db.execute('PRAGMA quick_check').fetchone() == ('ok',), '模拟账本校验失败')
    rows = {name: [list(row) for row in db.execute('SELECT * FROM ' + name)] for name in TABLES}
    rows['sequence'] = db.execute("SELECT coalesce(max(seq),0) FROM sqlite_sequence WHERE name='orders'").fetchone()[0]
    return rows


def read_ledger(path):
    # A single read transaction gives all tables the same snapshot, including WAL data.
    if not local_paths.windows_root():
        ledger_files(path)
    with closing(paper.connect_ledger(path, 'ro')) as db:
        db.execute('BEGIN')
        return ledger_rows(db)


def prepare_mac_ledger(home, path, previous):
    """Only called after verifying the encrypted recovery copy and staging all new files."""
    check_path(home, path)
    wal, shm, journal, prior = ledger_files(path)
    require(path.exists() == (previous is not None), LEDGER_CHANGED)
    if previous is None:
        require(not wal.exists() and not shm.exists(), LEDGER_BUSY)
        return
    original = path.stat()
    try:
        # A WAL reader can coexist with BEGIN EXCLUSIVE unless exclusive locking
        # is requested before the first read. Also catches a reserved rollback lock.
        with closing(paper.connect_ledger(path, timeout=0)) as db:
            require(db.execute('PRAGMA locking_mode=EXCLUSIVE').fetchone() == ('exclusive',), LEDGER_BUSY)
            db.execute('BEGIN EXCLUSIVE')
            is_wal = db.execute('PRAGMA journal_mode').fetchone() == ('wal',)
            require(is_wal or (not prior and not wal.exists()), LEDGER_BUSY)
            require(ledger_rows(db) == previous, LEDGER_CHANGED)
            db.rollback()
            if is_wal:
                # SQLite checkpoints committed frames. Never delete the WAL by hand.
                require(db.execute('PRAGMA journal_mode=DELETE').fetchone() == ('delete',), LEDGER_BUSY)
    except sqlite3.Error as exc:
        raise BackupError(LEDGER_BUSY) from exc
    ledger_files(path)
    require(os.path.samestat(original, path.stat()), LEDGER_CHANGED)
    require(not wal.exists() and not journal.exists(), LEDGER_BUSY)
    if shm.exists():
        # macOS SQLite can retain just the old, non-durable index after the checkpoint.
        require(is_wal and prior and os.path.samestat(prior, shm.lstat()), LEDGER_BUSY)
        shm.unlink()


def rebuild_ledger(db, ledger):
    require(isinstance(ledger, dict) and set(ledger) == {*TABLES, 'sequence'})
    paper.schema(db)
    currencies = set()
    for table in TABLES:
        columns = list(db.execute('PRAGMA table_info(' + table + ')'))
        rows = ledger[table]
        require(isinstance(rows, list))
        for row in rows:
            require(isinstance(row, list) and len(row) == len(columns))
            for column, cell in zip(columns, row):
                require(cell is None or type(cell) is (int if column[2] == 'INTEGER' else str))
                key = column[1]
                if key == 'ccy':
                    require(cell in paper.CURRENCIES)
                    if table == 'accounts':
                        currencies.add(cell)
                    require(cell in currencies, '模拟记录缺少对应币种账户')
                elif key in ('source', 'symbol'):
                    require(isinstance(cell, str) and cell.strip(), '模拟账本缺少行情源或标的')
                elif key == 'revision':
                    require(cell is not None and 0 <= cell < 2**63, '模拟账户版本无效')
                elif key in ('at', 'created', 'updated', 'quoteAt'):
                    # UTC milliseconds must survive date conversion in all supported zones.
                    require(cell is not None and 0 <= cell < 253402214400000, '模拟账本含无效时间')
                if key in ('cash', 'realized', 'fees', 'qty', 'basis', 'price', 'fee', 'delta', 'pnl',
                           'reserve', 'limitPrice', 'fillPrice'):
                    if key in ('limitPrice', 'fillPrice') and cell is None:
                        continue
                    require(isinstance(cell, str) and re.fullmatch(r'-?[0-9]{1,60}(?:\.[0-9]{1,60})?', cell),
                            '模拟账本含无效金额或数量')
                    if key in ('qty', 'price', 'limitPrice', 'fillPrice'):
                        require(Decimal(cell) > 0, '模拟账本的数量和价格需大于零')
                    elif key in ('cash', 'basis', 'fee', 'fees', 'reserve'):
                        require(Decimal(cell) >= 0, '模拟账本含负的余额、成本、手续费或冻结金额')
                elif key == 'id':
                    require(cell is not None and 0 < cell < 2**63)
                elif key == 'side':
                    require(cell in ('buy', 'sell'))
                elif key == 'status':
                    require(cell in ('open', 'filled', 'expired', 'canceled'))
                elif key == 'kind':
                    require(cell in ('market', 'limit'))
            if table == 'orders':
                order = dict(zip((column[1] for column in columns), row))
                require((order['kind'] == 'limit') == (order['limitPrice'] is not None) and
                        (order['status'] == 'filled') == (order['fillPrice'] is not None) and
                        (order['kind'] == 'limit' or order['status'] == 'filled'),
                        '模拟委托类型、状态和价格不匹配')
        placeholders = ','.join('?' for _ in columns)
        db.executemany('INSERT INTO ' + table + ' VALUES (' + placeholders + ')', rows)
    seq = ledger['sequence']
    require(type(seq) is int and 2**63 > seq >= db.execute('SELECT coalesce(max(id),0) FROM orders').fetchone()[0])
    db.execute("DELETE FROM sqlite_sequence WHERE name='orders'")
    db.execute("INSERT INTO sqlite_sequence(name,seq) VALUES ('orders',?)", (seq,))
    db.commit()
    require(db.execute('PRAGMA integrity_check').fetchone() == ('ok',), '模拟账本校验失败')


def validate_workspace(w):
    """Keep imported and locally saved workspaces usable by the same chart UI."""
    def text(item, key):
        return isinstance(item.get(key), str) and item[key].strip()

    def objects(items):
        return isinstance(items, list) and all(isinstance(item, dict) for item in items)

    require(isinstance(w, dict) and isinstance(w.get('watch'), list))
    for key in ('appearance', 'indicators', 'drawings', 'positions', 'pen', 'indicatorPrefs', 'collapsedGroups'):
        require(isinstance(w.get(key, {}), dict))
    for key in ('watchGroups', 'alerts', 'alertHistory', 'indicatorTemplates', 'tabs', 'watch'):
        require(objects(w.get(key, [])))
    for item in w['watch']:
        require(text(item, 'source') and text(item, 'symbol'))
    for group in w.get('watchGroups', []):
        require(isinstance(group.get('members'), list) and isinstance(group.get('name'), str))
        require(all(isinstance(member, str) for member in group['members']))
    for tab in w.get('tabs', []):
        panes, index = tab.get('panes'), tab.get('activePane', 0)
        require(objects(panes) and type(index) is int and 0 <= index < len(panes), '标签页分屏配置无效')
        require(all(text(p, 'source') and text(p, 'symbol') and
                    ('period' not in p or text(p, 'period')) for p in panes), '标签页行情配置无效')
    for items in w.get('drawings', {}).values():
        require(objects(items) and all(objects(d.get('points', [])) for d in items), '工作区画线记录无效')
    require(all(isinstance(pos, dict) for pos in w.get('positions', {}).values()))
    require(all(isinstance(spec, (dict, list)) for spec in w.get('indicators', {}).values()))
    if local_paths.windows_root():
        def check_depth(node, level=0):
            if isinstance(node, (dict, list)):
                require(level < 60, '工作区嵌套过深，已取消恢复')
                for child in node.values() if isinstance(node, dict) else node:
                    check_depth(child, level + 1)
            elif type(node) in (int, float):
                require(-sys.float_info.max <= node <= sys.float_info.max, '工作区含无效数值')
        check_depth(w)
        require(len(encode(w)) <= MAX_BYTES - 52, '工作区超过 v1 备份大小限制，已取消恢复')


def validate(value):
    require(isinstance(value, dict) and value.get('format') == 'Klync' and
            type(value.get('version')) is int and value['version'] == 1, '不支持此备份版本，请检查 Klync 版本')
    require(set(value) == {'format', 'version', 'created', 'connections', 'workspace', 'configs', 'reports', 'ledger'})
    require(type(value['connections']) is bool and isinstance(value['created'], str))
    require(datetime.fromisoformat(value['created']).tzinfo is not None)
    validate_workspace(value['workspace'])
    configs, reports = value['configs'], value['reports']
    require(isinstance(configs, dict) and isinstance(reports, dict) and len(configs) + len(reports) <= MAX_FILES)
    for mapping in (configs, reports):
        normalized = {unicodedata.normalize('NFC', k).casefold() for k in mapping}
        require(len(normalized) == len(mapping), '文件名大小写或 Unicode 规范化后冲突')
        for name in normalized:
            parts = name.split('/')
            require(len(parts) <= 8 and all('/'.join(parts[:i]) not in normalized for i in range(1, len(parts))),
                    '文件与目录路径冲突')
    for name, cfg in configs.items():
        require(is_config(name, value['connections']) and isinstance(cfg, dict))
        if local_paths.windows_root():
            require(local_paths.portable_name(name), '配置文件名不适用于 Windows')
        for field in ('key_id', 'secret_key', 'webhook', 'secret', 'keyword', 'provider', 'apiKey', 'baseUrl'):
            require(field not in cfg or isinstance(cfg[field], str))
    scripts = configs.get('scripts.json', {}).get('items', [])
    require(isinstance(scripts, list) and all(isinstance(s, dict) for s in scripts))
    custom = configs.get('custom-sources.json', {})
    require(isinstance(custom.get('items', {}), dict) and isinstance(custom.get('removedBuiltins', []), list))
    require(all(isinstance(s, str) for s in custom.get('removedBuiltins', [])))
    for item in custom.get('items', {}).values():
        require(isinstance(item, dict) and isinstance(item.get('config', {}), dict))
        config = item.get('config', {})
        require(isinstance(config.get('headers', {}), dict))
        require(all(isinstance(config.get(k, ''), str) for k in ('url', 'apiKey')))
    for name, text in reports.items():
        require(report_name(name) and isinstance(text, str))
    if value['ledger'] is not None:
        with closing(sqlite3.connect(':memory:')) as db:
            rebuild_ledger(db, value['ledger'])


def snapshot(home, connections, incoming_reports=()):
    store, _ = roots(home)
    configs, reports = managed_paths(home, connections, incoming_reports)
    workspace = store / 'workspace.json'
    ledger = store / 'Paper/ledger.sqlite3'
    for suffix in ('-wal', '-shm', '-journal'):
        check_path(home, Path(str(ledger) + suffix))
    files = [workspace, ledger, *configs.values(), *reports.values()]
    for p in files:
        check_path(home, p)
        require(not p.exists() or stat.S_ISREG(p.stat().st_mode), '本机数据文件类型异常')
    require(sum(p.stat().st_size for p in files if p.exists()) <= MAX_BYTES, '数据超过 128 MB，无法完成备份')
    value = {
        'format': 'Klync', 'version': 1, 'created': datetime.now(timezone.utc).isoformat(timespec='seconds'),
        'connections': connections,
        'workspace': decode(read_bytes(workspace)) if workspace.exists() else {'watch': []},
        'configs': {k: decode(read_bytes(p)) for k, p in configs.items()},
        'reports': {k: read_bytes(p).decode('utf-8') for k, p in reports.items()},
        'ledger': read_ledger(ledger) if ledger.exists() else None,
    }
    validate(value)
    return value


def describe(value):
    w = value['workspace']
    return {'created': datetime.fromisoformat(value['created']).astimezone().strftime('%Y-%m-%d %H:%M'),
            'watch': len(w['watch']), 'alerts': len(w.get('alerts', [])), 'positions': len(w.get('positions', {})),
            'reports': len(value['reports']), 'trades': len((value['ledger'] or {}).get('trades', [])),
            'scripts': len(value['configs'].get('scripts.json', {}).get('items', [])),
            'connections': value['connections']}


def settle_windows_wal(ledger):
    """After the verified automatic backup, ask SQLite to retire an idle WAL.

    An active reader can coexist with BEGIN EXCLUSIVE in WAL mode. Request exclusive
    locking *before* the first read and let SQLite checkpoint and change mode itself.
    Never unlink a WAL or a rollback journal or open a partial recovery transaction.
    """
    check_path(ledger.parent.parent, ledger)
    if not ledger.is_file():
        return
    with ledger.open('rb') as stream:
        if stream.read(20)[18:20] != b'\x02\x02':
            return
    message = '模拟账本正被使用或日志异常，已保留原文件，请检查后重试'
    wal, shm, journal = (Path(str(ledger) + s) for s in ('-wal', '-shm', '-journal'))
    for path in (wal, shm, journal):
        require(not local_paths.is_link(path) and (not path.exists() or path.is_file()), message)
    require(not journal.exists(), message)
    if wal.exists() and wal.stat().st_size:
        with wal.open('rb') as stream:
            header = stream.read(32)
            require(len(header) == 32 and header[:4] in (b'\x37\x7f\x06\x82', b'\x37\x7f\x06\x83'), message)
    prior = shm.stat() if shm.exists() else None
    if prior:
        require(prior.st_nlink == 1 and prior.st_size > 0 and prior.st_size % 32768 == 0, message)
        # The shared-memory index uses two copies of the native-endian SQLite WAL
        # index header. Leave unknown formats, including other 32 KiB files, alone.
        # Buffered prefetch can cross a locked range on Windows even when both
        # headers are readable. SQLite still decides whether the ledger is idle.
        try:
            with shm.open('rb', buffering=0) as stream:
                index = stream.read(96)
        except OSError as exc:
            raise BackupError(message) from exc
        require(len(index) == 96 and index[:48] == index[48:] and
                int.from_bytes(index[:4], sys.byteorder) == 3007000, message)
    try:
        with closing(paper.connect_ledger(ledger, timeout=0)) as db:
            require(db.execute('PRAGMA locking_mode=EXCLUSIVE').fetchone() == ('exclusive',), message)
            db.execute('BEGIN EXCLUSIVE')
            db.rollback()
            require(db.execute('PRAGMA journal_mode=DELETE').fetchone() == ('delete',), message)
    except sqlite3.Error as exc:
        raise BackupError(message) from exc
    # Some SQLite builds leave an unused shared-memory index after retiring the WAL.
    # It has no durable records. Only retire that exact original index, never a replacement.
    require(not wal.exists() and not journal.exists(), message)
    if shm.exists():
        require(prior and not local_paths.is_link(shm) and os.path.samestat(prior, shm.stat()), message)
        shm.unlink()


def check_ledger_idle(ledger):
    message = '模拟账本正被使用，请退出其他实例后重试'
    for suffix in ('-wal', '-shm', '-journal'):
        sidecar = Path(str(ledger) + suffix)
        require(not local_paths.is_link(sidecar) and not sidecar.exists(), message)
    if ledger.exists():
        # BEGIN IMMEDIATE may hold a reserved lock without creating any sidecar.
        # Release our own handle before replacing files on Windows.
        try:
            with closing(paper.connect_ledger(ledger, timeout=0)) as db:
                db.execute('BEGIN EXCLUSIVE')
                db.rollback()
        except sqlite3.Error as exc:
            raise BackupError(message) from exc


PENDING = '.restore-pending'


def file_hash(path):
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(256 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def recover_pending(store):
    """Roll back a Windows restore interrupted between file moves, before serving any requests."""
    pending = store / PENDING
    check_path(store, pending)
    if not pending.exists():
        return
    entries = decode(read_bytes(pending / 'transaction.json', 64 * 1024 * 1024))
    require(isinstance(entries, list) and 1 <= len(entries) <= MAX_FILES * 2 + 2)
    targets = []
    allowed = {'transaction.json'}
    # Only handle plain files in the same allowlist as the importer. Never follow
    # a directory from a journal or discard an unrelated post-crash modification.
    for index, entry in enumerate(entries):
        # Also finish journals from the first Windows development builds.
        require(isinstance(entry, list) and len(entry) in (3, 4))
        name, existed, digest = entry[:3]
        original = entry[3] if len(entry) == 4 else None
        if len(entry) == 4:
            require((isinstance(original, str) and re.fullmatch('[a-f0-9]{64}', original))
                    if existed else original is None)
        require(isinstance(name, str) and type(existed) is bool)
        require(name in ('workspace.json', 'Paper/ledger.sqlite3') or
                (name.startswith('config/') and is_config(name[7:], True) and local_paths.portable_name(name[7:])) or
                (name.startswith('ai-reports/') and report_name(name[11:])))
        target, staged = store / name, pending / str(index)
        saved = staged.with_suffix('.old')
        for path in (target, staged, saved):
            check_path(store, path)
            require(not path.exists() or path.is_file())
        require(digest is None or (isinstance(digest, str) and re.fullmatch('[a-f0-9]{64}', digest)))
        if existed:
            allowed.add(saved.name)
            previous = saved if saved.exists() else target
            require(previous.is_file() and (not original or file_hash(previous) == original),
                    '回滚原件缺失或已更改，已保留现场和自动备份')
        if digest:
            allowed.add(staged.name)
        targets.append((target, staged, saved, existed, digest))
    require(targets[-1][0] == store / 'workspace.json')
    require(all(p.name in allowed and not local_paths.is_link(p) and p.is_file()
                for p in pending.iterdir()), '恢复目录包含未知文件，已暂停写入')
    check_ledger_idle(store / 'Paper/ledger.sqlite3')
    for target, staged, saved, existed, digest in reversed(targets):
        if existed and not saved.exists():
            continue  # Not started, or this entry was already rolled back.
        if target.exists() and not staged.exists() and digest:
            require(file_hash(target) == digest, '恢复中断后文件已更改，已暂停写入')
            os.replace(target, staged)
        if saved.exists():
            require(not target.exists(), '恢复中断后文件已更改，已暂停写入')
            os.replace(saved, target)
    # Retire the transaction atomically. A second worker start is a no-op.
    with tempfile.TemporaryDirectory(dir=store) as tmp:
        os.replace(pending, Path(tmp) / 'completed')


def install_windows(store, stage, changes):
    """All Windows managed data lives on one volume, so the stage itself is the journal."""
    pending = store / PENDING
    check_path(store, pending)
    require(not pending.exists(), '检测到上次恢复中断，请重新打开 Klync')
    entries, seen = [], set()
    for target, staged, present in changes:
        name = target.relative_to(store).as_posix()
        key = unicodedata.normalize('NFC', name).casefold()
        check_path(store, target)
        existed = target.exists() and key not in seen
        entries.append([name, existed, file_hash(staged) if present else None,
                        file_hash(target) if existed else None])
        seen.add(key)
    write_file(stage / 'transaction.json', encode(entries))
    check_ledger_idle(store / 'Paper/ledger.sqlite3')
    os.replace(stage, pending)
    try:
        for index, (target, _, present) in enumerate(changes):
            staged = pending / str(index)
            check_path(store, target)
            require(target.exists() == entries[index][1], '恢复期间本机文件发生变化')
            if entries[index][1]:
                require(file_hash(target) == entries[index][3], '恢复期间本机文件发生变化')
                os.replace(target, staged.with_suffix('.old'))
            if present:
                os.replace(staged, target)
        os.replace(pending, stage)  # Commit point. The caller owns and cleans the retired stage.
    except Exception:
        try:
            recover_pending(store)
        except Exception as exc:
            raise BackupError('恢复中断，已保留自动备份和原始文件，请检查磁盘并重启 Klync') from exc
        raise


def install(home, old, new):
    store, config = roots(home)
    ledger = store / 'Paper/ledger.sqlite3'
    if local_paths.windows_root():
        settle_windows_wal(ledger)
        check_ledger_idle(ledger)
    # Build the replacement files on the same volumes before moving any original.
    # Only named, managed files participate. No recursive removal of user folders.
    with ExitStack() as temps:
        stage = {}
        for root in (store, config):
            root.mkdir(mode=0o700, parents=True, exist_ok=True)
            if root == config and local_paths.windows_root():
                stage[root] = stage[store]
            else:
                stage[root] = Path(temps.enter_context(tempfile.TemporaryDirectory(dir=root)))
        changes = []
        def prepare(root, relative, data):
            target = root / relative
            check_path(home, target)
            require(not target.exists() or target.is_file(), '本机已有同名目录，无法恢复')
            target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            staged = stage[root] / str(len(changes))
            if data is not None:
                if target == ledger:
                    write_file(staged, b'')
                    with closing(paper.connect_ledger(staged)) as db:
                        rebuild_ledger(db, data)
                else:
                    write_file(staged, data)
            changes.append((target, staged, data is not None))
        def replacements(section):
            # Remove obsolete names first. A renamed file may differ only by
            # case or Unicode normalization on the destination volume.
            return sorted(old[section].keys() - new[section].keys()) + sorted(new[section])
        if not local_paths.windows_root():
            prepare(store, 'Paper/ledger.sqlite3', new['ledger'])
        for name in replacements('configs'):
            prepare(config, name, encode(new['configs'][name]) if name in new['configs'] else None)
        for rel in replacements('reports'):
            prepare(store, 'ai-reports/' + rel, new['reports'][rel].encode() if rel in new['reports'] else None)
        if local_paths.windows_root():
            prepare(store, 'Paper/ledger.sqlite3', new['ledger'])
        # Restored scripts must be reviewed and explicitly enabled by the user.
        workspace = dict(new['workspace'])
        if 'activeScripts' in workspace:
            workspace['activeScripts'] = []
        prepare(store, 'workspace.json', encode(workspace))
        # Preparing and verifying the automatic backup can take several seconds. Never
        # replace a report or transaction edited while that backup was being prepared.
        def unchanged():
            current = snapshot(home, old['connections'], new['reports'])
            current['created'] = old['created']
            return current == old
        require(unchanged(), '自动备份后本机数据已更改，已取消导入，请重新预览')
        if local_paths.windows_root():
            install_windows(store, stage[store], changes)
            # A scanner can lock the retired directory after the atomic commit. The
            # host must still invalidate the previous page and block stale saves.
            try:
                temps.pop_all().close()
            except OSError:
                return True
            return False
        prepare_mac_ledger(home, ledger, old['ledger'])
        applied = []
        try:
            for target, staged, present in changes:
                saved = staged.with_suffix('.old') if target.exists() else None
                if saved:
                    os.replace(target, saved)
                applied.append((target, saved))
                if present:
                    os.replace(staged, target)
        except Exception:
            failed = False
            for target, saved in reversed(applied):
                try:
                    if saved:
                        os.replace(saved, target)
                    else:
                        target.unlink(missing_ok=True)
                except OSError:
                    failed = True
            if failed:
                raise BackupError('恢复中断，请从「备份文件夹」导入本次自动备份')
            raise


def export_token(path, state, parent):
    # Keep file identity and nanosecond timestamps in Python, without a JSON
    # number round trip through the renderer or native code.
    require(state is None or state[-1] is not None, '无法核对过大的备份目标，请重新选择')
    return hashlib.sha256(encode([str(path), *parent, state])).hexdigest()


def transfer(req, home):
    op, password, path = req['op'], req.get('password'), Path(req['path'])
    windows = local_paths.windows_root()
    selecting = op == 'export_target'
    require((selecting or op in ('export', 'preview', 'restore')) and path.is_absolute())
    if not selecting:
        require(isinstance(password, str) and 8 <= len(password.strip()) and len(password.encode()) <= 1024,
                '请使用至少 8 个字符的备份密码')
    parent = check_archive_parent(path)
    require(path.suffix.lower() == '.klyncbackup' and not local_paths.is_link(path), '请选择 .klyncbackup 备份文件')
    store, config = roots(home)
    if windows:
        require(local_paths.portable_name(path.name), '备份文件名不适用于 Windows')
    if selecting or op == 'export':
        require((store / 'workspace.json').is_file(), '请先保存工作区再导出')
        require(not any(root.resolve() in path.resolve().parents for root in (config, store / 'Paper', store / 'ai-reports')),
                '请将备份保存在工作数据目录之外')
        original = archive_state(path)
        if selecting:
            return dict(targetState=export_token(path, original, parent), targetExists=original is not None)
        require(req.get('targetState') == export_token(path, original, parent),
                '输入密码期间目标文件已更改，已保留现有文件，请重新选择')
        value = snapshot(home, req.get('connections') is True)
        save_archive(path, value, password, original=original, parent=parent)
        return describe(value)
    value, digest = load_archive(path, password)
    if op == 'preview':
        return dict(describe(value), digest=digest)
    require(req.get('digest') == digest, '文件在预览后已更改，请重新选择')
    old = snapshot(home, value['connections'])
    folder = store / 'Backups'
    check_path(home, folder)
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    recovery = folder / (datetime.now().strftime('Klync-before-import-%Y%m%d-%H%M%S-') + os.urandom(4).hex() + '.klyncbackup')
    save_archive(recovery, old, password)
    require(load_archive(recovery, password)[0] == old, '自动备份校验失败，已取消导入')
    cleanup_pending = install(home, old, value)
    response = {'recovery': recovery.name}
    if cleanup_pending:
        response['cleanupPending'] = True
    return response
