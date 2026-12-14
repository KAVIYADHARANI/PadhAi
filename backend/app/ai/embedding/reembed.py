"""Detect chunks embedded with FakeEmbedder and re-embed them with the configured real embedder.

FakeEmbedder vectors are a deterministic function of the chunk text (SHA-256 expansion), so a
stored vector that matches FakeEmbedder's vector for the same text (cosine >= threshold) was
produced by FakeEmbedder. Real BGE-M3 vectors never match by chance.

Only counts and ids are reported; chunk text is never printed or logged.
"""

from __future__ import annotations

import logging
import math
from collections.abc import Sequence
from dataclasses import dataclass, field

from sqlalchemy.orm import Session

from app.ai.embedding.embedder import Embedder, FakeEmbedder
from app.db.models import Chunk

logger = logging.getLogger(__name__)

FAKE_MATCH_THRESHOLD = 0.999


def _cosine(a: Sequence[float], b: Sequence[float]) -> float:
    if len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0


def looks_fake(text: str, stored: Sequence[float] | None) -> bool:
    """True if ``stored`` is (within halfvec precision) FakeEmbedder's vector for ``text``."""
    if stored is None:
        return False
    vec = [float(x) for x in stored]
    expected = FakeEmbedder(dim=len(vec))._generate_vector(text, len(vec))
    return _cosine(vec, expected) >= FAKE_MATCH_THRESHOLD


@dataclass
class ScanReport:
    total: int = 0
    missing: int = 0
    fake: int = 0
    real: int = 0
    fake_ids: list[int] = field(default_factory=list)
    missing_ids: list[int] = field(default_factory=list)


def scan_chunks(db: Session, batch_size: int = 500) -> ScanReport:
    report = ScanReport()
    last_id = 0
    while True:
        rows = (
            db.query(Chunk.id, Chunk.text, Chunk.embedding)
            .filter(Chunk.id > last_id)
            .order_by(Chunk.id)
            .limit(batch_size)
            .all()
        )
        if not rows:
            break
        for cid, text, emb in rows:
            report.total += 1
            if emb is None:
                report.missing += 1
                report.missing_ids.append(cid)
            elif looks_fake(text, emb):
                report.fake += 1
                report.fake_ids.append(cid)
            else:
                report.real += 1
        last_id = rows[-1][0]
    return report


async def reembed_chunks(
    db: Session, embedder: Embedder, chunk_ids: Sequence[int], batch_size: int = 32
) -> int:
    """Re-embed the given chunks in batches, committing per batch. Returns rows updated."""
    if isinstance(embedder, FakeEmbedder):
        raise ValueError("Refusing to re-embed with FakeEmbedder.")
    updated = 0
    ids = list(chunk_ids)
    for start in range(0, len(ids), batch_size):
        batch_ids = ids[start : start + batch_size]
        chunks = db.query(Chunk).filter(Chunk.id.in_(batch_ids)).order_by(Chunk.id).all()
        vectors = await embedder.embed_texts([c.text for c in chunks])
        if len(vectors) != len(chunks):
            raise RuntimeError(f"Embedder returned {len(vectors)} vectors for {len(chunks)} chunks")
        for chunk, vec in zip(chunks, vectors, strict=True):
            chunk.embedding = vec
        db.commit()
        updated += len(chunks)
        logger.info("Re-embedded %d/%d chunks", updated, len(ids))
    return updated
