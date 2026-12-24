"""Paper 1 harness: run one condition over a human-written question set and save everything.

Needs Postgres + pgvector, EMBED_PROVIDER=local (BGE-M3, pinned revision) and courses that were
already uploaded through the app. It refuses the fake embedder and SQLite. It writes nothing to
the database. Nothing here computes a metric: scripts/analyse_paper1.py does that.

Run from the repository root with the backend virtual environment, for example:

    # retrieval and gate signals only (no AI calls); also the input for calibration
    python scripts/eval_paper1.py --dataset paper1_data/questions.jsonl
        --retrieval hybrid --gate off --rewrite off --generation none

    # the gate as it is today, with answers
    ... --gate current --generation with_retrieval --provider openrouter

    # calibrated gate with leave-one-course-out thresholds, plus the labelled fallback
    ... --gate calibrated --gate-signal dense --calibration paper1_results/calibration.json
        --fallback on --provider openrouter

What differs from a chat message in the app (also saved in run.json):
- The router and the input guard are skipped: every question goes to the tutor. Rows record
  whether the app would have taken another path.
- The keyword score is computed from chunk text in the query. The app reads chunks.tsv instead.
- One provider, no failover. Temperature is a flag (default 0; the app uses 0.2).
- guard_out's checks run, but no guardrail event or usage row is stored.
- In full runs, an identical request (same model, settings and text) reuses the answer saved by
  an earlier run, with its tokens and latency. Repeats (--repeats) are always asked again.
"""

from __future__ import annotations

import argparse
import asyncio
import datetime
import hashlib
import importlib.metadata
import json
import platform
import random
import re
import subprocess
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path
from types import SimpleNamespace
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
for entry in (ROOT / "backend", ROOT / "scripts"):
    if str(entry) not in sys.path:
        sys.path.insert(0, str(entry))

from paper1_common import (  # noqa: E402
    ConvexParams,
    append_jsonl,
    convex_signal,
    dense_signal,
    read_jsonl,
    sha256_file,
    validate_dataset,
    write_json,
)
from sqlalchemy import text  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.ai.embedding.embedder import (  # noqa: E402
    LOCAL_PROVIDERS,
    Embedder,
    HuggingFaceBGEEmbedder,
)
from app.ai.embedding.reembed import _cosine, looks_fake  # noqa: E402
from app.ai.guardrails.input_guard import check_input_guardrails  # noqa: E402
from app.ai.guardrails.output_guard import cited_pages  # noqa: E402
from app.ai.harness.cache import InMemoryCache  # noqa: E402
from app.ai.harness.exceptions import ProviderUnavailableError  # noqa: E402
from app.ai.harness.gateway import LLMGateway  # noqa: E402
from app.ai.tutor.fallback import (  # noqa: E402
    ANY_CITATION_PATTERN,
    answer_from_general_knowledge,
    course_info,
    format_fallback_answer,
    scope_similarity,
)
from app.ai.tutor.graph import (  # noqa: E402
    INSUFFICIENT_REFUSAL,
    build_answer_messages,
    finalize_answer,
    rewrite_query,
)
from app.core.config import settings  # noqa: E402
from app.db.models import Chunk, Course, Document, Topic  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.persona.prompt_builder import build_general_knowledge_prompt  # noqa: E402
from app.retrieval.search import SearchResult, hybrid_search, is_broad_query  # noqa: E402
from app.retrieval.sufficiency import check_sufficiency  # noqa: E402

RESULTS_DIR = ROOT / "paper1_results"
CANDIDATES = 25  # per list, as in hybrid_search
PINNED_MODEL = "BAAI/bge-m3"
MIN_REEMBED_COSINE = 0.99
RETRY_WAIT_S = 35.0  # longer than the gateway's 30 s circuit-breaker recovery
MAX_WAITS = 3
MAX_CONSECUTIVE_ERRORS = 3


class SetupError(RuntimeError):
    """The environment or the options do not allow a valid run."""


class NoCache(InMemoryCache):
    """Never hits, so repeated questions keep a real embedding latency."""

    def get(self, key: str) -> Any | None:
        return None


