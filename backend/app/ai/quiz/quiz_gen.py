"""Quiz generation agent.

Follows BUILD_PLAYBOOK.md Phase 3 Task 3B:
- Given a topic, retrieves grounded chunks scoped strictly by (user_id, course_id).
- ONE MODEL_SMART StructuredCall returning questions with Pydantic validation:
  - answer must be one of the options.
  - explanation must be non-empty and reference >= 1 retrieved chunk ID.
  - no duplicate stems.
  - neutral language (zero persona banter).
- Retries with validation error on failure (max 2), then fails closed.
- Saves questions to the questions table and reuses the ones the student has not answered.
"""

from __future__ import annotations

import logging

from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.ai.harness.exceptions import HarnessError, StructuredOutputError
from app.ai.harness.gateway import LLMGateway
from app.ai.harness.models import ChatMessage, ModelRole
from app.ai.harness.structured import StructuredCall
from app.db.models import Attempt, Chunk, ChunkTopic, Course, Question, Topic

logger = logging.getLogger(__name__)


class GeneratedQuestion(BaseModel):
    """Pydantic schema for a single generated question."""

    stem: str = Field(..., description="Neutral question stem testing student understanding.")
    options: list[str] = Field(
        ..., min_length=2, max_length=6, description="Multiple-choice options."
    )
    answer: str = Field(
        ...,
        description="The correct answer string, must be an exact match with one of the options.",
    )
    explanation: str = Field(
        ..., description="Clear explanation citing evidence from source chunk(s)."
    )
    source_chunk_ids: list[int] = Field(
        ..., min_length=1, description="IDs of source chunks used to ground this question."
    )
    difficulty: float = Field(
        default=1.0,
        ge=0.5,
        le=3.0,
        description="Difficulty weight (1.0 easy, 1.5 medium, 2.0 hard).",
    )


class GeneratedQuiz(BaseModel):
    """Container for multiple generated quiz questions."""

    questions: list[GeneratedQuestion] = Field(..., min_length=1)


def get_topic_chunks(
    db: Session,
    course_id: int,
    topic_id: int,
    user_id: int,
    limit: int = 10,
    after: int = 0,
) -> list[Chunk]:
    """Grounded chunks of a topic for this user, starting after chunk ID ``after`` and wrapping."""
    # 1. Primary: Chunks mapped via chunk_topics
    chunks = (
        db.query(Chunk)
        .join(ChunkTopic, Chunk.id == ChunkTopic.chunk_id)
        .filter(
            ChunkTopic.topic_id == topic_id,
            Chunk.course_id == course_id,
            Chunk.user_id == user_id,
        )
        .order_by(Chunk.id <= after, Chunk.id)
        .limit(limit)
        .all()
    )

    # 2. Targeted fallback: match topic name in heading_path or text
    if not chunks:
        topic = db.query(Topic).filter(Topic.id == topic_id, Topic.course_id == course_id).first()
        if topic:
            topic_clean = topic.name.lower()
            course_chunks = (
                db.query(Chunk)
                .filter(
                    Chunk.course_id == course_id,
                    Chunk.user_id == user_id,
                )
                .order_by(Chunk.id <= after, Chunk.id)
                .all()
            )
            matched = [
                c
                for c in course_chunks
                if topic_clean in (c.heading_path or "").lower() or topic_clean in c.text.lower()
            ]
            if matched:
                chunks = matched[:limit]

    return chunks


def validate_generated_quiz(
    quiz: GeneratedQuiz,
    valid_chunk_ids: set[int],
    existing_stems: set[str],
) -> list[str]:
    """Validate quiz questions against grounding, option membership, and uniqueness rules."""
    errors: list[str] = []
    seen_stems = set(existing_stems)

    for idx, q in enumerate(quiz.questions):
        prefix = f"Question {idx + 1}"

        # Rule 1: answer must be among options
        if q.answer not in q.options:
            errors.append(f"{prefix}: answer '{q.answer}' is not in options {q.options}")

        # Rule 2: explanation must be non-empty
        if not q.explanation.strip():
            errors.append(f"{prefix}: explanation cannot be empty.")

        # Rule 3: source_chunk_ids must refer to actually retrieved chunks
        invalid_ids = [cid for cid in q.source_chunk_ids if cid not in valid_chunk_ids]
        if invalid_ids:
            errors.append(
                f"{prefix}: source_chunk_ids {invalid_ids} are not among retrieved chunks {list(valid_chunk_ids)}"
            )

        # Rule 4: no duplicate stems
        normalized_stem = q.stem.strip().lower()
        if normalized_stem in seen_stems:
            errors.append(f"{prefix}: duplicate question stem '{q.stem}'")
        seen_stems.add(normalized_stem)

    return errors


