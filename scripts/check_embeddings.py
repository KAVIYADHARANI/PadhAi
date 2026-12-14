"""Live probe for the configured embedder.

    backend\\.venv\\Scripts\\python.exe scripts/check_embeddings.py

Checks, using fixed non-personal sentences:
  1. every vector has EMBED_DIM (1024) dimensions and is L2-normalised;
  2. semantic sanity: related pairs (English-English and English-Tanglish) score a higher
     cosine similarity than unrelated pairs.
Also prints model load time, encode time and the process's peak RAM.
Never prints tokens or .env values. Exits non-zero if any check fails.
"""

from __future__ import annotations

import asyncio
import math
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from app.ai.embedding.embedder import get_embedder  # noqa: E402
from app.core.config import settings  # noqa: E402

# (a, b): related pairs. Tanglish = Tamil written in Latin script, mixed with English.
RELATED = [
    ("Photosynthesis converts light energy into chemical energy.",
     "Plants use sunlight to make chemical energy through photosynthesis."),
    ("Photosynthesis converts light energy into chemical energy.",
     "Photosynthesis-la sunlight-a chemical energy-aa maathuranga."),
    ("A data hazard occurs when an instruction depends on the result of a previous one.",
     "Munnaadi instruction result-ku wait pannanum-na adhu data hazard."),
]
UNRELATED = [
    ("Photosynthesis converts light energy into chemical energy.",
     "The French Revolution began in 1789."),
    ("Photosynthesis-la sunlight-a chemical energy-aa maathuranga.",
     "Cricket match-la last over-la six adichaan."),
    ("A data hazard occurs when an instruction depends on the result of a previous one.",
     "Add two cups of flour and a pinch of salt to the bowl."),
]


def _cos(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    return dot / ((math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b))) or 1.0)


def _peak_rss_mb() -> float | None:
    try:
        import psutil  # optional

        info = psutil.Process().memory_info()
        return getattr(info, "peak_wset", info.rss) / 1e6
    except ImportError:
        return None


async def _probe() -> int:
    embedder = get_embedder()
    print(f"embedder={type(embedder).__name__} model={settings.effective_embed_model} "
          f"revision={getattr(embedder, 'revision', '-')} device={getattr(embedder, 'device', '-')}")

    t0 = time.perf_counter()
    await embedder.embed_texts(["warm-up"])  # first call loads the local model
    load_s = time.perf_counter() - t0

    texts = sorted({t for pair in RELATED + UNRELATED for t in pair})
    t0 = time.perf_counter()
    vecs = await embedder.embed_texts(texts)
    enc_s = time.perf_counter() - t0
    by_text = dict(zip(texts, vecs, strict=True))

    dims = {len(v) for v in vecs}
    norms = [math.sqrt(sum(x * x for x in v)) for v in vecs]
    dim_ok = dims == {settings.effective_embed_dim}
    norm_ok = all(abs(n - 1.0) < 1e-3 for n in norms)
    print(f"dims={sorted(dims)} expected={settings.effective_embed_dim} "
          f"l2_norm range=[{min(norms):.4f}, {max(norms):.4f}]")

    rel = [_cos(by_text[a], by_text[b]) for a, b in RELATED]
    unrel = [_cos(by_text[a], by_text[b]) for a, b in UNRELATED]
    for (a, b), s in zip(RELATED, rel, strict=True):
        print(f"  related   {s:.3f}  {a[:38]!r} ~ {b[:38]!r}")
    for (a, b), s in zip(UNRELATED, unrel, strict=True):
        print(f"  unrelated {s:.3f}  {a[:38]!r} ~ {b[:38]!r}")
    sem_ok = min(rel) > max(unrel)
    print(f"min(related)={min(rel):.3f}  max(unrelated)={max(unrel):.3f}")

    print(f"first call (incl. model load) {load_s:.1f}s; {len(texts)} sentences in {enc_s:.2f}s "
          f"({enc_s / len(texts) * 1000:.0f} ms/sentence)")
    peak = _peak_rss_mb()
    print(f"peak RAM: {peak:.0f} MB" if peak is not None else "peak RAM: psutil not installed")

    ok = dim_ok and norm_ok and sem_ok
    print("RESULT:", "OK" if ok else
          f"FAILED (dims_ok={dim_ok}, normalised={norm_ok}, related>unrelated={sem_ok})")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(_probe()))
