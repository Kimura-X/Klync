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
import subprocess
import tempfile
import unicodedata
from contextlib import ExitStack, closing
from datetime import datetime, timezone
from pathlib import Path

import paper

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


def crypt(op, password, header, data):
    key = hashlib.pbkdf2_hmac('sha256', password.encode('utf-8'), header[8:], 600000, dklen=32)
    result = subprocess.run([str(CRYPTO), op], input=key + header + data, stdout=subprocess.PIPE,
                            stderr=subprocess.DEVNULL, timeout=60)
    require(result.returncode == 0 and result.stdout,
            '密码错误或备份已损坏' if op == 'open' else '加密失败，未写入备份')
    return result.stdout


def read_bytes(path, limit=MAX_BYTES):
    require(not path.is_symlink() and path.is_file(), '仅支持本机普通文件，请检查文件或链接')
    require(path.stat().st_size <= limit, '数据超过 128 MB 上限，未更改本机数据')
    with path.open('rb') as f:
        result = f.read(limit + 1)
    require(len(result) <= limit, '文件过大')
    return result


def write_file(path, data):
    with os.fdopen(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), 'wb') as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())


TARGET_CHANGED = '导出期间目标文件已更改，已保留现有文件，请重新选择'


def archive_state(path):
    try:
        info = path.lstat()
    except FileNotFoundError:
        return None
    require(stat.S_ISREG(info.st_mode), '备份目标不是普通文件，请重新选择')
    require(info.st_size <= MAX_BYTES, '无法核对过大的备份目标，请重新选择')

    def identity(s):
        return s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns

    # Equal-size writes may preserve the modification time. Stream the digest
    # without trusting a replaced path or reading a symlink.
    digest = hashlib.sha256()
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as stream:
        require(identity(os.fstat(stream.fileno())) == identity(info), TARGET_CHANGED)
        for block in iter(lambda: stream.read(256 * 1024), b''):
            digest.update(block)
        require(identity(os.fstat(stream.fileno())) == identity(info) == identity(path.lstat()), TARGET_CHANGED)
    return identity(info) + (digest.hexdigest(),)


def publish_new(staged, path):
    # macOS renamex_np(RENAME_EXCL) publishes atomically without clobbering
    # a file created between our last check and the rename, even on USB volumes.
    import ctypes
    rename = ctypes.CDLL(None, use_errno=True).renamex_np
    rename.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint]
    rename.restype = ctypes.c_int
    if rename(os.fsencode(staged), os.fsencode(path), 0x00000004):
        code = ctypes.get_errno()
        require(code != errno.EEXIST, TARGET_CHANGED)
        raise OSError(code, os.strerror(code))


def save_archive(path, value, password, *, original=None):
    plain = encode(value)
    require(len(plain) <= MAX_BYTES - 52, '数据超过 128 MB，无法完成备份')
    header = MAGIC + os.urandom(16)
    sealed = header + crypt('seal', password, header, plain)
    require(len(sealed) == len(plain) + 52, '加密失败，未写入备份')
    with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
        staged = Path(tmp) / 'backup'
        write_file(staged, sealed)
        require(archive_state(path) == original, TARGET_CHANGED)
        if original is None:
            publish_new(staged, path)
        else:
            os.replace(staged, path)


def load_archive(path, password):
    data = read_bytes(path)
    require(data.startswith(MAGIC) and len(data) > 52, '文件类型或版本不受支持，请选择 Klync 备份')
    raw = crypt('open', password, data[:24], data[24:])
    try:
        value = json.loads(raw.decode('utf-8'))
        validate(value)
        encode(value)  # reject NaN, infinities and invalid Unicode before writing anything
    except BackupError:
        raise
    except (ValueError, TypeError, RecursionError, OverflowError, sqlite3.Error) as exc:
        raise BackupError('备份内容不完整或格式无效') from exc
    return value, hashlib.sha256(data).hexdigest()


def roots(home):
    return home / 'Library/Application Support/KLineChart Local', home / '.config/klinechart'


def is_config(name, connections):
    return name in BASIC or (connections and (name in CONNECTIONS or
           re.fullmatch(r'paper-[^/\\:\x00-\x1f]+[.]json', name)))


def report_name(name):
    parts = name.split('/')
    return (1 <= len(parts) <= 8 and name.endswith('.md') and
            all(p and not p.startswith('.') and len(p.encode()) <= 255 and
                not re.search(r'[\\:\x00-\x1f]', p) for p in parts))


