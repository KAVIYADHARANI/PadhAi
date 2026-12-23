"""Paper 1 harness and analysis: refusals, gate maths and statistics. No model, no Postgres."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

import analyse_paper1 as analysis  # noqa: E402
import eval_paper1 as harness  # noqa: E402
from paper1_common import (  # noqa: E402
    ConvexParams,
    DatasetError,
    convex_signal,
    read_jsonl,
    validate_dataset,
)

from app.core.config import settings  # noqa: E402


def question(**changes):
    row = {"id": "q1", "course_id": "os", "lang": "en", "pair_id": None, "class": "A",
           "question": "placeholder", "gold_pages": [1], "unit": "1"}
    return {**row, **changes}


def test_template_rows_are_refused():
    with pytest.raises(DatasetError, match="EXAMPLE"):
        validate_dataset(read_jsonl(ROOT / "paper1_data" / "TEMPLATE.jsonl"))


@pytest.mark.parametrize(
    ("rows", "message"),
    [
        ([question(), question()], "duplicate id"),
        ([question(gold_pages=[])], "needs gold_pages"),
        ([question(**{"class": "O"})], "class A only"),
        ([question(pair_id="p"), question(id="q2", lang="ta", pair_id="p", gold_pages=[2])],
         "different gold_pages"),
    ],
)
def test_dataset_problems_are_reported(rows, message):
    with pytest.raises(DatasetError, match=message):
        validate_dataset(rows)


def test_harness_refuses_sqlite(db_session):
    with pytest.raises(harness.SetupError, match="Postgres"):
        harness.check_environment(db_session)


def test_harness_refuses_the_fake_embedder():
    assert settings.effective_embed_provider == "fake"

    class Postgres:
        class dialect:  # noqa: N801
            name = "postgresql"

        def get_bind(self):
            return self

        def execute(self, _):
            return self

        def scalar(self):
            return 1

    with pytest.raises(harness.SetupError, match="EMBED_PROVIDER=local"):
        harness.check_environment(Postgres())


@pytest.mark.parametrize(
    "options",
    [
        ["--gate", "calibrated", "--generation", "none", "--rewrite", "off"],
        ["--gate", "current", "--generation", "without_retrieval", "--provider", "groq"],
        ["--gate", "current", "--generation", "with_retrieval"],
        ["--gate", "current", "--fallback", "on", "--provider", "groq"],
        ["--purpose", "full", "--gate", "calibrated", "--threshold", "0.5", "--provider", "groq"],
    ],
)
def test_meaningless_options_are_refused(options):
    with pytest.raises(harness.SetupError):
        harness.parse_args(["--dataset", "x.jsonl", *options])


def test_a_course_cannot_use_a_threshold_tuned_on_itself(tmp_path):
    path = tmp_path / "calibration.json"
    path.write_text(json.dumps({
        "dataset_sha256": "x", "purpose": "full",
        "folds": {"os": {"tuned_on": ["os"], "dense": {"threshold": 0.5}}},
    }))
    args = harness.parse_args(["--dataset", "x.jsonl", "--gate", "calibrated", "--calibration",
                               str(path), "--provider", "groq"])
    with pytest.raises(harness.SetupError, match="tune its own"):
        harness.gate_params(args, ["os"], "x")


@pytest.mark.asyncio
async def test_only_identical_requests_reuse_a_saved_answer(tmp_path):
    from types import SimpleNamespace

    asked = []

    async def ask(**kwargs):
        asked.append(kwargs)
        return SimpleNamespace(text=f"answer {len(asked)}", provider="p", model="m", tokens_in=5,
                               tokens_out=2, latency_ms=9.0, retries=0, raw_response=None)

    fake = SimpleNamespace(chain=["p"], resolve_model_slug=lambda p, role: "m",
                           chat_completion=ask)
    saved = tmp_path / "saved_answers.jsonl"

    async def answer(text, path=saved, temperature=0.0):
        recorder = harness.RecordingGateway(fake, path)
        reply = await recorder.chat_completion(
            messages=[{"role": "user", "content": text}], role="smart", temperature=temperature
        )
        return reply.text, recorder.calls[0]["reused"], recorder.calls[0]["tokens_in"]

    assert await answer("secret note") == ("answer 1", False, 5)
    assert await answer("secret note") == ("answer 1", True, 5)
    assert await answer("other note") == ("answer 2", False, 5)
    assert await answer("secret note", temperature=0.2) == ("answer 3", False, 5)
    assert await answer("secret note", path=None) == ("answer 4", False, 5)
    assert "secret note" not in saved.read_text(encoding="utf-8")


def test_convex_signal_keeps_magnitude():
    """A weak best match must score low, which per-query normalisation would hide."""
    params = ConvexParams(0.5, 0.2, 0.8, 0.0, 0.1)
    assert convex_signal([{"dense": 0.2, "keyword": 0.0}], params) == 0.0
    assert convex_signal([{"dense": 0.8, "keyword": 0.1}], params) == 1.0
    assert convex_signal([], params) == 0.0


def saved_row(qid, course, cls, dense):
    return {"id": qid, "repeat": 1, "course_id": course, "lang": "en", "class": cls,
            "rounds": [{"candidates": [{"dense": dense, "keyword": 0.0}]}],
            "scope": {"similarity": dense}}


def test_calibration_never_uses_the_held_out_course():
    rows = []
    for course, shift in (("a", 0.0), ("b", 0.2)):
        rows += [saved_row(f"{course}{cls}", course, cls, score + shift)
                 for cls, score in (("A", 0.6), ("G", 0.4), ("O", 0.2))]
    run = analysis.Run(Path("run"), {
        "run_id": "run", "purpose": "full", "dataset": {"sha256": "x"},
        "settings": {"generation": "none", "sample": None, "fts_config": "english"},
    }, rows)
    folds = analysis.calibrate(run)["folds"]
    assert folds["a"]["tuned_on"] == ["b"]
    assert folds["a"]["dense"]["threshold"] == pytest.approx(0.7)  # between b's 0.6 and 0.8
    assert folds["b"]["dense"]["threshold"] == pytest.approx(0.5)
    assert folds["b"]["scope"]["threshold"] == pytest.approx(0.3)


def test_statistics_match_known_values():
    assert analysis.holm([0.01, 0.04, 0.03]) == pytest.approx([0.03, 0.06, 0.06])
    p, only_a, only_b = analysis.mcnemar([True] * 6 + [False], [False] * 6 + [False])
    assert (only_a, only_b) == (6, 0)
    assert p == pytest.approx(2 * 0.5**6)
    assert analysis.cohen_kappa(list("aabb"), list("aabb")) == 1.0
    assert analysis.cohen_kappa(list("aabb"), list("abab")) == 0.0
    mean, low, high = analysis.bootstrap_mean([0, 1] * 50)
    assert mean == 0.5
    assert 0.38 < low < 0.42 < 0.58 < high < 0.62


def test_aurc_rewards_good_ranking_and_shares_ties():
    errors = np.array([0.0, 0.0, 1.0, 1.0])
    assert analysis.aurc(np.array([4, 3, 2, 1]), errors) == pytest.approx((0 + 0 + 1 / 3 + 0.5) / 4)
    assert analysis.aurc(np.ones(4), errors) == pytest.approx(0.5)  # no information: base rate


def test_fallback_on_an_off_topic_question_is_wrong():
    row = {"class": "O", "action": "fallback"}
    assert not analysis.right_decision(row)
    assert analysis.right_decision({**row, "class": "G"})
    assert not analysis.right_decision({**row, "class": "A"})


def test_dry_runs_are_not_reported():
    run = analysis.Run(Path("run"), {"purpose": "dry_run"}, [])
    with pytest.raises(analysis.AnalysisError, match="Dry runs are not results"):
        analysis.check_runs([run], allow_dry_run=False)


def test_gate_only_counts_questions_the_gate_let_through(monkeypatch):
    monkeypatch.setattr(analysis, "BASE", dict(analysis.BASE))
    rows = [{"action": None, "action_reason": "not_generated"},
            {"action": "abstain", "action_reason": "gate"}]
    run = analysis.Run(Path("run"), {"settings": {"generation": "none"}}, rows)
    analysis.gate_decisions_only([run])
    assert [r["action"] for r in rows] == ["answer", "abstain"]

    answered = analysis.Run(Path("run"), {"settings": {"generation": "with_retrieval"}}, rows)
    with pytest.raises(analysis.AnalysisError, match="has answers"):
        analysis.gate_decisions_only([answered])
