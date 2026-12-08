"""태그 / 싫어요 게시판 API 스모크 테스트 — 실제 세션 쿠키로 라우터·인증·교회 분리 확인."""
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from fastapi.testclient import TestClient  # noqa: E402

from server.app.services.dislike_service import VideoMeta  # noqa: E402

VID = "dQw4w9WgXcQ"


@pytest.fixture
def env(tmp_path, monkeypatch):
    import server.app.services.db as db_mod
    import server.app.services.auth_service as auth_svc
    import server.app.services.dislike_service as dislike_svc
    from server.app.main import create_app

    path = str(tmp_path / "api.db")
    monkeypatch.setattr(db_mod, "history_db_path", lambda: path)
    monkeypatch.setattr(auth_svc, "history_db_path", lambda: path)  # 이름으로 import된 참조
    monkeypatch.setattr(auth_svc, "ADMIN_USERS", frozenset({"admin1"}))
    db_mod.init_history_db()

    meta = {"value": VideoMeta("ok", title="유튜브 제목", author="채널")}
    monkeypatch.setattr(dislike_svc, "fetch_oembed", lambda video_id, timeout=4.0: meta["value"])

    users = {"u1": "A교회", "u2": "A교회", "admin1": "A교회", "b1": "B교회"}
    tokens = {}
    for uid, church in users.items():
        auth_svc.create_user(uid, church, f"{uid}-닉", "pw-123456")
        tokens[uid] = auth_svc.create_session(uid)

    app = create_app()

    def client(uid=None):
        c = TestClient(app)
        if uid:
            c.cookies.set("session", tokens[uid])
        return c

    return {"client": client, "meta": meta}


# ── 태그 ──────────────────────────────────────────────────────────────────────

def test_tags_read_is_public_write_requires_login(env):
    anon = env["client"]()
    assert anon.get("/api/tags").status_code == 200
    assert anon.get("/api/songs/tags", params={"title": "곡"}).json()["tags"] == []
    assert anon.get("/api/songs/tags", params={"title": " "}).status_code == 400
    r = anon.patch("/api/songs/tags", json={"title": "곡", "add": ["경배"]})
    assert r.status_code == 401


def test_tags_patch_flow(env):
    c = env["client"]("u1")
    r = c.patch("/api/songs/tags", json={"title": "주의 은혜라, Your Grace", "add": ["#경배", "CCM"]})
    assert r.status_code == 200
    body = r.json()
    assert body["tags"] == ["경배", "CCM"] and body["song_key"] == "주의 은혜라"

    r = c.patch("/api/songs/tags", json={"title": "주의 은혜라", "remove": ["ccm"]})
    assert r.json()["tags"] == ["경배"]

    assert env["client"]().get("/api/songs/tags", params={"title": "주의  은혜라"}).json()["tags"] == ["경배"]
    assert env["client"]().get("/api/tags").json()["items"] == [{"tag": "경배", "count": 1}]


def test_tags_patch_validation(env):
    c = env["client"]("u1")
    assert c.patch("/api/songs/tags", json={"title": "", "add": ["a"]}).status_code == 400
    assert c.patch("/api/songs/tags", json={"title": "곡", "add": "a"}).status_code == 400
    assert c.patch("/api/songs/tags", json={"title": "곡", "add": ["가" * 21]}).status_code == 400
    r = c.patch("/api/songs/tags", json={"title": "곡", "add": [f"t{i}" for i in range(16)]})
    assert r.status_code == 400 and "최대" in r.json()["detail"]
    assert c.patch("/api/songs/tags", content=b"not json",
                   headers={"Content-Type": "application/json"}).status_code == 400


# ── 싫어요 게시판 ─────────────────────────────────────────────────────────────

def test_dislikes_require_login(env):
    anon = env["client"]()
    assert anon.get("/api/dislikes").status_code == 401
    assert anon.post("/api/dislikes", json={"url": f"https://youtu.be/{VID}"}).status_code == 401
    assert anon.put("/api/dislikes/x/vote").status_code == 401


def test_dislike_full_flow(env):
    u1, u2 = env["client"]("u1"), env["client"]("u2")

    r = u1.post("/api/dislikes", json={"url": "https://example.com/video"})
    assert r.status_code == 400

    r = u1.post("/api/dislikes", json={"url": f"https://youtu.be/{VID}?si=abc"})
    assert r.status_code == 200
    body = r.json()
    assert body["created"] is True and body["already_voted"] is False
    item = body["item"]
    assert item["title"] == "유튜브 제목" and item["author"] == "채널"
    assert item["dislike_count"] == 1 and item["embeddable"] is True
    sid = item["id"]

    # 같은 영상을 다른 형태의 링크로 등록 → 중복 없이 u2의 표만 추가
    r = u2.post("/api/dislikes", json={"url": f"https://music.youtube.com/watch?v={VID}"})
    assert r.json()["created"] is False and r.json()["item"]["dislike_count"] == 2

    r = u2.delete(f"/api/dislikes/{sid}/vote")
    assert r.status_code == 200 and r.json()["item"]["dislike_count"] == 1
    r = u2.put(f"/api/dislikes/{sid}/vote")
    assert r.json()["item"]["disliked_by_me"] is True

    listing = u2.get("/api/dislikes").json()
    assert listing["count"] == 1
    assert listing["items"][0]["can_delete"] is False
    assert listing["items"][0]["created_by_nickname"] == "u1-닉"

    assert u2.delete(f"/api/dislikes/{sid}").status_code == 403
    assert u1.delete(f"/api/dislikes/{sid}").status_code == 200
    assert u1.get("/api/dislikes").json()["count"] == 0


def test_user_title_overrides_oembed_title(env):
    r = env["client"]("u1").post("/api/dislikes", json={"url": f"youtu.be/{VID}", "title": "내가 정한 제목"})
    assert r.json()["item"]["title"] == "내가 정한 제목"


def test_dislike_oembed_not_found_rejected(env):
    env["meta"]["value"] = VideoMeta("not_found")
    r = env["client"]("u1").post("/api/dislikes", json={"url": f"https://youtu.be/{VID}"})
    assert r.status_code == 400
    assert env["client"]("u1").get("/api/dislikes").json()["count"] == 0


def test_dislike_not_embeddable_and_offline(env):
    env["meta"]["value"] = VideoMeta("not_embeddable")
    item = env["client"]("u1").post("/api/dislikes", json={"url": f"https://youtu.be/{VID}"}).json()["item"]
    assert item["embeddable"] is False

    env["meta"]["value"] = VideoMeta("unknown")
    r = env["client"]("u1").post("/api/dislikes", json={"url": "https://youtu.be/9bZkp7q19f0"})
    assert r.status_code == 200 and r.json()["item"]["title"] == ""


def test_dislike_church_isolation_and_admin(env):
    sid = env["client"]("u1").post("/api/dislikes", json={"url": f"https://youtu.be/{VID}"}).json()["item"]["id"]
    b1 = env["client"]("b1")
    assert b1.get("/api/dislikes").json()["count"] == 0
    assert b1.put(f"/api/dislikes/{sid}/vote").status_code == 404
    assert b1.delete(f"/api/dislikes/{sid}").status_code == 404

    admin = env["client"]("admin1")
    assert admin.get("/api/dislikes").json()["items"][0]["can_delete"] is True
    assert admin.delete(f"/api/dislikes/{sid}").status_code == 200
