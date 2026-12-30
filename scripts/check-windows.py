"""Cross-compile or natively build the x64 development host and run the same isolated tests."""
import argparse
import os
from pathlib import Path
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parents[1]
RESOURCES = ROOT / 'work/windows/Host/bin/Release/net10.0-windows/win-x64/Resources'
SMOKE = ROOT / 'tests/windows/bin/Release/net10.0/Klync.Smoke.dll'
SUITES = ('assets', 'storage', 'recovery', 'pipes', 'strategies', 'research', 'overview', 'alerts', 'sources')


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--no-restore', action='store_true', help='use already restored SDK packages')
    parser.add_argument('--live', action='store_true', help='also request public SH000001 and ETH/USDT candles')
    parser.add_argument('--browser', action='store_true', help='run isolated Chromium with KLYNC_TEST_BROWSER')
    args = parser.parse_args()
    python = os.path.abspath(sys.executable)
    env = dict(os.environ, DOTNET_CLI_TELEMETRY_OPTOUT='1', DOTNET_NOLOGO='1',
               PYTHONDONTWRITEBYTECODE='1', PYTHONUTF8='1', KLYNC_PYTHON=python)
    for key in ('APCA_API_KEY_ID', 'APCA_API_SECRET_KEY', 'KLINE_ALPACA_FILE', 'KLYNC_WINDOWS_ROOT',
                'KLYNC_BACKUP_HELPER', 'PYTHONPATH', 'PYTHONHOME'):
        env.pop(key, None)

    def command(*cmd):
        subprocess.run([str(arg) for arg in cmd], cwd=ROOT, env=env, check=True)

    print('Klync Windows test host on', sys.platform, 'Python', sys.version.split()[0], flush=True)
    command('node', '-e', "require('jsdom')")
    if not args.no_restore:
        command('dotnet', 'restore', 'work/windows/Host', '--locked-mode')
        command('dotnet', 'restore', 'tests/windows')
    for project in ('work/windows/Host', 'tests/windows'):
        command('dotnet', 'build', project, '-c', 'Release', '--no-restore',
                '-p:UseSharedCompilation=false', '-p:PythonExe=' + python)
    for file in ('Klync.exe', 'WebView2Loader.dll'):
        if not (RESOURCES.parent / file).stat().st_size:
            raise SystemExit('Missing Windows build product ' + file)

    with tempfile.TemporaryDirectory(prefix='Klync-check-') as temporary:
        isolated = Path(temporary)
        for name in ('HOME', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME'):
            directory = isolated / ('独立测试 Home' if name in ('HOME', 'USERPROFILE') else name)
            directory.mkdir(exist_ok=True)
            env[name] = str(directory)
        # The tests and the native host must use the same interpreter, even on a machine
        # where python3, py, a venv and the Microsoft Store alias resolve differently.
        command('dotnet', SMOKE, RESOURCES, *(['--live'] if args.live else []))
        command('dotnet', SMOKE, RESOURCES, '--check-backups', 'tests/backup-v1/mac-v1.3.2.json')
        for suite in SUITES:
            command(python, '-I', '-B', '-X', 'utf8', f'tests/windows/check-{suite}.py', RESOURCES)
        command('node', 'work/client/check-updates-review.cjs')
        command('node', 'work/client/check-alert-panel-review.cjs')
        command('node', 'work/client/check-move-alerts-review.cjs')
        command('node', 'work/client/check-paper-layout-review.cjs')
        command('node', 'work/client/check-paper-report-review.cjs')
        command('node', 'tests/windows/check-browser.cjs')
        command('node', 'tests/windows/workbench.cjs')
        command('node', 'tests/windows/large-workspace.cjs')
        if args.browser:
            command('node', 'tests/windows/check-layout.cjs')
            command('node', 'tests/windows/theme-layout.cjs')
            command('node', 'tests/windows/check-watch-strip.cjs')
            command('node', 'tests/windows/check-axis-lines.cjs')
        command('node', 'tests/backup-v1/check.cjs')
        command(python, '-I', '-B', '-X', 'utf8', 'tests/backup-v1/check-samples.py')
    print('PASS Windows development build and isolated test suites', flush=True)


if __name__ == '__main__':
    try:
        run()
    except subprocess.CalledProcessError as error:
        raise SystemExit(error.returncode) from None
