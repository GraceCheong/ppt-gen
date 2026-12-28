"""교회 초대 코드 — 이미 있는 교회에 가입하려면 그 교회 회원에게 받은 코드가 필요하다.

- 코드는 8자리(헷갈리는 0·O·1·I 없이), 화면에는 'ABCD-EFGH'로 보인다. 입력은 대소문자·띄어쓰기·'-'를 가리지 않는다.
- 새 교회는 만들 때 코드가 생긴다. 회원은 내 정보에서 코드를 보거나 새로 만든다 — 새로 만들면 예전 코드로는 가입할 수 없다.
- 이미 가입한 회원은 그대로다. 코드는 가입할 때만 본다.
- 가입 화면에는 교회 목록이 없다 — 코드만 받아 그 코드의 교회로 가입한다 (church_for_code, 2026-12-28 사용자가 정함).
- '새 교회'에 적은 이름이 이미 있는 교회와 띄어쓰기만 달라도('우리 교회' ↔ '우리교회') 이미 있는 교회다 (churches_named, 2026-12-28).
  보이지 않는 글자(zero-width space 같은 서식 문자, 한글 채움 문자 'ㅤ', 점자 빈칸)만 다른 이름도 같다 (name_key).

2026-12-27 전에는 가입 화면에서 교회를 고르기만 하면 그 교회 이력을 보고 고치고 지울 수 있었다.
"""
from __future__ import annotations

import hmac
import re
import secrets
import sqlite3
import unicodedata
from datetime import datetime, timezone

from server.app.services import db as _db  # 부를 때마다 _db.history_db_path() — 테스트가 db 모듈만 바꿔도 따라가게

ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
CODE_LEN = 8
_TRIES = 10  # 다른 교회 코드와 겹치면 다시 만든다 (32^8 ≈ 1조 가지라 사실상 한 번에 된다)


def new_code() -> str:
    return "".join(secrets.choice(ALPHABET) for _ in range(CODE_LEN))


def normalize_code(code: str | None) -> str:
    return re.sub(r"[\s\-]", "", str(code or "")).upper()


def format_code(code: str) -> str:
    return f"{code[:4]}-{code[4:]}" if len(code) == CODE_LEN else code


# ── 연결을 받는 함수 (마이그레이션 · 회원 만들기와 같은 트랜잭션에서) ─────────────────

def _set_new_code(conn: sqlite3.Connection, name: str) -> str:
    for _ in range(_TRIES):
        code = new_code()
        try:
            conn.execute("UPDATE churches SET invite_code = ? WHERE name = ?", (code, name))
            return code
        except sqlite3.IntegrityError:
            continue
    raise RuntimeError("초대 코드를 만들지 못했습니다.")


def assign_missing_code(conn: sqlite3.Connection, name: str) -> None:
    """코드가 없는 교회에 코드를 만든다. 커밋은 부르는 쪽이 한다."""
    row = conn.execute("SELECT invite_code FROM churches WHERE name = ?", (name,)).fetchone()
    if row is not None and not row[0]:
        _set_new_code(conn, name)


def ensure_church(conn: sqlite3.Connection, name: str, now: str | None = None) -> None:
    """교회가 없으면 초대 코드와 함께 등록한다 (있으면 그대로 두고, 코드가 없을 때만 만든다). 커밋은 부르는 쪽이 한다."""
    now = now or datetime.now(timezone.utc).isoformat()
    for _ in range(_TRIES):
        try:
            conn.execute(
                "INSERT INTO churches (name, created_at, invite_code) VALUES (?, ?, ?) "
                "ON CONFLICT(name) DO NOTHING",
                (name, now, new_code()),
            )
            break
        except sqlite3.IntegrityError:  # 코드가 다른 교회와 겹침
            continue
    assign_missing_code(conn, name)


# ── API에서 쓰는 함수 ─────────────────────────────────────────────────────────

