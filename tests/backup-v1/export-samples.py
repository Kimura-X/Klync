"""Materialize public test vectors without opening a real profile or accepting any input archive."""
import argparse
import base64
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
FIXTURE = HERE / 'mac-v1.3.2.json'


def window_vectors():
    smoke = ROOT / 'tests/windows/bin/Release/net10.0/Klync.Smoke.dll'
    resources = ROOT / 'work/windows/Host/bin/Release/net10.0-windows/win-x64/Resources'
    if not smoke.is_file() or not (resources / 'backend/market_request.py').is_file():
        raise SystemExit('请先运行 scripts/check-windows.py，或省略 --windows。')
    with tempfile.TemporaryDirectory() as t:
        env = dict(os.environ, HOME=t, USERPROFILE=t, LOCALAPPDATA=t, APPDATA=t,
                   KLYNC_PYTHON=sys.executable, DOTNET_CLI_TELEMETRY_OPTOUT='1', DOTNET_NOLOGO='1')
        for key in ('KLYNC_WINDOWS_ROOT', 'KLYNC_BACKUP_HELPER', 'KLINE_ALPACA_FILE',
                    'APCA_API_KEY_ID', 'APCA_API_SECRET_KEY', 'PYTHONPATH', 'PYTHONHOME'):
            env.pop(key, None)
        command = ['dotnet', str(smoke), str(resources), '--export-fixtures', str(FIXTURE)]
        return json.loads(subprocess.check_output(command, env=env, timeout=150))


def decode(value):
    data = base64.b64decode(value, validate=True)
    if not data.startswith(b'KLYNCB1\n') or len(data) <= 52:
        raise ValueError('无效的 v1 测试样本')
    return data


def main():
    parser = argparse.ArgumentParser(description='在新文件夹写入公开的 Klync 合成备份，仅供隔离验收。')
    parser.add_argument('--output', type=Path, help='指定尚不存在的目录，默认使用新的临时目录')
    parser.add_argument('--windows', action='store_true', help='同时生成 Windows 核心重新导出的样本')
    args = parser.parse_args()
    if args.output and (args.output.exists() or args.output.is_symlink()):
        parser.error('输出目录已存在，为避免覆盖请另选目录。')
    sample = json.loads(FIXTURE.read_text(encoding='utf-8'))
    standard = decode(sample['standard'])
    files = {'01-Mac-常规': standard, '02-Mac-含连接': decode(sample['connections']),
             '03-损坏样本-应拒绝': standard[:-1] + bytes([standard[-1] ^ 1])}
    if args.windows:
        generated = window_vectors()
        files.update({'04-Windows-常规': decode(generated['standard']),
                      '05-Windows-含连接': decode(generated['connections'])})
    notes = [
        'Klync v1 双向验收样本，仅含虚构数据',
        '',
        '仅使用全新的隔离测试配置。禁止导入日常使用的工作区。',
        'Windows 启动时加 --test-profile "中文 验收01"，确认标题栏含“测试”。',
        'Mac 端请使用隔离测试用户或仓库回归命令，勿在本人日常客户端中打开。',
        '公开测试密码仅用于这些文件，请勿用于私人备份。',
        sample['testPassword'],
        '',
        '01 和 02 来自原版 Mac v1.3.2 测试向量。01 保留目标机连接配置，02 包含无效的测试密钥。',
        '03 只更改了认证标签的最后一个字节。正确行为为拒绝导入，保留现有数据。',
        '正常预览应显示 2 个自选、1 项持仓、1 条提醒、1 笔模拟成交、1 个脚本和 1 份研报。',
        '确认前先取消一次。确认恢复后检查中文分组、上证指数、隐私模式和已停用的脚本。',
        '用同一测试密码导入 Backups 中对应的自动备份，应回到替换前的测试工作区。',
    ]
    if args.windows:
        notes.extend(['', '04 和 05 由 Windows 核心从 01 和 02 导入后导出，增加了指标模板和市场总览布局。',
                      '在 Mac 隔离环境分别验证两种范围。生成时随机加密，每次的文件内容不同。'])
    if args.output is None:
        dest = Path(tempfile.mkdtemp(prefix='Klync-Test-'))
    else:
        dest = args.output.absolute()
        dest.mkdir(mode=0o700, exist_ok=False)
    for name, data in files.items():
        with (dest / (name + '.klyncbackup')).open('xb') as output:
            output.write(data)
    with (dest / '验收说明.txt').open('x', encoding='utf-8-sig') as output:
        output.write('\n'.join(notes) + '\n')
    print(dest)


if __name__ == '__main__':
    main()
