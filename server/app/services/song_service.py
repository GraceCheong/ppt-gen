"""곡(SONG) 마스터 — 전 교회 공용 곡 목록.

악보 드라이브(sheet_files)·레파토리(weekly_repertoire)·가사 DB(lyrics_catalog)에 등록된 곡명으로 채운다.
song_tags·sheet_files·lyrics_catalog·song_usage_events는 songs(song_key)로 곡을 가리키고,
곡 제목은 songs.display_title 하나만 쓴다. '이벤트'로 표시한 악보(행사용 악보 묶음)는 곡이 아니다.

song_key = normalize_song_key(title): NFC → 한국어 제목 파트 → 소문자, 띄어쓰기·밑줄은 뺀다.
'주의 은혜라, Your Grace'와 '주의  은혜라', '거룩 영원히'와 '거룩영원히'는 같은 곡이다.
이름이 다른 같은 곡('말씀하시면' → '주님 말씀하시면')은 merge_song()으로 합치고, 옛 이름은 song_aliases에 남는다.
"""
from __future__ import annotations

import datetime
import json
import re
import sqlite3
import unicodedata
from collections import defaultdict
from typing import Iterable, Optional

from server.app.services.lyrics_service import split_display_title

# songs.source — 곡이 처음 등록된 경로
SOURCE_REPERTOIRE = "repertoire"
SOURCE_SHEET = "sheet"
SOURCE_TAG = "tag"  # 악보·레파토리에 아직 없는 곡에 태그를 달 때 (예: 이번 주 새 곡)
SOURCE_LYRICS = "lyrics"

# 악보 이름 꼬리 — 악기·용도 표기(웹 악보 드라이브 화면과 같은 규칙)와 파일 이름의 '_C' 같은 조성 표기
_SHEET_INFO_RE = re.compile(r" (피아노|보컬|드럼|단선|Intro|반주용|피아노\+보컬|보컬\+피아노|피아노\+드럼).*$",
                            re.IGNORECASE)
_SHEET_KEY_SUFFIX_RE = re.compile(r"_[A-Ga-g][#b]?m?$")


def clean_title(title: str) -> str:
    """표시용 제목 — NFC, 연속 공백 1개로, 앞뒤 공백 제거."""
    text = unicodedata.normalize("NFC", str(title or ""))
    return re.sub(r"\s+", " ", text).strip()


def normalize_song_key(title: str) -> str:
    """곡 식별 키 — NFC → 한국어 제목 파트 → 소문자, 띄어쓰기·밑줄은 모두 뺀다.

    띄어쓰기만 다른 표기('거룩 영원히'/'거룩영원히')와 파일 이름식 밑줄('마음의_예배')을 같은 곡으로 본다.
    lyrics_catalog.title_key(한국어 파트 소문자)와 sheet_files.song_title_key(공백 정리 + 소문자)가
    서로 달라도 같은 곡으로 묶는 공통 키다.
    """
    korean, _ = split_display_title(clean_title(title))
    return re.sub(r"[\s_]+", "", korean).lower()


def _now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def resolve_song_key(conn: sqlite3.Connection, song_key: str) -> str:
    """합친 곡의 옛 이름 키(song_aliases)면 합친 곡의 키를, 아니면 그대로 반환한다.

    합친 곡이 songs에 없으면(지워진 뒤) 별칭은 쉬고 있다 — 그 곡이 다시 생기면 다시 따른다.
    """
    if not song_key:
        return song_key
    try:
        row = conn.execute(
            "SELECT a.song_key FROM song_aliases a JOIN songs s ON s.song_key = a.song_key "
            "WHERE a.alias_key = ?",
            (song_key,),
        ).fetchone()
    except sqlite3.OperationalError:  # 별칭 표가 아직 없는 DB (마이그레이션 전)
        return song_key
    return row[0] if row else song_key


def song_key_for_title(conn: sqlite3.Connection, title: str) -> str:
    """곡 제목 → 곡 키 (합친 곡의 옛 이름이면 합친 곡의 키). 제목이 비면 ''."""
    return resolve_song_key(conn, normalize_song_key(title))


