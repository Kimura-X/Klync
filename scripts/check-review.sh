#!/usr/bin/env bash
# Offline checks from an isolated home. Requires macOS, Apple command line tools, Python 3, Node and jsdom.
set -euo pipefail
cd "$(dirname "$0")/.."
node -e "require('jsdom')"
test_home="$(mktemp -d)"
trap 'rm -rf "$test_home"' EXIT
export HOME="$test_home" PYTHONDONTWRITEBYTECODE=1
unset APCA_API_KEY_ID APCA_API_SECRET_KEY KLINE_ALPACA_FILE KLYNC_WINDOWS_ROOT
for script in work/client/ui/*.js work/client/*.cjs; do node --check "$script"; done
xcrun clang -fobjc-arc -fmodules -fmodules-cache-path="$test_home/modules" -framework Foundation \
  work/client/WorkspaceFile.m work/client/check-workspace.m -o "$test_home/check-workspace"
"$test_home/check-workspace"
xcrun clang -fobjc-arc -fmodules -fmodules-cache-path="$test_home/modules" -framework AppKit \
  work/client/PNGExport.m work/client/check-png.m -o "$test_home/check-png"
"$test_home/check-png"
python3 -B work/check-fixtures.py
for script in work/client/check-*-review.py; do python3 -B "$script"; done
node work/check-ui.cjs
for script in work/client/check-*-review.cjs; do node "$script"; done
python3 -B work/client/build.py
xcrun clang -fobjc-arc -fmodules -fmodules-cache-path="$test_home/modules" -framework Foundation -lcompression \
  work/client/PythonRuntime.m work/client/check-runtime.m -o "$test_home/check-runtime"
"$test_home/check-runtime" "$PWD/work/client/staged/Klync.app/Contents/Resources" "$test_home" "$(xcrun --find python3)"
node work/client/check-features.cjs
