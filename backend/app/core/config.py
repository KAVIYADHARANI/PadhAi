"""Core configuration module for PadhAI backend.

Reads configuration from environment variables and provides sensible defaults.
All brand strings are strictly sourced from here per brand rules.

env_file resolution
-------------------
env_file paths are resolved relative to *this file*, not the process CWD.
This means the root `.env` / `.env.local` are found correctly whether
uvicorn is started from `backend/`, the project root, or via Docker.
Process-level environment variables always take precedence over the file.
"""

from pathlib import Path

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Project root is two levels up: backend/app/core/ → backend/app/ → backend/ → root
_PROJECT_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    """Application settings schema matching README section 17."""

    model_config = SettingsConfigDict(
        # Resolved from project root so the file is found regardless of CWD.
        env_file=(
            str(_PROJECT_ROOT / ".env"),
            str(_PROJECT_ROOT / ".env.local"),
        ),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Brand
    PRODUCT_NAME: str = Field(default="PadhAI", description="Platform brand name")
    MASCOT_NAME: str = Field(default="Parama-AI", description="Mascot character name")

    @field_validator(
        "GOOGLE_APPLICATION_CREDENTIALS",
        "FIREBASE_AUTH_EMULATOR_HOST",
        "MODEL_VISION",
        "RETRIEVAL_MIN_SCORE",
        "FALLBACK_SCOPE_THRESHOLD",
        "S3_ENDPOINT_URL",
        "S3_BUCKET_NAME",
        "S3_ACCESS_KEY_ID",
        "S3_SECRET_ACCESS_KEY",
        "SENTRY_DSN",
        mode="before",
    )
    @classmethod
    def _empty_str_to_none(cls, v: object) -> object:
        """Coerce empty strings in .env to None for all optional fields.

        pydantic-settings passes the raw string from the env-file before
        type coercion.  An empty string is not a valid float or path, so we
        normalise it to None here, matching the declared ``X | None`` types.
        """
        if v == "":
            return None
        return v

    # Database
    DATABASE_URL: str = Field(
        default="postgresql+psycopg://padhai:padhai@localhost:5432/padhai",
        description="SQLAlchemy database connection URI",
    )

    # Auth (Firebase)
    FIREBASE_PROJECT_ID: str = Field(default="padhai-a5585", description="Firebase Project ID")
    GOOGLE_APPLICATION_CREDENTIALS: str | None = Field(
        default=None,
        description=(
            "Absolute path to a Firebase Admin SDK service-account key JSON file. "
            "Leave unset in production when running on GCP (ADC is used instead). "
            "Never use a Docker secrets path on Windows dev."
        ),
    )
    FIREBASE_AUTH_EMULATOR_HOST: str | None = Field(
        default=None, description="Firebase Auth emulator host (e.g. localhost:9099)"
    )

    # CORS
    CORS_ORIGINS: list[str] = Field(
        default=[
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:3000",
            "http://127.0.0.1:3000",
        ],
        description="Allowed CORS origins",
    )

    # LLM Gateway
    LLM_CHAIN: str = Field(
        default="openrouter,groq,cerebras,google",
        description="Ordered failover provider chain",
    )
    OPENROUTER_API_KEY: str = Field(default="", description="OpenRouter API Key")
    GROQ_API_KEY: str = Field(default="", description="Groq API Key")
    CEREBRAS_API_KEY: str = Field(default="", description="Cerebras API Key")
    GOOGLE_API_KEY: str = Field(default="", description="Google AI Studio API Key")

    # Web Research & YouTube Discovery
    YOUTUBE_API_KEY: str = Field(default="", description="YouTube Data API v3 Key")
    WEB_SEARCH_PROVIDER: str = Field(
        default="duckduckgo", description="Web search provider: duckduckgo | tavily | mock"
    )
    TAVILY_API_KEY: str = Field(default="", description="Tavily Search API Key")
    BRAVE_API_KEY: str = Field(default="", description="Brave Search API Key")

    MODEL_SMART: str = Field(
        default="groq:llama-3.3-70b-versatile|openrouter:meta-llama/llama-3.3-70b-instruct|google:gemini-1.5-pro|cerebras:llama3.3-70b",
        description="Smart model slug mappings per provider",
    )
    MODEL_FAST: str = Field(
        default="groq:llama-3.1-8b-instant|openrouter:meta-llama/llama-3.1-8b-instruct|google:gemini-1.5-flash|cerebras:llama3.1-8b",
        description="Fast model slug mappings per provider",
    )
    MODEL_VISION: str | None = Field(
        default=None, description="Vision model slug for handwriting fallback"
    )

    LLM_TIMEOUT_S: int = Field(default=30, description="Per-call LLM timeout in seconds")
    LLM_MAX_RETRIES: int = Field(default=2, description="Max retries for LLM calls")
    USER_DAILY_LLM_CALLS: int = Field(default=150, description="Daily call quota per user")
    REQUEST_MAX_LLM_CALLS: int = Field(default=6, description="Max LLM calls per request")

    # Embeddings
    EMBED_PROVIDER: str = Field(default="", description="Hosted provider for BGE-M3")
    EMBED_MODEL: str = Field(default="BAAI/bge-m3", description="Embedding model name")
    EMBED_DIM: int = Field(default=1024, description="Vector dimension")
    EMBEDDING_PROVIDER: str | None = Field(
        default=None, description="Hugging Face or custom provider name"
    )
    EMBEDDING_MODEL_NAME: str | None = Field(
        default=None, description="Hugging Face embedding model name"
    )
    EMBEDDING_DIMENSION: int | None = Field(default=None, description="Embedding vector dimension")
    USE_HALFVEC: bool = Field(default=True, description="Use halfvec(1024) instead of vector(1024)")
    HF_TOKEN: str = Field(
        default="", description="Hugging Face access token for hosted BGE-M3 (EMBED_PROVIDER=huggingface)"
    )
    HF_INFERENCE_URL: str = Field(
        default="https://router.huggingface.co/hf-inference/models/{model}/pipeline/feature-extraction",
        description="Hosted feature-extraction endpoint; {model} is replaced by EMBED_MODEL",
    )
    EMBED_MODEL_REVISION: str = Field(
        default="5617a9f61b028005a4858fdac845db406aefb181",
        description="Pinned Hugging Face commit of EMBED_MODEL for local loading (BAAI/bge-m3, 2024-07-03)",
    )
    EMBED_LOCAL_BATCH_SIZE: int = Field(
        default=8, description="Texts per forward pass for the local embedder (keeps CPU RAM bounded)"
    )
    EMBED_LOCAL_DEVICE: str = Field(default="cpu", description="torch device for the local embedder")
    ALLOW_FAKE_EMBEDDER: bool = Field(
        default=False,
        description="Permit EMBED_PROVIDER=fake (hash vectors, not semantic). Tests/offline evals only.",
    )

    @property
    def effective_embed_provider(self) -> str:
        return (self.EMBEDDING_PROVIDER or self.EMBED_PROVIDER or "").strip().lower()

    @property
    def effective_embed_model(self) -> str:
        return self.EMBEDDING_MODEL_NAME or self.EMBED_MODEL or "BAAI/bge-m3"

    @property
    def effective_embed_dim(self) -> int:
        return self.EMBEDDING_DIMENSION or self.EMBED_DIM or 1024

    # OCR (Indra)
    OCR_BACKEND: str = Field(default="indra", description="OCR backend engine")
    INDRA_OCR_MODEL_DIR: str = Field(
        default="/models/indra-ocr", description="Local path for baked Indra weights"
    )
    OCR_MODE: str = Field(default="auto", description="auto | ocr | text")
    OCR_THREADS: int = Field(default=2, description="Worker thread count for OCR")
    OCR_MATH: bool = Field(default=False, description="Enable slower math OCR mode")
    OCR_MIN_LINE_CONF: float = Field(default=0.80, description="Minimum line confidence threshold")
    OCR_VLM_FALLBACK: bool = Field(
        default=False, description="Fallback to vision LLM on low confidence"
    )
    MAX_UPLOAD_MB: int = Field(default=25, description="Max upload size in megabytes")
    MAX_PAGES_PER_DOC: int = Field(default=300, description="Max pages per document")

    # Router and Guardrails
    ROUTER_MIN_CONFIDENCE: float = Field(
        default=0.6, description="Minimum confidence for router execution"
    )
    ROUTER_CONFIRM_BELOW: float = Field(
        default=0.8,
        description="Confidence threshold below which write agents require confirmation",
    )
    RETRIEVAL_MIN_SCORE: float | None = Field(
        default=None, description="Retrieval sufficiency gate score threshold"
    )
    FALLBACK_ENABLED: bool = Field(
        default=False,
        description="Answer in-course questions the notes do not cover from general knowledge, labelled",
    )
    FALLBACK_SCOPE_THRESHOLD: float | None = Field(
        default=None,
        description="Min cosine(question, course topic) to count as in-course; required if FALLBACK_ENABLED",
    )

    @model_validator(mode="after")
    def _fallback_needs_threshold(self) -> "Settings":
        if self.FALLBACK_ENABLED and self.FALLBACK_SCOPE_THRESHOLD is None:
            raise ValueError(
                "FALLBACK_ENABLED=true needs FALLBACK_SCOPE_THRESHOLD. There is no default: "
                "the threshold has to be tuned on labelled questions."
            )
        return self

    # Persona
    PERSONA_PACK: str = Field(
        default="tanglish", description="Active persona pack: tanglish | english"
    )
    PERSONA_DEFAULT_TONE: str = Field(default="balanced", description="Default tone setting")
    PERSONA_ADDRESS_TERM: str = Field(default="boss", description="Default address term")

    # Storage Backend
    STORAGE_BACKEND: str = Field(default="local", description="Storage backend: local | s3")
    STORAGE_LOCAL_DIR: str = Field(
        default="./storage", description="Local file storage root directory"
    )
    S3_ENDPOINT_URL: str | None = Field(default=None, description="S3 / R2 endpoint URL")
    S3_BUCKET_NAME: str | None = Field(default=None, description="S3 bucket name")
    S3_ACCESS_KEY_ID: str | None = Field(default=None, description="S3 access key")
    S3_SECRET_ACCESS_KEY: str | None = Field(default=None, description="S3 secret key")

    # Observability & Error Monitoring
    SENTRY_DSN: str | None = Field(default=None, description="Sentry DSN for error monitoring")
    SENTRY_ENVIRONMENT: str = Field(default="production", description="Sentry environment")

    # Rate Limiting & User Quotas (Requests per minute per user)
    RATE_LIMIT_CHAT_RPM: int = Field(default=20, description="Chat requests per minute per user")
    RATE_LIMIT_UPLOAD_RPM: int = Field(default=5, description="Document uploads per minute per user")
    RATE_LIMIT_BUDDY_RPM: int = Field(default=60, description="Buddy requests per minute per user")
    RATE_LIMIT_GENERATE_RPM: int = Field(
        default=10, description="AI generation requests (quiz, flashcards, roadmap, lessons) per minute per user"
    )


settings = Settings()
