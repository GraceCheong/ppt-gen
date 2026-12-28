"""DB 마이그레이션 idempotency 및 스키마 검증 테스트."""
import sys
import os
import sqlite3

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))


@pytest.fixture
def db(tmp_path, monkeypatch):
    path = str(tmp_path / "test.db")
    import server.app.services.db as db_mod
    monkeypatch.setattr(db_mod, "history_db_path", lambda: path)
    db_mod.init_history_db()
    return path


def _tables(db_path: str) -> set[str]:
    with sqlite3.connect(db_path) as conn:
        rows = conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    return {r[0] for r in rows}


def _columns(db_path: str, table: str) -> set[str]:
    with sqlite3.connect(db_path) as conn:
        rows = conn.execute(f"PRAGMA table_info({table})").fetchall()
    return {r[1] for r in rows}


# ── 테이블 존재 ────────────────────────────────────────────────────────────────

def test_weekly_repertoire_exists(db):
    assert "weekly_repertoire" in _tables(db)


def test_lyrics_catalog_exists(db):
    assert "lyrics_catalog" in _tables(db)


def test_users_table_exists(db):
    assert "users" in _tables(db)


def test_auth_sessions_table_exists(db):
    assert "auth_sessions" in _tables(db)


def test_song_usage_events_table_exists(db):
    assert "song_usage_events" in _tables(db)


# ── 스키마 검증 ────────────────────────────────────────────────────────────────

def test_weekly_repertoire_has_church_column(db):
    assert "church" in _columns(db, "weekly_repertoire")


def test_weekly_repertoire_composite_pk(db):
    """(church, week_end_date) 복합 PK 확인."""
    with sqlite3.connect(db) as conn:
        # 같은 (church, date) 삽입 시 conflict 발생해야 함
        conn.execute("""
            INSERT INTO weekly_repertoire
            (church, week_end_date, week_start_date, updated_at_utc,
             sequence_entries_json, lyrics_by_title_json)
            VALUES ('A교회', '2025-01-04', '2024-12-29', 'now', '[]', '{}')
        """)
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("""
                INSERT INTO weekly_repertoire
                (church, week_end_date, week_start_date, updated_at_utc,
                 sequence_entries_json, lyrics_by_title_json)
                VALUES ('A교회', '2025-01-04', '2024-12-29', 'now', '[]', '{}')
            """)


def test_different_church_same_date_allowed(db):
    """같은 날짜, 다른 교회는 허용해야 함."""
    with sqlite3.connect(db) as conn:
        conn.execute("""
            INSERT INTO weekly_repertoire
            (church, week_end_date, week_start_date, updated_at_utc,
             sequence_entries_json, lyrics_by_title_json)
            VALUES ('A교회', '2025-01-11', '2025-01-05', 'now', '[]', '{}')
        """)
        conn.execute("""
            INSERT INTO weekly_repertoire
            (church, week_end_date, week_start_date, updated_at_utc,
             sequence_entries_json, lyrics_by_title_json)
            VALUES ('B교회', '2025-01-11', '2025-01-05', 'now', '[]', '{}')
        """)


def test_users_schema(db):
    cols = _columns(db, "users")
    for required in ("id", "church", "nickname", "password_hash", "created_at", "updated_at"):
        assert required in cols, f"missing column: {required}"


def test_auth_sessions_schema(db):
    cols = _columns(db, "auth_sessions")
    for required in ("token_hash", "user_id", "created_at", "expires_at", "last_used_at"):
        assert required in cols, f"missing column: {required}"


def test_song_usage_events_schema(db):
    cols = _columns(db, "song_usage_events")
    for required in ("id", "church", "week_end_date", "song_key", "title", "used_date"):
        assert required in cols, f"missing column: {required}"


# ── Idempotency ────────────────────────────────────────────────────────────────

def test_init_twice_does_not_raise(tmp_path, monkeypatch):
    """init_history_db()를 두 번 호출해도 오류 없음."""
    path = str(tmp_path / "idem.db")
    import server.app.services.db as db_mod
    monkeypatch.setattr(db_mod, "history_db_path", lambda: path)
    db_mod.init_history_db()
    db_mod.init_history_db()


