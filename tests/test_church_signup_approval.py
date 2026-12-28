"""새 교회 가입은 관리자 승인을 거친다 (2026-12-28 사용자가 정함 — "새로운 교회 가입은 관리자 승인을 통해서만 가입 가능하게 해줘").

없는 교회 이름으로 가입하면 회원 대신 신청이 남고(403, 세션 없음), 관리자가 승인해야 교회·초대 코드·회원이 생긴다.
초대 코드로 이미 있는 교회에 가입하는 것은 그대로다 (test_church_invite.py). 카카오 가입은 test_kakao_auth.py."""
import os
import sqlite3
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from fastapi.testclient import TestClient  # noqa: E402

# 웹은 이 문구로 신청이 된 것을 알아본다 (apps/web/src/lib/pendingApproval.ts) — 바꾸면 웹도 같이
PENDING = "관리자 승인 후 로그인할 수 있어요."


@pytest.fixture
def env(tmp_path, monkeypatch):
    import server.app.services.auth_service as auth_svc
    import server.app.services.db as db_mod
    import server.app.services.kakao_auth_service as kakao_svc
    from server.app.api.rate_limit import limiter
    from server.app.main import create_app

    path = str(tmp_path / "approval.db")
    monkeypatch.setattr(db_mod, "history_db_path", lambda: path)
    monkeypatch.setattr(auth_svc, "history_db_path", lambda: path)  # 이름으로 import된 참조
    monkeypatch.setattr(kakao_svc, "history_db_path", lambda: path)
    monkeypatch.setattr(auth_svc, "ADMIN_USERS", frozenset({"admin1"}))
    monkeypatch.setattr(limiter, "enabled", False)
    db_mod.init_history_db()
    auth_svc.create_user("u1", "A교회", "u1-닉", "pw-123456", "u1@example.com")
    auth_svc.create_user("admin1", "A교회", "관리자", "pw-123456", "admin@example.com")
    app = create_app()

    def client(uid=None):
        c = TestClient(app)
        if uid:
            c.cookies.set("session", auth_svc.create_session(uid))
        return c

    return {"client": client, "path": path, "db": db_mod, "auth": auth_svc, "kakao": kakao_svc}


def _signup(client, church, uid, invite_code=None, pw="pw-123456"):
    body = {"church": church, "nickname": f"{uid}-닉", "id": uid, "pw": pw, "email": f"{uid}@example.com"}
    if invite_code is not None:
        body["invite_code"] = invite_code
    return client.post("/auth/signup", json=body)


def _one(path, sql, *args):
    with sqlite3.connect(path) as conn:
        return conn.execute(sql, args).fetchone()[0]


def _churches(path):
    with sqlite3.connect(path) as conn:
        return {row[0] for row in conn.execute("SELECT name FROM churches")}


def _requests(env):
    return env["client"]("admin1").get("/auth/admin/church-requests").json()["requests"]