# --- options -------------------------------------------------------------------------------


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Run one Paper 1 condition over a question set and save every detail."
    )
    p.add_argument("--dataset", type=Path, required=True)
    p.add_argument("--purpose", choices=["dry_run", "full"], default="dry_run",
                   help="dry_run results are never reported; full needs committed code")
    p.add_argument("--course-map", action="append", default=[], metavar="LABEL=ID",
                   help="dataset course_id to database course id; not needed if they are equal")
    p.add_argument("--retrieval", choices=["keyword", "vector", "hybrid"], default="hybrid")
    p.add_argument("--fts-config", choices=["english", "simple"], default="english")
    p.add_argument("--top-k", type=int, choices=[3, 6, 10], default=6)
    p.add_argument("--gate", choices=["off", "current", "calibrated"], default="current")
    p.add_argument("--gate-signal", choices=["dense", "convex"], default="dense",
                   help="calibrated gate only")
    p.add_argument("--calibration", type=Path,
                   help="leave-one-course-out thresholds from: analyse_paper1.py calibrate")
    p.add_argument("--threshold", type=float, help="one fixed gate threshold (dry runs)")
    p.add_argument("--alpha", type=float, help="convex signal with --threshold: dense weight")
    p.add_argument("--bounds", type=float, nargs=4, metavar=("DMIN", "DMAX", "KMIN", "KMAX"),
                   help="convex signal with --threshold: fixed normalisation bounds")
    p.add_argument("--rewrite", choices=["on", "off"], default="on",
                   help="one keyword rewrite when the gate says insufficient, as in the app")
    p.add_argument("--generation", choices=["with_retrieval", "without_retrieval", "none"],
                   default="with_retrieval")
    p.add_argument("--closed-book-prompt", choices=["general", "production"], default="general",
                   help="without_retrieval only. production = the tutor prompt with no chunks, "
                        "which tells the model to decline")
    p.add_argument("--fallback", choices=["on", "off"], default="off")
    p.add_argument("--scope-threshold", type=float, help="one fixed scope threshold (dry runs)")
    p.add_argument("--provider", help="the one LLM provider to use, e.g. openrouter or groq")
    p.add_argument("--temperature", type=float, default=0.0)
    p.add_argument("--repeats", type=int, default=1)
    p.add_argument("--sample", type=int, help="random subset, for the run-to-run check")
    p.add_argument("--seed", type=int, default=0)
    p.add_argument("--output-dir", type=Path, default=RESULTS_DIR)
    p.add_argument("--resume", metavar="RUN_ID", help="finish an interrupted run")
    args = p.parse_args(argv)
    check_options(args)
    return args


def needs_llm(args: argparse.Namespace) -> bool:
    return args.generation != "none" or (args.rewrite == "on" and args.gate != "off")


def check_options(args: argparse.Namespace) -> None:
    """Refuse combinations that would not mean what they say."""

    def need(condition: bool, message: str) -> None:
        if not condition:
            raise SetupError(message)

    fixed = args.threshold is not None
    if args.gate == "calibrated":
        need(fixed != (args.calibration is not None),
             "--gate calibrated needs exactly one of --calibration or --threshold")
        if fixed and args.gate_signal == "convex":
            need(args.alpha is not None and args.bounds is not None,
                 "--gate-signal convex with --threshold also needs --alpha and --bounds")
    else:
        need(not fixed, "--threshold is only for --gate calibrated")
    if args.generation == "without_retrieval":
        need(args.gate == "off" and args.fallback == "off",
             "--generation without_retrieval needs --gate off and --fallback off")
    if args.fallback == "on":
        need(args.gate != "off", "--fallback on needs a gate: it runs only on 'insufficient'")
        need(args.generation == "with_retrieval",
             "--fallback on needs --generation with_retrieval")
        need((args.scope_threshold is None) != (args.calibration is None),
             "--fallback on needs exactly one of --calibration or --scope-threshold")
    else:
        need(args.scope_threshold is None, "--scope-threshold is only for --fallback on")
    need(args.calibration is None or args.gate == "calibrated" or args.fallback == "on",
         "--calibration is not used by these options")
    need(not needs_llm(args) or bool(args.provider), "This run calls an LLM: name one --provider")
    need(args.repeats >= 1, "--repeats must be at least 1")
    need(args.sample is None or args.sample >= 1, "--sample must be at least 1")
    if args.purpose == "full":
        need(not fixed and args.scope_threshold is None,
             "--purpose full needs --calibration: thresholds must be leave-one-course-out")


# --- per-course parameters -----------------------------------------------------------------


@dataclass
class GateParams:
    threshold: float | None = None
    convex: ConvexParams | None = None
    scope_threshold: float | None = None
    tuned_on: list[str] | None = None  # None: fixed by hand


