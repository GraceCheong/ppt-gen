"""Bugs Music에서 곡 가사 찾기 — 곡 목록(songs)의 가사 일괄 다운로드용 (tools/song_db.py).

사람이 결과를 보지 않고 여러 곡을 받으므로 편집기의 '가사 다운로드' 버튼(첫 검색 결과를 그대로 씀)보다 엄격하다.
- 검색 결과에서 제목이 같은 곡만 본다 (괄호 속 표기·띄어쓰기·문장부호 무시, 연주곡·MR 제외).
- 가사에 찬양 낱말이 있어야 받는다 — 제목이 같은 대중가요를 가져오지 않게.
- 메들리('끝 없는 사랑 + 주님은 신실하고')는 곡마다 찾아 이어 붙이고, 하나라도 못 찾으면 받지 않는다.
"""
from __future__ import annotations

import re
import time
import unicodedata
import urllib.parse
from dataclasses import dataclass
from typing import Callable

SEARCH_URL = "https://music.bugs.co.kr/search/track?q={query}"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                  "(KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36"
}
MAX_CANDIDATES = 3  # 제목이 같은 검색 결과 중 가사를 확인해 볼 곡 수

# 찬양 가사 판별 — 강한 낱말은 대중가요에 거의 안 나오고, 약한 낱말은 함께 나올 때만 센다
_STRONG_WORDS = ("주님", "하나님", "예수", "그리스도", "성령", "십자가", "보혈", "할렐루야", "호산나",
                 "찬양", "경배", "lord", "jesus", "god", "hallelujah", "christ")
_WEAK_WORDS = ("은혜", "구원", "예배", "아멘", "찬송", "평강", "어린양", "주의", "주를", "주께", "주여",
               "아버지", "holy", "spirit", "savior", "saviour", "worship", "praise", "grace")
_INSTRUMENTAL_RE = re.compile(r"\b(inst\.?|instrumental|mr)\b|반주|연주곡", re.IGNORECASE)
_BRACKETS_RE = re.compile(r"\([^)]*\)|\[[^\]]*\]|（[^）]*）")
_PART_SUFFIX_RE = re.compile(r"\s*\d+\s*부$")  # '그 맑고 환한 밤중에 3부' — 합창 성부 표기


@dataclass
class Track:
    title: str
    artist: str
    url: str


@dataclass
class LyricsMatch:
    title: str          # 찾은 곡의 Bugs 제목 (메들리는 ' + '로 이음)
    artist: str
    url: str
    lyrics: str


def _clean(text: str) -> str:
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", text or "")).strip()


def title_key(title: str) -> str:
    """제목 비교 키 — 괄호 속 표기·띄어쓰기·문장부호를 빼고 소문자로."""
    text = _BRACKETS_RE.sub("", _clean(title)).lower()
    return "".join(ch for ch in text if ch.isalnum())


def search_queries(title: str) -> list[str]:
    """검색어 후보 — 제목 그대로, 괄호 속 표기를 뺀 제목, 성부 표기('3부')를 뺀 제목."""
    base = _clean(title)
    candidates = [base, _clean(_BRACKETS_RE.sub("", base)), _clean(_PART_SUFFIX_RE.sub("", base))]
    return [q for q in dict.fromkeys(candidates) if q]


def looks_like_worship(lyrics: str) -> bool:
    text = (lyrics or "").lower()
    strong = [w for w in _STRONG_WORDS if w in text]
    weak = [w for w in _WEAK_WORDS if w in text]
    strong_total = sum(text.count(w) for w in strong)
    return len(strong) >= 2 or strong_total >= 3 or (len(strong) >= 1 and len(weak) >= 2)


def parse_search(html: str) -> list[Track]:
    """Bugs 곡 검색 결과 → 곡 목록 (화면 순서)."""
    from bs4 import BeautifulSoup

    soup = BeautifulSoup(html, "html.parser")
    tracks: list[Track] = []
    for link in soup.select("a.trackInfo[href]"):
        row = link.find_parent("tr")
        if row is None:
            continue
        title_el = row.select_one("p.title")
        artist_el = row.select_one("p.artist")
        title = _clean(title_el.get("title") or title_el.get_text(" ", strip=True)) if title_el else ""
        artist = _clean(artist_el.get_text(" ", strip=True)) if artist_el else ""
        if title:
            tracks.append(Track(title, artist, link["href"]))
    return tracks


def parse_lyrics(html: str) -> str:
    """Bugs 곡 정보 화면 → 가사 (줄바꿈 유지, 빈 줄은 하나로). 없으면 ''."""
    from bs4 import BeautifulSoup

    xmp = BeautifulSoup(html, "html.parser").select_one("xmp")
    if xmp is None:
        return ""
    lines: list[str] = []
    for line in (ln.strip() for ln in xmp.get_text().splitlines()):
        if line:
            lines.append(line)
        elif lines and lines[-1]:
            lines.append("")
    return "\n".join(lines).strip()


Fetch = Callable[[str], str]


def http_get(url: str) -> str:
    import requests

    response = requests.get(url, headers=HEADERS, timeout=15)
    response.raise_for_status()
    return response.text


def find_lyrics(title: str, fetch: Fetch = http_get, delay: float = 1.0) -> LyricsMatch | None:
    """곡 제목의 찬양 가사를 Bugs에서 찾는다. 메들리('A + B')는 곡마다 찾아 빈 줄로 잇는다."""
    parts = [p for p in (_clean(x) for x in title.split("+")) if p]
    if len(parts) > 1:
        found = [find_lyrics(part, fetch, delay) for part in parts]
        if any(m is None for m in found):
            return None
        return LyricsMatch(
            title=" + ".join(m.title for m in found),
            artist=" + ".join(m.artist for m in found),
            url=" ".join(m.url for m in found),
            lyrics="\n\n".join(m.lyrics for m in found),
        )

    tried: set[str] = set()
    for query in search_queries(title):
        wanted = title_key(query)
        html = fetch(SEARCH_URL.format(query=urllib.parse.quote(query)))
        time.sleep(delay)
        same = [t for t in parse_search(html)
                if title_key(t.title) == wanted and not _INSTRUMENTAL_RE.search(t.title) and t.url not in tried]
        for track in same[:MAX_CANDIDATES]:
            tried.add(track.url)
            lyrics = parse_lyrics(fetch(track.url))
            time.sleep(delay)
            if lyrics and looks_like_worship(lyrics):
                return LyricsMatch(track.title, track.artist, track.url, lyrics)
    return None