def test_new_church_signup_is_a_request_until_approved(env):
    path = env["path"]
    c = env["client"]()
    r = _signup(c, "새교회", "n1")
    assert r.status_code == 403 and r.json() == {"detail": PENDING}
    assert "session" not in c.cookies

    # 교회도 회원도 아직 없다 — 신청만 남고, 비밀번호는 해시로
    assert _one(path, "SELECT COUNT(*) FROM users WHERE id = 'n1'") == 0
    assert "새교회" not in _churches(path)
    stored = _one(path, "SELECT password_hash FROM church_signup_requests WHERE user_id = 'n1'")
    assert stored.startswith("$argon2") and "pw-123456" not in stored

    # 승인 전에 로그인 — 비밀번호가 맞으면 안내(403), 틀리면 예전처럼 401 (신청이 있는지 드러내지 않는다)
    r = env["client"]().post("/auth/login", json={"id": "n1", "pw": "pw-123456"})
    assert r.status_code == 403 and r.json() == {"detail": PENDING} and "session" not in r.cookies
    assert env["client"]().post("/auth/login", json={"id": "n1", "pw": "wrong-pass"}).status_code == 401
    assert env["client"]().post("/auth/login", json={"id": "nobody", "pw": "pw-123456"}).status_code == 401

    # 신청 중인 아이디는 다른 사람이 쓰지 못한다
    assert env["client"]().get("/auth/check-id", params={"id": "n1"}).json() == {"available": False}
    code = env["client"]("u1").get("/auth/church/invite").json()["invite_code"]
    assert _signup(env["client"](), "", "n1", code).status_code == 409

    # 관리자 목록 — 비밀번호 해시는 보내지 않는다
    (req,) = _requests(env)
    assert {k: req[k] for k in ("church", "user_id", "nickname", "email", "method", "kakao_nickname")} == {
        "church": "새교회", "user_id": "n1", "nickname": "n1-닉", "email": "n1@example.com",
        "method": "password", "kakao_nickname": ""}
    assert req["id"] and req["created_at"] and "password_hash" not in req

    admin = env["client"]("admin1")
    r = admin.post(f"/auth/admin/church-requests/{req['id']}/approve")
    assert r.status_code == 200 and r.json()["user"] == {"id": "n1", "church": "새교회", "nickname": "n1-닉"}
    assert _requests(env) == []
    assert admin.post(f"/auth/admin/church-requests/{req['id']}/approve").status_code == 404

    # 이제 교회(+초대 코드)와 회원이 있고, 신청 때 정한 비밀번호로 로그인된다
    r = env["client"]().post("/auth/login", json={"id": "n1", "pw": "pw-123456"})
    assert r.status_code == 200 and r.json()["user"]["church"] == "새교회"
    member = env["client"]("n1")
    assert member.get("/auth/me").json()["user"]["email"] == "n1@example.com"
    new_code = member.get("/auth/church/invite").json()["invite_code"]
    assert len(new_code) == 9 and new_code != code
    # 다음 사람은 그 코드로 바로 가입한다 (승인 없이)
    r = _signup(env["client"](), "", "n2", new_code)
    assert r.status_code == 200 and r.json()["user"]["church"] == "새교회"


def test_rejecting_removes_the_request(env):
    path = env["path"]
    assert _signup(env["client"](), "새교회", "n1").status_code == 403
    (req,) = _requests(env)
    admin = env["client"]("admin1")
    assert admin.delete(f"/auth/admin/church-requests/{req['id']}").json() == {"ok": True}
    assert admin.delete(f"/auth/admin/church-requests/{req['id']}").status_code == 404
    assert admin.post(f"/auth/admin/church-requests/{req['id']}/approve").status_code == 404

    assert _one(path, "SELECT COUNT(*) FROM church_signup_requests") == 0
    assert "새교회" not in _churches(path)
    assert _one(path, "SELECT COUNT(*) FROM users WHERE id = 'n1'") == 0
    assert env["client"]().post("/auth/login", json={"id": "n1", "pw": "pw-123456"}).status_code == 401
    assert env["client"]().get("/auth/check-id", params={"id": "n1"}).json() == {"available": True}
    # 거절된 뒤에는 다시 신청할 수 있다
    assert _signup(env["client"](), "새교회", "n1").status_code == 403


def test_a_pending_church_name_counts_as_taken(env):
    """승인을 기다리는 이름(띄어쓰기 무시)은 이미 있는 교회와 같은 400 — 같은 이름의 신청이 둘 생기지 않는다."""
    assert _signup(env["client"](), "새 교회", "n1").status_code == 403
    for name in ("새교회", " 새  교회 ", "새　교회", "새\u200b교회", "새\u3164교회"):
        r = _signup(env["client"](), name, "n2")
        assert r.status_code == 400 and r.json()["detail"].startswith("이미 있는 교회"), name  # 웹은 이 문구로 안내를 띄운다
    # 예전 화면처럼 교회 이름과 (다른 교회) 코드를 같이 보내도
    code = env["client"]("u1").get("/auth/church/invite").json()["invite_code"]
    assert _signup(env["client"](), "새교회", "n2", code).status_code == 400
    assert [r["church"] for r in _requests(env)] == ["새 교회"]


def test_a_name_of_invisible_characters_only_is_no_name(env):
    """'ㅤ'(한글 채움 문자)·zero-width space·점자 빈칸뿐인 교회 이름은 이름이 없는 것과 같다 — 보이지 않는 이름의 교회 신청이 생기지 않는다."""
    for name in ("\u3164", "\u200b", " \ufeff\u3164 ", "\u2800\u2800"):
        r = _signup(env["client"](), name, "n1")
        assert r.status_code == 400 and r.json()["detail"] == "초대 코드나 교회 이름을 입력하세요.", repr(name)
    assert _requests(env) == []
    # 예전 화면처럼 코드를 같이 보내면 그 코드의 교회로
    code = env["client"]("u1").get("/auth/church/invite").json()["invite_code"]
    r = _signup(env["client"](), "\u3164", "n1", code)
    assert r.status_code == 200 and r.json()["user"]["church"] == "A교회"


