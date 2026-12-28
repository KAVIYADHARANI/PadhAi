"""Chat actions: confirmed writes (quiz, flashcards, roadmap) and reading the saved plan.

Chat never writes without confirmation: the router attaches a confirmation chip plus a
structured ``pending_action``; only a follow-up request with ``intent="confirm"`` and that
action runs the real generator here. The reply links to the result in its tab via
``action_result`` (agent, tab, topic, count). Topic choice is deterministic code, not the LLM.
"""

from __future__ import annotations

import logging
import os
import re
from typing import Any

from sqlalchemy.orm import Session

from app.ai.guardrails.output_guard import sanitize_markup
from app.ai.harness.gateway import LLMGateway
from app.db.models import Mastery, RoadmapItem, Topic

logger = logging.getLogger(__name__)

TAB_FOR_AGENT: dict[str, str] = {
    "quiz_gen": "quiz",
    "flashcards": "flashcards",
    "roadmap": "roadmap",
    "insights": "progress",
    "tutor": "chat",
}

DEFAULT_QUIZ_COUNT = 5
DEFAULT_FLASHCARD_COUNT = 5


def _same_word(a: str, b: str) -> bool:
    """True for forms of one word: "pipelining" and "pipeline", not "mitosis" and "meiosis"."""
    shared = len(os.path.commonprefix([a, b]))
    return shared >= 4 and shared >= 0.75 * min(len(a), len(b)) and shared >= 0.55 * max(len(a), len(b))


def _match_topic(topics: list[Topic], hint: str | None) -> Topic | None:
    """The topic the student named, or None. Every longer word of the hint must be in the name."""
    h = (hint or "").strip().lower()
    if not h:
        return None
    names = [(t, (t.name or "").lower()) for t in topics]
    for t, name in names:
        if h in name or (name and name in h):
            return t
    words = re.findall(r"\w{4,}", h)
    for t, name in names:
        name_words = re.findall(r"\w{4,}", name)
        if words and all(any(_same_word(w, n) for n in name_words) for w in words):
            return t
    return None


def resolve_topic(db: Session, course_id: int, user_id: int, hint: str | None) -> Topic | None:
    """Pick the topic for a chat action.

    1. A course topic that matches the hint (see ``_match_topic``).
    2. Otherwise the student's weakest topic (lowest mastery score; unseen topics first).
    3. Otherwise the first topic of the course.
    """
    topics = db.query(Topic).filter(Topic.course_id == course_id).order_by(Topic.id).all()
    if not topics:
        return None

    named = _match_topic(topics, hint)
    if named:
        return named

    scores = {
        m.topic_id: m.score
        for m in db.query(Mastery).filter(Mastery.course_id == course_id, Mastery.user_id == user_id)
    }
    return min(topics, key=lambda t: (scores.get(t.id, -1.0), t.id))


def read_plan(db: Session, course_id: int, user_id: int) -> tuple[str, dict[str, Any]] | None:
    """The open tasks of the first unfinished day of the saved plan; None without a plan.

    Read-only and written by code, so it needs no confirmation and no AI call.
    """
    items = (
        db.query(RoadmapItem)
        .filter(RoadmapItem.course_id == course_id, RoadmapItem.user_id == user_id)
        .order_by(RoadmapItem.day)
        .all()
    )
    if not items:
        return None
    tasks = [t for item in items for t in item.tasks or []]
    done = sum(1 for t in tasks if t.get("completed"))
    result = {"agent": "roadmap", "tab": TAB_FOR_AGENT["roadmap"], "topic_id": None, "topic_name": None}
    for item in items:
        todo = [t for t in item.tasks or [] if not t.get("completed")]
        if todo:
            lines = [f"- {t['task']} (about {t.get('estimated_minutes', 30)} min)" for t in todo]
            reply = (
                f"Your plan is on day {item.day}, {item.topic_name}. Study this today:\n\n"
                + "\n".join(lines)
                + f"\n\nYou have done {done} of {len(tasks)} tasks."
            )
            return sanitize_markup(reply), {**result, "count": len(todo)}
    return "You have finished every task in your study plan. A quiz is a good way to revise.", {
        **result,
        "count": 0,
    }


async def run_write_action(
    agent: str,
    topic_hint: str | None,
    *,
    db: Session,
    gateway: LLMGateway | None,
    course_id: int,
    user_id: int,
) -> tuple[str, dict[str, Any] | None]:
    """Execute a confirmed write action. Returns (reply_text, action_result or None)."""
    gw = gateway or LLMGateway()
    tab = TAB_FOR_AGENT.get(agent, "chat")

    try:
        if agent in ("quiz_gen", "flashcards"):
            topic = resolve_topic(db, course_id, user_id, topic_hint)
            if topic is None:
                return (
                    "I need study material first. Upload a PDF in the Knowledge Base tab, "
                    "then ask me again.",
                    None,
                )
            if agent == "quiz_gen":
                from app.ai.quiz.quiz_gen import generate_quiz

                items = await generate_quiz(
                    db=db,
                    gateway=gw,
                    course_id=course_id,
                    topic_id=topic.id,
                    user_id=user_id,
                    count=DEFAULT_QUIZ_COUNT,
                )
                noun = "practice question"
            else:
                from app.ai.flashcards.flashcard_gen import generate_flashcards_for_topic

                items = await generate_flashcards_for_topic(
                    db=db,
                    gateway=gw,
                    course_id=course_id,
                    user_id=user_id,
                    topic_id=topic.id,
                    count=DEFAULT_FLASHCARD_COUNT,
                )
                noun = "flashcard"
            count = len(items)
            if count == 0:
                return (
                    f"I made no new {noun}s on \"{topic.name}\". "
                    "The ones you already have may cover it, or it has no study material yet.",
                    None,
                )
            plural = "" if count == 1 else "s"
            reply = f"Done! {count} {noun}{plural} on \"{topic.name}\" are ready."
            if topic_hint and topic_hint.strip() and _match_topic([topic], topic_hint) is None:
                reply += (
                    " I couldn't find the topic you asked for in this course, "
                    "so I used your weakest one."
                )
            return reply, {
                "agent": agent,
                "tab": tab,
                "topic_id": topic.id,
                "topic_name": topic.name,
                "count": count,
            }

        if agent == "roadmap":
            from app.ai.roadmap.roadmap_gen import generate_course_roadmap, replan_course_roadmap

            has_roadmap = (
                db.query(RoadmapItem.id)
                .filter(RoadmapItem.course_id == course_id, RoadmapItem.user_id == user_id)
                .first()
                is not None
            )
            if has_roadmap:
                items = await replan_course_roadmap(
                    course_id=course_id, user_id=user_id, db=db, gateway=gw
                )
                reply = f"Done! Your roadmap was re-planned ({len(items)} days)."
            else:
                items = await generate_course_roadmap(
                    course_id=course_id, user_id=user_id, db=db, gateway=gw
                )
                reply = f"Done! Your study roadmap is ready ({len(items)} days)."
            return reply, {"agent": agent, "tab": tab, "topic_id": None, "topic_name": None, "count": len(items)}
    except Exception as exc:  # generator/LLM failure: clear message, no internals or text
        logger.warning("Chat write action failed: agent=%s error=%s", agent, type(exc).__name__)
        detail = getattr(exc, "detail", None)
        reason = detail if isinstance(detail, str) else "please try again from its tab"
        return f"I couldn't finish that right now ({reason}).", None

    return "That action isn't available from chat.", None
