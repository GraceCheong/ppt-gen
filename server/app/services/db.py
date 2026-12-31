"""DB 경로 헬퍼 및 스키마 초기화."""
from __future__ import annotations

import os
import sqlite3

from server.app.config import DATA_DIR


def history_db_path() -> str:
    history_dir = os.path.join(DATA_DIR, "history")
    os.makedirs(history_dir, exist_ok=True)
    return os.path.join(history_dir, "weekly_repertoire.db")


def init_history_db() -> None:
    db_path = history_db_path()
    with sqlite3.connect(db_path) as conn:
        conn.execute("PRAGMA journal_mode=WAL")
        # weekly_repertoire — church 컬럼 마이그레이션 전 임시 스키마로 생성
        # (이미 존재하면 IF NOT EXISTS로 건너뜀)
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS weekly_repertoire (
                week_end_date TEXT PRIMARY KEY,
                week_start_date TEXT NOT NULL,
                updated_at_utc TEXT NOT NULL,
                sequence_entries_json TEXT NOT NULL,
                lyrics_by_title_json TEXT NOT NULL,
                max_lines_per_slide INTEGER,
                max_chars_per_line INTEGER,
                lyrics_font_size TEXT
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS lyrics_catalog (
                title_key TEXT PRIMARY KEY,
                display_title TEXT NOT NULL,
                english_title TEXT NOT NULL DEFAULT '',
                sequence TEXT NOT NULL DEFAULT '',
                lyrics TEXT NOT NULL,
                source TEXT NOT NULL DEFAULT 'manual',
                created_at_utc TEXT NOT NULL,
                updated_at_utc TEXT NOT NULL
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_lyrics_catalog_display ON lyrics_catalog(display_title)"
        )

        # 기존 sequence 데이터 정규화
        from server.app.services.lyrics_service import normalize_sequence
        rows = conn.execute(
            "SELECT title_key, sequence FROM lyrics_catalog WHERE sequence != ''"
        ).fetchall()
        for title_key, seq in rows:
            normalized = normalize_sequence(seq)
            if normalized != seq:
                conn.execute(
                    "UPDATE lyrics_catalog SET sequence=? WHERE title_key=?",
                    (normalized, title_key),
                )

        _migrate_add_english_title(conn)
        _migrate_add_roles(conn)
        _migrate_add_church(conn)
        _migrate_create_auth_tables(conn)
        _migrate_create_song_usage_events(conn)
        _migrate_add_event(conn)
        _migrate_create_sheet_tables(conn)
        _migrate_add_drive_columns(conn)
        _migrate_add_event_only_column(conn)
        _migrate_add_sheet_subtitle(conn)
        _migrate_create_churches_table(conn)
        _migrate_add_church_invite_codes(conn)
        _migrate_add_user_email(conn)
        _migrate_create_password_reset_requests(conn)
        _migrate_create_kakao_tables(conn)
        _migrate_create_church_signup_requests(conn)
        _migrate_add_sheet_church(conn)
        _migrate_create_church_drives(conn)
        _migrate_create_song_aliases(conn)
        _migrate_create_songs(conn)
        _migrate_create_song_tags(conn)
        _migrate_link_songs(conn)
        _migrate_create_dislike_tables(conn)
        _migrate_tune_indexes(conn)
        conn.commit()


# ── 마이그레이션 함수들 ──────────────────────────────────────────────────────────

def _migrate_add_event(conn: sqlite3.Connection) -> None:
    """weekly_repertoire 에 event 컬럼 추가."""
    try:
        conn.execute("ALTER TABLE weekly_repertoire ADD COLUMN event TEXT NOT NULL DEFAULT ''")
    except sqlite3.OperationalError:
        pass  # 이미 존재


def _migrate_add_roles(conn: sqlite3.Connection) -> None:
    """weekly_repertoire 에 담당자 컬럼 추가."""
    for col in ("worship_leader", "accompanist", "prayer_person"):
        try:
            conn.execute(
                f"ALTER TABLE weekly_repertoire ADD COLUMN {col} TEXT NOT NULL DEFAULT ''"
            )
        except sqlite3.OperationalError:
            pass  # 이미 존재


def _migrate_add_church(conn: sqlite3.Connection) -> None:
    """weekly_repertoire 를 (church, week_end_date) 복합 PK로 재구성."""
    cols = {r[1] for r in conn.execute("PRAGMA table_info(weekly_repertoire)").fetchall()}
    if "church" in cols:
        return  # 이미 완료

    # 이전 시도에서 남은 임시 테이블 정리
    conn.execute("DROP TABLE IF EXISTS weekly_repertoire_new")

    has_roles = "worship_leader" in cols

    conn.execute(
        """
        CREATE TABLE weekly_repertoire_new (
            church TEXT NOT NULL DEFAULT '서울중앙',
            week_end_date TEXT NOT NULL,
            week_start_date TEXT NOT NULL,
            updated_at_utc TEXT NOT NULL,
            sequence_entries_json TEXT NOT NULL,
            lyrics_by_title_json TEXT NOT NULL,
            max_lines_per_slide INTEGER,
            max_chars_per_line INTEGER,
            lyrics_font_size TEXT,
            worship_leader TEXT NOT NULL DEFAULT '',
            accompanist TEXT NOT NULL DEFAULT '',
            prayer_person TEXT NOT NULL DEFAULT '',
            PRIMARY KEY (church, week_end_date)
        )
        """
    )

    if has_roles:
        conn.execute(
            """
            INSERT INTO weekly_repertoire_new
                (church, week_end_date, week_start_date, updated_at_utc,
                 sequence_entries_json, lyrics_by_title_json,
                 max_lines_per_slide, max_chars_per_line, lyrics_font_size,
                 worship_leader, accompanist, prayer_person)
            SELECT '서울중앙', week_end_date, week_start_date, updated_at_utc,
                   sequence_entries_json, lyrics_by_title_json,
                   max_lines_per_slide, max_chars_per_line, lyrics_font_size,
                   worship_leader, accompanist, prayer_person
            FROM weekly_repertoire
            """
        )
    else:
        conn.execute(
            """
            INSERT INTO weekly_repertoire_new
                (church, week_end_date, week_start_date, updated_at_utc,
                 sequence_entries_json, lyrics_by_title_json,
                 max_lines_per_slide, max_chars_per_line, lyrics_font_size)
            SELECT '서울중앙', week_end_date, week_start_date, updated_at_utc,
                   sequence_entries_json, lyrics_by_title_json,
                   max_lines_per_slide, max_chars_per_line, lyrics_font_size
            FROM weekly_repertoire
            """
        )

    conn.execute("DROP TABLE weekly_repertoire")
    conn.execute("ALTER TABLE weekly_repertoire_new RENAME TO weekly_repertoire")
    # (church, week_end_date) 조회는 PK 자동 인덱스가 처리한다 — 별도 인덱스를 만들지 않는다


def _migrate_create_auth_tables(conn: sqlite3.Connection) -> None:
    """users 및 auth_sessions 테이블 생성."""
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            church TEXT NOT NULL,
            nickname TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS auth_sessions (
            token_hash TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            created_at TEXT NOT NULL,
            expires_at TEXT NOT NULL,
            last_used_at TEXT,
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
        """
    )


def _migrate_create_kakao_tables(conn: sqlite3.Connection) -> None:
    """카카오 로그인 — 계정 연동(카카오 계정 하나 ↔ 회원 하나)과 카카오 가입 대기, 세션의 로그인 방법.

    user_kakao_links: kakao_id(카카오 회원번호) PK, user_id UNIQUE.
    kakao_pending_signups: 연동된 회원이 없는 카카오 계정으로 로그인했을 때 가입 화면까지 들고 가는 카카오 정보
      (쿠키에는 무작위 토큰만, DB에는 그 해시만 둔다).
    auth_sessions.login_method: 'password' / 'kakao' — 카카오 로그인 세션은 쓸 때마다 만료를 늘린다.
    """
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS user_kakao_links (
            kakao_id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
            kakao_nickname TEXT NOT NULL DEFAULT '',
            linked_at TEXT NOT NULL,
            last_login_at TEXT
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS kakao_pending_signups (
            token_hash TEXT PRIMARY KEY,
            kakao_id TEXT NOT NULL,
            kakao_nickname TEXT NOT NULL DEFAULT '',
            email TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            expires_at TEXT NOT NULL
        )
        """
    )
    try:
        conn.execute("ALTER TABLE auth_sessions ADD COLUMN login_method TEXT NOT NULL DEFAULT 'password'")
    except sqlite3.OperationalError:
        pass  # 이미 존재


def _migrate_create_church_signup_requests(conn: sqlite3.Connection) -> None:
    """새 교회 가입 신청 — 관리자가 승인해야 교회와 회원이 생긴다 (2026-12-28 사용자가 정함, church_signup_service).

    신청은 회원이 아니다: users·auth_sessions·churches와 이어지지 않아 승인 전에는 로그인할 수 없고 교회도 없다
    (서버 시작 때 users에서 교회를 채우는 _migrate_create_churches_table도 신청은 보지 않는다).
    user_id UNIQUE — 신청 중인 아이디는 다른 사람이 쓰지 못한다. kakao_id UNIQUE(아이디 가입은 NULL) — 카카오 계정 하나에 신청 하나.
    password_hash: 신청 때 만든 해시를 승인할 때 회원에 그대로 옮긴다 (카카오 가입은 '').
    """
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS church_signup_requests (
            id TEXT PRIMARY KEY,
            church TEXT NOT NULL,
            user_id TEXT NOT NULL UNIQUE,
            nickname TEXT NOT NULL,
            email TEXT NOT NULL DEFAULT '',
            password_hash TEXT NOT NULL DEFAULT '',
            kakao_id TEXT UNIQUE,
            kakao_nickname TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
        )
        """
    )


def _migrate_create_song_usage_events(conn: sqlite3.Connection) -> None:
    """song_usage_events 테이블 생성 및 기존 이력 backfill."""
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS song_usage_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            church TEXT NOT NULL,
            week_end_date TEXT,
            song_key TEXT NOT NULL,
            title TEXT NOT NULL,
            used_date TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_sue_church_song ON song_usage_events(church, song_key)"
    )

    # 기존 weekly_repertoire 데이터 backfill (아직 없을 때만)
    existing = conn.execute("SELECT COUNT(*) FROM song_usage_events").fetchone()[0]
    if existing > 0:
        return

    import json
    from datetime import datetime, timezone
    now = datetime.now(timezone.utc).isoformat()

    rows = conn.execute(
        "SELECT church, week_end_date, sequence_entries_json FROM weekly_repertoire"
    ).fetchall()

    for church, week_end_date, seq_json in rows:
        try:
            entries = json.loads(seq_json or "[]")
        except Exception:
            continue
        for entry in entries:
            title = str(entry.get("title") or "").strip()
            if not title:
                continue
            song_key = title.lower()
            conn.execute(
                """
                INSERT INTO song_usage_events
                    (church, week_end_date, song_key, title, used_date, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (church, week_end_date, song_key, title, week_end_date, now),
            )


def _migrate_create_sheet_tables(conn: sqlite3.Connection) -> None:
    """악보 드라이브 테이블 및 인덱스 생성."""
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS sheet_folders (
            id TEXT PRIMARY KEY,
            parent_id TEXT,
            name TEXT NOT NULL,
            path TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'active',
            created_by TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_by TEXT,
            deleted_at TEXT
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS sheet_files (
            id TEXT PRIMARY KEY,
            folder_id TEXT,
            song_title_key TEXT NOT NULL,
            display_title TEXT NOT NULL,
            normalized_title TEXT NOT NULL,
            key_root TEXT NOT NULL,
            key_mode TEXT NOT NULL,
            page_number INTEGER NOT NULL DEFAULT 1,
            page_count INTEGER,
            version INTEGER NOT NULL DEFAULT 1,
            original_filename TEXT NOT NULL,
            stored_filename TEXT NOT NULL,
            storage_path TEXT NOT NULL,
            mime_type TEXT NOT NULL,
            extension TEXT NOT NULL,
            size_bytes INTEGER NOT NULL,
            sha256 TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'active',
            uploaded_by TEXT NOT NULL,
            uploaded_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_by TEXT,
            deleted_at TEXT,
            replaced_file_id TEXT,
        subtitle TEXT NOT NULL DEFAULT ''
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS sheet_file_deletions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            file_id TEXT NOT NULL,
            filename_snapshot TEXT NOT NULL,
            title_snapshot TEXT NOT NULL,
            key_root_snapshot TEXT NOT NULL,
            key_mode_snapshot TEXT NOT NULL,
            page_number_snapshot INTEGER NOT NULL,
            version_snapshot INTEGER NOT NULL,
            storage_path_snapshot TEXT NOT NULL,
            deleted_by TEXT NOT NULL,
            deleted_at TEXT NOT NULL,
            deletion_type TEXT NOT NULL
        )
        """
    )
    try:
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_sheet_files_song ON sheet_files(song_title_key, status)"
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_sheet_files_folder ON sheet_files(folder_id, status)"
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_sheet_folders_parent ON sheet_folders(parent_id, status)"
        )
    except sqlite3.OperationalError:
        pass  # 이미 존재


def _migrate_add_drive_columns(conn: sqlite3.Connection) -> None:
    """sheet_files에 Google Drive 관련 컬럼 추가."""
    for col, definition in [
        ("drive_file_id", "TEXT"),
        ("drive_web_view_link", "TEXT"),
    ]:
        try:
            conn.execute(f"ALTER TABLE sheet_files ADD COLUMN {col} {definition}")
        except sqlite3.OperationalError:
            pass  # 이미 존재


def _migrate_add_event_only_column(conn: sqlite3.Connection) -> None:
    """sheet_files에 is_event_only 컬럼 추가."""
    try:
        conn.execute("ALTER TABLE sheet_files ADD COLUMN is_event_only INTEGER NOT NULL DEFAULT 0")
    except sqlite3.OperationalError:
        pass  # 이미 존재


def _migrate_add_sheet_subtitle(conn: sqlite3.Connection) -> None:
    """sheet_files에 subtitle 컬럼 추가."""
    try:
        conn.execute("ALTER TABLE sheet_files ADD COLUMN subtitle TEXT NOT NULL DEFAULT ''")
    except sqlite3.OperationalError:
        pass  # 이미 존재


def _migrate_create_churches_table(conn: sqlite3.Connection) -> None:
    """교회 레지스트리 테이블 생성 후, 기존 users/weekly_repertoire에서 교회명을 시드한다."""
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS churches (
            name TEXT PRIMARY KEY,
            created_at TEXT NOT NULL
        )
        """
    )
    # 기존 데이터에서 교회명을 수집해 시드 (users + weekly_repertoire)
    from datetime import datetime, timezone
    now = datetime.now(timezone.utc).isoformat()
    existing_churches: set[str] = set()
    for (name,) in conn.execute("SELECT DISTINCT church FROM weekly_repertoire WHERE church != ''").fetchall():
        existing_churches.add(name.strip())
    for (name,) in conn.execute("SELECT DISTINCT church FROM users WHERE church != ''").fetchall():
        existing_churches.add(name.strip())
    for name in existing_churches:
        conn.execute(
            "INSERT OR IGNORE INTO churches (name, created_at) VALUES (?, ?)",
            (name, now),
        )


def _migrate_add_church_invite_codes(conn: sqlite3.Connection) -> None:
    """churches.invite_code — 이미 있는 교회에 가입할 때 필요한 초대 코드 (church_service). 코드가 없는 교회에 만든다.

    NULL은 '아직 없음' — UNIQUE 인덱스에서 NULL끼리는 겹치지 않는다.
    """
    try:
        conn.execute("ALTER TABLE churches ADD COLUMN invite_code TEXT")
    except sqlite3.OperationalError:
        pass  # 이미 존재
    from server.app.services.church_service import assign_missing_code
    for (name,) in conn.execute(
        "SELECT name FROM churches WHERE invite_code IS NULL OR invite_code = ''"
    ).fetchall():
        assign_missing_code(conn, name)
    conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_churches_invite_code ON churches(invite_code)")


def _migrate_add_user_email(conn: sqlite3.Connection) -> None:
    """users에 email 컬럼 추가 — 비밀번호 찾기 본인 확인용."""
    try:
        conn.execute("ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT ''")
    except sqlite3.OperationalError:
        pass  # 이미 존재


def _migrate_create_password_reset_requests(conn: sqlite3.Connection) -> None:
    """관리자 승인 기반 비밀번호 초기화 요청 테이블 생성."""
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS password_reset_requests (
            token_hash TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            requested_at TEXT NOT NULL,
            decided_at TEXT,
            expires_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
        """
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_prr_user ON password_reset_requests(user_id)"
    )


def _migrate_create_song_aliases(conn: sqlite3.Connection) -> None:
    """합친 곡의 옛 이름 — alias_key(옛 이름의 곡 키) → song_key(합친 곡).

    곡을 지워도 별칭은 남는다 (외래키 없음): 합친 곡이 다시 생기면 옛 이름도 다시 그 곡을 가리킨다.
    """
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS song_aliases (
            alias_key TEXT PRIMARY KEY,
            song_key TEXT NOT NULL,
            alias_title TEXT NOT NULL,
            created_by TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
        )
        """
    )
    conn.execute("CREATE INDEX IF NOT EXISTS idx_song_aliases_song ON song_aliases(song_key)")


def _migrate_create_songs(conn: sqlite3.Connection) -> None:
    """곡(SONG) 마스터 생성 — 악보 드라이브·레파토리 곡명으로 채운다 (시작할 때마다 빠진 곡만 추가).

    song_usage_events.song_key도 같은 곡 키(normalize_song_key, 합친 곡이면 합친 곡의 키)로 맞춘다
    — 예전에는 title.lower()였다.
    """
    from server.app.services.song_service import backfill_songs, song_key_for_title

    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS songs (
            song_key TEXT PRIMARY KEY,
            display_title TEXT NOT NULL,
            source TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )
    backfill_songs(conn)
    for row_id, song_key, title in conn.execute(
        "SELECT id, song_key, title FROM song_usage_events"
    ).fetchall():
        canonical = song_key_for_title(conn, title)
        if canonical and canonical != song_key:
            conn.execute("UPDATE song_usage_events SET song_key = ? WHERE id = ?", (canonical, row_id))


_SONG_TAGS_DDL = """
    CREATE TABLE {name} (
        song_key TEXT NOT NULL REFERENCES songs(song_key) ON UPDATE CASCADE ON DELETE CASCADE,
        tag TEXT NOT NULL COLLATE NOCASE,
        created_by TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        PRIMARY KEY (song_key, tag)
    )
"""


def _migrate_create_song_tags(conn: sqlite3.Connection) -> None:
    """곡별 태그 — songs의 하위 테이블 (song_key → songs.song_key, 곡을 지우면 태그도 지워진다).

    tag는 COLLATE NOCASE라 'CCM'과 'ccm'이 같은 곡에 중복 저장되지 않는다.
    곡 제목은 songs.display_title에만 둔다. 초기 구조(태그 행마다 display_title, 외래키 없음)는
    태그 등록 순서(rowid)를 보존한 채 새 구조로 옮긴다.
    """
    has_table = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'song_tags'"
    ).fetchone()
    is_child = bool(has_table) and any(
        fk[2] == "songs" for fk in conn.execute("PRAGMA foreign_key_list(song_tags)").fetchall()
    )
    if not is_child:
        conn.execute("DROP TABLE IF EXISTS song_tags_new")  # 이전 시도에서 남은 임시 테이블
        conn.execute(_SONG_TAGS_DDL.format(name="song_tags_new"))
        if has_table:
            # 태그가 달린 곡을 songs에 먼저 등록 — 태그 행에 남아 있던 곡 제목을 쓴다
            conn.execute(
                """
                INSERT OR IGNORE INTO songs (song_key, display_title, source, created_at, updated_at)
                SELECT song_key, COALESCE(NULLIF(MAX(display_title), ''), song_key), 'tag',
                       MIN(created_at), MAX(created_at)
                FROM song_tags GROUP BY song_key
                """
            )
            conn.execute(
                "INSERT INTO song_tags_new (song_key, tag, created_by, created_at) "
                "SELECT song_key, tag, created_by, created_at FROM song_tags ORDER BY rowid"
            )
            conn.execute("DROP TABLE song_tags")
        conn.execute("ALTER TABLE song_tags_new RENAME TO song_tags")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_song_tags_tag ON song_tags(tag)")
    # 외래키 검사를 켜지 않은 연결에서 직접 넣은 태그도 부모 곡을 갖도록 보정한다
    conn.execute(
        """
        INSERT OR IGNORE INTO songs (song_key, display_title, source, created_at, updated_at)
        SELECT song_key, song_key, 'tag', MIN(created_at), MAX(created_at)
        FROM song_tags WHERE song_key NOT IN (SELECT song_key FROM songs) GROUP BY song_key
        """
    )


