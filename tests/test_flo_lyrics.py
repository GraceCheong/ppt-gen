"""FLO 가사 찾기의 곡 고르기 — 네트워크 없이 가짜 FLO 응답(JSON)으로 확인한다."""
import os
import sys
import urllib.parse

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from server.app.services import flo_lyrics  # noqa: E402
from server.app.services.flo_lyrics import (  # noqa: E402
    download_lyrics, find_lyrics, looks_like_worship, parse_lyrics, parse_search, search_queries, title_key,
)


def _search_body(*rows: tuple[str, str, str]) -> dict:
    tracks = [{"id": int(i), "name": t, "artistList": [{"name": a}], "album": {"title": "앨범"}} for t, a, i in rows]
    return {"code": "2000000", "data": {"list": [{"type": "TRACK", "list": tracks}]}}


def _track_body(lyrics: str) -> dict:
    return {"code": "2000000", "data": {"id": 1, "name": "곡", "lyrics": lyrics}}


WORSHIP = "꽃들도 구름도 바람도\n넓은 바다도\n\n\n찬양하라 찬양하라\n예수를"
POP = "꽃들도 피어나는 봄날에\n너를 생각해"


def _fetcher(pages: dict, log: list[str]):
    def fetch(url: str):
        log.append(url)
        return pages.get(url, {"code": "2000000", "data": {}})
    return fetch


def _search_url(q: str) -> str:
    return flo_lyrics.SEARCH_URL.format(query=urllib.parse.quote(q))


def _track_url(track_id: str) -> str:
    return flo_lyrics.TRACK_URL.format(track_id=track_id)


def _no_sleep(monkeypatch):
    monkeypatch.setattr(flo_lyrics.time, "sleep", lambda s: None)


def test_title_key_ignores_brackets_spacing_and_punctuation():
    assert title_key("꽃들도 (Live)") == title_key("꽃들도") == "꽃들도"
    assert title_key("예수 피를 힘입어") == title_key("예수피를힘입어")
    assert title_key("기대, 그의 안에서") == "기대그의안에서"


def test_search_queries():
    assert search_queries("마음의 예배(찬양의 열기)") == ["마음의 예배(찬양의 열기)", "마음의 예배"]
    assert search_queries("그 맑고 환한 밤중에 3부") == ["그 맑고 환한 밤중에 3부", "그 맑고 환한 밤중에"]
    assert search_queries("꽃들도") == ["꽃들도"]


def test_looks_like_worship():
    assert looks_like_worship(WORSHIP)
    assert looks_like_worship("주님 한 분만으로\n주님 한 분만으로\n나는 행복합니다\n주님")
    assert not looks_like_worship(POP)
    assert not looks_like_worship("아버지 아버지 아버지 사랑해요")  # 약한 낱말만
    assert not looks_like_worship("")


def test_parse_search_and_lyrics():
    tracks = parse_search(_search_body(("꽃들도", "제이어스", "11")))
    assert [(t.title, t.artist, t.track_id) for t in tracks] == [("꽃들도", "제이어스", "11")]
    two_artists = {"data": {"list": [{"type": "TRACK", "list": [
        {"id": 5, "name": " 주님은  신실하고 ", "artistList": [{"name": "A"}, {"name": "B"}]},
        {"name": "id 없는 곡"},
    ]}]}}
    assert [(t.title, t.artist) for t in parse_search(two_artists)] == [("주님은 신실하고", "A, B")]
    assert parse_search({"code": "4000000"}) == [] and parse_search(None) == []
    assert parse_lyrics(_track_body(" 첫 줄 \r\n\n\n둘째 줄 ")) == "첫 줄\n\n둘째 줄"
    assert parse_lyrics({"data": {"lyrics": None}}) == "" and parse_lyrics("<html>") == ""


def test_find_lyrics_skips_other_titles_instrumentals_and_pop_songs(monkeypatch):
    _no_sleep(monkeypatch)
    pages = {
        _search_url("꽃들도"): _search_body(
            ("꽃들도 피었네", "가수1", "10"),   # 다른 제목
            ("꽃들도 (Inst.)", "제이어스", "11"),  # 연주곡
            ("꽃들도", "가수2", "12"),           # 같은 제목의 대중가요
            ("꽃들도 (Live)", "제이어스", "13"),
        ),
        _track_url("12"): _track_body(POP),
        _track_url("13"): _track_body(WORSHIP),
    }
    log: list[str] = []
    match = find_lyrics("꽃들도", fetch=_fetcher(pages, log), delay=0)
    assert match is not None and match.artist == "제이어스"
    assert match.url == "https://www.music-flo.com/detail/track/13/details"
    assert match.lyrics == "꽃들도 구름도 바람도\n넓은 바다도\n\n찬양하라 찬양하라\n예수를"
    assert _track_url("10") not in log and _track_url("11") not in log



def test_tracks_without_lyrics_do_not_use_up_the_candidates(monkeypatch):
    _no_sleep(monkeypatch)
    rows = [("주님의 시선", f"합창단{i}", str(30 + i)) for i in range(4)] + [("주님의 시선", "찬양팀", "40")]
    pages = {_search_url("주님의 시선"): _search_body(*rows), _track_url("40"): _track_body("주님의 시선이 머문 곳\n주님 사랑해\n주님을 찬양해")}
    log: list[str] = []
    match = find_lyrics("주님의 시선", fetch=_fetcher(pages, log), delay=0)
    assert match is not None and match.artist == "찬양팀"

    # 그래도 곡 정보는 검색어 하나에 MAX_CHECKS곡까지만 연다
    many = [("주님의 시선", f"합창단{i}", str(50 + i)) for i in range(12)]
    log = []
    assert find_lyrics("주님의 시선", fetch=_fetcher({_search_url("주님의 시선"): _search_body(*many)}, log), delay=0) is None
    assert sum("/meta/v1/track/" in url for url in log) == flo_lyrics.MAX_CHECKS


