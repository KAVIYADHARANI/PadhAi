"""Regression tests (N1): STORAGE_BACKEND=s3 stops the app at startup instead of failing later."""

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.storage import (
    LocalStorageBackend,
    StorageConfigError,
    get_storage,
    validate_storage_config,
)
from app.main import app


@pytest.mark.parametrize("value", ["s3", "S3", "gcs", ""])
def test_unsupported_backends_rejected(monkeypatch, value):
    monkeypatch.setattr(settings, "STORAGE_BACKEND", value)
    with pytest.raises(StorageConfigError):
        validate_storage_config()
    with pytest.raises(StorageConfigError):
        get_storage()


def test_s3_message_is_clear(monkeypatch):
    monkeypatch.setattr(settings, "STORAGE_BACKEND", "s3")
    monkeypatch.setattr(settings, "S3_BUCKET_NAME", "bucket")
    with pytest.raises(StorageConfigError, match="not implemented"):
        validate_storage_config()


def test_local_backend_ok(monkeypatch):
    monkeypatch.setattr(settings, "STORAGE_BACKEND", "local")
    validate_storage_config()
    assert isinstance(get_storage(), LocalStorageBackend)


def test_app_refuses_to_start_with_s3(monkeypatch):
    monkeypatch.setattr(settings, "STORAGE_BACKEND", "s3")
    with pytest.raises(StorageConfigError):
        with TestClient(app):
            pass