def gate_params(
    args: argparse.Namespace, labels: list[str], dataset_sha: str
) -> tuple[dict[str, GateParams], dict[str, Any] | None]:
    """Gate and scope thresholds for each course, from the calibration file or the flags."""
    if args.calibration is None:
        convex = None
        if args.gate == "calibrated" and args.gate_signal == "convex":
            convex = ConvexParams(args.alpha, *args.bounds)
        fixed = GateParams(args.threshold, convex, args.scope_threshold)
        return dict.fromkeys(labels, fixed), None

    calibration = json.loads(args.calibration.read_text(encoding="utf-8"))
    if calibration["dataset_sha256"] != dataset_sha:
        raise SetupError("The calibration file was made from a different dataset.")
    if args.gate_signal == "convex" and calibration["fts_config"] != args.fts_config:
        raise SetupError("The calibration file was made with another --fts-config.")
    if args.purpose == "full" and calibration["purpose"] != "full":
        raise SetupError("A full run cannot use a calibration made from a dry run.")
    params: dict[str, GateParams] = {}
    for label in labels:
        fold = calibration["folds"].get(label)
        if fold is None:
            raise SetupError(f"The calibration file has no held-out fold for course {label}.")
        if label in fold["tuned_on"]:
            raise SetupError(f"Course {label} was used to tune its own threshold.")
        entry = GateParams(tuned_on=fold["tuned_on"])
        if args.gate == "calibrated":
            signal = fold[args.gate_signal]
            entry.threshold = signal["threshold"]
            if args.gate_signal == "convex":
                entry.convex = ConvexParams(**signal["params"])
        if args.fallback == "on":
            if fold["scope"] is None:
                raise SetupError(f"No scope threshold for course {label}: no G or O rows to tune on.")
            entry.scope_threshold = fold["scope"]["threshold"]
        params[label] = entry
    return params, calibration


# --- environment checks --------------------------------------------------------------------


@dataclass
class EvalCourse:
    label: str
    id: int
    user_id: int
    info: dict[str, Any] = field(default_factory=dict)


def check_environment(db: Session) -> None:
    """Refuse SQLite, the fake embedder and unpinned models."""
    dialect = db.get_bind().dialect.name
    if dialect != "postgresql":
        raise SetupError(f"This evaluation needs Postgres with pgvector, not {dialect}.")
    if not db.execute(text("SELECT 1 FROM pg_extension WHERE extname = 'vector'")).scalar():
        raise SetupError("The pgvector extension is not installed in this database.")
    provider = settings.effective_embed_provider
    if provider not in LOCAL_PROVIDERS:
        raise SetupError(f"Set EMBED_PROVIDER=local (it is '{provider or 'empty'}').")
    if settings.effective_embed_model != PINNED_MODEL:
        raise SetupError(f"The embedding model must be {PINNED_MODEL}.")
    if not re.fullmatch(r"[0-9a-f]{40}", settings.EMBED_MODEL_REVISION or ""):
        raise SetupError("EMBED_MODEL_REVISION must be a full commit hash.")


def resolve_courses(args: argparse.Namespace, labels: list[str], db: Session) -> list[EvalCourse]:
    mapping: dict[str, int] = {}
    for item in args.course_map:
        label, _, value = item.partition("=")
        if not label or not value.isdigit():
            raise SetupError(f"--course-map must look like LABEL=ID, not '{item}'")
        mapping[label] = int(value)
    courses = []
    for label in labels:
        if label not in mapping and not label.isdigit():
            raise SetupError(f"Course '{label}' is not a database id: add --course-map {label}=ID")
        course = db.get(Course, mapping[label] if label in mapping else int(label))
        if course is None:
            raise SetupError(f"Course '{label}' does not exist in this database.")
        courses.append(EvalCourse(label, course.id, course.user_id))
    if len({c.id for c in courses}) != len(courses):
        raise SetupError("Two dataset courses point to the same database course.")
    return courses


