"""Bundled code, synthetic candles and a controlled process timeout."""
import os
import math
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

temp = tempfile.TemporaryDirectory()
root = Path(temp.name) / '策略 测试'
os.environ.update(HOME=temp.name, USERPROFILE=temp.name, KLYNC_WINDOWS_ROOT=str(root))
sys.path.insert(0, str(Path(sys.argv.pop(1)).resolve() / 'backend'))
import strategy_engine as engine

bars = [dict(timestamp=1710000000000 + i * 60000, open=p, close=p,
             low=p, high=p, volume=50) for i in range(200) for p in [100 + 10 * math.sin(i / 10)]]


def evaluate(code, lang='python'):
    return engine.execute_script(dict(code=code, lang=lang), lambda *_: {'bars': bars})


class StrategyTests(unittest.TestCase):
    def test_templates_in_worker(self):
        for template in engine.DEFAULT_TEMPLATES:
            with self.subTest(template=template['id']):
                result = evaluate(template['code'], template['lang'])
                self.assertEqual(result['barCount'], 200)
                self.assertEqual(result['barTimestamps'][1], 1710000060000)
                self.assertTrue(result['plots'] or result['segments'] or result['markers'])

    def test_script_limits_in_both_languages(self):
        for code, lang in [('ctx._orders', 'python'), ('import math', 'python'),
                           ('close._bin', 'pine'), ('#' + 'x' * 40000, 'python')]:
            with self.subTest(lang=lang), self.assertRaises(ValueError):
                evaluate(code, lang)

    def test_timeout_releases_slot_and_does_not_interrupt_future_runs(self):
        with patch.object(engine, 'CALC_SECONDS', .25):
            with self.assertRaisesRegex(ValueError, '超时'):
                evaluate("while True:\n    pass")
        result = evaluate('ctx.plot(ta.ema(close, 2),title="好")')
        self.assertEqual(result['plots'][0]['title'], '好')

    def test_damaged_script_file_not_replaced_by_next_edit(self):
        path = engine.SCRIPTS_FILE
        path.parent.mkdir(parents=True, exist_ok=True)
        for bad in [b'{', b'{"items":[1]}', b'{"items":{}}']:
            with self.subTest(value=bad):
                path.write_bytes(bad)
                with self.assertRaises(ValueError):
                    engine.save_script({'id': 'sample', 'code': 'plot(close)', 'name': 'demo'})
                self.assertEqual(path.read_bytes(), bad)
        path.unlink()


if __name__ == '__main__':
    try:
        unittest.main(verbosity=2)
    finally:
        temp.cleanup()
