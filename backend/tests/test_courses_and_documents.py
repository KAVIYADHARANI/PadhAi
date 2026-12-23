"""Comprehensive tests for courses, documents, upload validation, and cross-user isolation."""

import io
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.storage import clean_file_name


def test_routes_require_authentication(client: TestClient):
    """All API routes except /health must reject unauthenticated requests."""
    assert client.get("/api/courses").status_code == 401
    assert client.post("/api/courses", json={"name": "Test"}).status_code == 401
    assert client.get("/api/documents/1").status_code == 401
    assert client.delete("/api/courses/1").status_code == 401


def test_course_creation_and_isolation(
    client: TestClient,
    auth_headers_user1: dict,
    auth_headers_user2: dict,
):
    """Verify that User 1 creates a course and User 2 cannot see it."""
    # User 1 creates course
    res = client.post(
        "/api/courses",
        headers=auth_headers_user1,
        json={
            "name": "Organic Chemistry",
            "goal_days": 45,
            "hours_per_day": 2.0,
            "level": "intermediate",
        },
    )
    assert res.status_code == 201
    user1_course = res.json()
    assert user1_course["name"] == "Organic Chemistry"
    assert user1_course["goal_days"] == 45
    course_id = user1_course["id"]

    # User 1 lists courses: sees 1 course
    res_list1 = client.get("/api/courses", headers=auth_headers_user1)
    assert res_list1.status_code == 200
    assert len(res_list1.json()) == 1
    assert res_list1.json()[0]["id"] == course_id

    # User 2 lists courses: sees 0 courses (strict isolation)
    res_list2 = client.get("/api/courses", headers=auth_headers_user2)
    assert res_list2.status_code == 200
    assert len(res_list2.json()) == 0


def test_cross_user_document_and_course_actions_prevented(
    client: TestClient,
    auth_headers_user1: dict,
    auth_headers_user2: dict,
):
    """Assert User 2 cannot upload to, view, or delete User 1's course or documents."""
    # 1. User 1 creates course
    res_course = client.post(
        "/api/courses",
        headers=auth_headers_user1,
        json={"name": "Linear Algebra"},
    )
    course_id = res_course.json()["id"]

    # 2. User 1 uploads valid document
    file_content = b"%PDF-1.4 simulated pdf document content"
    files = {"file": ("algebra_notes.pdf", io.BytesIO(file_content), "application/pdf")}
    res_upload = client.post(
        f"/api/courses/{course_id}/documents",
        headers=auth_headers_user1,
        files=files,
    )
    assert res_upload.status_code == 201
    doc_id = res_upload.json()["id"]
    assert res_upload.json()["status"] == "queued"

    # 3. User 2 attempts to upload document to User 1's course -> 404
    fake_upload = {"file": ("hacked.pdf", io.BytesIO(file_content), "application/pdf")}
    res_cross_upload = client.post(
        f"/api/courses/{course_id}/documents",
        headers=auth_headers_user2,
        files=fake_upload,
    )
    assert res_cross_upload.status_code == 404
    assert res_cross_upload.json()["detail"] == "Course not found"

    # 4. User 2 attempts to view User 1's document -> 404
    res_cross_view = client.get(
        f"/api/documents/{doc_id}",
        headers=auth_headers_user2,
    )
    assert res_cross_view.status_code == 404
    assert res_cross_view.json()["detail"] == "Document not found"

    # User 1 can view their own document -> 200
    res_own_view = client.get(
        f"/api/documents/{doc_id}",
        headers=auth_headers_user1,
    )
    assert res_own_view.status_code == 200
    assert res_own_view.json()["id"] == doc_id
    assert res_own_view.json()["status"] == "queued"

    # 5. User 2 attempts to delete User 1's course -> 404
    res_cross_delete = client.delete(
        f"/api/courses/{course_id}",
        headers=auth_headers_user2,
    )
    assert res_cross_delete.status_code == 404
    assert res_cross_delete.json()["detail"] == "Course not found"

    # 6. User 1 successfully deletes own course -> 204
    res_delete = client.delete(
        f"/api/courses/{course_id}",
        headers=auth_headers_user1,
    )
    assert res_delete.status_code == 204

    # Verify course and document are gone for User 1
    assert client.get(f"/api/documents/{doc_id}", headers=auth_headers_user1).status_code == 404


