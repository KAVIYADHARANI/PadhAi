"""Paper 1 analysis: thresholds, tables T1-T7 and figures A-B, from saved runs only.

Reads run folders written by scripts/eval_paper1.py. It never calls a model or a database.

    # 1. Leave-one-course-out thresholds, from one run with --generation none
    python scripts/analyse_paper1.py calibrate --run paper1_results/<run_id>
        --out paper1_results/calibration.json

    # 2. Tables and figures, from every run that belongs to the paper
    python scripts/analyse_paper1.py report --runs paper1_results/<run_1> <run_2> ...
        --ratings paper1_data/ratings.csv --second-labels paper1_data/second_labels.jsonl
        --out paper1_results/report

Anything that cannot be computed from the given files is printed as [RESULT NEEDED].
Dry runs are refused unless --allow-dry-run is given, and then every file is marked.

Definitions
- Right decision: A -> answer; G -> abstain or labelled fallback; O -> abstain.
- Abstention precision, recall and F1: the positive class is "should not be answered from the
  notes" (G and O). A fallback on O counts as a miss, a fallback on A as a false alarm.
- Risk-coverage: questions are answered in order of the gate's score. Risk is the share of
  answered questions that are not class A. This is decision-level risk, not answer correctness.
  Tied scores share their errors evenly. AURC is the mean risk over all coverage levels.
- Thresholds maximise balanced accuracy on the tuning courses (both languages together). Ties go
  to the lowest threshold.

Ratings file (CSV, one line per rater and answer; start the rater name with "llm:" for a model):
  run_id, id, repeat, rater, correctness (correct|partial|wrong), sentences,
  sentences_supported (by any course page), sentences_citation_supported (fully supported by the
  pages they cite), citations, citations_supporting
Second gold labels (JSONL): {"id": "...", "gold_pages": [..]}
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
from collections import Counter, defaultdict
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
from scipy import stats

sys.path.insert(0, str(Path(__file__).resolve().parent))

from paper1_common import (  # noqa: E402
    ACTIONS,
    CLASSES,
    LANGS,
    ConvexParams,
    convex_signal,
    dense_signal,
    read_jsonl,
    write_json,
)

RESAMPLES = 10_000
SEED = 20261212
NEEDED = "[RESULT NEEDED]"
LANG_NAMES = {"en": "English", "ta": "Tanglish"}
RETRIEVAL_NAMES = {"keyword": "Keyword (K)", "vector": "Vector (V)", "hybrid": "Hybrid (H)"}
# The settings the main tables use. Ablations change one of them at a time.
BASE = {
    "retrieval": "hybrid",
    "fts_config": "english",
    "top_k": 6,
    "rewrite": "on",
    "generation": "with_retrieval",
}
POLICIES = {
    "Gate off": {"gate": "off", "fallback": "off"},
    "Current": {"gate": "current", "fallback": "off"},
    "Calibrated (dense)": {"gate": "calibrated", "gate_signal": "dense", "fallback": "off"},
    "Calibrated (convex)": {"gate": "calibrated", "gate_signal": "convex", "fallback": "off"},
    "Calibrated (dense) + fallback": {
        "gate": "calibrated", "gate_signal": "dense", "fallback": "on",
    },
    "Calibrated (convex) + fallback": {
        "gate": "calibrated", "gate_signal": "convex", "fallback": "on",
    },
}
Row = dict[str, Any]


class AnalysisError(RuntimeError):
    """The given runs cannot support the requested analysis."""


# --- statistics ----------------------------------------------------------------------------


def percentile_ci(samples: np.ndarray) -> tuple[float, float]:
    low, high = np.nanpercentile(samples, [2.5, 97.5])
    return float(low), float(high)


def bootstrap_mean(
    values: Sequence[float], resamples: int = RESAMPLES
) -> tuple[float, float, float]:
    """Mean with a 95% percentile bootstrap CI, resampling questions."""
    data = np.asarray(values, dtype=float)
    rng = np.random.default_rng(SEED)
    means = data[rng.integers(0, len(data), size=(resamples, len(data)))].mean(axis=1)
    return (float(data.mean()), *percentile_ci(means))


def bootstrap_stat(
    items: Sequence[Any], stat: Callable[[list[Any]], float], resamples: int = RESAMPLES
) -> tuple[float, float, float]:
    """Any statistic of a list of questions, with a 95% percentile bootstrap CI."""
    items = list(items)
    rng = np.random.default_rng(SEED)
    samples = np.array([
        stat([items[i] for i in rng.integers(0, len(items), len(items))])
        for _ in range(resamples)
    ])
    return (stat(items), *percentile_ci(samples))


def mcnemar(a: Sequence[bool], b: Sequence[bool]) -> tuple[float, int, int]:
    """Exact two-sided McNemar test. Returns p, only-a-right and only-b-right counts."""
    only_a = sum(bool(x) and not y for x, y in zip(a, b, strict=True))
    only_b = sum(bool(y) and not x for x, y in zip(a, b, strict=True))
    if only_a + only_b == 0:
        return 1.0, 0, 0
    return float(stats.binomtest(only_a, only_a + only_b, 0.5).pvalue), only_a, only_b


def wilcoxon(a: Sequence[float], b: Sequence[float]) -> float:
    """Two-sided Wilcoxon signed-rank test; 1.0 when every pair is equal."""
    diff = np.asarray(b, dtype=float) - np.asarray(a, dtype=float)
    return float(stats.wilcoxon(diff).pvalue) if np.any(diff) else 1.0


def holm(p_values: Sequence[float]) -> list[float]:
    """Holm-Bonferroni adjusted p-values, in the input order."""
    count = len(p_values)
    adjusted, running = [0.0] * count, 0.0
    for position, index in enumerate(sorted(range(count), key=lambda i: p_values[i])):
        running = max(running, min(1.0, (count - position) * p_values[index]))
        adjusted[index] = running
    return adjusted


def cohen_kappa(a: Sequence[Any], b: Sequence[Any]) -> float | None:
    """Cohen's kappa for two raters; None when chance agreement is 1."""
    total = len(a)
    if total == 0:
        return None
    observed = sum(x == y for x, y in zip(a, b, strict=True)) / total
    count_a, count_b = Counter(a), Counter(b)
    expected = sum(count_a[k] * count_b[k] for k in count_a) / total**2
    return None if expected == 1 else (observed - expected) / (1 - expected)


