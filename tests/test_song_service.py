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
        "주의은혜라": ("주의 은혜라, Your Grace", "repertoire"),
        "waymaker": ("Way Maker", "repertoire"),
        "주님말씀하시면": ("주님 말씀하시면", "sheet"),
    }


def test_backfill_is_idempotent(db):
    import server.app.services.db as db_mod
    with sqlite3.connect(db) as conn:
        _insert_week(conn, "2026-12-05", ["주의 은혜라"])
        _insert_sheet(conn, "주님 말씀하시면", "주님 말씀하시면 리드시트")
        conn.commit()
    db_mod.init_history_db()
    first = _songs(db)
    db_mod.init_history_db()
    assert _songs(db) == first == {
        "주의은혜라": ("주의 은혜라", "repertoire"),
        "주님말씀하시면": ("주님 말씀하시면", "sheet"),
    }


def test_usage_events_are_rekeyed_to_song_key(db):
    import server.app.services.db as db_mod
    with sqlite3.connect(db) as conn:
        _insert_week(conn, "2026-12-05", ["주의 은혜라, Your Grace"])
        conn.execute(
            "INSERT INTO song_usage_events (church, week_end_date, song_key, title, used_date, created_at) "
            "VALUES ('서울중앙', '2026-12-05', '주의 은혜라, your grace', '주의 은혜라, Your Grace', '2026-12-05', 'now')"
        )
        conn.commit()
    db_mod.init_history_db()
    with sqlite3.connect(db) as conn:
        assert conn.execute("SELECT song_key FROM song_usage_events").fetchall() == [("주의은혜라",)]


# ── 쓰기 경로 ─────────────────────────────────────────────────────────────────

def test_saving_history_registers_songs(db):
    from server.app.services.history_service import save_weekly_entry_manual
    save_weekly_entry_manual(datetime.date(2026, 12, 12), [("새 곡, New Song", ""), ("  ", "")])
    assert _songs(db) == {"새곡": ("새 곡, New Song", "repertoire")}
    with sqlite3.connect(db) as conn:
        assert [r[0] for r in conn.execute("SELECT song_key FROM song_usage_events")] == ["새곡"]


def test_uploading_and_renaming_a_sheet_registers_songs(db):
    from server.app.services.sheet_service import update_sheet_meta, upload_sheet
    sheet = upload_sheet(
        display_title="주님 말씀하시면", key_root="C", key_mode="major", page_number=1,
        page_count=1, folder_id=None, file_bytes=b"%PDF-1.4 test", original_filename="a.pdf",
        mime_type="application/pdf", uploaded_by="su",
    )
    assert sheet["song_key"] == "주님말씀하시면"
    renamed = update_sheet_meta(sheet["id"], display_title="주의 은혜라 피아노")
    assert renamed["song_key"] == "주의은혜라"  # 악기 표기는 곡 이름에서 뺀다
    assert _songs(db) == {"주님말씀하시면": ("주님 말씀하시면", "sheet"), "주의은혜라": ("주의 은혜라", "sheet")}


def test_drive_registered_sheet_registers_song(db, tmp_path):
    from server.app.services.gdrive_sync import _register_file_in_db
    path = tmp_path / "drive.png"
    path.write_bytes(b"png bytes")
    assert _register_file_in_db(str(path), "주님 말씀하시면 (C) 1p 리드시트.png", "image/png", "d1", None)
    assert _songs(db) == {"주님말씀하시면": ("주님 말씀하시면", "sheet")}
    with sqlite3.connect(db) as conn:
        assert conn.execute("SELECT song_key FROM sheet_files").fetchall() == [("주님말씀하시면",)]


# ── 같은 곡 합치기·악보/가사 연결·사용 기록 동기화 ─────────────────────────────

@pytest.mark.parametrize("key, display, expected", [
    ("마음의 예배_c", "마음의 예배_C", "마음의 예배"),                          # 파일 이름의 조성 표기
    ("마음의_예배(찬양의_열기)_d", "마음의_예배(찬양의_열기)_D", "마음의 예배(찬양의 열기)"),  # 밑줄 = 띄어쓰기
    ("주와 같이 길 가는 것 반주용", "주와 같이 길 가는 것 반주용", "주와 같이 길 가는 것"),  # 용도 표기
    ("모든 상황 속에서 intro", "모든 상황 속에서 Intro", "모든 상황 속에서"),
    ("하나님의 열심", "하나님의 열심 보컬+피아노", "하나님의 열심"),
])
def test_sheet_song_title_strips_sheet_info(key, display, expected):
    from server.app.services.song_service import sheet_song_title
    assert sheet_song_title(key, display) == expected


