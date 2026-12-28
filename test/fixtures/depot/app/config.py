import os
from pathlib import Path

DATABASE_URL = os.environ["DATABASE_URL"]
SITE_ORIGIN = os.environ["SITE_ORIGIN"]
PROOF_DIR = Path("/var/lib/depot/proofs").resolve()
SESSION_HOURS = 8
RESET_MINUTES = 30
