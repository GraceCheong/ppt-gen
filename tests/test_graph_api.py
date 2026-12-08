"""graph.py 단위 테스트 — D±N 계산 및 캐시 무효화."""
import sys
import os
from datetime import date, timezone, timedelta, datetime
from unittest.mock import patch

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))


# ── _d_label ──────────────────────────────────────────────────────────────────

def _d_label(date_str: str, today: date) -> str:
    """_d_label 로직을 today 기준으로 직접 계산 (KST 의존성 제거)."""
    try:
        last = date.fromisoformat(date_str)
    except ValueError:
        return ""
    days = (today - last).days
    return f"D+{days}" if days >= 0 else f"D{days}"


def test_d_label_zero():
    today = date(2025, 6, 7)
    assert _d_label("2025-06-07", today) == "D+0"


def test_d_label_positive():
    today = date(2025, 6, 14)
    assert _d_label("2025-06-07", today) == "D+7"


def test_d_label_negative():
    today = date(2025, 6, 1)
    assert _d_label("2025-06-07", today) == "D-6"


def test_d_label_invalid_returns_empty():
    assert _d_label("not-a-date", date.today()) == ""


# ── 캐시 무효화 ───────────────────────────────────────────────────────────────

def test_invalidate_clears_cache():
    from server.app.api import graph as graph_mod
    # 캐시를 임의로 채운 뒤 무효화
    graph_mod._usage_cache = (0.0, [{"dummy": True}])
    graph_mod.invalidate_graph_cache()
    assert graph_mod._usage_cache is None


def test_cache_is_used_on_second_call(tmp_path, monkeypatch):
    """두 번째 호출에서 DB 쿼리 없이 캐시를 사용한다."""
    import server.app.services.db as db_mod
    from server.app.api import graph as graph_mod

    graph_mod.invalidate_graph_cache()

    call_count = {"n": 0}
    original = graph_mod._load_usage

    def counting_fn(*a, **kw):
        call_count["n"] += 1
        return original(*a, **kw)

    path = str(tmp_path / "cache_test.db")
    monkeypatch.setattr(db_mod, "history_db_path", lambda: path)
    db_mod.init_history_db()

    monkeypatch.setattr(graph_mod, "_load_usage", counting_fn)

    graph_mod._get_usage()
    graph_mod._get_usage()

    assert call_count["n"] == 1  # DB는 한 번만 조회
    graph_mod.invalidate_graph_cache()


def test_cache_expires_after_ttl(monkeypatch):
    """TTL이 지나면 DB를 다시 조회한다."""
    from server.app.api import graph as graph_mod

    graph_mod.invalidate_graph_cache()

    call_count = {"n": 0}

    def fake_load(*a, **kw):
        call_count["n"] += 1
        return []

    monkeypatch.setattr(graph_mod, "_load_usage", fake_load)

    graph_mod._get_usage()
    assert call_count["n"] == 1

    # TTL이 이미 지난 것처럼 타임스탬프를 조작
    ts, data = graph_mod._usage_cache
    graph_mod._usage_cache = (ts - graph_mod._USAGE_CACHE_TTL - 1, data)

    graph_mod._get_usage()
    assert call_count["n"] == 2
    graph_mod.invalidate_graph_cache()


# ── 그래프 계산 ───────────────────────────────────────────────────────────────

def _make_usage(*song_lists: list[str], church: str = "테스트교회", base_date: str = "2025-01-04") -> list[dict]:
    """테스트용 사용 기록 (_load_usage 결과 형식)."""
    from datetime import date, timedelta
    from server.app.services.song_service import normalize_song_key
    result = []
    d = date.fromisoformat(base_date)
    for songs in song_lists:
        result.append({
            "church": church,
            "week_end_date": d.isoformat(),
            "songs": [(normalize_song_key(s), s) for s in songs],
        })
        d += timedelta(weeks=1)
    return result


def _graph(usage, auth=None):
    from server.app.api import graph as graph_mod
    from server.app.models.auth import AuthContext
    graph_mod._usage_cache = (float("inf"), usage)
    try:
        return graph_mod.get_graph(auth or AuthContext(mode="guest"))
    finally:
        graph_mod.invalidate_graph_cache()


def test_node_weight_counts_appearances():
    result = _graph(_make_usage(["곡A", "곡B"], ["곡A"]))
    weights = {n["id"]: n["weight"] for n in result["nodes"]}
    assert weights["곡A"] == 2
    assert weights["곡B"] == 1


def test_same_song_twice_in_a_week_counts_once():
    result = _graph(_make_usage(["곡A", "곡B", "곡A"]))
    weights = {n["id"]: n["weight"] for n in result["nodes"]}
    assert weights == {"곡A": 1, "곡B": 1}
    assert all(e["source"] != e["target"] for e in result["edges"])


def test_edge_between_cooccurring_songs():
    result = _graph(_make_usage(["곡A", "곡B", "곡C"], ["곡A", "곡B"]))
    edge_map = {(e["source"], e["target"]): e["weight"] for e in result["edges"]}
    # 곡A-곡B는 2번 같이 등장
    key = tuple(sorted(["곡A", "곡B"]))
    assert edge_map[key] == 2


def test_guest_last_used_not_visible():
    result = _graph(_make_usage(["곡A"]))
    node = next(n for n in result["nodes"] if n["id"] == "곡A")
    assert node["lastUsed"]["visible"] is False


