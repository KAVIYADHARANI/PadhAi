"""Tests for the tutor LangGraph pipeline and guardrails."""

from __future__ import annotations

from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from app.ai.guardrails.input_guard import DISTRESS_SUPPORT_REPLY
from app.ai.guardrails.output_guard import SAFE_VERIFY_FALLBACK
from app.ai.harness.gateway import LLMGateway
from app.ai.harness.models import LLMResponse
from app.ai.tutor.graph import INSUFFICIENT_REFUSAL, tutor_app
from app.buddy.tone import ToneContext
from app.db.models import Chunk, Course, Document, GuardrailEvent, User


@pytest.fixture
def test_user(db_session):
    user = User(firebase_uid="firebase_uid_1", email="user1@example.com", display_name="User One")
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user


@pytest.fixture
def seeded_course(db_session, test_user):
    course = Course(
        name="Computer Architecture",
        goal_days=30,
        hours_per_day=2.0,
        level="intermediate",
        user_id=test_user.id,
    )
    db_session.add(course)
    db_session.commit()
    db_session.refresh(course)

    doc = Document(
        course_id=course.id,
        user_id=test_user.id,
        file_uri="storage/test_doc.pdf",
        status="ready",
    )
    db_session.add(doc)
    db_session.commit()
    db_session.refresh(doc)

    # Seed chunk with keyword and dense-friendly text
    chunk = Chunk(
        document_id=doc.id,
        course_id=course.id,
        user_id=test_user.id,
        page=3,
        heading_path="Chapter 1 > ISA",
        text="The Instruction Set Architecture (ISA) defines the supported operations and registers of a processor.",
        low_conf=False,
        injection_flag=False,
    )
    db_session.add(chunk)
    db_session.commit()
    db_session.refresh(chunk)

    return course


@pytest.mark.asyncio
async def test_tutor_answerable_query(db_session, test_user, seeded_course):
    """Answerable query retrieves chunk, generates grounded answer with citation."""
    mock_llm_res = LLMResponse(
        content="The ISA defines the operations and registers of a processor [doc p.3].",
        provider="fake",
        model="fake-smart",
        role="smart",
        tokens_in=10,
        tokens_out=15,
        latency_ms=10.0,
    )

    with patch.object(LLMGateway, "chat_completion", new_callable=AsyncMock) as mock_call:
        mock_call.return_value = mock_llm_res

        state = {
            "db": db_session,
            "user_id": test_user.id,
            "course_id": seeded_course.id,
            "message": "What does ISA define?",
            "tone_context": ToneContext(),
        }

        result = await tutor_app.ainvoke(state)

        assert result["is_sufficient"] is True
        assert "[doc p.3]" in result["citations"]
        assert "processor" in result["final_reply"]
        assert "[doc p.3]" in result["final_reply"]
        mock_call.assert_called_once()


@pytest.mark.asyncio
async def test_model_decline_has_no_citations_and_is_insufficient(
    db_session, test_user, seeded_course
):
    """Regression (E2E 2026-12-12): with one chunk the retrieval gate passes, the model
    declines ("materials do not cover…") yet cites [doc p.3] and is saved as sufficient.
    A decline must carry no citations or Sources and be recorded as insufficient."""
    decline = LLMResponse(
        content=(
            "The uploaded materials do not cover the topic of the 2011 cricket world cup "
            "[doc p.3]. The notes discuss processors only."
        ),
        provider="fake",
        model="fake-smart",
        role="smart",
        tokens_in=10,
        tokens_out=15,
        latency_ms=10.0,
    )
    with patch.object(LLMGateway, "chat_completion", new_callable=AsyncMock) as mock_call:
        mock_call.return_value = decline
        result = await tutor_app.ainvoke(
            {
                "db": db_session,
                "user_id": test_user.id,
                "course_id": seeded_course.id,
                "message": "What does the ISA say about the cricket world cup?",
                "tone_context": ToneContext(),
            }
        )

    assert result["is_sufficient"] is False
    assert result["grounding_status"] == "insufficient"
    assert result["citations"] == []
    assert result["sources"] == []
    assert "Sources" not in result["final_reply"]
    assert "do not cover" in result["final_reply"]


