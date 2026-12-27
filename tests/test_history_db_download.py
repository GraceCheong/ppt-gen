"""DB 파일 내려받기 — 회원 정보가 들어 있어 레거시 경로는 막고(410), /api 경로는 관리자만."""
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from fastapi.testclient import TestClient  # noqa: E402

SQLITE_MAGIC = b"SQLite format 3"


@pytest.fixture
def client_for(tmp_path, monkeypatch):
    import server.app.api.history as history_api
    import server.app.services.auth_service as auth_svc
    import server.app.services.db as db_mod
    from server.app.main import create_app

    path = str(tmp_path / "api.db")
    monkeypatch.setattr(db_mod, "history_db_path", lambda: path)
    monkeypatch.setattr(auth_svc, "history_db_path", lambda: path)  # 이름으로 import된 참조
    monkeypatch.setattr(history_api, "history_db_path", lambda: path)
    monkeypatch.setattr(auth_svc, "ADMIN_USERS", frozenset({"admin1"}))
    db_mod.init_history_db()

    tokens = {}
    for uid in ("u1", "admin1"):
        auth_svc.create_user(uid, "A교회", f"{uid}-닉", "pw-123456", f"{uid}@example.com")
        tokens[uid] = auth_svc.create_session(uid)

    app = create_app()

    def make(uid=None):
        c = TestClient(app)
        if uid:
            c.cookies.set("session", tokens[uid])
        return c

    return make


def test_legacy_db_download_is_gone_for_everyone(client_for):
    for uid in (None, "u1", "admin1"):
        r = client_for(uid).get("/history/db")
        assert r.status_code == 410
        assert SQLITE_MAGIC not in r.content
        assert b"example.com" not in r.content


def test_api_db_download_is_admin_only(client_for):
    anon = client_for().get("/api/history/db")
    assert anon.status_code == 401
    assert SQLITE_MAGIC not in anon.content

    member = client_for("u1").get("/api/history/db")
    assert member.status_code == 403
    assert SQLITE_MAGIC not in member.content

    admin = client_for("admin1").get("/api/history/db")
    assert admin.status_code == 200
    assert admin.content.startswith(SQLITE_MAGIC)
