"""교회 초대 코드 — 이미 있는 교회에 가입하려면 그 교회 회원에게 받은 코드가 필요하다 (2026-12-27 보안 점검 H3).

가입 화면에는 교회 목록이 없다 — 코드만 넣으면 그 코드의 교회로, 코드가 없으면 새 교회 이름으로 가입한다 (2026-12-28).
새 교회는 관리자가 승인해야 생긴다 (test_church_signup_approval.py).
교회 이름과 코드를 같이 보내는 예전 화면도 예전 규칙대로 된다. 카카오 가입의 같은 규칙은 test_kakao_auth.py."""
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


def _user_count(path):
    with sqlite3.connect(path) as conn:
        return conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]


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


def test_joining_with_only_the_code(env):
    code = env["client"]("u1").get("/auth/church/invite").json()["invite_code"]
    r = _signup(env["client"](), "", "c1", code)
    assert r.status_code == 200 and r.json()["user"]["church"] == "A교회"
    # 대소문자·띄어쓰기·'-'는 가리지 않는다
    r = _signup(env["client"](), "", "c2", " " + code.replace("-", " ").lower() + " ")
    assert r.status_code == 200 and r.json()["user"]["church"] == "A교회"
    with sqlite3.connect(env["path"]) as conn:
        assert conn.execute("SELECT church FROM users WHERE id = 'c2'").fetchone()[0] == "A교회"
    assert set(_codes(env["path"])) == {"A교회"}  # 새 교회를 만들지 않는다


def test_a_wrong_code_alone_is_refused(env):
    member = env["client"]("u1")
    old = member.get("/auth/church/invite").json()["invite_code"]
    new = member.post("/auth/church/invite").json()["invite_code"]
    before = _user_count(env["path"])
    # 없는 코드 · 새로 만들어 무효가 된 옛 코드 · 8자가 아닌 코드 · 다른 글자
    for bad in ("ABCD-EFGH", old, new[:-1], new + "Z", "가나다라마바사아"):
        r = _signup(env["client"](), "", "c3", bad)
        assert r.status_code == 403 and "초대 코드" in r.json()["detail"], bad
    assert _user_count(env["path"]) == before
    assert _signup(env["client"](), "", "c3", new).status_code == 200


def test_signup_needs_a_code_or_a_church_name(env):
    for code in (None, "", " - "):
        r = _signup(env["client"](), " ", "c4", code)
        assert r.status_code == 400 and r.json()["detail"] == "초대 코드나 교회 이름을 입력하세요."
    assert _user_count(env["path"]) == 1


def test_joining_an_existing_church_needs_its_code(env):
    """예전 화면 모양 — 교회 이름과 코드를 같이 보낸다. 새 화면의 '새 교회'에 이미 있는 이름을 적어도 여기로 온다."""
    member = env["client"]("u1")
    r = member.get("/auth/church/invite")
    assert r.status_code == 200 and r.json()["church"] == "A교회"
    code = r.json()["invite_code"]
    assert len(code) == 9 and code[4] == "-"  # 'ABCD-EFGH'

    new = env["client"]()
    r = _signup(new, "A교회", "n1")
    assert r.status_code == 400 and "초대 코드" in r.json()["detail"]
    # 웹 가입 화면은 이 문구로 '이미 있는 교회예요…' 안내를 띄운다 (apps/web/src/lib/inviteCode.ts isExistingChurchError)
    assert r.json()["detail"].startswith("이미 있는 교회")
    assert _signup(new, "A교회", "n1", "ABCD-EFGH").status_code == 403
    # 대소문자·띄어쓰기·'-'는 가리지 않는다
    r = _signup(new, "A교회", "n1", " " + code.replace("-", " ").lower() + " ")
    assert r.status_code == 200 and r.json()["user"]["church"] == "A교회"