def check_path(root, path):
    current = root
    for component in path.relative_to(root).parts:
        current = current / component
        require(not current.is_symlink(), '数据目录包含符号链接，请先检查本机文件')


def managed_paths(home, connections):
    store, config = roots(home)
    for root in (config, store, store / 'Paper', store / 'ai-reports'):
        check_path(home, root)
    configs = {p.name: p for p in config.iterdir() if is_config(p.name, connections)} if config.is_dir() else {}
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
                int.from_bytes(index[:4], 'little') == 3007000, LEDGER_BUSY)
    return wal, shm, journal, prior


def ledger_rows(db):
    require(db.execute('PRAGMA quick_check').fetchone() == ('ok',), '模拟账本校验失败')
    rows = {name: [list(row) for row in db.execute('SELECT * FROM ' + name)] for name in TABLES}
    rows['sequence'] = db.execute("SELECT coalesce(max(seq),0) FROM sqlite_sequence WHERE name='orders'").fetchone()[0]
    return rows


def read_ledger(path):
    # A single read transaction gives all tables the same snapshot, including WAL data.
    ledger_files(path)
    with closing(sqlite3.connect(path.as_uri() + '?mode=ro', uri=True, timeout=4)) as db:
        db.execute('BEGIN')
        return ledger_rows(db)


def prepare_ledger_replacement(home, path, previous):
    """Only called after verifying the encrypted recovery copy and staging all new files."""
    check_path(home, path)
    wal, shm, journal, prior = ledger_files(path)
    require(path.exists() == (previous is not None), LEDGER_CHANGED)
    require(not journal.exists(), LEDGER_BUSY)
    if previous is None:
        require(not wal.exists() and not shm.exists(), LEDGER_BUSY)
        return
    original = path.stat()
    try:
        # A WAL reader can coexist with BEGIN EXCLUSIVE unless exclusive locking
        # is requested before the first read. Also catches a reserved rollback lock.
        with closing(sqlite3.connect(path.as_uri() + '?mode=rw', uri=True, timeout=0)) as db:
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
    for table in TABLES:
        columns = list(db.execute('PRAGMA table_info(' + table + ')'))
        rows = ledger[table]
        require(isinstance(rows, list))
        for row in rows:
            require(isinstance(row, list) and len(row) == len(columns))
            for column, cell in zip(columns, row):
                require(cell is None or type(cell) is (int if column[2] == 'INTEGER' else str))
                if column[1] == 'ccy':
                    require(cell in paper.CURRENCIES)
        placeholders = ','.join('?' for _ in columns)
        db.executemany('INSERT INTO ' + table + ' VALUES (' + placeholders + ')', rows)
    seq = ledger['sequence']
    require(type(seq) is int and seq >= db.execute('SELECT coalesce(max(id),0) FROM orders').fetchone()[0])
    db.execute("DELETE FROM sqlite_sequence WHERE name='orders'")
    db.execute("INSERT INTO sqlite_sequence(name,seq) VALUES ('orders',?)", (seq,))
    db.commit()
    require(db.execute('PRAGMA integrity_check').fetchone() == ('ok',), '模拟账本校验失败')


def validate(value):
    require(isinstance(value, dict) and value.get('format') == 'Klync' and
            type(value.get('version')) is int and value['version'] == 1, '不支持此备份版本，请检查 Klync 版本')
    require(set(value) == {'format', 'version', 'created', 'connections', 'workspace', 'configs', 'reports', 'ledger'})
    require(type(value['connections']) is bool and isinstance(value['created'], str))
    require(datetime.fromisoformat(value['created']).tzinfo is not None)
    w = value['workspace']
    require(isinstance(w, dict) and isinstance(w.get('watch'), list))
    for key in ('appearance', 'indicators', 'drawings', 'positions', 'pen', 'indicatorPrefs', 'collapsedGroups'):
        require(isinstance(w.get(key, {}), dict))
    for key in ('watchGroups', 'alerts', 'alertHistory', 'indicatorTemplates', 'tabs', 'watch'):
        require(isinstance(w.get(key, []), list) and all(isinstance(item, dict) for item in w.get(key, [])))
    for item in w['watch']:
        require(all(isinstance(item.get(k), str) and item[k] for k in ('source', 'symbol')))
    for group in w.get('watchGroups', []):
        require(isinstance(group.get('members'), list) and isinstance(group.get('name'), str))
    for tab in w.get('tabs', []):
        require(isinstance(tab.get('panes'), list) and tab['panes'] and all(isinstance(p, dict) for p in tab['panes']))
    configs, reports = value['configs'], value['reports']
    require(isinstance(configs, dict) and isinstance(reports, dict) and len(configs) + len(reports) <= MAX_FILES)
    for mapping in (configs, reports):
        require(len({unicodedata.normalize('NFC', k).casefold() for k in mapping}) == len(mapping))
    for name, cfg in configs.items():
        require(is_config(name, value['connections']) and isinstance(cfg, dict))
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


