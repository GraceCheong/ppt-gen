"""회원 관리에서 회원 삭제 (2026-12-30 사용자 요청 — "회원 삭제도 시킬 수 있도록 해줘").

회원 정보(계정·세션·카카오 연동·비밀번호 초기화 요청·싫어요 표)는 지우고, 교회가 함께 쓰는 자료는 남기되 적힌 아이디만 지운다."""
import os
import re
import sqlite3
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from fastapi.testclient import TestClient  # noqa: E402

from server.app.services.dislike_service import VideoMeta  # noqa: E402
from server.app.services.kakao_auth_service import KakaoProfile  # noqa: E402

NOW = "2026-12-01T00:00:00+00:00"
VIDEOS = {"d1": "dQw4w9WgXcQ", "d2": "9bZkp7q19f0"}


@pytest.fixture
def env(tmp_path, monkeypatch):
    import server.app.services.auth_service as auth_svc
    import server.app.services.db as db_mod
    import server.app.services.dislike_service as dislike_svc
    import server.app.services.kakao_auth_service as kakao_svc
    from server.app.api.rate_limit import limiter
    from server.app.main import create_app

    path = str(tmp_path / "members.db")
    for name, module in list(sys.modules.items()):  # 이름으로 import된 참조까지 — 어느 서비스도 다른 DB를 쓰지 않게
        if name.startswith("server.app.") and hasattr(module, "history_db_path"):
            monkeypatch.setattr(module, "history_db_path", lambda: path)
    # admin2·super2는 목록에만 있고 계정이 없다 (지웠거나 아직 가입 전)
    monkeypatch.setattr(auth_svc, "ADMIN_USERS", frozenset({"admin1", "admin2"}))
    monkeypatch.setattr(auth_svc, "SUPER_USERS", frozenset({"super1", "super2"}))
    monkeypatch.setattr(dislike_svc, "fetch_oembed", lambda video_id, timeout=4.0: VideoMeta("ok", title="제목", author="채널"))
    monkeypatch.setattr(limiter, "enabled", False)
    db_mod.init_history_db()
    for uid, church in {"u1": "A교회", "u2": "A교회", "admin1": "A교회", "super1": "A교회", "b1": "B교회"}.items():
        auth_svc.create_user(uid, church, f"{uid}-닉", "pw-123456", f"{uid}@example.com")
    kakao_svc.create_user("kakao_1001", "B교회", "카카오-닉", KakaoProfile("1001", "카카오"))
    app = create_app()

    class Env:
        db, auth, kakao, rate_limiter = path, auth_svc, kakao_svc, limiter

        @staticmethod
        def client(uid=None):
            c = TestClient(app)
            if uid:
                c.cookies.set("session", auth_svc.create_session(uid))
            return c

    return Env


def _all(path, sql, *args):
    with sqlite3.connect(path) as conn:
        return conn.execute(sql, args).fetchall()


def _run(path, sql, *args):
    with sqlite3.connect(path) as conn:
        conn.execute(sql, args)


def _insert(db, table, /, **values):
    """필요한 칸만 적고, 나머지 NOT NULL 칸은 빈 값으로 채운다."""
    with sqlite3.connect(db) as conn:
        for _, name, kind, notnull, default, pk in conn.execute(f"PRAGMA table_info({table})").fetchall():
            if notnull and default is None and name not in values and not (pk and kind == "INTEGER"):
                values[name] = 0 if kind == "INTEGER" else ""
        conn.execute(f"INSERT INTO {table} ({', '.join(values)}) VALUES ({', '.join('?' * len(values))})", tuple(values.values()))


def _dump(path):
    with sqlite3.connect(path) as conn:
        return list(conn.iterdump())


