"""Create Klync's read-only Night Market DMG without automating Finder."""
import hashlib
import os
from pathlib import Path
import subprocess as sp
import sys
import tempfile


HERE = Path(__file__).resolve().parent
CACHE = HERE.parent / 'work/client/module-cache'
WHEELS = {
    '47/bf/b1c10362a0d670ee8ae086d92c3ab795fca2a927e4ff25e7cd15224d3863/ds_store-1.3.1-py3-none-any.whl':
        'fbacbb0bd5193ab3e66e5a47fff63619f15e374ffbec8ae29744251a6c8f05b5',
    '39/a1/4136777ed6a56df83e7c748ad28892f0672cbbcdc3b3d15a57df6ba72443/mac_alias-2.2.2-py3-none-any.whl':
        '504ab8ac546f35bbd75ad014d6ad977c426660aa721f2cd3acf3dc2f664141bd',
}
ICONS = {'Klync.app': (152, 165), 'Applications': (448, 165)}
# Leave 324 pt of artwork even with Finder's optional path and status bars.
BOUNDS = '{{160, 120}, {600, 412}}'


def layout_tools():
    # Build-only, pure Python. No pip, global installation or client dependencies.
    CACHE.mkdir(exist_ok=True)
    for key, expected in WHEELS.items():
        wheel = CACHE / Path(key).name
        with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
            path = wheel
            if not path.exists():
                path = Path(tmp) / 'download'
                sp.run(['/usr/bin/curl', '-fsSL', '--proto', '=https', '--proto-redir', '=https',
                        '--max-time', '90', '-o', path, 'https://files.pythonhosted.org/packages/' + key], check=True)
            if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
                raise ValueError('Invalid DMG tool checksum: ' + wheel.name)
            if path != wheel:
                path.replace(wheel)
        sys.path.insert(0, str(wheel))


def layout(volume):
    from ds_store import DSStore
    from mac_alias import Alias
    background = volume / '.background/night.tiff'
    # statfs reports /private/var even when TMPDIR uses its /var symlink.
    alias = Alias.for_file(str(background.resolve(strict=True)))
    # Never serialize the temporary build path into the distributed Finder alias.
    alias.volume.posix_path = b'/Volumes/Klync'
    with DSStore.open(str(volume / '.DS_Store'), 'w+') as store:
        root = store['.']
        root['vSrn'] = ('long', 1)
        root['icvl'] = ('type', b'icnv')
        root['bwsp'] = dict(WindowBounds=BOUNDS, ShowStatusBar=False, ShowSidebar=False,
                            ShowToolbar=False, ShowTabView=False, ShowPathbar=False,
                            ContainerShowSidebar=False, PreviewPaneVisibility=False, SidebarWidth=0)
        root['icvp'] = dict(viewOptionsVersion=1, backgroundType=2, backgroundImageAlias=alias.to_bytes(),
                            backgroundColorRed=0.03, backgroundColorGreen=0.06, backgroundColorBlue=0.11,
                            arrangeBy='none', gridOffsetX=0.0, gridOffsetY=0.0, gridSpacing=100.0,
                            iconSize=104.0, textSize=13.0, labelOnBottom=True, showIconPreview=True,
                            showItemInfo=False, scrollPositionX=0.0, scrollPositionY=0.0)
        for name, position in ICONS.items():
            store[name]['Iloc'] = position


def verify(volume):
    from ds_store import DSStore
    from mac_alias import Alias
    if {p.name for p in volume.iterdir() if not p.name.startswith('.')} != set(ICONS):
        raise ValueError('Unexpected visible DMG contents')
    if os.readlink(volume / 'Applications') != '/Applications':
        raise ValueError('Invalid Applications link')
    sp.run(['codesign', '--verify', '--deep', '--strict', volume / 'Klync.app'], check=True)
    with DSStore.open(str(volume / '.DS_Store'), 'r') as store:
        window = store['.']['bwsp']
        view = store['.']['icvp']
        alias = Alias.from_bytes(view['backgroundImageAlias'])
        if (store['.']['icvl'][1] != b'icnv' or window['WindowBounds'] != BOUNDS or view['backgroundType'] != 2 or
                alias.volume.posix_path != '/Volumes/Klync' or alias.target.posix_path != '/.background/night.tiff' or
                not (volume / '.background/night.tiff').is_file() or
                any(tuple(store[k]['Iloc']) != point for k, point in ICONS.items())):
            raise ValueError('DMG Finder layout does not match the artwork')


def build(app, dest):
    layout_tools()
    with tempfile.TemporaryDirectory() as scratch:
        tmp = Path(scratch)
        image = tmp / 'stage.dmg'
        tool = tmp / 'draw'
        sp.run(['xcrun', 'clang', '-Os', '-fobjc-arc', '-framework', 'AppKit',
                HERE / 'dmg-background.m', '-o', tool], check=True)
        sp.run(['hdiutil', 'create', '-size', '96m', '-fs', 'HFS+', '-volname', 'Klync', image], check=True)
        volume = tmp / 'Klync'
        sp.run(['hdiutil', 'attach', '-nobrowse', '-noautoopen', '-mountpoint', volume, image], check=True)
        try:
            sp.run(['ditto', app, volume / 'Klync.app'], check=True)
            (volume / 'Applications').symlink_to('/Applications')
            (volume / '.background').mkdir()
            sp.run([tool, volume / '.background/night.tiff'], check=True)
            layout(volume)
            verify(volume)
        finally:
            sp.run(['hdiutil', 'detach', '-quiet', volume], check=True)
        sp.run(['hdiutil', 'convert', image, '-quiet', '-format', 'UDZO', '-imagekey', 'zlib-level=9',
                '-ov', '-o', dest], check=True)
        sp.run(['hdiutil', 'verify', '-quiet', dest], check=True)


if __name__ == '__main__':
    build(Path(sys.argv[1]), Path(sys.argv[2]))
