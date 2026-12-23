"""Only copied into explicitly requested local demos. No filesystem or directory browsing."""
import http.server
import os
from pathlib import Path
import selectors
import shutil
import sys
import urllib.parse


class Preview(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        path = urllib.parse.urlsplit(self.path).path
        if path not in ("/appcast.xml", "/Klync-macOS-arm64.zip"):
            return self.send_error(404)
        try:
            source = Path(__file__).with_name(path[1:]).open("rb")
        except OSError:
            return self.send_error(404)
        with source:
            self.send_response(200)
            self.send_header("Content-Type", "application/xml" if path.endswith(".xml") else "application/zip")
            self.send_header("Content-Length", str(os.fstat(source.fileno()).st_size))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            shutil.copyfileobj(source, self.wfile)

    def log_message(self, *_):
        pass


if __name__ == "__main__":
    with http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Preview) as server, selectors.DefaultSelector() as sel:
        sel.register(sys.stdin, selectors.EVENT_READ)
        sel.register(server, selectors.EVENT_READ)
        print("ready", flush=True)
        while True:
            for key, _ in sel.select():
                if key.fileobj is sys.stdin:  # Parent pipe reaches EOF, including a crash or restart.
                    sys.exit(0)
                server.handle_request()