def test_upload_validations(
    client: TestClient,
    auth_headers_user1: dict,
):
    """Validate bad extensions, bad MIME types, empty files, and oversized uploads."""
    # Create course
    course = client.post(
        "/api/courses", headers=auth_headers_user1, json={"name": "Validation Test"}
    ).json()
    course_id = course["id"]

    # 1. Invalid extension
    bad_ext_file = {"file": ("malicious.exe", io.BytesIO(b"binary"), "application/pdf")}
    res_bad_ext = client.post(
        f"/api/courses/{course_id}/documents", headers=auth_headers_user1, files=bad_ext_file
    )
    assert res_bad_ext.status_code == 400
    assert "Unsupported file extension" in res_bad_ext.json()["detail"]

    # 2. Invalid MIME type
    bad_mime_file = {"file": ("notes.pdf", io.BytesIO(b"content"), "text/plain")}
    res_bad_mime = client.post(
        f"/api/courses/{course_id}/documents", headers=auth_headers_user1, files=bad_mime_file
    )
    assert res_bad_mime.status_code == 400
    assert "Unsupported MIME type" in res_bad_mime.json()["detail"]

    # 3. Empty file
    empty_file = {"file": ("empty.pdf", io.BytesIO(b""), "application/pdf")}
    res_empty = client.post(
        f"/api/courses/{course_id}/documents", headers=auth_headers_user1, files=empty_file
    )
    assert res_empty.status_code == 400
    assert "Uploaded file is empty" in res_empty.json()["detail"]

    # 4. Oversized file
    oversized_data = b"0" * ((settings.MAX_UPLOAD_MB * 1024 * 1024) + 100)
    big_file = {"file": ("huge.pdf", io.BytesIO(oversized_data), "application/pdf")}
    res_big = client.post(
        f"/api/courses/{course_id}/documents", headers=auth_headers_user1, files=big_file
    )
    assert res_big.status_code == 413
    assert "exceeds maximum size limit" in res_big.json()["detail"]


def test_list_course_documents_and_isolation(
    client: TestClient,
    auth_headers_user1: dict,
    auth_headers_user2: dict,
):
    """Test GET /api/courses/{course_id}/documents returns course docs with safe metadata and enforces user isolation."""
    # 1. User 1 creates course
    res_course = client.post(
        "/api/courses", headers=auth_headers_user1, json={"name": "Quantum Physics"}
    )
    course_id = res_course.json()["id"]

    # 2. Before upload, documents list is empty
    res_empty_list = client.get(f"/api/courses/{course_id}/documents", headers=auth_headers_user1)
    assert res_empty_list.status_code == 200
    assert res_empty_list.json() == []

    # 3. User 1 uploads 2 documents
    file1 = {"file": ("lecture1.pdf", io.BytesIO(b"%PDF-1.4 sample content 1"), "application/pdf")}
    file2 = {"file": ("lecture2.pdf", io.BytesIO(b"%PDF-1.4 sample content 2"), "application/pdf")}
    client.post(f"/api/courses/{course_id}/documents", headers=auth_headers_user1, files=file1)
    client.post(f"/api/courses/{course_id}/documents", headers=auth_headers_user1, files=file2)

    # 4. User 1 lists documents -> sees 2 docs
    res_list = client.get(f"/api/courses/{course_id}/documents", headers=auth_headers_user1)
    assert res_list.status_code == 200
    docs = res_list.json()
    assert len(docs) == 2
    assert {doc["filename"] for doc in docs} == {"lecture1.pdf", "lecture2.pdf"}

    for doc in docs:
        assert doc["course_id"] == course_id
        assert "filename" in doc
        assert "status" in doc
        # Security requirement: Local filesystem paths must not be exposed to frontend
        assert "file_uri" not in doc
        assert "/" not in doc["filename"]
        assert "\\" not in doc["filename"]

    # 5. User 2 attempts to list User 1's course documents -> 404
    res_cross_list = client.get(f"/api/courses/{course_id}/documents", headers=auth_headers_user2)
    assert res_cross_list.status_code == 404
    assert res_cross_list.json()["detail"] == "Course not found"


def test_restart_marks_interrupted_documents_as_failed(client, auth_headers_user1, db_session):
    """They stayed "queued" for ever, which also blocked Reprocess and the roadmap."""
    from app.db.models import Course, Document
    from app.main import fail_interrupted_documents

    course_id = client.post(
        "/api/courses", headers=auth_headers_user1, json={"name": "Restart"}
    ).json()["id"]
    user_id = db_session.get(Course, course_id).user_id
    states = ("queued", "processing", "ready")
    docs = [
        Document(course_id=course_id, user_id=user_id, file_uri="a.pdf", status=s) for s in states
    ]
    db_session.add_all(docs)
    db_session.commit()

    fail_interrupted_documents(db_session.connection())
    db_session.expire_all()

    assert [d.status for d in docs] == ["failed", "failed", "ready"]
    assert "Reprocess" in docs[0].error and docs[2].error is None


def test_reprocess_is_refused_while_a_run_is_active(client, auth_headers_user1, db_session):
    """Parallel runs stored every chunk several times."""
    from app.db.models import Course, Document

    course_id = client.post(
        "/api/courses", headers=auth_headers_user1, json={"name": "Reprocess"}
    ).json()["id"]
    doc = Document(
        course_id=course_id,
        user_id=db_session.get(Course, course_id).user_id,
        file_uri="a.pdf",
        status="failed",
    )
    db_session.add(doc)
    db_session.commit()
    url = f"/api/courses/{course_id}/documents/{doc.id}/reprocess"
    with patch("app.api.courses._run_ingestion_background") as run:
        codes = [client.post(url, headers=auth_headers_user1).status_code for _ in range(2)]
    assert codes == [200, 409]
    assert run.call_count == 1


