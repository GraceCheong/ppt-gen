"""비밀번호 찾기 메일 (2026-12-30, 메일을 켜기 전에 고친 것).

회원이 요청하면 관리자에게 승인 링크가 가고, 관리자가 승인하면 회원에게 임시 비밀번호가 간다. 요청은 로그인 없이 누를 수 있고,
승인 화면은 앱과 같은 주소에서 열린다."""
import asyncio
import logging
import os
import re
import smtplib
import sqlite3
import ssl
import sys
import threading
from datetime import datetime, timedelta, timezone

import httpx
import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from fastapi.testclient import TestClient  # noqa: E402

PASSWORD = "pw-123456"
ACCEPTED = "비밀번호 초기화 요청이 접수되었습니다. 관리자 승인 후 이메일로 안내드립니다."


class Mail:
    """메일 서버 대역 — smtplib.SMTP 자리에 들어가 받은 메일을 모은다."""

    def __init__(self):
        self.sent, self.contexts, self.refuse, self.while_sending = [], [], None, None

    def connect(self, host, port, timeout):
        return self

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def starttls(self, *, context=None):
        self.contexts.append(context)

    def login(self, user, password):
        pass

    def send_message(self, msg):
        if self.while_sending:
            self.while_sending()
        if self.refuse:
            raise self.refuse
        self.sent.append((msg["To"], msg["Subject"], msg.get_content()))

    def to(self, address):
        return [(subject, body) for to, subject, body in self.sent if to == address]


@pytest.fixture
def env(tmp_path, monkeypatch):
    import server.app.api.auth as auth_api
    import server.app.services.auth_service as auth
    import server.app.services.db as db
    import server.app.services.email_service as email_service
    from server.app.api.rate_limit import limiter
    from server.app.main import create_app

    path = str(tmp_path / "reset.db")
    for name, module in list(sys.modules.items()):  # 이름으로 import된 참조까지 — 어느 서비스도 다른 DB를 쓰지 않게
        if name.startswith("server.app.") and hasattr(module, "history_db_path"):
            monkeypatch.setattr(module, "history_db_path", lambda: path)
    box = Mail()
    monkeypatch.setattr(email_service.smtplib, "SMTP", box.connect)
    for name, value in {"SMTP_HOST": "mail.example.com", "SMTP_FROM": '"PO,RR" <no-reply@example.com>', "SMTP_USER": "resend",
                        "SMTP_PASSWORD": "key", "SMTP_USE_TLS": True}.items():
        monkeypatch.setattr(email_service, name, value)
    monkeypatch.setattr(auth_api, "PUBLIC_BASE_URL", "https://porr.example.com")
    monkeypatch.setattr(auth, "ADMIN_USERS", frozenset({"admin1"}))
    monkeypatch.setattr(limiter, "enabled", False)
    db.init_history_db()
    app = create_app()

    class Env:
        mail, service = box, auth

        @staticmethod
        def member(uid, nickname="닉네임", church="A교회", email=None):
            auth.create_user(uid, church, nickname, PASSWORD, f"{uid}@example.com" if email is None else email)

        @staticmethod
        def client(uid=None):
            c = TestClient(app)
            if uid:
                c.cookies.set("session", auth.create_session(uid))
            return c

        @staticmethod
        def ask(uid):
            return TestClient(app).post("/auth/password-reset/request", json={"id": uid})

        @staticmethod
        def links(address="admin1@example.com"):
            """관리자가 받은 메일의 승인 링크 — 메일에 적힌 주소 그대로에서 앱 주소만 뗀다."""
            found = [re.search(r"^https://porr\.example\.com(/auth/admin/password-reset/\S+)$", body, re.M) for _, body in box.to(address)]
            return [m.group(1) for m in found]

        @staticmethod
        def sql(query, *args):
            with sqlite3.connect(path) as conn:
                return conn.execute(query, args).fetchall()

        @staticmethod
        def later(**ago):
            """요청이 이만큼 전에 온 것으로 — 시계를 돌리는 대신 적힌 시각을 당긴다."""
            for token_hash, *times in Env.sql("SELECT token_hash, requested_at, expires_at FROM password_reset_requests"):
                moved = [(datetime.fromisoformat(t) - timedelta(**ago)).isoformat() for t in times]
                Env.sql("UPDATE password_reset_requests SET requested_at = ?, expires_at = ? WHERE token_hash = ?", *moved, token_hash)

        @staticmethod
        def can_login(uid, password):
            return TestClient(app).post("/auth/login", json={"id": uid, "pw": password}).status_code == 200

    Env.app, Env.limiter = app, limiter
    Env.member("admin1")
    Env.member("u1")
    return Env