def _where(path, value):
    """값이 글자 그대로 적혀 있는 (표, 열) — 어느 표에 새로 생긴 열이라도 찾는다."""
    found = set()
    with sqlite3.connect(path) as conn:
        for (table,) in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall():
            for column in [row[1] for row in conn.execute(f'PRAGMA table_info("{table}")').fetchall()]:
                if conn.execute(f'SELECT 1 FROM "{table}" WHERE "{column}" = ? LIMIT 1', (value,)).fetchone():
                    found.add((table, column))
    return found


def _delete(env, uid, by="admin1"):
    return env.client(by).delete(f"/auth/admin/users/{uid}")


@pytest.fixture
def used(env):
    """u1이 서비스를 두루 쓴 뒤 — 아이디가 적히는 모든 곳에 u1이 있다."""
    path = env.db
    env.session = env.client("u1")
    env.auth.create_password_reset_request("u1")
    env.kakao.link("u1", KakaoProfile("2002", "유원"))
    for uid, key in (("u1", "d1"), ("u2", "d1"), ("u2", "d2")):  # d1은 u1, d2는 u2가 등록. 등록하면 싫어요도 1표
        r = env.client(uid).post("/api/dislikes", json={"url": f"https://youtu.be/{VIDEOS[key]}"})
        assert r.status_code in (200, 201), r.text
    ids = {row["video_id"]: row["id"] for row in env.client("u1").get("/api/dislikes").json()["items"]}
    env.songs = {key: ids[video] for key, video in VIDEOS.items()}
    env.client("u1").put(f"/api/dislikes/{env.songs['d2']}/vote")
    env.client("u2").delete(f"/api/dislikes/{env.songs['d2']}/vote")  # d2에는 u1의 표만 남는다
    env.client("u1").patch("/api/songs/tags", json={"title": "은혜", "add": ["경배"]})
    _insert(path, "song_aliases", alias_key="은혜송", song_key="은혜", alias_title="은혜송", created_by="u1", created_at=NOW)
    _insert(path, "sheet_folders", id="f1", name="폴더", path="/폴더", created_by="u1", deleted_by="u1", created_at=NOW, updated_at=NOW)
    _insert(path, "sheet_files", id="s1", display_title="은혜", uploaded_by="u1", uploaded_at=NOW, updated_at=NOW)
    _insert(path, "sheet_files", id="s2", display_title="다른 악보", uploaded_by="u2", deleted_by="u1", uploaded_at=NOW, updated_at=NOW)
    _insert(path, "sheet_file_deletions", file_id="s2", deleted_by="u1", deleted_at=NOW)
    r = env.client("u1").post("/api/history/weekly", json={
        "week_end_date": "2026-12-26", "sequence_entries": [{"title": "은혜", "sequence": "V-C"}]})
    assert r.status_code == 200, r.text
    return env


# ── 누가, 누구를 ───────────────────────────────────────────────────────────────

def test_only_admins_delete_members_and_never_an_admin_or_super(env):
    before = _all(env.db, "SELECT id FROM users ORDER BY id")
    assert _delete(env, "u1", by=None).status_code == 401
    assert _delete(env, "u1", by="u2").status_code == 403
    assert _delete(env, "u1", by="super1").status_code == 403  # 악보 드라이브의 슈퍼는 회원 관리 권한이 아니다
    assert _delete(env, "nobody").status_code == 404
    for protected in ("admin1", "super1", "admin2", "super2"):  # 본인(관리자) · 슈퍼 · 계정 없는 목록 아이디
        r = _delete(env, protected)
        assert r.status_code == 403 and "삭제할 수 없습니다" in r.json()["detail"], protected
    assert _all(env.db, "SELECT id FROM users ORDER BY id") == before

    users = env.client("admin1").get("/auth/admin/users").json()["users"]
    assert {u["id"]: u["can_delete"] for u in users} == {
        "admin1": False, "super1": False, "u1": True, "u2": True, "b1": True, "kakao_1001": True}


