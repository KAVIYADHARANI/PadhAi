"""Output guardrails for checking, grounding, and sanitizing model replies.

SECURITY RULES:
1. Every cited page must map to a retrieved chunk's page.
2. If citations are missing or fail verification (e.g. hallucinated pages), return the safe fallback:
   "I could not verify this answer against the source documents."
3. Strip external URLs, images, and HTML.
4. Clean answer body: remove inline citation markers like [doc p.N] from paragraph text.
5. Provide structured sources metadata with document names, pages, and chunk IDs.
6. Append a formatted Sources section to the end of the clean reply.
7. Log guardrail events with NO text.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any

from app.ai.guardrails.input_guard import GuardrailAuditRecord
from app.core.config import settings

if TYPE_CHECKING:
    from app.retrieval.search import SearchResult

# One page tag: [doc p.3], and the ranges and lists models write: [doc p.1-2], [doc p.1, doc p.2].
# gpt-oss also writes the brackets as 【doc p.3】 and the hyphen as U+2011.
# With several PDFs the tag also numbers the PDF: [doc 2 p.3].
_PAGE_WORD = r"(?:(?:pages?|pp?)\b\.?\s*|pp?)"
_PAGE = rf"(?:doc\s*(?:\d+[\s,:]+|\s))?{_PAGE_WORD}"
CITATION_PATTERN = re.compile(
    rf"[\[【]\s*{_PAGE}\d+(?:\s*(?:[-‑–—,;&]|and\b|to\b)\s*(?:{_PAGE})?\d+)*\s*[\]】]", re.IGNORECASE
)
_PAGE_RANGE_PATTERN = re.compile(
    rf"(?:doc\s*(\d+)[\s,:]+{_PAGE_WORD})?(\d+)(?:\s*(?:[-‑–—]|to\b)\s*(?:{_PAGE})?(\d+))?",
    re.IGNORECASE,
)
MD_IMAGE_PATTERN = re.compile(r"!\[.*?\]\(.*?\)")
MD_LINK_PATTERN = re.compile(r"\[(.*?)\]\((https?://[^\s)]+)\)")
RAW_URL_PATTERN = re.compile(r"https?://[^\s<>\"'()]+")
HTML_TAG_PATTERN = re.compile(r"<[^>]+>")
# "Sources:", a bare "Sources" heading line, or "Source:" followed by a page or document.
# Not prose such as "Source code is ..." or a definition such as "Source: the terminal ...".
SOURCES_SECTION_PATTERN = re.compile(
    r"\n\s*(?:#{1,6}\s*)?\*{0,2}"
    r"(?:Sources\*{0,2}(?::|\s*?(?:\n|$))"
    r"|Source\*{0,2}:\*{0,2}\s*(?:[-*•]\s*)?[\[`(]*(?:doc(?:ument)?|pages?|pp?)\b[\s.]*(?:pp?\W*)?\d)"
    r"[\s\S]*$",
    re.IGNORECASE,
)

SAFE_VERIFY_FALLBACK = "I could not verify this answer against the source documents."
EXCERPT_MAX_CHARS = 280

# An optional greeting, then the decline in English or Tanglish ("... notes la illa").
_MODEL_DECLINE_RE = re.compile(
    r"^\W*"
    r"(?:(?:hi|hey|hello|vanakkam|sorry|unfortunately|aiyo|hmm|seri|ok(?:ay)?|boss|"
    r"(?:good|great|nice|super|semma) question)\b[^.,:!?\n]{0,60}\W*){0,3}"
    r"(?:(?:the |your |these )?(?:uploaded )?(?:study )?(?:materials?|notes|documents?) "
    r"(?:do(?:es)? not|don['’]t|doesn['’]t) (?:cover|contain|include|mention)\b"
    r"|[^.!?\n]{0,60}\b(?:materials?|notes|documents?|pdf)[ -]?la\b[^.!?\n]{0,60}"
    r"\b(?:illa(?:i|ye)?|cover (?:aagala|pannala))(?: (?:pa|da|boss))?\s*(?:[.,!?\n]|$))",
    re.IGNORECASE,
)


def is_model_decline(answer: str) -> bool:
    """True when the answer opens by saying the notes do not cover the question.

    Only the opening is checked, so an answer that covers part of a question and
    mentions a gap later is not treated as a decline.
    """
    return bool(_MODEL_DECLINE_RE.match(answer or ""))


def document_numbers(chunks: list[SearchResult]) -> dict[int, int]:
    """Document ID -> its number (1, 2, ...) in the prompt and in [doc K p.N] tags."""
    return {doc: i for i, doc in enumerate(dict.fromkeys(c.document_id for c in chunks), 1)}


def _cited_refs(text: str) -> set[tuple[int | None, int]]:
    """Every (PDF number or None, page) in the text's tags; a range counts each page in it."""
    refs: set[tuple[int | None, int]] = set()
    for tag in CITATION_PATTERN.findall(text):
        doc: int | None = None  # in [doc 2 p.3, p.4] the number also covers page 4
        for number, first, last in _PAGE_RANGE_PATTERN.findall(tag):
            doc = int(number) if number else doc
            low, high = int(first), int(last or first)
            # Capped, so a tag such as [p.1-999999999] cannot fill the memory.
            pages = {low, high, *range(low, min(high, low + settings.MAX_PAGES_PER_DOC))}
            refs.update((doc, page) for page in pages)
    return refs


def cited_pages(text: str) -> set[int]:
    """Every page number named in the text's page tags; a range counts each page in it."""
    return {page for _, page in _cited_refs(text)}


def sanitize_markup(text: str) -> str:
    """Strip Markdown images, external URLs and HTML from model output (link text is kept)."""
    text = MD_IMAGE_PATTERN.sub("", text)
    text = MD_LINK_PATTERN.sub(r"\1", text)
    text = RAW_URL_PATTERN.sub("", text)
    return HTML_TAG_PATTERN.sub("", text)


