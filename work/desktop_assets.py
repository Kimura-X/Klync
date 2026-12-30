"""Files shared by the native macOS and Windows clients. Build time only."""
from pathlib import Path
import json
import shutil

WORK = Path(__file__).resolve().parent
CLIENT = WORK / 'client'
MARKET = WORK / 'market'
UI = CLIENT / 'ui'
BACKEND = ('market_request.py', 'market_overview.py', 'market_calendar.py', 'market_macro.py',
           'calendar_schedule.csv', 'ai_research.py', 'strategy_engine.py', 'paper.py',
           'paper_markets.py', 'local_backup.py', 'local_paths.py')
SCRIPTS = ('focus.js', 'watch-groups.js', 'theme-engine.js', 'features.js', 'move-alerts.js', 'theme-workshop.js', 'quote-copy.js', 'overview.js', 'hub-layout.js',
           'ai-panel.js', 'paper-practice.js', 'paper-margin.js', 'paper-layout.js', 'paper.js', 'release-notes.js', 'guidance.js', 'app.js')
STYLES = ('style.css', 'paper.css', 'guidance.css', 'themes.css', 'workshop.css')
ICONS = ('dark', 'dark-green', 'dark-red', 'light', 'light-green', 'light-red')


def icon_file(name):
    return CLIENT / ('AppIcon' + ('' if name == 'dark' else '-' + name) + '.icns')


def copy_resources(target, *, translate=None):
    """Copy only shipped assets. Native hosts own the HTML, tray origin, bridge and CSP."""
    web, backend, licenses = (target / name for name in ('web', 'backend', 'licenses'))
    for folder in (backend, web, licenses):
        folder.mkdir(parents=True, exist_ok=True)
    # Ship an offline data snapshot, outside both origins. No community code is bundled.
    shutil.copyfile(CLIENT / 'theme-catalog.json', target / 'theme-catalog.json')
    for name in BACKEND:
        shutil.copyfile(CLIENT / name, backend / name)
    shutil.copyfile(MARKET / 'feeds.py', backend / 'feeds.py')
    shutil.copyfile(MARKET / 'vendor/klinecharts.min.js', web / 'chart.js')
    for name in STYLES:
        shutil.copyfile(UI / name, web / name)
    for name in SCRIPTS:
        if translate is None:
            shutil.copyfile(UI / name, web / name)
        else:
            (web / name).write_text(translate((UI / name).read_text(encoding='utf-8')), encoding='utf-8')
    for name in ('LICENSE', 'NOTICE'):
        shutil.copyfile(MARKET / 'vendor' / name, licenses / name)
    shutil.copyfile(WORK.parent / 'upstream/licenses/LICENSE-lightweight-charts', licenses / 'LICENSE-lightweight-charts')
    shutil.copyfile(WORK.parent / 'LICENSE', licenses / 'Klync-LICENSE')

    # Local plugin overrides, caches and user files are never build inputs.
    plugin = CLIENT / 'ai_berkshire'
    files = json.loads((plugin / 'manifest.json').read_text(encoding='utf-8'))['files']
    for rel in ['manifest.json', *files]:
        source = plugin / rel
        if Path(rel).anchor or '..' in Path(rel).parts or not source.resolve().is_relative_to(plugin):
            raise ValueError('Invalid plugin asset')
        dest = target / 'ai_berkshire' / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, dest)
