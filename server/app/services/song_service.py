"""곡(SONG) 마스터 — 전 교회 공용 곡 목록.

악보 드라이브(sheet_files)와 레파토리(weekly_repertoire)에 등록된 곡명으로 채운다.
song_tags 같은 곡 하위 데이터는 songs(song_key)를 외래키로 참조한다.

song_key = normalize_song_key(title): NFC → 한국어 제목 파트 → 공백 정리 → 소문자.
'주의 은혜라, Your Grace'와 '주의  은혜라'는 같은 곡이다.
"""
from __future__ import annotations

import datetime
import json
import re
import sqlite3
import unicodedata

from server.app.services.lyrics_service import split_display_title

# songs.source — 곡이 처음 등록된 경로
SOURCE_REPERTOIRE = "repertoire"
SOURCE_SHEET = "sheet"
SOURCE_TAG = "tag"  # 악보·레파토리에 아직 없는 곡에 태그를 달 때 (예: 이번 주 새 곡)


def clean_title(title: str) -> str:
    """표시용 제목 — NFC, 연속 공백 1개로, 앞뒤 공백 제거."""
    text = unicodedata.normalize("NFC", str(title or ""))
    return re.sub(r"\s+", " ", text).strip()


def normalize_song_key(title: str) -> str:
    """곡 식별 키 — NFC → 한국어 제목 파트 → 공백 정리 → 소문자.

    lyrics_catalog.title_key(한국어 파트 소문자)와 sheet_files.song_title_key
    (NFC + 공백 정리 + 소문자)가 서로 달라도 같은 곡으로 묶기 위한 공통 키다.
    """
    korean, _ = split_display_title(clean_title(title))
    return re.sub(r"\s+", " ", korean).strip().lower()


def _now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def ensure_song(conn: sqlite3.Connection, title: str, source: str, now: str | None = None) -> str:
    """곡이 songs에 없으면 등록하고 song_key를 반환한다. 이미 있으면 건드리지 않는다.

    호출한 쪽의 트랜잭션 안에서 실행된다 (커밋하지 않음). 제목이 비면 ''를 반환한다.
    """
    display_title = clean_title(title)
    song_key = normalize_song_key(display_title)
    if not song_key:
        return ""
    ts = now or _now_iso()
    conn.execute(
        "INSERT INTO songs (song_key, display_title, source, created_at, updated_at) "
        "VALUES (?, ?, ?, ?, ?) ON CONFLICT(song_key) DO NOTHING",
        (song_key, display_title, source, ts, ts),
    )
    return song_key


def sheet_song_title(song_title_key: str, display_title: str) -> str:
    """악보의 곡 제목 — display_title 중 song_title_key와 같은 가장 긴 앞부분 (대소문자 유지).

    드라이브에서 가져온 악보는 display_title 뒤에 '리드시트' 같은 정보가 붙어 있다.
    """
    words = clean_title(display_title).split(" ")
    for n in range(len(words), 0, -1):
        candidate = " ".join(words[:n])
        if candidate.lower() == song_title_key:
            return candidate
    return song_title_key


def backfill_songs(conn: sqlite3.Connection) -> int:
    """레파토리와 활성 악보의 곡명으로 songs를 채운다. 새로 등록한 곡 수를 반환한다.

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
    for song_title_key, display_title in conn.execute(
        "SELECT song_title_key, display_title FROM sheet_files WHERE status = 'active' ORDER BY uploaded_at"
    ).fetchall():
        ensure_song(conn, sheet_song_title(song_title_key, display_title), SOURCE_SHEET, now)
    return conn.execute("SELECT COUNT(*) FROM songs").fetchone()[0] - before