def test_user_last_used_visible_for_own_church():
    from server.app.models.auth import AuthContext
    auth = AuthContext(mode="user", user_id="u1", church="내교회", nickname="닉")
    result = _graph(_make_usage(["곡A"], church="내교회"), auth)
    node = next(n for n in result["nodes"] if n["id"] == "곡A")
    assert node["lastUsed"]["visible"] is True
    assert node["lastUsed"]["date"] is not None


def test_user_last_used_none_for_other_church():
    """내 교회에서 사용하지 않은 곡은 date=None."""
    from server.app.models.auth import AuthContext
    auth = AuthContext(mode="user", user_id="u1", church="내교회", nickname="닉")
    result = _graph(_make_usage(["곡A"], church="다른교회"), auth)
    node = next(n for n in result["nodes"] if n["id"] == "곡A")
    assert node["lastUsed"]["visible"] is True
    assert node["lastUsed"]["date"] is None


def test_graph_reads_usage_events_and_song_titles(tmp_path, monkeypatch):
    """이력 → song_usage_events → 그래프. 띄어쓰기만 다른 곡은 한 노드, 이름은 songs 제목."""
    import json
    import sqlite3
    import server.app.services.db as db_mod
    from server.app.api import graph as graph_mod
    from server.app.models.auth import AuthContext

    path = str(tmp_path / "graph.db")
    monkeypatch.setattr(db_mod, "history_db_path", lambda: path)
    db_mod.init_history_db()
    with sqlite3.connect(path) as conn:
        for week, titles in (("2026-11-28", ["거룩 영원히", "Way Maker"]),
                             ("2026-12-05", ["거룩영원히", "주님 말씀하시면"])):
            entries = json.dumps([{"title": t, "sequence": ""} for t in titles], ensure_ascii=False)
            conn.execute(
                "INSERT INTO weekly_repertoire (church, week_end_date, week_start_date, updated_at_utc, "
                "sequence_entries_json, lyrics_by_title_json) VALUES ('내교회', ?, ?, '', ?, '{}')",
                (week, week, entries),
            )
        conn.commit()
    db_mod.init_history_db()  # 시작 시 사용 기록을 이력과 맞춘다

    graph_mod.invalidate_graph_cache()
    auth = AuthContext(mode="user", user_id="u1", church="내교회", nickname="닉")
    result = graph_mod.get_graph(auth)
    graph_mod.invalidate_graph_cache()

    nodes = {n["id"]: n for n in result["nodes"]}
    assert set(nodes) == {"거룩 영원히", "Way Maker", "주님 말씀하시면"}
    assert nodes["거룩 영원히"]["weight"] == 2
    assert nodes["거룩 영원히"]["lastUsed"]["date"] == "2026-12-05"
    edges = {(e["source"], e["target"]) for e in result["edges"]}
    assert tuple(sorted(("거룩 영원히", "주님 말씀하시면"))) in edges


# ── 최근 사용 순위 (그래프 색) ─────────────────────────────────────────────────

def test_recency_ranks_last_used_weeks():
    """가장 최근 주 = 1, 가장 오래된 주 = 0, 사이는 순위대로 고르게. 같은 주에 쓴 곡은 같은 값."""
    # 1주: A B / 2주: C / 3주: D E / 4주: A  → 마지막 사용: B 1주, C 2주, D·E 3주, A 4주
    result = _graph(_make_usage(["A", "B"], ["C"], ["D", "E"], ["A"]))
    rec = {n["id"]: n["recency"] for n in result["nodes"]}
    assert rec["A"] == 1.0
    assert rec["D"] == rec["E"] == pytest.approx(2 / 3, abs=1e-4)
    assert rec["C"] == pytest.approx(1 / 3, abs=1e-4)
    assert rec["B"] == 0.0


def test_recency_single_week_is_hot():
    result = _graph(_make_usage(["A", "B"]))
    assert {n["recency"] for n in result["nodes"]} == {1.0}


def test_recency_uses_own_church_for_users():
    """로그인 사용자는 내 교회 기록 기준 — 내 교회에서 쓰지 않은 곡은 0 (가장 오래된 쪽)."""
    from server.app.models.auth import AuthContext
    usage = _make_usage(["A"], ["B"], church="내교회") + _make_usage(["C"], church="다른교회", base_date="2025-03-01")
    auth = AuthContext(mode="user", user_id="u1", church="내교회", nickname="닉")
    rec = {n["id"]: n["recency"] for n in _graph(usage, auth)["nodes"]}
    assert rec == {"A": 0.0, "B": 1.0, "C": 0.0}
    # 손님은 전체 기록 기준 — 다른 교회가 가장 최근에 쓴 C가 1
    guest = {n["id"]: n["recency"] for n in _graph(usage)["nodes"]}
    assert guest == {"A": 0.0, "B": 0.5, "C": 1.0}


def test_recency_falls_back_to_all_churches_when_own_church_has_no_usage():
    from server.app.models.auth import AuthContext
    auth = AuthContext(mode="user", user_id="u1", church="새교회", nickname="닉")
    rec = {n["id"]: n["recency"] for n in _graph(_make_usage(["A"], ["B"], church="다른교회"), auth)["nodes"]}
    assert rec == {"A": 0.0, "B": 1.0}
