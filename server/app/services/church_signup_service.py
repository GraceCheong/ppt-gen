"""새 교회 가입 신청 — 관리자가 승인해야 교회와 회원이 생긴다 (2026-12-28 사용자가 정함).

사용자 말: "새로운 교회 가입은 관리자 승인을 통해서만 가입 가능하게 해줘"

- 초대 코드로 이미 있는 교회에 가입하는 것은 그대로 바로 된다 (auth.signup_church).
- 없는 교회 이름으로 가입하면(회원가입·카카오 가입) 회원 대신 신청(church_signup_requests)을 남긴다.
  신청은 회원이 아니라서 로그인할 수 없고 교회도 만들지 않는다.
- 관리자가 승인하면 교회(+초대 코드)·회원·카카오 연동을 한 트랜잭션으로 만들고 신청을 지운다. 거절하면 신청만 지운다.
- 신청 중인 아이디·교회 이름(띄어쓰기 무시)·카카오 계정은 다른 가입이 쓰지 못한다 — 같은 이름의 신청이 둘 생기지 않게.
- 메일은 보내지 않는다. 신청한 사람은 승인 뒤에 로그인하면 된다.
"""
from __future__ import annotations

import secrets
import sqlite3
from datetime import datetime, timezone

from server.app.services import auth_service, church_drive_service, church_service
from server.app.services import db as _db  # 부를 때마다 _db.history_db_path() — 테스트가 db 모듈만 바꿔도 따라가게