def _migrate_link_songs(conn: sqlite3.Connection) -> None:
    """악보(sheet_files)·가사(lyrics_catalog)를 songs에 연결하고, 같은 곡의 다른 표기를 합친다.

    - song_key 열(→ songs.song_key, 곡 키가 바뀌면 따라가고 곡이 지워지면 NULL)을 추가해 채운다.
      곡 제목은 songs.display_title에서 가져온다.
    - 키 규칙 변경(띄어쓰기 무시)으로 같은 키가 된 곡을 합친다 ('거룩 영원히' + '거룩영원히').
    - 합친 곡의 옛 이름(song_aliases)으로 다시 생긴 곡을 합친 곡으로 옮긴다.
    - '이벤트' 악보(행사용 악보 묶음)는 곡에 연결하지 않는다.
    - 그래프가 읽는 song_usage_events를 weekly_repertoire와 맞추고, 곡 이름을 레파토리에서 가장 많이 쓴 표기로.
    시작할 때마다 실행되며, 이미 맞으면 바꾸지 않는다.
    """
    from server.app.services.song_service import (
        apply_song_aliases, link_sheets_and_lyrics, merge_duplicate_songs, refresh_song_titles,
        resync_usage_events,
    )

    for table in ("sheet_files", "lyrics_catalog"):
        if not any(r[1] == "song_key" for r in conn.execute(f"PRAGMA table_info({table})")):
            conn.execute(
                f"ALTER TABLE {table} ADD COLUMN song_key TEXT "
                "REFERENCES songs(song_key) ON UPDATE CASCADE ON DELETE SET NULL"
            )
        conn.execute(f"CREATE INDEX IF NOT EXISTS idx_{table}_song_key ON {table}(song_key)")
    merge_duplicate_songs(conn)
    apply_song_aliases(conn)
    link_sheets_and_lyrics(conn)
    resync_usage_events(conn)
    refresh_song_titles(conn)


