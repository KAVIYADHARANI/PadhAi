"""Regression tests (C1): hosted BGE-M3 via Hugging Face; no silent FakeEmbedder fallback."""

from __future__ import annotations

import math
import sys
from unittest.mock import patch

import httpx
import pytest

from app.ai.embedding import embedder as emb
from app.ai.embedding.embedder import (
    DimensionMismatchError,
    EmbeddingConfigError,
    EmbeddingProviderError,
    FakeEmbedder,
    HFInferenceEmbedder,
    get_embedder,
    validate_embedding_config,
)
from app.core.config import settings


@pytest.fixture
def provider(monkeypatch):
    def _set(name: str, **extra):
        monkeypatch.setattr(settings, "EMBEDDING_PROVIDER", name)
        for k, v in extra.items():
            monkeypatch.setattr(settings, k, v)

    return _set


def _mock_transport(handler):
    real_client = httpx.AsyncClient

    def factory(*args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(handler)
        return real_client(*args, **kwargs)

    return patch.object(emb.httpx, "AsyncClient", side_effect=factory)


def test_fake_provider_rejected_outside_tests(provider):
    provider("fake", ALLOW_FAKE_EMBEDDER=False)
    with pytest.raises(EmbeddingConfigError, match="only allowed in tests"):
        get_embedder()


def test_fake_provider_allowed_when_flag_set(provider):
    provider("fake", ALLOW_FAKE_EMBEDDER=True)
    assert isinstance(get_embedder(), FakeEmbedder)


def test_huggingface_without_token_fails_clearly(provider):
    provider("huggingface", HF_TOKEN="")
    with pytest.raises(EmbeddingConfigError, match="HF_TOKEN"):
        get_embedder()


def test_huggingface_with_token_returns_hosted_embedder(provider):
    provider("huggingface", HF_TOKEN="hf_test")
    e = get_embedder()
    assert isinstance(e, HFInferenceEmbedder)
    assert e.expected_dim == 1024
    assert "BAAI/bge-m3" in e.url


def test_local_provider_without_package_fails_clearly(provider):
    provider("local")
    with patch.dict(sys.modules, {"sentence_transformers": None}):
        with pytest.raises(EmbeddingConfigError, match="local-embeddings"):
            get_embedder()


@pytest.mark.parametrize("name", ["", "nonsense"])
def test_unknown_provider_fails(provider, name):
    provider(name)
    monkey_embed = settings.EMBED_PROVIDER
    try:
        settings.EMBED_PROVIDER = ""
        with pytest.raises(EmbeddingConfigError):
            get_embedder()
    finally:
        settings.EMBED_PROVIDER = monkey_embed


def test_openrouter_without_key_no_longer_falls_back_to_fake(provider):
    provider("openrouter", OPENROUTER_API_KEY="")
    with pytest.raises(EmbeddingConfigError, match="OPENROUTER_API_KEY"):
        get_embedder()


def test_startup_validation_raises_on_misconfig(provider):
    provider("fake", ALLOW_FAKE_EMBEDDER=False)
    with pytest.raises(EmbeddingConfigError):
        validate_embedding_config()


@pytest.mark.asyncio
async def test_hf_embedder_parses_normalizes_and_sends_token():
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["auth"] = request.headers.get("authorization")
        seen["url"] = str(request.url)
        n = len(__import__("json").loads(request.content)["inputs"])
        return httpx.Response(200, json=[[3.0] + [0.0] * 1023 for _ in range(n)])

    e = HFInferenceEmbedder(token="hf_secret", expected_dim=1024)
    with _mock_transport(handler):
        vecs = await e.embed_texts(["a", "b"])
    assert len(vecs) == 2 and all(len(v) == 1024 for v in vecs)
    assert math.isclose(vecs[0][0], 1.0)  # L2-normalized
    assert seen["auth"] == "Bearer hf_secret"
    assert seen["url"].endswith("/models/BAAI/bge-m3/pipeline/feature-extraction")


@pytest.mark.asyncio
async def test_hf_embedder_mean_pools_token_level_output():
    def handler(request):
        return httpx.Response(200, json=[[[1.0] * 1024, [3.0] * 1024]])

    e = HFInferenceEmbedder(token="t", expected_dim=1024)
    with _mock_transport(handler):
        (vec,) = await e.embed_texts(["x"])
    assert len(vec) == 1024 and math.isclose(sum(v * v for v in vec), 1.0, rel_tol=1e-6)


@pytest.mark.asyncio
async def test_hf_embedder_rejects_wrong_dimension():
    def handler(request):
        return httpx.Response(200, json=[[0.1] * 768])

    e = HFInferenceEmbedder(token="t", expected_dim=1024)
    with _mock_transport(handler), pytest.raises(DimensionMismatchError):
        await e.embed_texts(["x"])


@pytest.mark.asyncio
async def test_hf_embedder_http_error_does_not_leak_token_or_text():
    def handler(request):
        return httpx.Response(503, text="model loading")

    e = HFInferenceEmbedder(token="hf_secret", expected_dim=1024)
    with _mock_transport(handler), pytest.raises(EmbeddingProviderError) as exc:
        await e.embed_texts(["private study text"])
    assert "hf_secret" not in str(exc.value) and "private study text" not in str(exc.value)


@pytest.mark.asyncio
async def test_hf_embedder_caches():
    calls = {"n": 0}

    def handler(request):
        calls["n"] += 1
        return httpx.Response(200, json=[[1.0] * 1024])

    e = HFInferenceEmbedder(token="t", expected_dim=1024)
    with _mock_transport(handler):
        await e.embed_texts(["same"])
        await e.embed_texts(["same"])
    assert calls["n"] == 1


@pytest.mark.asyncio
async def test_worker_marks_document_failed_on_embedder_misconfig(db_session, provider):
    """A misconfigured embedder must fail the upload clearly, not leave it 'processing'."""
    from app.db.models import Course, Document, User
    from app.worker.ingest_worker import process_document

    provider("fake", ALLOW_FAKE_EMBEDDER=False)
    user = User(email="emb_cfg@example.com", firebase_uid="uid_emb_cfg")
    db_session.add(user)
    db_session.commit()
    course = Course(user_id=user.id, name="Emb Cfg")
    db_session.add(course)
    db_session.commit()
    doc = Document(course_id=course.id, user_id=user.id, file_uri="x.pdf", status="queued")
    db_session.add(doc)
    db_session.commit()

    await process_document(doc.id, db_session)
    db_session.refresh(doc)
    assert doc.status == "failed"
    assert "only allowed in tests" in (doc.error or "")


@pytest.mark.asyncio
async def test_reembed_detects_fake_vectors_and_replaces_them(db_session):
    """C1: stored FakeEmbedder vectors are detected and re-embedded; real ones are left alone."""
    from app.ai.embedding.reembed import looks_fake, reembed_chunks, scan_chunks
    from app.db.models import Chunk, Course, Document, User

    user = User(email="reembed@example.com", firebase_uid="uid_reembed")
    db_session.add(user)
    db_session.commit()
    course = Course(user_id=user.id, name="Reembed")
    db_session.add(course)
    db_session.commit()
    doc = Document(course_id=course.id, user_id=user.id, file_uri="r.pdf", status="ready")
    db_session.add(doc)
    db_session.commit()

    fake = FakeEmbedder(dim=1024)
    (fake_vec,) = await fake.embed_texts(["fake chunk"])
    real_vec = [1.0] + [0.0] * 1023
    rows = [
        Chunk(document_id=doc.id, course_id=course.id, user_id=user.id, page=1,
              text="fake chunk", embedding=fake_vec),
        Chunk(document_id=doc.id, course_id=course.id, user_id=user.id, page=2,
              text="real chunk", embedding=real_vec),
        Chunk(document_id=doc.id, course_id=course.id, user_id=user.id, page=3,
              text="no vector", embedding=None),
    ]
    db_session.add_all(rows)
    db_session.commit()

    assert looks_fake("fake chunk", fake_vec)
    assert not looks_fake("real chunk", real_vec)
    report = scan_chunks(db_session)
    assert (report.fake, report.missing) >= (1, 1)
    assert rows[0].id in report.fake_ids and rows[1].id not in report.fake_ids

    class StubReal:
        async def embed_texts(self, texts):
            return [[0.0, 1.0] + [0.0] * 1022 for _ in texts]

    with pytest.raises(ValueError):
        await reembed_chunks(db_session, fake, [rows[0].id])
    assert await reembed_chunks(db_session, StubReal(), [rows[0].id]) == 1
    db_session.refresh(rows[0])
    assert not looks_fake("fake chunk", rows[0].embedding)