def test_delete_and_password_reset_are_limited_across_members(env, monkeypatch):
    """주소에 회원 아이디가 있어도 회원마다 따로 세지 않는다 — 여러 회원을 잇달아 지우거나 초기화하지 못하게."""
    env.rate_limiter.reset()
    monkeypatch.setattr(env.rate_limiter, "enabled", True)
    admin = env.client("admin1")
    assert [admin.delete(f"/auth/admin/users/nobody{i}").status_code for i in range(12)] == [404] * 10 + [429] * 2
    # 비밀번호 초기화는 따로 센다
    assert [admin.post(f"/auth/admin/users/nobody{i}/reset-password").status_code for i in range(12)] == [404] * 10 + [429] * 2
    env.rate_limiter.reset()


# ── 지우는 것과 남기는 것 ─────────────────────────────────────────────────────

def test_deleting_a_member_removes_the_account_and_every_trace_of_the_id(used):
    env, path = used, used.db
    assert env.session.get("/api/history/weekly").status_code == 200
    invite = env.client("u2").get("/auth/church/invite").json()
    kept = {t: _all(path, f"SELECT COUNT(*) FROM {t}")[0][0] for t in (
        "weekly_repertoire", "sheet_files", "sheet_folders", "sheet_file_deletions", "song_tags", "song_aliases",
        "disliked_songs", "churches", "songs", "lyrics_catalog", "song_usage_events")}
    assert len(_where(path, "u1")) >= 13  # 아이디가 적히는 곳을 빠짐없이 채웠다

    r = _delete(env, "u1")
    assert r.status_code == 200 and r.json() == {"ok": True}

    assert _where(path, "u1") == set()
    for gone in ("u1-닉", "u1@example.com", "2002"):  # 닉네임 · 이메일 · 카카오 회원번호
        assert _where(path, gone) == set(), gone
    assert env.session.get("/api/history/weekly").status_code == 401  # 열어 둔 화면은 로그인 화면으로 간다
    assert env.client().post("/auth/login", json={"id": "u1", "pw": "pw-123456"}).status_code == 401
    assert "u1" not in [u["id"] for u in env.client("admin1").get("/auth/admin/users").json()["users"]]
    assert _delete(env, "u1").status_code == 404

    # 교회 자료 · 다른 회원 · 초대 코드는 그대로
    assert kept == {t: _all(path, f"SELECT COUNT(*) FROM {t}")[0][0] for t in kept}
    assert env.client("u2").get("/auth/church/invite").json() == invite
    assert _all(path, "SELECT id, uploaded_by, deleted_by FROM sheet_files ORDER BY id") == [("s1", "", None), ("s2", "u2", "")]
    assert env.client("u2").get("/api/songs/tags", params={"title": "은혜"}).json()["tags"] == ["경배"]
    items = {i["id"]: i for i in env.client("u2").get("/api/dislikes").json()["items"]}
    assert {k: (items[v]["dislike_count"], items[v]["created_by_nickname"], items[v]["can_delete"]) for k, v in env.songs.items()} == {
        "d1": (1, "", False),       # u2의 표만 남고, 등록한 사람은 '알 수 없음'
        "d2": (0, "u2-닉", True)}   # 표가 0이 되어도 취소한 것과 같이 목록에 남는다
    assert env.client("admin1").delete(f"/api/dislikes/{env.songs['d1']}").status_code == 200  # 관리자는 지울 수 있다


def test_someone_who_signs_up_with_the_deleted_id_owns_nothing(used):
    env = used
    assert _delete(env, "u1").status_code == 200
    code = env.client("u2").get("/auth/church/invite").json()["invite_code"]
    newcomer = env.client()
    r = newcomer.post("/auth/signup", json={"church": "", "nickname": "새사람", "id": "u1", "pw": "pw-abcdef", "email": "n@example.com", "invite_code": code})
    assert r.status_code == 200 and r.json()["user"]["church"] == "A교회"

    d1 = next(i for i in newcomer.get("/api/dislikes").json()["items"] if i["id"] == env.songs["d1"])
    assert (d1["can_delete"], d1["disliked_by_me"], d1["created_by_nickname"]) == (False, False, "")
    assert newcomer.delete(f"/api/dislikes/{env.songs['d1']}").status_code == 403
    assert _all(env.db, "SELECT COUNT(*) FROM sheet_files WHERE uploaded_by = 'u1'") == [(0,)]
    assert env.session.get("/auth/me").json()["mode"] == "guest"  # 지운 회원이 쓰던 세션이 새 사람의 것이 되지 않는다


