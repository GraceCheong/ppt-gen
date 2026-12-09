"""곡별 태그 서비스 — 전 교회 공용.

lyrics_catalog·악보 드라이브처럼 곡 메타데이터는 교회 구분 없이 공유한다.
song_tags는 곡 마스터 songs의 하위 테이블이다 (song_key 외래키). 곡은 제목 문자열로 식별하며,
normalize_song_key()로 가사 DB 키와 악보 드라이브 키를 모두 수용한다.
악보·레파토리에 아직 없는 곡에 태그를 달면 그 곡을 songs에 먼저 등록한다 (source='tag').
"""
from __future__ import annotations

import datetime
import re
import sqlite3
import unicodedata
from contextlib import contextmanager
from typing import Iterator

# 모듈 참조로 호출해야 테스트에서 db.history_db_path 하나만 바꿔도 반영된다.
from server.app.services import db as _db
# normalize_song_key는 곡 마스터(songs)의 키 규칙 — 기존 호출부를 위해 이 모듈에서도 그대로 노출한다.
from server.app.services.song_service import SOURCE_TAG, ensure_song, song_key_for_title
from server.app.services.song_service import clean_title as _clean_title
from server.app.services.song_service import normalize_song_key  # noqa: F401

MAX_TAG_LEN = 20
MAX_TAGS_PER_SONG = 15
MAX_TITLE_LEN = 200
MAX_DELTA_ITEMS = 50


class TagValidationError(ValueError):
    """사용자 입력 오류 — API 레이어에서 400으로 변환한다."""


@contextmanager
def _connect() -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(_db.history_db_path())
    conn.execute("PRAGMA foreign_keys = ON")  # song_tags → songs 외래키 (부모 곡 없는 태그 거부)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def normalize_tag(raw: str) -> str:
    """태그 정규화 — NFC, 쉼표·연속 공백 → 공백 1개, 제어문자 제거, 앞쪽 '#' 제거."""
    text = unicodedata.normalize("NFC", str(raw or "")).replace(",", " ")
    text = re.sub(r"\s+", " ", text)
    text = "".join(ch for ch in text if ch.isprintable())
    return text.strip().lstrip("#").strip()


def _nocase(text: str) -> str:
    """SQLite COLLATE NOCASE와 같은 비교 키 (ASCII 대소문자만 무시)."""
    return "".join(ch.lower() if "A" <= ch <= "Z" else ch for ch in text)


# ── 태그로 곡 찾기 (곡 검색 · 악보 검색) ─────────────────────────────────────────
# 검색어 키(tag_search_key)가 들어 있는 태그의 곡 — 띄어쓰기 무시, ASCII 대소문자 무시(LIKE).
# 인자는 f"%{tag_search_key(검색어)}%" 하나.
TAGGED_SONGS_SQL = "(SELECT song_key FROM song_tags WHERE REPLACE(tag, ' ', '') LIKE ?)"


def tag_search_key(text: str) -> str:
    """태그 검색 키 — 태그와 같은 정규화(NFC, 앞의 '#' 떼기) 뒤 띄어쓰기를 없앤다 ('#하나님 나라' → '하나님나라')."""
    return normalize_tag(text).replace(" ", "")


def matching_tags(conn: sqlite3.Connection, key: str) -> dict[str, list[str]]:
    """검색 키가 들어 있는 태그 → {song_key: [태그, ...]} (등록 순). 키가 비었거나 song_tags가 없으면 빈 dict."""
    if not key or not _has_song_tags(conn):
        return {}
    found: dict[str, list[str]] = {}
    for song_key, tag in conn.execute(
        "SELECT song_key, tag FROM song_tags WHERE REPLACE(tag, ' ', '') LIKE ? ORDER BY rowid",
        (f"%{key}%",),
    ):
        found.setdefault(song_key, []).append(tag)
    return found


def tags_by_song(conn: sqlite3.Connection) -> dict[str, list[str]]:
    """모든 곡의 태그 → {song_key: [태그, ...]} (등록 순). 목록 화면용 — 태그 표는 작아서 한 번에 읽는다."""
    if not _has_song_tags(conn):
        return {}
    found: dict[str, list[str]] = {}
    for song_key, tag in conn.execute("SELECT song_key, tag FROM song_tags ORDER BY rowid"):
        found.setdefault(song_key, []).append(tag)
    return found


def _has_song_tags(conn: sqlite3.Connection) -> bool:
    return conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'song_tags'"
    ).fetchone() is not None


def _clean_tag_list(values: object, field: str) -> list[str]:
    if values is None:
        return []
    if not isinstance(values, (list, tuple)):
        raise TagValidationError(f"{field}는 배열이어야 합니다.")
    if len(values) > MAX_DELTA_ITEMS:
        raise TagValidationError(f"{field}는 한 번에 최대 {MAX_DELTA_ITEMS}개까지 보낼 수 있습니다.")
    seen: set[str] = set()
    result: list[str] = []
    for value in values:
        tag = normalize_tag(str(value) if value is not None else "")
        if not tag:
            continue
        if len(tag) > MAX_TAG_LEN:
            raise TagValidationError(f"태그는 {MAX_TAG_LEN}자 이하로 입력해 주세요: {tag[:MAX_TAG_LEN]}…")
        key = _nocase(tag)
        if key in seen:
            continue
        seen.add(key)
        result.append(tag)
    return result