def ensure_song(conn: sqlite3.Connection, title: str, source: str, now: str | None = None) -> str:
    """곡이 songs에 없으면 등록하고 song_key를 반환한다. 이미 있으면 건드리지 않는다.

    합친 곡의 옛 이름이면 새로 등록하지 않고 합친 곡의 키를 반환한다.
    호출한 쪽의 트랜잭션 안에서 실행된다 (커밋하지 않음). 제목이 비면 ''를 반환한다.
    """
    display_title = clean_title(title)
    song_key = normalize_song_key(display_title)
    if not song_key:
        return ""
    target = resolve_song_key(conn, song_key)
    if target != song_key:
        return target
    ts = now or _now_iso()
    conn.execute(
        "INSERT INTO songs (song_key, display_title, source, created_at, updated_at) "
        "VALUES (?, ?, ?, ?, ?) ON CONFLICT(song_key) DO NOTHING",
        (song_key, display_title, source, ts, ts),
    )
    return song_key


def sheet_song_title(song_title_key: str, display_title: str) -> str:
    """악보의 곡 제목 — 악보 이름(display_title)에서 곡 이름만 (대소문자 유지).

    드라이브에서 가져온 악보는 이름 뒤에 '리드시트'·'피아노' 같은 정보나 '_C' 같은 조성이 붙어 있고,
    파일 이름에서 온 제목은 띄어쓰기 대신 밑줄을 쓰기도 한다.
    """
    words = clean_title(display_title).split(" ")
    title = song_title_key
    for n in range(len(words), 0, -1):
        candidate = " ".join(words[:n])
        if candidate.lower() == song_title_key:
            title = candidate
            break
    title = _SHEET_KEY_SUFFIX_RE.sub("", _SHEET_INFO_RE.sub("", title))
    return clean_title(title.replace("_", " ")) or clean_title(display_title)


def lyrics_song_title(song_title: str) -> str:
    """가사 DB에 보여 줄 곡 제목 — 가사 DB는 한국어 제목과 영어 제목을 따로 두므로 한국어 파트만."""
    return split_display_title(clean_title(song_title))[0]


def backfill_songs(conn: sqlite3.Connection) -> int:
    """레파토리와 활성 악보의 곡명으로 songs를 채운다. 새로 등록한 곡 수를 반환한다.
    (가사 DB의 곡은 link_sheets_and_lyrics()가 song_key 열을 채우면서 등록한다.)

    이미 있는 곡은 건너뛰므로 여러 번 실행해도 안전하다 (서버 시작마다 빠진 곡을 메운다).
    """
    before = conn.execute("SELECT COUNT(*) FROM songs").fetchone()[0]
    now = _now_iso()
    # 레파토리는 최근 주부터 — 같은 곡이 여러 표기로 쓰였으면 가장 최근 표기가 곡 이름이 된다
    for (entries_json,) in conn.execute(
        "SELECT sequence_entries_json FROM weekly_repertoire ORDER BY week_end_date DESC"
    ).fetchall():
        try:
            entries = json.loads(entries_json or "[]")
        except ValueError:
            continue
        for entry in entries:
            if isinstance(entry, dict):
                ensure_song(conn, str(entry.get("title") or ""), SOURCE_REPERTOIRE, now)
    not_event = " AND is_event_only = 0" if _has_column(conn, "sheet_files", "is_event_only") else ""
    for song_title_key, display_title in conn.execute(
        f"SELECT song_title_key, display_title FROM sheet_files WHERE status = 'active'{not_event} "
        "ORDER BY uploaded_at"
    ).fetchall():
        ensure_song(conn, sheet_song_title(song_title_key, display_title), SOURCE_SHEET, now)
    return conn.execute("SELECT COUNT(*) FROM songs").fetchone()[0] - before


def _tables(conn: sqlite3.Connection) -> set[str]:
    return {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}


def _has_column(conn: sqlite3.Connection, table: str, column: str) -> bool:
    return any(r[1] == column for r in conn.execute(f"PRAGMA table_info({table})"))


def _has_song_key_column(conn: sqlite3.Connection, table: str) -> bool:
    return _has_column(conn, table, "song_key")