def _text(response):
    """화면에 보이는 글 한 줄."""
    assert response.status_code == 200
    return re.search(r"<p>(.*?)</p>", response.text, re.S).group(1)


def _temp_password(env, uid="u1"):
    return re.search(r"^임시 비밀번호: (\S+)$", env.mail.to(f"{uid}@example.com")[-1][1], re.M).group(1)


# ── 요청 → 승인 → 로그인 ──────────────────────────────────────────────────────

def test_member_gets_a_password_that_works(env):
    member = env.client("u1")
    r = env.ask("u1")
    assert r.status_code == 200 and r.json()["message"] == ACCEPTED
    (subject, body), = env.mail.to("admin1@example.com")
    assert subject == "[PO,RR] 비밀번호 초기화 승인 요청 — 닉네임 (u1)" and body.startswith("A교회 닉네임님(u1)이 ")
    link, = env.links()

    page = env.client().get(link)
    assert "A교회 닉네임</b>님 (u1)" in page.text and f'action="{link}/approve"' in page.text and f'action="{link}/reject"' in page.text
    assert env.can_login("u1", PASSWORD) and member.get("/api/history/weekly").status_code == 200  # 열어 보기만 해서는 그대로

    done = env.client().post(link + "/approve")
    assert _text(done) == "승인되었습니다. 임시 비밀번호를 회원 이메일로 발송했습니다."
    temp = _temp_password(env)
    assert temp not in done.text  # 로그인 없이 열리는 화면이라 비밀번호는 보이지 않는다
    assert env.can_login("u1", temp) and not env.can_login("u1", PASSWORD)
    assert member.get("/auth/me").json()["user"] is None  # 예전에 로그인한 곳은 끊긴다


def test_reject_tells_the_member_and_keeps_the_password(env):
    env.ask("u1")
    link, = env.links()
    assert _text(env.client().post(link + "/reject")) == "요청을 거절했습니다. 회원에게 안내 메일을 발송했습니다."
    (subject, body), = env.mail.to("u1@example.com")
    assert "거절" in subject and body.startswith("닉네임님, ")
    assert env.can_login("u1", PASSWORD)
    # 거절한 요청은 다시 승인할 수 없고, 메일도 더 가지 않는다
    assert _text(env.client().post(link + "/approve")) == _text(env.client().get(link)) == "이미 거절한 요청입니다."
    assert len(env.mail.to("u1@example.com")) == 1 and env.can_login("u1", PASSWORD)


def test_unknown_member_and_member_without_email_send_nothing(env):
    env.member("noemail", email="")
    assert env.ask("nobody").status_code == 404 and env.ask("").status_code == 404
    r = env.ask("noemail")
    assert r.status_code == 400 and r.json()["detail"].startswith("이메일 미등록")
    assert env.mail.sent == [] and env.sql("SELECT * FROM password_reset_requests") == []


# ── 회원이 적은 글자 ──────────────────────────────────────────────────────────

def test_names_cannot_put_html_on_the_approval_page(env):
    env.member("evil", nickname="<script src=//x.example/a></script>", church='<img src=x onerror="alert(1)">')
    env.ask("evil")
    page = env.client("admin1").get(env.links()[0]).text
    assert "&lt;script src=//x.example/a&gt;&lt;/script&gt;" in page and "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;" in page
    assert "<script" not in page and "<img" not in page


