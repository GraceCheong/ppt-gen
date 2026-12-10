"""매달 1일 노래 태그(tools/monthly_tags) — 임시 DB와 가짜 에이전트로 확인한다."""
import json
import os
import sqlite3
import sys
from types import SimpleNamespace

import pytest

ROOT = os.path.join(os.path.dirname(__file__), "..")
for _path in (ROOT, os.path.join(ROOT, "src"), os.path.join(ROOT, "tools", "monthly_tags")):
    sys.path.insert(0, _path)

import tag_songs as job  # noqa: E402
from server.app.services.lyrics_service import upsert_lyrics_catalog  # noqa: E402
from server.app.services.song_service import ensure_song  # noqa: E402
from server.app.services.song_tag_service import get_song_tags, patch_song_tags  # noqa: E402


@pytest.fixture(autouse=True)
def agent(tmp_path, monkeypatch):
    """임시 DB + 가짜 에이전트. agent.songs가 에이전트의 답, agent.calls가 받은 부탁."""
    import server.app.services.db as db_mod
    from server.app.services import lyrics_service

    history = tmp_path / "history"
    history.mkdir()
    path = str(history / "weekly_repertoire.db")
    for mod in (db_mod, lyrics_service):
        monkeypatch.setattr(mod, "history_db_path", lambda: path)
    db_mod.init_history_db()
    monkeypatch.setenv("PORR_DATA_DIR", str(tmp_path))  # main()이 바꾸는 값 — 테스트 뒤에 되돌아가게

    config_dir = tmp_path / "porr"
    config_dir.mkdir()
    (config_dir / "claude.env").write_text("CLAUDE_CODE_OAUTH_TOKEN=token\n", encoding="utf-8")
    monkeypatch.setattr(job, "CONFIG_DIR", config_dir)
    monkeypatch.setattr(job.shutil, "which", lambda name: f"/bin/{name}")

    state = SimpleNamespace(dir=tmp_path, db=path, config_dir=config_dir, calls=[], songs=[], error=None)

    def run(command, input, cwd, env, **_):
        state.calls.append(SimpleNamespace(command=command, text=input, env=env, files=sorted(os.listdir(cwd))))
        result = ({"is_error": True, "result": state.error} if state.error
                  else {"is_error": False, "structured_output": {"songs": state.songs}})
        return SimpleNamespace(returncode=int(bool(state.error)), stdout=json.dumps(result), stderr="")

    monkeypatch.setattr(job.subprocess, "run", run)
    return state


def run_job(agent, *options) -> int:
    return job.main(["--data-dir", str(agent.dir), *options])


def add_song(agent, title: str) -> str:
    """가사 없이 곡만 등록."""
    with sqlite3.connect(agent.db) as conn:
        return ensure_song(conn, title, "sheet")


def backups(agent) -> list:
    return list((agent.dir / "history").glob("*before-monthly-tags*"))


def test_tags_only_songs_without_tags(agent):
    upsert_lyrics_catalog("태그 있는 곡", "기뻐하며 왕께", "manual")
    patch_song_tags("태그 있는 곡", add=["기쁨"], user_id="someone")
    upsert_lyrics_catalog("새 노래", "주의 사랑이 나를 덮네", "manual")
    add_song(agent, "가사 없는 곡")
    agent.songs = [{"id": 1, "reason": "주의 사랑을 노래한다.", "tags": ["사랑", "#기쁨"]}]

    assert run_job(agent) == 0

    assert get_song_tags("새 노래") == ["사랑", "기쁨"]
    assert get_song_tags("태그 있는 곡") == ["기쁨"]
    assert get_song_tags("가사 없는 곡") == []
    asked = agent.calls[0].text
    assert "- 기쁨 (1곡): 태그 있는 곡" in asked  # 지금 쓰는 태그
    assert '<song id="1" title="새 노래">\n주의 사랑이 나를 덮네\n</song>' in asked
    assert asked.count("<song ") == 1  # 태그가 있는 곡과 볼 것이 없는 곡은 맡기지 않는다
    with sqlite3.connect(agent.db) as conn:
        assert {r[0] for r in conn.execute("SELECT created_by FROM song_tags WHERE song_key = '새노래'")} == {"auto-monthly"}

    (backup,) = backups(agent)
    assert backup.stat().st_mode & 0o777 == 0o600
    with sqlite3.connect(backup) as conn:  # 태그를 달기 전의 DB
        assert conn.execute("SELECT tag FROM song_tags").fetchall() == [("기쁨",)]