def test_spacing_variants_become_one_song(db):
    """'거룩 영원히'(레파토리)와 '거룩영원히'(악보)는 한 곡 — 악보·태그·사용 기록이 모두 한 곡을 가리킨다."""
    import server.app.services.db as db_mod
    with sqlite3.connect(db) as conn:
        _insert_week(conn, "2026-12-05", ["거룩 영원히"])
        _insert_sheet(conn, "거룩영원히", "거룩영원히")
        _insert_sheet(conn, "거룩 영원히", "거룩 영원히")
        # 옛 키 규칙으로 남아 있던 곡과 태그
        conn.execute("INSERT INTO songs VALUES ('거룩 영원히', '거룩 영원히', 'tag', 'a', 'a')")
        conn.execute("INSERT INTO song_tags (song_key, tag, created_at) VALUES ('거룩 영원히', '경배', 'a')")
        conn.commit()
    db_mod.init_history_db()
    assert _songs(db) == {"거룩영원히": ("거룩 영원히", "repertoire")}
    with sqlite3.connect(db) as conn:
        assert {r[0] for r in conn.execute("SELECT song_key FROM sheet_files")} == {"거룩영원히"}
        assert conn.execute("SELECT song_key, tag FROM song_tags").fetchall() == [("거룩영원히", "경배")]
        assert conn.execute("SELECT song_key FROM song_usage_events").fetchall() == [("거룩영원히",)]
        assert conn.execute("PRAGMA foreign_key_check").fetchall() == []


def test_most_used_spelling_names_the_song(db):
    import server.app.services.db as db_mod
    with sqlite3.connect(db) as conn:
        _insert_week(conn, "2026-11-21", ["거룩영원히"])
        _insert_week(conn, "2026-11-28", ["거룩 영원히"])
        _insert_week(conn, "2026-12-05", ["거룩영원히"])
        conn.commit()
    db_mod.init_history_db()
    assert _songs(db)["거룩영원히"][0] == "거룩영원히"  # 두 번 쓴 표기
    with sqlite3.connect(db) as conn:
        conn.execute("DELETE FROM weekly_repertoire WHERE week_end_date = '2026-12-05'")
        conn.commit()
    db_mod.init_history_db()
    assert _songs(db)["거룩영원히"][0] == "거룩 영원히"  # 한 번씩이면 띄어쓴 표기


def test_orphan_sheet_song_is_removed_when_the_sheet_relinks(db):
    """악보 이름 꼬리('_C')로 잘못 만들어진 곡은 악보가 제 곡으로 옮겨 가면 지워진다."""
    import server.app.services.db as db_mod
    with sqlite3.connect(db) as conn:
        conn.execute("INSERT INTO songs VALUES ('마음의예배c', '마음의 예배_C', 'sheet', 'a', 'a')")
        _insert_sheet(conn, "마음의 예배_c", "마음의 예배_C")
        conn.commit()
    db_mod.init_history_db()
    assert _songs(db) == {"마음의예배": ("마음의 예배", "sheet")}


def test_lyrics_link_to_songs(db, monkeypatch):
    import server.app.services.db as db_mod
    import server.app.services.lyrics_service as lyrics_service
    monkeypatch.setattr(lyrics_service, "history_db_path", lambda: db)

    with sqlite3.connect(db) as conn:
        _insert_week(conn, "2026-12-05", ["거룩 영원히"])
        conn.commit()
    db_mod.init_history_db()

    lyrics_service.upsert_lyrics_catalog("거룩영원히, Holy Forever", "가사", "manual")
    lyrics_service.upsert_lyrics_catalog("십자가 그 사랑", "가사", "manual")  # 레파토리에 없는 곡
    songs = _songs(db)
    assert songs["거룩영원히"] == ("거룩 영원히", "repertoire")
    assert songs["십자가그사랑"] == ("십자가 그 사랑", "lyrics")

    # 띄어쓰기가 달라도 같은 곡의 가사를 찾고, 곡 제목은 songs에서 가져온다
    found = lyrics_service.lookup_lyrics_by_title("거룩 영원히")
    assert found["title"] == "거룩영원히" and found["song_title"] == "거룩 영원히"
    assert found["song_key"] == "거룩영원히" and found["english_title"] == "Holy Forever"
    assert [r["song_title"] for r in lyrics_service.search_lyrics_catalog("거룩")] == ["거룩 영원히"]