def test_every_page_blocks_scripts_and_hides_the_token(env):
    env.ask("u1")
    link, = env.links()
    c = env.client()
    pages = [c.get(link), c.get("/auth/admin/password-reset/none"), c.post(link + "/approve"), c.get(link),
             c.post(link + "/approve"), c.post(link + "/reject"), c.post("/auth/admin/password-reset/none/reject")]
    for page in pages:
        assert page.status_code == 200 and page.headers["content-type"] == "text/html; charset=utf-8"
        policy = dict(part.strip().split(" ", 1) for part in page.headers["content-security-policy"].split(";"))
        assert policy == {"default-src": "'none'", "style-src": "'unsafe-inline'", "form-action": "'self'",
                          "base-uri": "'none'", "frame-ancestors": "'none'"}
        assert page.headers["referrer-policy"] == "no-referrer" and page.headers["cache-control"] == "no-store"


@pytest.mark.parametrize("newline", ["\n", "\r\n", "\x0b", "\x85", " "])
def test_line_breaks_in_names_stay_on_one_line(env, newline):
    env.member("nl", nickname=f"줄{newline}Bcc: x@example.com", church=f"B{newline}교회")
    assert env.ask("nl").status_code == 200
    (subject, body), = env.mail.to("admin1@example.com")
    assert subject == "[PO,RR] 비밀번호 초기화 승인 요청 — 줄 Bcc: x@example.com (nl)"
    assert body.splitlines()[0] == "B 교회 줄 Bcc: x@example.com님(nl)이 비밀번호 초기화를 요청했습니다."
    env.client().post(env.links()[0] + "/approve")
    assert env.mail.to("nl@example.com")[0][1].splitlines()[0].startswith("줄 Bcc: x@example.com님, ")


def test_line_breaks_in_a_subject_do_not_stop_the_mail(env):
    from server.app.services.email_service import send_email
    assert send_email("a@example.com", "첫 줄\nBcc: x@example.com", "본문") is True
    assert env.mail.to("a@example.com") == [("첫 줄 Bcc: x@example.com", "본문\n")]


# ── 메일 서버 ─────────────────────────────────────────────────────────────────

def test_the_mail_server_certificate_is_checked(env):
    env.ask("u1")
    context, = env.mail.contexts
    assert context.verify_mode == ssl.CERT_REQUIRED and context.check_hostname is True


def test_other_requests_are_answered_while_a_mail_is_being_sent(env):
    """서버는 이벤트 루프 하나로 돈다 — 메일을 그 위에서 보내면 다른 사람의 요청이 모두 기다린다."""
    sending, answered, waited = threading.Event(), threading.Event(), []

    def slow():
        sending.set()
        waited.append(answered.wait(5))  # 다른 요청이 답을 받으면 바로 끝난다. 막혀 있으면 5초 뒤 False

    env.mail.while_sending = slow

    async def main():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=env.app), base_url="http://t") as c:
            reset = asyncio.create_task(c.post("/auth/password-reset/request", json={"id": "u1"}))
            while not sending.is_set():
                await asyncio.sleep(0.01)
            health = await c.get("/api/health")
            answered.set()
            return health.status_code, (await reset).status_code

    assert asyncio.run(main()) == (200, 200) and waited == [True]


REFUSALS = [
    OSError("연결 안 됨"),
    smtplib.SMTPDataError(451, b"daily quota exceeded for u1@example.com"),
    smtplib.SMTPRecipientsRefused({"admin1@example.com": (550, b"no such user"), "u1@example.com": (550, b"no such user")}),
]


@pytest.mark.parametrize("error", REFUSALS, ids=lambda e: type(e).__name__)
def test_a_request_nobody_heard_of_is_not_accepted(env, caplog, error):
    env.mail.refuse = error
    r = env.ask("u1")
    assert r.status_code == 503 and r.json()["detail"] == "관리자에게 알리지 못했습니다. 관리자에게 직접 문의해 주세요."
    # 까닭은 로그에 남기고, 메일 주소·닉네임·아이디는 남기지 않는다
    logged = "\n".join(caplog.handler.format(rec) for rec in caplog.records if rec.levelno >= logging.WARNING)
    assert type(error).__name__ in logged and not re.search(r"@example\.com|닉네임|\bu1\b", logged)
    # 다시 되면 기다리지 않고 바로 알린다
    env.mail.refuse = None
    assert env.ask("u1").status_code == 200 and len(env.links()) == 1


