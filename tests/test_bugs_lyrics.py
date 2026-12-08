"""Bugs 가사 일괄 다운로드의 곡 고르기 — 네트워크 없이 가짜 화면으로 확인한다."""
import os
import sys
import urllib.parse

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from server.app.services import bugs_lyrics  # noqa: E402
from server.app.services.bugs_lyrics import (  # noqa: E402
    find_lyrics, looks_like_worship, parse_lyrics, parse_search, search_queries, title_key,
)


def _search_page(*rows: tuple[str, str, str]) -> str:
    body = "".join(
        f'<tr rowType="track"><th><p class="title" title="{t}"><a href="#">{t}</a></p></th>'
        f'<td><p class="artist"><a href="#">{a}</a></p></td>'
        f'<td><a href="{u}" class="trackInfo">곡정보</a></td></tr>'
        for t, a, u in rows
    )
    return f'<table class="list trackList"><tbody>{body}</tbody></table>'


def _track_page(lyrics: str) -> str:
    return f"<div class='lyricsContainer'><xmp>{lyrics}</xmp></div>"


WORSHIP = "꽃들도 구름도 바람도\n넓은 바다도\n\n\n찬양하라 찬양하라\n예수를"
POP = "꽃들도 피어나는 봄날에\n너를 생각해"


def _fetcher(pages: dict[str, str], log: list[str]):
    def fetch(url: str) -> str:
        log.append(url)
        return pages.get(url, "<html></html>")
    return fetch


def _search_url(q: str) -> str:
    return bugs_lyrics.SEARCH_URL.format(query=urllib.parse.quote(q))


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
    tracks = parse_search(_search_page(("꽃들도", "제이어스", "https://b/track/1")))
    assert [(t.title, t.artist, t.url) for t in tracks] == [("꽃들도", "제이어스", "https://b/track/1")]
    assert parse_lyrics(_track_page(" 첫 줄 \n\n\n둘째 줄 ")) == "첫 줄\n\n둘째 줄"
    assert parse_lyrics("<html></html>") == ""


def test_find_lyrics_skips_other_titles_instrumentals_and_pop_songs(monkeypatch):
    monkeypatch.setattr(bugs_lyrics.time, "sleep", lambda s: None)
    pages = {
        _search_url("꽃들도"): _search_page(
            ("꽃들도 피었네", "가수1", "https://b/track/0"),   # 다른 제목
            ("꽃들도 (Inst.)", "제이어스", "https://b/track/1"),  # 연주곡
            ("꽃들도", "가수2", "https://b/track/2"),           # 같은 제목의 대중가요
            ("꽃들도 (Live)", "제이어스", "https://b/track/3"),
        ),
        "https://b/track/2": _track_page(POP),
        "https://b/track/3": _track_page(WORSHIP),
    }
    log: list[str] = []
    match = find_lyrics("꽃들도", fetch=_fetcher(pages, log), delay=0)
    assert match is not None and match.artist == "제이어스" and match.url == "https://b/track/3"
    assert match.lyrics == "꽃들도 구름도 바람도\n넓은 바다도\n\n찬양하라 찬양하라\n예수를"
    assert "https://b/track/0" not in log and "https://b/track/1" not in log


def test_find_lyrics_tries_title_without_brackets(monkeypatch):
    monkeypatch.setattr(bugs_lyrics.time, "sleep", lambda s: None)
    pages = {
        _search_url("마음의 예배"): _search_page(("마음의 예배", "예수전도단", "https://b/track/9")),
        "https://b/track/9": _track_page("찬양의 열기 모두 끝나면\n주 앞에 나와\n주님을 경배"),
    }
    match = find_lyrics("마음의 예배(찬양의 열기)", fetch=_fetcher(pages, []), delay=0)
    assert match is not None and match.url == "https://b/track/9"


def test_find_medley_needs_every_part(monkeypatch):
    monkeypatch.setattr(bugs_lyrics.time, "sleep", lambda s: None)
    pages = {
        _search_url("끝 없는 사랑"): _search_page(("끝없는 사랑", "A", "https://b/track/a")),
        "https://b/track/a": _track_page("끝없는 주님의 사랑\n주님 찬양"),
        _search_url("주님은 신실하고"): _search_page(("주님은 신실하고", "B", "https://b/track/b")),
        "https://b/track/b": _track_page("주님은 신실하고\n하나님의 사랑"),
    }
    match = find_lyrics("끝 없는 사랑 + 주님은 신실하고", fetch=_fetcher(pages, []), delay=0)
    assert match is not None
    assert match.lyrics == "끝없는 주님의 사랑\n주님 찬양\n\n주님은 신실하고\n하나님의 사랑"
    del pages["https://b/track/b"]
    assert find_lyrics("끝 없는 사랑 + 주님은 신실하고", fetch=_fetcher(pages, []), delay=0) is None
