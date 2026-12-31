"""악보 드라이브 권한 — 함께 보고, 고치기·휴지통·복구는 올린 교회와 관리자만."""
import os
import sqlite3
import sys

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from server.app.api import auth as auth_api  # noqa: E402
from server.app.api import sheets as sheets_api  # noqa: E402
from server.app.services import auth_service, church_drive_service, church_signup_service, gdrive_sync, sheet_service  # noqa: E402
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
    sheets_api.limiter.reset()
    for user, church in [("ann", "가교회"), ("amy", "가교회"), ("bob", "나교회"), ("admin", "다교회"), ("boss", "다교회")]:
        auth_service.create_user(user, church, user, "password123")
    with sqlite3.connect(db) as conn:
        for church in ("가교회", "나교회", "다교회"):
            conn.execute(
                "INSERT INTO church_drives (church, status, requested_at) VALUES (?, 'approved', 'now')", (church,)
            )

    app = FastAPI()
    app.include_router(sheets_api.router)
    app.include_router(auth_api.router)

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


def test_other_church_neither_sees_nor_changes(env):
    client, _ = env
    sheet = _upload(client("ann")).json()
    bob = client("bob")

    assert bob.get("/api/sheets/search").json()["items"] == []
    for path in ("", "/download", "/preview", "/thumb"):
        assert bob.get(f"/api/sheets/{sheet['id']}{path}").status_code == 404
    assert bob.patch(f"/api/sheets/{sheet['id']}", json={"display_title": "x"}).status_code == 403
    assert bob.delete(f"/api/sheets/{sheet['id']}").status_code == 403
    # 같은 곡을 올려도 서로 부딪히지 않는다
    theirs = _upload(bob, on_conflict="replace").json()
    assert theirs["version"] == 1
    assert sheet_service.get_sheet(sheet["id"])["status"] == "active"


def test_same_church_and_managers_can_change_and_restore(env):
    client, _ = env
    sheet = _upload(client("ann")).json()
    amy, bob = client("amy"), client("bob")

    assert _item(amy, sheet["id"])["can_edit"] is True
    assert amy.patch(f"/api/sheets/{sheet['id']}", json={"subtitle": "s"}).status_code == 200
    assert amy.delete(f"/api/sheets/{sheet['id']}").status_code == 200
    assert bob.get("/api/sheets/trash").json()["items"] == []
    assert bob.post(f"/api/sheets/{sheet['id']}/restore").status_code == 403
    assert client("boss").post(f"/api/sheets/{sheet['id']}/restore").status_code == 200
    assert client("admin").delete(f"/api/sheets/{sheet['id']}").status_code == 200


def test_folders(env):
    client, _ = env
    ann, bob = client("ann"), client("bob")
    folder = ann.post("/api/sheets/folders", json={"name": "예배"}).json()

    assert bob.get("/api/sheets/folders").json()["items"] == []
    assert bob.patch(f"/api/sheets/folders/{folder['id']}", json={"name": "x"}).status_code == 403
    assert bob.delete(f"/api/sheets/folders/{folder['id']}").status_code == 403
    # 다른 교회 폴더에는 올리거나 하위 폴더를 만들 수 없다
    assert _upload(bob, folder_id=folder["id"]).status_code == 404
    assert bob.post("/api/sheets/folders", json={"name": "x", "parent_id": folder["id"]}).status_code == 404

    assert ann.delete(f"/api/sheets/folders/{folder['id']}").status_code == 200
    assert bob.post(f"/api/sheets/folders/{folder['id']}/restore").status_code == 403
    assert ann.post(f"/api/sheets/folders/{folder['id']}/restore").status_code == 200


def test_work_screen_shows_home_church_sheets_to_everyone(env):
    client, db = env
    auth_service.create_user("hana", "서울중앙", "hana", "password123")
    home = _upload(client("hana")).json()
    _upload(client("ann"))  # 다른 교회 것은 작업 화면에 나오지 않는다
    for user in ("hana", "ann", "bob"):
        c = client(user)
        items = c.get("/api/sheets/by-title", params={"title": "주의 은혜라"}).json()["items"]
        assert [i["id"] for i in items] == [home["id"]]
        assert c.get(f"/api/sheets/{home['id']}/download").status_code == 200
    assert client("bob").delete(f"/api/sheets/{home['id']}").status_code == 403