def test_mail_switched_off_or_no_admin_address_is_not_accepted(env, monkeypatch):
    import server.app.services.email_service as email_service
    env.sql("UPDATE users SET email = '' WHERE id = 'admin1'")
    assert env.ask("u1").status_code == 503
    env.sql("UPDATE users SET email = 'admin1@example.com' WHERE id = 'admin1'")
    monkeypatch.setattr(email_service, "SMTP_HOST", None)
    assert env.ask("u1").status_code == 503
    assert env.sql("SELECT * FROM password_reset_requests") == []


def test_every_admin_is_told_and_one_is_enough(env, monkeypatch):
    monkeypatch.setattr(env.service, "ADMIN_USERS", frozenset({"admin1", "admin2"}))
    env.member("admin2")
    assert env.ask("u1").status_code == 200
    assert env.links("admin1@example.com") == env.links("admin2@example.com") and len(env.mail.sent) == 2
    # 한 명에게만 보내져도 접수한 것이다
    env.member("u2")
    failures = [OSError("연결 안 됨")]

    def first_one_fails():
        if failures:
            raise failures.pop()

    env.mail.while_sending = first_one_fails
    assert env.ask("u2").status_code == 200 and len(env.mail.sent) == 3


@pytest.mark.parametrize("error", REFUSALS, ids=lambda e: type(e).__name__)
def test_approval_changes_nothing_when_the_mail_cannot_be_sent(env, error):
    member = env.client("u1")
    env.ask("u1")
    link, = env.links()
    env.mail.refuse = error
    page = env.client().post(link + "/approve")
    assert _text(page) == ("메일을 보내지 못해 비밀번호를 바꾸지 않았습니다. "
                           "잠시 뒤 다시 승인하거나, 회원 관리에서 비밀번호를 초기화해 직접 알려 주세요.")
    assert env.can_login("u1", PASSWORD) and member.get("/auth/me").json()["user"]["id"] == "u1"
    # 메일이 다시 되면 같은 링크로 승인할 수 있다
    env.mail.refuse = None
    assert "승인</button>" in env.client().get(link).text
    assert _text(env.client().post(link + "/approve")).startswith("승인되었습니다.")
    assert env.can_login("u1", _temp_password(env))


def test_rejection_says_when_the_mail_was_not_sent(env):
    env.ask("u1")
    env.mail.refuse = OSError("연결 안 됨")
    assert _text(env.client().post(env.links()[0] + "/reject")) == "요청을 거절했습니다. 회원에게 안내 메일은 보내지 못했습니다."
    assert _text(env.client().get(env.links()[0])) == "이미 거절한 요청입니다."


def test_a_failed_goodbye_is_still_sent(env, monkeypatch):
    """메일 서버가 받았다고 답한 뒤에 연결이 어긋나도 보낸 것이다 — 아니면 메일의 임시 비밀번호가 맞지 않는다."""
    env.ask("u1")

    def goodbye(self, *exc):
        raise smtplib.SMTPResponseException(421, b"closing")

    monkeypatch.setattr(Mail, "__exit__", goodbye)
    assert _text(env.client().post(env.links()[0] + "/approve")).startswith("승인되었습니다.")
    assert env.can_login("u1", _temp_password(env))


# ── 두 번 누르기 · 여러 링크 ──────────────────────────────────────────────────

def test_approving_twice_sends_one_mail(env):
    """두 번 누르거나 결과 화면을 새로 고치면 승인이 또 온다. 고치기 전에는 '임시 비밀번호: None' 메일이 갔다."""
    env.ask("u1")
    link, = env.links()
    env.client().post(link + "/approve")
    temp = _temp_password(env)
    for again in (env.client().post(link + "/approve"), env.client().post(link + "/reject"), env.client().get(link)):
        assert _text(again) == "이미 승인한 요청입니다."
    assert len(env.mail.to("u1@example.com")) == 1 and env.can_login("u1", temp)


def test_approving_again_while_the_mail_is_being_sent(env):
    env.ask("u1")
    link, = env.links()
    second = []
    env.mail.while_sending = lambda: second or second.append(_text(env.client().post(link + "/approve")))
    assert _text(env.client().post(link + "/approve")).startswith("승인되었습니다.")
    assert second == ["이미 승인한 요청입니다."] and len(env.mail.to("u1@example.com")) == 1