def test_the_stored_name_has_no_invisible_characters(env):
    """신청에는 보이지 않는 글자를 뺀 이름을 저장한다 — 관리자가 보는 이름이 실제 이름이고, 승인하면 그 이름의 교회가 된다."""
    assert _signup(env["client"](), "\u200b새 빛\u3164교회\ufeff\u2800 ", "n1").status_code == 403
    (req,) = _requests(env)
    assert req["church"] == "새 빛교회"  # 사이 띄어쓰기는 그대로
    assert env["client"]("admin1").post(f"/auth/admin/church-requests/{req['id']}/approve").status_code == 200
    assert "새 빛교회" in _churches(env["path"])


def test_ids_in_use_cannot_apply_and_a_request_stays_as_it_was(env):
    """회원 아이디로 새 교회를 신청하면 지금과 같은 409이고 신청은 생기지 않는다. 신청 중인 아이디로 다시 보내도 그 신청은 그대로다."""
    r = _signup(env["client"](), "다른새교회", "u1")
    assert r.status_code == 409 and r.json()["detail"] == "이미 사용 중인 ID입니다."
    assert _requests(env) == []
    assert _signup(env["client"](), "새교회", "n1").status_code == 403
    stored = "SELECT church || '|' || password_hash FROM church_signup_requests WHERE user_id = 'n1'"
    before = _one(env["path"], stored)
    r = _signup(env["client"](), "또다른교회", "n1", pw="other-pass-1")
    assert r.status_code == 409 and r.json()["detail"] == "이미 사용 중인 ID입니다."
    assert _one(env["path"], stored) == before
    assert [x["church"] for x in _requests(env)] == ["새교회"]


def test_approving_twice_at_once_makes_one_member(env):
    """승인을 두 번 빨리 눌러도(동시에 와도) 하나만 된다 — 쓰기 잠금 안에서 확인하고, 나머지는 LookupError(API는 404)."""
    import threading
    from concurrent.futures import ThreadPoolExecutor

    from server.app.services import church_signup_service

    assert _signup(env["client"](), "새교회", "n1").status_code == 403
    (req,) = _requests(env)
    start = threading.Barrier(2)

    def approve(_):
        start.wait()
        try:
            return church_signup_service.approve(req["id"])["id"]
        except LookupError:
            return "404"

    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(approve, range(2))) == ["404", "n1"]
    assert _one(env["path"], "SELECT COUNT(*) FROM users WHERE id = 'n1'") == 1
    assert _one(env["path"], "SELECT COUNT(*) FROM churches WHERE name = '새교회'") == 1


def test_a_constraint_the_checks_missed_is_a_409_not_a_500(env, monkeypatch):
    """확인을 지나친 UNIQUE 충돌도 409 — 아무것도 바꾸지 않고 신청은 남는다."""
    from server.app.services import church_service

    assert _signup(env["client"](), "새교회", "n1").status_code == 403
    (req,) = _requests(env)

    def clash(conn, name, now=None):
        raise sqlite3.IntegrityError("UNIQUE constraint failed: churches.invite_code")

    monkeypatch.setattr(church_service, "ensure_church", clash)
    r = env["client"]("admin1").post(f"/auth/admin/church-requests/{req['id']}/approve")
    assert r.status_code == 409 and r.json()["detail"] == "이미 있는 회원 정보와 겹쳐 승인할 수 없습니다."
    assert [x["id"] for x in _requests(env)] == [req["id"]]
    assert "새교회" not in _churches(env["path"])
    assert _one(env["path"], "SELECT COUNT(*) FROM users WHERE id = 'n1'") == 0


def test_only_admins_see_and_decide_requests(env):
    from server.app.services import church_signup_service

    assert _signup(env["client"](), "새교회", "n1").status_code == 403
    (req,) = church_signup_service.list_requests()
    for c, status in ((env["client"](), 401), (env["client"]("u1"), 403)):
        assert c.get("/auth/admin/church-requests").status_code == status
        assert c.post(f"/auth/admin/church-requests/{req['id']}/approve").status_code == status
        assert c.delete(f"/auth/admin/church-requests/{req['id']}").status_code == status
    assert len(church_signup_service.list_requests()) == 1
    assert "새교회" not in _churches(env["path"])