def test_drive_needs_approval(env):
    client, _ = env
    auth_service.create_user("cho", "라교회", "cho", "password123")
    cho, admin = client("cho"), client("admin")
    link = "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMn?usp=sharing"

    assert cho.get("/api/sheets/drive").json()["status"] == "none"
    for response in (cho.get("/api/sheets/search"), cho.get("/api/sheets/folders"), cho.get("/api/sheets/trash"),
                     cho.get("/api/sheets/sync/status"), cho.post("/api/sheets/sync"), _upload(cho)):
        assert response.status_code == 403
    assert cho.post("/api/sheets/drive", json={"url": "https://evil.example/folders/1AbCdEfGhIjKlMn"}).status_code == 400
    assert cho.post("/api/sheets/drive", json={"url": link}).status_code == 200
    assert cho.get("/api/sheets/drive").json()["status"] == "pending"
    assert cho.get("/api/sheets/search").status_code == 403

    assert cho.get("/auth/admin/drive-requests").status_code == 403
    [req] = admin.get("/auth/admin/drive-requests").json()["requests"]
    body = {"church": req["church"], "folder_url": req["folder_url"]}
    assert cho.post("/auth/admin/drive-requests/approve", json=body).status_code == 403
    assert admin.post("/auth/admin/drive-requests/approve", json={**body, "folder_url": "x"}).status_code == 404
    assert admin.post("/auth/admin/drive-requests/approve", json=body).status_code == 200
    assert _upload(cho).status_code == 200
    # 승인 뒤에는 폴더를 바꾸지 못하고, 다른 교회는 같은 폴더를 신청할 수 없다
    assert cho.post("/api/sheets/drive", json={"url": link}).status_code == 409
    auth_service.create_user("don", "마교회", "don", "password123")
    assert client("don").post("/api/sheets/drive", json={"url": link}).status_code == 409


def test_new_church_signup_with_drive_link(env):
    client, _ = env
    link = "https://drive.google.com/drive/folders/1ZyXwVuTsRqPoNm"
    request_id = church_signup_service.create_request(
        church="바교회", user_id="eve", nickname="eve", password_hash="h", drive_url=link)
    church_signup_service.approve(request_id)
    drive = church_drive_service.get_drive("바교회")
    assert (drive["status"], drive["folder_id"]) == ("approved", "1ZyXwVuTsRqPoNm")


def test_sync_keeps_churches_apart(env, monkeypatch):
    client, db = env
    with sqlite3.connect(db) as conn:
        conn.execute("UPDATE church_drives SET folder_id = 'folder-' || church WHERE church != '서울중앙'")
        conn.execute("DELETE FROM church_drives WHERE church = '다교회'")
    remote = {
        "folder-가교회": [{"id": "a1", "name": "곡 (C).pdf", "mimeType": "application/pdf", "md5Checksum": "m"}],
        "folder-나교회": [
            {"id": "b1", "name": "곡 (C).pdf", "mimeType": "application/pdf", "md5Checksum": "m"},
            {"id": "b2", "name": "x.svg", "mimeType": "image/svg+xml"},
            {"id": "b3", "name": "x.html", "mimeType": "text/html"},
            {"id": "b4", "name": "y.svg", "mimeType": "image/SVG+XML"},
        ],
    }
    monkeypatch.setattr(gdrive_sync, "history_db_path", lambda: db)
    monkeypatch.setattr(gdrive_sync, "SHEET_DRIVE_DIR", sheet_service.SHEET_DRIVE_DIR)
    monkeypatch.setattr(gdrive_sync, "GDRIVE_SYNC_ENABLED", True)
    monkeypatch.setattr(gdrive_sync, "GDRIVE_FOLDER_ID", None)
    monkeypatch.setattr(gdrive_sync, "MIN_FREE_DISK_BYTES", 0)
    monkeypatch.setattr(gdrive_sync, "_build_service", lambda: object())
    monkeypatch.setattr(gdrive_sync, "_list_drive_items_recursive", lambda service, folder: remote[folder])

    def download(service, file_id, dest):
        with open(dest, "wb") as f:
            f.write(PDF)

    monkeypatch.setattr(gdrive_sync, "_download_file", download)
    result = gdrive_sync.sync_once()
    assert result["errors"] == []
    with sqlite3.connect(db) as conn:
        rows = conn.execute("SELECT church, drive_file_id, version FROM sheet_files ORDER BY church").fetchall()
    assert rows == [("가교회", "a1", 1), ("나교회", "b1", 1)]


def test_migration_gives_existing_sheets_to_home_church(env):
    client, db = env
    sheet = _upload(client("ann")).json()
    with sqlite3.connect(db) as conn:
        conn.execute("DROP TABLE church_drives")
    db_mod.init_history_db()

    assert sheet_service.get_sheet(sheet["id"])["church"] == "서울중앙"
    assert church_drive_service.get_drive("서울중앙")["status"] == "approved"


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
