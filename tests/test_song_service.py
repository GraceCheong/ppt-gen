"""곡(SONG) 마스터 테스트 — 악보 드라이브·레파토리 곡명으로 songs를 만들고 쓰기 경로에서 유지한다."""
import datetime
import json
import os
import sqlite3
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))


@pytest.fixture
def db(tmp_path, monkeypatch):
    """모든 서비스가 임시 DB·임시 악보 폴더를 쓰도록 바꾼다."""
    import server.app.config as cfg
    import server.app.services.db as db_mod
    import server.app.services.gdrive_sync as gdrive_sync
    import server.app.services.history_service as history_service
    import server.app.services.sheet_service as sheet_service

    path = str(tmp_path / "songs.db")
    sheet_dir = str(tmp_path / "sheet_drive" / "files")
    for mod in (db_mod, gdrive_sync, history_service, sheet_service):
        monkeypatch.setattr(mod, "history_db_path", lambda: path)
    monkeypatch.setattr(sheet_service, "SHEET_DRIVE_DIR", sheet_dir)
    monkeypatch.setattr(cfg, "SHEET_DRIVE_DIR", sheet_dir)
    db_mod.init_history_db()
    return path


def _songs(path: str) -> dict[str, tuple[str, str]]:
    with sqlite3.connect(path) as conn:
        return {k: (t, s) for k, t, s in conn.execute("SELECT song_key, display_title, source FROM songs")}


def _insert_week(conn, week_end: str, titles: list[str]) -> None:
    entries = json.dumps([{"title": t, "sequence": ""} for t in titles], ensure_ascii=False)
    conn.execute(
        "INSERT INTO weekly_repertoire (church, week_end_date, week_start_date, updated_at_utc, "
        "sequence_entries_json, lyrics_by_title_json) VALUES ('서울중앙', ?, ?, 'now', ?, '{}')",
        (week_end, week_end, entries),
    )


def _insert_sheet(conn, song_title_key: str, display_title: str, status: str = "active") -> None:
    conn.execute(
        """
        INSERT INTO sheet_files
            (id, song_title_key, display_title, normalized_title, key_root, key_mode,
             original_filename, stored_filename, storage_path, mime_type, extension,
             size_bytes, sha256, status, uploaded_by, uploaded_at, updated_at)
        VALUES (?, ?, ?, ?, '', '', 'f.png', 'f.png', '/x/f.png', 'image/png', 'png', 1, ?, ?, 'su', 'now', 'now')
        """,
        (display_title + status, song_title_key, display_title, song_title_key, display_title, status),
    )


# ── 키 규칙 ───────────────────────────────────────────────────────────────────

def test_tag_service_uses_the_song_master_key():
    from server.app.services import song_service, song_tag_service
    assert song_tag_service.normalize_song_key is song_service.normalize_song_key


@pytest.mark.parametrize("key, display, expected", [
    ("주님 말씀하시면", "주님 말씀하시면", "주님 말씀하시면"),
    ("주님 말씀하시면", "주님 말씀하시면 리드시트", "주님 말씀하시면"),  # 드라이브 악보 정보 꼬리 제거
    ("way maker", "Way Maker 2p", "Way Maker"),                          # 대소문자 유지
    ("없는 키", "전혀 다른 제목", "없는 키"),                              # 못 찾으면 키 그대로
])
def test_sheet_song_title(key, display, expected):
    from server.app.services.song_service import sheet_song_title
    assert sheet_song_title(key, display) == expected


# ── 백필 (서버 시작 시) ────────────────────────────────────────────────────────

def test_backfill_builds_songs_from_sheets_and_repertoire(db):
    import server.app.services.db as db_mod
    with sqlite3.connect(db) as conn:
        _insert_week(conn, "2026-11-28", ["주의 은혜라", "Way Maker"])
        _insert_week(conn, "2026-12-05", ["주의 은혜라, Your Grace"])  # 최근 표기
        _insert_sheet(conn, "way maker", "Way Maker")                  # 레파토리와 겹침
        _insert_sheet(conn, "주님 말씀하시면", "주님 말씀하시면 리드시트")
        _insert_sheet(conn, "지운 곡", "지운 곡", status="deleted")     # 삭제된 악보는 제외
        conn.commit()

    db_mod.init_history_db()

    assert _songs(db) == {
        "주의 은혜라": ("주의 은혜라, Your Grace", "repertoire"),
        "way maker": ("Way Maker", "repertoire"),
        "주님 말씀하시면": ("주님 말씀하시면", "sheet"),
    }


def test_backfill_is_idempotent_and_keeps_existing_titles(db):
    import server.app.services.db as db_mod
    with sqlite3.connect(db) as conn:
        _insert_week(conn, "2026-12-05", ["주의 은혜라"])
        conn.commit()
    db_mod.init_history_db()
    with sqlite3.connect(db) as conn:
        conn.execute("UPDATE songs SET display_title = '직접 고친 제목'")
        conn.commit()
    db_mod.init_history_db()
    assert _songs(db) == {"주의 은혜라": ("직접 고친 제목", "repertoire")}


def test_usage_events_are_rekeyed_to_song_key(db):
    import server.app.services.db as db_mod
    with sqlite3.connect(db) as conn:
        conn.execute(
            "INSERT INTO song_usage_events (church, week_end_date, song_key, title, used_date, created_at) "
            "VALUES ('서울중앙', '2026-12-05', '주의 은혜라, your grace', '주의 은혜라, Your Grace', '2026-12-05', 'now')"
        )
        conn.commit()
    db_mod.init_history_db()
    with sqlite3.connect(db) as conn:
        assert conn.execute("SELECT song_key FROM song_usage_events").fetchone()[0] == "주의 은혜라"


# ── 쓰기 경로 ─────────────────────────────────────────────────────────────────

def test_saving_history_registers_songs(db):
    from server.app.services.history_service import save_weekly_entry_manual
    save_weekly_entry_manual(datetime.date(2026, 12, 12), [("새 곡, New Song", ""), ("  ", "")])
    assert _songs(db) == {"새 곡": ("새 곡, New Song", "repertoire")}
    with sqlite3.connect(db) as conn:
        assert [r[0] for r in conn.execute("SELECT song_key FROM song_usage_events")] == ["새 곡"]


def test_uploading_and_renaming_a_sheet_registers_songs(db):
    from server.app.services.sheet_service import update_sheet_meta, upload_sheet
    sheet = upload_sheet(
        display_title="주님 말씀하시면", key_root="C", key_mode="major", page_number=1,
        page_count=1, folder_id=None, file_bytes=b"%PDF-1.4 test", original_filename="a.pdf",
        mime_type="application/pdf", uploaded_by="su",
    )
    update_sheet_meta(sheet["id"], display_title="주의 은혜라")
    assert set(_songs(db)) == {"주님 말씀하시면", "주의 은혜라"}
    assert {s for _, s in _songs(db).values()} == {"sheet"}


def test_drive_registered_sheet_registers_song(db, tmp_path):
    from server.app.services.gdrive_sync import _register_file_in_db
    path = tmp_path / "drive.png"
    path.write_bytes(b"png bytes")
    assert _register_file_in_db(str(path), "주님 말씀하시면 (C) 1p 리드시트.png", "image/png", "d1", None)
    assert _songs(db) == {"주님 말씀하시면": ("주님 말씀하시면", "sheet")}