def test_init_preserves_existing_data(tmp_path, monkeypatch):
    """init_history_db() 재호출 시 기존 데이터 보존."""
    path = str(tmp_path / "preserve.db")
    import server.app.services.db as db_mod
    monkeypatch.setattr(db_mod, "history_db_path", lambda: path)
    db_mod.init_history_db()

    with sqlite3.connect(path) as conn:
        conn.execute("""
            INSERT INTO weekly_repertoire
            (church, week_end_date, week_start_date, updated_at_utc,
             sequence_entries_json, lyrics_by_title_json)
            VALUES ('서울중앙', '2025-06-07', '2025-06-01', 'now', '[]', '{}')
        """)
        conn.commit()

    db_mod.init_history_db()  # 재호출

    with sqlite3.connect(path) as conn:
        count = conn.execute("SELECT COUNT(*) FROM weekly_repertoire").fetchone()[0]
    assert count == 1


# ── WAL 모드 ──────────────────────────────────────────────────────────────────

def test_wal_mode_enabled(db):
    with sqlite3.connect(db) as conn:
        mode = conn.execute("PRAGMA journal_mode").fetchone()[0]
    assert mode == "wal"


# ── 곡 태그 / 싫어요 게시판 테이블 ─────────────────────────────────────────────

def test_song_tags_schema(db):
    """song_tags는 songs의 하위 테이블 — 곡 제목은 songs에만 둔다."""
    assert {"songs", "song_tags"} <= _tables(db)
    assert _columns(db, "songs") == {"song_key", "display_title", "source", "created_at", "updated_at"}
    assert _columns(db, "song_tags") == {"song_key", "tag", "created_by", "created_at"}
    with sqlite3.connect(db) as conn:
        fks = conn.execute("PRAGMA foreign_key_list(song_tags)").fetchall()
    # (id, seq, table, from, to, on_update, on_delete, match)
    assert [(fk[2], fk[3], fk[4], fk[5], fk[6]) for fk in fks] == [
        ("songs", "song_key", "song_key", "CASCADE", "CASCADE"),
    ]


_OLD_SONG_TAGS_DDL = """
    CREATE TABLE song_tags (
        song_key TEXT NOT NULL,
        tag TEXT NOT NULL COLLATE NOCASE,
        display_title TEXT NOT NULL DEFAULT '',
        created_by TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        PRIMARY KEY (song_key, tag)
    )
"""


def test_old_song_tags_move_under_songs(tmp_path, monkeypatch):
    """초기 구조(태그 행마다 곡 제목, 외래키 없음) → songs 하위 테이블. 태그 순서·작성자 보존."""
    import json
    import server.app.services.db as db_mod
    path = str(tmp_path / "old.db")
    monkeypatch.setattr(db_mod, "history_db_path", lambda: path)
    db_mod.init_history_db()
    with sqlite3.connect(path) as conn:
        # songs 도입 전 DB 재현 + 이전 재구성 시도가 남긴 임시 테이블
        conn.execute("DROP TABLE songs")
        conn.execute("DROP TABLE song_tags")
        conn.execute(_OLD_SONG_TAGS_DDL)
        conn.execute("CREATE INDEX idx_song_tags_tag ON song_tags(tag)")
        conn.execute("CREATE TABLE song_tags_new (x)")
        rows = [  # 등록 순서가 PK 순서와 다르게
            ("주의 은혜라", "느린곡", "주의 은혜라, Your Grace", "u1", "2026-12-01"),
            ("way maker", "CCM", "Way Maker", "u2", "2026-12-02"),
            ("주의 은혜라", "경배", "주의 은혜라, Your Grace", "u1", "2026-12-03"),
            ("주의 은혜라", "A", "주의 은혜라, Your Grace", "u3", "2026-12-04"),
        ]
        conn.executemany(
            "INSERT INTO song_tags (song_key, tag, display_title, created_by, created_at) VALUES (?, ?, ?, ?, ?)",
            rows,
        )
        conn.execute(
            "INSERT INTO weekly_repertoire (church, week_end_date, week_start_date, updated_at_utc, "
            "sequence_entries_json, lyrics_by_title_json) VALUES ('서울중앙', '2026-12-05', '2026-11-30', 'now', ?, '{}')",
            (json.dumps([{"title": "WAY MAKER", "sequence": ""}]),),
        )
        conn.commit()

    for _ in range(2):  # 두 번째 실행은 아무것도 바꾸지 않아야 한다
        db_mod.init_history_db()
        assert "song_tags_new" not in _tables(path)
        assert _columns(path, "song_tags") == {"song_key", "tag", "created_by", "created_at"}
        with sqlite3.connect(path) as conn:
            tags = conn.execute(
                "SELECT song_key, tag, created_by, created_at FROM song_tags ORDER BY rowid"
            ).fetchall()
            songs = conn.execute(
                "SELECT song_key, display_title, source FROM songs ORDER BY song_key"
            ).fetchall()
            assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
            indexes = {r[1] for r in conn.execute("PRAGMA index_list(song_tags)")}
        # 옛 키('주의 은혜라')는 새 키 규칙(띄어쓰기 무시)으로 옮겨지고, 곡마다 태그 등록 순서는 유지된다
        new_key = {"주의 은혜라": "주의은혜라", "way maker": "waymaker"}
        expected: dict[str, list] = {}
        for k, t, _, by, at in rows:
            expected.setdefault(new_key[k], []).append((t, by, at))
        by_song: dict[str, list] = {}
        for k, t, by, at in tags:
            by_song.setdefault(k, []).append((t, by, at))
        assert by_song == expected
        assert songs == [
            ("waymaker", "WAY MAKER", "repertoire"),                # 레파토리 곡명이 우선
            ("주의은혜라", "주의 은혜라, Your Grace", "tag"),       # 태그에만 있던 곡
        ]
        assert "idx_song_tags_tag" in indexes


