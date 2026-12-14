"""Embeddings generation module with caching and dimension assertion.

Follows README Section 6 & 7:
- Batch calls to configured embeddings provider (EMBED_PROVIDER, EMBED_MODEL, EMBED_DIM).
- Caches by normalized text hash via InMemoryCache.
- Asserts returned dimension == EMBED_DIM and fails loudly otherwise.
- Never mixes embedding models in one index.
"""

import hashlib
import logging
import math
import struct
import threading
from typing import Any, Protocol

import httpx

from app.ai.harness.cache import CacheInterface, InMemoryCache, make_embedding_cache_key
from app.core.config import settings

logger = logging.getLogger(__name__)


class DimensionMismatchError(ValueError):
    """Raised when an embedding provider returns a vector of incorrect dimensionality."""


class EmbeddingProviderError(RuntimeError):
    """Raised when the embedding API request fails."""


class EmbeddingConfigError(RuntimeError):
    """Raised when the configured embedding provider cannot produce real embeddings."""


def _l2_normalize(vec: list[float]) -> list[float]:
    norm = math.sqrt(sum(x * x for x in vec)) or 1.0
    return [x / norm for x in vec]


class HFInferenceEmbedder:
    """Hosted BGE-M3 via the Hugging Face Inference API (feature-extraction pipeline).

    No local model, no torch. Returns L2-normalized 1024-dim vectors (cosine-ready) and fails
    loudly on HTTP errors or dimension mismatch. Never logs input text.
    """

    def __init__(
        self,
        model: str | None = None,
        expected_dim: int | None = None,
        token: str | None = None,
        url_template: str | None = None,
        cache: CacheInterface | None = None,
        timeout_s: float = 60.0,
        batch_size: int = 16,
    ) -> None:
        self.model = model or settings.effective_embed_model
        self.expected_dim = expected_dim or settings.effective_embed_dim
        self.token = (token if token is not None else settings.HF_TOKEN).strip()
        self.url = (url_template or settings.HF_INFERENCE_URL).format(model=self.model)
        self.cache = cache or InMemoryCache()
        self.timeout_s = timeout_s
        self.batch_size = batch_size
        if not self.token:
            raise EmbeddingConfigError(
                "EMBED_PROVIDER=huggingface requires HF_TOKEN in the root .env "
                "(a Hugging Face access token with Inference permission)."
            )

    @staticmethod
    def _pool(item: Any) -> list[float]:
        """Accept a pooled vector [d] or token-level output [[d]...] (mean-pooled)."""
        if item and isinstance(item[0], list):
            if item[0] and isinstance(item[0][0], list):  # [1, tokens, d]
                item = item[0]
            n = len(item)
            return [sum(col) / n for col in zip(*item, strict=True)]
        return [float(x) for x in item]

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []

        results: list[list[float] | None] = [None] * len(texts)
        todo: list[tuple[int, str]] = []
        for idx, text in enumerate(texts):
            cached = self.cache.get(make_embedding_cache_key(text, "huggingface", self.model))
            if cached is not None:
                results[idx] = cached
            else:
                todo.append((idx, text))

        headers = {"Authorization": f"Bearer {self.token}", "Content-Type": "application/json"}
        async with httpx.AsyncClient(timeout=self.timeout_s) as client:
            for start in range(0, len(todo), self.batch_size):
                batch = todo[start : start + self.batch_size]
                try:
                    resp = await client.post(
                        self.url, json={"inputs": [t for _, t in batch]}, headers=headers
                    )
                except Exception as err:
                    raise EmbeddingProviderError(
                        f"Hugging Face embedding request failed: {type(err).__name__}"
                    ) from err
                if resp.status_code != 200:
                    raise EmbeddingProviderError(
                        f"Hugging Face embedding endpoint returned HTTP {resp.status_code} "
                        f"for model '{self.model}'"
                    )
                data = resp.json()
                if not isinstance(data, list) or len(data) != len(batch):
                    raise EmbeddingProviderError(
                        f"Expected {len(batch)} vectors from Hugging Face, got "
                        f"{len(data) if isinstance(data, list) else type(data).__name__}"
                    )
                for (orig_idx, text), item in zip(batch, data, strict=True):
                    vec = _l2_normalize(self._pool(item))
                    if len(vec) != self.expected_dim:
                        raise DimensionMismatchError(
                            f"Embedding model '{self.model}' dimension mismatch: "
                            f"expected {self.expected_dim}, got {len(vec)}."
                        )
                    results[orig_idx] = vec
                    self.cache.set(make_embedding_cache_key(text, "huggingface", self.model), vec)

        return [vec for vec in results if vec is not None]


class Embedder(Protocol):
    """Protocol for embedding generation engines."""

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        """Generates embedding vectors for a batch of strings."""
        ...