def _migrate_add_sheet_church(conn: sqlite3.Connection) -> None:
    """악보·폴더를 올린 교회(church)를 남긴다 — 고치기·휴지통·복구는 그 교회만 (sheet_service.can_edit).

    열을 새로 만들 때 한 번만, 올린 회원의 교회로 채운다. 올린 사람을 알 수 없는 줄(드라이브 동기화, 삭제된 회원)은 ''.
    """
    for table, user_column in (("sheet_files", "uploaded_by"), ("sheet_folders", "created_by")):
        if any(r[1] == "church" for r in conn.execute(f"PRAGMA table_info({table})")):
            continue
        conn.execute(f"ALTER TABLE {table} ADD COLUMN church TEXT NOT NULL DEFAULT ''")
        conn.execute(
            f"UPDATE {table} SET church = COALESCE((SELECT church FROM users WHERE users.id = {table}.{user_column}), '')"
        )


def _migrate_create_church_drives(conn: sqlite3.Connection) -> None:
    """교회별 악보 드라이브 — 신청(pending)을 관리자가 승인(approved)해야 그 교회가 드라이브를 쓴다 (church_drive_service).

    표를 처음 만들 때 한 번만: 그때까지의 악보·폴더는 모두 HOME_CHURCH 것이 되고, 그 교회는 승인된 드라이브를 갖는다
    (2026-12-31 사용자가 정함). folder_id ''는 서버 설정(GDRIVE_FOLDER_ID)의 폴더.
    """
    from server.app.config import HOME_CHURCH

    if not any(r[1] == "drive_url" for r in conn.execute("PRAGMA table_info(church_signup_requests)")):
        conn.execute("ALTER TABLE church_signup_requests ADD COLUMN drive_url TEXT NOT NULL DEFAULT ''")
    if conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='church_drives'").fetchone():
        return
    conn.execute(
        """
        CREATE TABLE church_drives (
            church TEXT PRIMARY KEY,
            folder_url TEXT NOT NULL DEFAULT '',
            folder_id TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'pending',
            requested_by TEXT NOT NULL DEFAULT '',
            requested_at TEXT NOT NULL,
            decided_at TEXT
        )
        """
    )
    for table in ("sheet_files", "sheet_folders"):
        conn.execute(f"UPDATE {table} SET church = ?", (HOME_CHURCH,))
    conn.execute(
        "INSERT INTO church_drives (church, status, requested_at, decided_at) "
        "VALUES (?, 'approved', datetime('now'), datetime('now'))",
        (HOME_CHURCH,),
    )


