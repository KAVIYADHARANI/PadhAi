"""Find chunks embedded with FakeEmbedder (or with no embedding) and re-embed them.

Usage (from repo root, with the backend venv):
    backend\\.venv\\Scripts\\python.exe scripts/reembed_chunks.py              # read-only report
    backend\\.venv\\Scripts\\python.exe scripts/reembed_chunks.py --apply --yes  # re-embed

Uses DATABASE_URL and the configured embedder (EMBED_PROVIDER=huggingface + HF_TOKEN) from
the root .env. Prints counts only; never prints chunk text or secrets.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from app.ai.embedding.embedder import get_embedder  # noqa: E402
from app.ai.embedding.reembed import reembed_chunks, scan_chunks  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Re-embed fake/missing chunks")
    parser.add_argument("--yes", action="store_true", help="Confirm writing to the database")
    parser.add_argument("--include-missing", action="store_true", help="Also embed NULL vectors")
    args = parser.parse_args()

    db = SessionLocal()
    try:
        report = scan_chunks(db)
        print(
            f"chunks total={report.total} real={report.real} "
            f"fake={report.fake} missing={report.missing}"
        )
        targets = report.fake_ids + (report.missing_ids if args.include_missing else [])
        if not args.apply:
            print(f"dry run: {len(targets)} chunk(s) would be re-embedded (use --apply --yes)")
            return 0
        if not args.yes:
            print("refusing to write without --yes")
            return 2
        if not targets:
            print("nothing to re-embed")
            return 0
        embedder = get_embedder()  # raises a clear error if real embeddings are not configured
        updated = asyncio.run(reembed_chunks(db, embedder, targets))
        after = scan_chunks(db)
        print(f"re-embedded={updated}; now real={after.real} fake={after.fake} missing={after.missing}")
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