def test_existing_lyrics_are_linked_on_init(db):
    import server.app.services.db as db_mod
    with sqlite3.connect(db) as conn:
        conn.execute(
            "INSERT INTO lyrics_catalog (title_key, display_title, lyrics, created_at_utc, updated_at_utc) "
            "VALUES ('주가 주되심을', '주가 주되심을', '가사', 'a', 'a')"
        )
        conn.commit()
    db_mod.init_history_db()
    assert _songs(db) == {"주가주되심을": ("주가 주되심을", "lyrics")}
    with sqlite3.connect(db) as conn:
        assert conn.execute("SELECT song_key FROM lyrics_catalog").fetchall() == [("주가주되심을",)]


def test_usage_events_follow_weekly_repertoire(db):
    """이력을 API 없이 바꿔도 시작할 때 사용 기록이 맞춰진다 (그래프가 사용 기록을 읽는다)."""
    import server.app.services.db as db_mod
    with sqlite3.connect(db) as conn:
        _insert_week(conn, "2026-11-28", ["주님 말씀하시면", "Way Maker"])
        conn.commit()
    db_mod.init_history_db()
    with sqlite3.connect(db) as conn:
        conn.execute(
            "UPDATE weekly_repertoire SET sequence_entries_json = ? WHERE week_end_date = '2026-11-28'",
            (json.dumps([{"title": "예배합니다", "sequence": ""}], ensure_ascii=False),),
        )
        conn.execute(  # 이력이 없는 주의 기록
            "INSERT INTO song_usage_events (church, week_end_date, song_key, title, used_date, created_at) "
            "VALUES ('서울중앙', '2026-01-03', '옛곡', '옛 곡', '2026-01-03', 'now')"
        )
        conn.commit()
    db_mod.init_history_db()
    with sqlite3.connect(db) as conn:
        assert conn.execute("SELECT week_end_date, song_key, title FROM song_usage_events").fetchall() == [
            ("2026-11-28", "예배합니다", "예배합니다"),
        ]


def test_sheet_search_returns_song_title(db):
    import server.app.services.db as db_mod
    from server.app.services.sheet_service import search_sheets
    with sqlite3.connect(db) as conn:
        _insert_week(conn, "2026-12-05", ["거룩 영원히"])
        _insert_sheet(conn, "거룩영원히", "거룩영원히")
        conn.commit()
    db_mod.init_history_db()
    [sheet] = search_sheets()
    assert sheet["display_title"] == "거룩영원히"
    assert sheet["song_key"] == "거룩영원히" and sheet["song_title"] == "거룩 영원히"


def test_sheet_search_finds_sheets_by_tag(db):
    """악보 검색도 태그로 찾는다 — 악보마다 곡 태그(tags)와 검색어에 맞은 태그(matched_tags)."""
    import server.app.services.db as db_mod
    from server.app.services.sheet_service import search_sheets
    from server.app.services.song_tag_service import patch_song_tags
    with sqlite3.connect(db) as conn:
        _insert_sheet(conn, "꽃들도", "꽃들도")
        _insert_sheet(conn, "거룩영원히", "거룩영원히")
        conn.commit()
    db_mod.init_history_db()
    patch_song_tags("꽃들도", add=["감사", "하나님 나라"])

    for q in ("하나님나라", "#하나님 나라", "나라"):  # 띄어쓰기·앞의 '#' 무시
        [sheet] = search_sheets(q=q)
        assert (sheet["display_title"], sheet["tags"], sheet["matched_tags"]) == (
            "꽃들도", ["감사", "하나님 나라"], ["하나님 나라"]), q
    # 제목으로 찾으면 태그는 보이되 맞은 태그는 없다
    [kkot] = search_sheets(q="꽃들")
    assert (kkot["tags"], kkot["matched_tags"]) == (["감사", "하나님 나라"], [])
    # 검색어가 없으면 모든 악보, 태그 없는 곡은 빈 목록
    by_title = {s["display_title"]: s for s in search_sheets()}
    assert by_title["꽃들도"]["tags"] == ["감사", "하나님 나라"]
    assert (by_title["거룩영원히"]["tags"], by_title["거룩영원히"]["matched_tags"]) == ([], [])
    assert search_sheets(q="없는태그") == []


# ── 행사용 악보 묶음 · 곡 합치기 · 곡 검색 ─────────────────────────────────────────