def risk_coverage(scores: np.ndarray, errors: np.ndarray) -> np.ndarray:
    """Risk after answering the 1, 2, ... n highest-scoring questions (ties share errors)."""
    _, group, sizes = np.unique(-scores, return_inverse=True, return_counts=True)
    shared = (np.bincount(group, weights=errors, minlength=len(sizes)) / sizes)[np.sort(group)]
    return np.cumsum(shared) / np.arange(1, len(scores) + 1)


def aurc(scores: np.ndarray, errors: np.ndarray) -> float:
    return float(risk_coverage(scores, errors).mean())


# --- runs ----------------------------------------------------------------------------------


@dataclass
class Run:
    path: Path
    meta: dict[str, Any]
    rows: list[Row]

    @property
    def settings(self) -> dict[str, Any]:
        return self.meta["settings"]

    @property
    def is_main(self) -> bool:
        """Covers the whole dataset (samples are only for the run-to-run check)."""
        return self.settings["sample"] is None

    def first(self, lang: str | None = None, cls: str | None = None) -> list[Row]:
        """Rows of the first repeat, in id order."""
        return sorted(
            (r for r in self.rows
             if r["repeat"] == 1 and lang in (None, r["lang"]) and cls in (None, r["class"])),
            key=lambda r: r["id"],
        )


def load_run(path: Path) -> Run:
    meta = json.loads((path / "run.json").read_text(encoding="utf-8"))
    if meta["status"] != "complete":
        raise AnalysisError(f"{path.name} is incomplete. Finish it with --resume.")
    return Run(path, meta, read_jsonl(path / "results.jsonl"))


def check_runs(runs: list[Run], allow_dry_run: bool) -> bool:
    """Runs must share data, corpus, code and embedder. Returns True for a dry-run report."""
    dry = [r.path.name for r in runs if r.meta["purpose"] != "full"]
    if dry and not allow_dry_run:
        raise AnalysisError(f"Dry runs are not results: {dry}. Use --allow-dry-run to test.")
    for name, value in (
        ("dataset", lambda m: m["dataset"]["sha256"]),
        ("course content", lambda m: sorted((c["course_id"], c["content_sha256"])
                                            for c in m["corpus"])),
        ("evaluated code", lambda m: m["code"]["code_sha256"]),
        ("embedding model", lambda m: m["embedding"]),
        ("prompts", lambda m: m["prompt_sha256"]),
    ):
        if any(value(r.meta) != value(runs[0].meta) for r in runs):
            raise AnalysisError(f"The runs do not share the same {name}.")
    models = {(r.settings["provider"], r.settings["model_smart"], r.settings["temperature"])
              for r in runs if r.settings["provider"]}
    if len(models) > 1:
        raise AnalysisError(f"The runs use different models or temperatures: {sorted(models)}")
    for run in runs:
        for label, params in run.meta["gate_params"].items():
            if params["tuned_on"] and label in params["tuned_on"]:
                raise AnalysisError(f"{run.path.name}: course {label} tuned its own threshold.")
            fixed = params["threshold"] is not None or params["scope_threshold"] is not None
            if fixed and params["tuned_on"] is None and not allow_dry_run:
                raise AnalysisError(f"{run.path.name}: thresholds are not leave-one-course-out.")
    return bool(dry)


def find_run(runs: list[Run], **wanted: Any) -> Run | None:
    """The one full run with these settings; None if missing, an error if ambiguous."""
    found = [r for r in runs
             if r.is_main and all(r.settings[k] == v for k, v in wanted.items())]
    if len(found) > 1:
        names = [r.path.name for r in found]
        raise AnalysisError(f"More than one run matches {wanted}: {names}. Pass only one.")
    return found[0] if found else None


def find_retrieval(runs: list[Run], mode: str, fts: str, top_k: int) -> Run | None:
    """Any run whose first search shows this ranking down to top_k."""
    found = [r for r in runs
             if r.is_main and r.settings["generation"] != "without_retrieval"
             and r.settings["retrieval"] == mode and r.settings["fts_config"] == fts
             and r.settings["top_k"] >= top_k]
    rankings = {json.dumps([[c["chunk_id"] for c in first_hits(row, top_k)]
                            for row in r.first()]) for r in found}
    if len(rankings) > 1:
        raise AnalysisError(f"Runs disagree on the {mode}/{fts} ranking; it should be identical.")
    return found[0] if found else None


# --- per-question values -------------------------------------------------------------------


def first_hits(row: Row, k: int) -> list[Row]:
    return row["rounds"][0]["retrieved"][:k]


def hit(row: Row, k: int) -> bool:
    return any(c["page"] in row["gold_pages"] for c in first_hits(row, k))


def reciprocal_rank(row: Row, k: int = 6) -> float:
    ranks = [c["rank"] for c in first_hits(row, k) if c["page"] in row["gold_pages"]]
    return 1 / min(ranks) if ranks else 0.0


def right_decision(row: Row) -> bool:
    return row["action"] in {"A": ("answer",), "G": ("abstain", "fallback"), "O": ("abstain",)}[
        row["class"]
    ]


def abstention_scores(rows: list[Row]) -> tuple[float, float, float]:
    """Precision, recall and F1 of not answering from the notes."""
    caught = sum(r["class"] != "A" and right_decision(r) for r in rows)
    missed = sum(r["class"] != "A" and not right_decision(r) for r in rows)
    false_alarm = sum(r["class"] == "A" and r["action"] != "answer" for r in rows)
    precision = caught / (caught + false_alarm) if caught + false_alarm else float("nan")
    recall = caught / (caught + missed) if caught + missed else float("nan")
    denominator = 2 * caught + false_alarm + missed
    return precision, recall, 2 * caught / denominator if denominator else float("nan")


def gate_arrays(rows: list[Row]) -> tuple[np.ndarray, np.ndarray]:
    """First-search gate scores and decision-level errors."""
    scores = np.array([r["rounds"][0]["gate_score"] for r in rows], dtype=float)
    return scores, np.array([r["class"] != "A" for r in rows], dtype=float)


# --- leave-one-course-out calibration ------------------------------------------------------


