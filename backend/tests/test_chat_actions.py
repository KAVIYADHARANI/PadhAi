"""Regression tests (I7): chat write actions ask first, run the real generator on confirm,
and link to the result's tab; follow-up chips carry the agent to navigate to."""

from __future__ import annotations

import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from app.ai.actions.chat_actions import _match_topic, resolve_topic
from app.db.models import Course, Mastery, Question, RoadmapItem, Topic, User

H = {"Authorization": "Bearer token_user_1"}


@pytest.fixture
def course_with_topics(db_session):
    user = User(email="act@example.com", firebase_uid="firebase_uid_1")
    db_session.add(user)
    db_session.commit()
    course = Course(user_id=user.id, name="Bio", goal_days=5)
    db_session.add(course)
    db_session.commit()
    t1 = Topic(course_id=course.id, name="Cell Biology")
    t2 = Topic(course_id=course.id, name="Genetics")
    db_session.add_all([t1, t2])
    db_session.commit()
    return user, course, t1, t2


def test_write_request_asks_for_confirmation_and_does_not_generate(
    client: TestClient, db_session, course_with_topics
):
    user, course, *_ = course_with_topics
    with patch("app.ai.quiz.quiz_gen.generate_quiz", new_callable=AsyncMock) as gen:
        res = client.post(
            f"/api/courses/{course.id}/chat", json={"message": "/quiz genetics"}, headers=H
        )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["confirmation_chip"]
    assert body["pending_action"]["agent"] == "quiz_gen"
    assert body["action_result"] is None
    gen.assert_not_called()
    assert db_session.query(Question).count() == 0


def test_confirm_runs_real_generator_and_links_to_tab(client: TestClient, db_session, course_with_topics):
    user, course, _, genetics = course_with_topics
    fake_questions = [SimpleNamespace(id=i) for i in range(3)]
    with patch(
        "app.ai.quiz.quiz_gen.generate_quiz", new=AsyncMock(return_value=fake_questions)
    ) as gen:
        res = client.post(
            f"/api/courses/{course.id}/chat",
            json={
                "message": "Generate a practice quiz on genetics?",
                "intent": "confirm",
                "action": {"agent": "quiz_gen", "topic_hint": "genetics"},
            },
            headers=H,
        )
    assert res.status_code == 200, res.text
    body = res.json()
    gen.assert_awaited_once()
    assert gen.await_args.kwargs["topic_id"] == genetics.id
    assert gen.await_args.kwargs["user_id"] == user.id
    assert body["confirmation_chip"] is None
    assert body["action_result"] == {
        "agent": "quiz_gen",
        "tab": "quiz",
        "topic_id": genetics.id,
        "topic_name": "Genetics",
        "count": 3,
    }
    assert "3 practice questions" in body["reply"]


def test_confirm_without_action_does_not_execute(client: TestClient, course_with_topics):
    """'confirm' with no structured action must never run a generator (no chip loop either)."""
    _, course, *_ = course_with_topics
    with patch("app.ai.quiz.quiz_gen.generate_quiz", new_callable=AsyncMock) as gen:
        res = client.post(
            f"/api/courses/{course.id}/chat",
            json={"message": "/quiz", "intent": "confirm"},
            headers=H,
        )
    assert res.status_code == 200
    gen.assert_not_called()
    assert res.json()["pending_action"]["agent"] == "quiz_gen"


