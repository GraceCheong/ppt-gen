"""매달 1일 노래 태그 — 태그가 하나도 없는 곡에 Claude 에이전트로 태그를 단다 (설치·로그인: docs/MonthlyTags.md).

  python tools/monthly_tags/tag_songs.py --data-dir DIR             # 태그를 저장한다 (저장 전에 DB 백업)
  python tools/monthly_tags/tag_songs.py --data-dir DIR --dry-run   # 에이전트의 답만 보고 저장하지 않는다
  python tools/monthly_tags/tag_songs.py --data-dir DIR --show      # 에이전트에게 보낼 내용만 본다 (에이전트를 부르지 않는다)

에이전트가 할 일은 prompt.md에 적혀 있다. 에이전트는 작업 폴더의 악보 그림을 읽는 것 말고는 아무것도 하지 못한다
(명령 실행·파일 쓰기·인터넷 없음). 답을 다듬어 DB에 저장하는 것은 이 스크립트다.
"""
from __future__ import annotations

import argparse
import datetime
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from contextlib import closing
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))

import song_db  # noqa: E402 — 데이터 폴더 설정(_setup)과 DB 연결(_connect)을 같이 쓴다

PROMPT_FILE = Path(__file__).with_name("prompt.md")
CONFIG_DIR = Path.home() / ".config" / "porr"  # claude.env: 로그인 토큰(login.sh), claude/: 에이전트 전용 설정

CREATED_BY = "auto-monthly"  # song_tags.created_by
BATCH = 20  # 에이전트에게 한 번에 맡기는 곡 수
MAX_TAGS = 4  # 곡마다
MAX_NEW_TAG_LEN = 8  # 목록에 없던 새 태그의 글자 수
MAX_SHEET_PAGES = 6  # 가사 없는 곡마다 보여 주는 악보 쪽수
SHEET_PIXELS = 1600  # PDF 악보를 그림으로 바꿀 때 긴 변의 크기
AGENT_TIMEOUT = 20 * 60  # 초

ANSWER_SCHEMA = {
    "type": "object",
    "properties": {
        "songs": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "integer"},
                    "reason": {"type": "string"},
                    "tags": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["id", "reason", "tags"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["songs"],
    "additionalProperties": False,
}


class AgentError(RuntimeError):
    """에이전트를 부르지 못했거나 답을 받지 못했다."""


@dataclass
class Song:
    key: str
    title: str
    lyrics: str = ""
    sheets: list[str] = field(default_factory=list)  # 작업 폴더에 놓은 악보 그림의 경로 (가사가 없을 때만)


# ── 태그 없는 곡 모으기 ───────────────────────────────────────────────────────

def untagged_songs(work_dir: Path) -> list[Song]:
    """태그가 하나도 없는 곡. 가사가 없으면 악보를 그림으로 작업 폴더에 놓는다."""
    from server.app.services.lyrics_service import lookup_lyrics_by_title

    songs = []
    with closing(song_db._connect()) as conn:
        rows = conn.execute(
            """
            SELECT song_key, display_title FROM songs s
            WHERE NOT EXISTS (SELECT 1 FROM song_tags t WHERE t.song_key = s.song_key)
            ORDER BY display_title
            """
        ).fetchall()
        for n, (key, title) in enumerate(rows, 1):
            song = Song(key, title, ((lookup_lyrics_by_title(title) or {}).get("lyrics") or "").strip())
            if not song.lyrics:
                song.sheets = sheet_images(conn, key, work_dir, f"sheet{n}")
            songs.append(song)
    return songs


def sheet_images(conn: sqlite3.Connection, song_key: str, work_dir: Path, prefix: str) -> list[str]:
    """곡의 악보를 그림으로 작업 폴더에 놓고 그 경로들을 준다 — 앞 MAX_SHEET_PAGES쪽까지.

    조성·버전이 다른 악보가 여럿이면 쪽마다 하나씩만 고른다 (가사는 같다).
    """
    import pymupdf

    from server.app import config

    by_page: dict[int, str] = {}
    for page_number, stored in conn.execute(
        "SELECT page_number, stored_filename FROM sheet_files "
        "WHERE song_key = ? AND status = 'active' ORDER BY page_number, key_root, version",
        (song_key,),
    ):
        by_page.setdefault(page_number, stored)

    paths: list[str] = []
    for stored in by_page.values():
        source = Path(config.SHEET_DRIVE_DIR) / stored
        suffix = source.suffix.lower()
        try:
            if suffix == ".pdf":
                with pymupdf.open(source) as doc:
                    for page in doc:
                        path = str(work_dir / f"{prefix}-{len(paths) + 1}.png")
                        zoom = SHEET_PIXELS / max(page.rect.width, page.rect.height)
                        page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom)).save(path)
                        paths.append(path)
            elif suffix in (".jpg", ".jpeg", ".png", ".webp"):
                path = str(work_dir / f"{prefix}-{len(paths) + 1}{suffix}")
                shutil.copyfile(source, path)
                paths.append(path)
        except Exception as e:  # 깨지거나 없어진 악보 하나 때문에 다른 곡까지 멈추지 않게
            print(f"악보를 열지 못함: {stored} ({e})")
    return paths[:MAX_SHEET_PAGES]


