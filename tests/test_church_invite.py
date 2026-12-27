"""교회 초대 코드 — 이미 있는 교회에 가입하려면 그 교회 회원에게 받은 코드가 필요하다 (2026-12-27 보안 점검 H3).

카카오 가입의 같은 규칙은 test_kakao_auth.py."""
import os
import sqlite3
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from fastapi.testclient import TestClient  # noqa: E402


@pytest.fixture
def env(tmp_path, monkeypatch):
    import server.app.services.auth_service as auth_svc
    import server.app.services.db as db_mod
    from server.app.api.rate_limit import limiter
    from server.app.main import create_app

    path = str(tmp_path / "invite.db")
    monkeypatch.setattr(db_mod, "history_db_path", lambda: path)
    monkeypatch.setattr(auth_svc, "history_db_path", lambda: path)  # 이름으로 import된 참조
    monkeypatch.setattr(limiter, "enabled", False)
    db_mod.init_history_db()
    auth_svc.create_user("u1", "A교회", "u1-닉", "pw-123456", "u1@example.com")
    app = create_app()

    def client(uid=None):
        c = TestClient(app)
        if uid:
            c.cookies.set("session", auth_svc.create_session(uid))
        return c

    return {"client": client, "path": path, "db": db_mod}


def _signup(client, church, uid, invite_code=None):
    body = {"church": church, "nickname": f"{uid}-닉", "id": uid, "pw": "pw-123456", "email": f"{uid}@example.com"}
    if invite_code is not None:
        body["invite_code"] = invite_code
    return client.post("/auth/signup", json=body)


def _codes(path):
    with sqlite3.connect(path) as conn:
        return dict(conn.execute("SELECT name, invite_code FROM churches").fetchall())


def test_every_church_gets_a_code_once(env, tmp_path, monkeypatch):
    from server.app.services import church_service

    # 예전 DB: 코드 열이 없고, 이력에만 있는 교회도 있다
    old = str(tmp_path / "old.db")
    with sqlite3.connect(old) as conn:
        conn.execute("CREATE TABLE churches (name TEXT PRIMARY KEY, created_at TEXT NOT NULL)")
        conn.executemany("INSERT INTO churches VALUES (?, 'then')", [("가교회",), ("나교회",)])
    monkeypatch.setattr(env["db"], "history_db_path", lambda: old)
    env["db"].init_history_db()
    first = _codes(old)
    assert set(first) == {"가교회", "나교회"}
    assert all(len(c) == 8 and set(c) <= set(church_service.ALPHABET) for c in first.values())
    assert len(set(first.values())) == 2
    env["db"].init_history_db()  # 서버를 다시 켜도 코드는 그대로
    assert _codes(old) == first


def test_joining_an_existing_church_needs_its_code(env):
    member = env["client"]("u1")
    r = member.get("/auth/church/invite")
    assert r.status_code == 200 and r.json()["church"] == "A교회"
    code = r.json()["invite_code"]
    assert len(code) == 9 and code[4] == "-"  # 'ABCD-EFGH'

    new = env["client"]()
    r = _signup(new, "A교회", "n1")
    assert r.status_code == 400 and "초대 코드" in r.json()["detail"]
    assert _signup(new, "A교회", "n1", "ABCD-EFGH").status_code == 403
    # 대소문자·띄어쓰기·'-'는 가리지 않는다
    r = _signup(new, "A교회", "n1", " " + code.replace("-", " ").lower() + " ")
    assert r.status_code == 200 and r.json()["user"]["church"] == "A교회"


def test_a_new_church_needs_no_code_and_gets_one(env):
    r = _signup(env["client"](), "새교회", "n2")
    assert r.status_code == 200
    codes = _codes(env["path"])
    assert codes["새교회"] and codes["새교회"] != codes["A교회"]
    # 새 교회의 첫 회원이 코드를 본다 — 다음 사람은 그 코드로 가입한다
    code = env["client"]("n2").get("/auth/church/invite").json()["invite_code"]
    assert _signup(env["client"](), "새교회", "n3", code).status_code == 200
    # 다른 교회 코드로는 안 된다
    other = env["client"]("u1").get("/auth/church/invite").json()["invite_code"]
    assert _signup(env["client"](), "새교회", "n4", other).status_code == 403


def test_a_new_code_replaces_the_old_one(env):
    member = env["client"]("u1")
    old = member.get("/auth/church/invite").json()["invite_code"]
    r = member.post("/auth/church/invite")
    assert r.status_code == 200
    new = r.json()["invite_code"]
    assert new != old and member.get("/auth/church/invite").json()["invite_code"] == new
    assert _signup(env["client"](), "A교회", "n5", old).status_code == 403
    assert _signup(env["client"](), "A교회", "n5", new).status_code == 200
    # 이미 가입한 회원은 그대로 로그인한다
    assert env["client"]().post("/auth/login", json={"id": "u1", "pw": "pw-123456"}).status_code == 200


def test_only_members_see_or_change_the_code(env):
    guest = env["client"]()
    assert guest.get("/auth/church/invite").status_code == 401
    assert guest.post("/auth/church/invite").status_code == 401
    # 코드는 교회 목록(가입 화면)에 나오지 않는다
    code = env["client"]("u1").get("/auth/church/invite").json()["invite_code"]
    body = guest.get("/auth/churches").text
    assert "A교회" in body and code not in body and code.replace("-", "") not in body