# 이름 사이에 넣어도 빈칸처럼 보이는 글자 — 한글 채움 문자 U+3164(호환 자모)·U+FFA0(반각)·U+115F·U+1160(초성·중성 채움)과
# 점자 빈칸 U+2800 (띄어쓰기가 아니라서 \s에 걸리지 않는다)
_BLANK_LOOKING = frozenset("\u3164\uffa0\u115f\u1160\u2800")


def _invisible(ch: str) -> bool:
    """보이지 않는 글자 — 서식 문자(유니코드 Cf: zero-width space U+200B, U+200D, U+2060, BOM U+FEFF …)와 빈칸처럼 보이는 글자."""
    return ch in _BLANK_LOOKING or unicodedata.category(ch) == "Cf"


def visible_name(name: str | None) -> str:
    """보이지 않는 글자를 뺀 교회 이름 (NFC, 앞뒤 공백 없이, 사이 띄어쓰기는 그대로).

    새 교회 신청에 이 이름을 저장한다 — 관리자가 보는 이름이 실제 이름이 되게 (2026-12-28 기획/QA).
    """
    return "".join(ch for ch in unicodedata.normalize("NFC", name or "") if not _invisible(ch)).strip()


def name_key(name: str | None) -> str:
    """교회 이름 비교 키 — 띄어쓰기, 보이지 않는 글자, 유니코드 조합 차이는 무시한다 ('우리 교회' = '우리교회').

    띄어쓰기처럼 보이지 않으니 보이지 않는 글자(_invisible)만 다른 이름도 같은 교회다 (2026-12-28 기획/QA).
    보이지 않는 글자뿐인 이름은 '' — 이름이 없는 것과 같다 (auth.signup_church).
    """
    return re.sub(r"\s+", "", visible_name(name))


def churches_named(name: str) -> list[str]:
    """이 이름의 교회들 — 띄어쓰기만 다른 이름도 같은 교회로 본다. 이름이 꼭 같은 교회가 먼저, 없으면 빈 목록."""
    want = name_key(name)
    if not want:
        return []
    with sqlite3.connect(_db.history_db_path()) as conn:
        names = [row[0] for row in conn.execute("SELECT name FROM churches ORDER BY rowid")]
    same = [n for n in names if name_key(n) == want]
    return sorted(same, key=lambda n: n != name.strip())


def code_matches(name: str, code: str | None) -> bool:
    """name 교회의 초대 코드가 맞는지. 코드가 없는 교회에는 가입할 수 없다."""
    given = normalize_code(code)
    with sqlite3.connect(_db.history_db_path()) as conn:
        row = conn.execute("SELECT invite_code FROM churches WHERE name = ?", (name.strip(),)).fetchone()
    stored = row[0] if row and row[0] else ""
    return bool(stored and given) and hmac.compare_digest(stored.encode(), given.encode())


def church_for_code(code: str | None) -> str | None:
    """초대 코드의 교회 이름 — 맞는 교회가 없으면 None. 입력은 대소문자·띄어쓰기·'-'를 가리지 않는다."""
    given = normalize_code(code)
    if len(given) != CODE_LEN:
        return None
    with sqlite3.connect(_db.history_db_path()) as conn:
        row = conn.execute("SELECT name FROM churches WHERE invite_code = ?", (given,)).fetchone()
    return row[0] if row else None


def invite_code(name: str) -> str:
    """교회 초대 코드 ('ABCD-EFGH'). 교회나 코드가 없으면 만든다."""
    with sqlite3.connect(_db.history_db_path()) as conn:
        ensure_church(conn, name.strip())
        conn.commit()
        row = conn.execute("SELECT invite_code FROM churches WHERE name = ?", (name.strip(),)).fetchone()
    return format_code(row[0])


def rotate_invite_code(name: str) -> str:
    """초대 코드를 새로 만든다 — 예전 코드로는 더 가입할 수 없다. 새 코드('ABCD-EFGH')를 돌려준다."""
    with sqlite3.connect(_db.history_db_path()) as conn:
        ensure_church(conn, name.strip())
        code = _set_new_code(conn, name.strip())
        conn.commit()
    return format_code(code)