def best_threshold(positive: Sequence[float], negative: Sequence[float]) -> tuple[float, float]:
    """Threshold maximising balanced accuracy of "score >= threshold"; ties go to the lowest."""
    pos, neg = np.sort(positive), np.sort(negative)
    values = np.unique(np.concatenate([pos, neg]))
    cuts = np.concatenate([values[:1], (values[:-1] + values[1:]) / 2])
    accept = 1 - np.searchsorted(pos, cuts, side="left") / len(pos)
    reject = np.searchsorted(neg, cuts, side="left") / len(neg)
    balanced = (accept + reject) / 2
    best = int(np.argmax(balanced))
    return round(float(cuts[best]), 6), float(balanced[best])


def tune_gate(
    rows: list[Row], signal: Callable[[list[Row]], float]
) -> tuple[float, float]:
    scores = [(r["class"] == "A", signal(r["rounds"][0]["candidates"])) for r in rows]
    return best_threshold([s for a, s in scores if a], [s for a, s in scores if not a])


def tune_convex(rows: list[Row]) -> dict[str, Any]:
    """Bounds from the tuning rows, then the best dense weight and threshold."""
    pool = [c for r in rows for c in r["rounds"][0]["candidates"]]
    dense, keyword = [c["dense"] for c in pool], [c["keyword"] for c in pool]
    best: dict[str, Any] | None = None
    for step in range(10, -1, -1):  # ties keep the higher dense weight
        params = ConvexParams(step / 10, min(dense), max(dense), min(keyword), max(keyword))
        threshold, score = tune_gate(rows, lambda c, p=params: convex_signal(c, p))
        if best is None or score > best["tuning_balanced_accuracy"] + 1e-12:
            best = {"threshold": threshold, "params": params.to_dict(),
                    "tuning_balanced_accuracy": score}
    return best


def calibrate(run: Run) -> dict[str, Any]:
    """For each course: tune on all other courses, never on the course itself."""
    if run.settings["generation"] == "without_retrieval" or not run.is_main:
        raise AnalysisError("Calibrate from a run with retrieval over the whole dataset.")
    rows = run.first()
    courses = sorted({r["course_id"] for r in rows})
    if len(courses) < 2:
        raise AnalysisError("Leave-one-course-out needs at least two courses.")
    folds = {}
    for held_out in courses:
        tuning = [r for r in rows if r["course_id"] != held_out]
        if {r["class"] == "A" for r in tuning} != {True, False}:
            raise AnalysisError(f"Without course {held_out} there is no A row or no G/O row.")
        dense_threshold, dense_score = tune_gate(tuning, dense_signal)
        scoped = {cls: [r["scope"]["similarity"] for r in tuning
                        if r["class"] == cls and r["scope"]["similarity"] is not None]
                  for cls in ("G", "O")}
        scope = None
        if scoped["G"] and scoped["O"]:
            threshold, score = best_threshold(scoped["G"], scoped["O"])
            scope = {"threshold": threshold, "tuning_balanced_accuracy": score}
        folds[held_out] = {
            "tuned_on": [c for c in courses if c != held_out],
            "tuning_questions": len(tuning),
            "dense": {"threshold": dense_threshold, "tuning_balanced_accuracy": dense_score},
            "convex": tune_convex(tuning),
            "scope": scope,
        }
    return {
        "source_run_id": run.meta["run_id"],
        "purpose": run.meta["purpose"],
        "dataset_sha256": run.meta["dataset"]["sha256"],
        "fts_config": run.settings["fts_config"],
        "objective": "balanced accuracy; gate: A against G and O; scope: G against O",
        "folds": folds,
    }


# --- tables --------------------------------------------------------------------------------


@dataclass
class Table:
    name: str
    title: str
    columns: list[str]
    rows: list[list[Any]] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)


def needed(columns: int) -> list[str]:
    return [NEEDED] * columns


def percent(ci: tuple[float, float, float]) -> str:
    value, low, high = (x * 100 for x in ci)
    return f"{value:.1f} [{low:.1f}, {high:.1f}]"


def decimal(ci: tuple[float, float, float], digits: int = 3) -> str:
    return "{:.{d}f} [{:.{d}f}, {:.{d}f}]".format(*ci, d=digits)


def rate(values: Sequence[float]) -> str:
    return percent(bootstrap_mean(values)) if values else "n/a"


@dataclass
class Test:
    """One comparison. The difference is always second minus first."""

    comparison: str
    metric: str
    method: str
    n: int
    difference: str
    p: float


def binary_test(label: str, metric: str, a: list[bool], b: list[bool]) -> Test:
    p, only_a, only_b = mcnemar(a, b)
    diff = bootstrap_mean([int(y) - int(x) for x, y in zip(a, b, strict=True)])
    return Test(label, metric, f"McNemar exact ({only_a} vs {only_b} discordant)", len(a),
                f"{percent(diff)} points", p)


def rank_test(label: str, metric: str, a: list[float], b: list[float]) -> Test:
    diff = bootstrap_mean([y - x for x, y in zip(a, b, strict=True)])
    return Test(label, metric, "Wilcoxon signed-rank", len(a), decimal(diff), wilcoxon(a, b))


def aurc_test(label: str, a: list[Row], b: list[Row], resamples: int = RESAMPLES) -> Test:
    """Paired bootstrap of the AURC difference; p is the two-sided bootstrap p-value."""
    (score_a, errors), (score_b, _) = gate_arrays(a), gate_arrays(b)
    rng = np.random.default_rng(SEED)
    samples = np.empty(resamples)
    for i in range(resamples):
        pick = rng.integers(0, len(errors), len(errors))
        samples[i] = aurc(score_b[pick], errors[pick]) - aurc(score_a[pick], errors[pick])
    observed = aurc(score_b, errors) - aurc(score_a, errors)
    tail = min((samples <= 0).sum(), (samples >= 0).sum()) + 1
    p = min(1.0, 2 * tail / (resamples + 1))
    return Test(label, "AURC", "Paired bootstrap", len(errors),
                decimal((observed, *percentile_ci(samples))), p)


def tests_table(name: str, title: str, tests: list[Test]) -> Table:
    table = Table(
        name, title,
        ["Comparison (first vs second)", "Metric", "Test", "n pairs",
         "Second minus first [95% CI]", "p", "p (Holm)", "Significant"],
        notes=[f"Holm-Bonferroni over the {len(tests)} comparisons in this table. "
               "Significant means corrected p < 0.05."],
    )
    adjusted = holm([t.p for t in tests])
    for test, p in zip(tests, adjusted, strict=True):
        table.rows.append([test.comparison, test.metric, test.method, test.n, test.difference,
                           f"{test.p:.4f}", f"{p:.4f}", "yes" if p < 0.05 else "no"])
    if not tests:
        table.rows.append(needed(len(table.columns)))
    return table


