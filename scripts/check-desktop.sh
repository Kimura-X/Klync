#!/usr/bin/env bash
# Full Mac development pass, including both directions of backup interoperability.
set -euo pipefail
cd "$(dirname "$0")/.."
bash scripts/check-windows.sh "$@"
bash scripts/check-review.sh
python3 -I -B tests/check-desktop-resources.py
python3 -I -B tests/backup-v1/check-mac.py
python3 -I -B tests/backup-v1/check-mac.py --windows
python3 -I -B tests/backup-v1/check-baseline.py --current
python3 -I -B tests/backup-v1/check-baseline.py
