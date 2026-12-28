"""카카오 로그인 — 로그인·가입·연동/해제, state 확인, 카카오 세션 연장 (카카오 API는 가짜로 바꿔 끼운다)."""
import os
import sqlite3
import sys
import urllib.parse
from datetime import datetime, timedelta, timezone

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from fastapi.testclient import TestClient  # noqa: E402

from server.app.services.kakao_auth_service import KakaoError, KakaoProfile, parse_profile  # noqa: E402

REDIRECT = "https://porr.example/auth/kakao/callback"


@pytest.fixture
def env(tmp_path, monkeypatch):
    import server.app.services.db as db_mod
    import server.app.services.auth_service as auth_svc
    import server.app.services.kakao_auth_service as kakao_svc
    from server.app import config
    from server.app.api.rate_limit import limiter
    from server.app.main import create_app

    path = str(tmp_path / "kakao.db")
    monkeypatch.setattr(db_mod, "history_db_path", lambda: path)
    monkeypatch.setattr(auth_svc, "history_db_path", lambda: path)
    monkeypatch.setattr(kakao_svc, "history_db_path", lambda: path)
    monkeypatch.setattr(config, "KAKAO_REST_API_KEY", "test-key")
    monkeypatch.setattr(config, "KAKAO_CLIENT_SECRET", "")
    monkeypatch.setattr(config, "KAKAO_REDIRECT_URI", REDIRECT)
    monkeypatch.setattr(limiter, "enabled", False)
    db_mod.init_history_db()

    # 인가 코드 → 카카오 회원 (가짜 카카오)
    profiles = {
        "code-new": KakaoProfile("1001", "새카카오", "new@kakao.test"),
        "code-u1": KakaoProfile("2002", "유원카카오"),
        "code-u2": KakaoProfile("3003", "유투카카오"),
    }
    calls = []

    def fake_fetch(code, redirect_uri):
        calls.append((code, redirect_uri))
        if code not in profiles:
            raise KakaoError("bad code")
        return profiles[code]

    monkeypatch.setattr(kakao_svc, "fetch_profile_for_code", fake_fetch)

    for uid in ("u1", "u2"):
        auth_svc.create_user(uid, "A교회", f"{uid}-닉", "pw-123456", f"{uid}@test")

    app = create_app()

    def client(uid=None):
        c = TestClient(app)
        if uid:
            c.cookies.set("session", auth_svc.create_session(uid))
        return c

    return {"client": client, "path": path, "calls": calls, "kakao": kakao_svc, "auth": auth_svc}


def _state_of(url: str) -> str:
    return urllib.parse.parse_qs(urllib.parse.urlparse(url).query)["state"][0]


def _login(c, next_path=None):
    r = c.get("/auth/kakao/login", params={"next": next_path} if next_path else None, follow_redirects=False)
    assert r.status_code == 302
    return _state_of(r.headers["location"])


def _callback(c, code, state):
    return c.get("/auth/kakao/callback", params={"code": code, "state": state}, follow_redirects=False)


# ── 로그인 시작 · state ──────────────────────────────────────────────────────────

def test_login_redirects_to_kakao_consent(env):
    c = env["client"]()
    r = c.get("/auth/kakao/login", follow_redirects=False)
    assert r.status_code == 302
    url = urllib.parse.urlparse(r.headers["location"])
    q = urllib.parse.parse_qs(url.query)
    assert url.netloc == "kauth.kakao.com" and url.path == "/oauth/authorize"
    assert q["client_id"] == ["test-key"] and q["redirect_uri"] == [REDIRECT] and q["response_type"] == ["code"]
    assert len(q["state"][0]) >= 20
    assert "kakao_oauth" in r.cookies


def test_callback_needs_the_state_from_this_browser(env):
    c = env["client"]()
    _login(c)
    r = _callback(c, "code-new", "someone-elses-state")
    assert r.headers["location"] == "/?kakao=expired"
    assert env["calls"] == []  # 인가 코드를 쓰지 않는다

    other = env["client"]()  # state 쿠키가 없는 브라우저
    state = _login(env["client"]())
    assert _callback(other, "code-new", state).headers["location"] == "/?kakao=expired"
    assert "session" not in other.cookies


def test_state_cookie_is_single_use(env):
    env["kakao"].link("u1", KakaoProfile("2002", "유원카카오"))
    c = env["client"]()
    state = _login(c)
    assert _callback(c, "code-u1", state).status_code == 302
    assert _callback(c, "code-u1", state).headers["location"] == "/?kakao=expired"


