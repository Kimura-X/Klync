#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

install=false
if [[ "${1:-}" == "--install" ]]; then
  install=true
  shift
fi

echo "==> Building Klync.app (native macOS Apple Silicon)..."
if [[ "${1:-}" == "--release" ]]; then
  [[ -s "${2:-}" ]] || { echo 'Usage: build-dmg.sh --release notes.txt' >&2; exit 1; }
  python3 -B work/client/build.py --release
elif [[ "$install" == true ]]; then
  python3 -B work/client/build.py --local-install
else
  python3 -B work/client/build.py
fi

echo "==> Ad-hoc signing Klync.app..."
codesign --force --sign - --timestamp=none work/client/staged/Klync.app
codesign --verify --deep --strict work/client/staged/Klync.app

# A local installation needs only the verified app, never replace release artifacts.
if [[ "$install" != true || "${1:-}" == "--release" ]]; then
  mkdir -p dist
  DMG_STAGE="$(mktemp -d)"
  trap 'rm -rf "$DMG_STAGE"' EXIT
  ditto work/client/staged/Klync.app "$DMG_STAGE/Klync.app"
  ln -s /Applications "$DMG_STAGE/Applications"

  rm -f dist/appcast.xml dist/Klync-macOS-arm64.dmg dist/Klync-macOS-arm64.zip
  ditto -c -k --sequesterRsrc --keepParent work/client/staged/Klync.app dist/Klync-macOS-arm64.zip
  if [[ "${1:-}" == "--release" ]]; then
    python3 -B work/client/mac_updates.py "$2"
  fi
  hdiutil create -volname "Klync" -srcfolder "$DMG_STAGE" -ov -format UDZO -imagekey zlib-level=9 dist/Klync-macOS-arm64.dmg >/dev/null
  hdiutil verify dist/Klync-macOS-arm64.dmg >/dev/null

  echo "==> Done:"
  if [[ "${1:-}" == "--release" ]]; then ls -lh dist/appcast.xml; fi
  ls -lh dist/Klync-macOS-arm64.dmg dist/Klync-macOS-arm64.zip
fi

if [[ "$install" == true ]]; then
  [[ -w /Applications ]] || { echo 'Cannot write to /Applications. The installed app was left untouched.' >&2; exit 1; }
  echo "==> Installing to /Applications/Klync.app..."
  pkill -x Klync 2>/dev/null || true
  sleep 0.3
  rm -rf /Applications/Klync.app
  ditto work/client/staged/Klync.app /Applications/Klync.app
  xattr -dr com.apple.quarantine /Applications/Klync.app 2>/dev/null || true
  codesign --verify --deep --strict /Applications/Klync.app
  open -a /Applications/Klync.app
  echo "==> Installed and launched /Applications/Klync.app"
fi