def _insert_event_sheet(conn, display_title: str) -> None:
    _insert_sheet(conn, display_title.lower(), display_title)
    conn.execute("UPDATE sheet_files SET is_event_only = 1 WHERE display_title = ?", (display_title,))


def test_event_sheets_are_not_songs(db):
    """'이벤트'로 표시한 악보(행사용 악보 묶음)는 곡 목록에 들어가지 않는다."""
    import server.app.services.db as db_mod
    from server.app.services.sheet_service import update_sheet_meta
    with sqlite3.connect(db) as conn:
        _insert_sheet(conn, "꽃들도", "꽃들도")
        _insert_event_sheet(conn, "2025 리바이브 기도회 악보")
        conn.execute("INSERT INTO songs VALUES ('2025리바이브기도회악보', '2025 리바이브 기도회 악보', 'sheet', 'a', 'a')")
        conn.commit()
    db_mod.init_history_db()
    assert _songs(db) == {"꽃들도": ("꽃들도", "sheet")}
    with sqlite3.connect(db) as conn:
        assert conn.execute(
            "SELECT song_key FROM sheet_files WHERE is_event_only = 1").fetchall() == [(None,)]
        sheet_id = conn.execute("SELECT id FROM sheet_files WHERE display_title = '꽃들도'").fetchone()[0]

    # 이벤트로 바꾸면 곡이 바로 빠지고, 되돌리면 다시 들어온다
    assert update_sheet_meta(sheet_id, is_event_only=True)["song_key"] is None
    assert _songs(db) == {}
    assert update_sheet_meta(sheet_id, is_event_only=False)["song_key"] == "꽃들도"
    assert _songs(db) == {"꽃들도": ("꽃들도", "sheet")}


def _merge_fixture(db):
    """'주님 말씀하시면'(레파토리) + '말씀하시면'(악보 2장, 태그) — 이름이 다른 같은 곡."""
    import server.app.services.db as db_mod
    from server.app.services.song_tag_service import patch_song_tags
    with sqlite3.connect(db) as conn:
        _insert_week(conn, "2026-11-14", ["주님 말씀하시면"])
        _insert_sheet(conn, "말씀하시면", "말씀하시면")
        _insert_sheet(conn, "말씀하시면 피아노", "말씀하시면 피아노")
        conn.commit()
    db_mod.init_history_db()
    patch_song_tags("말씀하시면", add=["순종"])
    patch_song_tags("주님 말씀하시면", add=["말씀", "순종"])
    assert set(_songs(db)) == {"주님말씀하시면", "말씀하시면"}


def test_merge_song_moves_sheets_tags_and_keeps_the_target_name(db):
    from server.app.services.song_service import merge_song
    from server.app.services.song_tag_service import get_song_tags
    _merge_fixture(db)
    with sqlite3.connect(db) as conn:
        assert merge_song(conn, "주님 말씀하시면", "말씀하시면", "tester") == "주님말씀하시면"
        conn.commit()
        assert conn.execute("SELECT DISTINCT song_key FROM sheet_files").fetchall() == [("주님말씀하시면",)]
        assert conn.execute("SELECT alias_key, song_key, alias_title, created_by FROM song_aliases").fetchall() == [
            ("말씀하시면", "주님말씀하시면", "말씀하시면", "tester"),
        ]
    assert _songs(db) == {"주님말씀하시면": ("주님 말씀하시면", "repertoire")}
    assert get_song_tags("주님 말씀하시면") == ["말씀", "순종"]  # 겹치는 태그는 하나로
    assert get_song_tags("말씀하시면") == ["말씀", "순종"]  # 옛 이름으로 물어도 합친 곡


def test_merged_song_stays_merged_after_restart_and_new_sheets(db):
    import server.app.services.db as db_mod
    from server.app.services.sheet_service import get_sheets_for_title, upload_sheet
    from server.app.services.song_service import merge_song
    _merge_fixture(db)
    with sqlite3.connect(db) as conn:
        merge_song(conn, "주님 말씀하시면", "말씀하시면")
        conn.commit()
    db_mod.init_history_db()  # 서버 재시작 — 악보 이름으로 곡을 다시 만들지 않는다
    assert set(_songs(db)) == {"주님말씀하시면"}

    sheet = upload_sheet(  # 옛 이름으로 새 악보가 올라와도 합친 곡
        display_title="말씀하시면", key_root="D", key_mode="major", page_number=1, page_count=1,
        folder_id=None, file_bytes=b"%PDF-1.4 new", original_filename="b.pdf",
        mime_type="application/pdf", uploaded_by="su",
    )
    assert sheet["song_key"] == "주님말씀하시면"
    assert set(_songs(db)) == {"주님말씀하시면"}
    # 편집기의 악보 목록: 곡 제목으로 옛 이름의 악보까지 찾는다
    assert len(get_sheets_for_title("주님 말씀하시면")) == 3


