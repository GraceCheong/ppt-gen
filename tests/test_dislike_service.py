"""dislike_service 단위 테스트 — URL 파싱, oEmbed, 투표, 순위, 교회 분리, 권한."""
import io
import json
import os
import sqlite3
import sys
import urllib.error

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from server.app.services import dislike_service as svc  # noqa: E402
from server.app.services.dislike_service import (  # noqa: E402
    DislikeForbidden,
    DislikeNotFound,
    SOURCE_YOUTUBE,
    SOURCE_YOUTUBE_MUSIC,
)

VID = "dQw4w9WgXcQ"
VID2 = "9bZkp7q19f0"
VID3 = "kJQP7kiw5Fk"


@pytest.fixture(autouse=True)
def _db(tmp_path, monkeypatch):
    import server.app.services.db as db_mod
    path = str(tmp_path / "dislikes.db")
    monkeypatch.setattr(db_mod, "history_db_path", lambda: path)
    db_mod.init_history_db()
    with sqlite3.connect(path) as conn:
        for uid, church, nick in [("u1", "A교회", "철수"), ("u2", "A교회", "영희"),
                                  ("u3", "A교회", "민수"), ("b1", "B교회", "비교회")]:
            conn.execute(
                "INSERT INTO users (id, church, nickname, password_hash, created_at, updated_at) "
                "VALUES (?, ?, ?, 'x', 'now', 'now')",
                (uid, church, nick),
            )
        conn.commit()
    return path


def _add(user="u1", church="A교회", video=VID, **kw):
    return svc.create_or_vote(church=church, user_id=user, video_id=video,
                              source=kw.pop("source", SOURCE_YOUTUBE), **kw)


# ── parse_youtube_url ─────────────────────────────────────────────────────────

@pytest.mark.parametrize("url, source", [
    (f"https://www.youtube.com/watch?v={VID}", SOURCE_YOUTUBE),
    (f"https://youtube.com/watch?v={VID}&t=42s", SOURCE_YOUTUBE),
    (f"https://m.youtube.com/watch?app=desktop&v={VID}", SOURCE_YOUTUBE),
    (f"http://youtube.com/watch?v={VID}", SOURCE_YOUTUBE),
    (f"https://youtu.be/{VID}?si=abc123", SOURCE_YOUTUBE),
    (f"youtu.be/{VID}", SOURCE_YOUTUBE),
    (f"www.youtube.com/watch?v={VID}", SOURCE_YOUTUBE),
    (f"https://www.youtube.com/shorts/{VID}?feature=share", SOURCE_YOUTUBE),
    (f"https://www.youtube.com/embed/{VID}?start=10", SOURCE_YOUTUBE),
    (f"https://www.youtube.com/live/{VID}?si=x", SOURCE_YOUTUBE),
    (f"https://www.youtube-nocookie.com/embed/{VID}", SOURCE_YOUTUBE),
    (f"https://www.youtube.com/watch/?v={VID}", SOURCE_YOUTUBE),
    (f"https://music.youtube.com/watch?v={VID}&list=RDAMVM{VID}", SOURCE_YOUTUBE_MUSIC),
    (f"music.youtube.com/watch?v={VID}", SOURCE_YOUTUBE_MUSIC),
    (f"  HTTPS://WWW.YOUTUBE.COM/watch?v={VID}  ", SOURCE_YOUTUBE),
])
def test_parse_valid_urls(url, source):
    assert svc.parse_youtube_url(url) == (VID, source)


@pytest.mark.parametrize("url", [
    "",
    None,
    "   ",
    "https://music.youtube.com/playlist?list=PL1234567890",
    "https://www.youtube.com/playlist?list=PL1234567890",
    "https://www.youtube.com/@somechannel",
    "https://www.youtube.com/channel/UC1234567890",
    "https://www.youtube.com/watch?v=short",
    f"https://www.youtube.com/watch?v={VID}x",
    "https://www.youtube.com/watch",
    f"https://evil.com/watch?v={VID}",
    f"https://youtube.com.evil.com/watch?v={VID}",
    f"https://notyoutu.be/{VID}",
    f"ftp://youtube.com/watch?v={VID}",
    "javascript:alert(1)",
    f"https://www.youtube.com/watch?v={VID}&" + "x" * 600,
    "https://[invalid/watch?v=" + VID,
])
def test_parse_invalid_urls(url):
    assert svc.parse_youtube_url(url) is None