def test_callback_cancelled_and_kakao_errors(env):
    c = env["client"]()
    state = _login(c)
    r = c.get("/auth/kakao/callback", params={"error": "access_denied", "state": state}, follow_redirects=False)
    assert r.headers["location"] == "/?kakao=cancelled"

    state = _login(c)
    assert _callback(c, "bad-code", state).headers["location"] == "/?kakao=error"
    assert "session" not in c.cookies


def test_next_path_stays_on_this_site(env):
    env["kakao"].link("u1", KakaoProfile("2002", "유원카카오"))
    for next_path, expected in [("/history", "/history"), ("//evil.example", "/app"),
                                ("https://evil.example", "/app"), ("/\\evil.example", "/app")]:
        c = env["client"]()
        state = _login(c, next_path)
        assert _callback(c, "code-u1", state).headers["location"] == expected


def test_disabled_without_rest_api_key(env, monkeypatch):
    from server.app import config

    monkeypatch.setattr(config, "KAKAO_REST_API_KEY", "")
    c = env["client"]()
    assert c.get("/auth/kakao/login", follow_redirects=False).headers["location"] == "/?kakao=disabled"
    assert c.get("/auth/me").json()["kakao_enabled"] is False
    assert env["client"]("u1").post("/auth/kakao/link").status_code == 404


# ── 카카오로 가입 ────────────────────────────────────────────────────────────────

def test_signup_with_kakao(env):
    """초대 코드로 이미 있는 교회에 카카오로 가입 — 바로 회원 + 연동 + 로그인. 새 교회는 승인 신청 (아래 test_kakao_new_church_…)."""
    code = env["client"]("u1").get("/auth/church/invite").json()["invite_code"]
    c = env["client"]()
    state = _login(c)
    r = _callback(c, "code-new", state)
    assert r.headers["location"] == "/signup/kakao"
    assert "session" not in c.cookies
    assert env["calls"] == [("code-new", REDIRECT)]

    assert c.get("/auth/kakao/signup").json() == {"nickname": "새카카오", "has_email": True}
    assert c.post("/auth/kakao/signup", json={"church": "", "nickname": "닉"}).status_code == 400
    assert c.post("/auth/kakao/signup", json={"church": "B교회", "nickname": ""}).status_code == 400

    r = c.post("/auth/kakao/signup", json={"church": "", "invite_code": code, "nickname": "새 회원"})
    assert r.status_code == 200
    assert r.json()["user"]["id"] == "kakao_1001"

    me = c.get("/auth/me").json()
    assert me["mode"] == "user"
    user = me["user"]
    assert (user["id"], user["church"], user["nickname"], user["email"]) == ("kakao_1001", "A교회", "새 회원", "new@kakao.test")
    assert user["has_password"] is False and user["kakao_linked"] is True and user["kakao_nickname"] == "새카카오"
    assert user["login_method"] == "kakao"

    # 가입 대기는 한 번만 쓴다 · 비밀번호 로그인은 안 된다 · 코드의 교회 회원이 된다
    assert c.get("/auth/kakao/signup").status_code == 404
    for pw in ("", "pw-123456"):
        assert env["client"]().post("/auth/login", json={"id": "kakao_1001", "pw": pw}).status_code == 401
    assert c.get("/auth/church/invite").json()["church"] == "A교회"

    # 다음부터는 카카오로 바로 로그인
    c2 = env["client"]()
    state = _login(c2)
    assert _callback(c2, "code-new", state).headers["location"] == "/app"
    assert c2.get("/auth/me").json()["user"]["id"] == "kakao_1001"


