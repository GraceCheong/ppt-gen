"""카카오 로그인 — 카카오 OAuth(인가 코드) 호출, 회원 연동, 카카오 가입 대기.

흐름:
  1. /auth/kakao/login(로그인) · /auth/kakao/link(연동) → 카카오 동의 화면 (state는 쿠키로 확인)
  2. /auth/kakao/callback → 인가 코드로 토큰 → 카카오 회원번호·닉네임 (fetch_profile_for_code)
  3. 연동된 회원이 있으면 로그인, 없으면 가입 대기(kakao_pending_signups)를 만들고 웹의 카카오 가입 화면으로
카카오 토큰은 저장하지 않는다 — 로그인할 때 누구인지 확인하는 데만 쓴다.
"""
from __future__ import annotations

import hashlib
import re
import secrets
import sqlite3
import urllib.parse
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from server.app import config
from server.app.services import church_service
from server.app.services.db import history_db_path

AUTHORIZE_URL = "https://kauth.kakao.com/oauth/authorize"
TOKEN_URL = "https://kauth.kakao.com/oauth/token"
USER_ME_URL = "https://kapi.kakao.com/v2/user/me"
PENDING_SIGNUP_TTL_MINUTES = 30
_TIMEOUT = 10


class KakaoError(Exception):
    """카카오 API 호출 실패 (토큰 교환·회원 정보 조회)."""


@dataclass(frozen=True)
class KakaoProfile:
    kakao_id: str
    nickname: str = ""
    email: str = ""


def is_enabled() -> bool:
    return bool(config.KAKAO_REST_API_KEY)


def authorize_url(state: str, redirect_uri: str) -> str:
    query = urllib.parse.urlencode({
        "client_id": config.KAKAO_REST_API_KEY,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "state": state,
    })
    return f"{AUTHORIZE_URL}?{query}"


def fetch_profile_for_code(code: str, redirect_uri: str) -> KakaoProfile:
    """인가 코드 → 액세스 토큰 → 카카오 회원 정보. 실패하면 KakaoError."""
    import requests

    data = {
        "grant_type": "authorization_code",
        "client_id": config.KAKAO_REST_API_KEY,
        "redirect_uri": redirect_uri,
        "code": code,
    }
    if config.KAKAO_CLIENT_SECRET:
        data["client_secret"] = config.KAKAO_CLIENT_SECRET
    try:
        token_res = requests.post(TOKEN_URL, data=data, timeout=_TIMEOUT)
        if token_res.status_code != 200:
            raise KakaoError(f"토큰 교환 실패 ({token_res.status_code})")
        access_token = token_res.json().get("access_token")
        if not access_token:
            raise KakaoError("토큰 응답에 access_token이 없습니다")
        me_res = requests.get(USER_ME_URL, headers={"Authorization": f"Bearer {access_token}"}, timeout=_TIMEOUT)
        if me_res.status_code != 200:
            raise KakaoError(f"회원 정보 조회 실패 ({me_res.status_code})")
        return parse_profile(me_res.json())
    except requests.RequestException as e:
        raise KakaoError(f"카카오 서버에 연결하지 못했습니다: {type(e).__name__}") from e


def parse_profile(body: dict) -> KakaoProfile:
    """/v2/user/me 응답 → KakaoProfile. 닉네임·이메일은 사용자가 동의했을 때만 온다."""
    kakao_id = body.get("id")
    if kakao_id is None:
        raise KakaoError("회원 정보에 id가 없습니다")
    account = body.get("kakao_account") or {}
    profile = account.get("profile") or {}
    nickname = profile.get("nickname") or (body.get("properties") or {}).get("nickname") or ""
    email = ""
    if account.get("email") and account.get("is_email_valid") is True and account.get("is_email_verified") is True:
        email = str(account["email"])
    return KakaoProfile(kakao_id=str(kakao_id), nickname=str(nickname).strip()[:50], email=email.strip())


# ── 회원 연동 ────────────────────────────────────────────────────────────────

def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(history_db_path())
    conn.execute("PRAGMA foreign_keys = ON")  # 연동(user_kakao_links)은 있는 회원만 가리킨다
    return conn


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def linked_user_id(kakao_id: str) -> str | None:
    with _connect() as conn:
        row = conn.execute("SELECT user_id FROM user_kakao_links WHERE kakao_id = ?", (kakao_id,)).fetchone()
    return row[0] if row else None


def get_link(user_id: str) -> dict | None:
    with _connect() as conn:
        conn.row_factory = sqlite3.Row
        row = conn.execute(
            "SELECT kakao_id, kakao_nickname, linked_at, last_login_at FROM user_kakao_links WHERE user_id = ?",
            (user_id,),
        ).fetchone()
    return dict(row) if row else None


