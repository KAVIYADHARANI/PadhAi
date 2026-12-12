"""Live probe for the configured embedder: prints provider class and vector length only.

    backend\\.venv\\Scripts\\python.exe scripts/check_embeddings.py

Sends one fixed, non-personal sentence to the configured provider. Never prints the token.
"""

from __future__ import annotations

import asyncio
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from app.ai.embedding.embedder import get_embedder  # noqa: E402
from app.core.config import settings  # noqa: E402


async def _probe() -> int:
    embedder = get_embedder()
    vecs = await embedder.embed_texts(
        ["Photosynthesis converts light energy into chemical energy.", "Mitochondria make ATP."]
    )
    dims = [len(v) for v in vecs]
    norm = math.sqrt(sum(x * x for x in vecs[0]))
    print(f"embedder={type(embedder).__name__} model={settings.effective_embed_model}")
    print(f"vectors={len(vecs)} dims={dims} expected={settings.effective_embed_dim} l2_norm={norm:.4f}")
    ok = all(d == settings.effective_embed_dim for d in dims)
    print("RESULT:", "OK" if ok else "DIMENSION MISMATCH")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(_probe()))