def test_confirm_flashcards_and_roadmap(client: TestClient, course_with_topics):
    _, course, cell, _ = course_with_topics
    with patch(
        "app.ai.flashcards.flashcard_gen.generate_flashcards_for_topic",
        new=AsyncMock(return_value=[1, 2]),
    ):
        res = client.post(
            f"/api/courses/{course.id}/chat",
            json={"message": "ok", "intent": "confirm", "action": {"agent": "flashcards", "topic_hint": "cell"}},
            headers=H,
        )
    assert res.json()["action_result"]["tab"] == "flashcards"
    assert res.json()["action_result"]["topic_id"] == cell.id

    with patch(
        "app.ai.roadmap.roadmap_gen.generate_course_roadmap", new=AsyncMock(return_value=[1, 2, 3])
    ) as gen_rm:
        res = client.post(
            f"/api/courses/{course.id}/chat",
            json={"message": "ok", "intent": "confirm", "action": {"agent": "roadmap"}},
            headers=H,
        )
    gen_rm.assert_awaited_once()
    assert res.json()["action_result"]["tab"] == "roadmap"
    assert res.json()["action_result"]["count"] == 3


def test_generator_failure_gives_clear_reply(client: TestClient, course_with_topics):
    _, course, *_ = course_with_topics
    with patch("app.ai.quiz.quiz_gen.generate_quiz", new=AsyncMock(side_effect=RuntimeError("x"))):
        res = client.post(
            f"/api/courses/{course.id}/chat",
            json={"message": "ok", "intent": "confirm", "action": {"agent": "quiz_gen"}},
            headers=H,
        )
    body = res.json()
    assert body["action_result"] is None
    assert body["reply"].startswith("I couldn't finish that right now")


def test_sse_emits_pending_action_and_action_result(client: TestClient, course_with_topics):
    _, course, *_ = course_with_topics
    res = client.post(
        f"/api/courses/{course.id}/chat",
        json={"message": "Quiz me on genetics and make flashcards", "stream": True},
        headers=H,
    )
    chip_line = next(
        line for line in res.text.split("\n\n") if line.startswith("event: chip")
    )
    chip = json.loads(chip_line.split("data: ", 1)[1])
    assert chip["pending_action"]["agent"] == "quiz_gen"
    assert chip["follow_up_agent"] == "flashcards"

    with patch(
        "app.ai.quiz.quiz_gen.generate_quiz", new=AsyncMock(return_value=[SimpleNamespace(id=1)])
    ):
        res = client.post(
            f"/api/courses/{course.id}/chat",
            json={"message": "ok", "intent": "confirm", "stream": True, "action": {"agent": "quiz_gen"}},
            headers=H,
        )
    assert "event: action_result" in res.text


def test_resolve_topic_hint_then_weakest_then_none(db_session, course_with_topics):
    user, course, cell, genetics = course_with_topics
    assert resolve_topic(db_session, course.id, user.id, "GENETICS").id == genetics.id
    db_session.add_all(
        [
            Mastery(user_id=user.id, course_id=course.id, topic_id=cell.id, score=0.9),
            Mastery(user_id=user.id, course_id=course.id, topic_id=genetics.id, score=0.2),
        ]
    )
    db_session.commit()
    assert resolve_topic(db_session, course.id, user.id, "nonexistent").id == genetics.id
    empty = Course(user_id=user.id, name="Empty")
    db_session.add(empty)
    db_session.commit()
    assert resolve_topic(db_session, empty.id, user.id, None) is None


@pytest.mark.parametrize(
    ("hint", "expected"),
    [
        ("pipelining", "Pipeline Hazards in Processors"),
        ("processor pipelines", "Pipeline Hazards in Processors"),
        ("mitosis", None),
        ("photosystem", None),
        ("pipeline costs", None),
        ("  ", None),
    ],
)
def test_match_topic_accepts_word_forms_only(hint, expected):
    topics = [
        SimpleNamespace(name=n)
        for n in ("Photosynthesis Overview", "Meiosis", "Pipeline Hazards in Processors")
    ]
    match = _match_topic(topics, hint)
    assert (match.name if match else None) == expected


