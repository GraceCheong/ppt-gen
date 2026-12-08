"""곡 DB 관리 도구 — 곡 합치기, 행사용 악보 묶음 빼기, 가사 일괄 다운로드(FLO), 태그 일괄 등록.

  python tools/song_db.py --data-dir DIR merge "주님 말씀하시면" "말씀하시면" [옛 이름 ...]
  python tools/song_db.py --data-dir DIR exclude-event-sheets
  python tools/song_db.py --data-dir DIR missing-lyrics
  python tools/song_db.py --data-dir DIR fetch-lyrics --out lyrics.json [--only 제목 ...]   # DB는 바꾸지 않는다
  python tools/song_db.py --data-dir DIR apply-lyrics lyrics.json                           # source=flo로 저장
  python tools/song_db.py --data-dir DIR apply-tags tags.json [--by auto-lyrics]            # {"곡 제목": ["태그", ...]}

--data-dir: history/weekly_repertoire.db가 있는 데이터 폴더 (서버의 PORR_DATA_DIR). 쓰기 전에 DB를 백업할 것.
fetch-lyrics 결과는 apply-lyrics 전에 사람이 확인할 것 — FLO에는 제목만 같은 다른 곡이 있다
(2026-12 악보와 맞춰 보니 57곡 중 2곡이 다른 곡). 틀린 곡은 결과 파일에서 지우거나 found를 false로 바꾼다.
"""
from __future__ import annotations

import argparse
import json
import os
import sqlite3
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _setup(data_dir: str) -> None:
    os.environ["PORR_DATA_DIR"] = os.path.abspath(data_dir)  # 서버 모듈을 불러오기 전에
    for path in (ROOT, os.path.join(ROOT, "src")):
        if path not in sys.path:
            sys.path.insert(0, path)


def _connect() -> sqlite3.Connection:
    from server.app.services.db import history_db_path

    path = history_db_path()
    if not os.path.getsize(path):
        raise SystemExit(f"DB가 비어 있습니다: {path}")
    return sqlite3.connect(path)


def missing_lyrics(conn: sqlite3.Connection) -> list[tuple[str, str]]:
    """가사가 없는 곡 (song_key, 곡 이름) — 이름 순."""
    return conn.execute(
        """
        SELECT s.song_key, s.display_title FROM songs s
        WHERE NOT EXISTS (SELECT 1 FROM lyrics_catalog l WHERE l.song_key = s.song_key AND TRIM(l.lyrics) != '')
        ORDER BY s.display_title
        """
    ).fetchall()


def cmd_merge(args) -> None:
    from server.app.services import db as db_mod
    from server.app.services.song_service import merge_song

    with _connect() as conn:
        db_mod._migrate_create_song_aliases(conn)
        for alias in args.aliases:
            key = merge_song(conn, args.target, alias, created_by=args.by)
            print(f"합침: {alias} → {args.target} ({key})")
        conn.commit()


def cmd_exclude_event_sheets(args) -> None:
    from server.app.services.song_service import remove_orphan_sheet_songs

    with _connect() as conn:
        titles = [r[0] for r in conn.execute(
            "SELECT display_title FROM sheet_files WHERE is_event_only = 1 AND song_key IS NOT NULL")]
        conn.execute("UPDATE sheet_files SET song_key = NULL WHERE is_event_only = 1")
        removed = remove_orphan_sheet_songs(conn)
        conn.commit()
    print(f"이벤트 악보 연결 해제: {titles} / 지운 곡: {removed}")


def cmd_missing_lyrics(args) -> None:
    with _connect() as conn:
        rows = missing_lyrics(conn)
    for _, title in rows:
        print(title)
    print(f"— 가사 없는 곡 {len(rows)}개")


def cmd_fetch_lyrics(args) -> None:
    from server.app.services.flo_lyrics import find_lyrics

    with _connect() as conn:
        rows = missing_lyrics(conn)
    if args.only:
        rows = [r for r in rows if r[1] in set(args.only)]
    results = []
    for i, (song_key, title) in enumerate(rows, 1):
        try:
            match = find_lyrics(title, delay=args.delay)
        except Exception as e:  # 네트워크 오류 등 — 그 곡만 건너뛴다
            print(f"[{i}/{len(rows)}] {title}: 오류 {e}", flush=True)
            results.append({"song_key": song_key, "title": title, "found": False, "error": str(e)})
            continue
        if match is None:
            print(f"[{i}/{len(rows)}] {title}: 못 찾음", flush=True)
            results.append({"song_key": song_key, "title": title, "found": False})
        else:
            print(f"[{i}/{len(rows)}] {title}: {match.title} — {match.artist} ({len(match.lyrics)}자)", flush=True)
            results.append({"song_key": song_key, "title": title, "found": True, "matched_title": match.title,
                            "artist": match.artist, "url": match.url, "lyrics": match.lyrics})
        with open(args.out, "w", encoding="utf-8") as f:  # 곡마다 저장 — 중간에 멈춰도 남는다
            json.dump(results, f, ensure_ascii=False, indent=1)
    found = sum(r["found"] for r in results)
    print(f"— {len(results)}곡 중 {found}곡 찾음 → {args.out}")


