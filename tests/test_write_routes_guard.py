"""손님이 바꿀 수 없는 경로 — 가사 쓰기는 로그인, FLO 찾기는 횟수 제한(저장은 로그인 사용자만),
템플릿 업로드·삭제·기본값은 로그인 (2026-12-27 보안 점검 H1·H2·H4 — 그 전에는 셋 다 로그인 없이 됐다)."""
import os
import sqlite3
import sys
import threading
import urllib.parse
from types import SimpleNamespace

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from fastapi.testclient import TestClient  # noqa: E402
from starlette.requests import Request  # noqa: E402

CF_PEER = ("162.158.0.10", 443)  # 운영에서 서버가 보는 주소는 Cloudflare 주소다 (162.158.0.0/15)
LYRICS = "꽃들도 구름도 바람도\n찬양하라 찬양하라"
UPLOAD = "/api/templates/upload"


@pytest.fixture
def env(tmp_path, monkeypatch):
    import server.app.api.templates as templates_api
    import server.app.services.auth_service as auth_svc
    import server.app.services.db as db_mod
    import server.app.services.lyrics_service as lyrics_svc
    import server.app.services.settings_service as settings_svc
    import server.app.services.template_service as template_svc
    from server.app.api.rate_limit import limiter
    from server.app.main import create_app
    from server.app.services import flo_lyrics

    path = str(tmp_path / "api.db")
    monkeypatch.setattr(db_mod, "history_db_path", lambda: path)
    monkeypatch.setattr(auth_svc, "history_db_path", lambda: path)  # 이름으로 import된 참조
    monkeypatch.setattr(lyrics_svc, "history_db_path", lambda: path)
    db_mod.init_history_db()

    template_root = tmp_path / "templates"
    template_root.mkdir()
    monkeypatch.setattr(template_svc, "_server_template_dir", lambda: str(template_root))
    monkeypatch.setattr(settings_svc, "_SETTINGS_PATH", str(tmp_path / "app_settings.json"))
    monkeypatch.setattr(
        templates_api, "validate_template",
        lambda p: SimpleNamespace(compatible=True, issues=[], warnings=[], layout_names=[]),
    )

    flo_threads: list[str] = []

    def fake_flo(title):
        flo_threads.append(threading.current_thread().name)
        return LYRICS if title == "꽃들도" else None

    monkeypatch.setattr(flo_lyrics, "download_lyrics", fake_flo)

    auth_svc.create_user("u1", "A교회", "u1-닉", "pw-123456", "u1@example.com")
    token = auth_svc.create_session("u1")

    limiter.reset()
    monkeypatch.setattr(limiter, "enabled", True)
    app = create_app()

    def client(uid=None, ip=None):
        """ip를 주면 Cloudflare를 거친 그 사람의 요청 (CF-Connecting-IP)."""
        c = TestClient(app, client=CF_PEER, headers={"CF-Connecting-IP": ip} if ip else None)
        if uid:
            c.cookies.set("session", token)
        return c

    def lyrics_source(title):
        with sqlite3.connect(path) as conn:
            row = conn.execute("SELECT source FROM lyrics_catalog WHERE display_title = ?", (title,)).fetchone()
        return row[0] if row else None

    yield SimpleNamespace(client=client, lyrics_source=lyrics_source, flo_threads=flo_threads, template_root=template_root)
    limiter.reset()


def _request(peer, cf_ip=None):
    headers = [(b"cf-connecting-ip", cf_ip.encode())] if cf_ip is not None else []
    return Request({"type": "http", "client": (peer, 1234), "headers": headers})


def test_client_ip_trusts_the_cloudflare_header_only_from_cloudflare():
    from server.app.api.rate_limit import client_ip

    assert client_ip(_request("162.158.0.10", "203.0.113.7")) == "203.0.113.7"
    assert client_ip(_request("2606:4700::1", "2001:db8::5")) == "2001:db8::5"
    # 서버로 바로 온 요청 — 헤더는 아무나 넣을 수 있으니 그 주소로 센다
    assert client_ip(_request("198.51.100.9", "203.0.113.7")) == "198.51.100.9"
    assert client_ip(_request("162.158.0.10", "아무 값")) == "162.158.0.10"
    assert client_ip(_request("162.158.0.10")) == "162.158.0.10"


