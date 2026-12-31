"""Bundle the Mac app's Python runtime from a pinned python-build-standalone release."""
from pathlib import Path
import hashlib
import lzma
import plistlib
import shutil
import subprocess
import tempfile
import zipfile


CACHE = Path(__file__).resolve().parent / 'module-cache'
RELEASE = '20260728'
ARTIFACT = f'cpython-3.13.14+{RELEASE}-aarch64-apple-darwin-pgo+lto-full.tar.zst'
URL = f'https://github.com/astral-sh/python-build-standalone/releases/download/{RELEASE}/' + ARTIFACT.replace('+', '%2B')
SHA256 = '85c6b957a86e44ec423e57b7af1b5abdffe33107bc951297a7a88eb46361d20b'


def source():
    CACHE.mkdir(exist_ok=True)
    artifact = CACHE / ARTIFACT
    with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
        path = artifact
        if not path.is_file():
            path = Path(tmp) / 'download'
            subprocess.run(['/usr/bin/curl', '-fsSL', '--proto', '=https', '--proto-redir', '=https',
                            '--max-time', '180', '-o', path, URL], check=True)
        if hashlib.sha256(path.read_bytes()).hexdigest() != SHA256:
            raise ValueError('Invalid Mac CPython artifact checksum')
        if path != artifact:
            path.replace(artifact)
    return artifact


def embed(resources):
    target = resources / 'PythonRuntime'
    target.mkdir()
    with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
        subprocess.run(['/usr/bin/tar', '-xf', source(), '-C', tmp, 'python/install/bin/python3.13',
                        'python/install/lib/python3.13', 'python/licenses'], check=True)
        root = Path(tmp) / 'python'
        shutil.copytree(root / 'licenses', resources / 'licenses/python')
        exe = root / 'install/bin/python3.13'
        subprocess.run(['/usr/bin/codesign', '--verify', '--strict', exe], check=True)

        # This build links the required extension modules into the executable. Keep the
        # pure standard library in one importable ZIP, with XZ doing the actual compression.
        lib = root / 'install/lib/python3.13'
        archive = root / 'python313.zip'
        excluded = {'site-packages', 'ensurepip', 'idlelib', 'tkinter', 'turtledemo', 'turtle.py', 'test'}
        with zipfile.ZipFile(archive, 'w') as z:
            for path in sorted(lib.rglob('*.py')):
                rel = path.relative_to(lib)
                if not excluded.intersection(rel.parts):
                    z.writestr(zipfile.ZipInfo(rel.as_posix()), path.read_bytes())

        manifest = {}
        for name, path in [('python3', exe), ('python313.zip', archive)]:
            data = path.read_bytes()
            manifest[name] = dict(size=len(data), sha256=hashlib.sha256(data).digest())
            (target / (name + '.xz')).write_bytes(lzma.compress(data))
        (target / 'manifest.plist').write_bytes(plistlib.dumps(manifest, fmt=plistlib.FMT_BINARY))