def _move_song_children(conn: sqlite3.Connection, old_key: str, new_key: str) -> None:
    """곡 하위 행(태그·사용 기록·악보·가사)과 별칭을 다른 곡 키로 옮긴다 — new_key 곡 행이 먼저 있어야 한다.

    태그는 (곡, 태그)가 겹칠 수 있어 복사한 뒤 지운다 (등록 순서 유지).
    """
    tables = _tables(conn)
    if "song_tags" in tables:
        conn.execute(
            "INSERT OR IGNORE INTO song_tags (song_key, tag, created_by, created_at) "
            "SELECT ?, tag, created_by, created_at FROM song_tags WHERE song_key = ? ORDER BY rowid",
            (new_key, old_key),
        )
        conn.execute("DELETE FROM song_tags WHERE song_key = ?", (old_key,))
    for table in ("song_usage_events", "sheet_files", "lyrics_catalog"):
        if table in tables and _has_song_key_column(conn, table):
            conn.execute(f"UPDATE {table} SET song_key = ? WHERE song_key = ?", (new_key, old_key))
    if "song_aliases" in tables:
        conn.execute("UPDATE song_aliases SET song_key = ? WHERE song_key = ?", (new_key, old_key))


def merge_duplicate_songs(conn: sqlite3.Connection) -> int:
    """키 규칙(normalize_song_key)으로 보면 같은 곡인 songs 행을 하나로 합친다. 없어진 행 수를 반환한다.

    키 규칙이 바뀐 뒤(예: 띄어쓰기 무시) 남은 옛 키, 표기만 다른 곡('거룩 영원히'/'거룩영원히')을 합친다.
    남길 제목: 레파토리에 많이 쓰인 표기 → 레파토리에서 온 표기 → 띄어쓰기가 많은 표기.
    태그·사용 기록·악보·가사 연결은 새 키로 옮긴다. 외래키 검사가 켜진 연결에서도 안전한 순서로 처리한다.
    """
    tables = _tables(conn)
    usage: dict[str, int] = {}
    if "song_usage_events" in tables:
        usage = dict(conn.execute("SELECT song_key, COUNT(*) FROM song_usage_events GROUP BY song_key"))

    groups: dict[str, list[tuple]] = defaultdict(list)
    for row in conn.execute("SELECT song_key, display_title, source, created_at, updated_at FROM songs"):
        groups[normalize_song_key(row[1]) or row[0]].append(row)

    removed = 0
    for new_key, rows in groups.items():
        if len(rows) == 1 and rows[0][0] == new_key:
            continue
        keep = max(rows, key=lambda r: (usage.get(r[0], 0), r[2] == SOURCE_REPERTOIRE,
                                        r[1].count(" "), len(r[1]), r[1]))
        created = min(r[3] for r in rows)
        updated = max(r[4] for r in rows)
        # 1) 새 키의 곡 행을 먼저 둔다 (자식 행이 가리킬 부모)
        conn.execute(
            "INSERT INTO songs (song_key, display_title, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?) "
            "ON CONFLICT(song_key) DO UPDATE SET display_title = excluded.display_title, "
            "source = excluded.source, created_at = excluded.created_at, updated_at = excluded.updated_at",
            (new_key, keep[1], keep[2], created, updated),
        )
        for old_key in (r[0] for r in rows if r[0] != new_key):
            _move_song_children(conn, old_key, new_key)  # 2) 자식 행·별칭을 새 키로
            conn.execute("DELETE FROM songs WHERE song_key = ?", (old_key,))  # 3) 옛 곡 행 삭제
            removed += 1
    return removed