class BGEEmbedder:
    """Client for hosted embeddings (e.g., BGE-M3 1024-dim) with caching and validation."""

    def __init__(
        self,
        provider: str | None = None,
        model: str | None = None,
        expected_dim: int | None = None,
        cache: CacheInterface | None = None,
        timeout_s: float = 30.0,
        batch_size: int = 32,
    ) -> None:
        self.provider = provider or settings.effective_embed_provider or "default"
        self.model = model or settings.effective_embed_model
        self.expected_dim = expected_dim or settings.effective_embed_dim
        self.cache = cache or InMemoryCache()
        self.timeout_s = timeout_s
        self.batch_size = batch_size

    def _resolve_api_url_and_key(self) -> tuple[str, str]:
        """Resolves endpoint URL and authorization key based on EMBED_PROVIDER."""
        provider_lower = self.provider.lower()
        if provider_lower == "groq":
            return "https://api.groq.com/openai/v1/embeddings", settings.GROQ_API_KEY
        if provider_lower == "openrouter":
            return "https://openrouter.ai/api/v1/embeddings", settings.OPENROUTER_API_KEY
        # Fallback to OpenRouter or generic OpenAI compatible
        return "https://openrouter.ai/api/v1/embeddings", settings.OPENROUTER_API_KEY

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        """Embeds a list of texts in batches with caching and dimension verification."""
        if not texts:
            return []

        results: list[list[float] | None] = [None] * len(texts)
        uncached_indices: list[int] = []
        uncached_texts: list[str] = []

        # 1. Check cache for each text
        for idx, text in enumerate(texts):
            cache_key = make_embedding_cache_key(text, self.provider, self.model)
            cached_vec = self.cache.get(cache_key)
            if cached_vec is not None:
                if len(cached_vec) != self.expected_dim:
                    raise DimensionMismatchError(
                        f"Cached embedding dimension mismatch for model {self.model}: "
                        f"expected {self.expected_dim}, got {len(cached_vec)}"
                    )
                results[idx] = cached_vec
            else:
                uncached_indices.append(idx)
                uncached_texts.append(text)

        if not uncached_texts:
            return [vec for vec in results if vec is not None]

        # 2. Call embedding API in batches
        url, api_key = self._resolve_api_url_and_key()
        if not api_key or not api_key.strip():
            raise EmbeddingProviderError(
                f"No API key configured for embedding provider '{self.provider}'. "
                "Please set OPENROUTER_API_KEY in your .env file."
            )
        headers = {
            "Authorization": f"Bearer {api_key.strip()}",
            "Content-Type": "application/json",
        }

        async with httpx.AsyncClient(timeout=self.timeout_s) as client:
            for b_start in range(0, len(uncached_texts), self.batch_size):
                b_end = b_start + self.batch_size
                batch_chunk = uncached_texts[b_start:b_end]
                batch_idxs = uncached_indices[b_start:b_end]

                payload = {
                    "model": self.model,
                    "input": batch_chunk,
                }

                try:
                    resp = await client.post(url, json=payload, headers=headers)
                except Exception as err:
                    raise EmbeddingProviderError(f"Embedding request failed: {err}") from err

                if resp.status_code != 200:
                    raise EmbeddingProviderError(
                        f"Embedding provider {self.provider} returned status {resp.status_code}: {resp.text}"
                    )

                data = resp.json()
                items = data.get("data", [])
                if len(items) != len(batch_chunk):
                    raise EmbeddingProviderError(
                        f"Expected {len(batch_chunk)} vectors, received {len(items)}"
                    )

                # 3. Validate dimension and cache
                for text_str, orig_idx, item in zip(batch_chunk, batch_idxs, items, strict=False):
                    vec = item.get("embedding", [])
                    if len(vec) != self.expected_dim:
                        raise DimensionMismatchError(
                            f"Embedding model '{self.model}' dimension mismatch: "
                            f"expected {self.expected_dim}, got {len(vec)}."
                        )
                    results[orig_idx] = vec
                    cache_key = make_embedding_cache_key(text_str, self.provider, self.model)
                    self.cache.set(cache_key, vec)

        return [vec for vec in results if vec is not None]


_HF_MODEL_CACHE: dict[tuple[str, str, str], Any] = {}
_HF_MODEL_LOCK = threading.Lock()


