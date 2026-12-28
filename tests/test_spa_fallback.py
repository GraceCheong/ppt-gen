"""웹앱 서빙(mount_web_app) — 없는 /api·/auth 주소는 404 JSON, 웹 폴더 밖 파일은 주지 않는다 (2026-12-28 QA B2).

그 전에는 /api/nonexistent도 200과 index.html을 받았다 (QA: 운영에서 스캐너가 /api/.env를 30일에 75번 찾았고 모두 200).
예전 코드는 주소를 그대로 이어 붙여 '..'나 절대 경로로 웹 폴더 밖 파일도 줬다 — 아래 주소는 예전 코드에서 모두 새던 것.
운영은 Caddy가 /api·/auth 같은 주소만 서버로 보내고 dist에 그런 폴더가 없어 새지 않았다.
"""
import os
import sys
import urllib.parse

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


@pytest.fixture
def client(tmp_path):
    from server.app.main import mount_web_app

    dist = tmp_path / "web" / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "privacy").mkdir()
    (dist / "index.html").write_text("<!doctype html><title>app</title>", encoding="utf-8")
    (dist / "privacy" / "index.html").write_text("privacy page", encoding="utf-8")
    (dist / "robots.txt").write_text("User-agent: *", encoding="utf-8")
    (dist / "assets" / "index-abc.js").write_text("console.log(1)", encoding="utf-8")
    (tmp_path / "secret.txt").write_text("SECRET", encoding="utf-8")  # 웹 폴더 밖 — 주면 안 된다

    app = FastAPI()

    @app.get("/api/health")
    def health():
        return {"status": "ok"}

    mount_web_app(app, str(dist))
    c = TestClient(app)
    c.secret_path = str(tmp_path / "secret.txt")
    return c


@pytest.mark.parametrize("path", [
    "/api/nonexistent", "/api/.env", "/api", "/auth/nonexistent", "/auth",
    "/history/nonexistent", "/lyrics/nonexistent",  # 예전 데스크톱 앱용 API 아래 없는 주소
])
def test_unknown_api_paths_are_404_json(client, path):
    res = client.get(path)
    assert res.status_code == 404
    assert res.headers["content-type"].startswith("application/json")
    assert res.json() == {"detail": "Not Found"}


def test_real_api_route_still_wins(client):
    assert client.get("/api/health").json() == {"status": "ok"}


@pytest.mark.parametrize("path", ["/", "/history", "/history/", "/graph/staff", "/graph/year", "/app", "/apiary", "/authors", "/historyx"])
def test_app_pages_get_index_html(client, path):
    res = client.get(path)
    assert res.status_code == 200
    assert "<title>app</title>" in res.text


def test_real_files_are_served(client):
    assert client.get("/robots.txt").text == "User-agent: *"
    assert client.get("/assets/index-abc.js").text == "console.log(1)"
    assert client.get("/privacy/index.html").text == "privacy page"


@pytest.mark.parametrize("path", [
    "/..%2f..%2fsecret.txt",                    # dist/../../secret.txt
    "/privacy/..%2f..%2f..%2fsecret.txt",       # 있는 폴더를 거쳐서
    "/assets/..%2f..%2f..%2fsecret.txt",        # 정적 파일 경로로
    "ABSOLUTE",                                 # //tmp/.../secret.txt — 절대 경로는 os.path.join이 앞을 버린다
])
def test_no_files_outside_the_web_folder(client, path):
    if path == "ABSOLUTE":
        path = "/" + urllib.parse.quote(client.secret_path, safe="")
    res = client.get(path)
    assert "SECRET" not in res.text
