"""Exercise stable updater routing without production keys, a network call or an installer."""
from pathlib import Path
import plistlib
import tempfile
import unittest
from unittest.mock import patch

import mac_updates as updates


class Channels(unittest.TestCase):
    def test_local_install_consumes_stable_feed_without_release_keys(self):
        info = {'CFBundleShortVersionString': '1.3.5', 'CFBundleVersion': '12'}
        with patch.object(updates, 'release_seed', side_effect=AssertionError('private signing key')), \
                patch.object(updates, 'public_key', side_effect=AssertionError('signing tools')):
            updates.configure_install(info)
            self.assertTrue(info['KlyncLocalInstall'])
            self.assertEqual(info['SUPublicEDKey'], updates.STABLE_PUBLIC_KEY)
            self.assertEqual(info['SUFeedURL'], updates.STABLE_FEED)
            self.assertTrue(info['SURequireSignedFeed'] and info['SUVerifyUpdateBeforeExtraction'])
            self.assertTrue(info['SUEnableAutomaticChecks'])
            self.assertFalse(info['SUAutomaticallyUpdate'] or info['SUAllowsAutomaticUpdates'])
            self.assertEqual(info['CFBundleVersion'], '12')

    def test_fixed_feed_and_versioned_archive(self):
        info = {'CFBundleShortVersionString': '1.3.3', 'CFBundleVersion': '10'}
        with patch.object(updates, 'public_key', return_value=updates.STABLE_PUBLIC_KEY), \
                patch.object(updates, 'release_seed', return_value=None):
            updates.configure_stable(info, None)
            self.assertEqual(info['SUFeedURL'], 'https://github.com/Kimura-X/Klync/releases/download/macos-stable/appcast.xml')
            self.assertTrue(info['SURequireSignedFeed'] and info['SUVerifyUpdateBeforeExtraction'])
            self.assertEqual(updates.ARCHIVE, 'Klync-macOS-arm64.zip')
            with tempfile.TemporaryDirectory() as tmp, patch.object(updates, 'feed') as sign:
                folder = Path(tmp)
                (folder / 'Contents').mkdir()
                plist = folder / 'Contents/Info.plist'
                (folder / updates.ARCHIVE).write_bytes(b'fixture')
                plist.write_bytes(plistlib.dumps(info))
                updates.release_feed(folder, folder, 'fixture')
                self.assertEqual(sign.call_args.args[3], updates.RELEASES + '/download/v1.3.3/')
                sign.reset_mock()
                for wrong in [
                    dict(SUFeedURL=updates.RELEASES + '/latest/download/appcast.xml'),
                    dict(SUFeedURL=updates.RELEASES + '/download/windows-stable/windows-update.json'),
                    dict(SUPublicEDKey='unexpected'),
                    dict(KlyncUpdatePreview=True),
                    dict(KlyncLocalInstall=True),
                    dict(CFBundleShortVersionString='../windows-stable')
                ]:
                    plist.write_bytes(plistlib.dumps({**info, **wrong}))
                    with self.subTest(fields=tuple(wrong)), self.assertRaises(ValueError):
                        updates.release_feed(folder, folder, 'fixture')
                sign.assert_not_called()


if __name__ == '__main__':
    unittest.main()