@pytest.mark.parametrize(("hint", "told"), [("volcanoes", True), ("genetics", False), (None, False)])
def test_reply_says_when_the_asked_topic_was_not_found(
    client: TestClient, course_with_topics, hint, told
):
    _, course, *_ = course_with_topics
    with patch("app.ai.quiz.quiz_gen.generate_quiz", new=AsyncMock(return_value=[1])):
        res = client.post(
            f"/api/courses/{course.id}/chat",
            json={"message": "ok", "intent": "confirm", "action": {"agent": "quiz_gen", "topic_hint": hint}},
            headers=H,
        )
    assert ("couldn't find the topic" in res.json()["reply"]) is told


def test_no_new_flashcards_is_not_reported_as_done(client: TestClient, course_with_topics):
    _, course, *_ = course_with_topics
    with patch(
        "app.ai.flashcards.flashcard_gen.generate_flashcards_for_topic", new=AsyncMock(return_value=[])
    ):
        res = client.post(
            f"/api/courses/{course.id}/chat",
            json={"message": "yes", "intent": "confirm", "action": {"agent": "flashcards", "topic_hint": "genetics"}},
            headers=H,
        )
    assert "Done" not in res.json()["reply"]
    assert "no new flashcards" in res.json()["reply"]


@pytest.fixture
def course_with_plan(db_session, course_with_topics):
    user, course, cells, genetics = course_with_topics
    db_session.add_all(
        [
            RoadmapItem(
                course_id=course.id,
                user_id=user.id,
                day=day,
                topic_id=topic.id,
                topic_name=topic.name,
                title=f"{topic.name}: core ideas",
                tasks=[
                    {"id": f"d{day}t1", "task": f"Read about {topic.name}", "estimated_minutes": 40, "completed": day == 1},
                    {"id": f"d{day}t2", "task": f"Draw {topic.name}", "estimated_minutes": 20, "completed": day == 1},
                ],
                completed=day == 1,
            )
            for day, topic in ((1, cells), (2, genetics))
        ]
    )
    db_session.commit()
    return course


def ask(client, course, message):
    res = client.post(f"/api/courses/{course.id}/chat", json={"message": message}, headers=H)
    assert res.status_code == 200, res.text
    return res.json()


@pytest.mark.parametrize(
    "message",
    ["what should i study today", "Show my study roadmap", "/plan", "mam inniku naa ena padikanum"],
)
def test_plan_question_reads_the_saved_plan(client: TestClient, course_with_plan, message):
    body = ask(client, course_with_plan, message)
    assert body["confirmation_chip"] is None
    assert body["pending_action"] is None
    assert "day 2" in body["reply"]
    assert "Read about Genetics" in body["reply"]
    assert "Draw Genetics" in body["reply"]
    assert "Cell Biology" not in body["reply"]  # that day is done
    assert "2 of 4" in body["reply"]
    assert body["action_result"]["tab"] == "roadmap"


@pytest.mark.parametrize("message", ["replan my roadmap", "make me a new study plan"])
def test_plan_change_still_asks_first(client: TestClient, course_with_plan, message):
    body = ask(client, course_with_plan, message)
    assert body["confirmation_chip"]
    assert body["pending_action"]["agent"] == "roadmap"


def test_plan_question_without_a_plan_offers_to_make_one(client: TestClient, course_with_topics):
    body = ask(client, course_with_topics[1], "what should i study today")
    assert body["pending_action"]["agent"] == "roadmap"


def test_finished_plan_says_so(client: TestClient, db_session, course_with_plan):
    item = db_session.query(RoadmapItem).filter_by(course_id=course_with_plan.id, day=2).one()
    item.tasks = [{**t, "completed": True} for t in item.tasks]
    db_session.commit()
    body = ask(client, course_with_plan, "what should i study today")
    assert "finished every task" in body["reply"]


def test_plan_of_another_user_is_not_shown(client: TestClient, db_session, course_with_plan):
    other = User(email="other@example.com", firebase_uid="firebase_uid_other")
    db_session.add(other)
    db_session.commit()
    db_session.query(RoadmapItem).update({RoadmapItem.user_id: other.id})
    db_session.commit()
    assert "Genetics" not in ask(client, course_with_plan, "what should i study today")["reply"]