def merge_song(
    conn: sqlite3.Connection, target_title: str, alias_title: str, created_by: str = "", now: str | None = None
) -> str:
    """이름이 다른 같은 곡을 합친다 — alias_title 곡의 악보·가사·태그·사용 기록을 target_title 곡으로 옮긴다.

    옛 이름은 song_aliases에 남겨, 서버를 다시 시작하거나 옛 이름으로 악보·가사·이력이 새로 들어와도
    target 곡을 가리키게 한다. 곡 이름은 target 곡의 이름 그대로다. 합친 곡의 키를 반환한다.
    호출한 쪽의 트랜잭션 안에서 실행된다 (커밋하지 않음).
    """
    target_key = song_key_for_title(conn, target_title)
    alias_key = normalize_song_key(alias_title)
    if not target_key or not alias_key:
        raise ValueError("곡 제목이 비어 있습니다.")
    if not conn.execute("SELECT 1 FROM songs WHERE song_key = ?", (target_key,)).fetchone():
        raise ValueError(f"합칠 곡이 곡 목록에 없습니다: {target_title}")
    if alias_key == target_key:
        return target_key
    _move_song_children(conn, alias_key, target_key)
    conn.execute(
        "INSERT INTO song_aliases (alias_key, song_key, alias_title, created_by, created_at) VALUES (?, ?, ?, ?, ?) "
        "ON CONFLICT(alias_key) DO UPDATE SET song_key = excluded.song_key, alias_title = excluded.alias_title",
        (alias_key, target_key, clean_title(alias_title), created_by, now or _now_iso()),
    )
    conn.execute("DELETE FROM songs WHERE song_key = ?", (alias_key,))
    return target_key


def apply_song_aliases(conn: sqlite3.Connection) -> int:
    """합친 곡의 옛 이름 키로 남거나 다시 생긴 곡 행·하위 행을 합친 곡으로 옮긴다. 지운 곡 행 수를 반환한다.

    별칭을 모르는 예전 서버가 옛 이름으로 곡을 다시 만들었거나 사용 기록을 옛 키로 돌려놓았을 때를 바로잡는다.
    """
    removed = 0
    for alias_key, song_key in conn.execute(
        "SELECT a.alias_key, a.song_key FROM song_aliases a JOIN songs s ON s.song_key = a.song_key "
        "WHERE a.alias_key != a.song_key"
    ).fetchall():
        _move_song_children(conn, alias_key, song_key)
        removed += conn.execute("DELETE FROM songs WHERE song_key = ?", (alias_key,)).rowcount
    return removed


def link_sheets_and_lyrics(conn: sqlite3.Connection) -> None:
    """sheet_files·lyrics_catalog의 song_key를 채운다 (곡이 songs에 없으면 등록한다).

    삭제된 악보는 곡이 이미 있을 때만 연결한다. '이벤트' 악보(행사용 악보 묶음)는 곡에 연결하지 않는다.
    악보 이름에서 잘못 만들어졌던 곡('마음의 예배_C' 등)은 아무 데서도 가리키지 않게 되면 지운다.
    """
    now = _now_iso()
    event_col = "is_event_only" if _has_column(conn, "sheet_files", "is_event_only") else "0"
    for row_id, title_key, display_title, status, current, event_only in conn.execute(
        f"SELECT id, song_title_key, display_title, status, song_key, {event_col} FROM sheet_files"
    ).fetchall():
        title = sheet_song_title(title_key, display_title)
        if event_only:
            song_key = None
        elif status == "active":
            song_key = ensure_song(conn, title, SOURCE_SHEET, now) or None
        else:
            song_key = song_key_for_title(conn, title) or None
            if song_key and not conn.execute("SELECT 1 FROM songs WHERE song_key = ?", (song_key,)).fetchone():
                song_key = None
        if song_key != current:
            conn.execute("UPDATE sheet_files SET song_key = ? WHERE id = ?", (song_key, row_id))

    for title_key, display_title, current in conn.execute(
        "SELECT title_key, display_title, song_key FROM lyrics_catalog"
    ).fetchall():
        song_key = ensure_song(conn, display_title, SOURCE_LYRICS, now) or None
        if song_key != current:
            conn.execute("UPDATE lyrics_catalog SET song_key = ? WHERE title_key = ?", (song_key, title_key))

    remove_orphan_sheet_songs(conn)