def test_orphan_tags_get_a_parent_song_on_init(db, monkeypatch):
    """외래키 검사 없이 들어간 태그도 서버 시작 시 부모 곡이 생긴다."""
    import server.app.services.db as db_mod
    with sqlite3.connect(db) as conn:
        conn.execute("INSERT INTO song_tags (song_key, tag, created_at) VALUES ('고아 곡', '경배', 'now')")
        conn.commit()
    db_mod.init_history_db()
    with sqlite3.connect(db) as conn:
        # 옛 키 규칙의 키('고아 곡')는 새 키('고아곡')로 옮겨진다
        assert conn.execute("SELECT display_title, source FROM songs WHERE song_key = '고아곡'").fetchone() == (
            "고아 곡", "tag",
        )
        assert conn.execute("SELECT song_key FROM song_tags").fetchall() == [("고아곡",)]
        assert conn.execute("PRAGMA foreign_key_check").fetchall() == []


def test_song_tags_unique_is_case_insensitive(db):
    """tag 컬럼은 COLLATE NOCASE — 같은 곡에 'CCM'과 'ccm'을 함께 저장할 수 없다."""
    with sqlite3.connect(db) as conn:
        conn.execute(
            "INSERT INTO song_tags (song_key, tag, created_at) VALUES ('곡', 'CCM', 'now')"
        )
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute(
                "INSERT INTO song_tags (song_key, tag, created_at) VALUES ('곡', 'ccm', 'now')"
            )


def test_dislike_tables_schema(db):
    tables = _tables(db)
    assert "disliked_songs" in tables
    assert "disliked_song_votes" in tables
    for required in ("id", "church", "video_id", "source", "url", "title", "author",
                     "embeddable", "created_by", "created_at"):
        assert required in _columns(db, "disliked_songs"), f"missing column: {required}"
    for required in ("song_id", "user_id", "created_at"):
        assert required in _columns(db, "disliked_song_votes"), f"missing column: {required}"


def test_disliked_songs_unique_per_church_video(db):
    """같은 교회에 같은 영상은 한 번만, 다른 교회는 허용."""
    insert = (
        "INSERT INTO disliked_songs (id, church, video_id, url, created_by, created_at) "
        "VALUES (?, ?, 'dQw4w9WgXcQ', 'u', 'me', 'now')"
    )
    with sqlite3.connect(db) as conn:
        conn.execute(insert, ("1", "A교회"))
        conn.execute(insert, ("2", "B교회"))
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute(insert, ("3", "A교회"))


