"""Private desktop data layout. The Windows root is supplied by the native process only."""
import json
import os
import tempfile
from pathlib import Path
import stat
import re


def windows_root():
    value = os.environ.get('KLYNC_WINDOWS_ROOT')
    if not value:
        return None
    path = Path(value)
    if not path.is_absolute() or '..' in path.parts:
        raise ValueError('本机数据目录无效')
    return path


def roots(home=None):
    win = windows_root()
    if win:
        return win, win / 'config'
    home = home or Path.home()
    return home / 'Library/Application Support/KLineChart Local', home / '.config/klinechart'


def is_link(path):
    """Reject Windows junctions and other reparse points as well as symlinks, even broken ones."""
    try:
        info = path.lstat()
    except FileNotFoundError:
        return False
    return stat.S_ISLNK(info.st_mode) or bool(getattr(info, 'st_file_attributes', 0) &
                                              stat.FILE_ATTRIBUTE_REPARSE_POINT)


def check_path(base, target):
    try:
        relative = target.relative_to(base)
    except ValueError:
        raise ValueError('不允许访问数据目录之外的文件') from None
    if '..' in relative.parts:
        raise ValueError('不允许访问数据目录之外的文件')
    current = base
    for part in ('', *relative.parts):
        current /= part
        if is_link(current):
            raise ValueError('本机数据目录包含链接或重解析点，请检查文件后重试')


def check_local(target):
    win = windows_root()
    if win:
        check_path(win, target)
    else:
        check_path(target.parent, target)


def portable_name(name):
    """A single file component accepted by both default APFS and Windows volumes."""
    return (bool(name) and not name.startswith('.') and name[-1] not in ' .'
            and len(name.encode('utf-8')) <= 255 and not re.search(r'[\\/:*?"<>|\x00-\x1f]', name)
            and not re.fullmatch(r'CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9¹²³]',
                                 name.partition('.')[0].rstrip(' '), re.I))


def read_object(path):
    """Missing is an empty configuration. A damaged file must never look like one."""
    check_local(path)

    def unique(pairs):
        result = dict(pairs)
        if len(result) != len(pairs):
            raise ValueError
        return result

    def invalid(_):
        raise ValueError

    try:
        with path.open(encoding='utf-8-sig') as stream:
            value = json.load(stream, object_pairs_hook=unique, parse_constant=invalid)
        if not isinstance(value, dict):
            raise ValueError
        return value
    except FileNotFoundError:
        return {}
    except (ValueError, RecursionError):
        raise ValueError(f'本机 {path.name} 格式异常，已保留原文件，请检查或从备份恢复') from None


def write_json(path, value):
    """Commit an entire private JSON document using a unique same-directory temporary file."""
    check_local(path)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd, temp = tempfile.mkstemp(dir=path.parent, suffix='.tmp')
    try:
        with os.fdopen(fd, 'w', encoding='utf-8', newline='\n') as stream:
            json.dump(value, stream, ensure_ascii=False, indent=2, allow_nan=False)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp, path)
    finally:
        Path(temp).unlink(missing_ok=True)