def test_kakao_new_church_waits_for_approval(env):
    """새 교회로 카카오 가입 → 신청만 (403, 세션 없음) → 승인 전 카카오 로그인은 /?kakao=pending → 승인 뒤 바로 로그인 (2026-12-28)."""
    from server.app.services import church_signup_service

    c = env["client"]()
    _callback(c, "code-new", _login(c))
    r = c.post("/auth/kakao/signup", json={"church": "B교회", "nickname": "새 회원"})
    assert r.status_code == 403 and r.json() == {"detail": "관리자 승인 후 로그인할 수 있어요."}
    assert "session" not in c.cookies
    assert c.get("/auth/kakao/signup").status_code == 404  # 가입 대기는 다 썼다
    assert env["kakao"].linked_user_id("1001") is None
    with sqlite3.connect(env["path"]) as conn:
        assert conn.execute("SELECT COUNT(*) FROM churches WHERE name = 'B교회'").fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM users WHERE id LIKE 'kakao_%'").fetchone()[0] == 0
    (req,) = church_signup_service.list_requests()
    assert (req["church"], req["user_id"], req["nickname"], req["email"], req["method"], req["kakao_nickname"]) == (
        "B교회", "kakao_1001", "새 회원", "new@kakao.test", "kakao", "새카카오")

    # 승인 전 카카오 로그인 → 가입 화면이 아니라 로그인 화면 안내 (가입 대기를 만들지 않는다)
    c2 = env["client"]()
    assert _callback(c2, "code-new", _login(c2)).headers["location"] == "/?kakao=pending"
    assert "session" not in c2.cookies and c2.get("/auth/kakao/signup").status_code == 404

    church_signup_service.approve(req["id"])
    c3 = env["client"]()
    assert _callback(c3, "code-new", _login(c3)).headers["location"] == "/app"
    user = c3.get("/auth/me").json()["user"]
    assert (user["id"], user["church"], user["nickname"], user["email"]) == ("kakao_1001", "B교회", "새 회원", "new@kakao.test")
    assert user["has_password"] is False and user["kakao_linked"] is True and user["kakao_nickname"] == "새카카오"
    assert c3.get("/auth/church/invite").json()["church"] == "B교회"
    for pw in ("", "pw-123456"):
        assert env["client"]().post("/auth/login", json={"id": "kakao_1001", "pw": pw}).status_code == 401


def test_kakao_account_applies_only_once(env):
    """같은 카카오 계정으로 두 창에서 신청해도 신청은 하나 — 두 번째 창도 같은 안내 (403)."""
    from server.app.services import church_signup_service

    a, b = env["client"](), env["client"]()
    _callback(a, "code-new", _login(a))
    _callback(b, "code-new", _login(b))
    assert a.post("/auth/kakao/signup", json={"church": "B교회", "nickname": "닉"}).status_code == 403
    r = b.post("/auth/kakao/signup", json={"church": "C교회", "nickname": "닉"})
    assert r.status_code == 403 and r.json()["detail"] == "관리자 승인 후 로그인할 수 있어요."
    assert [x["church"] for x in church_signup_service.list_requests()] == ["B교회"]


def test_kakao_request_uses_up_the_signup_and_a_rejected_account_can_apply_again(env):
    """카카오 신청을 저장하면 가입 대기와 쿠키를 지운다 — 같은 토큰으로 다시 보내도 아무것도 생기지 않는다.
    거절된 뒤에는 같은 카카오 계정으로 다시 신청할 수 있다."""
    from server.app.services import church_signup_service

    c = env["client"]()
    _callback(c, "code-new", _login(c))
    token = c.cookies.get("kakao_signup")
    assert token
    assert c.post("/auth/kakao/signup", json={"church": "B교회", "nickname": "닉"}).status_code == 403
    assert c.cookies.get("kakao_signup") is None  # 쿠키도 지웠다
    again = env["client"]()
    again.cookies.set("kakao_signup", token)
    assert again.post("/auth/kakao/signup", json={"church": "C교회", "nickname": "닉"}).status_code == 404
    (req,) = church_signup_service.list_requests()
    assert req["church"] == "B교회"

    assert church_signup_service.reject(req["id"])
    c2 = env["client"]()
    assert _callback(c2, "code-new", _login(c2)).headers["location"] == "/signup/kakao"
    assert c2.post("/auth/kakao/signup", json={"church": "B교회", "nickname": "닉"}).status_code == 403
    assert [x["church"] for x in church_signup_service.list_requests()] == ["B교회"]


def test_signup_needs_a_pending_kakao_login(env):
    c = env["client"]()
    assert c.get("/auth/kakao/signup").status_code == 404
    assert c.post("/auth/kakao/signup", json={"church": "B교회", "nickname": "닉"}).status_code == 404


def test_same_kakao_account_cannot_sign_up_twice(env):
    code = env["client"]("u1").get("/auth/church/invite").json()["invite_code"]
    a, b = env["client"](), env["client"]()
    _callback(a, "code-new", _login(a))
    _callback(b, "code-new", _login(b))  # 같은 카카오 계정으로 두 창에서 가입 화면까지
    body = {"church": "", "invite_code": code, "nickname": "닉"}
    assert a.post("/auth/kakao/signup", json=body).status_code == 200
    assert b.post("/auth/kakao/signup", json=body).status_code == 409
    with sqlite3.connect(env["path"]) as conn:
        assert conn.execute("SELECT COUNT(*) FROM users WHERE id LIKE 'kakao_%'").fetchone()[0] == 1


