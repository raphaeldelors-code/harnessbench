"""`python3 -m bench` — the hb CLI, for a checkout that has not installed the `hb` script."""

import sys

from bench.cli import main

if __name__ == "__main__":
    sys.exit(main())
