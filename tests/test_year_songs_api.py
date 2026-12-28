"""연간 결산용 곡 횟수 API (GET /api/stats/songs) — 내 교회만, 그 해만, 지난 주만, 곡 마스터 기준 (2026-12-28 기획 P1)."""
import datetime
import os
import sqlite3
import sys
from types import SimpleNamespace

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from fastapi.testclient import TestClient  # noqa: E402

TODAY = datetime.date(2026, 12, 28)
# (교회, 토요일, song_key, 그 주에 적은 제목)
USAGE = [
    ("A교회", "2026-12-26", "은혜", "은혜"),
    ("A교회", "2026-12-26", "거룩영원히", "거룩 영원히"),
    ("A교회", "2026-12-26", "은혜", "은혜"),             # 같은 주에 두 번 — 한 번으로 센다
    ("A교회", "2026-12-19", "거룩영원히", "거룩영원히"),   # 띄어쓰기만 다른 제목 — 같은 곡
    ("A교회", "2026-12-19", "나는믿네", "나는 믿네"),
    ("A교회", "2026-06-06", "은혜", "은혜"),
    ("A교회", "2026-01-03", "나는믿네", "나는 믿네"),
    ("A교회", "2026-01-03", "주은혜임을", "주 은혜임을"),
    ("A교회", "2025-12-27", "은혜", "은혜"),             # 지난해 — 빼고
    ("A교회", "2027-01-02", "은혜", "은혜"),             # 아직 오지 않은 주 — 빼고
    ("B교회", "2026-12-26", "은혜", "은혜"),             # 다른 교회 — 빼고
]
MASTER = {"은혜": "은혜", "거룩영원히": "거룩 영원히", "나는믿네": "나는 믿네", "주은혜임을": "주 은혜임을"}


@pytest.fixture
def env(tmp_path, monkeypatch):
    import server.app.services.auth_service as auth_svc
    import server.app.services.db as db_mod
    from server.app.api import graph as graph_mod
    from server.app.main import create_app

    path = str(tmp_path / "api.db")
    monkeypatch.setattr(db_mod, "history_db_path", lambda: path)
    monkeypatch.setattr(auth_svc, "history_db_path", lambda: path)
    db_mod.init_history_db()
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    with sqlite3.connect(path) as conn:
        for key, title in MASTER.items():
            conn.execute(
                "INSERT OR REPLACE INTO songs (song_key, display_title, source, created_at, updated_at) VALUES (?, ?, 'repertoire', ?, ?)",
                (key, title, now, now),
            )
        for church, date, key, title in USAGE:
            conn.execute(
                "INSERT INTO song_usage_events (church, week_end_date, song_key, title, used_date, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                (church, date, key, title, date, now),
            )
    monkeypatch.setattr(graph_mod, "_today_kst", lambda: TODAY)
    graph_mod.invalidate_graph_cache()

    auth_svc.create_user("u1", "A교회", "u1-닉", "pw-123456", "u1@example.com")
    token = auth_svc.create_session("u1")
    app = create_app()

    def client(login=True):
        c = TestClient(app)
        if login:
            c.cookies.set("session", token)
        return c

    yield SimpleNamespace(client=client)
    graph_mod.invalidate_graph_cache()


def test_counts_weeks_per_song_for_my_church_and_year(env):
    data = env.client().get("/api/stats/songs?year=2026").json()
    assert data["year"] == 2026
    assert data["weeks"] == 4  # 12-26, 12-19, 06-06, 01-03
    assert data["songs"] == [
        {"title": "거룩 영원히", "count": 2, "last_used": "2026-12-26"},  # 곡 이름은 곡 마스터, 같은 날이면 제목 순
        {"title": "은혜", "count": 2, "last_used": "2026-12-26"},
        {"title": "나는 믿네", "count": 2, "last_used": "2026-12-19"},     # 같은 2번이면 최근에 부른 곡 먼저
        {"title": "주 은혜임을", "count": 1, "last_used": "2026-01-03"},
    ]


def test_future_weeks_are_left_out(env):
    data = env.client().get("/api/stats/songs?year=2027").json()
    assert data == {"year": 2027, "weeks": 0, "songs": []}


def test_login_required(env):
    assert env.client(login=False).get("/api/stats/songs?year=2026").status_code == 401


@pytest.mark.parametrize("query", ["", "?year=abc", "?year=1999"])
def test_year_is_validated(env, query):
    assert env.client().get(f"/api/stats/songs{query}").status_code == 422