def snapshot(home, connections):
    store, _ = roots(home)
    configs, reports = managed_paths(home, connections)
    workspace = store / 'workspace.json'
    ledger = store / 'Paper/ledger.sqlite3'
    files = [workspace, ledger, *configs.values(), *reports.values()]
    for p in files:
        check_path(home, p)
        require(not p.exists() or stat.S_ISREG(p.stat().st_mode), '本机数据文件类型异常')
    require(sum(p.stat().st_size for p in files if p.exists()) <= MAX_BYTES, '数据超过 128 MB，无法完成备份')
    value = {
        'format': 'Klync', 'version': 1, 'created': datetime.now(timezone.utc).isoformat(timespec='seconds'),
        'connections': connections,
        'workspace': json.loads(read_bytes(workspace)) if workspace.exists() else {'watch': []},
        'configs': {k: json.loads(read_bytes(p)) for k, p in configs.items()},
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


def install(home, old, new):
    store, config = roots(home)
    ledger = store / 'Paper/ledger.sqlite3'
    # Build the replacement files on the same volumes before moving any original.
    # Only named, managed files participate. No recursive removal of user folders.
    with ExitStack() as temps:
        stage = {}
        for root in (store, config):
            root.mkdir(mode=0o700, parents=True, exist_ok=True)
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
                    with closing(sqlite3.connect(staged)) as db:
                        rebuild_ledger(db, data)
                else:
                    write_file(staged, data)
            changes.append((target, staged, data is not None))
        def replacements(section):
            # Remove obsolete names first. A renamed file may differ only by
            # case or Unicode normalization on the destination volume.
            return sorted(old[section].keys() - new[section].keys()) + sorted(new[section])
        # Replace the ledger first, immediately after the final exclusive check.
        prepare(store, 'Paper/ledger.sqlite3', new['ledger'])
        for name in replacements('configs'):
            prepare(config, name, encode(new['configs'][name]) if name in new['configs'] else None)
        for rel in replacements('reports'):
            prepare(store, 'ai-reports/' + rel, new['reports'][rel].encode() if rel in new['reports'] else None)
        # Restored scripts must be reviewed and explicitly enabled by the user.
        workspace = dict(new['workspace'])
        if 'activeScripts' in workspace:
            workspace['activeScripts'] = []
        prepare(store, 'workspace.json', encode(workspace))
        prepare_ledger_replacement(home, ledger, old['ledger'])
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


def transfer(req, home):
    op, password, path = req['op'], req.get('password'), Path(req['path'])
    require(op in ('export_target', 'export', 'preview', 'restore') and path.is_absolute())
    if op != 'export_target':
        require(isinstance(password, str) and 8 <= len(password.strip()) and len(password.encode()) <= 1024,
                '请使用至少 8 个字符的备份密码')
    require(path.suffix.lower() == '.klyncbackup' and not path.is_symlink(), '请选择 .klyncbackup 备份文件')
    store, config = roots(home)
    if op in ('export_target', 'export'):
        require((store / 'workspace.json').is_file(), '请先保存工作区再导出')
        require(not any(root.resolve() in path.resolve().parents for root in (config, store / 'Paper', store / 'ai-reports')),
                '请将备份保存在工作数据目录之外')
        parent = path.parent.stat()
        original = archive_state(path)
        token = hashlib.sha256(encode([str(path), parent.st_dev, parent.st_ino, original])).hexdigest()
        if op == 'export_target':
            return dict(targetState=token, targetExists=original is not None)
        require(req.get('targetState') == token, TARGET_CHANGED)
        value = snapshot(home, req.get('connections') is True)
        save_archive(path, value, password, original=original)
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
    install(home, old, value)
    return {'recovery': recovery.name}