def test_new_tables_survive_reinit(db, monkeypatch):
    """init_history_db() 재호출 시 태그·싫어요 데이터 보존."""
    import server.app.services.db as db_mod
    with sqlite3.connect(db) as conn:
        conn.execute("INSERT INTO song_tags (song_key, tag, created_at) VALUES ('곡', '경배', 'now')")
        conn.execute(
            "INSERT INTO disliked_songs (id, church, video_id, url, created_by, created_at) "
            "VALUES ('1', 'A교회', 'dQw4w9WgXcQ', 'u', 'me', 'now')"
        )
        conn.commit()
    db_mod.init_history_db()
    with sqlite3.connect(db) as conn:
        assert conn.execute("SELECT COUNT(*) FROM song_tags").fetchone()[0] == 1
        assert conn.execute("SELECT COUNT(*) FROM disliked_songs").fetchone()[0] == 1


# ── 인덱스 ────────────────────────────────────────────────────────────────────

def test_no_duplicate_indexes(db, monkeypatch):
    """같은 열 목록을 가진 인덱스가 두 개 있으면 쓰기만 느려진다 — 예전 DB의 중복 인덱스도 지운다."""
    import server.app.services.db as db_mod
    with sqlite3.connect(db) as conn:
        conn.execute("CREATE INDEX idx_history_church_date ON weekly_repertoire(church, week_end_date)")
        conn.commit()
    db_mod.init_history_db()
    with sqlite3.connect(db) as conn:
        for table in _tables(db):
            seen: dict[tuple, str] = {}
            for _, name, *_ in conn.execute(f'PRAGMA index_list("{table}")').fetchall():
                cols = tuple(r[2] for r in conn.execute(f'PRAGMA index_info("{name}")'))
                assert cols not in seen, f"{table}: {name} duplicates {seen[cols]} {cols}"
                seen[cols] = name


@pytest.mark.parametrize("sql, index", [
    ("SELECT * FROM weekly_repertoire WHERE church = ? AND week_end_date >= ?",
     "sqlite_autoindex_weekly_repertoire_1"),
    ("SELECT id FROM sheet_files WHERE drive_file_id = ?", "idx_sheet_files_drive_file"),
    ("SELECT id FROM sheet_files WHERE stored_filename = ? AND status = 'active'", "idx_sheet_files_stored"),
    ("DELETE FROM auth_sessions WHERE user_id = ?", "idx_auth_sessions_user"),
    ("SELECT tag FROM song_tags WHERE song_key = ?", "sqlite_autoindex_song_tags_1"),
    ("SELECT song_key FROM song_aliases WHERE alias_key = ?", "sqlite_autoindex_song_aliases_1"),
    ("UPDATE song_aliases SET song_key = 'y' WHERE song_key = ?", "idx_song_aliases_song"),
    ("SELECT user_id FROM user_kakao_links WHERE kakao_id = ?", "sqlite_autoindex_user_kakao_links_1"),
    ("DELETE FROM user_kakao_links WHERE user_id = ?", "sqlite_autoindex_user_kakao_links_2"),
    ("SELECT kakao_id FROM kakao_pending_signups WHERE token_hash = ?", "sqlite_autoindex_kakao_pending_signups_1"),
    ("SELECT name FROM churches WHERE invite_code = ?", "idx_churches_invite_code"),
    # 새 교회 가입 신청 — 아이디 중복 확인·승인 전 로그인, 카카오 로그인마다 찾는다
    ("SELECT password_hash FROM church_signup_requests WHERE user_id = ?", "sqlite_autoindex_church_signup_requests_2"),
    ("SELECT 1 FROM church_signup_requests WHERE kakao_id = ?", "sqlite_autoindex_church_signup_requests_3"),
])
def test_row_lookups_use_an_index(db, sql, index):
    with sqlite3.connect(db) as conn:
        plan = " ".join(r[3] for r in conn.execute("EXPLAIN QUERY PLAN " + sql, ("x",) * sql.count("?")))
    assert f"USING INDEX {index}" in plan or f"USING COVERING INDEX {index}" in plan, plan
