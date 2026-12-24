"""Run real research tasks, bundled non-network tools and plugin updates on synthetic inputs only."""
import hashlib
import io
import json
import os
from pathlib import Path
import socket
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
from unittest.mock import patch

temp = tempfile.TemporaryDirectory()
root = Path(temp.name) / '投研 工作区'
os.environ.update(HOME=temp.name, USERPROFILE=temp.name, KLYNC_WINDOWS_ROOT=str(root))
for var in ('APCA_API_KEY_ID', 'APCA_API_SECRET_KEY', 'KLINE_ALPACA_FILE'):
    os.environ.pop(var, None)
sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixture_links import make_link
sys.path.insert(0, str(Path(sys.argv.pop(1)).resolve() / 'backend'))
import market_request as worker
ai = worker.ai_research
SECRET = 'fake-placeholder-for-fixture'
CONTENT = '合成的中文测试研报，用于验证本地归档。\n' * 6


def wait_until(condition):
    limit = time.monotonic() + 5
    while not condition():
        if time.monotonic() > limit:
            raise AssertionError('task did not finish')
        time.sleep(.01)


def stream(*args, **kwargs):
    delta = {'choices': [{'delta': {'content': CONTENT}}]}
    return io.BytesIO(b'data: ' + json.dumps(delta).encode() + b'\n\ndata: [DONE]\n')


