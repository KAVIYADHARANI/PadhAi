"""Brand isolation lint test.

SECURITY & BRAND RULE:
Ensures platform and mascot brand strings ('PadhAI', 'Parama') do NOT appear
outside the allowed files (brand rule in CLAUDE.md):
- frontend/src/brand.ts
- backend/app/core/config.py
- backend/app/persona/**
- the docs: README.md, CLAUDE.md and the files in docs/
- .env.example
- docker-compose.yml
- backend/tests/**
"""

import re
from pathlib import Path

BRAND_PATTERNS = [
    re.compile(r"\bPadhAI\b", re.IGNORECASE),
    re.compile(r"\bParama\b", re.IGNORECASE),
]

ALLOWED_EXACT_FILES = {
    "frontend/src/brand.ts",
    "backend/app/core/config.py",
    "docs/project_context.md",
    "docs/architecture.md",
    "docs/api.md",
    "docs/setup.md",
    "docs/operations.md",
    "docs/evaluation.md",
    "docs/paper 1 plan should the tutor answer.md",
    "readme.md",
    "claude.md",
    ".env.example",
    "docker-compose.yml",
    "start_dev.ps1",
    "backend/pyproject.toml",
}

ALLOWED_DIR_PREFIXES = (
    "backend/app/persona/",
    "backend/tests/",
)

IGNORED_DIR_PARTS = {
    ".git",
    ".venv",
    "venv",
    "node_modules",
    "__pycache__",
    ".pytest_cache",
    ".ruff_cache",
    ".mypy_cache",
    ".vite",
    "dist",
    "build",
    "storage",
    "test_storage",
    "results",
    "paper1_results",  # verbatim model replies, which may contain the mascot name
    "graphify-out",  # generated knowledge graph of this repo, gitignored
}


def test_brand_strings_only_in_allowed_files():
    # Repository root is parent of backend directory
    repo_root = Path(__file__).resolve().parents[2]

    violations = []

    for file_path in repo_root.rglob("*"):
        if not file_path.is_file():
            continue

        # Skip ignored directories
        if any(ignored in file_path.parts for ignored in IGNORED_DIR_PARTS):
            continue

        rel_path = file_path.relative_to(repo_root).as_posix()
        rel_path_lower = rel_path.lower()

        # Check if allowed
        if rel_path_lower in ALLOWED_EXACT_FILES or any(
            rel_path_lower.startswith(prefix.lower()) for prefix in ALLOWED_DIR_PREFIXES
        ):
            continue

        # Skip binary files, lockfiles, or runtime log files
        if file_path.suffix.lower() in {
            ".png",
            ".jpg",
            ".jpeg",
            ".ico",
            ".pdf",
            ".bin",
            ".lock",
            ".log",
        }:
            continue

        # Skip runtime debug logs and local uncommitted environment files
        if file_path.name.startswith("firebase-debug") or (
            file_path.name.startswith(".env") and file_path.name != ".env.example"
        ):
            continue

        try:
            content = file_path.read_text(encoding="utf-8", errors="ignore")
        except Exception:
            continue

        for pattern in BRAND_PATTERNS:
            matches = pattern.findall(content)
            if matches:
                violations.append(
                    f"{rel_path}: Found {len(matches)} prohibited brand occurrence(s): {matches[:3]}"
                )

    assert not violations, (
        "Brand lint failed! Prohibited brand names found outside allowed files:\n"
        + "\n".join(violations)
    )
