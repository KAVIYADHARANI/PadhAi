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
_PAGE = r"(?:doc\s+)?(?:(?:pages?|pp?)\b\.?\s*|pp?)"
CITATION_PATTERN = re.compile(
    rf"[\[【]\s*{_PAGE}\d+(?:\s*(?:[-‑–—,;&]|and\b|to\b)\s*(?:{_PAGE})?\d+)*\s*[\]】]", re.IGNORECASE
)
_PAGE_RANGE_PATTERN = re.compile(
    rf"(\d+)(?:\s*(?:[-‑–—]|to\b)\s*(?:{_PAGE})?(\d+))?", re.IGNORECASE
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


def cited_pages(text: str) -> set[int]:
    """Every page number named in the text's page tags; a range counts each page in it."""
    pages: set[int] = set()
    for tag in CITATION_PATTERN.findall(text):
        for first, last in _PAGE_RANGE_PATTERN.findall(tag):
            low, high = int(first), int(last or first)
            # Capped, so a tag such as [p.1-999999999] cannot fill the memory.
            pages.update({low, high}, range(low, min(high, low + settings.MAX_PAGES_PER_DOC)))
    return pages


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
    unique_pages = cited_pages(sanitized)
    retrieved_pages = {chunk.page for chunk in retrieved_chunks if chunk.page is not None}

    valid_pages = unique_pages.intersection(retrieved_pages)
    invalid_pages = unique_pages - retrieved_pages

    # Nothing the student can check: no cited page was retrieved, or no page was cited at all.
    # A decline needs no citation, and without chunks there is nothing to cite.
    uncited = not unique_pages and retrieved_chunks and not is_model_decline(sanitized)
    if uncited or (unique_pages and not valid_pages):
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

    if invalid_pages:
        audit_records.append(
            GuardrailAuditRecord(
                layer="output",
                rule="citation_validation",
                action="partial_evidence_stripped_hallucinations",
            )
        )

    citations_list = [f"[doc p.{p}]" for p in sorted(valid_pages)]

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

    for p in sorted(valid_pages):
        matching = [c for c in retrieved_chunks if c.page == p]
        if matching:
            c = matching[0]
            key = (c.document_id, p)
            if key not in seen_sources:
                seen_sources.add(key)
                doc_name = c.document_name or f"document_{c.document_id}.pdf"
                structured_sources.append(
                    {
                        "document_id": c.document_id,
                        "document_name": doc_name,
                        "page": p,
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