def remove_orphan_sheet_songs(conn: sqlite3.Connection) -> int:
    """악보에서 온 곡 중 아무 데서도 가리키지 않는 곡을 지운다 (이름이 바뀐 악보, '이벤트'로 바뀐 악보). 지운 수."""
    referenced = ["SELECT song_key FROM sheet_files WHERE song_key IS NOT NULL",
                  "SELECT song_key FROM lyrics_catalog WHERE song_key IS NOT NULL"]
    tables = _tables(conn)
    if "song_usage_events" in tables:
        referenced.append("SELECT song_key FROM song_usage_events")
    if "song_tags" in tables:
        referenced.append("SELECT song_key FROM song_tags")
    return conn.execute(
        f"DELETE FROM songs WHERE source = ? AND song_key NOT IN ({' UNION '.join(referenced)})",
        (SOURCE_SHEET,),
    ).rowcount


def repertoire_titles(entries_json: str) -> list[str]:
    """weekly_repertoire.sequence_entries_json → 곡 제목 목록 (빈 제목 제외)."""
    try:
        entries = json.loads(entries_json or "[]")
    except ValueError:
        return []
    titles = []
    for entry in entries if isinstance(entries, list) else []:
        if isinstance(entry, dict):
            title = str(entry.get("title") or "").strip()
            if title:
                titles.append(title)
    return titles


def resync_usage_events(conn: sqlite3.Connection) -> int:
    """song_usage_events를 weekly_repertoire와 맞춘다 — 곡 목록이 다른 주만 다시 만든다. 고친 주 수를 반환한다.

    그래프가 이 표를 읽으므로, 이력 저장 API를 거치지 않고 바뀐 이력(스크립트·수동 수정)도 반영되게 한다.
    """
    expected: dict[tuple[str, str], list[str]] = {}
    for church, week, entries_json in conn.execute(
        "SELECT church, week_end_date, sequence_entries_json FROM weekly_repertoire"
    ).fetchall():
        expected[(church, week)] = repertoire_titles(entries_json)
    actual: dict[tuple[str, str], list[str]] = defaultdict(list)
    for church, week, title in conn.execute(
        "SELECT church, week_end_date, title FROM song_usage_events ORDER BY id"
    ).fetchall():
        actual[(church, week)].append(title)

    now = _now_iso()
    fixed = 0
    for church, week in sorted(set(expected) | set(actual), key=lambda k: (k[0] or "", k[1] or "")):
        titles = expected.get((church, week), [])
        if sorted(titles) == sorted(actual.get((church, week), [])):
            continue
        conn.execute("DELETE FROM song_usage_events WHERE church = ? AND week_end_date IS ?", (church, week))
        for title in titles:
            song_key = ensure_song(conn, title, SOURCE_REPERTOIRE, now) or title.lower()
            conn.execute(
                "INSERT INTO song_usage_events (church, week_end_date, song_key, title, used_date, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (church, week, song_key, title, week, now),
            )
        fixed += 1
    return fixed


def refresh_song_titles(conn: sqlite3.Connection, song_keys: Optional[Iterable[str]] = None) -> int:
    """곡 이름(songs.display_title)을 레파토리에서 가장 많이 쓴 표기로 맞춘다. 바꾼 곡 수를 반환한다.

    같은 곡을 여러 표기로 썼으면 많이 쓴 표기 → 띄어쓰기가 많은 표기('거룩 영원히') → 최근에 쓴 표기 순.
    레파토리에 없는 곡(악보·가사·태그만 있는 곡)은 그대로 둔다. song_keys를 주면 그 곡들만 본다.
    """
    sql = "SELECT song_key, title, COUNT(*), MAX(week_end_date) FROM song_usage_events"
    params: list[str] = []
    if song_keys is not None:
        params = list(dict.fromkeys(k for k in song_keys if k))
        if not params:
            return 0
        sql += f" WHERE song_key IN ({', '.join('?' * len(params))})"
    sql += " GROUP BY song_key, title"

    best: dict[str, tuple[tuple, str]] = {}
    for song_key, title, count, last_used in conn.execute(sql, params).fetchall():
        title = clean_title(title)
        if not title:
            continue
        score = (count, title.count(" "), last_used or "")
        if song_key not in best or score > best[song_key][0]:
            best[song_key] = (score, title)

    now = _now_iso()
    changed = 0
    for song_key, (_, title) in best.items():
        changed += conn.execute(
            "UPDATE songs SET display_title = ?, updated_at = ? WHERE song_key = ? AND display_title != ?",
            (title, now, song_key, title),
        ).rowcount
    return changed