def _tags_by_key(conn: sqlite3.Connection, song_key: str) -> list[str]:
    rows = conn.execute(
        "SELECT tag FROM song_tags WHERE song_key = ? ORDER BY rowid",
        (song_key,),
    ).fetchall()
    return [r[0] for r in rows]


def song_key_of(title: str) -> str:
    """곡 제목의 곡 키 — 합친 곡의 옛 이름이면 합친 곡의 키."""
    if not normalize_song_key(title):
        return ""
    with _connect() as conn:
        return song_key_for_title(conn, title)


def get_song_tags(title: str) -> list[str]:
    """곡 제목의 태그 목록 (등록 순). 합친 곡의 옛 이름으로 물어도 합친 곡의 태그를 준다."""
    if not normalize_song_key(title):
        return []
    with _connect() as conn:
        return _tags_by_key(conn, song_key_for_title(conn, title))


def list_all_tags(q: str = "", limit: int = 100) -> list[dict]:
    """전체 태그와 사용 곡 수 — 자동완성 추천용 (사용 많은 순)."""
    limit = max(1, min(int(limit), 200))
    query = normalize_tag(q)
    sql = "SELECT tag, COUNT(*) AS cnt FROM song_tags"
    params: list[object] = []
    if query:
        sql += " WHERE tag LIKE ? ESCAPE '\\'"
        escaped = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        params.append(f"%{escaped}%")
    sql += " GROUP BY tag ORDER BY cnt DESC, tag COLLATE NOCASE ASC LIMIT ?"
    params.append(limit)
    with _connect() as conn:
        rows = conn.execute(sql, params).fetchall()
    return [{"tag": tag, "count": cnt} for tag, cnt in rows]


def patch_song_tags(
    title: str,
    add: object = None,
    remove: object = None,
    user_id: str = "",
) -> list[str]:
    """태그를 증분 수정한다 (remove 먼저, 그다음 add). 결과 태그 목록을 반환한다.

    전체 교체(PUT) 대신 증분 방식을 쓰는 이유: 업로드 모달처럼 기존 태그를 아직 못 불러온
    화면에서 저장해도, 사용자가 보지 못한 태그가 지워지지 않는다. 동시 편집에도 안전하다.
    """
    display_title = _clean_title(title)
    if not display_title:
        raise TagValidationError("곡 제목(title)은 필수입니다.")
    if len(display_title) > MAX_TITLE_LEN:
        raise TagValidationError(f"곡 제목은 {MAX_TITLE_LEN}자 이하여야 합니다.")
    song_key = normalize_song_key(display_title)
    if not song_key:
        raise TagValidationError("곡 제목(title)은 필수입니다.")

    add_tags = _clean_tag_list(add, "add")
    remove_tags = _clean_tag_list(remove, "remove")
    now = _now_iso()

    with _connect() as conn:
        song_key = song_key_for_title(conn, display_title)  # 합친 곡의 옛 이름이면 합친 곡
        if add_tags:
            ensure_song(conn, display_title, SOURCE_TAG, now)  # 부모 곡 — 아래에서 실패하면 함께 롤백
        for tag in remove_tags:
            # tag 컬럼이 NOCASE라 대소문자 구분 없이 지워진다
            conn.execute("DELETE FROM song_tags WHERE song_key = ? AND tag = ?", (song_key, tag))
        for tag in add_tags:
            conn.execute(
                "INSERT OR IGNORE INTO song_tags (song_key, tag, created_by, created_at) "
                "VALUES (?, ?, ?, ?)",
                (song_key, tag, user_id or "", now),
            )
        count = conn.execute(
            "SELECT COUNT(*) FROM song_tags WHERE song_key = ?", (song_key,)
        ).fetchone()[0]
        if count > MAX_TAGS_PER_SONG:
            # _connect()가 예외를 받으면 롤백한다
            raise TagValidationError(f"태그는 곡당 최대 {MAX_TAGS_PER_SONG}개까지 등록할 수 있습니다.")
        if add_tags and song_key == normalize_song_key(display_title):
            # 태그로 처음 등록된 곡은 최근에 태그를 단 표기를 이름으로 쓴다.
            # 악보·레파토리에서 온 곡 이름, 합친 곡의 이름은 태그 편집으로 바꾸지 않는다.
            conn.execute(
                "UPDATE songs SET display_title = ?, updated_at = ? WHERE song_key = ? AND source = ?",
                (display_title, now, song_key, SOURCE_TAG),
            )
        return _tags_by_key(conn, song_key)