def test_a_login_that_finishes_after_the_delete_leaves_no_session(env):
    assert env.auth.delete_user("u1") is True
    token = env.auth.create_session("u1")  # 비밀번호를 확인하는 사이에 지워졌다
    env.auth.create_user("u1", "A교회", "새사람", "pw-abcdef")
    assert env.auth.get_session_user(token) is None


def test_deleting_the_last_member_keeps_the_church_and_its_records(env):
    path = env.db
    env.client("b1").post("/api/history/weekly", json={"week_end_date": "2026-12-26", "sequence_entries": [{"title": "은혜", "sequence": "V"}]})
    code = env.client("b1").get("/auth/church/invite").json()["invite_code"]
    assert _delete(env, "b1").status_code == 200 and _delete(env, "kakao_1001").status_code == 200
    assert _all(path, "SELECT COUNT(*) FROM users WHERE church = 'B교회'") == [(0,)]

    # 그 교회 초대 코드로 다시 가입하면 기록이 이어진다
    c = env.client()
    r = c.post("/auth/signup", json={"church": "", "nickname": "새사람", "id": "b2", "pw": "pw-123456", "email": "b2@example.com", "invite_code": code})
    assert r.status_code == 200 and r.json()["user"]["church"] == "B교회"
    assert [w["week_end_date"] for w in c.get("/api/history/weekly").json()["items"]] == ["2026-12-26"]


def test_a_deleted_kakao_member_can_sign_up_again_with_the_same_account(env):
    code = env.client("b1").get("/auth/church/invite").json()["invite_code"]
    assert _delete(env, "kakao_1001").status_code == 200
    assert env.kakao.linked_user_id("1001") is None
    c = env.client()
    c.cookies.set("kakao_signup", env.kakao.create_pending_signup(KakaoProfile("1001", "카카오")))
    r = c.post("/auth/kakao/signup", json={"church": "", "nickname": "다시", "invite_code": code})
    assert r.status_code == 200 and r.json()["user"]["id"] == "kakao_1001"
    assert c.get("/auth/me").json()["user"]["nickname"] == "다시"


# ── 트랜잭션 · 외래키 · 빠진 열 ────────────────────────────────────────────────

def test_nothing_changes_when_any_step_fails(used):
    _run(used.db, "CREATE TRIGGER boom BEFORE UPDATE ON song_aliases BEGIN SELECT RAISE(ABORT, '일부러 실패'); END")
    before = _dump(used.db)
    with pytest.raises(sqlite3.Error, match="일부러 실패"):
        used.auth.delete_user("u1")
    assert _dump(used.db) == before


@pytest.mark.parametrize("foreign_keys", ["ON", "OFF"])
def test_works_whether_foreign_keys_are_enforced_or_not(used, foreign_keys):
    with sqlite3.connect(used.db) as conn:
        conn.execute(f"PRAGMA foreign_keys = {foreign_keys}")
        used.auth.erase_member(conn, "u1")
    assert _where(used.db, "u1") == set()
    assert _all(used.db, "PRAGMA foreign_key_check") == []


