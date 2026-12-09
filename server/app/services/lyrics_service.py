"""가사 카탈로그 CRUD 서비스."""
from __future__ import annotations

import datetime
import sqlite3

from server.app.services.db import history_db_path


def split_display_title(display_title: str) -> tuple[str, str]:
    """'한국어 제목, English Title' → (korean, english).

    영어 파트가 없으면 (original, '') 반환.
    구분 기준: ', ' 이후 ASCII 알파벳이 2자 이상인 경우.
    """
    parts = display_title.split(", ", 1)
    if len(parts) == 2:
        eng = parts[1].strip()
        if sum(1 for c in eng if c.isalpha() and ord(c) < 128) >= 2:
            return parts[0].strip(), eng
    return display_title.strip(), ""


def normalize_lyrics_title(title: str) -> str:
    """검색/중복 확인용 정규화 키 — 한국어 파트만, 소문자."""
    korean, _ = split_display_title(title)
    return korean.lower()


def normalize_sequence(seq: str) -> str:
    """시퀀스 정규화: 대소문자·구분자 무관 → 각 토큰 첫 글자 대문자 + 대시 연결.
    'i-v-c-o' → 'I-V-C-O', 'i v c o' → 'I-V-C-O', 'v1 c v2' → 'V1-C-V2'
    """
    import re
    seq = seq.strip()
    if not seq:
        return seq
    tokens = [t for t in re.split(r"[-\s]+", seq) if t]
    return "-".join(t.capitalize() for t in tokens)


_CATALOG_COLUMNS = (
    "l.display_title, l.english_title, l.sequence, l.lyrics, l.source, l.updated_at_utc, "
    "l.song_key, s.display_title AS song_display_title"
)
_CATALOG_FROM = "lyrics_catalog l LEFT JOIN songs s ON s.song_key = l.song_key"


def _catalog_row_to_dict(row: sqlite3.Row) -> dict:
    """가사 항목. song_title은 곡 마스터(songs)의 제목 — 같은 곡의 표기가 달라도 하나로 보인다."""
    from server.app.services.song_service import lyrics_song_title

    song_display = row["song_display_title"]
    return {
        "title": row["display_title"],
        "english_title": row["english_title"],
        "sequence": row["sequence"],
        "lyrics": row["lyrics"],
        "source": row["source"],
        "updated_at_utc": row["updated_at_utc"],
        "song_key": row["song_key"],
        "song_title": lyrics_song_title(song_display) if song_display else row["display_title"],
    }


def search_lyrics_catalog(query: str, limit: int = 10) -> list[dict]:
    db_path = history_db_path()
    pattern = f"%{query.strip()}%"
    with sqlite3.connect(db_path) as conn:
        conn.row_factory = sqlite3.Row
        rows = conn.execute(
            f"""
            SELECT {_CATALOG_COLUMNS}
            FROM {_CATALOG_FROM}
            WHERE l.display_title LIKE ?
               OR l.title_key LIKE ?
               OR l.english_title LIKE ?
               OR s.display_title LIKE ?
            ORDER BY l.updated_at_utc DESC
            LIMIT ?
            """,
            (pattern, pattern.lower(), pattern, pattern, max(1, min(limit, 50))),
        ).fetchall()
    return [_catalog_row_to_dict(row) for row in rows]


def _tag_search_key(text: str) -> str:
    """태그 검색 키 — 태그와 같은 정규화(NFC, 앞의 '#' 떼기) 뒤 띄어쓰기를 없앤다 ('하나님나라' → '하나님 나라')."""
    from server.app.services.song_tag_service import normalize_tag

    return normalize_tag(text).replace(" ", "")