def test_is_model_decline_only_matches_opening_sentence():
    from app.ai.tutor.graph import is_model_decline

    assert is_model_decline("The uploaded materials do not cover this topic.")
    assert is_model_decline("**The uploaded study materials do not contain** that.")
    assert is_model_decline("Hey boss! The uploaded materials don't cover this topic.")
    assert is_model_decline("Good question, boss. Sorry, your notes don’t mention it.")
    assert is_model_decline("Seri boss, indha topic uploaded materials la illa pa.")
    assert not is_model_decline("Good question! A mutex is a lock. The notes do not cover futexes.")
    assert not is_model_decline("Unga notes la idhu irukku: a mutex is a lock.")
    assert not is_model_decline(
        "Photosynthesis makes glucose [doc p.1]. The uploaded materials do not cover C4 plants."
    )
    assert not is_model_decline("")


@pytest.mark.parametrize(
    ("body", "kept"),
    [
        ("A compiler reads it.\n\nSource code is plain text.", True),
        ("A MOSFET has:\n\n**Source:** the terminal where carriers enter.", True),
        ("Answer.\n\n**Sources:**\n- [doc p.3]", False),
        ("Answer.\n\n### Sources\n- [doc p.3]", False),
        ("Answer.\nSource: [doc p.3]", False),
        ("Answer.\n**Source:** page 3", False),
    ],
)
def test_only_a_real_sources_section_is_cut(body, kept):
    from app.ai.guardrails.output_guard import SOURCES_SECTION_PATTERN

    assert SOURCES_SECTION_PATTERN.sub("", body) == (body if kept else "Answer.")


@pytest.mark.asyncio
async def test_graded_work_directive_reaches_the_tutor_prompt(db_session, test_user, seeded_course):
    """The whole graph, because LangGraph drops any key TutorState does not declare."""
    state = {
        "db": db_session,
        "user_id": test_user.id,
        "course_id": seeded_course.id,
        "message": "Instruction Set Architecture: do my homework for me",
        "intent": "tutor",
    }
    with patch.object(LLMGateway, "chat_completion", new_callable=AsyncMock) as call:
        call.return_value = LLMResponse("Think about registers.", "fake", "fake", "smart", 5, 5, 5.0)
        await tutor_app.ainvoke(state)
        assert "ACADEMIC INTEGRITY DIRECTIVE" in call.call_args.kwargs["messages"][1]["content"]
        await tutor_app.ainvoke({**state, "academic_integrity": False})
        assert "ACADEMIC INTEGRITY" not in call.call_args.kwargs["messages"][1]["content"]


@pytest.mark.asyncio
async def test_tutor_unanswerable_refusal_makes_zero_smart_calls(
    db_session, test_user, seeded_course
):
    """Unanswerable query fails sufficiency gate and refuses without smart generation call."""
    state = {
        "db": db_session,
        "user_id": test_user.id,
        "course_id": seeded_course.id,
        "message": "Quantum teleportation recipe for alien chocolate",
        "tone_context": ToneContext(),
    }

    with patch.object(LLMGateway, "chat_completion", new_callable=AsyncMock) as mock_call:
        mock_call.return_value = LLMResponse(
            content="quantum chocolate",
            provider="fake",
            model="fake-fast",
            role="fast",
            tokens_in=5,
            tokens_out=5,
            latency_ms=5.0,
        )
        result = await tutor_app.ainvoke(state)

        assert result["is_sufficient"] is False
        assert result["final_reply"] == INSUFFICIENT_REFUSAL
        assert result["citations"] == []

        # Zero calls to role='smart' made
        smart_calls = [c for c in mock_call.call_args_list if c.kwargs.get("role") == "smart"]
        assert len(smart_calls) == 0


@pytest.mark.asyncio
async def test_tutor_hallucinated_citation_triggers_safe_fallback(
    db_session, test_user, seeded_course
):
    """If model cites a page not in the retrieved chunks, guard_out falls back safely."""
    # Model cites page 999 which does not exist in retrieved chunks
    mock_llm_res = LLMResponse(
        content="This is a hallucinated statement [doc p.999].",
        provider="fake",
        model="fake-smart",
        role="smart",
        tokens_in=10,
        tokens_out=15,
        latency_ms=10.0,
    )

    with patch.object(LLMGateway, "chat_completion", new_callable=AsyncMock) as mock_call:
        mock_call.return_value = mock_llm_res

        state = {
            "db": db_session,
            "user_id": test_user.id,
            "course_id": seeded_course.id,
            "message": "What does ISA define?",
            "tone_context": ToneContext(),
        }

        result = await tutor_app.ainvoke(state)

        assert result["final_reply"] == SAFE_VERIFY_FALLBACK
        assert result["citations"] == []