class HuggingFaceBGEEmbedder:
    """Local BGE-M3 via sentence-transformers (EMBED_PROVIDER=local).

    - Pinned revision (EMBED_MODEL_REVISION); device from EMBED_LOCAL_DEVICE (default cpu).
    - The model is loaded once per process (guarded by a lock) and shared by all instances.
    - Texts are encoded in small batches (EMBED_LOCAL_BATCH_SIZE) to bound peak RAM.
    - No fallback: load or inference errors raise EmbeddingProviderError.
    """

    def __init__(
        self,
        model_name: str | None = None,
        expected_dim: int | None = None,
        cache: CacheInterface | None = None,
        device: str | None = None,
        batch_size: int | None = None,
        revision: str | None = None,
    ) -> None:
        self.model_name = model_name or settings.effective_embed_model
        self.expected_dim = expected_dim or settings.effective_embed_dim
        self.cache = cache or InMemoryCache()
        self.batch_size = batch_size or settings.EMBED_LOCAL_BATCH_SIZE
        self.device = device or settings.EMBED_LOCAL_DEVICE or "cpu"
        self.revision = revision if revision is not None else settings.EMBED_MODEL_REVISION

    def _cache_key_model(self) -> str:
        return f"{self.model_name}@{self.revision or 'main'}"

    def _get_model(self) -> Any:
        """Return the process-wide model, loading it on first use (thread-safe)."""
        key = (self.model_name, self.revision, self.device)
        model = _HF_MODEL_CACHE.get(key)
        if model is not None:
            return model
        with _HF_MODEL_LOCK:
            model = _HF_MODEL_CACHE.get(key)
            if model is not None:
                return model
            logger.info(
                "Loading local embedding model '%s' (revision %s) on '%s'...",
                self.model_name,
                self.revision or "main",
                self.device,
            )
            try:
                from sentence_transformers import SentenceTransformer
            except ImportError as exc:
                raise EmbeddingConfigError(
                    "EMBED_PROVIDER=local needs the optional extra: "
                    'install with  uv pip install -e ".[local-embeddings]"  (CPU torch is enough).'
                ) from exc
            try:
                model = SentenceTransformer(
                    self.model_name, device=self.device, revision=self.revision or None
                )
            except Exception as exc:
                raise EmbeddingProviderError(
                    f"Failed to load local embedding model '{self.model_name}' "
                    f"(revision {self.revision or 'main'}): {exc}"
                ) from exc
            _HF_MODEL_CACHE[key] = model
            return model

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        """Embeds texts in batches using local BGE-M3, checking cache and validating 1024-dim output."""
        if not texts:
            return []

        results: list[list[float] | None] = [None] * len(texts)
        uncached_indices: list[int] = []
        uncached_texts: list[str] = []

        # 1. Check cache
        for idx, text in enumerate(texts):
            cache_key = make_embedding_cache_key(text, "local", self._cache_key_model())
            cached_vec = self.cache.get(cache_key)
            if cached_vec is not None:
                if len(cached_vec) != self.expected_dim:
                    raise DimensionMismatchError(
                        f"Cached embedding dimension mismatch for model {self.model_name}: "
                        f"expected {self.expected_dim}, got {len(cached_vec)}"
                    )
                results[idx] = cached_vec
            else:
                uncached_indices.append(idx)
                uncached_texts.append(text)

        if not uncached_texts:
            return [vec for vec in results if vec is not None]

        # 2. Load (first call only) and run inference off the event loop, in small batches.
        import asyncio

        model = await asyncio.to_thread(self._get_model)

        def _encode(batch: list[str]) -> list[list[float]]:
            try:
                embeddings = model.encode(
                    batch,
                    batch_size=self.batch_size,
                    normalize_embeddings=True,
                    show_progress_bar=False,
                    convert_to_numpy=True,
                )
            except Exception as exc:
                raise EmbeddingProviderError(f"Local embedding inference failed: {exc}") from exc
            if hasattr(embeddings, "tolist"):
                return embeddings.tolist()
            return [list(map(float, row)) for row in embeddings]

        raw_vectors: list[list[float]] = []
        for start in range(0, len(uncached_texts), self.batch_size):
            raw_vectors.extend(
                await asyncio.to_thread(_encode, uncached_texts[start : start + self.batch_size])
            )
        if len(raw_vectors) != len(uncached_texts):
            raise EmbeddingProviderError(
                f"Local embedder returned {len(raw_vectors)} vectors for {len(uncached_texts)} texts"
            )

        # 3. Validate dimension and populate cache
        for text_str, orig_idx, vec in zip(
            uncached_texts, uncached_indices, raw_vectors, strict=False
        ):
            if len(vec) != self.expected_dim:
                raise DimensionMismatchError(
                    f"Local Hugging Face model '{self.model_name}' dimension mismatch: "
                    f"expected {self.expected_dim}, got {len(vec)}"
                )
            results[orig_idx] = vec
            cache_key = make_embedding_cache_key(text_str, "local", self._cache_key_model())
            self.cache.set(cache_key, vec)

        return [vec for vec in results if vec is not None]