def search_songs(query: str, limit: int = 10) -> list[dict]:
    """웹 곡 검색 — 가사 DB와 곡 마스터(songs)에서 제목이나 태그로 찾는다. 가사·레파토리가 없는 곡(악보만 있는 곡 등)도 나온다.

    - 곡 하나에 결과 하나: 같은 곡의 가사 행이 여럿이면 가사가 있는 행 → 곡 자기 이름의 행 → 최근 행 순으로 고른다.
    - 제목: 띄어쓰기를 무시하고('주님의선하심' → '주님의 선하심'), 합친 곡의 옛 이름으로도 찾는다.
    - 태그: 검색어가 들어 있는 태그의 곡 — 띄어쓰기와 앞의 '#'은 무시한다('#하나님나라' → '하나님 나라').
      결과마다 검색어에 맞은 이 곡의 태그를 matched_tags로 준다 (없으면 빈 목록).
    - 순서: 제목이 검색어로 시작하는 곡 → 제목으로 찾은 나머지 → 태그로만 찾은 곡,
      각각 가사가 있는 곡(최근 순) → 가사가 없는 곡(이름 순).
    가사 DB에 없는 곡은 source='song', 가사·진행 순서는 빈 값으로 준다.
    """
    from server.app.services.song_service import lyrics_song_title, normalize_song_key

    text = query.strip()
    if not text:
        return []
    limit = max(1, min(limit, 50))
    pattern = f"%{text}%"
    key = normalize_song_key(text)
    key_pattern = f"%{key}%" if key else pattern
    tag_key = _tag_search_key(text)

    with sqlite3.connect(history_db_path()) as conn:
        conn.row_factory = sqlite3.Row
        tables = {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        alias_sql, alias_params = "", []
        if "song_aliases" in tables:
            alias_sql = " OR {col} IN (SELECT song_key FROM song_aliases WHERE alias_title LIKE ? OR alias_key LIKE ?)"
            alias_params = [pattern, key_pattern]
        catalog_rows = conn.execute(
            f"""
            SELECT {_CATALOG_COLUMNS}
            FROM {_CATALOG_FROM}
            WHERE l.display_title LIKE ? OR l.title_key LIKE ? OR l.english_title LIKE ?
               OR s.display_title LIKE ? OR l.song_key LIKE ?{alias_sql.format(col="l.song_key")}
            ORDER BY l.updated_at_utc DESC
            """,
            [pattern, pattern.lower(), pattern, pattern, key_pattern, *alias_params],
        ).fetchall()
        song_rows = conn.execute(
            f"""
            SELECT song_key, display_title, updated_at FROM songs
            WHERE (display_title LIKE ? OR song_key LIKE ?{alias_sql.format(col="song_key")})
              AND song_key NOT IN (SELECT song_key FROM lyrics_catalog WHERE song_key IS NOT NULL)
            ORDER BY display_title
            """,
            [pattern, key_pattern, *alias_params],
        ).fetchall()

        matched_tags: dict[str, list[str]] = {}
        tag_catalog_rows: list[sqlite3.Row] = []
        tag_song_rows: list[sqlite3.Row] = []
        if tag_key and "song_tags" in tables:
            tag_pattern = f"%{tag_key}%"
            for row in conn.execute(
                "SELECT song_key, tag FROM song_tags WHERE REPLACE(tag, ' ', '') LIKE ? ORDER BY rowid",
                (tag_pattern,),
            ):
                matched_tags.setdefault(row["song_key"], []).append(row["tag"])
            if matched_tags:
                tagged = "(SELECT song_key FROM song_tags WHERE REPLACE(tag, ' ', '') LIKE ?)"
                tag_catalog_rows = conn.execute(
                    f"""
                    SELECT {_CATALOG_COLUMNS}
                    FROM {_CATALOG_FROM}
                    WHERE l.song_key IN {tagged}
                    ORDER BY l.updated_at_utc DESC
                    """,
                    (tag_pattern,),
                ).fetchall()
                tag_song_rows = conn.execute(
                    f"""
                    SELECT song_key, display_title, updated_at FROM songs
                    WHERE song_key IN {tagged}
                      AND song_key NOT IN (SELECT song_key FROM lyrics_catalog WHERE song_key IS NOT NULL)
                    ORDER BY display_title
                    """,
                    (tag_pattern,),
                ).fetchall()

    results: list[dict] = []
    index_by_song: dict[str, int] = {}

    def add_catalog_row(row: sqlite3.Row) -> None:
        item = _catalog_row_to_dict(row)
        song = row["song_key"] or f"title:{row['display_title']}"
        if song in index_by_song:
            if _lyrics_preference(item) > _lyrics_preference(results[index_by_song[song]]):
                results[index_by_song[song]] = item
            return
        index_by_song[song] = len(results)
        results.append(item)

    def add_song_row(row: sqlite3.Row) -> None:
        index_by_song[row["song_key"]] = len(results)
        results.append({
            "title": row["display_title"],
            "english_title": "",
            "sequence": "",
            "lyrics": "",
            "source": "song",
            "updated_at_utc": row["updated_at"],
            "song_key": row["song_key"],
            "song_title": lyrics_song_title(row["display_title"]),
        })

    for row in catalog_rows:
        add_catalog_row(row)
    for row in song_rows:
        add_song_row(row)
    # 태그로만 찾은 곡을 뒤에 붙인다 — 제목으로 이미 찾은 곡은 그 결과(고른 가사 행)를 그대로 둔다
    by_title = set(index_by_song)
    for row in tag_catalog_rows:
        if row["song_key"] not in by_title:
            add_catalog_row(row)
    for row in tag_song_rows:
        if row["song_key"] not in by_title:
            add_song_row(row)
    tag_only = set(index_by_song) - by_title
    for item in results:
        item["matched_tags"] = matched_tags.get(item["song_key"] or "", [])

    def rank(item: dict) -> tuple[int, int]:
        if item["song_key"] in tag_only:
            tier = 2
        else:
            title = item["song_title"] or item["title"] or ""
            starts = bool(key) and normalize_song_key(title).startswith(key) or title.startswith(text)
            tier = 0 if starts else 1
        return (tier, 0 if (item["lyrics"] or "").strip() else 1)

    results.sort(key=rank)  # 안정 정렬 — 같은 순위 안에서는 최근 순 / 이름 순 그대로
    return results[:limit]


def list_recent_lyrics_catalog(limit: int = 50) -> list[dict]:
    db_path = history_db_path()
    with sqlite3.connect(db_path) as conn:
        conn.row_factory = sqlite3.Row
        rows = conn.execute(
            f"""
            SELECT {_CATALOG_COLUMNS}
            FROM {_CATALOG_FROM}
            ORDER BY l.updated_at_utc DESC
            LIMIT ?
            """,
            (max(1, min(limit, 200)),),
        ).fetchall()
    return [_catalog_row_to_dict(row) for row in rows]


def _lyrics_preference(item: dict) -> tuple[bool, bool]:
    """같은 곡의 가사 행 고르기 — 가사가 있는 행, 그중 곡 자기 이름의 행이 먼저.

    곡을 합치면 옛 이름으로 저장된 가사 행도 그 곡을 가리킨다. 옛 이름으로 받은 다른 곡의 가사일 수 있어
    곡 자기 이름의 가사가 있으면 그것을 쓴다.
    """
    from server.app.services.song_service import normalize_song_key

    own = bool(item["song_key"]) and normalize_song_key(item["title"]) == item["song_key"]
    return bool((item["lyrics"] or "").strip()), own


def _song_lyrics(conn: sqlite3.Connection, song_key: str) -> dict | None:
    rows = conn.execute(
        f"SELECT {_CATALOG_COLUMNS} FROM {_CATALOG_FROM} WHERE l.song_key = ? ORDER BY l.updated_at_utc DESC",
        (song_key,),
    ).fetchall()
    return max((_catalog_row_to_dict(row) for row in rows), key=_lyrics_preference, default=None)  # 동점이면 최근 행


def lookup_lyrics_by_title(title: str) -> dict | None:
    """한국어 제목 → 같은 곡(띄어쓰기 등 표기만 다른 제목) → 영어 제목 순으로 찾는다.

    합친 곡의 옛 이름이면 합친 곡의 가사를 준다 (옛 이름으로 저장된 행은 그 곡에 다른 가사가 없을 때만).
    """
    from server.app.services.song_service import normalize_song_key, song_key_for_title

    title_key = normalize_lyrics_title(title)
    db_path = history_db_path()
    with sqlite3.connect(db_path) as conn:
        conn.row_factory = sqlite3.Row
        song_key = song_key_for_title(conn, title)
        if song_key and song_key != normalize_song_key(title):  # 합친 곡의 옛 이름
            found = _song_lyrics(conn, song_key)
            if found is not None:
                return found
        row = conn.execute(
            f"SELECT {_CATALOG_COLUMNS} FROM {_CATALOG_FROM} WHERE l.title_key = ?",
            (title_key,),
        ).fetchone()
        if row is not None:
            return _catalog_row_to_dict(row)
        if song_key:
            found = _song_lyrics(conn, song_key)
            if found is not None:
                return found
        row = conn.execute(
            f"SELECT {_CATALOG_COLUMNS} FROM {_CATALOG_FROM} WHERE LOWER(l.english_title) = ?",
            (title.strip().lower(),),
        ).fetchone()
    return _catalog_row_to_dict(row) if row is not None else None


def upsert_lyrics_catalog(
    display_title: str,
    lyrics: str,
    source: str,
    sequence: str = "",
    english_title: str = "",
) -> None:
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()

    korean, extracted_eng = split_display_title(display_title)
    title_key = normalize_lyrics_title(korean)
    sequence = normalize_sequence(sequence)
    effective_english = english_title.strip() or extracted_eng

    from server.app.services.song_service import SOURCE_LYRICS, ensure_song

    db_path = history_db_path()
    with sqlite3.connect(db_path) as conn:
        song_key = ensure_song(conn, korean, SOURCE_LYRICS, now) or None
        conn.execute(
            """
            INSERT INTO lyrics_catalog (
                title_key, display_title, english_title, sequence, lyrics, source,
                created_at_utc, updated_at_utc, song_key
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(title_key) DO UPDATE SET
                display_title = excluded.display_title,
                song_key = excluded.song_key,
                english_title = CASE
                    WHEN excluded.english_title != '' THEN excluded.english_title
                    ELSE lyrics_catalog.english_title
                END,
                sequence = CASE
                    WHEN excluded.sequence != '' THEN excluded.sequence
                    ELSE lyrics_catalog.sequence
                END,
                lyrics = CASE WHEN excluded.lyrics != '' THEN excluded.lyrics ELSE lyrics_catalog.lyrics END,
                source = CASE
                    WHEN lyrics_catalog.source = 'manual' THEN 'manual'
                    ELSE excluded.source
                END,
                updated_at_utc = excluded.updated_at_utc
            """,
            (title_key, korean, effective_english, sequence, lyrics, source, now, now, song_key),
        )
        conn.commit()
