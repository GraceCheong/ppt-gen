"""'이 노래 싫어요' 게시판 서비스 — 교회별로 분리된 YouTube 링크 + 싫어요 투표.

- 링크는 YouTube / YouTube Music 영상만 허용하고, 11자리 video id로 정규화해 저장한다.
- 같은 교회에서 같은 영상을 다시 등록하면 새 항목을 만들지 않고 등록자의 싫어요 1표로 처리한다.
- 투표는 (song_id, user_id) PK라 사용자당 곡별 1표이며 PUT/DELETE로 멱등 토글한다.
"""
from __future__ import annotations

import datetime
import json
import re
import sqlite3
import urllib.error
import urllib.parse
import urllib.request
import uuid
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Iterator, Optional

# 모듈 참조로 호출해야 테스트에서 db.history_db_path 하나만 바꿔도 반영된다.
from server.app.services import db as _db

SOURCE_YOUTUBE = "youtube"
SOURCE_YOUTUBE_MUSIC = "youtube_music"

MAX_URL_LEN = 500
MAX_TITLE_LEN = 100

_VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
_SCHEME_RE = re.compile(r"^[A-Za-z][A-Za-z0-9+.-]*://")
_PATH_ID_RE = re.compile(r"^/(?:shorts|embed|live|v)/([^/?#]+)")

_SHORT_HOSTS = frozenset({"youtu.be", "www.youtu.be"})
_YOUTUBE_HOSTS = frozenset({
    "youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com",
    "youtube-nocookie.com", "www.youtube-nocookie.com",
}) | _SHORT_HOSTS


class DislikeError(Exception):
    """API 레이어에서 HTTP 상태로 변환되는 서비스 오류."""

    status_code = 400


class DislikeNotFound(DislikeError):
    status_code = 404


class DislikeForbidden(DislikeError):
    status_code = 403


@dataclass(frozen=True)
class VideoMeta:
    """YouTube oEmbed 조회 결과.

    status: ok | not_embeddable(401/403 — 퍼가기 금지·비공개) | not_found(400/404) | unknown(네트워크 등)
    """

    status: str
    title: str = ""
    author: str = ""


# ── URL 파싱 ─────────────────────────────────────────────────────────────────

def parse_youtube_url(raw: str) -> Optional[tuple[str, str]]:
    """YouTube / YouTube Music 링크 → (video_id, source). 지원하지 않는 링크는 None.

    지원 형태: watch?v=, youtu.be/{id}, shorts/{id}, embed/{id}, live/{id}, v/{id},
    music.youtube.com/watch?v= (scheme 생략 가능). 재생목록·채널·다른 호스트는 거부한다.
    """
    text = str(raw or "").strip()
    if not text or len(text) > MAX_URL_LEN:
        return None
    if not _SCHEME_RE.match(text):
        text = "https://" + text
    try:
        parts = urllib.parse.urlsplit(text)
        host = (parts.hostname or "").lower()
    except ValueError:
        return None
    if parts.scheme.lower() not in ("http", "https") or host not in _YOUTUBE_HOSTS:
        return None

    path = parts.path or ""
    video_id = ""
    if host in _SHORT_HOSTS:
        video_id = path.strip("/").split("/")[0]
    elif path.rstrip("/") == "/watch":
        video_id = (urllib.parse.parse_qs(parts.query).get("v") or [""])[0]
    else:
        m = _PATH_ID_RE.match(path)
        if m:
            video_id = m.group(1)

    if not _VIDEO_ID_RE.match(video_id):
        return None
    source = SOURCE_YOUTUBE_MUSIC if host == "music.youtube.com" else SOURCE_YOUTUBE
    return video_id, source


def canonical_url(video_id: str, source: str) -> str:
    if source == SOURCE_YOUTUBE_MUSIC:
        return f"https://music.youtube.com/watch?v={video_id}"
    return f"https://www.youtube.com/watch?v={video_id}"


# ── YouTube oEmbed ───────────────────────────────────────────────────────────