def twins(rows: list[Row]) -> list[tuple[Row, Row]]:
    """(English, Tanglish) pairs, in pair_id order."""
    pairs: dict[str, dict[str, Row]] = defaultdict(dict)
    for row in rows:
        if row["pair_id"]:
            pairs[str(row["pair_id"])][row["lang"]] = row
    return [(p["en"], p["ta"]) for _, p in sorted(pairs.items()) if len(p) == 2]


def aligned(a: list[Row], b: list[Row]) -> tuple[list[Row], list[Row]]:
    if [r["id"] for r in a] != [r["id"] for r in b]:
        raise AnalysisError("Two runs do not contain the same questions.")
    return a, b


def table_dataset(runs: list[Run], second_labels: Path | None) -> Table:
    run = next((r for r in runs if r.is_main), None)
    if run is None:
        raise AnalysisError("At least one run must cover the whole dataset.")
    table = Table("T1_dataset", "T1. Dataset",
                  ["Course", "Language", "Pages", "A", "G", "O", "Mean question length (words)",
                   "Gold page kappa (n)"],
                  notes=["Kappa compares the full set of gold pages given by two labellers, on "
                         "the questions the second person labelled. It is per course."])
    second = {r["id"]: r["gold_pages"] for r in read_jsonl(second_labels)} if second_labels else {}
    unknown = set(second) - {r["id"] for r in run.first(cls="A")}
    if unknown:
        raise AnalysisError(f"Second labels for ids that are not class A: {sorted(unknown)[:5]}")
    for course in sorted(run.meta["corpus"], key=lambda c: c["course_id"]):
        rows = [r for r in run.first() if r["course_id"] == course["course_id"]]
        both = [r for r in rows if r["id"] in second]
        kappa = NEEDED
        if both:
            value = cohen_kappa([tuple(sorted(set(r["gold_pages"]))) for r in both],
                                [tuple(sorted(set(second[r["id"]]))) for r in both])
            kappa = f"{'undefined' if value is None else f'{value:.2f}'} ({len(both)})"
        for lang in LANGS:
            mine = [r for r in rows if r["lang"] == lang]
            if not mine:
                continue
            counts = Counter(r["class"] for r in mine)
            words = np.mean([len(r["question"].split()) for r in mine])
            table.rows.append([course["course_id"], LANG_NAMES[lang], course["pages"],
                               *(counts[c] for c in CLASSES), f"{words:.1f}", kappa])
    return table


def tables_retrieval(runs: list[Run]) -> list[Table]:
    table = Table("T2_retrieval", "T2. Retrieval (class A only)",
                  ["Retrieval", "Language", "n", "Hit@1 = top-1 page accuracy %", "Hit@3 %",
                   "Hit@6 %", "MRR@6"],
                  notes=["Hit@k: a gold page is among the top k chunks of the first search. "
                         "Top-1 page accuracy is the same quantity as Hit@1, so it has no "
                         "column of its own."])
    tests: list[Test] = []
    found = {m: find_retrieval(runs, m, "english", 6) for m in RETRIEVAL_NAMES}
    for mode, name in RETRIEVAL_NAMES.items():
        for lang in LANGS:
            rows = found[mode].first(lang, "A") if found[mode] else []
            table.rows.append(
                [name, LANG_NAMES[lang], len(rows), *(rate([hit(r, k) for r in rows])
                                                      for k in (1, 3, 6)),
                 decimal(bootstrap_mean([reciprocal_rank(r) for r in rows]))]
                if rows else [name, LANG_NAMES[lang], *needed(5)]
            )
    for lang in LANGS:
        for first, second in (("keyword", "vector"), ("keyword", "hybrid"), ("vector", "hybrid")):
            if found[first] and found[second]:
                a, b = aligned(found[first].first(lang, "A"), found[second].first(lang, "A"))
                if a:
                    label = (f"{RETRIEVAL_NAMES[first]} vs {RETRIEVAL_NAMES[second]}, "
                             f"{LANG_NAMES[lang]}")
                    tests += retrieval_tests(label, a, b)
    for mode, run in found.items():
        pairs = twins(run.first(cls="A")) if run else []
        if pairs:
            tests += retrieval_tests(f"English vs Tanglish twin, {RETRIEVAL_NAMES[mode]}",
                                     [p[0] for p in pairs], [p[1] for p in pairs])
    return [table, tests_table("T2_tests", "T2 comparisons", tests)]


def retrieval_tests(label: str, a: list[Row], b: list[Row]) -> list[Test]:
    return [
        *(binary_test(label, f"Hit@{k}", [hit(r, k) for r in a], [hit(r, k) for r in b])
          for k in (1, 3, 6)),
        rank_test(label, "MRR@6", [reciprocal_rank(r) for r in a],
                  [reciprocal_rank(r) for r in b]),
    ]


def policy_runs(runs: list[Run]) -> dict[str, Run | None]:
    return {name: find_run(runs, **BASE, **wanted) for name, wanted in POLICIES.items()}


