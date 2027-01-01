"""Tests use their own empty storage folder, never the real one."""

import os
import tempfile

os.environ["NOISELAB_STORAGE"] = tempfile.mkdtemp(prefix="noiselab-test-")
