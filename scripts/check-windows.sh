#!/usr/bin/env bash
# Keep the original Mac command. Windows can invoke the Python entry point directly.
set -euo pipefail
cd "$(dirname "$0")/.."
exec python3 -I -B -X utf8 scripts/check-windows.py "$@"