def test_aliases_are_reapplied_when_an_old_server_split_the_song(db):
    """별칭을 모르는 예전 서버가 재시작하며 옛 이름의 곡·연결을 되살려도 다음 시작 때 다시 합친다."""
    import server.app.services.db as db_mod
    from server.app.services.song_service import merge_song
    _merge_fixture(db)
    with sqlite3.connect(db) as conn:
        merge_song(conn, "주님 말씀하시면", "말씀하시면")
        conn.execute("INSERT INTO songs VALUES ('말씀하시면', '말씀하시면', 'sheet', 'a', 'a')")
        conn.execute("UPDATE sheet_files SET song_key = '말씀하시면'")
        conn.execute("UPDATE song_usage_events SET song_key = '말씀하시면'")
        conn.commit()
    db_mod.init_history_db()
    assert set(_songs(db)) == {"주님말씀하시면"}
    with sqlite3.connect(db) as conn:
        assert conn.execute("SELECT DISTINCT song_key FROM sheet_files").fetchall() == [("주님말씀하시면",)]
        assert conn.execute("SELECT DISTINCT song_key FROM song_usage_events").fetchall() == [("주님말씀하시면",)]


def test_merge_song_rejects_unknown_target(db):
    from server.app.services.song_service import merge_song
    with sqlite3.connect(db) as conn, pytest.raises(ValueError):
        merge_song(conn, "없는 곡", "말씀하시면")


def test_search_songs_finds_songs_without_lyrics(db, monkeypatch):
    """웹 곡 검색은 가사·레파토리가 없는 곡도 찾는다 — 곡 하나에 결과 하나, 띄어쓰기·옛 이름 무관."""
    import server.app.services.db as db_mod
    import server.app.services.lyrics_service as lyrics_service
    from server.app.services.song_service import merge_song
    monkeypatch.setattr(lyrics_service, "history_db_path", lambda: db)
    with sqlite3.connect(db) as conn:
        _insert_week(conn, "2026-12-05", ["거룩 영원히", "주님 말씀하시면"])
        _insert_sheet(conn, "꽃들도", "꽃들도")
        _insert_sheet(conn, "말씀하시면", "말씀하시면")
        conn.commit()
    db_mod.init_history_db()
    lyrics_service.upsert_lyrics_catalog("거룩 영원히", "", "history", sequence="V-C")  # 가사 없는 행
    lyrics_service.upsert_lyrics_catalog("거룩영원히", "거룩 거룩", "bugs")  # 같은 곡, 가사 있는 행
    with sqlite3.connect(db) as conn:
        merge_song(conn, "주님 말씀하시면", "말씀하시면")
        conn.commit()

    [kkot] = lyrics_service.search_songs("꽃")
    assert (kkot["song_title"], kkot["source"], kkot["lyrics"], kkot["song_key"]) == ("꽃들도", "song", "", "꽃들도")
    assert lyrics_service.search_lyrics_catalog("꽃") == []  # 데스크톱용 가사 검색은 그대로

    [holy] = lyrics_service.search_songs("거룩영원")  # 띄어쓰기 무시, 같은 곡은 한 번
    assert holy["song_title"] == "거룩 영원히" and holy["lyrics"] == "거룩 거룩"
    assert [r["song_title"] for r in lyrics_service.search_songs("말씀하시면")] == ["주님 말씀하시면"]
    assert [r["song_title"] for r in lyrics_service.search_songs("영원")] == ["거룩 영원히"]

    # 제목이 검색어로 시작하는 곡이 먼저
    lyrics_service.upsert_lyrics_catalog("영원한 사랑", "영원히", "manual")
    assert [r["song_title"] for r in lyrics_service.search_songs("영원")] == ["영원한 사랑", "거룩 영원히"]


