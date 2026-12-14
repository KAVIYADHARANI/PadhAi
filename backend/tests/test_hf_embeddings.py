"""Tests for Hugging Face local BGE-M3 embedding provider and dimension validation."""

from unittest.mock import MagicMock, patch

import pytest

from app.ai.embedding.embedder import (
    DimensionMismatchError,
    HuggingFaceBGEEmbedder,
    get_embedder,
)
from app.ai.harness.cache import InMemoryCache
from app.core.config import settings


@pytest.mark.asyncio
async def test_hf_embedder_cpu_fallback_and_caching():
    """Verify device defaults safely to CPU and caching avoids redundant model calls."""
    cache = InMemoryCache()
    embedder = HuggingFaceBGEEmbedder(
        model_name="BAAI/bge-m3",
        expected_dim=1024,
        cache=cache,
        device="cpu",
    )

    assert embedder.device == "cpu"
    assert embedder.expected_dim == 1024

    # Mock the underlying SentenceTransformer model
    mock_model = MagicMock()
    # Return 1024-dim dummy vector
    mock_model.encode.return_value = [[0.01] * 1024]

    with patch.object(embedder, "_get_model", return_value=mock_model):
        res1 = await embedder.embed_texts(["What is computer architecture?"])
        assert len(res1) == 1
        assert len(res1[0]) == 1024
        assert mock_model.encode.call_count == 1

        # Second call with same text should hit in-memory cache and not call encode again
        res2 = await embedder.embed_texts(["What is computer architecture?"])
        assert len(res2) == 1
        assert len(res2[0]) == 1024
        assert mock_model.encode.call_count == 1


@pytest.mark.asyncio
async def test_hf_embedder_rejects_dimension_mismatch():
    """Assert DimensionMismatchError is raised if model produces vector != 1024 dimensions."""
    cache = InMemoryCache()
    embedder = HuggingFaceBGEEmbedder(
        model_name="BAAI/bge-m3",
        expected_dim=1024,
        cache=cache,
        device="cpu",
    )

    # Return 768-dim vector instead of 1024
    mock_model = MagicMock()
    mock_model.encode.return_value = [[0.05] * 768]

    with patch.object(embedder, "_get_model", return_value=mock_model):
        with pytest.raises(DimensionMismatchError, match="dimension mismatch"):
            await embedder.embed_texts(["Test invalid dimension"])


def test_get_embedder_huggingface_factory():
    """Verify get_embedder() instantiates the local HuggingFaceBGEEmbedder for EMBED_PROVIDER=local.

    (C1: 'huggingface' now means the hosted HF Inference API; see test_embedding_config.py.)
    """
    import sys

    original_provider = settings.EMBEDDING_PROVIDER
    try:
        settings.EMBEDDING_PROVIDER = "local"
        with patch.dict(sys.modules, {"sentence_transformers": MagicMock()}):
            embedder = get_embedder()
            assert isinstance(embedder, HuggingFaceBGEEmbedder)
            assert embedder.expected_dim == 1024
    finally:
        settings.EMBEDDING_PROVIDER = original_provider


@pytest.mark.asyncio
async def test_local_embedder_encodes_in_small_batches():
    """Texts are sent to the model in batches of EMBED_LOCAL_BATCH_SIZE, not all at once."""
    embedder = HuggingFaceBGEEmbedder(expected_dim=4, cache=InMemoryCache(), batch_size=3)
    mock_model = MagicMock()
    mock_model.encode.side_effect = lambda batch, **kw: [[0.5, 0.5, 0.5, 0.5] for _ in batch]

    with patch.object(embedder, "_get_model", return_value=mock_model):
        out = await embedder.embed_texts([f"text {i}" for i in range(7)])

    assert len(out) == 7
    assert [len(c.args[0]) for c in mock_model.encode.call_args_list] == [3, 3, 1]


def test_local_model_loaded_once_with_pinned_revision_on_cpu():
    """One load per process, shared across instances, with the pinned revision and CPU device."""
    import sys

    from app.ai.embedding import embedder as emb

    fake_st = MagicMock()
    emb._HF_MODEL_CACHE.clear()
    try:
        with patch.dict(sys.modules, {"sentence_transformers": fake_st}):
            a = HuggingFaceBGEEmbedder(model_name="BAAI/bge-m3")
            b = HuggingFaceBGEEmbedder(model_name="BAAI/bge-m3")
            assert a._get_model() is b._get_model()
        assert fake_st.SentenceTransformer.call_count == 1
        kwargs = fake_st.SentenceTransformer.call_args.kwargs
        assert kwargs["revision"] == settings.EMBED_MODEL_REVISION
        assert len(settings.EMBED_MODEL_REVISION) == 40  # a full commit sha, not "main"
        assert kwargs["device"] == "cpu"
    finally:
        emb._HF_MODEL_CACHE.clear()


def test_local_model_load_failure_raises_no_fallback():
    """A load error surfaces as EmbeddingProviderError; nothing falls back to another provider."""
    import sys

    from app.ai.embedding import embedder as emb

    fake_st = MagicMock()
    fake_st.SentenceTransformer.side_effect = OSError("disk full")
    emb._HF_MODEL_CACHE.clear()
    with patch.dict(sys.modules, {"sentence_transformers": fake_st}):
        with pytest.raises(emb.EmbeddingProviderError, match="disk full"):
            HuggingFaceBGEEmbedder()._get_model()