def test_approval_refuses_what_appeared_in_the_meantime(env):
    """신청한 뒤에 같은 이름의 교회·같은 아이디의 회원·연동된 카카오 계정이 생겼으면 409 — 아무것도 바꾸지 않는다."""
    from server.app.services import church_service, church_signup_service
    from server.app.services.kakao_auth_service import KakaoProfile

    path = env["path"]
    admin = env["client"]("admin1")

    # 띄어쓰기만 다른 이름의 교회
    first = church_signup_service.create_request(church="새교회", user_id="n1", nickname="n1", password_hash="h")
    with sqlite3.connect(path) as conn:
        church_service.ensure_church(conn, "새 교회")
        conn.commit()
    r = admin.post(f"/auth/admin/church-requests/{first}/approve")
    assert r.status_code == 409 and "교회" in r.json()["detail"]
    assert _one(path, "SELECT COUNT(*) FROM users WHERE id = 'n1'") == 0
    assert "새교회" not in _churches(path)

    # 같은 아이디의 회원
    second = church_signup_service.create_request(church="둘째교회", user_id="n2", nickname="n2", password_hash="h")
    env["auth"].create_user("n2", "A교회", "먼저", "pw-123456")
    r = admin.post(f"/auth/admin/church-requests/{second}/approve")
    assert r.status_code == 409 and "아이디" in r.json()["detail"]
    assert "둘째교회" not in _churches(path)

    # 그 카카오 계정이 다른 회원과 연동됨
    third = church_signup_service.create_request(church="셋째교회", user_id="kakao_77", nickname="k",
                                                 kakao_id="77", kakao_nickname="카")
    env["kakao"].link("u1", KakaoProfile("77", "카"))
    r = admin.post(f"/auth/admin/church-requests/{third}/approve")
    assert r.status_code == 409 and "카카오" in r.json()["detail"]
    assert "셋째교회" not in _churches(path)
    assert _one(path, "SELECT COUNT(*) FROM users WHERE id = 'kakao_77'") == 0

    # 세 신청 모두 그대로 남아 관리자가 거절할 수 있다
    assert {r["id"] for r in _requests(env)} == {first, second, third}


def test_request_conflicts_are_checked_when_saving(env):
    """create_request는 확인과 저장을 한 트랜잭션에서 한다 — 겹치면 RequestConflict(reason)."""
    from server.app.services import church_signup_service as svc

    svc.create_request(church="새교회", user_id="a1", nickname="a", password_hash="h", kakao_id="5")
    cases = [
        (dict(church="새 교회", user_id="a2"), "church"),     # 신청 중인 이름 (띄어쓰기 무시)
        (dict(church="A 교회", user_id="a2"), "church"),      # 이미 있는 교회
        (dict(church="다른교회", user_id="a1"), "user_id"),   # 신청 중인 아이디
        (dict(church="다른교회", user_id="u1"), "user_id"),   # 회원 아이디
        (dict(church="다른교회", user_id="a3", kakao_id="5"), "kakao"),  # 이 카카오 계정의 신청
    ]
    for fields, reason in cases:
        with pytest.raises(svc.RequestConflict) as e:
            svc.create_request(nickname="x", password_hash="h", **fields)
        assert e.value.reason == reason, fields
    assert len(svc.list_requests()) == 1
    assert svc.user_id_taken("a1") and svc.user_id_taken("u1") and not svc.user_id_taken("a9")
    assert svc.pending_church_named(" 새  교회") and not svc.pending_church_named("A교회")
    assert svc.pending_for_kakao("5") and not svc.pending_for_kakao("6")
    assert not svc.password_matches("a1", "h")  # 저장된 값이 해시가 아니면 맞지 않는다


def test_requests_survive_a_restart_and_never_become_churches_by_themselves(env):
    """서버를 다시 켜도 신청은 그대로고, 시작할 때 교회 표를 채우는 마이그레이션이 신청을 교회로 만들지 않는다."""
    assert _signup(env["client"](), "새교회", "n1").status_code == 403
    env["db"].init_history_db()
    env["db"].init_history_db()
    assert [r["church"] for r in _requests(env)] == ["새교회"]
    assert "새교회" not in _churches(env["path"])