def test_canonical_url():
    assert svc.canonical_url(VID, SOURCE_YOUTUBE) == f"https://www.youtube.com/watch?v={VID}"
    assert svc.canonical_url(VID, SOURCE_YOUTUBE_MUSIC) == f"https://music.youtube.com/watch?v={VID}"


# ── fetch_oembed ──────────────────────────────────────────────────────────────

class _FakeResp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def _http_error(code):
    return urllib.error.HTTPError("https://www.youtube.com/oembed", code, "err", {}, None)


def test_fetch_oembed_ok_and_builds_safe_url(monkeypatch):
    seen = {}

    def fake_urlopen(req, timeout):
        seen["url"] = req.full_url
        seen["timeout"] = timeout
        return _FakeResp(json.dumps({"title": "곡 제목", "author_name": "채널"}).encode())

    monkeypatch.setattr(svc.urllib.request, "urlopen", fake_urlopen)
    meta = svc.fetch_oembed(VID)
    assert (meta.status, meta.title, meta.author) == ("ok", "곡 제목", "채널")
    assert seen["url"].startswith("https://www.youtube.com/oembed?")
    assert f"watch%3Fv%3D{VID}" in seen["url"]
    assert seen["timeout"] == 4.0


@pytest.mark.parametrize("code, status", [
    (401, "not_embeddable"), (403, "not_embeddable"),
    (400, "not_found"), (404, "not_found"),
    (500, "unknown"),
])
def test_fetch_oembed_http_errors(monkeypatch, code, status):
    def fake_urlopen(req, timeout):
        raise _http_error(code)

    monkeypatch.setattr(svc.urllib.request, "urlopen", fake_urlopen)
    assert svc.fetch_oembed(VID).status == status


def test_fetch_oembed_network_error_is_unknown(monkeypatch):
    def fake_urlopen(req, timeout):
        raise urllib.error.URLError("offline")

    monkeypatch.setattr(svc.urllib.request, "urlopen", fake_urlopen)
    assert svc.fetch_oembed(VID).status == "unknown"


def test_fetch_oembed_rejects_bad_id_without_network(monkeypatch):
    def fail(*a, **kw):
        raise AssertionError("network must not be called")

    monkeypatch.setattr(svc.urllib.request, "urlopen", fail)
    assert svc.fetch_oembed("../../etc").status == "not_found"


# ── 등록 / 중복 / 투표 ────────────────────────────────────────────────────────

def test_create_adds_creator_vote():
    item, created, already = _add(title="싫은 노래", author="채널")
    assert created is True and already is False
    assert item["dislike_count"] == 1
    assert item["disliked_by_me"] is True
    assert item["can_delete"] is True
    assert item["rank"] == 1
    assert item["title"] == "싫은 노래"
    assert item["created_by_nickname"] == "철수"
    assert item["url"] == f"https://www.youtube.com/watch?v={VID}"
    assert "created_by" not in item  # 로그인 ID는 노출하지 않음


def test_duplicate_video_counts_as_vote():
    _add(user="u1")
    item, created, already = _add(user="u2", source=SOURCE_YOUTUBE_MUSIC)
    assert created is False and already is False
    assert item["dislike_count"] == 2
    assert item["source"] == SOURCE_YOUTUBE  # 최초 등록 정보 유지
    assert item["can_delete"] is False       # u2는 등록자가 아님

    item, created, already = _add(user="u2")
    assert already is True
    assert item["dislike_count"] == 2
    assert len(svc.list_dislikes("A교회", "u1")) == 1


def test_duplicate_fills_only_missing_metadata():
    _add(title="", author="")
    item, _, _ = _add(user="u2", title="새 제목", author="새 채널")
    assert (item["title"], item["author"]) == ("새 제목", "새 채널")
    item, _, _ = _add(user="u3", title="다른 제목", author="다른 채널")
    assert (item["title"], item["author"]) == ("새 제목", "새 채널")