def _stored_questions(
    db: Session, course_id: int, topic_id: int, user_id: int
) -> tuple[list[Question], list[Question], list[Question]]:
    """A topic's usable questions: all, not answered yet, and answered (longest ago first)."""
    stored = (
        db.query(Question)
        .filter(Question.course_id == course_id, Question.topic_id == topic_id)
        .order_by(Question.id)
        .all()
    )
    # Leave out questions whose source text was deleted or replaced by a reprocess.
    source_ids = {cid for q in stored for cid in q.source_chunk_ids or []}
    live_ids = {
        cid
        for (cid,) in db.query(Chunk.id).filter(
            Chunk.id.in_(source_ids), Chunk.course_id == course_id, Chunk.user_id == user_id
        )
    }
    existing = [q for q in stored if live_ids.intersection(q.source_chunk_ids or [])]
    last_answered = {
        question_id: answered_at
        for question_id, answered_at in db.query(
            Attempt.question_id, func.max(Attempt.created_at)
        )
        .filter(Attempt.user_id == user_id, Attempt.topic_id == topic_id)
        .group_by(Attempt.question_id)
    }
    unanswered = [q for q in existing if q.id not in last_answered]
    answered = sorted(
        (q for q in existing if q.id in last_answered), key=lambda q: last_answered[q.id]
    )
    return existing, unanswered, answered


def _last_used_chunk(existing: list[Question]) -> int:
    """Go on where the newest question stopped, so a big topic is covered bit by bit.

    Not "unused chunks first": a title page never gives a question and would keep its place forever.
    """
    return max(existing[-1].source_chunk_ids) if existing else 0


async def generate_quiz(
    db: Session,
    gateway: LLMGateway,
    course_id: int,
    topic_id: int,
    user_id: int,
    count: int = 5,
) -> list[Question]:
    """Return questions this student has not answered yet, generating the missing ones.

    If generation fails, questions answered longest ago are repeated, when there are enough.
    """
    # Verify course ownership
    course = db.query(Course).filter(Course.id == course_id, Course.user_id == user_id).first()
    if not course:
        raise ValueError(f"Course {course_id} not found or access denied.")

    # Verify topic exists in course
    topic = db.query(Topic).filter(Topic.id == topic_id, Topic.course_id == course_id).first()
    if not topic:
        raise ValueError(f"Topic {topic_id} not found in course {course_id}.")

    existing, unanswered, answered = _stored_questions(db, course_id, topic_id, user_id)
    if len(unanswered) >= count:
        return unanswered[:count]

    chunks = get_topic_chunks(db, course_id, topic_id, user_id, after=_last_used_chunk(existing))
    if not chunks:
        raise ValueError("No study materials available to generate questions for this topic.")
    try:
        new = await _generate_questions(
            db,
            gateway,
            course_id,
            user_id,
            topic.name,
            count - len(unanswered),
            existing,
            chunks,
            {c.id: topic_id for c in chunks},
        )
    except HarnessError as exc:
        if len(existing) < count:
            raise
        logger.warning("No new quiz questions, repeating old ones: %s", type(exc).__name__)
        new = answered
    return (unanswered + new)[:count]


# Five topics with two chunks each: as much text for one AI call as a one-topic quiz.
TOPICS_PER_CALL = 5
CHUNKS_PER_TOPIC = 2


async def generate_course_quiz(
    db: Session, gateway: LLMGateway, course_id: int, user_id: int
) -> tuple[list[Question], list[str]]:
    """One question from every topic of the course, and the names of topics that have none.

    Unanswered questions come first, then new ones, then (if generation fails) answered ones.
    """
    course = db.query(Course).filter(Course.id == course_id, Course.user_id == user_id).first()
    if not course:
        raise ValueError(f"Course {course_id} not found or access denied.")
    topics = db.query(Topic).filter(Topic.course_id == course_id).order_by(Topic.id).all()

    picked: dict[int, Question] = {}
    repeats: dict[int, Question] = {}
    to_generate: list[tuple[Topic, list[Question]]] = []
    for topic in topics:
        existing, unanswered, answered = _stored_questions(db, course_id, topic.id, user_id)
        if unanswered:
            picked[topic.id] = unanswered[0]
            continue
        to_generate.append((topic, existing))
        if answered:
            repeats[topic.id] = answered[0]

    error: HarnessError | None = None
    for start in range(0, len(to_generate), TOPICS_PER_CALL):
        chunks: list[Chunk] = []
        topic_of: dict[int, int] = {}
        asked: list[Question] = []
        labels: list[str] = []
        for topic, existing in to_generate[start : start + TOPICS_PER_CALL]:
            found = get_topic_chunks(
                db, course_id, topic.id, user_id, after=_last_used_chunk(existing)
            )
            # A chunk can belong to two topics; it stands for only one of them here.
            own = [c for c in found if c.id not in topic_of][:CHUNKS_PER_TOPIC]
            if not own:
                continue
            chunks += own
            topic_of.update({c.id: topic.id for c in own})
            asked += existing
            labels.append(f"{topic.name} (chunks {', '.join(str(c.id) for c in own)})")
        if not chunks:
            continue
        label = "exactly one question for each of these topics: " + "; ".join(labels)
        try:
            new = await _generate_questions(
                db, gateway, course_id, user_id, label, len(labels), asked, chunks, topic_of
            )
        except HarnessError as exc:
            logger.warning("Course quiz generation stopped: %s", type(exc).__name__)
            error = exc
            break
        for question in new:
            picked.setdefault(question.topic_id, question)

    picked = repeats | picked
    if not picked:
        raise error or ValueError("No study materials available to generate questions.")
    return (
        [picked[t.id] for t in topics if t.id in picked],
        [t.name for t in topics if t.id not in picked],
    )


