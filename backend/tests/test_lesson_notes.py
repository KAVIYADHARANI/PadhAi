"""A student's own notes for a lesson: written, saved and read again later."""

import pytest
from fastapi.testclient import TestClient

from app.db.models import Course, Lesson, RoadmapItem, User

ME = {"Authorization": "Bearer token_user_1"}
OTHER = {"Authorization": "Bearer token_user_2"}


@pytest.fixture
def lesson(client: TestClient, session_per_request):
    with session_per_request() as db:
        me = User(firebase_uid="firebase_uid_1", email="user1@example.com")
        other = User(firebase_uid="firebase_uid_2", email="user2@example.com")
        db.add_all([me, other])
        db.flush()
        course = Course(user_id=me.id, name="Biology")
        second = Course(user_id=me.id, name="Physics")
        db.add_all([course, second])
        db.flush()
        item = RoadmapItem(course_id=course.id, user_id=me.id, day=1, topic_name="Plants", title="Day 1")
        db.add(item)
        db.flush()
        row = Lesson(
            course_id=course.id, roadmap_item_id=item.id, task_id="d1t1", user_id=me.id, title="Calvin cycle",
            sources=[{"document_id": 1, "document_name": "bio.pdf", "page": 4}],
        )
        db.add(row)
        db.commit()
        row.second_course_id = second.id
    return row


def url(course_id: int) -> str:
    return f"/api/courses/{course_id}/notes"


def save(client: TestClient, lesson: Lesson, body: str, headers=ME, course_id: int | None = None):
    return client.put(
        url(course_id or lesson.course_id), headers=headers, json={"lesson_id": lesson.id, "body": body}
    )


def test_a_saved_note_can_be_read_again(client, lesson):
    assert save(client, lesson, "# My words\n- RuBisCO").status_code == 200

    notes = client.get(url(lesson.course_id), headers=ME).json()
    assert [(n["lesson_id"], n["title"], n["body"]) for n in notes] == [
        (lesson.id, "Calvin cycle", "# My words\n- RuBisCO")
    ]
    assert (notes[0]["item_id"], notes[0]["task_id"]) == (lesson.roadmap_item_id, "d1t1")
    assert [(s["document_name"], s["page"]) for s in notes[0]["sources"]] == [("bio.pdf", 4)]


def test_saving_again_changes_the_same_note(client, lesson):
    first = save(client, lesson, "one").json()
    second = save(client, lesson, "two").json()

    assert second["id"] == first["id"]
    assert [n["body"] for n in client.get(url(lesson.course_id), headers=ME).json()] == ["two"]


def test_a_note_outlives_its_lesson(client, lesson, session_per_request):
    save(client, lesson, "keep me")
    with session_per_request() as db:
        db.query(Lesson).delete()
        db.commit()

    [note] = client.get(url(lesson.course_id), headers=ME).json()
    assert (note["title"], note["body"]) == ("Calvin cycle", "keep me")
    assert (note["item_id"], note["task_id"]) == (None, None)
    assert note["sources"] == []


def test_nobody_else_can_read_change_or_delete_a_note(client, lesson):
    note = save(client, lesson, "mine").json()

    assert client.get(url(lesson.course_id), headers=OTHER).status_code == 404
    assert save(client, lesson, "theirs", headers=OTHER).status_code == 404
    assert client.delete(f"{url(lesson.course_id)}/{note['id']}", headers=OTHER).status_code == 404
    assert client.get(url(lesson.course_id)).status_code == 401
    assert [n["body"] for n in client.get(url(lesson.course_id), headers=ME).json()] == ["mine"]


def test_a_note_belongs_to_the_course_of_its_lesson(client, lesson):
    note = save(client, lesson, "mine").json()

    assert save(client, lesson, "x", course_id=lesson.second_course_id).status_code == 404
    assert client.delete(f"{url(lesson.second_course_id)}/{note['id']}", headers=ME).status_code == 404
    assert client.get(url(lesson.second_course_id), headers=ME).json() == []


def test_a_note_can_be_deleted(client, lesson):
    note = save(client, lesson, "bye").json()

    assert client.delete(f"{url(lesson.course_id)}/{note['id']}", headers=ME).status_code == 204
    assert client.get(url(lesson.course_id), headers=ME).json() == []


@pytest.mark.parametrize("body", ["", " \n ", "x" * 50_001])
def test_blank_and_huge_notes_are_refused(client, lesson, body):
    assert save(client, lesson, body).status_code == 422
