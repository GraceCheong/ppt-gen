"""FLO에서 곡 가사 찾기 — 곡 목록(songs)의 가사 일괄 다운로드(tools/song_db.py)와 편집기의 '가사 다운로드' 버튼.

2026-12 벅스가 쿠키 확인 장치(첫 요청에 429 '잠시만 기다려 주세요')를 넣어 프로그램 요청이 막힌 뒤 FLO로 바꿨다.
FLO 웹이 쓰는 JSON API로 곡을 검색하고 곡 정보의 lyrics를 읽는다 — 공개 API가 아니라 언제든 바뀌거나 막힐 수 있다.

일괄 다운로드(find_lyrics)는 사람이 결과를 보지 않고 여러 곡을 받으므로 엄격하다.
- 검색 결과에서 제목이 같은 곡만 본다 (괄호 속 표기·띄어쓰기·문장부호 무시, 연주곡·MR 제외).
- 가사에 찬양 낱말이 있어야 받는다 — 제목이 같은 대중가요를 가져오지 않게.
- 메들리('끝 없는 사랑 + 주님은 신실하고')는 곡마다 찾아 이어 붙이고, 하나라도 못 찾으면 받지 않는다.
편집기 버튼(download_lyrics)은 사람이 보고 고치므로, 엄격하게 못 찾으면 연주곡이 아닌 첫 검색 결과의 가사를 준다.
"""
from __future__ import annotations

import re
import time
import unicodedata
import urllib.parse
from dataclasses import dataclass
from typing import Any, Callable

SEARCH_URL = ("https://www.music-flo.com/api/search/v2/search"
              "?searchType=TRACK&sortType=ACCURACY&size=20&page=1&keyword={query}")
TRACK_URL = "https://www.music-flo.com/api/meta/v1/track/{track_id}"
PAGE_URL = "https://www.music-flo.com/detail/track/{track_id}/details"  # 사람이 볼 곡 화면 (결과 파일에 남긴다)
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                  "(KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36"
}
MAX_CANDIDATES = 3  # 제목이 같은 검색 결과 중 가사를 확인해 볼 곡 수 (가사가 없는 곡은 세지 않는다)
MAX_CHECKS = 8      # 그래도 검색어 하나에 곡 정보를 열어 보는 건 이만큼까지 — FLO에는 가사 없는 합창·연주 음반이 많다

# 찬양 가사 판별 — 강한 낱말은 대중가요에 거의 안 나오고, 약한 낱말은 함께 나올 때만 센다
_STRONG_WORDS = ("주님", "하나님", "여호와", "예수", "그리스도", "성령", "십자가", "보혈", "할렐루야", "호산나",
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
    track_id: str


@dataclass
class LyricsMatch:
    title: str          # 찾은 곡의 FLO 제목 (메들리는 ' + '로 이음)
    artist: str
    url: str            # FLO 곡 화면 (메들리는 빈칸으로 이음)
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


def _data(body: Any) -> dict:
    data = body.get("data") if isinstance(body, dict) else None
    return data if isinstance(data, dict) else {}


def parse_search(body: Any) -> list[Track]:
    """FLO 곡 검색 응답(JSON) → 곡 목록 (검색 순서)."""
    groups = _data(body).get("list") or []
    items = next((g.get("list") or [] for g in groups if isinstance(g, dict) and g.get("type") == "TRACK"), [])
    tracks: list[Track] = []
    for item in items:
        if not isinstance(item, dict) or item.get("id") is None:
            continue
        title = _clean(str(item.get("name") or ""))
        artist = _clean(", ".join(str(a.get("name") or "") for a in item.get("artistList") or [] if isinstance(a, dict)))
        if title:
            tracks.append(Track(title, artist, str(item["id"])))
    return tracks


def parse_lyrics(body: Any) -> str:
    """FLO 곡 정보 응답(JSON) → 가사 (줄바꿈 유지, 빈 줄은 하나로). 없으면 ''."""
    lines: list[str] = []
    for line in (ln.strip() for ln in str(_data(body).get("lyrics") or "").splitlines()):
        if line:
            lines.append(line)
        elif lines and lines[-1]:
            lines.append("")
    return "\n".join(lines).strip()


Fetch = Callable[[str], Any]


def http_get_json(url: str) -> Any:
    import requests

    response = requests.get(url, headers=HEADERS, timeout=15)
    response.raise_for_status()
    return response.json()


def _search(query: str, fetch: Fetch) -> list[Track]:
    return parse_search(fetch(SEARCH_URL.format(query=urllib.parse.quote(query))))


def _track_lyrics(track: Track, fetch: Fetch) -> str:
    return parse_lyrics(fetch(TRACK_URL.format(track_id=urllib.parse.quote(track.track_id))))


def find_lyrics(title: str, fetch: Fetch = http_get_json, delay: float = 1.0) -> LyricsMatch | None:
    """곡 제목의 찬양 가사를 FLO에서 찾는다. 메들리('A + B')는 곡마다 찾아 빈 줄로 잇는다."""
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
        results = _search(query, fetch)
        time.sleep(delay)
        same = [t for t in results
                if title_key(t.title) == wanted and not _INSTRUMENTAL_RE.search(t.title) and t.track_id not in tried]
        checked = with_lyrics = 0
        for track in same:
            if with_lyrics >= MAX_CANDIDATES or checked >= MAX_CHECKS:
                break
            tried.add(track.track_id)
            lyrics = _track_lyrics(track, fetch)
            time.sleep(delay)
            checked += 1
            if not lyrics:
                continue
            with_lyrics += 1
            if looks_like_worship(lyrics):
                return LyricsMatch(track.title, track.artist, PAGE_URL.format(track_id=track.track_id), lyrics)
    return None


def download_lyrics(title: str, fetch: Fetch = http_get_json) -> str | None:
    """편집기의 '가사 다운로드' 버튼 — 엄격하게 찾고(find_lyrics), 못 찾으면 연주곡이 아닌 첫 검색 결과 중 가사가 있는 곡.

    사람이 한 곡씩 눌러 결과를 보고 고치므로 찬양 낱말이 없는 곡(행사용 대중가요 등)도 받아 오고, 요청 사이에 쉬지 않는다.
    """
    match = find_lyrics(title, fetch, delay=0)
    if match is not None:
        return match.lyrics
    candidates = [t for t in _search(_clean(title), fetch) if not _INSTRUMENTAL_RE.search(t.title)]
    for track in candidates[:MAX_CANDIDATES]:
        lyrics = _track_lyrics(track, fetch)
        if lyrics:
            return lyrics
    return None