def link(user_id: str, profile: KakaoProfile) -> None:
    """회원에 카카오 계정을 연동한다. 이미 다른 회원에 연동된 카카오 계정이거나 회원에 다른 카카오가 있으면 IntegrityError."""
    with _connect() as conn:
        conn.execute(
            "INSERT INTO user_kakao_links (kakao_id, user_id, kakao_nickname, linked_at) VALUES (?, ?, ?, ?)",
            (profile.kakao_id, user_id, profile.nickname, _now()),
        )
        conn.commit()


def create_user(user_id: str, church: str, nickname: str, profile: KakaoProfile) -> None:
    """카카오로 가입 — 비밀번호 없는 회원(password_hash '')과 카카오 연동을 한 트랜잭션으로 만든다.

    비밀번호가 비어 있어 아이디·비밀번호 로그인은 늘 실패하고, 카카오로만 로그인한다.
    연동이 실패하면(이미 연동된 카카오 계정) 회원도 만들지 않는다 — IntegrityError.
    """
    now = _now()
    with _connect() as conn:
        # 교회가 없으면 초대 코드와 함께 등록 (church_service)
        church_service.ensure_church(conn, church, now)
        conn.execute(
            "INSERT INTO users (id, church, nickname, password_hash, email, created_at, updated_at) "
            "VALUES (?, ?, ?, '', ?, ?, ?)",
            (user_id, church, nickname, profile.email, now, now),
        )
        conn.execute(
            "INSERT INTO user_kakao_links (kakao_id, user_id, kakao_nickname, linked_at, last_login_at) "
            "VALUES (?, ?, ?, ?, ?)",
            (profile.kakao_id, user_id, profile.nickname, now, now),
        )
        conn.commit()


def unlink(user_id: str) -> bool:
    with _connect() as conn:
        cur = conn.execute("DELETE FROM user_kakao_links WHERE user_id = ?", (user_id,))
        conn.commit()
    return cur.rowcount > 0


def record_login(profile: KakaoProfile) -> None:
    """로그인할 때 카카오 닉네임(바뀌었을 수 있음)과 마지막 로그인 시각을 남긴다."""
    with _connect() as conn:
        conn.execute(
            "UPDATE user_kakao_links SET last_login_at = ?, kakao_nickname = CASE WHEN ? != '' THEN ? ELSE kakao_nickname END "
            "WHERE kakao_id = ?",
            (_now(), profile.nickname, profile.nickname, profile.kakao_id),
        )
        conn.commit()


# ── 카카오 가입 대기 ──────────────────────────────────────────────────────────

def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def create_pending_signup(profile: KakaoProfile) -> str:
    """가입 화면까지 들고 갈 카카오 정보를 저장하고 쿠키에 넣을 토큰(raw)을 돌려준다."""
    token = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    with _connect() as conn:
        conn.execute("DELETE FROM kakao_pending_signups WHERE expires_at < ?", (now.isoformat(),))
        conn.execute(
            "INSERT INTO kakao_pending_signups (token_hash, kakao_id, kakao_nickname, email, created_at, expires_at) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (_hash(token), profile.kakao_id, profile.nickname, profile.email, now.isoformat(),
             (now + timedelta(minutes=PENDING_SIGNUP_TTL_MINUTES)).isoformat()),
        )
        conn.commit()
    return token


def get_pending_signup(token: str | None) -> KakaoProfile | None:
    if not token:
        return None
    with _connect() as conn:
        row = conn.execute(
            "SELECT kakao_id, kakao_nickname, email FROM kakao_pending_signups WHERE token_hash = ? AND expires_at > ?",
            (_hash(token), _now()),
        ).fetchone()
    return KakaoProfile(kakao_id=row[0], nickname=row[1], email=row[2]) if row else None


def delete_pending_signup(token: str | None) -> None:
    if not token:
        return
    with _connect() as conn:
        conn.execute("DELETE FROM kakao_pending_signups WHERE token_hash = ?", (_hash(token),))
        conn.commit()


_ID_SAFE = re.compile(r"[^0-9A-Za-z]")


def new_user_id(kakao_id: str) -> str:
    """카카오로 가입한 회원의 아이디 — 'kakao_<회원번호>' (회원이나 새 교회 신청이 쓰는 아이디면 뒤에 숫자를 붙인다)."""
    from server.app.services.church_signup_service import user_id_taken

    base = f"kakao_{_ID_SAFE.sub('', kakao_id)[:20]}"
    candidate, n = base, 1
    while user_id_taken(candidate):
        n += 1
        candidate = f"{base}_{n}"
    return candidate
