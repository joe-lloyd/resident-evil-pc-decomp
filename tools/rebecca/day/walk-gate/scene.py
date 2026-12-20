"""The gate transition for Rebecca's outdoor rooms."""
import os
import sys

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, here)
import kit  # noqa: E402

kit.threshold(os.environ.get("RE1_OUT", os.path.join(here, "renders")), mill=False)
