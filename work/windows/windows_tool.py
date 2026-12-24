"""Windows network adapter for two verified CLI snapshots. No external curl or user curlrc."""
from pathlib import Path
import runpy
import subprocess
import sys
from types import SimpleNamespace
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

HOSTS = {'qt.gtimg.cn', 'searchadapter.eastmoney.com', 'push2delay.eastmoney.com', 'push2.eastmoney.com',
         'datacenter.eastmoney.com', 'query1.finance.yahoo.com'}
LIMIT = 12 * 1024 * 1024


def check_url(url):
    uri = urlsplit(url)
    if uri.scheme != 'https' or uri.hostname not in HOSTS or uri.port not in (None, 443) or uri.username is not None:
        raise ValueError('Unsupported public data address')


class PublicRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch(url, timeout, *, direct, agent):
    check_url(url)
    request = Request(url, headers={'User-Agent': agent})
    opener = build_opener(ProxyHandler({}) if direct else ProxyHandler(), PublicRedirect())
    with opener.open(request, timeout=timeout) as response:
        content = response.read(LIMIT + 1)
        if len(content) > LIMIT:
            raise ValueError('Oversized quote')
        return content


def run(argv, *, capture_output, timeout, text=False):
    """Implement only the two GET argument shapes used in the vendored CLI files."""
    if not capture_output or not isinstance(argv, list) or len(argv) < 5:
        raise ValueError('Unsupported tool request')
    direct = argv[0] == '/usr/bin/curl'
    prefix = ['/usr/bin/curl', '-s', '--noproxy', '*', '-H'] if direct else ['curl', '-s', '-H']
    if argv[:-2] != prefix or not argv[-2].startswith('User-Agent: '):
        raise ValueError('Unsupported tool request')
    data = fetch(argv[-1], min(timeout, 12), direct=direct, agent=argv[-2].split(': ', 1)[1])
    # A-share data may be GBK. The original parser handles byte decoding itself.
    return subprocess.CompletedProcess(argv, 0, data.decode('utf-8') if text else data, '' if text else b'')


def execute(script, args):
    if script.name not in ('ashare_data.py', 'stock_screener.py'):
        raise ValueError('Unsupported tool')
    previous = sys.argv
    try:
        sys.argv = [str(script), *args]
        cli = runpy.run_path(str(script))
        # Bind only these functions' module globals inside the disposable child process.
        # Do not edit the verified snapshot or patch subprocess in the market daemon.
        main = cli['main']
        main.__globals__['subprocess'] = SimpleNamespace(run=run)
        return main()
    finally:
        sys.argv = previous


if __name__ == '__main__':
    path = Path(sys.argv[1])
    if path.resolve().parent != (Path.cwd() / 'tools').resolve():
        raise SystemExit(2)
    execute(path, sys.argv[2:])