@pytest.mark.parametrize("decision", ["approve", "reject"])
def test_deciding_closes_the_members_other_links(env, decision):
    """남은 메일의 링크로 또 승인하면 회원이 새로 정한 비밀번호가 다시 초기화된다."""
    env.member("u2")
    env.ask("u2")
    env.ask("u1")
    env.later(hours=2)
    env.ask("u1")
    other, first, second = env.links()
    env.client().post(f"{second}/{decision}")
    closed = {"approve": "이미 승인한 요청입니다.", "reject": "이미 거절한 요청입니다."}[decision]
    assert _text(env.client().get(first)) == _text(env.client().post(first + "/approve")) == closed
    assert len(env.mail.to("u1@example.com")) == 1
    assert "승인</button>" in env.client().get(other).text  # 다른 회원의 요청은 그대로


def test_a_failed_approval_reopens_only_what_it_closed(env):
    env.ask("u1")
    env.later(hours=2)
    env.sql("UPDATE password_reset_requests SET status = 'rejected', decided_at = '2026-12-01T00:00:00+00:00'")
    env.ask("u1")
    env.later(hours=2)
    env.ask("u1")
    old, first, second = env.links()
    env.mail.refuse = OSError("연결 안 됨")
    env.client().post(second + "/approve")
    assert all("승인</button>" in env.client().get(link).text for link in (first, second))
    assert _text(env.client().get(old)) == "이미 거절한 요청입니다."


def test_expired_and_unknown_links_do_nothing(env):
    env.ask("u1")
    link, = env.links()
    env.later(hours=49)
    for page in (env.client().get(link), env.client().post(link + "/approve"), env.client().post(link + "/reject")):
        assert _text(page) == "기한이 지난 요청입니다."
    for page in (env.client().get(link + "x"), env.client().post(link + "x/approve"), env.client().post(link + "x/reject")):
        assert _text(page) == "없는 요청입니다."
    assert env.mail.to("u1@example.com") == [] and env.can_login("u1", PASSWORD)


# ── 메일 수 ───────────────────────────────────────────────────────────────────

def test_the_same_member_is_announced_once_an_hour(env):
    env.member("u2")
    assert {(r.status_code, r.json()["message"]) for r in (env.ask("u1") for _ in range(6))} == {(200, ACCEPTED)}
    assert len(env.mail.sent) == 1 and env.sql("SELECT COUNT(*) FROM password_reset_requests") == [(1,)]
    env.ask("u2")
    assert len(env.mail.sent) == 2  # 회원마다 따로 센다
    env.later(minutes=59)
    env.ask("u1")
    assert len(env.mail.sent) == 2
    env.later(minutes=2)
    env.ask("u1")
    assert len(env.mail.sent) == 3


def test_a_decided_request_does_not_hold_back_the_next(env):
    env.ask("u1")
    env.client().post(env.links()[0] + "/reject")
    env.ask("u1")
    assert len(env.links()) == 2


def test_thirty_requests_a_day_for_the_whole_server(env):
    for i in range(31):
        env.member(f"m{i}")
    # 없는 아이디와 다시 누른 것은 하루 한도에 들지 않는다 — 누구나 남의 한도를 다 쓸 수 있으면 안 된다
    assert [env.ask(f"nobody{i}").status_code for i in range(40)] == [404] * 40
    assert [env.ask("m0").status_code for _ in range(40)] == [200] * 40
    assert [env.ask(f"m{i}").status_code for i in range(1, 30)] == [200] * 29 and len(env.mail.sent) == 30

    r = env.ask("m30")
    assert r.status_code == 429 and r.json()["detail"] == "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요."
    assert env.ask("m0").json()["message"] == ACCEPTED  # 이미 알린 회원에게는 같은 안내
    assert len(env.mail.sent) == 30
    env.client().post(env.links()[0] + "/reject")  # 처리해도 오늘 보낸 수는 그대로
    assert env.ask("m30").status_code == 429
    env.later(hours=24)
    assert env.ask("m30").status_code == 200


def test_one_address_can_ask_five_times_a_minute(env, monkeypatch):
    env.limiter.reset()
    monkeypatch.setattr(env.limiter, "enabled", True)
    assert [env.ask("nobody").status_code for _ in range(6)] == [404] * 5 + [429]
    env.limiter.reset()
