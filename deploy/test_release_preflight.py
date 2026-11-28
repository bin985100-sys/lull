import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('preflight', Path(__file__).with_name('release-preflight.py'))
preflight = importlib.util.module_from_spec(spec)
spec.loader.exec_module(preflight)


class ReleaseStorageTests(unittest.TestCase):
    def test_installers_cannot_consume_audio_reserve(self):
        # The actual failure: a 1.4 GiB disk budget looked sufficient for the
        # installers, but left less than the audio service's 1 GiB reserve.
        self.assertFalse(preflight.check_storage(1400 * preflight.MIB,
                                                incoming_bytes=1050 * preflight.MIB)['ok'])

    def test_staging_counts_temporary_archive_too(self):
        self.assertFalse(preflight.check_storage(2500 * preflight.MIB,
                                                incoming_bytes=1050 * preflight.MIB,
                                                scratch_bytes=470 * preflight.MIB)['ok'])

    def test_existing_audio_space_is_preserved(self):
        self.assertTrue(preflight.check_storage(3000 * preflight.MIB,
                                               incoming_bytes=1050 * preflight.MIB,
                                               scratch_bytes=470 * preflight.MIB)['ok'])
        self.assertFalse(preflight.check_storage(535 * preflight.MIB)['ok'])


if __name__ == '__main__':
    unittest.main()