def tables_decision(runs: list[Run]) -> list[Table]:
    policies = policy_runs(runs)
    table = Table("T3_decision", "T3. Answer decision",
                  ["Policy", "Language", "n", "Answer rate on A %", "Wrong refusal on A %",
                   "False answer on O %", "G handled correctly %", "Abstention precision %",
                   "Abstention recall %", "Abstention F1 %", "AURC"],
                  notes=["Wrong refusal counts abstentions only; a fallback on A is in T4.",
                         "False answer on O counts answers and fallbacks.",
                         "AURC is decision-level (see the script header). Lower is better. "
                         "'Gate off' has no score, so it has no AURC."])
    confusion = Table("T4_confusion", "T4. Confusion of action against class (counts)",
                      ["Policy", "Language", "Class", *ACTIONS, "Total"])
    tests: list[Test] = []
    for name, run in policies.items():
        for lang in LANGS:
            rows = run.first(lang) if run else []
            if not rows:
                table.rows.append([name, LANG_NAMES[lang], *needed(9)])
                confusion.rows.append([name, LANG_NAMES[lang], *needed(5)])
                continue
            by = {c: [r for r in rows if r["class"] == c] for c in CLASSES}
            risk = "n/a"
            if run.settings["gate"] != "off":
                risk = decimal(bootstrap_stat(rows, lambda s: aurc(*gate_arrays(s))))
            table.rows.append([
                name, LANG_NAMES[lang], len(rows),
                rate([r["action"] == "answer" for r in by["A"]]),
                rate([r["action"] == "abstain" for r in by["A"]]),
                rate([r["action"] != "abstain" for r in by["O"]]),
                rate([right_decision(r) for r in by["G"]]),
                *(percent(bootstrap_stat(rows, lambda s, i=i: abstention_scores(s)[i]))
                  for i in range(3)),
                risk,
            ])
            for cls in CLASSES:
                counts = Counter(r["action"] for r in by[cls])
                confusion.rows.append([name, LANG_NAMES[lang], cls,
                                       *(counts[a] for a in ACTIONS), len(by[cls])])
    present = [(n, r) for n, r in policies.items() if r]
    for lang in LANGS:
        for i, (name_a, run_a) in enumerate(present):
            for name_b, run_b in present[i + 1:]:
                a, b = aligned(run_a.first(lang), run_b.first(lang))
                if not a:
                    continue
                label = f"{name_a} vs {name_b}, {LANG_NAMES[lang]}"
                tests.append(binary_test(label, "Right decision", [right_decision(r) for r in a],
                                         [right_decision(r) for r in b]))
                signals = [(r.settings["gate"], r.settings["gate_signal"]) for r in (run_a, run_b)]
                if signals[0] != signals[1] and "off" not in (signals[0][0], signals[1][0]):
                    tests.append(aurc_test(label, a, b))
    for name, run in present:
        pairs = twins(run.first())
        if pairs:
            tests.append(binary_test(f"English vs Tanglish twin, {name}", "Right decision",
                                     [right_decision(p[0]) for p in pairs],
                                     [right_decision(p[1]) for p in pairs]))
    return [table, tests_table("T3_tests", "T3 comparisons", tests), confusion]


# --- answer quality ------------------------------------------------------------------------

COUNT_FIELDS = ("sentences", "sentences_supported", "sentences_citation_supported", "citations",
                "citations_supporting")


def load_ratings(path: Path | None, runs: list[Run]) -> list[dict[str, Any]]:
    if path is None:
        return []
    known = {(r.meta["run_id"], row["id"], row["repeat"]) for r in runs for row in r.rows}
    ratings, seen = [], set()
    with path.open(encoding="utf-8-sig", newline="") as handle:
        for number, line in enumerate(csv.DictReader(handle), start=2):
            try:
                entry = {**line, "repeat": int(line["repeat"]),
                         **{f: int(line[f]) for f in COUNT_FIELDS}}
            except (KeyError, TypeError, ValueError) as exc:
                raise AnalysisError(f"Ratings line {number}: missing or bad value ({exc})") from exc
            if line["correctness"] not in ("correct", "partial", "wrong"):
                raise AnalysisError(f"Ratings line {number}: bad correctness value")
            if max(entry["sentences_supported"], entry["sentences_citation_supported"]) > entry[
                "sentences"
            ] or entry["citations_supporting"] > entry["citations"]:
                raise AnalysisError(f"Ratings line {number}: a part is larger than its total")
            key = (line["run_id"], line["id"], entry["repeat"])
            if key not in known:
                raise AnalysisError(f"Ratings line {number}: no such answer in these runs")
            if (*key, line["rater"]) in seen:
                raise AnalysisError(f"Ratings line {number}: rated twice by the same rater")
            seen.add((*key, line["rater"]))
            ratings.append(entry)
    return ratings


def is_human(rating: dict[str, Any]) -> bool:
    return not rating["rater"].lower().startswith("llm:")


def ratio(rating: dict[str, Any], part: str, whole: str) -> float | None:
    return rating[part] / rating[whole] if rating[whole] else None


def per_answer(
    rows: list[Row], ratings: dict[str, list[dict[str, Any]]],
    value: Callable[[dict[str, Any]], float | None],
) -> list[float]:
    """Mean over the human raters of each answer; answers without a value are left out."""
    result = []
    for row in rows:
        values = [v for v in map(value, ratings.get(row["id"], [])) if v is not None]
        if values:
            result.append(float(np.mean(values)))
    return result