def test_lyrics_writes_need_login(env):
    guest = env.client()
    for path in ("/lyrics", "/api/lyrics"):
        assert guest.post(path, json={"title": "새 곡", "lyrics": LYRICS}).status_code == 401
    assert guest.post("/api/lyrics/bulk", json={"items": [{"title": "새 곡", "lyrics": LYRICS}]}).status_code == 401
    assert env.lyrics_source("새 곡") is None

    member = env.client("u1")
    assert member.post("/lyrics", json={"title": "새 곡", "lyrics": LYRICS}).status_code == 200
    assert env.lyrics_source("새 곡") == "manual"
    r = member.post("/api/lyrics/bulk", json={"items": [{"title": "다른 곡", "sequence": "V1"}]})
    assert r.status_code == 200 and r.json()["saved"] == 1
    # 읽기는 그대로 누구나
    assert guest.get("/api/lyrics/by-title", params={"title": "새 곡"}).status_code == 200


def test_flo_lyrics_are_saved_only_for_members_and_found_off_the_ppt_thread(env):
    guest = env.client(ip="203.0.113.1")
    r = guest.post("/api/lyrics/download", json={"title": "꽃들도"})
    assert r.status_code == 200 and r.json() == {"found": True, "lyrics": LYRICS, "title": "꽃들도"}
    assert env.lyrics_source("꽃들도") is None  # 손님이 찾은 가사는 화면에만

    member = env.client("u1", ip="203.0.113.2")
    assert member.post("/api/lyrics/download", json={"title": "꽃들도"}).json()["found"] is True
    assert env.lyrics_source("꽃들도") == "flo"
    # PPT·송리스트 카드 생성 스레드(state.executor)가 아니라 FLO 전용 스레드에서 찾는다
    assert len(env.flo_threads) == 2 and all(n.startswith("flo-lyrics") for n in env.flo_threads)


def test_flo_lookups_are_limited_per_person(env):
    one = env.client(ip="203.0.113.1")
    for _ in range(10):
        assert one.post("/api/lyrics/download", json={"title": "없는 곡"}).status_code == 200
    r = one.post("/api/lyrics/download", json={"title": "없는 곡"})
    assert r.status_code == 429 and "잠시 후" in r.json()["detail"]
    # Cloudflare 주소가 아니라 사람마다 센다 — 다른 사람은 그대로 된다
    assert env.client(ip="203.0.113.2").post("/api/lyrics/download", json={"title": "없는 곡"}).status_code == 200


def test_flo_lookups_are_limited_for_the_whole_server(env):
    for i in range(30):
        assert env.client(ip=f"203.0.113.{i + 1}").post("/api/lyrics/download", json={"title": "없는 곡"}).status_code == 200
    assert env.client(ip="198.51.100.1").post("/api/lyrics/download", json={"title": "없는 곡"}).status_code == 429


def _upload(client, name="우리템플릿.pptx", data=b"pptx-bytes"):
    return client.post(UPLOAD, files={"file": (name, data, "application/octet-stream")})


def test_template_changes_need_login(env):
    guest = env.client()
    assert guest.get("/api/templates").status_code == 200
    assert guest.get("/api/templates/default").json()["template_id"] is None
    assert _upload(guest).status_code == 401
    assert guest.put("/api/templates/default", json={"template_id": None}).status_code == 401
    assert guest.delete("/api/templates/" + urllib.parse.quote("우리템플릿")).status_code == 401
    assert not list(env.template_root.rglob("*.pptx"))

    member = env.client("u1")
    r = _upload(member)
    assert r.status_code == 200 and r.json()["scope"] == "church_A교회"
    assert member.put("/api/templates/default", json={"template_id": "우리템플릿"}).json()["template_id"] == "우리템플릿"
    assert guest.get("/api/templates/default").json()["template_id"] is None  # 손님 기본값은 그대로
    assert {t["id"] for t in guest.get("/api/templates").json()["templates"]} == set()  # 교회 템플릿은 손님 목록에 없다
    assert member.delete("/api/templates/" + urllib.parse.quote("우리템플릿")).status_code == 200


def test_template_upload_size_and_disk_limits(env, monkeypatch):
    import server.app.api.templates as templates_api

    member = env.client("u1")
    monkeypatch.setattr(templates_api, "MAX_UPLOAD_BYTES", 100)
    r = _upload(member, data=b"x" * 101)
    assert r.status_code == 413 and "MB까지" in r.json()["detail"]
    assert _upload(member, data=b"x" * 100).status_code == 200

    monkeypatch.setattr(templates_api, "MIN_FREE_DISK_BYTES", 1 << 60)  # 디스크가 거의 찼다고 치면
    r = _upload(member, name="큰템플릿.pptx")
    assert r.status_code == 507 and "저장 공간" in r.json()["detail"]
    assert not list(env.template_root.rglob("큰템플릿.pptx"))


def test_template_uploads_are_limited_per_person(env):
    member = env.client("u1", ip="203.0.113.1")
    for i in range(10):
        assert _upload(member, name=f"t{i}.pptx").status_code == 200
    assert _upload(member, name="t10.pptx").status_code == 429
