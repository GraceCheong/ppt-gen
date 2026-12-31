"""교회별 악보 드라이브 — 교회가 Google Drive 공개 폴더 링크로 신청하고 관리자가 승인한다 (2026-12-31 사용자가 정함).

- 새 교회 가입 때 링크를 적었으면 가입 승인이 드라이브 승인이기도 하다 (church_signup_service.approve).
- 그 밖의 교회는 드라이브 탭에서 신청한다. 승인 전에는 드라이브를 쓸 수 없다.
- 공개 링크는 읽기용이다. 앱에서 올린 악보를 폴더에 넣으려면 교회가 서버의 Google 계정을 편집자로 추가한다.
"""
from __future__ import annotations

import re
import sqlite3
from datetime import datetime, timezone
from urllib.parse import urlsplit

from server.app.services import db as _db

_FOLDER_PATH_RE = re.compile(r"^/drive/(?:u/\d+/)?folders/([A-Za-z0-9_-]{10,})/?$")
BAD_LINK = "Google Drive 폴더 링크를 입력해주세요. (https://drive.google.com/drive/folders/…)"


def parse_folder_link(link: str) -> tuple[str, str]:
    """(정리한 링크, 폴더 id). Google Drive 폴더 링크가 아니면 ValueError — 관리자가 누를 링크라 다른 주소는 받지 않는다."""
    text = (link or "").strip()
    if text.startswith("drive.google.com/"):
        text = "https://" + text
    parts = urlsplit(text)
    match = _FOLDER_PATH_RE.match(parts.path)
    if parts.scheme != "https" or parts.netloc != "drive.google.com" or not match:
        raise ValueError(BAD_LINK)
    folder_id = match.group(1)
    return f"https://drive.google.com/drive/folders/{folder_id}", folder_id


def get_drive(church: str | None) -> dict | None:
    with sqlite3.connect(_db.history_db_path()) as conn:
        conn.row_factory = sqlite3.Row
        row = conn.execute("SELECT * FROM church_drives WHERE church = ?", (church or "",)).fetchone()
    return dict(row) if row else None


def is_approved(church: str | None) -> bool:
    drive = get_drive(church)
    return bool(drive) and drive["status"] == "approved"


def approved_drives() -> list[dict]:
    with sqlite3.connect(_db.history_db_path()) as conn:
        conn.row_factory = sqlite3.Row
        rows = conn.execute("SELECT * FROM church_drives WHERE status = 'approved' ORDER BY rowid").fetchall()
    return [dict(r) for r in rows]


def pending_requests() -> list[dict]:
    with sqlite3.connect(_db.history_db_path()) as conn:
        conn.row_factory = sqlite3.Row
        rows = conn.execute(
            "SELECT church, folder_url, requested_by, requested_at FROM church_drives "
            "WHERE status = 'pending' ORDER BY requested_at, rowid"
        ).fetchall()
    return [dict(r) for r in rows]


def folder_taken(folder_id: str, church: str) -> bool:
    """다른 교회(서버 설정의 폴더를 쓰는 교회 포함)가 쓰거나 신청한 폴더 — 같은 폴더를 두 교회가 쓰면 악보가 섞인다."""
    from server.app.config import GDRIVE_FOLDER_ID, HOME_CHURCH

    if church != HOME_CHURCH and folder_id in (GDRIVE_FOLDER_ID or ""):
        return True
    with sqlite3.connect(_db.history_db_path()) as conn:
        return conn.execute(
            "SELECT 1 FROM church_drives WHERE folder_id = ? AND church != ?", (folder_id, church)
        ).fetchone() is not None


def request_drive(church: str, link: str, user_id: str) -> None:
    """신청하거나, 기다리는 신청의 링크를 고친다. 이미 승인된 교회면 PermissionError — 폴더를 몰래 바꾸지 못하게."""
    url, folder_id = parse_folder_link(link)
    if folder_taken(folder_id, church):
        raise PermissionError("다른 교회가 쓰는 폴더입니다. 우리 교회 폴더 링크를 입력해주세요.")
    now = datetime.now(timezone.utc).isoformat()
    with sqlite3.connect(_db.history_db_path()) as conn:
        cur = conn.execute(
            "INSERT INTO church_drives (church, folder_url, folder_id, status, requested_by, requested_at) "
            "VALUES (?, ?, ?, 'pending', ?, ?) ON CONFLICT(church) DO UPDATE SET "
            "folder_url = excluded.folder_url, folder_id = excluded.folder_id, "
            "requested_by = excluded.requested_by, requested_at = excluded.requested_at "
            "WHERE church_drives.status = 'pending'",
            (church, url, folder_id, user_id, now),
        )
        if cur.rowcount == 0:
            raise PermissionError("이미 드라이브를 쓰고 있는 교회입니다.")


def decide(church: str, approve: bool, folder_url: str) -> bool:
    """관리자 결정. folder_url은 관리자가 본 링크 — 그 사이 바뀌었으면 처리하지 않고 False."""
    with sqlite3.connect(_db.history_db_path()) as conn:
        where = "WHERE church = ? AND folder_url = ? AND status = 'pending'"
        if approve:
            cur = conn.execute(
                f"UPDATE church_drives SET status = 'approved', decided_at = ? {where}",
                (datetime.now(timezone.utc).isoformat(), church, folder_url),
            )
        else:
            cur = conn.execute(f"DELETE FROM church_drives {where}", (church, folder_url))
    return cur.rowcount > 0
