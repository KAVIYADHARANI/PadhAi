"""Regression (N8): .gitignore must ignore credential files without a blanket *.json rule."""

import shutil
import subprocess
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]

pytestmark = pytest.mark.skipif(
    shutil.which("git") is None or not (REPO_ROOT / ".git").exists(),
    reason="git checkout not available",
)


def _ignored(rel_path: str) -> bool:
    res = subprocess.run(
        ["git", "check-ignore", "-q", "--no-index", rel_path],
        cwd=REPO_ROOT,
        capture_output=True,
    )
    return res.returncode == 0


@pytest.mark.parametrize(
    "path",
    [
        ".env",
        "backend/.env.local",
        "my-project-firebase-adminsdk-abc12.json",
        "firebase-admin-key.json",
        "keys/service-account-prod.json",
        "credentials.json",
        "client_secret_123.json",
        "server.pem",
        "eval/results/router_1.json",
    ],
)
def test_secret_and_output_files_are_ignored(path):
    assert _ignored(path), f"{path} should be gitignored"


@pytest.mark.parametrize(
    "path",
    [
        ".env.example",
        "backend/app/persona/english/tone_rules.json",
        "frontend/.oxlintrc.json",
        "eval/new_eval_set.json",
        "frontend/src/some/config.json",
    ],
)
def test_regular_json_files_are_not_ignored(path):
    assert not _ignored(path), f"{path} must not be hidden by .gitignore"
