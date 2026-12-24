"""Only real symlink creation may require Developer Mode on Windows."""
import os
import unittest


def make_link(link, target, *, target_is_directory=False):
    try:
        link.symlink_to(target, target_is_directory=target_is_directory)
    except OSError as error:
        if os.name == 'nt' and getattr(error, 'winerror', None) == 1314:
            raise unittest.SkipTest('Windows refused creating a test symlink (1314)') from error
        raise
