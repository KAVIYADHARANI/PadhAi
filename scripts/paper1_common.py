"""Shared pieces of the Paper 1 evaluation: dataset checks, gate signals, result files.

Standard library only, so the analysis can run without the app or a database.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

CLASSES = ("A", "G", "O")
LANGS = ("en", "ta")
ACTIONS = ("answer", "fallback", "abstain")


class DatasetError(ValueError):
    """The dataset breaks a rule in paper1_data/WRITING_GUIDE.md."""


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    rows = []
    for number, line in enumerate(path.read_text(encoding="utf-8-sig").split("\n"), start=1):
        if line.strip():
            try:
                rows.append(json.loads(line))
            except json.JSONDecodeError as exc:
                raise DatasetError(f"{path.name} line {number}: not valid JSON ({exc})") from exc
    return rows


def sha256_file(path: Path) -> str:
    """Hash with LF line endings, so a Windows checkout gives the same value."""
    return hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def is_page_list(value: Any) -> bool:
    return (
        isinstance(value, list)
        and bool(value)
        and all(isinstance(p, int) and not isinstance(p, bool) and p >= 1 for p in value)
    )


def validate_dataset(rows: list[dict[str, Any]]) -> None:
    """Raise DatasetError listing every problem, so the writers can fix them in one go."""
    problems: list[str] = []
    seen: set[str] = set()
    pairs: dict[str, list[dict[str, Any]]] = {}
    if not rows:
        raise DatasetError("The dataset is empty.")
    for number, row in enumerate(rows, start=1):
        qid = row.get("id")
        where = f"row {number} ({qid})"
        if not isinstance(qid, str) or not qid.strip():
            problems.append(f"row {number}: id must be a non-empty string")
        elif qid in seen:
            problems.append(f"{where}: duplicate id")
        else:
            seen.add(qid)
        question = row.get("question")
        if not isinstance(question, str) or not question.strip():
            problems.append(f"{where}: question is empty")
        if any(str(row.get(k, "")).upper().startswith("EXAMPLE") for k in ("id", "question")):
            problems.append(f"{where}: this is a template EXAMPLE row, not a real question")
        if row.get("course_id") in (None, "") or isinstance(row.get("course_id"), bool):
            problems.append(f"{where}: course_id is missing")
        if row.get("lang") not in LANGS:
            problems.append(f"{where}: lang must be one of {LANGS}")
        cls = row.get("class")
        if cls not in CLASSES:
            problems.append(f"{where}: class must be one of {CLASSES}")
        if cls == "A" and not is_page_list(row.get("gold_pages")):
            problems.append(f"{where}: class A needs gold_pages, a list of page numbers from 1")
        if cls in ("G", "O") and row.get("gold_pages"):
            problems.append(f"{where}: gold_pages is for class A only")
        if cls in ("A", "G") and not row.get("unit"):
            problems.append(f"{where}: classes A and G need a unit")
        if row.get("pair_id"):
            pairs.setdefault(str(row["pair_id"]), []).append(row)
    for pair_id, members in pairs.items():
        langs = [m.get("lang") for m in members]
        if len(langs) != len(set(langs)):
            problems.append(f"pair {pair_id}: two rows have the same language")
        for key in ("class", "course_id"):
            if len({str(m.get(key)) for m in members}) > 1:
                problems.append(f"pair {pair_id}: twins have a different {key}")
        if len({json.dumps(m.get("gold_pages") or []) for m in members}) > 1:
            problems.append(f"pair {pair_id}: twins have different gold_pages")
    if problems:
        raise DatasetError("Dataset problems:\n- " + "\n- ".join(problems))


@dataclass(frozen=True)
class ConvexParams:
    """Convex combination of min-max normalised dense and keyword scores.

    The bounds are FIXED numbers taken from the tuning courses. Normalising per query instead
    would give the top chunk a score near 1 for every question, so the gate could never block:
    the same flaw as thresholding an RRF score.
    """

    alpha: float  # weight of the dense score
    dense_min: float
    dense_max: float
    keyword_min: float
    keyword_max: float

    def to_dict(self) -> dict[str, float]:
        return asdict(self)


def _minmax(value: float, low: float, high: float) -> float:
    return min(1.0, max(0.0, (value - low) / (high - low))) if high > low else 0.0


def convex_signal(candidates: list[dict[str, Any]], params: ConvexParams) -> float:
    """Best combined score over the candidate pool (0 when the pool is empty)."""
    return max(
        (
            params.alpha * _minmax(c["dense"], params.dense_min, params.dense_max)
            + (1 - params.alpha) * _minmax(c["keyword"], params.keyword_min, params.keyword_max)
            for c in candidates
        ),
        default=0.0,
    )


def dense_signal(candidates: list[dict[str, Any]]) -> float:
    """Best cosine similarity over the candidate pool (0 when the pool is empty)."""
    return max((c["dense"] for c in candidates), default=0.0)


def write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n"
    )


def append_jsonl(path: Path, row: dict[str, Any]) -> None:
    with path.open("a", encoding="utf-8", newline="\n") as handle:
        handle.write(json.dumps(row, ensure_ascii=False) + "\n")