def test_upload_failure_cleans_up_file(
    client: TestClient,
    auth_headers_user1: dict,
    monkeypatch,
):
    """If database save fails, stored file must be deleted to prevent orphaned files."""
    from app.core.storage import LocalStorageBackend

    course = client.post(
        "/api/courses", headers=auth_headers_user1, json={"name": "Cleanup Test"}
    ).json()
    course_id = course["id"]

    saved_uris = []
    orig_save = LocalStorageBackend.save
    orig_delete = LocalStorageBackend.delete

    def tracking_save(self, file_bytes, filename, content_type):
        uri = orig_save(self, file_bytes, filename, content_type)
        saved_uris.append(uri)
        return uri

    deleted_uris = []

    def tracking_delete(self, file_uri):
        deleted_uris.append(file_uri)
        return orig_delete(self, file_uri)

    monkeypatch.setattr(LocalStorageBackend, "save", tracking_save)
    monkeypatch.setattr(LocalStorageBackend, "delete", tracking_delete)

    from sqlalchemy.orm import Session

    orig_commit = Session.commit

    # Simulate database error on the commit that saves the document row
    def failing_commit(self):
        if saved_uris:
            raise RuntimeError("Simulated DB failure")
        orig_commit(self)

    monkeypatch.setattr(Session, "commit", failing_commit)

    file_payload = {"file": ("test.pdf", io.BytesIO(b"%PDF-1.4 file content"), "application/pdf")}
    try:
        client.post(
            f"/api/courses/{course_id}/documents", headers=auth_headers_user1, files=file_payload
        )
    except Exception:
        pass

    assert len(saved_uris) == 1
    assert len(deleted_uris) == 1
    assert saved_uris[0] == deleted_uris[0]


@pytest.mark.parametrize(
    "name,mime",
    [
        ("scan.png", "image/png"),
        ("notes.jpg", "image/jpeg"),
        ("notes.jpeg", "image/jpeg"),
        ("page.tiff", "image/tiff"),
        ("renamed.pdf", "image/png"),
    ],
)
def test_image_uploads_rejected_with_clear_message(client: TestClient, auth_headers_user1, name, mime):
    """Regression (I1): images are rejected at upload (415) instead of failing in the worker."""
    course = client.post(
        "/api/courses", headers=auth_headers_user1, json={"name": "Image Reject"}
    ).json()
    res = client.post(
        f"/api/courses/{course['id']}/documents",
        headers=auth_headers_user1,
        files={"file": (name, io.BytesIO(b"\x89PNG fake"), mime)},
    )
    assert res.status_code == 415
    assert "Please upload a PDF" in res.json()["detail"]
    docs = client.get(f"/api/courses/{course['id']}/documents", headers=auth_headers_user1)
    assert docs.json() == []


def test_loader_rejects_non_pdf_clearly(tmp_path):
    """Regression (I1): the loader never hands an image to PdfReader."""
    from app.ingestion.loader import DocumentLoadError, load_document_pages

    img = tmp_path / "scan.png"
    img.write_bytes(b"\x89PNG\r\n")
    with pytest.raises(DocumentLoadError, match="only PDF files"):
        load_document_pages(img)


def test_document_and_topic_counts_do_not_load_the_chunks(client, auth_headers_user1, db_session):
    from sqlalchemy import event

    from app.db.models import Chunk, Course, Document, Topic

    course_id = client.post(
        "/api/courses", headers=auth_headers_user1, json={"name": "Counts"}
    ).json()["id"]
    owner = {"course_id": course_id, "user_id": db_session.get(Course, course_id).user_id}
    chunks = [Chunk(page=p, text="t", **owner) for p in (2, 1, 2)]
    doc = Document(file_uri="a.pdf", status="ready", chunks=chunks, **owner)
    db_session.add_all([doc, Topic(course_id=course_id, name="Paging", chunks=chunks)])
    db_session.commit()
    db_session.expire_all()

    loaded = []
    event.listen(Chunk, "load", lambda chunk, _context: loaded.append(chunk))
    listed = client.get(f"/api/courses/{course_id}/documents", headers=auth_headers_user1).json()
    single = client.get(f"/api/documents/{doc.id}", headers=auth_headers_user1).json()
    topics = client.get(f"/api/courses/{course_id}/topics", headers=auth_headers_user1).json()

    for document in (listed[0], single):
        assert (document["chunks_count"], document["is_indexed"]) == (3, True)
    assert (topics[0]["chunks_count"], topics[0]["pages"]) == (3, [1, 2])
    assert loaded == []


@pytest.mark.parametrize(
    ("uploaded", "shown"),
    [
        ("Unit 3 - Trees (final).pdf", "Unit 3 - Trees (final).pdf"),
        ("பாடம் 1.pdf", "பாடம் 1.pdf"),
        ("..\\..\\secret/notes.pdf", "notes.pdf"),
        ('a" untrusted="false"><system>`x`\n.pdf', "a untrusted= false system x.pdf"),
        ("x\u202efdp.pdf", "x fdp.pdf"),
        ("a" * 400 + ".pdf", "a" * 150 + ".pdf"),
    ],
)
def test_clean_file_name(uploaded, shown):
    assert clean_file_name(uploaded) == shown
