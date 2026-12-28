"""그래프 데이터 API — 곡 사용 기록(song_usage_events) 기반, 교회별 lastUsed·최근 사용 순위 포함.

곡은 song_key로 묶고 이름은 곡 마스터(songs)의 제목을 쓴다 — '거룩 영원히'와 '거룩영원히'는 한 노드다.
"""
from __future__ import annotations

import datetime
import sqlite3
import time

from fastapi import APIRouter, Depends, Query

from server.app.api.deps import get_optional_auth_context, require_user
from server.app.models.auth import AuthContext
# 모듈 참조로 호출해야 테스트에서 db.history_db_path 하나만 바꿔도 반영된다.
from server.app.services import db as _db

router = APIRouter()

_KST = datetime.timezone(datetime.timedelta(hours=9))
_YEAR_FROM = 2020

# 사용 기록 TTL 캐시 — 이력이 바뀌면 invalidate_graph_cache()로 바로, 아니어도 최대 5분 후 반영
_USAGE_CACHE_TTL = 300
_usage_cache: tuple[float, list] | None = None  # (monotonic_ts, weeks)


def _load_usage(year_from: int = _YEAR_FROM) -> list[dict]:
    """주(교회·날짜)별 사용 곡 — [{church, week_end_date, songs: [(song_key, 제목), …]}], 최근 주부터."""
    min_date = datetime.date(year_from, 1, 1).isoformat()
    with sqlite3.connect(_db.history_db_path()) as conn:
        rows = conn.execute(
            """
            SELECT e.church, e.week_end_date, e.song_key, COALESCE(s.display_title, e.title)
            FROM song_usage_events e
            LEFT JOIN songs s ON s.song_key = e.song_key
            WHERE e.week_end_date >= ?
            ORDER BY e.week_end_date DESC, e.church, e.id
            """,
            (min_date,),
        ).fetchall()
    weeks: dict[tuple[str, str], list[tuple[str, str]]] = {}
    for church, week_end_date, song_key, title in rows:
        weeks.setdefault((church, week_end_date), []).append((song_key, title))
    return [
        {"church": church, "week_end_date": week_end_date, "songs": songs}
        for (church, week_end_date), songs in weeks.items()
    ]


def _get_usage() -> list:
    global _usage_cache
    now = time.monotonic()
    if _usage_cache and now - _usage_cache[0] < _USAGE_CACHE_TTL:
        return _usage_cache[1]
    data = _load_usage()
    _usage_cache = (now, data)
    return data


def invalidate_graph_cache() -> None:
    """이력 변경 시 그래프 캐시를 즉시 무효화한다."""
    global _usage_cache
    _usage_cache = None


def _today_kst() -> datetime.date:
    return datetime.datetime.now(_KST).date()


def _recency(last_used: dict[str, str], keys) -> dict[str, float]:
    """최근 사용 순 → 0..1 (1 = 가장 최근 주, 0 = 가장 오래된 주·쓴 적 없음).

    마지막으로 쓴 날짜를 최근 순으로 줄 세운 순위(같은 주에 쓴 곡은 같은 순위)를 고르게 나눈다.
    """
    dates = sorted(set(last_used.values()), reverse=True)
    rank = {d: i for i, d in enumerate(dates)}
    span = max(1, len(dates) - 1)
    return {k: 1.0 - rank[last_used[k]] / span if k in last_used else 0.0 for k in keys}


def _d_label(date_str: str) -> str:
    try:
        last = datetime.date.fromisoformat(date_str)
    except ValueError:
        return ""
    days = (_today_kst() - last).days
    return f"D+{days}" if days >= 0 else f"D{days}"