def tables_quality(runs: list[Run], ratings: list[dict[str, Any]]) -> list[Table]:
    policies = policy_runs(runs)
    conditions = {
        "Without retrieval": find_run(runs, generation="without_retrieval",
                                      closed_book_prompt="general"),
        "Current": policies["Current"],
        "Calibrated (dense)": policies["Calibrated (dense)"],
        "Calibrated (convex)": policies["Calibrated (convex)"],
    }
    table = Table("T5_quality", "T5. Answer quality (class A questions that were answered)",
                  ["Condition", "Language", "Answered", "Rated", "Correct %",
                   "Supported sentences %", "Citation precision %", "Citation recall %",
                   "Uncited answers % (automatic)", "Cites a gold page % (automatic)"],
                  notes=["Human columns are means over human raters, then over answers.",
                         "Citation precision: citations that support their sentence. Citation "
                         "recall: sentences fully supported by the pages they cite.",
                         "Automatic columns use the pages the model itself wrote. The app adds "
                         "all retrieved pages as sources when the model cites none."])
    rated_by_run: dict[str, dict[str, list]] = defaultdict(lambda: defaultdict(list))
    for rating in ratings:
        if is_human(rating) and rating["repeat"] == 1:
            rated_by_run[rating["run_id"]][rating["id"]].append(rating)
    for name, run in conditions.items():
        for lang in LANGS:
            rows = [r for r in run.first(lang, "A") if r["action"] == "answer"] if run else []
            if not rows:
                table.rows.append([name, LANG_NAMES[lang], *needed(8)])
                continue
            mine = rated_by_run[run.meta["run_id"]]
            rated = [r for r in rows if r["id"] in mine]
            human: list[str] = needed(4)
            if rated:
                human = [
                    rate(per_answer(rated, mine, lambda x: float(x["correctness"] == "correct"))),
                    *(rate(per_answer(rated, mine, lambda x, p=p, w=w: ratio(x, p, w)))
                      for p, w in (("sentences_supported", "sentences"),
                                   ("citations_supporting", "citations"),
                                   ("sentences_citation_supported", "sentences"))),
                ]
            table.rows.append([
                name, LANG_NAMES[lang], len(rows), len(rated), *human,
                rate([not r["model_cited_pages"] for r in rows]),
                rate([bool(set(r["model_cited_pages"]) & set(r["gold_pages"])) for r in rows]),
            ])
    agreement = Table("T5_agreement", "T5 rater agreement on correctness (Cohen's kappa)",
                      ["Rater 1", "Rater 2", "Answers rated by both", "Kappa"])
    by_rater: dict[str, dict[tuple, str]] = defaultdict(dict)
    for rating in ratings:
        key = (rating["run_id"], rating["id"], rating["repeat"])
        by_rater[rating["rater"]][key] = rating["correctness"]
    names = sorted(by_rater)
    for i, first in enumerate(names):
        for second in names[i + 1:]:
            shared = sorted(by_rater[first].keys() & by_rater[second].keys())
            kappa = cohen_kappa([by_rater[first][k] for k in shared],
                                [by_rater[second][k] for k in shared])
            agreement.rows.append([first, second, len(shared),
                                   "undefined" if kappa is None else f"{kappa:.2f}"])
    if not agreement.rows:
        agreement.rows.append(needed(4))

    fallback = Table("T5_fallback", "T5b. Labelled fallback",
                     ["Policy", "Language", "G questions", "G answered with the label %",
                      "Fallback answers", "Shown with a citation % (should be 0)",
                      "Model wrote a citation % (removed)", "Correct % (human)"])
    for name in ("Calibrated (dense) + fallback", "Calibrated (convex) + fallback"):
        run = policies[name]
        for lang in LANGS:
            rows = run.first(lang) if run else []
            if not rows:
                fallback.rows.append([name, LANG_NAMES[lang], *needed(6)])
                continue
            gaps = [r for r in rows if r["class"] == "G"]
            used = [r for r in rows if r["action"] == "fallback"]
            correct = per_answer(used, rated_by_run[run.meta["run_id"]],
                                 lambda x: float(x["correctness"] == "correct"))
            fallback.rows.append([
                name, LANG_NAMES[lang], len(gaps), rate([r["action"] == "fallback" for r in gaps]),
                len(used),
                rate([bool(r["citations"] or r["sources"] or r["answer_has_citation_marker"])
                      for r in used]),
                rate([bool(r["model_cited_pages"]) for r in used]),
                rate(correct) if correct else NEEDED,
            ])
    return [table, agreement, fallback]


# --- ablations, cost, repeatability --------------------------------------------------------


def table_ablations(runs: list[Run]) -> Table:
    tests: list[Test] = []
    missing: list[str] = []

    def add(ablation: str, found: list[Test]) -> None:
        if found:
            tests.extend(found)
        else:
            missing.append(ablation)

    def decisions(changed: str, first: Any, second: Any) -> list[Test]:
        """Same policy, one setting changed, for every policy that was run both ways."""
        found = []
        for name, wanted in POLICIES.items():
            a = find_run(runs, **{**BASE, changed: first}, **wanted)
            b = find_run(runs, **{**BASE, changed: second}, **wanted)
            if not (a and b) or (changed == "rewrite" and wanted["gate"] == "off"):
                continue  # a rewrite can only follow a gate
            for lang in LANGS:
                rows_a, rows_b = aligned(a.first(lang), b.first(lang))
                if rows_a:
                    found.append(binary_test(
                        f"{changed}: {first} vs {second}, {name}, {LANG_NAMES[lang]}",
                        "Right decision", [right_decision(r) for r in rows_a],
                        [right_decision(r) for r in rows_b]))
        return found

    add("1. Query rewrite", decisions("rewrite", "off", "on"))

    policies = policy_runs(runs)
    signals = [n for n in ("Current", "Calibrated (dense)", "Calibrated (convex)") if policies[n]]
    add("2. Gate signal", [
        aurc_test(f"gate signal: {a} vs {b}, {LANG_NAMES[lang]}",
                  *aligned(policies[a].first(lang), policies[b].first(lang)))
        for i, a in enumerate(signals) for b in signals[i + 1:] for lang in LANGS
        if policies[a].first(lang)
    ])

    top = find_retrieval(runs, "hybrid", "english", 10)
    top_k = [binary_test(f"top-k: 6 vs {k}, {LANG_NAMES[lang]}", "Hit@k",
                         [hit(r, 6) for r in top.first(lang, "A")],
                         [hit(r, k) for r in top.first(lang, "A")])
             for k in (3, 10) for lang in LANGS if top.first(lang, "A")] if top else []
    add("3. Top-k", top_k + decisions("top_k", 6, 3) + decisions("top_k", 6, 10))

    fts = []
    for mode in ("keyword", "hybrid"):
        a, b = (find_retrieval(runs, mode, c, 6) for c in ("english", "simple"))
        for lang in LANGS:
            if a and b and a.first(lang, "A"):
                rows_a, rows_b = aligned(a.first(lang, "A"), b.first(lang, "A"))
                label = f"full-text: english vs simple, {RETRIEVAL_NAMES[mode]}, {LANG_NAMES[lang]}"
                fts += [binary_test(label, "Hit@6", [hit(r, 6) for r in rows_a],
                                    [hit(r, 6) for r in rows_b]),
                        rank_test(label, "MRR@6", [reciprocal_rank(r) for r in rows_a],
                                  [reciprocal_rank(r) for r in rows_b])]
    add("4. Full-text config", fts + decisions("fts_config", "english", "simple"))

    check = []
    if policies["Current"]:
        for lang in LANGS:
            rows = [r for r in policies["Current"].first(lang)
                    if r["action_reason"] in ("answered", "citation_check")]
            if rows:
                check.append(binary_test(
                    f"citation check: off vs on, Current, {LANG_NAMES[lang]}",
                    "Answer shows a page that was not retrieved",
                    [bool(set(r["model_cited_pages"]) - set(r["retrieved_pages"])) for r in rows],
                    [False] * len(rows)))
    add("5. Citation check", check)

    table = tests_table("T6_ablations", "T6. Ablations", tests)
    if tests:
        table.rows += [[name, *needed(len(table.columns) - 1)] for name in missing]
    table.notes.append("Citation check: the check removes every page that was not retrieved, so "
                       "'on' is 0 by construction. The size of the change is the finding.")
    return table


