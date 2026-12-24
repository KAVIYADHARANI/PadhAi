"""Tutor answers: citations are required, name the right PDF, and follow the conversation."""

from __future__ import annotations

from app.ai.guardrails.output_guard import SAFE_VERIFY_FALLBACK
from app.ai.tutor.graph import finalize_answer
from app.retrieval.search import SearchResult


def result(chunk_id: int, document_id: int, page: int, name: str = "") -> SearchResult:
    return SearchResult(
        chunk_id=chunk_id,
        document_id=document_id,
        document_name=name or f"file{document_id}.pdf",
        course_id=1,
        user_id=1,
        page=page,
        text=f"text of chunk {chunk_id}",
        score=0.9,
    )


ONE_PDF = [result(1, 7, 3), result(2, 7, 4)]
TWO_PDFS = [result(1, 7, 3), result(2, 9, 3), result(3, 9, 5)]


def test_answer_without_a_citation_is_not_shown_as_grounded():
    final = finalize_answer("Pipelines overlap instructions.", ONE_PDF)
    assert final["grounding_status"] == "unverified"
    assert final["final_reply"] == final["clean_answer"] == SAFE_VERIFY_FALLBACK
    assert final["citations"] == final["sources"] == []


def test_decline_without_a_citation_is_still_a_decline():
    final = finalize_answer("The uploaded materials do not cover this topic.", ONE_PDF)
    assert final["grounding_status"] == "insufficient"
    assert final["final_reply"] == "The uploaded materials do not cover this topic."