async def _generate_questions(
    db: Session,
    gateway: LLMGateway,
    course_id: int,
    user_id: int,
    topic_label: str,
    needed_count: int,
    existing: list[Question],
    chunks: list[Chunk],
    topic_of: dict[int, int],
) -> list[Question]:
    """Generate, validate and save new questions that do not repeat the existing ones.

    A question belongs to the topic of the first chunk it cites (``topic_of``: chunk ID to topic ID).
    """
    valid_chunk_ids = {c.id for c in chunks}
    existing_stems = {q.stem.strip().lower() for q in existing}

    # Build context XML
    chunk_xmls: list[str] = []
    for c in chunks:
        untrusted_flag = ' untrusted="true"' if c.injection_flag else ""
        chunk_xmls.append(
            f'<chunk id="{c.id}" page="{c.page}"{untrusted_flag}>\n{c.text}\n</chunk>'
        )
    context_text = "\n".join(chunk_xmls)

    system_prompt = (
        "You are an academic assessment question generator. "
        "Generate high-quality multiple choice quiz questions strictly grounded in the provided course study chunks.\n\n"
        "RULES:\n"
        "1. GROUNDING: Answer and explanation must be fully justified by the text inside the <chunk> elements. "
        "Do not invent facts or extrapolate beyond what is stated.\n"
        "2. NEUTRAL TONE: Write in completely neutral academic language. No bot persona, no slang, no conversational chatter.\n"
        "3. FORMAT: Each question must have 4 plausible options.\n"
        "4. VALIDATION: 'answer' MUST match exactly one of the options in 'options'.\n"
        "5. CITATION: 'source_chunk_ids' must contain the exact chunk ID(s) grounding the question.\n"
        "6. UNIQUENESS: Do not repeat questions or question stems."
    )

    avoid_text = (
        "ALREADY ASKED (write different questions):\n"
        + "\n".join(f"- {q.stem}" for q in existing)
        + "\n\n"
        if existing
        else ""
    )
    user_prompt = (
        f"Topic: {topic_label}\n"
        f"Required questions: {needed_count}\n\n"
        f"STUDY CHUNKS:\n{context_text}\n\n"
        f"{avoid_text}"
        f"Generate {needed_count} grounded questions matching the schema."
    )

    structured_caller = StructuredCall(gateway=gateway)
    messages = [
        ChatMessage(role="system", content=system_prompt),
        ChatMessage(role="user", content=user_prompt),
    ]

    # Loop with up to 2 domain-validation retries
    max_retries = 2
    saved_questions: list[Question] = []

    db.commit()  # give the connection back while the AI answers
    for attempt in range(max_retries + 1):
        try:
            result = await structured_caller.execute(
                schema=GeneratedQuiz,
                messages=messages,
                role=ModelRole.SMART,
                temperature=0.2,
                user_id=user_id,
                course_id=course_id,
                agent_name="quiz_gen",
                max_retries=1,
            )
        except StructuredOutputError as e:
            logger.error("StructuredCall failed for quiz_gen: %s", e)
            if attempt >= max_retries:
                raise
            continue

        errors = validate_generated_quiz(result, valid_chunk_ids, existing_stems)
        if not errors:
            # All validation checks passed! Persist to DB
            for gq in result.questions:
                q_model = Question(
                    course_id=course_id,
                    topic_id=topic_of[gq.source_chunk_ids[0]],
                    stem=gq.stem.strip(),
                    question_type="mcq",
                    options=gq.options,
                    answer=gq.answer.strip(),
                    explanation=gq.explanation.strip(),
                    source_chunk_ids=gq.source_chunk_ids,
                    difficulty=gq.difficulty,
                )
                db.add(q_model)
                saved_questions.append(q_model)

            db.commit()
            for q_model in saved_questions:
                db.refresh(q_model)
            return saved_questions

        # Validation failed on domain rules. The errors quote questions and answers: never log them.
        logger.warning(
            "Quiz domain validation failed on attempt %d: %d errors", attempt, len(errors)
        )
        if attempt < max_retries:
            messages.append(ChatMessage(role="assistant", content=result.model_dump_json()))
            messages.append(
                ChatMessage(
                    role="user",
                    content=(
                        "The quiz questions failed validation with these errors:\n"
                        + "\n".join(f"- {err}" for err in errors)
                        + "\nPlease fix these errors and regenerate strictly adhering to all rules."
                    ),
                )
            )
        else:
            raise StructuredOutputError(
                f"Quiz validation failed after {max_retries} retries ({len(errors)} errors)"
            )

    return saved_questions