def test_a_name_that_differs_only_in_spaces_is_the_same_church(env):
    """'새 교회'에 'A 교회'를 적어도 이미 있는 'A교회'다 — 빈 교회를 하나 더 만들지 않고, 코드가 맞으면 'A교회'로 (2026-12-28)."""
    path = env["path"]
    # 보이지 않는 글자(서식 문자 Cf, 한글 채움 문자, 점자 빈칸)만 다른 이름도 같다
    invisible = ("A\u200b교회", "A\u200d교회", "\ufeffA교회", "A교회\u2060", "A\u3164교회", "A\uffa0교회", "A\u115f\u1160교회",
                 "A\u2800교회")
    for name in ("A 교회", "  A  교회 ", "A\u3000교회", "A\t교회") + invisible:
        r = _signup(env["client"](), name, "sp1")
        assert r.status_code == 400 and r.json()["detail"].startswith("이미 있는 교회"), name  # 웹은 이 문구로 안내를 띄운다
    assert _user_count(path) == 1 and set(_codes(path)) == {"A교회"}
    assert _signup(env["client"](), "A 교회", "sp1", "ABCD-EFGH").status_code == 403
    code = env["client"]("u1").get("/auth/church/invite").json()["invite_code"]
    r = _signup(env["client"](), "A 교회", "sp1", code)
    assert r.status_code == 200 and r.json()["user"]["church"] == "A교회"
    assert set(_codes(path)) == {"A교회"}
    r = _signup(env["client"](), "A\u200b교회", "sp3", code)
    assert r.status_code == 200 and r.json()["user"]["church"] == "A교회"
    assert set(_codes(path)) == {"A교회"}
    # 띄어쓰기 말고 다른 글자가 다르면 다른 교회 — 새 교회라서 관리자 승인 신청이 된다
    r = _signup(env["client"](), "A교회2", "sp2")
    assert r.status_code == 403 and r.json()["detail"] == "관리자 승인 후 로그인할 수 있어요."
    assert set(_codes(path)) == {"A교회"}


def test_spacing_twins_already_in_the_db_join_by_their_own_code(env):
    """예전에 띄어쓰기만 다르게 두 교회가 생겼다면 — 어느 쪽 이름을 적어도 코드가 맞는 교회로 간다."""
    from server.app.services import church_service

    with sqlite3.connect(env["path"]) as conn:
        church_service.ensure_church(conn, "A 교회")
    twin = church_service.invite_code("A 교회")
    mine = church_service.invite_code("A교회")
    r = _signup(env["client"](), "A교회", "tw1", twin)
    assert r.status_code == 200 and r.json()["user"]["church"] == "A 교회"
    r = _signup(env["client"](), "A 교회", "tw2", mine)
    assert r.status_code == 200 and r.json()["user"]["church"] == "A교회"
    assert church_service.churches_named("A교회") == ["A교회", "A 교회"]
    assert church_service.churches_named(" A  교회") == ["A교회", "A 교회"]
    assert church_service.churches_named("A 교회") == ["A 교회", "A교회"]
    assert church_service.churches_named("") == []


def test_a_new_church_needs_no_code_and_gets_one_when_approved(env):
    """새 교회는 코드 없이 신청하고, 관리자가 승인하면 그때 교회와 코드가 생긴다 (2026-12-28 — 그 전에는 바로 만들었다)."""
    from server.app.services import church_signup_service

    r = _signup(env["client"](), "새교회", "n2")
    assert r.status_code == 403 and "새교회" not in _codes(env["path"])
    (pending,) = church_signup_service.list_requests()
    church_signup_service.approve(pending["id"])
    codes = _codes(env["path"])
    assert codes["새교회"] and codes["새교회"] != codes["A교회"]
    # 새 교회의 첫 회원이 코드를 본다 — 다음 사람은 그 코드만으로 가입한다
    code = env["client"]("n2").get("/auth/church/invite").json()["invite_code"]
    r = _signup(env["client"](), "", "n3", code)
    assert r.status_code == 200 and r.json()["user"]["church"] == "새교회"
    # 예전 화면 모양: 교회 이름 + 그 교회 코드는 되고, 다른 교회 코드로는 안 된다
    assert _signup(env["client"](), "새교회", "n3b", code).status_code == 200
    other = env["client"]("u1").get("/auth/church/invite").json()["invite_code"]
    assert _signup(env["client"](), "새교회", "n4", other).status_code == 403
    # 예전 화면에서 새 교회 이름과 같이 온 코드는 예전처럼 보지 않는다 — 그 이름으로 승인 신청
    r = _signup(env["client"](), "다른새교회", "n6", other)
    assert r.status_code == 403 and r.json()["detail"] == "관리자 승인 후 로그인할 수 있어요."
    assert "다른새교회" not in _codes(env["path"])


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


def test_church_list_is_closed(env):
    """가입 화면의 교회 목록은 닫았다 — 교회 이름이 바깥에 보이지 않게 (2026-12-28)."""
    r = env["client"]().get("/auth/churches")
    assert r.status_code == 410 and "A교회" not in r.text
    assert env["client"]("u1").get("/auth/churches").status_code == 410