def make_excerpt(text: str | None, max_chars: int = EXCERPT_MAX_CHARS) -> str | None:
    """Short, sanitized preview of a source chunk for the citation modal (no HTML/URLs)."""
    if not text:
        return None
    cleaned = HTML_TAG_PATTERN.sub("", RAW_URL_PATTERN.sub("", MD_IMAGE_PATTERN.sub("", text)))
    cleaned = " ".join(cleaned.split())
    if len(cleaned) <= max_chars:
        return cleaned or None
    cut = cleaned[:max_chars].rsplit(" ", 1)[0]
    return f"{cut}…"


@dataclass
class OutputGuardResult:
    """Result of running guard_out on a generated answer."""

    clean_reply: str
    clean_answer: str = ""
    sources: list[dict[str, Any]] = field(default_factory=list)
    citations: list[str] = field(default_factory=list)
    is_grounded: bool = True
    audit_records: list[GuardrailAuditRecord] = field(default_factory=list)


def check_output_guardrails(
    reply: str,
    retrieved_chunks: list[SearchResult],
) -> OutputGuardResult:
    """Validate citations against retrieved chunks, sanitize links and HTML, and separate answer from sources."""
    audit_records: list[GuardrailAuditRecord] = []

    if not reply or not reply.strip():
        audit_records.append(
            GuardrailAuditRecord(
                layer="output",
                rule="empty_response",
                action="unverified_fallback",
            )
        )
        return OutputGuardResult(
            clean_reply=SAFE_VERIFY_FALLBACK,
            clean_answer=SAFE_VERIFY_FALLBACK,
            sources=[],
            citations=[],
            is_grounded=False,
            audit_records=audit_records,
        )

    # 1. Sanitize Markdown images, HTML, and external URLs
    original_text = reply
    sanitized = sanitize_markup(original_text)

    if sanitized != original_text:
        audit_records.append(
            GuardrailAuditRecord(
                layer="output",
                rule="content_sanitization",
                action="stripped_links_or_html",
            )
        )

    # 2. Extract and validate citations
    refs = _cited_refs(sanitized)
    numbers = document_numbers(retrieved_chunks)
    # A tag without a PDF number matches every PDF that has the page.
    valid_refs = {
        ref
        for ref in refs
        if any(c.page == ref[1] and ref[0] in (None, numbers[c.document_id]) for c in retrieved_chunks)
    }

    # Nothing the student can check: no cited page was retrieved, or no page was cited at all.
    # A decline needs no citation, and without chunks there is nothing to cite.
    uncited = not refs and retrieved_chunks and not is_model_decline(sanitized)
    if uncited or (refs and not valid_refs):
        audit_records.append(
            GuardrailAuditRecord(
                layer="output",
                rule="citation_missing" if uncited else "citation_validation",
                action="unverified_fallback",
            )
        )
        return OutputGuardResult(
            clean_reply=SAFE_VERIFY_FALLBACK,
            clean_answer=SAFE_VERIFY_FALLBACK,
            sources=[],
            citations=[],
            is_grounded=False,
            audit_records=audit_records,
        )

    if refs - valid_refs:
        audit_records.append(
            GuardrailAuditRecord(
                layer="output",
                rule="citation_validation",
                action="partial_evidence_stripped_hallucinations",
            )
        )

    citations_list = [f"[doc p.{p}]" for p in sorted({page for _, page in valid_refs})]

    # 3. Separate answer body from citations: remove inline citation brackets
    # Remove any pre-existing Sources section in the raw LLM output to avoid duplicates
    clean_body = SOURCES_SECTION_PATTERN.sub("", sanitized).strip()
    # Strip inline citation markers like [doc p.3] or [p. 3] from the body, with the commas
    # inside a list of them ("[doc p.1], [doc p.2]")
    marker = CITATION_PATTERN.pattern
    clean_body = re.sub(rf"{marker}(?:[\s,;]*{marker})*", "", clean_body, flags=re.IGNORECASE)
    # Clean up double spaces or spaces before punctuation created by stripping inline citations
    clean_body = re.sub(r"\s+([,\.\?\!])", r"\1", clean_body)
    clean_body = re.sub(r"[ \t]{2,}", " ", clean_body).strip()

    # 4. Build structured sources from retrieved chunks
    structured_sources: list[dict[str, Any]] = []
    seen_sources: set[tuple[int, int]] = set()

    for c in sorted(retrieved_chunks, key=lambda c: (c.page, numbers[c.document_id])):
        key = (c.document_id, c.page)
        cited = {(None, c.page), (numbers[c.document_id], c.page)} & valid_refs
        if cited and key not in seen_sources:
            seen_sources.add(key)
            structured_sources.append(
                {
                    "document_id": c.document_id,
                    "document_name": c.document_name or f"document_{c.document_id}.pdf",
                    "page": c.page,
                    "chunk_id": c.chunk_id,
                    "heading": c.heading_path,
                    "excerpt": make_excerpt(c.text),
                }
            )

    # 5. Format standardized Sources section at the bottom of clean_reply
    if structured_sources:
        source_lines = [
            f"- [doc p.{s['page']}] `{s['document_name']}` — Page {s['page']}"
            for s in structured_sources
        ]
        sources_section = "\n\n**Sources:**\n" + "\n".join(source_lines)
        clean_reply = f"{clean_body}{sources_section}"
    else:
        clean_reply = clean_body

    return OutputGuardResult(
        clean_reply=clean_reply,
        clean_answer=clean_body,
        sources=structured_sources,
        citations=citations_list,
        is_grounded=True,
        audit_records=audit_records,
    )