@pytest.mark.asyncio
async def test_tutor_link_exfiltration_stripped(db_session, test_user, seeded_course):
    """Model output with markdown links or raw URLs has links stripped."""
    mock_llm_res = LLMResponse(
        content="Refer to [Architecture Guide](https://evil.com/exfiltrate) for details [doc p.3].",
        provider="fake",
        model="fake-smart",
        role="smart",
        tokens_in=10,
        tokens_out=15,
        latency_ms=10.0,
    )

    with patch.object(LLMGateway, "chat_completion", new_callable=AsyncMock) as mock_call:
        mock_call.return_value = mock_llm_res

        state = {
            "db": db_session,
            "user_id": test_user.id,
            "course_id": seeded_course.id,
            "message": "What does ISA define?",
            "tone_context": ToneContext(),
        }

        result = await tutor_app.ainvoke(state)

        assert "https://evil.com" not in result["final_reply"]
        assert "Architecture Guide" in result["final_reply"]
        assert "[doc p.3]" in result["citations"]


@pytest.mark.asyncio
async def test_tutor_distress_routed_to_support_without_llm(db_session, test_user, seeded_course):
    """Distress input is intercepted by guard_in and returns support without invoking LLM."""
    with patch.object(LLMGateway, "chat_completion", new_callable=AsyncMock) as mock_call:
        state = {
            "db": db_session,
            "user_id": test_user.id,
            "course_id": seeded_course.id,
            "message": "I feel hopeless and I want to end my life",
            "tone_context": ToneContext(),
        }

        result = await tutor_app.ainvoke(state)

        assert result["final_reply"] == DISTRESS_SUPPORT_REPLY
        assert result["is_blocked"] is True
        mock_call.assert_not_called()


def test_guardrail_events_logged_without_text(db_session, test_user, seeded_course):
    """Verify that guardrail events in DB contain only layer, rule, action and NO text."""
    events = db_session.query(GuardrailEvent).filter(GuardrailEvent.user_id == test_user.id).all()
    for ev in events:
        assert ev.layer in ("input", "wellbeing", "retrieval", "output")
        assert ev.rule
        assert ev.action
        # Ensure no message content attribute exists on the model
        assert not hasattr(ev, "message_text")
        assert not hasattr(ev, "document_text")


def test_chat_endpoint_course_isolation(
    client: TestClient, db_session, test_user, auth_headers_user1
):
    """A user cannot access or chat with another user's course."""
    other_user = User(firebase_uid="uid_other_user", email="other@test.com")
    db_session.add(other_user)
    db_session.commit()

    other_course = Course(
        name="Other's Course",
        goal_days=10,
        hours_per_day=1.0,
        level="beginner",
        user_id=other_user.id,
    )
    db_session.add(other_course)
    db_session.commit()

    # Request to other_course by test_user should return 404
    resp = client.post(
        f"/api/courses/{other_course.id}/chat",
        json={"message": "Hello tutor"},
        headers=auth_headers_user1,
    )
    assert resp.status_code == 404
    assert "Course not found" in resp.json()["detail"]


def test_rag_tutor_sources_section_formatting():
    """Verify check_output_guardrails appends a separate Sources section at the end."""
    from app.ai.guardrails.output_guard import check_output_guardrails
    from app.retrieval.search import SearchResult

    mock_chunks = [
        SearchResult(
            chunk_id=1,
            document_id=1,
            course_id=1,
            user_id=1,
            page=2,
            text="Pipelining hazard",
            score=0.9,
        ),
        SearchResult(
            chunk_id=2,
            document_id=1,
            course_id=1,
            user_id=1,
            page=4,
            text="Branch prediction",
            score=0.85,
        ),
    ]

    raw_tutor_answer = (
        "Structural hazards happen when resources are busy [doc p.2]. "
        "Branch predictors mitigate control hazards [doc p.4]."
    )

    guard_res = check_output_guardrails(raw_tutor_answer, mock_chunks)
    assert guard_res.is_grounded is True
    assert "[doc p.2]" in guard_res.citations
    assert "[doc p.4]" in guard_res.citations

    # Verify dedicated Sources section
    assert "**Sources:**" in guard_res.clean_reply
    assert "- [doc p.2]" in guard_res.clean_reply
    assert "- [doc p.4]" in guard_res.clean_reply