def test_pending_signup_expires(env):
    c = env["client"]()
    _callback(c, "code-new", _login(c))
    past = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
    with sqlite3.connect(env["path"]) as conn:
        conn.execute("UPDATE kakao_pending_signups SET expires_at = ?", (past,))
    assert c.post("/auth/kakao/signup", json={"church": "B교회", "nickname": "닉"}).status_code == 404


def test_kakao_user_id_avoids_existing_ids(env):
    """회원이 쓰는 아이디도, 승인을 기다리는 새 교회 신청의 아이디도 피한다."""
    from server.app.services import church_signup_service

    code = env["client"]("u1").get("/auth/church/invite").json()["invite_code"]
    env["auth"].create_user("kakao_1001", "A교회", "먼저", "pw-123456")
    church_signup_service.create_request(church="C교회", user_id="kakao_1001_2", nickname="신청", password_hash="x")
    c = env["client"]()
    _callback(c, "code-new", _login(c))
    r = c.post("/auth/kakao/signup", json={"church": "", "invite_code": code, "nickname": "닉"})
    assert r.json()["user"]["id"] == "kakao_1001_3"


def test_kakao_signup_to_an_existing_church_needs_its_invite_code(env):
    """이미 있는 교회(A교회)에 카카오로 가입할 때도 초대 코드가 맞아야 한다 — 회원가입과 같은 규칙 (test_church_invite.py)."""
    code = env["client"]("u1").get("/auth/church/invite").json()["invite_code"]
    c = env["client"]()
    _callback(c, "code-new", _login(c))
    assert c.post("/auth/kakao/signup", json={"church": "A교회", "nickname": "닉"}).status_code == 400
    assert c.post("/auth/kakao/signup", json={"church": "A 교회", "nickname": "닉"}).status_code == 400  # 띄어쓰기만 달라도
    assert c.post("/auth/kakao/signup", json={"church": "A교회", "nickname": "닉", "invite_code": "WRONG-CODE"}).status_code == 403
    r = c.post("/auth/kakao/signup", json={"church": "A교회", "nickname": "닉", "invite_code": code.lower()})
    assert r.status_code == 200 and r.json()["user"]["church"] == "A교회"


def test_kakao_signup_with_only_the_code(env):
    """카카오 가입도 교회 목록 없이 코드만 넣으면 그 코드의 교회로 (2026-12-28)."""
    code = env["client"]("u1").get("/auth/church/invite").json()["invite_code"]
    c = env["client"]()
    _callback(c, "code-new", _login(c))
    assert c.post("/auth/kakao/signup", json={"church": "", "nickname": "닉", "invite_code": ""}).status_code == 400
    assert c.post("/auth/kakao/signup", json={"church": "", "nickname": "닉", "invite_code": "ABCD-EFGH"}).status_code == 403
    r = c.post("/auth/kakao/signup", json={"church": "", "nickname": "닉", "invite_code": code.replace("-", "").lower()})
    assert r.status_code == 200 and r.json()["user"]["church"] == "A교회"
    assert c.get("/auth/me").json()["user"]["church"] == "A교회"


# ── 내 정보에서 연동 · 해제 ──────────────────────────────────────────────────────

def test_link_from_my_page_then_login_with_kakao(env):
    c = env["client"]("u1")
    assert env["client"]().post("/auth/kakao/link").status_code == 401
    r = c.post("/auth/kakao/link")
    assert r.status_code == 200
    state = _state_of(r.json()["url"])
    assert _callback(c, "code-u1", state).headers["location"] == "/me?kakao=linked"

    user = c.get("/auth/me").json()["user"]
    assert user["kakao_linked"] is True and user["kakao_nickname"] == "유원카카오"
    assert user["has_password"] is True and user["login_method"] == "password"
    assert c.post("/auth/kakao/link").status_code == 409

    k = env["client"]()
    assert _callback(k, "code-u1", _login(k, "/history")).headers["location"] == "/history"
    assert k.get("/auth/me").json()["user"]["id"] == "u1"
    # 비밀번호 로그인도 그대로 된다
    assert env["client"]().post("/auth/login", json={"id": "u1", "pw": "pw-123456"}).status_code == 200