class ResearchTests(unittest.TestCase):
    def setUp(self):
        for name in ('getaddrinfo', 'socket.connect'):
            blocker = patch('socket.' + name, side_effect=AssertionError('offline test'))
            blocker.start()
            self.addCleanup(blocker.stop)
        self.config = ai.save_ai_config(dict(provider='custom', protocol='openai_compat',
            baseUrl='https://fixture.invalid/v1', apiKey=SECRET, fastModel='fixture', deepModel='fixture'))

    def test_bundled_resources_and_offline_tool(self):
        status = ai.get_plugin_status()
        self.assertEqual((status['source'], status['skillsCount'], status['toolsCount']), ('bundled', 23, 14))
        self.assertNotIn(SECRET, str(status))
        self.assertNotIn(SECRET, str(self.config))
        self.assertIn('14.00', ai.run_tool({'tool': 'financial_rigor', 'cmd': 'calc', 'expr': '2+3*4'})['output'])
        self.assertRaises(ValueError, ai.run_tool, {'tool': 'paper_confirm'})
        self.assertIn('error', worker._safe_request({'op': 'ai_run_tool', 'tool': 'unknown'}))

    def test_terminal_value_and_quote_library_are_offline(self):
        matrix = ai.run_tool({'tool': 'terminal_value', 'roic': .2, 'r': .09, 'g': .03})['result']
        self.assertEqual(matrix['exitPe'], 14.2)
        self.assertTrue(matrix['matrix'] and matrix['raw'])
        for master in ('buffett', 'munger', 'duan', 'lilu'):
            quotes = ai.run_tool({'tool': 'master_quotes', 'master': master, 'limit': 2})['output']
            self.assertIn(ai._MASTER_NAMES[master], quotes)
            self.assertEqual(quotes.count('出处：'), 2)

    def test_twstock_traditional_chinese_search_from_verified_snapshot(self):
        import contextlib
        import runpy
        import shutil
        with tempfile.TemporaryDirectory() as temp:
            script = Path(temp) / 'tools/twstock_data.py'
            script.parent.mkdir()
            shutil.copyfile(ai._bundled_dir() / 'tools/twstock_data.py', script)
            module = runpy.run_path(str(script))
            output = io.StringIO()
            packet = {'status': 200, 'data': [{'stock_id': '9999', 'stock_name': '測試股份', 'type': 'twse'}]}
            with patch.dict(os.environ, {'FINMIND_TOKEN': ''}), contextlib.redirect_stdout(output), \
                    patch.object(ai.urllib.request, 'urlopen', return_value=io.BytesIO(json.dumps(packet).encode())) as http:
                module['cmd_search']('測試')
            self.assertIn('測試股份', output.getvalue())
            self.assertIn('9999', output.getvalue())
            self.assertNotIn('token=', http.call_args.args[0].full_url)
        with patch.object(ai, '_run_py_tool', return_value='ok') as run:
            ai.run_tool({'tool': 'twstock_data', 'cmd': 'search', 'symbol': '測試'})
            run.assert_called_once_with('twstock_data', ['search', '測試'])

    def test_fundamentals_news_and_partial_failure(self):
        def answer(request, timeout):
            url = request.full_url
            if 'lt.morningstar.com/' in url:
                body = {'rows': [{'TenforeId': 'X.TEST', 'Name': '示例', 'ClosePrice': 100, 'FairValueEstimate': 125}]}
            elif 'emweb.securities.' in url:
                body = {'jyps': [{'BUSINESS_REVIEW': '合成内容', 'REPORT_DATE': '2026-10-31'}]}
            elif 'np-anotice-stock.' in url:
                raise TimeoutError('fixture')
            else:
                self.assertTrue('news.google.com' in url or 'www.bing.com' in url)
                return io.BytesIO(b'<rss><channel><item><title>Sample headline</title></item></channel></rss>')
            return io.BytesIO(json.dumps(body).encode())
        with patch.object(ai.urllib.request, 'urlopen', side_effect=answer), patch.object(ai, '_MS_CACHE', {'data': []}):
            value = ai.run_tool({'tool': 'morningstar_fair_value', 'query': 'TEST'})['items'][0]
            self.assertEqual((value['symbol'], value['upsidePct']), ('TEST', 25))
            self.assertIn('合成内容', ai.run_tool({'tool': 'ashare_filings', 'symbol': '600111'})['output'])
            self.assertEqual(ai.run_tool({'tool': 'web_search', 'query': 'test'})['output'].count('Sample headline'), 1)

    def test_windows_search_runs_unmodified_plugin_with_offline_http(self):
        import contextlib
        import windows_tool
        import shutil
        source = ai._bundled_dir() / 'tools/ashare_data.py'
        with tempfile.TemporaryDirectory() as temp:
            script = Path(temp) / 'tools/ashare_data.py'
            script.parent.mkdir()
            shutil.copyfile(source, script)
            output = io.StringIO()
            fixtures = json.dumps({'QuotationCodeTable': {'Data': [
                {'Code': '600111', 'Name': '示例股份', 'MktNum': '1'}]}}).encode()
            with patch.object(windows_tool, 'fetch', return_value=fixtures) as request, \
                    contextlib.redirect_stdout(output), patch.object(ai.subprocess, 'run') as start:
                windows_tool.execute(script, ['search', '示例'])
                start.assert_not_called()
            self.assertIn('600111 示例股份', output.getvalue())
            self.assertIn('https://searchadapter.eastmoney.com/', request.call_args.args[0])
            self.assertTrue(request.call_args.kwargs['direct'])
            self.assertEqual(source.read_bytes(), script.read_bytes())
        with patch.object(ai.subprocess, 'run') as start:
            start.return_value = ai.subprocess.CompletedProcess([], 0, 'result', '')
            self.assertEqual(ai._run_py_tool('ashare_data', ['quote', '600111']), 'result')
            self.assertTrue(any(str(arg).endswith('windows_tool.py') for arg in start.call_args.args[0]))
            self.assertEqual(start.call_args.kwargs['env']['USERPROFILE'], start.call_args.kwargs['cwd'])
        with patch.object(ai.subprocess, 'run') as start:
            start.return_value = ai.subprocess.CompletedProcess([], 1, 'partial', SECRET)
            with self.assertRaises(ai.FeedError) as err:
                ai._run_py_tool('ashare_data', ['quote', '600111'])
            self.assertNotIn(SECRET, str(err.exception))

    def test_original_quote_and_screener_cli_with_gbk_and_json(self):
        import contextlib
        import windows_tool
        import shutil
        fields = ['1'] * 53
        fields[1:4] = ['示例股份', '600111', '10.23']
        quote = ('v_sh600111="' + '~'.join(fields) + '";').encode('gbk')
        for tool, args, packets, match in [
                ('ashare_data', ['quote', '600111'], [quote, b'{"data":{"f174":21,"f175":8}}'], '示例股份'),
                ('stock_screener', ['TEST'], [b'{"chart":{"result":[]}}'], '扫描范围：1 个标的')]:
            with self.subTest(tool=tool), tempfile.TemporaryDirectory() as temp:
                source = ai._bundled_dir() / ('tools/' + tool + '.py')
                script = Path(temp) / 'tools' / source.name
                script.parent.mkdir()
                shutil.copyfile(source, script)
                output = io.StringIO()
                with patch.object(windows_tool, 'fetch', side_effect=packets) as fetch, \
                        contextlib.redirect_stdout(output), patch.object(ai.subprocess, 'run') as start:
                    windows_tool.execute(script, args)
                    start.assert_not_called()
                self.assertEqual(fetch.call_count, len(packets))
                self.assertIn(match, output.getvalue())

    def test_report_audit_does_not_disclose_temporary_directory(self):
        report = ai.run_tool(dict(tool='report_audit', markdown='测试研报：收入 500 万元，同比增长 2%。'))
        self.assertIn('报告数据抽检清单', report['output'])
        self.assertNotIn(tempfile.gettempdir(), report['output'])

    def test_screening_text_and_ashare_bytes_stay_distinct(self):
        import windows_tool
        with patch.object(windows_tool, 'fetch', return_value='编码'.encode()) as request:
            common = dict(capture_output=True, timeout=15)
            a = windows_tool.run(['/usr/bin/curl', '-s', '--noproxy', '*', '-H',
                                  'User-Agent: test', 'https://qt.gtimg.cn/q=sh600111'], **common)
            self.assertEqual(a.stdout, '编码'.encode())
            b = windows_tool.run(['curl', '-s', '-H', 'User-Agent: test',
                                  'https://query1.finance.yahoo.com/v8/finance/chart/TEST'], text=True, **common)
            self.assertEqual(b.stdout, '编码')
            self.assertFalse(request.call_args.kwargs['direct'])
        for url in ['http://qt.gtimg.cn/', 'file:///test', 'https://example.invalid/']:
            with self.assertRaises(ValueError):
                windows_tool.fetch(url, 1, direct=False, agent='fixture')

    def test_credentials_do_not_return_in_network_errors(self):
        for op in ('ai_list_models', 'ai_test_config'):
            err = urllib.error.HTTPError('https://fixture.invalid', 401, SECRET, {}, io.BytesIO(SECRET.encode()))
            with patch.object(ai.urllib.request, 'urlopen', side_effect=err):
                result = worker._safe_request({'op': op})
                self.assertIn('401', result['error'])
                self.assertNotIn(SECRET, result['error'])

    def test_config_keeps_damaged_original_and_rejects_embedded_credentials(self):
        for url in ('https://user:pass@example.invalid/v1', 'https://example.invalid/v1?api_key=secret',
                    'https://example.invalid/v1#secret', 'http://example.invalid/v1'):
            with self.assertRaises(ValueError):
                ai.save_ai_config({'baseUrl': url})
        before = ai.AI_CONFIG_PATH.read_bytes()
        self.addCleanup(ai.AI_CONFIG_PATH.write_bytes, before)
        for damaged in (b'{"apiKey":', b'[]', b'{"apiKey":"a","apiKey":"b"}'):
            ai.AI_CONFIG_PATH.write_bytes(damaged)
            with self.assertRaises(ValueError):
                ai.save_ai_config({'defaultSkill': 'investment-team'})
            self.assertEqual(ai.AI_CONFIG_PATH.read_bytes(), damaged)

    def test_malformed_model_list_and_echoed_token_are_not_choices(self):
        bad = [{'data': 'incorrect'}, {'data': {'fake': 'model'}}, {'data': [{'id': ['fake']}]},
               {'data': [{'id': SECRET}, {'id': 'bad\nline'}]}, {'data': [{'name': 'a' * 600}]}]
        for response in bad:
            with self.subTest(response_type=type(response['data']).__name__), \
                    patch.object(ai.urllib.request, 'urlopen', return_value=io.BytesIO(json.dumps(response).encode())):
                result = worker._safe_request({'op': 'ai_list_models'})
                self.assertIn('error', result)
                self.assertNotIn(SECRET, str(result))

    def test_bounded_model_listing_and_public_valuation_inputs(self):
        class Large(io.BytesIO):
            requested = None

            def read(self, n=-1):
                self.requested = n
                return b' ' * n if n > 0 else b'{"data":["fake"]}'

        stream = Large()
        with patch.object(ai.urllib.request, 'urlopen', return_value=stream):
            result = worker._safe_request({'op': 'ai_list_models'})
            self.assertIn('error', result)
            self.assertIn('过大', result['error'])
            self.assertGreater(stream.requested, 0)
            self.assertLessEqual(stream.requested, 8 * 1024 * 1024 + 1)
        body = {'rows': [None, {}, {'TenforeId': 'X.BAD', 'ClosePrice': 'nan', 'FairValueEstimate': 'invalid'},
                         {'TenforeId': 'X.GOOD', 'ClosePrice': 10, 'FairValueEstimate': 12}]}
        with patch.object(ai.urllib.request, 'urlopen', return_value=io.BytesIO(json.dumps(body).encode())), \
                patch.object(ai, '_MS_CACHE', {'data': []}):
            self.assertEqual(ai.run_tool({'tool': 'morningstar_fair_value'})['items'][0]['symbol'], 'GOOD')

    def test_protocol_shapes_authenticated_once_and_tools_disabled(self):
        cases = [
            ('openai_compat', 'Authorization', '/chat/completions', {'data': [{'id': 'fixture'}]},
             {'choices': [{'delta': {'content': 'OK'}}]}),
            ('anthropic', 'X-api-key', '/messages', {'data': [{'id': 'fixture'}]},
             {'type': 'content_block_delta', 'delta': {'type': 'text_delta', 'text': 'OK'}}),
            ('gemini', 'X-goog-api-key', '/models/fixture:streamGenerateContent?alt=sse',
             {'models': [{'name': 'models/fixture'}, {'name': 'other', 'supportedGenerationMethods': ['embedContent']}]},
             {'candidates': [{'content': {'parts': [{'text': 'OK'}]}}]})]
        for proto, header, suffix, models, event in cases:
            base = 'https://fixture.invalid/v1'
            form = dict(provider='custom', baseUrl=base, protocol=proto, apiKey=SECRET, fastModel='fixture')
            responses = [io.BytesIO(json.dumps(models).encode()),
                         io.BytesIO(b'data: ' + json.dumps(event).encode() + b'\n\n')]
            with self.subTest(proto=proto), patch.object(ai.urllib.request, 'urlopen', side_effect=responses) as opener:
                self.assertEqual(ai.list_ai_models(form)['models'], ['fixture'])
                self.assertEqual(ai.test_ai_config(form)['reply'], 'OK')
                listing, ping = [c.args[0] for c in opener.call_args_list]
                self.assertEqual(listing.full_url, base + '/models')
                self.assertEqual(ping.full_url, base + suffix)
                self.assertNotIn('tools', json.loads(ping.data))
                for request in (listing, ping):
                    self.assertNotIn(SECRET, request.full_url)
                    self.assertNotIn(header, request.headers)
                    self.assertIn(SECRET, request.get_header(header) or '')

    def test_empty_stream_provider_error_and_unsolicited_tools_are_not_a_success(self):
        tool = {'index': 0, 'id': 'abc', 'function': {'name': 'financial_rigor', 'arguments': '{}'}}
        for data in [b'', b'data: [DONE]\n', b'data: invalid\n', b'data: {"error":{"message":"' + SECRET.encode() + b'"}}\n',
                     b'data: ' + json.dumps({'choices': [{'delta': {'tool_calls': [tool]}}]}).encode() + b'\n']:
            with self.subTest(response=data[:10]), patch.object(ai.urllib.request, 'urlopen', return_value=io.BytesIO(data)), \
                 patch.object(ai, '_dispatch_llm_tool', return_value='disabled') as dispatcher:
                reply = worker._safe_request({'op': 'ai_test_config'})
                self.assertIn('error', reply)
                self.assertNotIn(SECRET, str(reply))
                dispatcher.assert_not_called()

    def test_partial_provider_error_does_not_become_archived_research(self):
        delta = {'choices': [{'delta': {'content': CONTENT}}]}
        error = {'type': 'error', 'error': {'message': SECRET}}
        partial = b''.join(b'data: ' + json.dumps(event).encode() + b'\n\n' for event in [delta, error])
        for data in [partial, b'data: [DONE]\n']:
            with self.subTest(n=len(data)), \
                 patch.object(ai, 'pack_context', return_value={'symbol': 'TEST', 'name': '示例', 'markdown': 'test'}), \
                 patch.object(ai.urllib.request, 'urlopen', return_value=io.BytesIO(data)), \
                 patch.object(ai, '_save_report') as archive:
                job = ai.start_ai_task(dict(skill='financial-data'))
                wait_until(lambda: not ai.has_active_research())
                result = ai.poll_ai_task(job)
                self.assertEqual(result['status'], 'error')
                self.assertNotIn(SECRET, str(result))
                archive.assert_not_called()

    def test_api_errors_on_successful_status_do_not_return_partial_text(self):
        prefixes = {
            'anthropic': {'type': 'content_block_delta', 'delta': {'type': 'text_delta', 'text': '部分'}},
            'gemini': {'candidates': [{'content': {'parts': [{'text': '部分'}]}}]},
            'openai_compat': {'choices': [{'delta': {'content': '部分'}}]}}
        for proto, prefix in prefixes.items():
            data = b'data: ' + json.dumps(prefix).encode() + b'\n\ndata: {"error":{"message":"TEST"}}\n'
            with self.subTest(proto=proto), patch.object(ai.urllib.request, 'urlopen', return_value=io.BytesIO(data)):
                result = worker._safe_request(dict(op='ai_test_config', protocol=proto, apiKey=SECRET))
                self.assertIn('error', result)
                self.assertNotIn('TEST', result['error'])

    def test_invalid_address_from_legacy_backup_never_sent_or_displayed(self):
        path = ai.AI_CONFIG_PATH
        for url in ('https://name:' + SECRET + '@fixture.invalid/v1', 'https://fixture.invalid/v1?key=' + SECRET,
                    'http://fixture.invalid/v1', 'https://fixture.invalid:65539/v1', 'https://bad\\host.invalid/'):
            old = json.dumps(dict(baseUrl=url, apiKey=SECRET)).encode()
            path.write_bytes(old)
            with self.subTest(url=url[:8]), patch.object(ai.urllib.request, 'urlopen') as network:
                public = ai.get_ai_config()
                self.assertNotIn(SECRET, str(public))
                self.assertFalse(public['hasApiKey'])
                self.assertTrue(public.get('invalidService'))
                self.assertIn('error', worker._safe_request({'op': 'ai_start_task', 'question': 'test'}))
                self.assertIn('error', worker._safe_request({'op': 'ai_list_models'}))
                network.assert_not_called()
                self.assertEqual(path.read_bytes(), old)
        self.assertFalse(ai.save_ai_config({'baseUrl': 'https://fixture.invalid/v1'})['config']['hasApiKey'])

    def test_key_cleared_when_endpoint_changes(self):
        out = ai.save_ai_config(dict(baseUrl='https://other.invalid/v1'))
        self.assertFalse(out['config']['hasApiKey'])
        self.assertNotIn(SECRET, ai.AI_CONFIG_PATH.read_text(encoding='utf-8'))

    def test_long_unicode_report_name_stays_portable_without_losing_title(self):
        name = '📈' * 40 + '研究报告'
        skill = 'r' * 96
        rel = ai._save_report('PROFILE', name, skill, 'fake', CONTENT)
        self.assertTrue(all(worker.local_paths.portable_name(part) for part in rel.split('/')))
        self.assertIn(skill, rel)
        entry = next(item for item in ai.list_ai_reports()['items'] if item['id'] == rel)
        self.assertEqual(entry['name'], name)
        self.assertEqual(ai.read_ai_report({'id': rel})['content'].strip(), CONTENT.strip())
        ai.delete_ai_report({'id': rel})

    def test_report_paths_and_duplicate_names(self):
        with patch.object(ai, 'datetime', wraps=ai.datetime) as clock:
            clock.now.return_value = clock(2026, 12, 21, 8, 30, 0)
            for label in ['CON', '结束. ', '普通标的', '..', 'A/B']:
                first = ai._save_report('TEST', label, 'financial-data', 'fake', CONTENT)
                second = ai._save_report('TEST', label, 'financial-data', 'fake', CONTENT)
                self.assertNotEqual(first, second)
                self.assertTrue(worker.local_paths.portable_name(first.split('/')[0]))
                self.assertEqual(ai.read_ai_report({'id': first})['content'].strip(), CONTENT.strip())
                ai.delete_ai_report({'id': first})
                self.assertTrue((ai.REPORTS_DIR / second).exists())
        outside = root / 'ai-reports-other/保留.md'
        outside.parent.mkdir(exist_ok=True)
        outside.write_bytes(b'private')
        for bad in ('../ai-reports-other/保留.md', str(outside), 'a/../../ai-reports-other/保留.md'):
            with self.assertRaises(ValueError):
                ai.read_ai_report({'id': bad})
            with self.assertRaises(ValueError):
                ai.delete_ai_report({'id': bad})
        self.assertEqual(outside.read_bytes(), b'private')
        with self.assertRaises(ValueError):
            ai._load_skill_prompt('../unknown')

    def test_reparse_reports_are_not_listed_read_or_deleted(self):
        external = root / 'unrelated'
        external.mkdir(exist_ok=True)
        (external / 'keep.md').write_bytes(b'other')
        ai.REPORTS_DIR.mkdir(exist_ok=True)
        link = ai.REPORTS_DIR / 'link'
        make_link(link, external, target_is_directory=True)
        self.addCleanup(link.unlink)
        self.assertFalse(any('keep.md' in x['id'] for x in ai.list_ai_reports()['items']))
        with self.assertRaises(ValueError):
            ai.read_ai_report({'id': 'link/keep.md'})
        with self.assertRaises(ValueError):
            ai.delete_ai_report({'id': 'link/keep.md'})
        with self.assertRaises(ValueError):
            ai._save_report('TEST', 'link', 'financial-data', 'fake', CONTENT)
        self.assertEqual(len(list(external.iterdir())), 1)

    def test_synthetic_stream_and_four_parallel_profiles(self):
        for skill in ['financial-data', 'investment-team']:
            with patch.object(ai, 'pack_context', return_value={'symbol': 'TEST', 'name': '示例', 'markdown': 'test'}), \
                 patch.object(ai.urllib.request, 'urlopen', stream):
                job = ai.start_ai_task(dict(skill=skill))
                wait_until(lambda: not ai.has_active_research())
                result = ai.poll_ai_task(job)
                self.assertEqual(result['status'], 'done', result.get('error'))
                self.assertTrue(result['reportId'])
                self.assertIn('合成的中文测试研报', result['delta'])
                self.assertEqual(ai.poll_ai_task(dict(job, offset=result['offset']))['delta'], '')
                self.assertEqual(len(result['masters']), 4 if skill == 'investment-team' else 0)
                self.assertNotIn(SECRET, str(result))

    def test_update_checks_blobs_and_keeps_previous_plugin_on_failure(self):
        source = { 'skills/example.md': '# 合成技能\n'.encode(), 'tools/example.py': b'# placeholder only\n',
                   'LICENSE': b'synthetic text', 'CLAUDE.md': b'fixture' }
        def tree():
            return {'tree': [dict(type='blob', path=rel,
                    sha=hashlib.sha1(f'blob {len(data)}\0'.encode() + data).hexdigest())
                    for rel, data in source.items()]}
        def fetch(url):
            return source[url.split('/', 6)[-1]]
        def metadata(url):
            return {'sha': '1' * 40} if '/commits/' in url else tree()
        with patch.object(ai, '_gh_json', metadata), patch.object(ai, '_gh_bytes', fetch):
            result = ai.update_plugin()
            self.addCleanup(ai.rollback_plugin)
            self.assertEqual(result['status']['source'], 'override')
            self.assertEqual(result['status']['skillsCount'], 1)
            self.assertEqual(ai.update_plugin()['downloadedCount'], 0)
            source['skills/example.md'] = '# 新版本\n'.encode()
            with patch.object(ai, '_gh_bytes', return_value=b'wrong data'), self.assertRaises(ai.FeedError):
                ai.update_plugin()
            self.assertEqual((ai.OVERRIDE_DIR / 'skills/example.md').read_text(encoding='utf8'), '# 合成技能\n')
            source['tools/../outside.py'] = b'bad path'
            with self.assertRaises(ai.FeedError):
                ai.update_plugin()
            self.assertFalse((ai.OVERRIDE_DIR / 'outside.py').exists())
            self.assertEqual(ai.rollback_plugin()['status']['source'], 'bundled')

    def test_cancel_while_packing_keeps_restore_guard_until_stopped(self):
        start, release = threading.Event(), threading.Event()

        def pack(_):
            start.set()
            release.wait(5)
            return {'symbol': 'TEST', 'markdown': 'test'}
        with patch.object(ai, 'pack_context', pack), patch.object(ai.urllib.request, 'urlopen', stream):
            job = ai.start_ai_task({})
            self.assertTrue(start.wait(3))
            try:
                ai.cancel_ai_task(job)
                self.assertTrue(ai.has_active_research())
                self.assertIn('AI', worker._native_transfer({'op': 'restore'})['error'])
            finally:
                release.set()
                wait_until(lambda: not ai.has_active_research())
            state = ai.poll_ai_task(job)
            self.assertEqual(state['status'], 'cancelled')
            self.assertIsNone(state['reportId'])


if __name__ == '__main__':
    try:
        unittest.main(verbosity=2)
    finally:
        temp.cleanup()