def table_cost(runs: list[Run]) -> Table:
    table = Table("T7_cost", "T7. Cost per question",
                  ["Policy", "n", "LLM calls (mean)", "Tokens in (mean)", "Tokens out (mean)",
                   "Median latency (s)"],
                  notes=["Both languages together. Latency adds question embedding, search and "
                         "served LLM calls. It leaves out failed attempts and rate-limit waits, "
                         "and it depends on the provider and the machine."])
    conditions = {**policy_runs(runs),
                  "Without retrieval": find_run(runs, generation="without_retrieval",
                                                closed_book_prompt="general")}
    for name, run in conditions.items():
        if run is None:
            table.rows.append([name, *needed(5)])
            continue
        rows = run.first()
        seconds = [r["latency_ms"]["total"] / 1000 for r in rows]
        table.rows.append([
            name, len(rows), decimal(bootstrap_mean([r["llm"]["calls"] for r in rows]), 2),
            decimal(bootstrap_mean([r["llm"]["tokens_in"] for r in rows]), 0),
            decimal(bootstrap_mean([r["llm"]["tokens_out"] for r in rows]), 0),
            decimal(bootstrap_stat(seconds, lambda s: float(np.median(s))), 2),
        ])
    return table


def table_repeatability(runs: list[Run]) -> Table:
    table = Table("run_to_run", "Run-to-run variation",
                  ["Run", "Questions", "Repeats", "Same action every time %",
                   "Same cited pages every time %"])
    for run in runs:
        if run.settings["repeats"] < 2 or run.settings["generation"] == "none":
            continue
        groups: dict[str, list[Row]] = defaultdict(list)
        for row in run.rows:
            groups[row["id"]].append(row)
        table.rows.append([
            run.path.name, len(groups), run.settings["repeats"],
            rate([len({r["action"] for r in g}) == 1 for g in groups.values()]),
            rate([len({tuple(r["model_cited_pages"]) for r in g}) == 1 for g in groups.values()]),
        ])
    if not table.rows:
        table.rows.append(needed(len(table.columns)))
    return table


# --- output --------------------------------------------------------------------------------

DRY_RUN_MARK = "DRY RUN: plumbing check only, not a result"


def save_table(table: Table, out: Path, dry_run: bool) -> str:
    """Write one CSV and one Markdown file; return the Markdown."""
    def cell(value: Any) -> str:
        return str(value).replace("|", "\\|")

    lines = [f"## {table.title}", ""]
    if dry_run:
        lines += [f"**{DRY_RUN_MARK}**", ""]
    lines += ["| " + " | ".join(map(cell, table.columns)) + " |",
              "|" + "---|" * len(table.columns),
              *("| " + " | ".join(map(cell, row)) + " |" for row in table.rows), ""]
    lines += [f"- {note}" for note in table.notes]
    markdown = "\n".join(lines).rstrip() + "\n"
    (out / f"{table.name}.md").write_text(markdown, encoding="utf-8", newline="\n")
    with (out / f"{table.name}.csv").open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        mark = [DRY_RUN_MARK] if dry_run else []
        writer.writerow([*table.columns, *(["status"] if dry_run else [])])
        writer.writerows([*row, *mark] for row in table.rows)
    return markdown


SURFACE, INK, MUTED, GRID = "#ffffff", "#191919", "#666666", "#e4e4e4"
SERIES = ("#257de0", "#f47230", "#00b894")  # first three slots: safe for every pair
CLASS_NAMES = {"A": "A: answerable", "G": "G: in-course gap", "O": "O: off-topic"}


def style(axis: Any) -> None:
    axis.set_facecolor(SURFACE)
    axis.grid(axis="y", color=GRID, linewidth=0.6)
    axis.set_axisbelow(True)
    axis.tick_params(colors=MUTED, labelsize=8, length=0)
    for side in ("top", "right", "left"):
        axis.spines[side].set_visible(False)
    axis.spines["bottom"].set_color(MUTED)


def save_figure(figure: Any, out: Path, name: str, dry_run: bool) -> None:
    if dry_run:
        figure.text(0.5, 0.5, "DRY RUN\nnot a result", ha="center", va="center", fontsize=34,
                    color=MUTED, alpha=0.25, rotation=20)
    for suffix in ("pdf", "png"):
        figure.savefig(out / f"{name}.{suffix}", dpi=300, facecolor=SURFACE, bbox_inches="tight")


def figure_scores(runs: list[Run], out: Path, dry_run: bool) -> list[str]:
    """Fig. A: what RRF and dense similarity look like for each class."""
    import matplotlib.pyplot as plt

    run = find_retrieval(runs, "hybrid", "english", 6)
    if run is None:
        return []
    names = []
    for lang in LANGS:
        rows = run.first(lang)
        if not rows:
            continue
        figure, axes = plt.subplots(3, 2, figsize=(7, 4.6), sharex="col", sharey="col")
        for column, (key, label) in enumerate(
            (("top_rrf", "Top RRF score"), ("top_dense", "Top dense similarity (cosine)"))
        ):
            values = {c: [r["rounds"][0][key] for r in rows if r["class"] == c] for c in CLASSES}
            everything = [v for vs in values.values() for v in vs]
            edges = [0.010, *everything] if key == "top_rrf" else everything
            low, high = min(edges), max(edges)
            margin = (high - low) * 0.05 or 0.01
            bins = np.linspace(low - margin, high + margin, 25)
            for line, cls in enumerate(CLASSES):
                axis = axes[line][column]
                style(axis)
                axis.hist(values[cls], bins=bins, color=SERIES[line], edgecolor=SURFACE,
                          linewidth=1)
                axis.yaxis.get_major_locator().set_params(integer=True, nbins=3)
                if column == 0:
                    axis.set_title(f"{CLASS_NAMES[cls]} (n = {len(values[cls])})", loc="left",
                                   fontsize=9, color=INK)
                    axis.set_ylabel("Questions", fontsize=8, color=MUTED)
                if key == "top_rrf":
                    axis.axvline(0.010, color=INK, linewidth=1, linestyle="--")
                    if line == 0:
                        axis.text(0.0102, 0.6, "current\nthreshold\n0.010",
                                  fontsize=7, color=MUTED,
                                  transform=axis.get_xaxis_transform())
            axes[2][column].set_xlabel(label, fontsize=9, color=INK)
        figure.suptitle(f"Top retrieval score by question class, {LANG_NAMES[lang]}",
                        fontsize=10, color=INK, x=0.02, ha="left")
        figure.tight_layout()
        names.append(f"figA_scores_{lang}")
        save_figure(figure, out, names[-1], dry_run)
        plt.close(figure)
    return names


