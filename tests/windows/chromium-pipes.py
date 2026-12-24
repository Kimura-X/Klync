"""Windows-only CDP relay. Chromium needs synchronous inherited Win32 pipe handles."""
import msvcrt
import os
import subprocess
import sys
import threading


def relay(source, target, browser):
    try:
        while data := os.read(source, 65536):
            view = memoryview(data)
            while view:
                view = view[os.write(target, view):]
    except OSError:
        pass  # The browser or the test runner closed its end.
    finally:
        try:
            browser.wait(timeout=2)
        except subprocess.TimeoutExpired:
            browser.kill()


def run():
    msvcrt.setmode(0, os.O_BINARY)
    msvcrt.setmode(1, os.O_BINARY)
    reader, send = os.pipe()
    receive, writer = os.pipe()
    handles = [msvcrt.get_osfhandle(fd) for fd in (reader, writer)]
    startup = subprocess.STARTUPINFO()
    startup.lpAttributeList = {'handle_list': handles}
    flag = '--remote-debugging-io-pipes=' + ','.join(str(h) for h in handles)
    try:
        for handle in handles:
            os.set_handle_inheritable(handle, True)
        browser = subprocess.Popen([sys.argv[1], flag, *sys.argv[2:]], startupinfo=startup,
                                   close_fds=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
    finally:
        os.close(reader)
        os.close(writer)
    with browser:
        try:
            for pair in ((0, send), (receive, 1)):
                threading.Thread(target=relay, args=(*pair, browser), daemon=True).start()
            return browser.wait()
        finally:
            if browser.poll() is None:
                browser.kill()


if __name__ == '__main__':
    sys.exit(run())