def fetch_oembed(video_id: str, timeout: float = 4.0) -> VideoMeta:
    """YouTube oEmbed로 제목·채널명·퍼가기 가능 여부를 조회한다.

    사용자가 보낸 URL은 절대 요청하지 않는다 — 검증된 video id로 서버가 만든 URL만 사용 (SSRF 방지).
    """
    if not _VIDEO_ID_RE.match(video_id or ""):
        return VideoMeta("not_found")
    target = f"https://www.youtube.com/watch?v={video_id}"
    url = "https://www.youtube.com/oembed?" + urllib.parse.urlencode({"url": target, "format": "json"})
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; oembed-client)"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read(65536).decode("utf-8", "replace"))
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            return VideoMeta("not_embeddable")
        if e.code in (400, 404):
            return VideoMeta("not_found")
        return VideoMeta("unknown")
    except Exception:
        return VideoMeta("unknown")
    if not isinstance(data, dict):
        return VideoMeta("unknown")
    return VideoMeta(
        "ok",
        title=str(data.get("title") or "").strip()[:200],
        author=str(data.get("author_name") or "").strip()[:100],
    )


# ── DB ───────────────────────────────────────────────────────────────────────

@contextmanager
def _connect() -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(_db.history_db_path())
    conn.row_factory = sqlite3.Row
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


def _ranked_items(
    conn: sqlite3.Connection, church: str, viewer_id: str, viewer_is_admin: bool
) -> list[dict]:
    """교회의 전체 목록을 싫어요 많은 순으로 정렬하고 공동 순위(1, 2, 2, 4)를 매긴다.

    동점이면 먼저 등록된 곡이 위에 온다. 사용자 ID는 로그인 계정이라 응답에 넣지 않는다.
    """
    rows = conn.execute(
        """
        SELECT s.id, s.video_id, s.source, s.url, s.title, s.author, s.embeddable,
               s.created_by, s.created_at,
               COALESCE(u.nickname, '') AS created_by_nickname,
               (SELECT COUNT(*) FROM disliked_song_votes v WHERE v.song_id = s.id) AS dislike_count,
               EXISTS (
                   SELECT 1 FROM disliked_song_votes v WHERE v.song_id = s.id AND v.user_id = ?
               ) AS disliked_by_me
        FROM disliked_songs s
        LEFT JOIN users u ON u.id = s.created_by
        WHERE s.church = ?
        ORDER BY dislike_count DESC, s.created_at ASC, s.id ASC
        """,
        (viewer_id, church),
    ).fetchall()

    items: list[dict] = []
    rank = 0
    prev_count: Optional[int] = None
    for position, row in enumerate(rows, start=1):
        if row["dislike_count"] != prev_count:
            rank = position
            prev_count = row["dislike_count"]
        items.append({
            "id": row["id"],
            "rank": rank,
            "video_id": row["video_id"],
            "source": row["source"],
            "url": row["url"],
            "title": row["title"],
            "author": row["author"],
            "embeddable": bool(row["embeddable"]),
            "created_by_nickname": row["created_by_nickname"],
            "created_at": row["created_at"],
            "dislike_count": row["dislike_count"],
            "disliked_by_me": bool(row["disliked_by_me"]),
            "can_delete": viewer_is_admin or row["created_by"] == viewer_id,
        })
    return items


def _item_or_404(
    conn: sqlite3.Connection, song_id: str, church: str, viewer_id: str, viewer_is_admin: bool
) -> dict:
    for item in _ranked_items(conn, church, viewer_id, viewer_is_admin):
        if item["id"] == song_id:
            return item
    raise DislikeNotFound("해당 곡을 찾을 수 없습니다.")


def list_dislikes(church: str, viewer_id: str, viewer_is_admin: bool = False) -> list[dict]:
    with _connect() as conn:
        return _ranked_items(conn, church, viewer_id, viewer_is_admin)


def find_by_video(church: str, video_id: str) -> Optional[dict]:
    with _connect() as conn:
        row = conn.execute(
            "SELECT id, title, author FROM disliked_songs WHERE church = ? AND video_id = ?",
            (church, video_id),
        ).fetchone()
    return dict(row) if row else None