class RequestConflict(Exception):
    """신청을 저장하지 못함. reason: 'church' (같은 이름의 교회나 신청이 있다) · 'user_id' (쓰는 아이디) · 'kakao' (이 카카오 계정의 신청이 있다)."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


class ApprovalConflict(Exception):
    """승인할 수 없음 — 신청한 뒤에 같은 이름의 교회, 같은 아이디의 회원, 이 카카오 계정과 연동된 회원이 생겼다. 아무것도 바꾸지 않는다."""


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(_db.history_db_path())
    conn.execute("PRAGMA foreign_keys = ON")  # 승인 때 만드는 카카오 연동(user_kakao_links)은 회원을 가리킨다
    return conn


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _same_name(conn: sqlite3.Connection, table_sql: str, name: str) -> bool:
    want = church_service.name_key(name)
    return bool(want) and any(church_service.name_key(n) == want for (n,) in conn.execute(table_sql))


def _church_taken(conn: sqlite3.Connection, name: str) -> bool:
    """이 이름(띄어쓰기 무시)의 교회가 있거나 승인을 기다리는 신청이 있다."""
    return (_same_name(conn, "SELECT name FROM churches", name)
            or _same_name(conn, "SELECT church FROM church_signup_requests", name))


def _user_id_taken(conn: sqlite3.Connection, user_id: str) -> bool:
    return auth_service.is_reserved(user_id) or user_id in auth_service.TOOL_NAMES or conn.execute(
        "SELECT 1 FROM users WHERE id = ? UNION ALL SELECT 1 FROM church_signup_requests WHERE user_id = ? LIMIT 1",
        (user_id, user_id),
    ).fetchone() is not None


# ── 가입 화면에서 ────────────────────────────────────────────────────────────────

def pending_church_named(name: str) -> bool:
    """이 이름(띄어쓰기 무시)으로 승인을 기다리는 신청이 있는지 — 있으면 가입 화면에는 이미 있는 교회처럼 보인다."""
    with _connect() as conn:
        return _same_name(conn, "SELECT church FROM church_signup_requests", name)


def user_id_taken(user_id: str) -> bool:
    """새로 쓸 수 없는 아이디 — 회원이나 승인을 기다리는 신청이 쓰는 아이디, 관리자·슈퍼 목록의 아이디, 도구가 쓰는 이름
    (아이디 중복 확인 · 가입 · 카카오 아이디 만들기)."""
    with _connect() as conn:
        return _user_id_taken(conn, user_id)


def pending_for_kakao(kakao_id: str) -> bool:
    """이 카카오 계정의 신청이 승인을 기다리는지."""
    with _connect() as conn:
        return conn.execute(
            "SELECT 1 FROM church_signup_requests WHERE kakao_id = ?", (kakao_id,)
        ).fetchone() is not None


def create_request(
    church: str,
    user_id: str,
    nickname: str,
    email: str = "",
    password_hash: str = "",
    kakao_id: str | None = None,
    kakao_nickname: str = "",
    drive_url: str = "",
) -> str:
    """신청을 저장하고 id를 돌려준다. 아이디 가입은 password_hash(해시만, 평문은 받지 않는다), 카카오 가입은 kakao_id.

    확인과 저장을 한 트랜잭션에서 한다 — 같은 이름으로 동시에 신청해도 하나만 남는다. 겹치면 RequestConflict.
    교회 이름은 보이지 않는 글자를 빼고 저장한다 (church_service.visible_name — 관리자가 보는 이름이 실제 이름).
    """
    request_id = secrets.token_hex(8)
    conn = _connect()
    try:
        conn.execute("BEGIN IMMEDIATE")
        if kakao_id and conn.execute(
            "SELECT 1 FROM church_signup_requests WHERE kakao_id = ?", (kakao_id,)
        ).fetchone():
            raise RequestConflict("kakao")
        if _church_taken(conn, church):
            raise RequestConflict("church")
        if _user_id_taken(conn, user_id):
            raise RequestConflict("user_id")
        conn.execute(
            "INSERT INTO church_signup_requests "
            "(id, church, user_id, nickname, email, password_hash, kakao_id, kakao_nickname, created_at, drive_url) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (request_id, church_service.visible_name(church), user_id, nickname.strip(), email.strip(), password_hash,
             kakao_id or None, kakao_nickname, _now(), drive_url),
        )
        conn.commit()
    except BaseException:
        conn.rollback()
        raise
    finally:
        conn.close()
    return request_id


def password_matches(user_id: str, password: str) -> bool:
    """신청 중인 아이디·비밀번호가 맞는지 — 승인 전에 로그인하면 안내를 보여 주려고. 카카오 신청(비밀번호 없음)은 늘 False."""
    with _connect() as conn:
        row = conn.execute(
            "SELECT password_hash FROM church_signup_requests WHERE user_id = ?", (user_id,)
        ).fetchone()
    return bool(row and row[0]) and auth_service.verify_password(password, row[0])


# ── 관리자 ──────────────────────────────────────────────────────────────────────

def list_requests() -> list[dict]:
    """관리자 화면 — 오래된 신청부터. 비밀번호 해시는 빼고, 카카오 가입인지(method)만."""
    with _connect() as conn:
        conn.row_factory = sqlite3.Row
        rows = conn.execute(
            "SELECT id, church, user_id, nickname, email, kakao_id, kakao_nickname, created_at, drive_url "
            "FROM church_signup_requests ORDER BY created_at, rowid"
        ).fetchall()
    return [
        {
            "id": r["id"],
            "church": r["church"],
            "user_id": r["user_id"],
            "nickname": r["nickname"],
            "email": r["email"],
            "method": "kakao" if r["kakao_id"] else "password",
            "kakao_nickname": r["kakao_nickname"],
            "created_at": r["created_at"],
            "drive_url": r["drive_url"],
        }
        for r in rows
    ]


def approve(request_id: str) -> dict:
    """승인 — 교회(+초대 코드)·회원(신청 때 만든 비밀번호 해시 그대로)·카카오 연동을 만들고 신청을 지운다. 한 트랜잭션.

    없거나 이미 처리한 신청이면 LookupError. 그 사이 같은 이름(띄어쓰기 무시)의 교회, 같은 아이디의 회원,
    이 카카오 계정과 연동된 회원이 생겼거나 그 아이디가 관리자 목록에 들어갔으면 ApprovalConflict — 아무것도 바꾸지 않는다
    (관리자는 거절하면 된다).
    쓰기 잠금(BEGIN IMMEDIATE) 안에서 확인하고 만든다 — 두 번 빨리 눌러도 하나만 되고 나머지는 LookupError(404).
    확인을 지나친 UNIQUE·외래키 충돌도 500이 아니라 ApprovalConflict(409).
    """
    now = _now()
    conn = _connect()
    try:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute(
            "SELECT church, user_id, nickname, email, password_hash, kakao_id, kakao_nickname, drive_url "
            "FROM church_signup_requests WHERE id = ?",
            (request_id,),
        ).fetchone()
        if row is None:
            raise LookupError(request_id)
        church, user_id, nickname, email, password_hash, kakao_id, kakao_nickname, drive_url = row
        if _same_name(conn, "SELECT name FROM churches", church):
            raise ApprovalConflict("같은 이름의 교회가 이미 있습니다.")
        if conn.execute("SELECT 1 FROM users WHERE id = ?", (user_id,)).fetchone():
            raise ApprovalConflict("같은 아이디의 회원이 이미 있습니다.")
        if auth_service.is_reserved(user_id):  # 신청한 뒤에 목록에 넣었다 — 승인하면 신청한 사람이 관리자가 된다
            raise ApprovalConflict("관리자 목록에 있는 아이디라 승인할 수 없습니다.")
        if kakao_id and conn.execute(
            "SELECT 1 FROM user_kakao_links WHERE kakao_id = ?", (kakao_id,)
        ).fetchone():
            raise ApprovalConflict("이 카카오 계정은 이미 다른 회원과 연동되어 있습니다.")

        church_service.ensure_church(conn, church, now)
        conn.execute(
            "INSERT INTO users (id, church, nickname, password_hash, email, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            (user_id, church, nickname, password_hash, email, now, now),
        )
        if kakao_id:
            conn.execute(
                "INSERT INTO user_kakao_links (kakao_id, user_id, kakao_nickname, linked_at) VALUES (?, ?, ?, ?)",
                (kakao_id, user_id, kakao_nickname, now),
            )
        if drive_url:  # 가입 신청에 적은 드라이브 폴더 — 교회 승인이 드라이브 승인이다
            url, folder_id = church_drive_service.parse_folder_link(drive_url)
            if church_drive_service.folder_taken(folder_id, church):
                raise ApprovalConflict("신청에 적힌 드라이브 폴더를 다른 교회가 쓰고 있습니다.")
            conn.execute(
                "INSERT OR REPLACE INTO church_drives "
                "(church, folder_url, folder_id, status, requested_by, requested_at, decided_at) "
                "VALUES (?, ?, ?, 'approved', ?, ?, ?)",
                (church, url, folder_id, user_id, now, now),
            )
        conn.execute("DELETE FROM church_signup_requests WHERE id = ?", (request_id,))
        conn.commit()
    except sqlite3.IntegrityError as e:
        conn.rollback()
        raise ApprovalConflict("이미 있는 회원 정보와 겹쳐 승인할 수 없습니다.") from e
    except BaseException:
        conn.rollback()
        raise
    finally:
        conn.close()
    return {"id": user_id, "church": church, "nickname": nickname}


def reject(request_id: str) -> bool:
    """거절 — 신청을 지운다 (비밀번호 해시·이메일도 함께). 지웠으면 True."""
    with _connect() as conn:
        cur = conn.execute("DELETE FROM church_signup_requests WHERE id = ?", (request_id,))
        conn.commit()
    return cur.rowcount > 0