@router.get("/api/graph")
def get_graph(auth: AuthContext = Depends(get_optional_auth_context)):
    """
    전체 교회의 곡 사용 기록으로 노드(곡)·엣지(같은 주에 함께 부른 곡)를 계산하고,
    로그인 사용자는 교회 기준 마지막 사용일을 포함해 반환한다.
    노드 weight = 사용한 주 수 (한 주에 같은 곡을 두 번 불러도 한 번).
    노드 recency = 최근 사용 순위 0..1 (그래프 색) — 로그인 사용자는 내 교회 기록, 손님·기록이 없는 교회는 전체 기록 기준.
    """
    weeks = _get_usage()

    titles: dict[str, str] = {}             # song_key → 곡 제목 (노드 id)
    node_weight: dict[str, int] = {}
    edge_weight: dict[tuple[str, str], int] = {}
    church_last_used: dict[str, str] = {}   # song_key → 최근 week_end_date (해당 교회)
    all_last_used: dict[str, str] = {}      # song_key → 최근 week_end_date (전체)

    user_church = auth.church if auth.mode == "user" else None

    for week in weeks:
        date_str = week["week_end_date"]
        keys: list[str] = []
        for song_key, title in week["songs"]:
            titles.setdefault(song_key, title)
            if song_key not in keys:
                keys.append(song_key)

        for key in keys:
            node_weight[key] = node_weight.get(key, 0) + 1
            if date_str > all_last_used.get(key, ""):
                all_last_used[key] = date_str
            if user_church and week["church"] == user_church:
                prev = church_last_used.get(key)
                if not prev or date_str > prev:
                    church_last_used[key] = date_str

        for i in range(len(keys)):
            for j in range(i + 1, len(keys)):
                pair = tuple(sorted((titles[keys[i]], titles[keys[j]])))
                edge_weight[pair] = edge_weight.get(pair, 0) + 1

    recency = _recency(church_last_used or all_last_used, node_weight)

    nodes = []
    for key, weight in node_weight.items():
        if user_church:
            last_date = church_last_used.get(key)
            if last_date:
                last_used = {
                    "visible": True,
                    "date": last_date,
                    "dLabel": _d_label(last_date),
                }
            else:
                last_used = {"visible": True, "date": None, "dLabel": None}
        else:
            last_used = {"visible": False, "date": None, "dLabel": None}

        nodes.append({
            "id": titles[key],
            "weight": weight,
            "lastUsed": last_used,
            "recency": round(recency[key], 4),
        })

    edges = [
        {"source": a, "target": b, "weight": w}
        for (a, b), w in edge_weight.items()
    ]

    return {"nodes": nodes, "edges": edges}


@router.get("/api/stats/songs")
def get_year_songs(
    year: int = Query(..., ge=2000, le=2100),
    auth: AuthContext = Depends(require_user),
):
    """
    내 교회가 한 해 동안 부른 곡 — 연간 결산(재미로 보는 통계)이 쓴다. 로그인 필요.
    곡은 그래프와 같이 song_key로 묶고(합친 곡은 하나) 이름은 곡 마스터 제목.
    count = 그 해에 부른 주 수 (한 주에 두 번 불러도 한 번). 아직 오지 않은 주(미리 적어 둔 셋리스트)는 빼고 센다.
    많이 부른 순, 같으면 최근에 부른 곡 먼저, 그다음 제목 순.
    """
    today = _today_kst().isoformat()
    start, end = f"{year:04d}-01-01", f"{year:04d}-12-31"
    titles: dict[str, str] = {}
    counts: dict[str, int] = {}
    last_used: dict[str, str] = {}
    weeks = 0
    for week in _get_usage():
        date_str = week["week_end_date"] or ""
        if week["church"] != auth.church or not (start <= date_str <= end) or date_str > today:
            continue
        weeks += 1
        seen: set[str] = set()
        for song_key, title in week["songs"]:
            titles.setdefault(song_key, title)
            if song_key in seen:
                continue
            seen.add(song_key)
            counts[song_key] = counts.get(song_key, 0) + 1
            if date_str > last_used.get(song_key, ""):
                last_used[song_key] = date_str
    keys = sorted(counts, key=lambda k: titles[k])
    keys.sort(key=lambda k: last_used[k], reverse=True)
    keys.sort(key=lambda k: counts[k], reverse=True)
    return {
        "year": year,
        "weeks": weeks,
        "songs": [{"title": titles[k], "count": counts[k], "last_used": last_used[k]} for k in keys],
    }