def test_yhwh_counts_as_a_worship_word():
    assert looks_like_worship("내가 여호와의 집에 영원히 살겠네\n여호와는 나의 목자\n여호와를 찬양")

def test_find_lyrics_tries_title_without_brackets(monkeypatch):
    _no_sleep(monkeypatch)
    pages = {
        _search_url("마음의 예배"): _search_body(("마음의 예배", "예수전도단", "9")),
        _track_url("9"): _track_body("찬양의 열기 모두 끝나면\n주 앞에 나와\n주님을 경배"),
    }
    match = find_lyrics("마음의 예배(찬양의 열기)", fetch=_fetcher(pages, []), delay=0)
    assert match is not None and match.url.endswith("/track/9/details")


def test_find_medley_needs_every_part(monkeypatch):
    _no_sleep(monkeypatch)
    pages = {
        _search_url("끝 없는 사랑"): _search_body(("끝없는 사랑", "A", "1")),
        _track_url("1"): _track_body("끝없는 주님의 사랑\n주님 찬양"),
        _search_url("주님은 신실하고"): _search_body(("주님은 신실하고", "B", "2")),
        _track_url("2"): _track_body("주님은 신실하고\n하나님의 사랑"),
    }
    match = find_lyrics("끝 없는 사랑 + 주님은 신실하고", fetch=_fetcher(pages, []), delay=0)
    assert match is not None
    assert match.lyrics == "끝없는 주님의 사랑\n주님 찬양\n\n주님은 신실하고\n하나님의 사랑"
    del pages[_track_url("2")]
    assert find_lyrics("끝 없는 사랑 + 주님은 신실하고", fetch=_fetcher(pages, []), delay=0) is None


def test_download_lyrics_prefers_the_worship_song_then_falls_back(monkeypatch):
    monkeypatch.setattr(flo_lyrics.time, "sleep", lambda s: (_ for _ in ()).throw(AssertionError("버튼은 쉬지 않는다")) if s else None)
    pages = {
        _search_url("꽃들도"): _search_body(("꽃들도", "가수2", "12"), ("꽃들도", "제이어스", "13")),
        _track_url("12"): _track_body(POP),
        _track_url("13"): _track_body(WORSHIP),
    }
    assert download_lyrics("꽃들도", fetch=_fetcher(pages, [])).startswith("꽃들도 구름도")

    # 찬양 가사가 없으면 — 사람이 보고 고치므로 연주곡이 아닌 첫 결과의 가사
    pages = {
        _search_url("봄날"): _search_body(("봄날 (Inst.)", "가수", "20"), ("봄날", "가수", "21")),
        _track_url("20"): _track_body("연주곡"),
        _track_url("21"): _track_body(POP),
    }
    assert download_lyrics("봄날", fetch=_fetcher(pages, [])) == POP
    assert download_lyrics("없는 곡", fetch=_fetcher({}, [])) is None


def test_download_api_saves_flo_lyrics(tmp_path, monkeypatch):
    """편집기 버튼(/api/lyrics/download) — FLO에서 찾은 가사를 돌려주고, 로그인 사용자의 요청이면 source='flo'로 저장한다.
    (손님 요청·횟수 제한은 test_write_routes_guard.py)"""
    import sqlite3

    from fastapi.testclient import TestClient

    import server.app.services.auth_service as auth_svc
    import server.app.services.db as db_mod
    import server.app.services.lyrics_service as lyrics_svc
    from server.app.api.rate_limit import limiter
    from server.app.main import create_app

    path = str(tmp_path / "lyrics.db")
    monkeypatch.setattr(db_mod, "history_db_path", lambda: path)
    monkeypatch.setattr(lyrics_svc, "history_db_path", lambda: path)
    monkeypatch.setattr(auth_svc, "history_db_path", lambda: path)
    monkeypatch.setattr(limiter, "enabled", False)
    db_mod.init_history_db()
    auth_svc.create_user("u1", "A교회", "u1-닉", "pw-123456", "u1@example.com")
    found = {"꽃들도": WORSHIP}
    monkeypatch.setattr(flo_lyrics, "download_lyrics", lambda title: found.get(title))

    client = TestClient(create_app())
    client.cookies.set("session", auth_svc.create_session("u1"))
    r = client.post("/api/lyrics/download", json={"title": "꽃들도", "sequence": "V1 C"})
    assert r.status_code == 200 and r.json() == {"found": True, "lyrics": WORSHIP, "title": "꽃들도"}
    with sqlite3.connect(path) as conn:
        assert conn.execute("SELECT source, sequence FROM lyrics_catalog WHERE display_title = '꽃들도'").fetchone() == ("flo", "V1-C")  # 진행 순서는 저장할 때 정규화된다
    assert client.post("/api/lyrics/download", json={"title": "없는 곡"}).json()["found"] is False

    # 직접 저장(/api/lyrics)도 source='flo'를 받는다
    assert client.post("/api/lyrics", json={"title": "봄날", "lyrics": POP, "source": "flo"}).status_code == 200
    with sqlite3.connect(path) as conn:
        assert conn.execute("SELECT source FROM lyrics_catalog WHERE display_title = '봄날'").fetchone() == ("flo",)
