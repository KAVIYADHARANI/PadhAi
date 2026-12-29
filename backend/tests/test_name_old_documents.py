"""Migration 016: PDFs uploaded before names were kept stop showing their random storage name."""

import importlib.util
from pathlib import Path

from app.db.models import ChatMessageRecord, ChatThread, Course, Document, Lesson, RoadmapItem, User

STORED = ["e771a12aab4a4d62841d35cd0c15f995.pdf", "dd4784eadc9c42089566fc5b1f1220fd.pdf"]


def run_migration(monkeypatch, db_session):
    path = Path(__file__).parents[1] / "alembic" / "versions" / "016_name_old_documents.py"
    spec = importlib.util.spec_from_file_location("migration_016", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setattr(module.op, "get_bind", lambda: db_session.connection(), raising=False)
    module.upgrade()
    db_session.expire_all()


def test_old_documents_are_named_after_their_course_everywhere(monkeypatch, db_session):
    user = User(firebase_uid="u", email="u@example.com")
    db_session.add(user)
    db_session.flush()
    course = Course(user_id=user.id, name='Intro to "AI"')
    db_session.add(course)
    db_session.flush()
    item = RoadmapItem(course_id=course.id, user_id=user.id, day=1, topic_name="t", title="t")
    thread = ChatThread(course_id=course.id, user_id=user.id)
    docs = [
        Document(course_id=course.id, user_id=user.id, file_uri=f"C:/app/storage/{STORED[0]}"),
        Document(course_id=course.id, user_id=user.id, file_uri=f"C:\\app\\storage\\{STORED[1]}"),
        Document(course_id=course.id, user_id=user.id, file_uri="storage/abc.pdf", original_name="Unit 3.pdf"),
    ]
    db_session.add_all([item, thread, *docs])
    db_session.flush()
    lesson = Lesson(
        course_id=course.id, roadmap_item_id=item.id, task_id="a", user_id=user.id, title="L",
        sources=[{"document_name": STORED[0], "page": 2, "citation": f"[{STORED[0]} p.2]"}],
    )
    chat = ChatMessageRecord(
        course_id=course.id, user_id=user.id, thread_id=thread.id, role="assistant",
        content=f"Yes.\n\n**Sources:**\n- [doc p.3] `{STORED[1]}` — Page 3",
    )
    db_session.add_all([lesson, chat])
    db_session.commit()

    run_migration(monkeypatch, db_session)

    assert [d.filename for d in docs] == ['Intro to "AI".pdf', 'Intro to "AI" (2).pdf', "Unit 3.pdf"]
    assert lesson.sources == [
        {"document_name": 'Intro to "AI".pdf', "page": 2, "citation": '[Intro to "AI".pdf p.2]'}
    ]
    assert chat.content.endswith('- [doc p.3] `Intro to "AI" (2).pdf` — Page 3')