# ── 에이전트 ──────────────────────────────────────────────────────────────────

def tag_examples() -> dict[str, list[str]]:
    """지금 쓰는 태그 → 그 태그가 달린 곡 이름들 (많이 쓴 태그부터)."""
    found: dict[str, list[str]] = {}
    with closing(song_db._connect()) as conn:
        for tag, title in conn.execute(
            "SELECT t.tag, s.display_title FROM song_tags t JOIN songs s ON s.song_key = t.song_key ORDER BY t.rowid"
        ):
            found.setdefault(tag, []).append(title)
    return dict(sorted(found.items(), key=lambda item: -len(item[1])))


def request_text(songs: list[Song], tags: dict[str, list[str]]) -> str:
    """에이전트에게 보낼 글 — 지금 쓰는 태그와 태그를 달 곡."""
    lines = ["# 지금 쓰는 태그 (쓰인 곡 수): 쓰인 곡의 예", ""]
    lines += [f"- {tag} ({len(titles)}곡): {', '.join(titles[:3])}" for tag, titles in tags.items()]
    lines += ["", "# 태그를 달 곡"]
    for n, song in enumerate(songs, 1):
        body = song.lyrics or f"(가사 없음 — 악보를 읽으세요: {', '.join(song.sheets)})"
        lines += ["", f'<song id="{n}" title="{song.title}">', body, "</song>"]
    return "\n".join(lines) + "\n"


def agent_env() -> dict[str, str]:
    """에이전트에게 넘길 환경 변수 — 서버 .env의 비밀 값이 넘어가지 않게 필요한 것만 고른다."""
    env = {name: os.environ[name] for name in ("HOME", "PATH", "LANG") if name in os.environ}
    env["CLAUDE_CONFIG_DIR"] = str(CONFIG_DIR / "claude")
    env["DISABLE_AUTOUPDATER"] = "1"
    try:
        lines = (CONFIG_DIR / "claude.env").read_text(encoding="utf-8").splitlines()
    except FileNotFoundError:
        raise AgentError("Claude 로그인이 없습니다 — 서버에서 bash tools/monthly_tags/login.sh 를 실행하세요") from None
    env.update(line.split("=", 1) for line in lines if "=" in line)
    return env


def ask_agent(text: str, work_dir: Path) -> list[dict]:
    """에이전트에게 곡들을 주고 답([{id, reason, tags}])을 받는다."""
    env = agent_env()
    claude = shutil.which("claude")
    if claude is None:
        raise AgentError("claude 명령이 없습니다 — docs/MonthlyTags.md의 설치를 보세요")
    command = [
        claude, "-p",
        "--model", "opus", "--fallback-model", "sonnet",
        "--system-prompt", PROMPT_FILE.read_text(encoding="utf-8"),
        # 작업 폴더의 악보 그림을 읽는 것 말고는 아무것도 못 하게
        "--restricted", "--strict-mcp-config", "--tools", "Read", "--permission-prompts", "none",
        "--no-session-persistence",
        "--output-format", "json", "--json-schema", json.dumps(ANSWER_SCHEMA),
    ]
    try:
        done = subprocess.run(
            command, input=text, cwd=work_dir, env=env, capture_output=True, encoding="utf-8", timeout=AGENT_TIMEOUT
        )
    except subprocess.TimeoutExpired:
        raise AgentError(f"에이전트가 {AGENT_TIMEOUT // 60}분 안에 끝나지 않았습니다") from None
    try:
        result = json.loads(done.stdout)
    except ValueError:
        result = {}
    answer = result.get("structured_output")
    if done.returncode != 0 or result.get("is_error") or answer is None:
        detail = result.get("result") or done.stderr.strip() or done.stdout.strip()
        raise AgentError(f"에이전트 실행 실패 (종료 코드 {done.returncode}): {detail[:500]}")
    return answer["songs"]


