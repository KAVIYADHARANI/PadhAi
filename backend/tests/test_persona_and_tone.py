"""Tests for persona packs, deterministic tone engine, and prompt builder."""

from __future__ import annotations

import pytest

from app.ai.tutor.graph import build_answer_messages
from app.buddy.tone import ToneContext, select_tone
from app.persona.loader import load_persona_pack
from app.persona.prompt_builder import (
    GROUNDING_RULES,
    PERSONA_BOUNDARY_DISCLAIMER,
    build_language_instruction,
    build_tutor_system_prompt,
    is_tanglish,
)


@pytest.mark.parametrize(
    ("context", "expected_tone"),
    [
        # 1. Distress detected -> Persona OFF (highest precedence)
        (
            ToneContext(distress_flag=True, quiz_active=True, mastery_event=True),
            "off",
        ),
        (
            ToneContext(distress_flag=True, minutes_since_last_session=3000.0),
            "off",
        ),
        # 2. Active quiz question -> Serious
        (
            ToneContext(quiz_active=True, mastery_event=True, recent_miss_count=3),
            "serious",
        ),
        (
            ToneContext(quiz_active=True, minutes_since_last_session=2000.0),
            "serious",
        ),
        # 3. User setting "serious" -> Serious
        (
            ToneContext(user_tone_setting="serious", mastery_event=True),
            "serious",
        ),
        # 4. Break suggestion -> Checkin
        (
            ToneContext(break_prompt=True, recent_miss_count=3),
            "checkin",
        ),
        # 5. Mastery gain -> Hype
        (
            ToneContext(mastery_event=True, recent_miss_count=1),
            "hype",
        ),
        # 6. Struggling (recent misses >= 2) -> Patient
        (
            ToneContext(recent_miss_count=2),
            "patient",
        ),
        (
            ToneContext(recent_miss_count=5),
            "patient",
        ),
        # 7. Returning after gap (>24h / 1440 mins) & not yet teased -> Playful
        (
            ToneContext(
                minutes_since_last_session=1500.0,
                teased_this_session=False,
                user_tone_setting="balanced",
            ),
            "playful",
        ),
        (
            ToneContext(
                minutes_since_last_session=2880.0,
                teased_this_session=False,
                user_tone_setting="full",
            ),
            "playful",
        ),
        # 8. Returning after gap, but already teased this session -> Max one tease per session enforced
        (
            ToneContext(
                minutes_since_last_session=1500.0,
                teased_this_session=True,
                user_tone_setting="balanced",
            ),
            "patient",
        ),
        # 9. Normal default study session -> Patient
        (
            ToneContext(minutes_since_last_session=30.0, recent_miss_count=0),
            "patient",
        ),
    ],
)
def test_select_tone_table_driven(context: ToneContext, expected_tone: str):
    """Test every row and priority boundary of deterministic tone selection."""
    assert select_tone(context) == expected_tone


def test_seed_lines_bank_loaded():
    """Verify seed lines are loaded and conform to README 11.5 schema."""
    pack = load_persona_pack("tanglish")
    assert pack.name == "tanglish"
    assert len(pack.lines) == 13
    assert len({line.id for line in pack.lines}) == len(pack.lines)

    for line in pack.lines:
        assert line.id
        assert line.trigger in {
            "struggling_topic",
            "low_quiz_score",
            "mastery_gained",
            "long_unbroken_study",
            "quiz_streak",
            "break_prompt",
            "fallback",
            "left_frame",
            "look_away",
            "drowsiness",
        }
        assert line.tone in {"patient", "hype", "friendly_checkin", "friendly", "strict"}
        assert line.reviewed_by == "pending"
        assert line.text