def _migrate_tune_indexes(conn: sqlite3.Connection) -> None:
    """조회 패턴에 맞춘 인덱스 정리 — 모든 테이블·컬럼이 만들어진 뒤 실행한다.

    - idx_history_church_date: PK (church, week_end_date) 자동 인덱스와 같은 열 → 중복이라 제거
    - sheet_files: Drive 동기화가 파일마다 drive_file_id / stored_filename으로 행을 찾는다 (전체 스캔 방지)
    - auth_sessions.user_id: 비밀번호 변경·초기화 시 사용자 세션 삭제, users 외래키의 자식 열
    """
    conn.execute("DROP INDEX IF EXISTS idx_history_church_date")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_sheet_files_drive_file ON sheet_files(drive_file_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_sheet_files_stored ON sheet_files(stored_filename)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id)")


def _migrate_create_dislike_tables(conn: sqlite3.Connection) -> None:
    """'이 노래 싫어요' 게시판 테이블 생성 — 교회별로 분리된다.

    disliked_songs: (church, video_id) 유니크 — 같은 영상은 교회당 한 번만 등록.
    disliked_song_votes: (song_id, user_id) PK — 사용자당 곡별 싫어요 1표.
    """
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS disliked_songs (
            id TEXT PRIMARY KEY,
            church TEXT NOT NULL,
            video_id TEXT NOT NULL,
            source TEXT NOT NULL DEFAULT 'youtube',
            url TEXT NOT NULL,
            title TEXT NOT NULL DEFAULT '',
            author TEXT NOT NULL DEFAULT '',
            embeddable INTEGER NOT NULL DEFAULT 1,
            created_by TEXT NOT NULL,
            created_at TEXT NOT NULL,
            UNIQUE (church, video_id)
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS disliked_song_votes (
            song_id TEXT NOT NULL,
            user_id TEXT NOT NULL,
            created_at TEXT NOT NULL,
            PRIMARY KEY (song_id, user_id)
        )
        """
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_disliked_song_votes_user ON disliked_song_votes(user_id)"
    )


# ── 내부 헬퍼 ────────────────────────────────────────────────────────────────

_SOURCE_PRIORITY = {"manual": 0, "history": 1, "flo": 2, "bugs": 2}  # flo·bugs = 음원 사이트에서 받은 가사


def _merge_source(a: str, b: str) -> str:
    """두 source 값 중 우선순위가 높은 것을 반환. manual > history > flo·bugs."""
    return a if _SOURCE_PRIORITY.get(a, 99) <= _SOURCE_PRIORITY.get(b, 99) else b


def _migrate_add_english_title(conn: sqlite3.Connection) -> None:
    """english_title 컬럼 추가 + 영어 부제 분리 + 중복 항목 병합.

    컬럼이 이미 존재하면 마이그레이션이 완료된 것으로 보고 조기 반환한다.
    """
    from server.app.services.lyrics_service import split_display_title

    column_added = False
    try:
        conn.execute("ALTER TABLE lyrics_catalog ADD COLUMN english_title TEXT NOT NULL DEFAULT ''")
        column_added = True
    except sqlite3.OperationalError:
        pass  # 컬럼이 이미 있음 — 마이그레이션 완료

    if not column_added:
        return

    rows = conn.execute(
        "SELECT title_key, display_title, english_title, sequence, lyrics, source, "
        "created_at_utc, updated_at_utc FROM lyrics_catalog"
    ).fetchall()

    # 전체 행을 dict로 선행 로드 — 중복 병합 시 O(1) 조회
    row_by_key: dict[str, tuple] = {r[0]: r for r in rows}

    for (title_key, display_title, english_title,
         sequence, lyrics, source, created_at, updated_at) in rows:

        korean, english = split_display_title(display_title)
        new_key = korean.lower()  # split_display_title이 이미 strip() 적용
        effective_english = english or english_title

        if new_key == title_key:
            if effective_english != english_title or korean != display_title:
                conn.execute(
                    "UPDATE lyrics_catalog SET display_title=?, english_title=? WHERE title_key=?",
                    (korean, effective_english, title_key),
                )
            continue

        existing = row_by_key.get(new_key)
        if existing:
            _, _, ex_eng, ex_seq, ex_lyrics, ex_source, _, _ = existing
            merged_lyrics = lyrics if len(lyrics) >= len(ex_lyrics) else ex_lyrics
            merged_seq = sequence or ex_seq
            merged_eng = effective_english or ex_eng
            merged_source = _merge_source(source, ex_source)
            conn.execute(
                "UPDATE lyrics_catalog "
                "SET display_title=?, english_title=?, sequence=?, lyrics=?, source=? "
                "WHERE title_key=?",
                (korean, merged_eng, merged_seq, merged_lyrics, merged_source, new_key),
            )
            conn.execute("DELETE FROM lyrics_catalog WHERE title_key=?", (title_key,))
        else:
            conn.execute(
                "UPDATE lyrics_catalog "
                "SET title_key=?, display_title=?, english_title=? WHERE title_key=?",
                (new_key, korean, effective_english, title_key),
            )
            row_by_key[new_key] = row_by_key.pop(title_key)
