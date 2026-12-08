#!/usr/bin/env python3
"""Sync only skills/, tools/, CLAUDE.md, and LICENSE from xbtlin/ai-berkshire (~450 KB)."""
import json
import os
import shutil
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

REPO = "xbtlin/ai-berkshire"
BRANCH = "main"
ALLOW_EXACT = {"CLAUDE.md", "LICENSE"}


def _wanted(path):
    if path in ALLOW_EXACT:
        return True
    if path.startswith("skills/") and path.endswith(".md"):
        return True
    if path.startswith("tools/") and path.endswith(".py"):
        return True
    return False


def _get_json(url):
    req = urllib.request.Request(url, headers={
        "User-Agent": "Klync-Berkshire-Sync/1.0",
        "Accept": "application/vnd.github+json",
    })
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode("utf-8"))


def _get_bytes(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Klync-Berkshire-Sync/1.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read()


def sync_berkshire(dest_dir, prev_manifest=None):
    dest = Path(dest_dir)
    dest.mkdir(parents=True, exist_ok=True)
    prev_files = (prev_manifest or {}).get("files") or {}

    commit = _get_json(f"https://api.github.com/repos/{REPO}/commits/{BRANCH}")
    sha = str(commit.get("sha") or "")[:12]
    commit_date = str(((commit.get("commit") or {}).get("committer") or {}).get("date") or "")
    tree = _get_json(f"https://api.github.com/repos/{REPO}/git/trees/{sha or BRANCH}?recursive=1")
    blobs = [
        (item["path"], item["sha"])
        for item in (tree.get("tree") or [])
        if item.get("type") == "blob" and _wanted(item.get("path", ""))
    ]

    to_fetch = []
    new_files = {}
    for rel, bsha in blobs:
        new_files[rel] = bsha
        target = dest / rel
        if prev_files.get(rel) == bsha and target.is_file():
            continue
        to_fetch.append((rel, bsha))

    def download_one(pair):
        rel, _ = pair
        url = f"https://raw.githubusercontent.com/{REPO}/{sha or BRANCH}/{rel}"
        raw = _get_bytes(url)
        target = dest / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp = target.with_suffix(target.suffix + ".tmp")
        tmp.write_bytes(raw)
        os.replace(tmp, target)
        return rel, len(raw)

    downloaded = []
    if to_fetch:
        with ThreadPoolExecutor(max_workers=8) as ex:
            for item in ex.map(download_one, to_fetch):
                downloaded.append(item)

    # Remove obsolete files no longer upstream
    for old_rel in set(prev_files.keys()) - set(new_files.keys()):
        old_p = dest / old_rel
        if old_p.is_file():
            try:
                old_p.unlink()
            except OSError:
                pass

    manifest = {
        "repo": REPO,
        "branch": BRANCH,
        "sha": sha,
        "commitDate": commit_date,
        "syncedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "skillsCount": sum(1 for p in new_files if p.startswith("skills/")),
        "toolsCount": sum(1 for p in new_files if p.startswith("tools/")),
        "files": new_files,
    }
    (dest / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    return {
        "sha": sha,
        "commitDate": commit_date,
        "downloaded": len(downloaded),
        "totalFiles": len(new_files),
        "skillsCount": manifest["skillsCount"],
        "toolsCount": manifest["toolsCount"],
        "totalBytes": sum(sz for _, sz in downloaded),
    }


if __name__ == "__main__":
    root = Path(__file__).resolve().parent.parent
    out_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else (root / "work/client/ai_berkshire")
    prev = None
    mf = out_dir / "manifest.json"
    if mf.is_file():
        try:
            prev = json.loads(mf.read_text(encoding="utf-8"))
        except Exception:
            prev = None
    res = sync_berkshire(out_dir, prev)
    print(json.dumps(res, ensure_ascii=False, indent=2))