def test_prompt_builder_grounding_precedes_persona():
    """Security rule: Grounding rules must be positioned BEFORE persona block."""
    prompt = build_tutor_system_prompt(tone="patient", pack_name="tanglish")

    grounding_idx = prompt.find("GROUNDING & INTEGRITY RULES")
    persona_idx = prompt.find("PERSONA STYLE SPECIFICATION")

    assert grounding_idx != -1
    assert persona_idx != -1
    assert grounding_idx < persona_idx, "Grounding rules must come before persona block"
    assert GROUNDING_RULES in prompt
    assert PERSONA_BOUNDARY_DISCLAIMER in prompt
    assert "[doc p.N]" in prompt


def test_prompt_builder_tone_off_omits_persona():
    """Distress/off mode must disable jokes, slang, and banter."""
    prompt = build_tutor_system_prompt(tone="off", pack_name="tanglish")
    assert "Persona mode is currently OFF" in prompt
    assert "Do not use jokes, slang, memes" in prompt
    # Grounding remains intact
    assert "GROUNDING & INTEGRITY RULES" in prompt


def test_mascot_name_swap_changes_only_name():
    """Swapping MASCOT_NAME must change only the name without altering grounding."""
    prompt_a = build_tutor_system_prompt(mascot_name="AlphaBot", pack_name="english")
    prompt_b = build_tutor_system_prompt(mascot_name="BetaBot", pack_name="english")

    assert "AlphaBot" in prompt_a
    assert "BetaBot" in prompt_b
    assert "AlphaBot" not in prompt_b

    # Verify that replacing BetaBot with AlphaBot produces identical text
    assert prompt_b.replace("BetaBot", "AlphaBot") == prompt_a


def test_unknown_trigger_gets_pack_fallback_not_unrelated_line():
    """Regression (N3): an unknown trigger must not return the first line of another trigger."""
    from app.persona.loader import select_line

    for pack_name in ("tanglish", "english"):
        pack = load_persona_pack(pack_name)
        chosen = select_line(pack, "no_such_trigger")
        assert chosen is not None
        assert chosen.trigger == "fallback"
        assert chosen.reviewed_by == "pending"

    pack = load_persona_pack("tanglish")
    assert select_line(pack, "quiz_streak", "hype").id == "quiz_streak_01"
    # Unknown tone for a known trigger still returns that trigger's line.
    assert select_line(pack, "quiz_streak", "serious").trigger == "quiz_streak"


def test_buddy_line_endpoint_unknown_trigger(client, db_session):
    from app.db.models import User

    db_session.add(User(email="n3@example.com", firebase_uid="firebase_uid_1"))
    db_session.commit()
    res = client.get(
        "/api/buddy/line?trigger=welcome_ready", headers={"Authorization": "Bearer token_user_1"}
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["id"].startswith("fallback")
    assert body["trigger"] == "welcome_ready"
    assert "{{" not in body["line"]


def test_all_line_ids_unique_and_pending_review():
    """Every line in every pack has a unique id and stays pending until a human reviews it."""
    for pack_name in ("tanglish", "english"):
        pack = load_persona_pack(pack_name)
        assert len({line.id for line in pack.lines}) == len(pack.lines)
        assert all(line.reviewed_by == "pending" for line in pack.lines)


@pytest.mark.parametrize(
    ("question", "expected"),
    [
        ("Recursion na enna?", True),
        ("Stack-kum queue-kum difference?", True),
        ("Explain pointers simple-ah", True),
        ("EPDI work aagudhu?", True),
        ("What is recursion?", False),
        ("Explain Na and K ions, the yen, and Leonardo da Vinci", False),
        ("What is a state-of-the-art k-nn or an add-on?", False),
        ("", False),
    ],
)
def test_is_tanglish(question, expected):
    assert is_tanglish(question) is expected


def test_reply_language_line_is_last_and_respects_english_settings():
    question = "Recursion na enna?"
    prompt = build_answer_messages(question, [])[0][-1]["content"]
    assert "Reply language" in prompt.splitlines()[-1]
    assert "Reply language" not in build_answer_messages("What is recursion?", [])[0][-1]["content"]
    assert build_language_instruction(question, "patient", english_only=True) == ""
    assert build_language_instruction(question, "off") == ""