def cmd_apply_lyrics(args) -> None:
    from server.app.services.lyrics_service import upsert_lyrics_catalog

    with open(args.file, encoding="utf-8") as f:
        results = json.load(f)
    saved = skipped = 0
    for item in results:
        if not item.get("found") or not (item.get("lyrics") or "").strip():
            continue
        with _connect() as conn:
            row = conn.execute("SELECT display_title FROM songs WHERE song_key = ?", (item["song_key"],)).fetchone()
            has_lyrics = conn.execute(
                "SELECT 1 FROM lyrics_catalog WHERE song_key = ? AND TRIM(lyrics) != ''", (item["song_key"],)
            ).fetchone()
        if row is None or has_lyrics:  # 곡이 없어졌거나 그사이 가사가 생겼으면 건드리지 않는다
            print(f"건너뜀: {item['title']}")
            skipped += 1
            continue
        upsert_lyrics_catalog(row[0], item["lyrics"], "flo")
        saved += 1
    print(f"— 가사 저장 {saved}곡, 건너뜀 {skipped}곡")


def cmd_apply_tags(args) -> None:
    from server.app.services.song_service import song_key_for_title
    from server.app.services.song_tag_service import patch_song_tags

    with open(args.file, encoding="utf-8") as f:
        tags_by_title: dict[str, list[str]] = json.load(f)
    done = 0
    for title, tags in tags_by_title.items():
        with _connect() as conn:
            key = song_key_for_title(conn, title)
            exists = conn.execute("SELECT 1 FROM songs WHERE song_key = ?", (key,)).fetchone()
        if not exists:  # 오타로 태그 전용 곡이 생기지 않게
            print(f"곡 없음, 건너뜀: {title}")
            continue
        result = patch_song_tags(title, add=tags, user_id=args.by)
        print(f"{title}: {', '.join(result)}")
        done += 1
    print(f"— 태그 등록 {done}곡")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--data-dir", required=True, help="history/weekly_repertoire.db가 있는 데이터 폴더")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("merge", help="이름이 다른 같은 곡을 합친다 (옛 이름은 별칭으로 남는다)")
    p.add_argument("target", help="남길 곡 이름")
    p.add_argument("aliases", nargs="+", help="합칠 옛 이름")
    p.add_argument("--by", default="song_db")
    p.set_defaults(func=cmd_merge)

    sub.add_parser("exclude-event-sheets", help="'이벤트' 악보를 곡 목록에서 뺀다").set_defaults(
        func=cmd_exclude_event_sheets)
    sub.add_parser("missing-lyrics", help="가사 없는 곡 목록").set_defaults(func=cmd_missing_lyrics)

    p = sub.add_parser("fetch-lyrics", help="가사 없는 곡의 가사를 FLO에서 찾아 파일로 저장 (DB는 그대로)")
    p.add_argument("--out", required=True)
    p.add_argument("--only", nargs="*", help="이 곡들만")
    p.add_argument("--delay", type=float, default=1.0, help="요청 사이 간격(초)")
    p.set_defaults(func=cmd_fetch_lyrics)

    p = sub.add_parser("apply-lyrics", help="fetch-lyrics 결과를 가사 DB에 저장")
    p.add_argument("file")
    p.set_defaults(func=cmd_apply_lyrics)

    p = sub.add_parser("apply-tags", help='{"곡 제목": ["태그", ...]} 파일의 태그를 더한다')
    p.add_argument("file")
    p.add_argument("--by", default="auto-lyrics", help="태그를 단 사람으로 남길 이름")
    p.set_defaults(func=cmd_apply_tags)

    args = parser.parse_args(argv)
    _setup(args.data_dir)
    args.func(args)


if __name__ == "__main__":
    main()
