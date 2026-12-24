"""Synthetic daemon for framed IPC tests. No user files, sockets, or external processes."""
import json
import os
from pathlib import Path
import sys
import time


def reply(mid, op):
    print(json.dumps(dict(id=mid, res=dict(operation=op)), ensure_ascii=False), flush=True)


assert Path(os.environ['KLYNC_WINDOWS_ROOT']).name == '进程 测试'
assert not any(k in os.environ for k in ('KLINE_ALPACA_FILE', 'APCA_API_KEY_ID', 'APCA_API_SECRET_KEY'))
held = None
for row in sys.stdin:
    message = json.loads(row)
    req_id = message['id']
    op = message['req']['op']
    if message['localTransfer']:
        if op == 'preview':
            print(json.dumps(dict(id=req_id, res=dict(digest='b' * 64))))
        else:
            assert op == 'restore'
            target = Path(os.environ['KLYNC_WINDOWS_ROOT']) / 'workspace.json'
            target.write_text('{"watch":[],"restored":true}', encoding='utf-8')
            if message['req']['path'] == 'lost':
                os._exit(74)
            reply(req_id, 'missing recovery name')
        continue
    if op == 'exit':
        os._exit(2)
    if op == 'hold':
        held = req_id
    elif op == 'release':
        reply(req_id, op)
        reply(held, 'hold')
    elif op == 'malformed':
        print('bad-json')
    elif op == 'invalid':
        print(json.dumps(dict(id=req_id, wrong=True)))
    elif op == 'duplicate':
        print('{"id":%d,"id":%d,"res":{}}' % (req_id, req_id))
    elif op == 'oversize':
        print('{"id":%d,"res":{"oversize":"' % req_id + 'z'*(33*1024*1024) + '"}}')
    elif op == 'bad-utf8':
        sys.stdout.buffer.write(b'{"id":%d,"res":{"bad":"\xff"}}\n' % req_id)
    elif op == 'stderr':
        sys.stderr.write('x' * 200000)
        sys.stderr.flush()
        reply(req_id, op)
    elif op == 'unresponsive':
        reply(req_id, op)
        time.sleep(45)
    else:
        reply(req_id, op)