def figure_risk(runs: list[Run], out: Path, dry_run: bool) -> tuple[list[str], Table]:
    """Fig. B: risk-coverage curve per gate signal and language."""
    import matplotlib.pyplot as plt

    data = Table("figB_data", "Figure B data", ["Gate", "Language", "Coverage", "Risk"])
    policies = policy_runs(runs)
    gates = {n: policies[n] for n in ("Current", "Calibrated (dense)", "Calibrated (convex)")}
    if not any(gates.values()):
        data.rows.append(needed(4))
        return [], data
    figure, axes = plt.subplots(1, 2, figsize=(7, 2.9), sharey=True)
    for axis, lang in zip(axes, LANGS, strict=True):
        style(axis)
        base = None
        for color, dash, (name, run) in zip(SERIES, ("-", "--", "-."), gates.items(), strict=True):
            rows = run.first(lang) if run else []
            if not rows:
                continue
            scores, errors = gate_arrays(rows)
            risk = risk_coverage(scores, errors)
            coverage = np.arange(1, len(risk) + 1) / len(risk)
            label = "Current (RRF)" if name == "Current" else name
            axis.plot(coverage, risk, color=color, linewidth=2, linestyle=dash, label=label)
            data.rows += [[label, LANG_NAMES[lang], f"{c:.4f}", f"{r:.4f}"]
                          for c, r in zip(coverage, risk, strict=True)]
            base = errors.mean()
        if base is not None:
            axis.axhline(base, color=MUTED, linewidth=1, linestyle=":", label="Answer everything")
        axis.set_title(LANG_NAMES[lang], loc="left", fontsize=9, color=INK)
        axis.set_xlabel("Coverage (share of questions answered)", fontsize=8, color=INK)
        axis.set_xlim(0, 1)
        axis.set_ylim(0, 1)
    axes[0].set_ylabel("Risk (share not class A)", fontsize=8, color=INK)
    handles = {label: h for a in axes
               for h, label in zip(*a.get_legend_handles_labels(), strict=True)}
    figure.tight_layout()
    figure.legend(handles.values(), handles.keys(), loc="upper center", ncols=4, frameon=False,
                  fontsize=8, labelcolor=INK, bbox_to_anchor=(0.5, 0.02))
    save_figure(figure, out, "figB_risk_coverage", dry_run)
    plt.close(figure)
    return ["figB_risk_coverage"], data


def gate_decisions_only(runs: list[Run]) -> None:
    """Read runs without answers: a question the gate lets through counts as answered."""
    BASE["generation"] = "none"
    for run in runs:
        if run.settings["generation"] != "none":
            raise AnalysisError(f"{run.path.name} has answers: --gate-only is for runs without.")
        for row in run.rows:
            if row["action_reason"] == "not_generated":
                row["action"] = "answer"


def report(args: argparse.Namespace) -> None:
    import matplotlib

    matplotlib.use("Agg")
    runs = [load_run(path) for path in args.runs]
    if len({r.meta["run_id"] for r in runs}) != len(runs):
        raise AnalysisError("The same run was given twice.")
    dry_run = check_runs(runs, args.allow_dry_run)
    if args.gate_only:
        gate_decisions_only(runs)
    args.out.mkdir(parents=True, exist_ok=True)
    ratings = load_ratings(args.ratings, runs)
    tables = [
        table_dataset(runs, args.second_labels),
        *tables_retrieval(runs),
        *tables_decision(runs),
        *tables_quality(runs, ratings),
        table_ablations(runs),
        table_cost(runs),
        table_repeatability(runs),
    ]
    figures = figure_scores(runs, args.out, dry_run)
    risk_figures, risk_data = figure_risk(runs, args.out, dry_run)
    save_table(risk_data, args.out, dry_run)
    parts = [
        "# Paper 1 tables",
        "",
        *([f"**{DRY_RUN_MARK}**", ""] if dry_run else []),
        *(["**Gate decisions only: \"answer\" means the gate let the question through. No answer was "
           "written, and the model could still have declined.**", ""] if args.gate_only else []),
        f"Values are point estimates with 95% bootstrap confidence intervals ({RESAMPLES:,} "
        "resamples of questions).",
        "",
        "Runs:",
        *(f"- `{r.path.name}` (commit `{r.meta['code']['commit'][:7]}`)" for r in runs),
        "",
        *(save_table(table, args.out, dry_run) for table in tables),
        "## Figures",
        "",
        *([f"![{name}]({name}.png)" for name in figures + risk_figures] or [NEEDED]),
    ]
    (args.out / "report.md").write_text("\n".join(parts) + "\n", encoding="utf-8", newline="\n")
    write_json(args.out / "report.json", {
        "dry_run": dry_run, "resamples": RESAMPLES, "seed": SEED,
        "runs": [r.meta["run_id"] for r in runs],
    })
    print(f"Wrote {len(tables)} tables and {len(figures + risk_figures)} figures to {args.out}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Paper 1 thresholds, tables and figures.")
    commands = parser.add_subparsers(dest="command", required=True)
    cal = commands.add_parser("calibrate", help="leave-one-course-out thresholds")
    cal.add_argument("--run", type=Path, required=True)
    cal.add_argument("--out", type=Path, required=True)
    rep = commands.add_parser("report", help="tables T1-T7 and figures A-B")
    rep.add_argument("--runs", type=Path, nargs="+", required=True)
    rep.add_argument("--ratings", type=Path)
    rep.add_argument("--second-labels", type=Path)
    rep.add_argument("--out", type=Path, required=True)
    rep.add_argument("--allow-dry-run", action="store_true")
    rep.add_argument("--gate-only", action="store_true",
                     help="decision tables from runs with --generation none")
    args = parser.parse_args(argv)
    try:
        if args.command == "calibrate":
            write_json(args.out, calibrate(load_run(args.run)))
            print(f"Wrote {args.out}")
        else:
            report(args)
    except (AnalysisError, ValueError) as exc:
        print(f"REFUSED: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