def clean_tags(raw: list[str], known: dict[str, str]) -> list[str]:
    """에이전트가 고른 태그 다듬기 — 쓰던 태그는 쓰던 표기로, 새 태그는 짧은 것 하나만."""
    from server.app.services.song_tag_service import normalize_tag, tag_search_key

    tags: list[str] = []
    has_new = False
    for value in raw:
        tag = known.get(tag_search_key(value))
        if tag is None:
            tag = normalize_tag(value)
            if not tag or len(tag) > MAX_NEW_TAG_LEN or has_new:
                continue
            has_new = True
        if tag not in tags:
            tags.append(tag)
    return tags[:MAX_TAGS]


# ── 저장 ──────────────────────────────────────────────────────────────────────

def backup_db() -> Path:
    """DB 백업 — DB 옆에 weekly_repertoire.before-monthly-tags-<UTC 시각>.db."""
    from server.app.services.db import history_db_path

    source = Path(history_db_path())
    now = datetime.datetime.now(datetime.timezone.utc)
    target = source.with_name(f"{source.stem}.before-monthly-tags-{now:%Y%m%dT%H%M%SZ}.db")
    target.touch(mode=0o600)
    with closing(sqlite3.connect(source)) as src, closing(sqlite3.connect(target)) as dst:
        src.backup(dst)
    return target


def tag_songs(work_dir: Path, show: bool = False, dry_run: bool = False) -> int:
    """태그 없는 곡에 태그를 달고, 태그를 단 곡 수를 준다."""
    from server.app.services.song_tag_service import patch_song_tags, tag_search_key

    songs = untagged_songs(work_dir)
    ready = [s for s in songs if s.lyrics or s.sheets]
    print(f"태그 없는 곡 {len(songs)}곡")
    for song in songs:
        if song not in ready:
            print(f"- {song.title}: 가사도 악보도 없어 건너뜀")
    tagged = 0
    for start in range(0, len(ready), BATCH):
        batch = ready[start:start + BATCH]
        tags = tag_examples()
        text = request_text(batch, tags)
        if show:
            print(f"\n{text}")
            continue
        answers = {item["id"]: item for item in ask_agent(text, work_dir)}
        known = {tag_search_key(tag): tag for tag in tags}
        for n, song in enumerate(batch, 1):
            answer = answers.get(n) or {"tags": [], "reason": "에이전트가 답하지 않음"}
            chosen = clean_tags(answer["tags"], known)
            if chosen and not dry_run:
                if not tagged:
                    print(f"DB 백업: {backup_db()}")
                patch_song_tags(song.title, add=chosen, user_id=CREATED_BY)
            tagged += bool(chosen)
            print(f"- {song.title}: {', '.join(chosen) or '태그 없음'} — {answer['reason']}")
    if not show:
        print(f"태그를 단 곡 {tagged}곡" + (" (저장하지 않음)" if dry_run else ""))
    return tagged


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--data-dir", required=True, help="history/weekly_repertoire.db가 있는 데이터 폴더")
    parser.add_argument("--dry-run", action="store_true", help="에이전트의 답만 보고 저장하지 않는다")
    parser.add_argument("--show", action="store_true", help="에이전트에게 보낼 내용만 본다")
    args = parser.parse_args(argv)
    song_db._setup(args.data_dir)

    with tempfile.TemporaryDirectory(prefix="porr-tags-") as work_dir:
        try:
            tag_songs(Path(work_dir), show=args.show, dry_run=args.dry_run)
        except AgentError as e:
            print(f"실패: {e}", file=sys.stderr)
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