def test_every_column_that_holds_a_member_id_is_erased(env):
    """새 표나 열에 회원 아이디를 적기 시작하면 auth_service의 목록에도 넣어야 한다 — 빠지면 지운 회원의 아이디가 남는다."""
    columns = set()
    with sqlite3.connect(env.db) as conn:
        for (table,) in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall():
            columns |= {(table, row[1]) for row in conn.execute(f'PRAGMA table_info("{table}")') if row[1] == "user_id" or row[1].endswith("_by")}
    waiting = {("church_signup_requests", "user_id")}  # 아직 회원이 아니다 — 승인·거절할 때 지운다
    assert columns - waiting == set(env.auth.MEMBER_ROWS) | set(env.auth.MEMBER_MARKS)


# ── 관리자·슈퍼 목록의 아이디 ─────────────────────────────────────────────────

def test_ids_on_the_admin_and_super_lists_cannot_be_taken(env):
    """권한을 아이디로만 정하므로, 목록에 있고 계정이 없는 아이디로 가입하면 누구나 관리자가 된다."""
    code = env.client("u1").get("/auth/church/invite").json()["invite_code"]
    for uid in ("admin2", "super2"):
        c = env.client()
        assert c.get("/auth/check-id", params={"id": uid}).json() == {"available": False}
        body = {"nickname": "누구", "id": uid, "pw": "pw-123456", "email": "x@example.com"}
        assert c.post("/auth/signup", json={**body, "church": "", "invite_code": code}).status_code == 409
        assert c.post("/auth/signup", json={**body, "church": "새교회"}).status_code == 409
        assert "session" not in c.cookies
    assert _all(env.db, "SELECT COUNT(*) FROM church_signup_requests") == [(0,)]
    assert _all(env.db, "SELECT COUNT(*) FROM users WHERE id IN ('admin2', 'super2')") == [(0,)]


def test_approving_a_request_whose_id_was_added_to_the_list_later_is_refused(env, monkeypatch):
    """신청한 뒤에 그 아이디를 관리자 목록에 넣었으면, 승인하는 순간 신청한 사람이 관리자가 된다."""
    r = env.client().post("/auth/signup", json={"church": "새교회", "nickname": "누구", "id": "later", "pw": "pw-123456", "email": "x@example.com"})
    assert r.status_code == 403  # 신청이 됐다
    monkeypatch.setattr(env.auth, "ADMIN_USERS", frozenset({"admin1", "later"}))
    admin = env.client("admin1")
    (req,) = admin.get("/auth/admin/church-requests").json()["requests"]
    r = admin.post(f"/auth/admin/church-requests/{req['id']}/approve")
    assert r.status_code == 409 and "관리자 목록" in r.json()["detail"]
    assert _all(env.db, "SELECT COUNT(*) FROM users WHERE id = 'later'") == [(0,)]
    assert _all(env.db, "SELECT COUNT(*) FROM churches WHERE name = '새교회'") == [(0,)]
    assert admin.delete(f"/auth/admin/church-requests/{req['id']}").status_code == 200  # 거절은 된다


def test_names_the_tools_leave_on_data_cannot_be_taken(env):
    """도구가 자료에 남기는 이름으로 가입한 회원을 지우면, 자동으로 단 표시까지 지워진다."""
    root = os.path.join(os.path.dirname(__file__), "..", "tools")
    with open(os.path.join(root, "song_db.py"), encoding="utf-8") as f:
        used = set(re.findall(r'"--by", default="([^"]+)"', f.read()))
    with open(os.path.join(root, "monthly_tags", "tag_songs.py"), encoding="utf-8") as f:
        used |= set(re.findall(r'^CREATED_BY = "([^"]+)"', f.read(), re.M))
    assert len(used) == 3 and used <= env.auth.TOOL_NAMES  # 도구의 이름을 바꾸면 목록도 같이
    for name in env.auth.TOOL_NAMES:
        assert env.client().get("/auth/check-id", params={"id": name}).json() == {"available": False}, name


def test_kakao_signup_avoids_an_id_on_the_admin_list(env, monkeypatch):
    monkeypatch.setattr(env.auth, "ADMIN_USERS", frozenset({"admin1", "kakao_7777"}))
    assert env.kakao.new_user_id("7777") == "kakao_7777_2"