def test_search_songs_finds_songs_by_tag(db, monkeypatch):
    """제목이나 태그로 찾는다 — 태그는 띄어쓰기·앞의 '#' 무시, 제목으로 찾은 곡이 먼저, 맞은 태그는 matched_tags."""
    import server.app.services.db as db_mod
    import server.app.services.lyrics_service as lyrics_service
    from server.app.services.song_tag_service import patch_song_tags
    monkeypatch.setattr(lyrics_service, "history_db_path", lambda: db)
    with sqlite3.connect(db) as conn:
        _insert_sheet(conn, "꽃들도", "꽃들도")  # 가사 없는 곡
        conn.commit()
    db_mod.init_history_db()
    lyrics_service.upsert_lyrics_catalog("감사해요", "깨닫지 못했었는데", "manual")
    lyrics_service.upsert_lyrics_catalog("주님의 선하심", "주님의 선하심 영원하네", "flo")
    patch_song_tags("주님의 선하심", add=["감사", "하나님 나라"])
    patch_song_tags("꽃들도", add=["감사"])

    # 제목으로 찾은 곡 → 태그로만 찾은 곡 (가사 있는 곡 먼저), 가사 없는 곡도 태그로 나온다
    results = lyrics_service.search_songs("감사")
    assert [(r["song_title"], r["matched_tags"], r["source"]) for r in results] == [
        ("감사해요", [], "manual"),
        ("주님의 선하심", ["감사"], "flo"),
        ("꽃들도", ["감사"], "song"),
    ]
    for q in ("하나님나라", "#하나님 나라", "나라"):
        [found] = lyrics_service.search_songs(q)
        assert (found["song_title"], found["matched_tags"]) == ("주님의 선하심", ["하나님 나라"]), q

    # 제목과 태그에 모두 맞으면 한 번만, 제목 순위로
    patch_song_tags("감사해요", add=["감사"])
    assert [(r["song_title"], r["matched_tags"]) for r in lyrics_service.search_songs("감사")][0] == ("감사해요", ["감사"])
    assert len(lyrics_service.search_songs("감사")) == 3
    assert lyrics_service.search_songs("선하심")[0]["matched_tags"] == []
    # 데스크톱용 가사 검색은 태그를 보지 않고 응답도 그대로
    assert [r["title"] for r in lyrics_service.search_lyrics_catalog("감사")] == ["감사해요"]
    assert "matched_tags" not in lyrics_service.search_lyrics_catalog("감사")[0]


def test_merged_song_uses_its_own_lyrics_before_the_old_names(db, monkeypatch):
    """옛 이름으로 받은 가사(다른 곡일 수 있음)보다 합친 곡 자기 이름의 가사가 먼저 — 옛 이름 행이 더 최근이어도."""
    import server.app.services.db as db_mod
    import server.app.services.lyrics_service as lyrics_service
    from server.app.services.song_service import ensure_song, merge_song
    monkeypatch.setattr(lyrics_service, "history_db_path", lambda: db)
    db_mod.init_history_db()
    lyrics_service.upsert_lyrics_catalog("사랑하는 자야 일어나 함께 가자", "매일 나를 부르시는 주님", "history")
    lyrics_service.upsert_lyrics_catalog("사랑하는 자야", "여기에 내가 있단다", "bugs")  # 더 최근
    lyrics_service.upsert_lyrics_catalog("마음의 예배(찬양의 열기)", "찬양의 열기 모두 끝나면", "bugs")
    with sqlite3.connect(db) as conn:
        ensure_song(conn, "마음의 예배", "repertoire")
        merge_song(conn, "사랑하는 자야 일어나 함께 가자", "사랑하는 자야")
        merge_song(conn, "마음의 예배", "마음의 예배(찬양의 열기)")
        conn.commit()

    for title in ("사랑하는 자야", "사랑하는 자야 일어나 함께 가자", "사랑하는자야"):
        assert lyrics_service.lookup_lyrics_by_title(title)["lyrics"] == "매일 나를 부르시는 주님", title
    [found] = lyrics_service.search_songs("사랑하는 자야")
    assert (found["song_title"], found["lyrics"]) == ("사랑하는 자야 일어나 함께 가자", "매일 나를 부르시는 주님")

    # 합친 곡에 자기 가사가 없으면 옛 이름의 가사를 쓴다
    for title in ("마음의 예배", "마음의 예배(찬양의 열기)"):
        assert lyrics_service.lookup_lyrics_by_title(title)["lyrics"] == "찬양의 열기 모두 끝나면", title
    [heart] = lyrics_service.search_songs("마음의 예배")
    assert (heart["song_title"], heart["lyrics"]) == ("마음의 예배", "찬양의 열기 모두 끝나면")