def test_dry_run_saves_nothing(agent, capsys):
    upsert_lyrics_catalog("새 노래", "가사", "manual")
    agent.songs = [{"id": 1, "reason": "이유", "tags": ["사랑"]}]
    assert run_job(agent, "--dry-run") == 0
    assert "- 새 노래: 사랑 — 이유" in capsys.readouterr().out
    assert get_song_tags("새 노래") == []
    assert backups(agent) == []


def test_no_agent_when_nothing_to_tag(agent):
    upsert_lyrics_catalog("태그 있는 곡", "가사", "manual")
    patch_song_tags("태그 있는 곡", add=["기쁨"])
    add_song(agent, "가사 없는 곡")
    assert run_job(agent) == 0
    assert agent.calls == []


def test_song_without_lyrics_is_read_from_its_sheets(agent, monkeypatch):
    import pymupdf
    from server.app import config

    sheet_dir = agent.dir / "sheets"
    sheet_dir.mkdir()
    monkeypatch.setattr(config, "SHEET_DRIVE_DIR", str(sheet_dir))
    with pymupdf.open() as doc:
        doc.new_page()
        doc.new_page()
        doc.save(sheet_dir / "a.pdf")
    (sheet_dir / "b.jpg").write_bytes(b"jpg")
    (sheet_dir / "c.jpg").write_bytes(b"jpg")
    key = add_song(agent, "새 노래")
    with sqlite3.connect(agent.db) as conn:
        for name, key_root, version, page in [("a.pdf", "G", 2, 1), ("b.jpg", "G", 1, 2), ("c.jpg", "A", 1, 2),
                                              ("gone.pdf", "G", 1, 3)]:
            conn.execute(
                "INSERT INTO sheet_files (id, song_title_key, display_title, normalized_title, key_root, key_mode, "
                "page_number, version, original_filename, stored_filename, storage_path, mime_type, extension, "
                "size_bytes, sha256, uploaded_by, uploaded_at, updated_at, song_key) "
                "VALUES (?, '', '', '', ?, 'major', ?, ?, '', ?, '', '', '', 0, '', '', '', '', ?)",
                (name, key_root, page, version, name, key),
            )
    agent.songs = [{"id": 1, "reason": "악보의 가사를 읽음", "tags": ["사랑"]}]

    assert run_job(agent) == 0

    # 1쪽은 a.pdf의 두 쪽, 2쪽은 두 조성 가운데 하나. 파일이 없어진 3쪽은 빼고 계속한다
    assert agent.calls[0].files == ["sheet1-1.png", "sheet1-2.png", "sheet1-3.jpg"]
    assert all(name in agent.calls[0].text for name in agent.calls[0].files)
    assert get_song_tags("새 노래") == ["사랑"]


def test_agent_can_only_read_and_gets_no_server_secrets(agent, monkeypatch):
    monkeypatch.setenv("PORR_KAKAO_CLIENT_SECRET", "secret")
    upsert_lyrics_catalog("새 노래", "가사", "manual")
    run_job(agent)
    (call,) = agent.calls
    assert call.env["CLAUDE_CODE_OAUTH_TOKEN"] == "token"
    assert "PORR_KAKAO_CLIENT_SECRET" not in call.env
    assert {"--restricted", "--strict-mcp-config"} <= set(call.command)
    assert call.command[call.command.index("--tools") + 1] == "Read"
    assert "token" not in call.command


@pytest.mark.parametrize("raw, expected", [
    (["#하나님나라", "하나님 나라", "감사"], ["하나님 나라", "감사"]),  # 쓰던 태그의 표기로, 한 번만
    (["성탄", "부활", "감사"], ["성탄", "감사"]),                      # 새 태그는 하나만
    (["설명처럼 길게 쓴 태그", " "], []),
    (["감사", "사랑", "은혜", "기쁨", "소망"], ["감사", "사랑", "은혜", "기쁨"]),
])
def test_clean_tags(raw, expected):
    known = {"하나님나라": "하나님 나라", "감사": "감사", "사랑": "사랑", "은혜": "은혜", "기쁨": "기쁨", "소망": "소망"}
    assert job.clean_tags(raw, known) == expected


def test_agent_failure_saves_nothing(agent, capsys):
    upsert_lyrics_catalog("새 노래", "가사", "manual")
    agent.error = "Not logged in"
    assert run_job(agent) == 1
    assert "Not logged in" in capsys.readouterr().err
    assert get_song_tags("새 노래") == []


def test_missing_login_says_how_to_log_in(agent, capsys):
    (agent.config_dir / "claude.env").unlink()
    upsert_lyrics_catalog("새 노래", "가사", "manual")
    assert run_job(agent) == 1
    assert "login.sh" in capsys.readouterr().err
    assert agent.calls == []