async def check_corpus(
    course: EvalCourse, rows: list[dict[str, Any]], db: Session, embedder: Embedder
) -> None:
    """Check the stored chunks are usable and describe them (no note text) for run.json."""
    scope = (Chunk.course_id == course.id, Chunk.user_id == course.user_id)
    documents = (
        db.query(Document)
        .filter(Document.course_id == course.id, Document.user_id == course.user_id)
        .order_by(Document.id)
        .all()
    )
    unfinished = [d.id for d in documents if d.status != "ready"]
    if unfinished or not documents:
        raise SetupError(f"Course {course.label}: documents not ready: {unfinished or 'none'}")
    if len(documents) > 1:
        # gold_pages, retrieval hits and [doc p.N] citations all use the page number alone.
        raise SetupError(
            f"Course {course.label} has {len(documents)} documents, so 'page 3' is ambiguous. "
            "Merge the PDFs into one file and upload that."
        )
    chunks = db.query(Chunk).filter(*scope).order_by(Chunk.id).all()
    if not chunks or any(c.embedding is None for c in chunks):
        raise SetupError(f"Course {course.label}: chunks or embeddings are missing.")
    vectors = [[float(x) for x in c.embedding] for c in chunks]
    if any(looks_fake(c.text, v) for c, v in zip(chunks, vectors, strict=True)):
        raise SetupError(f"Course {course.label}: some chunks have fake-embedder vectors.")
    picks = sorted({0, len(chunks) // 2, len(chunks) - 1})
    fresh = await embedder.embed_texts([chunks[i].text for i in picks])
    worst = min(_cosine(vectors[i], v) for i, v in zip(picks, fresh, strict=True))
    if worst < MIN_REEMBED_COSINE:
        raise SetupError(
            f"Course {course.label}: stored vectors do not match the pinned model "
            f"(cosine {worst:.3f}). Upload the document again with EMBED_PROVIDER=local."
        )
    pages = documents[0].pages or 0
    too_high = [r["id"] for r in rows if any(p > pages for p in r.get("gold_pages") or [])]
    if too_high:
        raise SetupError(f"Course {course.label} has {pages} pages; gold_pages too high: {too_high}")

    digest = hashlib.sha256()
    for chunk in chunks:
        digest.update(f"{chunk.page}\x1f{chunk.heading_path}\x1f{chunk.text}\x1e".encode())
    topics = db.query(Topic).filter(Topic.course_id == course.id).all()
    course.info = {
        "course_id": course.label,
        "db_course_id": course.id,
        "pages": pages,
        "pages_ocr": documents[0].pages_ocr,
        "chunks": len(chunks),
        "pages_with_chunks": len({c.page for c in chunks}),
        "content_sha256": digest.hexdigest(),
        "stored_tsv_rows": db.query(Chunk).filter(*scope, Chunk.tsv.isnot(None)).count(),
        "reembed_min_cosine": round(worst, 5),
        "topics": len(topics),
        "topics_with_description": sum(bool(t.description) for t in topics),
        "topic_grouping": sorted({t.grouping_method or "unknown" for t in topics}),
    }


def git(*command: str) -> str:
    return subprocess.run(
        ["git", *command], cwd=ROOT, capture_output=True, text=True, check=True
    ).stdout.strip()


CODE_PATHS = ("backend/app", "scripts/eval_paper1.py", "scripts/paper1_common.py")


def code_version() -> dict[str, Any]:
    """The commit, and a hash of the evaluated code that later result commits do not change."""
    trees = [git("ls-tree", "HEAD", path) for path in CODE_PATHS]
    return {
        "commit": git("rev-parse", "HEAD"),
        "code_sha256": hashlib.sha256("\n".join(trees).encode()).hexdigest(),
        "uncommitted_code": bool(git("status", "--porcelain", "--", *CODE_PATHS)),
    }


# --- retrieval -----------------------------------------------------------------------------


def all_scores(
    db: Session, course: EvalCourse, query: str, vector: list[float], fts_config: str
) -> dict[int, dict[str, Any]]:
    """Exact dense and keyword score of every chunk in the course (no index, no cut-off)."""
    rows = db.execute(
        text(
            """
            SELECT id, page, 1 - (embedding <=> :vec) AS dense,
                   CASE WHEN doc @@ q THEN ts_rank_cd(doc, q) ELSE 0 END AS keyword
            FROM (SELECT id, page, embedding,
                         to_tsvector(CAST(:cfg AS regconfig),
                                     coalesce(heading_path, '') || ' ' || text) AS doc,
                         plainto_tsquery(CAST(:cfg AS regconfig), :query) AS q
                  FROM chunks WHERE user_id = :user_id AND course_id = :course_id) c
            """
        ),
        {
            "vec": str(vector),
            "cfg": fts_config,
            "query": query,
            "user_id": course.user_id,
            "course_id": course.id,
        },
    )
    return {
        r.id: {
            "chunk_id": r.id,
            "page": r.page,
            "dense": round(float(r.dense), 6),
            "keyword": round(float(r.keyword), 6),
        }
        for r in rows
    }


def candidate_pool(scores: dict[int, dict[str, Any]]) -> list[dict[str, Any]]:
    """Top 25 by dense score plus top 25 by keyword score: the pool the gate signals use."""
    items = list(scores.values())
    dense = sorted(items, key=lambda c: (-c["dense"], c["chunk_id"]))[:CANDIDATES]
    keyword = sorted(
        (c for c in items if c["keyword"] > 0), key=lambda c: (-c["keyword"], c["chunk_id"])
    )[:CANDIDATES]
    return list({c["chunk_id"]: c for c in dense + keyword}.values())


@dataclass
class Round:
    """One search: the original question or its rewrite."""

    results: list[SearchResult]
    record: dict[str, Any]
    sufficient: bool
    embed_ms: float
    search_ms: float


async def search_round(
    args: argparse.Namespace,
    query: str,
    course: EvalCourse,
    params: GateParams,
    db: Session,
    embedder: Embedder,
) -> tuple[Round, list[float]]:
    start = time.perf_counter()
    vector = (await embedder.embed_texts([query]))[0]
    embedded = time.perf_counter()
    results = hybrid_search(
        query_text=query,
        query_vector=vector,
        course_id=course.id,
        user_id=course.user_id,
        db=db,
        limit=args.top_k,
        fts_config=args.fts_config,
        dense_candidates=0 if args.retrieval == "keyword" else CANDIDATES,
        lexical_candidates=0 if args.retrieval == "vector" else CANDIDATES,
    )
    searched = time.perf_counter()

    # Diagnostics below are not part of the measured latency.
    scores = all_scores(db, course, query, vector, args.fts_config)
    pool = candidate_pool(scores)
    if args.gate == "off":
        score, threshold, sufficient = None, None, True
    elif args.gate == "current":
        decision = check_sufficiency(results)
        score, threshold = decision.best_score, decision.threshold
        sufficient = decision.is_sufficient
    else:
        score = convex_signal(pool, params.convex) if params.convex else dense_signal(pool)
        threshold = params.threshold
        # Without results there is nothing to answer from, whatever the score says.
        sufficient = bool(results) and score >= threshold
    record = {
        "query": query,
        "retrieved": [
            {
                "rank": rank,
                "chunk_id": r.chunk_id,
                "page": r.page,
                "rrf": r.score,
                "dense": scores[r.chunk_id]["dense"],
                "keyword": scores[r.chunk_id]["keyword"],
                "dense_rank": r.dense_rank,
                "keyword_rank": r.lexical_rank,
            }
            for rank, r in enumerate(results, start=1)
        ],
        "candidates": pool,
        "top_rrf": results[0].score if results else 0.0,
        "top_dense": dense_signal(pool),
        "top_keyword": max((c["keyword"] for c in pool), default=0.0),
        "gate_score": score,
        "gate_threshold": threshold,
        "gate_sufficient": sufficient,
    }
    embed_ms = (embedded - start) * 1000
    return Round(results, record, sufficient, embed_ms, (searched - embedded) * 1000), vector


# --- generation ----------------------------------------------------------------------------


class RecordingGateway:
    """Passes calls to one pinned provider and records tokens, latency and the serving model.

    saved_answers: file with the answers to reuse; None asks the provider every time.
    """

    def __init__(self, gateway: LLMGateway, saved_answers: Path | None = None) -> None:
        self.gateway = gateway
        self.saved_answers = saved_answers
        self.calls: list[dict[str, Any]] = []

    async def chat_completion(self, **kwargs: Any) -> Any:
        provider = self.gateway.chain[0]
        request = [provider, self.gateway.resolve_model_slug(provider, kwargs["role"]), kwargs]
        # Only the hash is saved: the request holds note text.
        key = hashlib.sha256(json.dumps(request, sort_keys=True).encode()).hexdigest()
        if self.saved_answers and self.saved_answers.exists():
            for saved in read_jsonl(self.saved_answers):
                if saved["request_sha256"] == key:
                    self.calls.append({**saved["call"], "reused": True})
                    return SimpleNamespace(text=saved["text"])
        for attempt in range(MAX_WAITS + 1):
            try:
                response = await self.gateway.chat_completion(**kwargs)
                break
            except ProviderUnavailableError:
                if attempt == MAX_WAITS:
                    raise
                print(f"  provider unavailable, waiting {RETRY_WAIT_S:.0f} s", flush=True)
                await asyncio.sleep(RETRY_WAIT_S)
        raw = response.raw_response or {}
        self.calls.append(
            {
                "role": str(kwargs["role"]),
                "provider": response.provider,
                "model": response.model,
                "served_model": raw.get("model"),
                "served_by": raw.get("provider"),  # OpenRouter names the upstream host here
                "tokens_in": response.tokens_in,
                "tokens_out": response.tokens_out,
                "latency_ms": round(response.latency_ms, 1),
                "retries": response.retries,
                "reused": False,
            }
        )
        if self.saved_answers:
            append_jsonl(
                self.saved_answers,
                {"request_sha256": key, "text": response.text, "call": self.calls[-1]},
            )
        return response


def finish_grounded(raw: str, results: list[SearchResult]) -> dict[str, Any]:
    """guard_out's checks, mapped to the paper's three actions."""
    final = finalize_answer(raw, results)
    status = final["grounding_status"]
    action, reason = {
        "grounded": ("answer", "answered"),
        "insufficient": ("abstain", "model_decline"),
        "unverified": ("abstain", "citation_check"),
    }[status]
    return {
        "action": action,
        "action_reason": reason,
        "grounding_status": status,
        "answer_text": final["clean_answer"],
        "citations": final["citations"],
        # The excerpt is note text: leave it out of files that get committed.
        "sources": [
            {k: s[k] for k in ("document_id", "page", "chunk_id")} for s in final["sources"]
        ],
    }


def outcome_without_notes(action: str, reason: str, status: str, answer: str) -> dict[str, Any]:
    return {
        "action": action,
        "action_reason": reason,
        "grounding_status": status,
        "answer_text": answer,
        "citations": [],
        "sources": [],
    }


def abstain(reason: str) -> dict[str, Any]:
    return outcome_without_notes("abstain", reason, "insufficient", INSUFFICIENT_REFUSAL)


async def run_question(
    args: argparse.Namespace,
    row: dict[str, Any],
    repeat: int,
    course: EvalCourse,
    params: GateParams,
    db: Session,
    embedder: Embedder,
    topic_embedder: Embedder,
    gateway: LLMGateway | None,
) -> dict[str, Any]:
    """Run one question through the chosen condition and return the full record."""
    question = row["question"]
    reuse = args.purpose == "full" and repeat == 1
    saved_answers = args.output_dir / "saved_answers.jsonl" if reuse else None
    recorder = RecordingGateway(gateway, saved_answers) if gateway else None
    rounds: list[Round] = []
    used = 0
    scope: dict[str, Any] | None = None
    scope_ms = 0.0
    raw: str | None = None

    if args.generation == "without_retrieval":
        if args.closed_book_prompt == "production":
            messages, _ = build_answer_messages(question, [])
            response = await recorder.chat_completion(
                messages=messages, role="smart", temperature=args.temperature
            )
        else:
            response, _ = await answer_from_general_knowledge(
                recorder, question, temperature=args.temperature
            )
        raw = response.text
        if cited_pages(raw):
            # guard_out would replace this with "could not verify". A closed-book baseline has no
            # notes to check against, so keep the answer; model_cited_pages shows the problem.
            outcome = outcome_without_notes("answer", "answered", "not_checked", raw)
        else:
            outcome = finish_grounded(raw, [])
    else:
        first, vector = await search_round(args, question, course, params, db, embedder)
        rounds.append(first)
        if not first.sufficient and args.rewrite == "on":
            rewritten = await rewrite_query(recorder, question)
            if rewritten:
                second, _ = await search_round(args, rewritten, course, params, db, embedder)
                rounds.append(second)
                used = 1 if second.sufficient else 0

        start = time.perf_counter()
        similarity = await scope_similarity(
            vector, course_id=course.id, user_id=course.user_id, db=db, embedder=topic_embedder
        )
        elapsed_ms = (time.perf_counter() - start) * 1000
        in_scope = None
        if params.scope_threshold is not None:
            in_scope = similarity is not None and similarity >= params.scope_threshold
        scope = {
            "similarity": None if similarity is None else round(similarity, 6),
            "threshold": params.scope_threshold,
            "in_scope": in_scope,
        }

        chosen = rounds[used]
        if chosen.sufficient and args.generation == "none":
            outcome = {"action": None, "action_reason": "not_generated"}
        elif chosen.sufficient:
            messages, _ = build_answer_messages(question, chosen.results)
            response = await recorder.chat_completion(
                messages=messages, role="smart", temperature=args.temperature
            )
            raw = response.text
            outcome = finish_grounded(raw, chosen.results)
        elif args.fallback == "off":
            outcome = abstain("gate")
        else:
            scope_ms = elapsed_ms
            if not in_scope:
                outcome = abstain("gate_out_of_scope")
            else:
                response, _ = await answer_from_general_knowledge(
                    recorder,
                    question,
                    course=course_info(db, course.id, course.user_id),
                    temperature=args.temperature,
                )
                raw = response.text
                answer = format_fallback_answer(raw)
                outcome = (
                    outcome_without_notes("fallback", "in_scope_gap", "fallback", answer)
                    if answer
                    else abstain("empty_fallback")
                )

    calls = recorder.calls if recorder else []
    embed_ms = sum(r.embed_ms for r in rounds)
    search_ms = sum(r.search_ms for r in rounds)
    llm_ms = sum(c["latency_ms"] for c in calls)
    retrieved = rounds[used].record["retrieved"] if rounds else []
    return {
        "id": row["id"],
        "repeat": repeat,
        "course_id": course.label,
        "lang": row["lang"],
        "pair_id": row.get("pair_id"),
        "class": row["class"],
        "unit": row.get("unit"),
        "question": question,
        "gold_pages": row.get("gold_pages") or [],
        "retrieved_chunk_ids": [r["chunk_id"] for r in retrieved],
        "retrieved_pages": [r["page"] for r in retrieved],
        "rounds": [r.record for r in rounds],
        "used_round": used if rounds else None,
        "gate": {
            "mode": args.gate,
            "sufficient": rounds[used].sufficient if rounds else None,
            "rewritten": len(rounds) > 1,
        },
        "scope": scope,
        "grounding_status": None,
        "answer_text": None,
        "citations": [],
        "sources": [],
        **outcome,
        "raw_answer": raw,
        # What the model itself cited: guard_out fills in all retrieved pages when it cites none.
        "model_cited_pages": sorted(cited_pages(raw or "")),
        "answer_has_citation_marker": bool(
            ANY_CITATION_PATTERN.search(outcome.get("answer_text") or "")
        ),
        "llm": {
            "calls": len(calls),
            "retries": sum(c["retries"] for c in calls),
            "tokens_in": sum(c["tokens_in"] for c in calls),
            "tokens_out": sum(c["tokens_out"] for c in calls),
            "per_call": calls,
        },
        "latency_ms": {
            "embed": round(embed_ms, 1),
            "search": round(search_ms, 1),
            "scope": round(scope_ms, 1),
            "llm": round(llm_ms, 1),
            "total": round(embed_ms + search_ms + scope_ms + llm_ms, 1),
        },
        "app_path": {
            "is_broad_query": is_broad_query(question),
            "input_guard_blocks": check_input_guardrails(question).is_blocked,
        },
    }


# --- the run -------------------------------------------------------------------------------


def run_settings(args: argparse.Namespace, gateway: LLMGateway | None) -> dict[str, Any]:
    closed_book = args.generation == "without_retrieval"
    return {
        "retrieval": args.retrieval,
        "fts_config": args.fts_config,
        "top_k": args.top_k,
        "gate": args.gate,
        "gate_signal": args.gate_signal if args.gate == "calibrated" else None,
        "rewrite": args.rewrite,
        "generation": args.generation,
        "closed_book_prompt": args.closed_book_prompt if closed_book else None,
        "fallback": args.fallback,
        "provider": gateway.chain[0] if gateway else None,
        "model_smart": gateway.resolve_model_slug(gateway.chain[0], "smart") if gateway else None,
        "model_fast": gateway.resolve_model_slug(gateway.chain[0], "fast") if gateway else None,
        "temperature": args.temperature,
        "repeats": args.repeats,
        "sample": args.sample,
        "seed": args.seed,
    }


def new_run_id(args: argparse.Namespace, now: datetime.datetime) -> str:
    gate = f"gate-{args.gate}" + (f"-{args.gate_signal}" if args.gate == "calibrated" else "")
    parts = [now.strftime("%Y%m%dT%H%M%SZ"), args.retrieval, f"k{args.top_k}", args.fts_config,
             gate, f"rewrite-{args.rewrite}", args.generation.replace("_", "-")]
    return "_".join(parts + (["fallback"] if args.fallback == "on" else []))


def prompt_hashes() -> dict[str, str]:
    prompts = {
        "grounded": json.dumps(build_answer_messages("QUESTION", [])[0]),
        "general_knowledge": build_general_knowledge_prompt(),
    }
    return {name: hashlib.sha256(value.encode()).hexdigest() for name, value in prompts.items()}


def versions() -> dict[str, str]:
    found = {"python": platform.python_version(), "os": platform.platform()}
    for package in ("torch", "sentence-transformers", "pgvector", "sqlalchemy"):
        found[package] = importlib.metadata.version(package)
    return found


async def run(args: argparse.Namespace, db: Session) -> Path:
    rows = read_jsonl(args.dataset)
    validate_dataset(rows)
    check_environment(db)
    version = code_version()
    if args.purpose == "full" and version["uncommitted_code"]:
        raise SetupError("--purpose full needs committed code: commit backend/app and scripts.")

    labels = sorted({str(r["course_id"]) for r in rows})
    dataset_sha = sha256_file(args.dataset)
    params, calibration = gate_params(args, labels, dataset_sha)
    courses = {c.label: c for c in resolve_courses(args, labels, db)}

    gateway = None
    if needs_llm(args):
        settings.LLM_CHAIN = args.provider.strip().lower()  # no failover to another model
        settings.LLM_SMART_FALLS_BACK_TO_FAST = False
        gateway = LLMGateway()
        if not gateway.get_api_key(gateway.chain[0]):
            raise SetupError(f"No API key is configured for provider '{args.provider}'.")

    embedder = HuggingFaceBGEEmbedder(cache=NoCache())
    topic_embedder = HuggingFaceBGEEmbedder()
    for label, course in courses.items():
        own_rows = [r for r in rows if str(r["course_id"]) == label]
        await check_corpus(course, own_rows, db, embedder)
        if args.fallback == "on" and not course.info["topics"]:
            raise SetupError(f"Course {label} has no topics: the scope check cannot work.")
        # Fills the topic cache, so "scope" latency excludes embedding the topics.
        await scope_similarity(
            [0.0] * settings.effective_embed_dim,
            course_id=course.id,
            user_id=course.user_id,
            db=db,
            embedder=topic_embedder,
        )

    picked = rows
    if args.sample is not None:
        picked = random.Random(args.seed).sample(rows, min(args.sample, len(rows)))
    jobs = [(row, repeat) for repeat in range(1, args.repeats + 1) for row in picked]

    now = datetime.datetime.now(datetime.UTC)
    meta = {
        "run_id": args.resume or new_run_id(args, now),
        "purpose": args.purpose,
        "status": "incomplete",
        "started_at": now.isoformat(timespec="seconds"),
        "finished_at": None,
        "code": version,
        "settings": run_settings(args, gateway),
        "gate_params": {
            label: {
                "threshold": p.threshold,
                "scope_threshold": p.scope_threshold,
                "convex": p.convex.to_dict() if p.convex else None,
                "tuned_on": p.tuned_on,
            }
            for label, p in params.items()
        },
        "calibration_source_run": calibration["source_run_id"] if calibration else None,
        "app_settings": {
            "RETRIEVAL_MIN_SCORE": settings.RETRIEVAL_MIN_SCORE,
            "PERSONA_PACK": settings.PERSONA_PACK,
            "LLM_MAX_RETRIES": settings.LLM_MAX_RETRIES,
            "LLM_TIMEOUT_S": settings.LLM_TIMEOUT_S,
        },
        "embedding": {
            "provider": "local",
            "model": settings.effective_embed_model,
            "revision": settings.EMBED_MODEL_REVISION,
            "device": settings.EMBED_LOCAL_DEVICE,
        },
        "dataset": {"file": args.dataset.name, "sha256": dataset_sha, "questions": len(rows)},
        "corpus": [c.info for c in courses.values()],
        "prompt_sha256": prompt_hashes(),
        "versions": versions(),
        "planned_rows": len(jobs),
        "notes": [
            "Router and input guard skipped; see app_path in each row.",
            "Keyword scores are computed from heading and chunk text, not read from chunks.tsv "
            "(stored_tsv_rows shows how many chunks have it).",
            "Scope latency excludes embedding the topics, which the app does on every fallback "
            "check.",
            "LLM calls marked reused come from an identical request in an earlier run, with its "
            "tokens and latency.",
        ],
    }
    run_dir = args.output_dir / meta["run_id"]
    results_path, errors_path = run_dir / "results.jsonl", run_dir / "errors.jsonl"
    done: set[tuple[str, int]] = set()
    if args.resume:
        old = json.loads((run_dir / "run.json").read_text(encoding="utf-8"))
        for key in ("purpose", "settings", "gate_params", "app_settings", "embedding", "dataset",
                    "corpus", "prompt_sha256"):
            if old[key] != meta[key]:
                raise SetupError(f"Cannot resume: {key} is different from the first attempt.")
        if old["code"]["code_sha256"] != version["code_sha256"]:
            raise SetupError("Cannot resume: the code changed since the first attempt.")
        meta["started_at"] = old["started_at"]
        if results_path.exists():
            done = {(r["id"], r["repeat"]) for r in read_jsonl(results_path)}
        errors_path.unlink(missing_ok=True)  # failed questions are tried again
    write_json(run_dir / "run.json", meta)

    todo = [job for job in jobs if (job[0]["id"], job[1]) not in done]
    print(f"Run {meta['run_id']}: {len(todo)} of {len(jobs)} rows to do", flush=True)
    failures = consecutive = 0
    for number, (row, repeat) in enumerate(todo, start=1):
        label = str(row["course_id"])
        try:
            record = await run_question(
                args, row, repeat, courses[label], params[label], db, embedder, topic_embedder,
                gateway,
            )
        except Exception as exc:
            # The message can hold provider account details: show it, do not save it.
            failures += 1
            consecutive += 1
            db.rollback()
            append_jsonl(
                errors_path, {"id": row["id"], "repeat": repeat, "error": type(exc).__name__}
            )
            print(f"  [{number}/{len(todo)}] {row['id']} FAILED: {type(exc).__name__}: "
                  f"{str(exc)[:300]}", flush=True)
            if consecutive >= MAX_CONSECUTIVE_ERRORS:
                print("Stopping after repeated failures.", flush=True)
                break
            continue
        consecutive = 0
        append_jsonl(results_path, record)
        print(f"  [{number}/{len(todo)}] {row['id']} done", flush=True)

    saved = len(read_jsonl(results_path)) if results_path.exists() else 0
    meta["status"] = "complete" if saved == len(jobs) else "incomplete"
    meta["finished_at"] = datetime.datetime.now(datetime.UTC).isoformat(timespec="seconds")
    write_json(run_dir / "run.json", meta)
    print(f"{meta['status'].upper()}: {saved} of {len(jobs)} rows saved in {run_dir}")
    if failures:
        print(f"{failures} failed. Finish with: --resume {meta['run_id']}")
    return run_dir


def main() -> int:
    try:
        args = parse_args()
        with SessionLocal() as db:
            run_dir = asyncio.run(run(args, db))
    except (SetupError, ValueError) as exc:
        print(f"REFUSED: {exc}", file=sys.stderr)
        return 2
    meta = json.loads((run_dir / "run.json").read_text(encoding="utf-8"))
    return 0 if meta["status"] == "complete" else 1


if __name__ == "__main__":
    sys.exit(main())