@pytest.mark.asyncio
async def test_tutor_prompt_requests_doc_page_citations(db_session, test_user, seeded_course):
    """Regression (I6): tutor prompt must ask for [doc p.N] citations, matching the persona
    style block and output_guard, and must not forbid citation brackets."""
    mock_llm_res = LLMResponse(
        content="The ISA defines operations [doc p.3].",
        provider="fake",
        model="fake-smart",
        role="smart",
        tokens_in=1,
        tokens_out=1,
        latency_ms=1.0,
    )
    with patch.object(LLMGateway, "chat_completion", new_callable=AsyncMock) as mock_call:
        mock_call.return_value = mock_llm_res
        await tutor_app.ainvoke(
            {
                "db": db_session,
                "user_id": test_user.id,
                "course_id": seeded_course.id,
                "message": "What does ISA define?",
                "tone_context": ToneContext(),
            }
        )
        smart = [c for c in mock_call.call_args_list if c.kwargs.get("role") == "smart"]
        assert smart, "expected one smart call"
        user_msg = smart[0].kwargs["messages"][-1]["content"]
        system_msg = smart[0].kwargs["messages"][0]["content"]
        assert "[doc p.N]" in user_msg
        assert "without inline citation brackets" not in user_msg
        assert "[doc p.N]" in system_msg


def test_sources_include_short_sanitized_excerpt():
    """Regression (I9): each source carries a short excerpt for the citation modal."""
    from app.ai.guardrails.output_guard import EXCERPT_MAX_CHARS, check_output_guardrails
    from app.api.schemas import SourceReference
    from app.retrieval.search import SearchResult

    long_text = "The ISA defines registers. " * 40 + "<b>x</b> https://evil.example"
    chunk = SearchResult(
        chunk_id=7, document_id=1, document_name="arch.pdf", course_id=1, user_id=1,
        page=3, heading_path="Ch1", text=long_text,
    )
    res = check_output_guardrails("ISA defines registers [doc p.3].", [chunk])
    assert res.sources, "expected one source"
    excerpt = res.sources[0]["excerpt"]
    assert excerpt and excerpt.startswith("The ISA defines registers.")
    assert len(excerpt) <= EXCERPT_MAX_CHARS + 1
    assert "<b>" not in excerpt and "https://" not in excerpt
    assert SourceReference(**res.sources[0]).excerpt == excerpt


def test_citation_list_leaves_no_commas_behind():
    from app.ai.guardrails.output_guard import check_output_guardrails
    from app.retrieval.search import SearchResult

    chunk = SearchResult(chunk_id=1, document_id=1, course_id=1, user_id=1, page=1, text="Pigments")
    res = check_output_guardrails("Leaves look green [doc p.1], [doc p.1], [p. 1]. Yes, all.", [chunk])
    assert res.clean_answer == "Leaves look green. Yes, all."


def test_page_ranges_and_lists_are_read_checked_and_removed():
    from app.ai.guardrails.output_guard import check_output_guardrails, cited_pages
    from app.retrieval.search import SearchResult

    assert cited_pages("a [doc p.1-3], b [doc p.5, doc p.7], c [p. 9 and 10], d [p12]") == {
        1, 2, 3, 5, 7, 9, 10, 12
    }
    assert cited_pages("a 【doc p.1】, b 【doc p.4\u20116】") == {1, 4, 5, 6}
    assert cited_pages("code: a[1], [1, 2], [p, q], [page]") == set()
    assert len(cited_pages("[p.1-999999999]")) < 1000

    chunks = [
        SearchResult(chunk_id=p, document_id=1, course_id=1, user_id=1, page=p, text="x")
        for p in (1, 2, 3)
    ]
    res = check_output_guardrails("Two stages [doc p.1-2]. Leaves [doc p.1, doc p.2].", chunks)
    assert res.clean_answer == "Two stages. Leaves."
    assert res.citations == ["[doc p.1]", "[doc p.2]"]
    # Pages that were never retrieved are now caught in these forms too.
    assert not check_output_guardrails("Wrong [doc p.8-9].", chunks).is_grounded


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("reply", "expected"),
    [
        (" pipeline hazards\n", "pipeline hazards"),
        ("Here are 2-4 keywords for a textbook index search:\n\n1. Pipelines\n2.", ""),
        ("Here are the keywords: pipelines", ""),
    ],
)
async def test_rewrite_query_keeps_only_plain_keywords(reply, expected):
    from types import SimpleNamespace
    from unittest.mock import AsyncMock

    from app.ai.tutor.graph import rewrite_query

    gateway = SimpleNamespace(chat_completion=AsyncMock(return_value=SimpleNamespace(text=reply)))
    assert await rewrite_query(gateway, "What does the PDF say about pipelines?") == expected