class FakeEmbedder:
    """Deterministic, zero-network fake embedder for tests and offline validation."""

    def __init__(
        self,
        dim: int | None = None,
        force_dim: int | None = None,
        cache: CacheInterface | None = None,
    ) -> None:
        self.expected_dim = dim or settings.effective_embed_dim
        self.force_dim = force_dim
        self.cache = cache or InMemoryCache()
        self.call_count = 0
        self.texts_embedded: list[str] = []

    def _generate_vector(self, text: str, length: int) -> list[float]:
        """Generates a deterministic unit-normalized float vector from text hash."""
        seed_bytes = hashlib.sha256(text.encode("utf-8")).digest()
        # Expand seed to required length
        repeated = (seed_bytes * ((length * 4 // len(seed_bytes)) + 1))[: length * 4]
        floats: list[float] = []
        for i in range(0, length * 4, 4):
            val = struct.unpack("!f", repeated[i : i + 4])[0]
            if math.isnan(val) or math.isinf(val):
                val = 0.05
            floats.append(val)

        norm = math.sqrt(sum(x * x for x in floats)) or 1.0
        return [round(x / norm, 6) for x in floats]

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []

        results: list[list[float]] = []
        for text in texts:
            cache_key = make_embedding_cache_key(text, "fake", "fake-model")
            cached = self.cache.get(cache_key)
            if cached is not None:
                target_len = len(cached)
                if self.force_dim is not None and target_len != self.expected_dim:
                    raise DimensionMismatchError(
                        f"Dimension mismatch: expected {self.expected_dim}, got {target_len}"
                    )
                results.append(cached)
                continue

            self.call_count += 1
            self.texts_embedded.append(text)
            vec_length = self.force_dim if self.force_dim is not None else self.expected_dim
            if vec_length != self.expected_dim:
                raise DimensionMismatchError(
                    f"Embedding dimension mismatch: expected {self.expected_dim}, got {vec_length}"
                )

            vec = self._generate_vector(text, vec_length)
            self.cache.set(cache_key, vec)
            results.append(vec)

        return results


HOSTED_HF_PROVIDERS = ("huggingface", "hf", "hf-inference")
LOCAL_PROVIDERS = ("local", "sentence-transformers")


def get_embedder() -> Embedder:
    """Return the configured embedder. Never silently degrades to fake vectors.

    - huggingface | hf | hf-inference -> hosted BGE-M3 (HF Inference API, needs HF_TOKEN)
    - openrouter | groq               -> OpenAI-compatible /embeddings (needs provider key)
    - local | sentence-transformers   -> local model (optional extra: pip install -e ".[local-embeddings]")
    - fake                            -> deterministic hash vectors, only if ALLOW_FAKE_EMBEDDER=true
    Anything else raises EmbeddingConfigError with a clear message.
    """
    provider = settings.effective_embed_provider

    if provider == "fake":
        if not settings.ALLOW_FAKE_EMBEDDER:
            raise EmbeddingConfigError(
                "EMBED_PROVIDER=fake produces non-semantic vectors and is only allowed in tests "
                "(ALLOW_FAKE_EMBEDDER=true). Use EMBED_PROVIDER=huggingface with HF_TOKEN."
            )
        return FakeEmbedder(dim=settings.effective_embed_dim)

    if provider in HOSTED_HF_PROVIDERS:
        return HFInferenceEmbedder(
            model=settings.effective_embed_model,
            expected_dim=settings.effective_embed_dim,
        )

    if provider in LOCAL_PROVIDERS:
        try:
            import sentence_transformers  # noqa: F401
        except ImportError as exc:
            raise EmbeddingConfigError(
                "EMBED_PROVIDER=local needs the optional 'local-embeddings' extra "
                "(sentence-transformers + torch), which is not installed."
            ) from exc
        return HuggingFaceBGEEmbedder(
            model_name=settings.effective_embed_model,
            expected_dim=settings.effective_embed_dim,
        )

    if provider in ("openrouter", "groq"):
        key = settings.OPENROUTER_API_KEY if provider == "openrouter" else settings.GROQ_API_KEY
        if not key:
            raise EmbeddingConfigError(
                f"EMBED_PROVIDER={provider} requires {provider.upper()}_API_KEY to be set."
            )
        return BGEEmbedder(
            provider=provider,
            model=settings.effective_embed_model,
            expected_dim=settings.effective_embed_dim,
        )

    raise EmbeddingConfigError(
        f"Unknown or empty EMBED_PROVIDER '{provider}'. Set EMBED_PROVIDER=huggingface and HF_TOKEN."
    )


def validate_embedding_config() -> None:
    """Fail fast at startup if real embeddings are not configured."""
    get_embedder()
