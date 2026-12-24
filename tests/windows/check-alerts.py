"""Never send a notification. HTTP responses and destinations exist only in memory."""
from io import BytesIO
import json
import os
from pathlib import Path
import socket
import sys
import tempfile
import unittest
from unittest.mock import patch

temp = tempfile.TemporaryDirectory()
root = Path(temp.name) / '中文 通知目录'
os.environ.update(HOME=temp.name, USERPROFILE=temp.name, KLYNC_WINDOWS_ROOT=str(root))
for key in ('KLINE_ALPACA_FILE', 'APCA_API_KEY_ID', 'APCA_API_SECRET_KEY'):
    os.environ.pop(key, None)
sys.path.insert(0, str(Path(sys.argv.pop(1)).resolve() / 'backend'))
import market_request as worker

SECRET = 'fixture-SECRET-only'
HOOK = worker.DINGTALK_PREFIX + '?access_token=fixture-token-only'
CONFIG = worker.CONFIG_DIR / 'dingtalk.json'


class AlertTests(unittest.TestCase):
    def setUp(self):
        guard = patch.object(socket.socket, 'connect', side_effect=AssertionError('offline only'))
        guard.start()
        self.addCleanup(guard.stop)
        with patch.object(worker, 'urlopen') as send:
            cfg = worker._save_dingtalk(dict(webhook=HOOK, enabled=True, secret=SECRET, keyword='本机'))
            self.assertNotIn(SECRET, str(cfg))
            self.assertNotIn('fixture-token-only', str(cfg))
            send.assert_not_called()

    def test_recipient_change_clears_old_secret_and_test_does_not_modify(self):
        before = CONFIG.read_bytes()
        with patch.object(worker, 'urlopen', return_value=BytesIO(b'{"errcode":0}')) as send:
            reply = worker._safe_request(dict(op='test_dingtalk', webhook=HOOK + '-next'))
            self.assertTrue(reply['ok'])
            self.assertEqual(send.call_args.args[0].full_url, HOOK + '-next')
            self.assertEqual(CONFIG.read_bytes(), before)
        worker._save_dingtalk(dict(webhook=HOOK + '-next'))
        self.assertFalse(worker._dingtalk_status()['hasSecret'])

    def test_disabled_or_non_official_recipients_are_never_contacted(self):
        with patch.object(worker, 'urlopen') as send:
            for bad in ('http://oapi.dingtalk.com/robot/send?access_token=abc', HOOK + '#secret',
                        HOOK.replace('send?', 'sendXYZ?'), HOOK + '&access_token=duplicate',
                        worker.DINGTALK_PREFIX, 'https://example.invalid/robot/send?access_token=xyz'):
                result = worker._safe_request(dict(op='test_dingtalk', webhook=bad))
                self.assertIn('error', result)
                CONFIG.write_text(json.dumps(dict(enabled=True, webhook=bad)), encoding='utf8')
                self.assertIn('error', worker._safe_request(dict(op='push_dingtalk')))
            worker._save_dingtalk(dict(enabled=False, webhook=HOOK))
            self.assertTrue(worker._safe_request(dict(op='push_dingtalk'))['skipped'])
            send.assert_not_called()

    def test_signed_push_and_redacted_error(self):
        for status in (0, 1, 'invalid'):
            data = json.dumps(dict(errcode=status, errmsg=SECRET)).encode()
            with patch.object(worker, 'urlopen', return_value=BytesIO(data)) as send:
                reply = worker._safe_request(dict(op='push_dingtalk', title='测试标题', text='模拟'))
                req = send.call_args.args[0]
                self.assertIn('timestamp=', req.full_url)
                self.assertIn('&sign=', req.full_url)
                self.assertEqual(req.get_method(), 'POST')
                self.assertIn('本机', req.data.decode('utf8'))
                self.assertNotIn(SECRET, str(reply))
                self.assertEqual('error' in reply, status != 0)

    def test_network_failure_does_not_leak_destination_or_retry(self):
        with patch.object(worker, 'urlopen', side_effect=TimeoutError(HOOK)) as send:
            result = worker._safe_request(dict(op='push_dingtalk'))
            self.assertIn('error', result)
            self.assertNotIn(HOOK, result['error'])
            self.assertEqual(send.call_count, 1)


if __name__ == '__main__':
    try:
        unittest.main(verbosity=2)
    finally:
        temp.cleanup()