def create_or_vote(
    *,
    church: str,
    user_id: str,
    video_id: str,
    source: str,
    title: str = "",
    author: str = "",
    embeddable: bool = True,
    viewer_is_admin: bool = False,
) -> tuple[dict, bool, bool]:
    """곡을 등록하고 등록자의 싫어요 1표를 넣는다. 이미 있으면 표만 더한다.

    반환: (item, created, already_voted)
    """
    if not _VIDEO_ID_RE.match(video_id or ""):
        raise DislikeError("YouTube 영상 ID가 올바르지 않습니다.")
    if source not in (SOURCE_YOUTUBE, SOURCE_YOUTUBE_MUSIC):
        source = SOURCE_YOUTUBE
    title = (title or "").strip()[:MAX_TITLE_LEN]
    author = (author or "").strip()[:100]
    now = _now_iso()

    with _connect() as conn:
        row = conn.execute(
            "SELECT id FROM disliked_songs WHERE church = ? AND video_id = ?",
            (church, video_id),
        ).fetchone()
        created = False
        if row is None:
            song_id = uuid.uuid4().hex
            try:
                conn.execute(
                    """
                    INSERT INTO disliked_songs
                        (id, church, video_id, source, url, title, author, embeddable, created_by, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (song_id, church, video_id, source, canonical_url(video_id, source),
                     title, author, 1 if embeddable else 0, user_id, now),
                )
                created = True
            except sqlite3.IntegrityError:
                # 동시에 같은 영상이 등록된 경우 — 기존 항목에 표만 더한다
                song_id = conn.execute(
                    "SELECT id FROM disliked_songs WHERE church = ? AND video_id = ?",
                    (church, video_id),
                ).fetchone()["id"]
        else:
            song_id = row["id"]
            # 기존 항목의 비어 있는 메타데이터만 채운다 (오프라인 등록 후 보완)
            conn.execute(
                """
                UPDATE disliked_songs
                SET title = CASE WHEN title = '' THEN ? ELSE title END,
                    author = CASE WHEN author = '' THEN ? ELSE author END
                WHERE id = ?
                """,
                (title, author, song_id),
            )

        already_voted = conn.execute(
            "SELECT 1 FROM disliked_song_votes WHERE song_id = ? AND user_id = ?",
            (song_id, user_id),
        ).fetchone() is not None
        if not already_voted:
            conn.execute(
                "INSERT INTO disliked_song_votes (song_id, user_id, created_at) VALUES (?, ?, ?)",
                (song_id, user_id, now),
            )
        item = _item_or_404(conn, song_id, church, user_id, viewer_is_admin)
    return item, created, already_voted


def set_vote(
    song_id: str, church: str, user_id: str, voted: bool, viewer_is_admin: bool = False
) -> dict:
    """싫어요 표를 넣거나(voted=True) 뺀다(False). 멱등 — 같은 요청을 반복해도 결과가 같다."""
    with _connect() as conn:
        exists = conn.execute(
            "SELECT 1 FROM disliked_songs WHERE id = ? AND church = ?", (song_id, church)
        ).fetchone()
        if not exists:
            raise DislikeNotFound("해당 곡을 찾을 수 없습니다.")
        if voted:
            conn.execute(
                "INSERT OR IGNORE INTO disliked_song_votes (song_id, user_id, created_at) VALUES (?, ?, ?)",
                (song_id, user_id, _now_iso()),
            )
        else:
            conn.execute(
                "DELETE FROM disliked_song_votes WHERE song_id = ? AND user_id = ?",
                (song_id, user_id),
            )
        return _item_or_404(conn, song_id, church, user_id, viewer_is_admin)


def delete_dislike(song_id: str, church: str, user_id: str, is_admin: bool = False) -> None:
    """등록자 또는 관리자만 삭제할 수 있다. 투표 기록도 함께 지운다."""
    with _connect() as conn:
        row = conn.execute(
            "SELECT created_by FROM disliked_songs WHERE id = ? AND church = ?",
            (song_id, church),
        ).fetchone()
        if row is None:
            raise DislikeNotFound("해당 곡을 찾을 수 없습니다.")
        if row["created_by"] != user_id and not is_admin:
            raise DislikeForbidden("등록한 사람 또는 관리자만 삭제할 수 있습니다.")
        conn.execute("DELETE FROM disliked_song_votes WHERE song_id = ?", (song_id,))
        conn.execute("DELETE FROM disliked_songs WHERE id = ?", (song_id,))
