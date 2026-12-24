"""Tutor answers: citations are required, name the right PDF, and follow the conversation."""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from app.ai.guardrails.output_guard import SAFE_VERIFY_FALLBACK, check_output_guardrails
from app.ai.tutor.graph import build_answer_messages, finalize_answer, rewrite_query, tutor_node
from app.core.auth import get_current_user
from app.db.models import ChatMessageRecord, ChatThread, Course, User
from app.main import app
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


def test_citation_names_the_pdf_when_two_share_a_page_number():
    res = check_output_guardrails("Cells divide [doc 2 p.3].", TWO_PDFS)
    assert [(s["document_id"], s["page"]) for s in res.sources] == [(9, 3)]
    assert res.citations == ["[doc p.3]"]
    assert res.clean_answer == "Cells divide."

    res = check_output_guardrails("A [doc 1 p.3, doc 2 p.5]. B 【doc2, page 3】.", TWO_PDFS)
    assert [(s["document_id"], s["page"]) for s in res.sources] == [(7, 3), (9, 3), (9, 5)]
    assert res.clean_answer == "A. B."


def test_citation_without_a_pdf_number_lists_every_pdf_with_that_page():
    res = check_output_guardrails("Cells divide [doc p.3].", TWO_PDFS)
    assert [s["document_id"] for s in res.sources] == [7, 9]
    assert res.citations == ["[doc p.3]"]


def test_page_of_the_wrong_pdf_is_rejected():
    assert not check_output_guardrails("Cells divide [doc 1 p.5].", TWO_PDFS).is_grounded


def test_prompt_numbers_the_pdfs_only_when_there_are_several():
    one = build_answer_messages("What is it?", ONE_PDF)[0][-1]["content"]
    two = build_answer_messages("What is it?", TWO_PDFS)[0][-1]["content"]
    assert "[doc K p.N]" not in one and 'doc="1"' not in one
    assert "[doc K p.N]" in two and 'doc="1"' in two and 'doc="2"' in two
