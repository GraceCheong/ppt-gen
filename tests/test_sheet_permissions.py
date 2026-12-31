"""악보 드라이브 권한 — 함께 보고, 고치기·휴지통·복구는 올린 교회와 관리자만."""
import os
import sqlite3
import sys

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from server.app.api import sheets as sheets_api  # noqa: E402
from server.app.services import auth_service, sheet_service  # noqa: E402
from server.app.services import db as db_mod  # noqa: E402

PDF = b"%PDF-1.4 test"


@pytest.fixture
def env(tmp_path, monkeypatch):
    db = str(tmp_path / "test.db")
    for mod in (db_mod, sheet_service, auth_service):
        monkeypatch.setattr(mod, "history_db_path", lambda: db)
    monkeypatch.setattr(sheet_service, "SHEET_DRIVE_DIR", str(tmp_path / "files"))
    monkeypatch.setattr(sheet_service, "SUPER_USERS", frozenset(["boss"]))
    monkeypatch.setattr(auth_service, "ADMIN_USERS", frozenset(["admin"]))
    db_mod.init_history_db()
    for user, church in [("ann", "가교회"), ("amy", "가교회"), ("bob", "나교회"), ("admin", "다교회"), ("boss", "다교회")]:
        auth_service.create_user(user, church, user, "password123")

    app = FastAPI()
    app.include_router(sheets_api.router)

    def client(user: str) -> TestClient:
        return TestClient(app, cookies={"session": auth_service.create_session(user)})

    return client, db


def _upload(client, title="주의 은혜라", folder_id=None, on_conflict="error"):
    data = {"title": title, "key_root": "C", "key_mode": "major", "on_conflict": on_conflict}
    if folder_id:
        data["folder_id"] = folder_id
    return client.post("/api/sheets/upload", data=data, files={"file": ("a.pdf", PDF, "application/pdf")})


def _item(client, sheet_id, path="/api/sheets/search"):
    return next(i for i in client.get(path).json()["items"] if i["id"] == sheet_id)


def test_other_church_can_view_but_not_change(env):
    client, _ = env
    sheet = _upload(client("ann")).json()
    bob = client("bob")

    assert _item(bob, sheet["id"])["can_edit"] is False
    assert bob.get(f"/api/sheets/{sheet['id']}/download").status_code == 200
    assert bob.patch(f"/api/sheets/{sheet['id']}", json={"display_title": "x"}).status_code == 403
    assert bob.delete(f"/api/sheets/{sheet['id']}").status_code == 403
    assert _upload(bob).json()["can_replace"] is False
    assert _upload(bob, on_conflict="replace").status_code == 403
    assert sheet_service.get_sheet(sheet["id"])["status"] == "active"
    assert sheet_service.get_sheet(sheet["id"])["display_title"] == "주의 은혜라"
    assert _upload(bob, on_conflict="version").status_code == 200


def test_same_church_and_managers_can_change_and_restore(env):
    client, _ = env
    sheet = _upload(client("ann")).json()
    amy, bob = client("amy"), client("bob")

    assert _item(amy, sheet["id"])["can_edit"] is True
    assert amy.patch(f"/api/sheets/{sheet['id']}", json={"subtitle": "s"}).status_code == 200
    assert amy.delete(f"/api/sheets/{sheet['id']}").status_code == 200
    assert _item(bob, sheet["id"], "/api/sheets/trash")["can_edit"] is False
    assert bob.post(f"/api/sheets/{sheet['id']}/restore").status_code == 403
    assert client("boss").post(f"/api/sheets/{sheet['id']}/restore").status_code == 200
    assert client("admin").delete(f"/api/sheets/{sheet['id']}").status_code == 200


def test_folders(env):
    client, _ = env
    ann, bob = client("ann"), client("bob")
    folder = ann.post("/api/sheets/folders", json={"name": "예배"}).json()

    assert bob.patch(f"/api/sheets/folders/{folder['id']}", json={"name": "x"}).status_code == 403
    assert bob.delete(f"/api/sheets/folders/{folder['id']}").status_code == 403

    # 하위 폴더에 다른 교회 악보가 있으면 폴더를 통째로 휴지통에 넣지 못한다
    child = ann.post("/api/sheets/folders", json={"name": "하위", "parent_id": folder["id"]}).json()
    theirs = _upload(bob, folder_id=child["id"]).json()
    assert ann.delete(f"/api/sheets/folders/{folder['id']}").status_code == 403
    assert sheet_service.get_sheet(theirs["id"])["status"] == "active"

    assert bob.delete(f"/api/sheets/{theirs['id']}").status_code == 200
    assert ann.delete(f"/api/sheets/folders/{folder['id']}").status_code == 200
    assert bob.post(f"/api/sheets/folders/{folder['id']}/restore").status_code == 403
    assert ann.post(f"/api/sheets/folders/{folder['id']}/restore").status_code == 200


def test_migration_fills_church_from_uploader_once(env):
    client, db = env
    mine = _upload(client("ann")).json()
    synced = _upload(client("ann"), title="다른 곡").json()
    with sqlite3.connect(db) as conn:
        conn.execute("UPDATE sheet_files SET uploaded_by='드라이브' WHERE id=?", (synced["id"],))
        conn.execute("ALTER TABLE sheet_files DROP COLUMN church")
    db_mod.init_history_db()

    assert sheet_service.get_sheet(mine["id"])["church"] == "가교회"
    assert sheet_service.get_sheet(synced["id"])["church"] == ""
    assert client("ann").delete(f"/api/sheets/{synced['id']}").status_code == 403
    assert client("admin").delete(f"/api/sheets/{synced['id']}").status_code == 200


def test_responses_do_not_carry_church_name(env):
    client, _ = env
    ann, bob = client("ann"), client("bob")
    folder = ann.post("/api/sheets/folders", json={"name": "예배"}).json()
    uploaded = _upload(ann).json()
    sid, key = uploaded["id"], uploaded["song_title_key"]
    responses = [
        folder,
        uploaded,
        ann.patch(f"/api/sheets/folders/{folder['id']}", json={"name": "새 이름"}).json(),
        ann.patch(f"/api/sheets/{sid}", json={"subtitle": "s"}).json(),
        bob.get("/api/sheets/search").json(),
        bob.get("/api/sheets/folders").json(),
        bob.get(f"/api/sheets/{sid}").json(),
        bob.get("/api/sheets/by-title", params={"title": "주의 은혜라"}).json(),
        bob.get(f"/api/sheets/by-song/{key}").json(),
        bob.post("/api/sheets/by-titles", json={"title_keys": [key]}).json(),
        _upload(bob).json(),
    ]
    ann.delete(f"/api/sheets/{sid}")
    responses.append(bob.get("/api/sheets/trash").json())
    responses.append(ann.post(f"/api/sheets/{sid}/restore").json())

    for body in responses:
        text = str(body)
        assert "'church'" not in text and "가교회" not in text