def test_link_refuses_a_kakao_account_of_another_member(env):
    env["kakao"].link("u2", KakaoProfile("2002", "유원카카오"))
    c = env["client"]("u1")
    state = _state_of(c.post("/auth/kakao/link").json()["url"])
    assert _callback(c, "code-u1", state).headers["location"] == "/me?kakao=taken"
    assert c.get("/auth/me").json()["user"]["kakao_linked"] is False


def test_link_callback_must_be_the_member_who_started_it(env):
    c = env["client"]("u1")
    state = _state_of(c.post("/auth/kakao/link").json()["url"])
    c.cookies.set("session", env["auth"].create_session("u2"))  # 그 사이 다른 회원으로 바뀐 브라우저
    assert _callback(c, "code-u1", state).headers["location"] == "/me?kakao=expired"
    assert env["kakao"].linked_user_id("2002") is None


def test_link_needs_an_existing_member(env):
    with pytest.raises(sqlite3.IntegrityError):
        env["kakao"].link("nobody", KakaoProfile("9009", "없는회원"))


def test_unlink(env):
    c = env["client"]("u1")
    assert c.delete("/auth/kakao/link").status_code == 404
    env["kakao"].link("u1", KakaoProfile("2002", "유원카카오"))
    assert c.delete("/auth/kakao/link").json() == {"ok": True}
    assert c.get("/auth/me").json()["user"]["kakao_linked"] is False
    assert env["kakao"].linked_user_id("2002") is None


def test_kakao_only_member_cannot_unlink(env):
    code = env["client"]("u1").get("/auth/church/invite").json()["invite_code"]
    c = env["client"]()
    _callback(c, "code-new", _login(c))
    c.post("/auth/kakao/signup", json={"church": "", "invite_code": code, "nickname": "닉"})
    r = c.delete("/auth/kakao/link")
    assert r.status_code == 400
    assert env["kakao"].linked_user_id("1001") == "kakao_1001"


# ── 카카오 세션 유지 ─────────────────────────────────────────────────────────────

def _expires_at(path):
    with sqlite3.connect(path) as conn:
        return {row[0]: row[1] for row in conn.execute("SELECT login_method, expires_at FROM auth_sessions")}


def test_kakao_session_is_extended_when_the_app_opens(env):
    env["kakao"].link("u1", KakaoProfile("2002", "유원카카오"))
    c = env["client"]()
    _callback(c, "code-u1", _login(c))
    soon = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
    with sqlite3.connect(env["path"]) as conn:
        conn.execute("UPDATE auth_sessions SET expires_at = ? WHERE login_method = 'kakao'", (soon,))

    r = c.get("/auth/me")
    assert r.json()["user"]["login_method"] == "kakao"
    renewed = datetime.fromisoformat(_expires_at(env["path"])["kakao"])
    assert renewed > datetime.now(timezone.utc) + timedelta(days=29)
    cookie = r.headers.get("set-cookie", "")
    assert "session=" in cookie and "Max-Age=2592000" in cookie and "HttpOnly" in cookie


def test_password_session_is_not_extended(env):
    c = env["client"]("u1")
    before = _expires_at(env["path"])["password"]
    r = c.get("/auth/me")
    assert r.json()["user"]["login_method"] == "password"
    assert "set-cookie" not in r.headers
    assert _expires_at(env["path"])["password"] == before


def test_expired_kakao_session_is_not_revived(env):
    env["kakao"].link("u1", KakaoProfile("2002", "유원카카오"))
    c = env["client"]()
    _callback(c, "code-u1", _login(c))
    past = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
    with sqlite3.connect(env["path"]) as conn:
        conn.execute("UPDATE auth_sessions SET expires_at = ?", (past,))
    assert c.get("/auth/me").json()["mode"] == "guest"
    assert env["auth"].renew_session(c.cookies["session"]) is False


# ── 카카오 응답 해석 ─────────────────────────────────────────────────────────────

def test_parse_profile():
    body = {
        "id": 123,
        "kakao_account": {
            "profile": {"nickname": "  찬양팀  "},
            "email": "a@b.c", "is_email_valid": True, "is_email_verified": True,
        },
    }
    assert parse_profile(body) == KakaoProfile("123", "찬양팀", "a@b.c")
    body["kakao_account"]["is_email_verified"] = False
    assert parse_profile(body).email == ""
    assert parse_profile({"id": 5, "properties": {"nickname": "옛닉"}}) == KakaoProfile("5", "옛닉", "")
    assert parse_profile({"id": 6}).nickname == ""
    with pytest.raises(KakaoError):
        parse_profile({"kakao_account": {}})