def test_vote_toggle_is_idempotent():
    item, _, _ = _add(user="u1")
    sid = item["id"]
    assert svc.set_vote(sid, "A교회", "u2", True)["dislike_count"] == 2
    assert svc.set_vote(sid, "A교회", "u2", True)["dislike_count"] == 2
    after = svc.set_vote(sid, "A교회", "u2", False)
    assert after["dislike_count"] == 1 and after["disliked_by_me"] is False
    assert svc.set_vote(sid, "A교회", "u2", False)["dislike_count"] == 1
    # 등록자도 자기 표를 뺄 수 있고, 0표 항목은 목록에 남는다
    assert svc.set_vote(sid, "A교회", "u1", False)["dislike_count"] == 0
    assert len(svc.list_dislikes("A교회", "u1")) == 1


def test_embeddable_flag_round_trip():
    item, _, _ = _add(embeddable=False)
    assert item["embeddable"] is False


# ── 순위 ──────────────────────────────────────────────────────────────────────

def test_competition_ranking_and_tie_break(monkeypatch):
    times = iter(["2026-01-01T00:00:01", "2026-01-01T00:00:02", "2026-01-01T00:00:03",
                  "2026-01-01T00:00:04", "2026-01-01T00:00:05", "2026-01-01T00:00:06"])
    monkeypatch.setattr(svc, "_now_iso", lambda: next(times))
    a, _, _ = _add(user="u1", video=VID)    # 먼저 등록
    b, _, _ = _add(user="u1", video=VID2)
    c, _, _ = _add(user="u1", video=VID3)
    svc.set_vote(b["id"], "A교회", "u2", True)
    svc.set_vote(c["id"], "A교회", "u2", True)

    items = svc.list_dislikes("A교회", "u3")
    assert [(i["video_id"], i["dislike_count"], i["rank"]) for i in items] == [
        (VID2, 2, 1), (VID3, 2, 1), (VID, 1, 3),
    ]
    assert all(i["disliked_by_me"] is False for i in items)


# ── 교회 분리 / 권한 ──────────────────────────────────────────────────────────

def test_church_isolation():
    item, _, _ = _add(user="u1", church="A교회")
    assert svc.list_dislikes("B교회", "b1") == []
    with pytest.raises(DislikeNotFound):
        svc.set_vote(item["id"], "B교회", "b1", True)
    with pytest.raises(DislikeNotFound):
        svc.delete_dislike(item["id"], "B교회", "b1", is_admin=True)
    # 같은 영상을 다른 교회가 등록하면 별도 항목
    other, created, _ = _add(user="b1", church="B교회")
    assert created is True and other["id"] != item["id"]
    assert svc.list_dislikes("A교회", "u1")[0]["dislike_count"] == 1


def test_delete_permissions_and_cascade(_db):
    item, _, _ = _add(user="u1")
    svc.set_vote(item["id"], "A교회", "u2", True)
    with pytest.raises(DislikeForbidden):
        svc.delete_dislike(item["id"], "A교회", "u2", is_admin=False)
    svc.delete_dislike(item["id"], "A교회", "u1", is_admin=False)
    assert svc.list_dislikes("A교회", "u1") == []
    with sqlite3.connect(_db) as conn:
        assert conn.execute("SELECT COUNT(*) FROM disliked_song_votes").fetchone()[0] == 0
    with pytest.raises(DislikeNotFound):
        svc.delete_dislike(item["id"], "A교회", "u1")


def test_admin_can_delete_and_sees_can_delete():
    item, _, _ = _add(user="u1")
    assert svc.list_dislikes("A교회", "u2", viewer_is_admin=True)[0]["can_delete"] is True
    svc.delete_dislike(item["id"], "A교회", "u2", is_admin=True)
    assert svc.list_dislikes("A교회", "u1") == []


def test_invalid_video_id_rejected():
    with pytest.raises(svc.DislikeError):
        _add(video="bad")
