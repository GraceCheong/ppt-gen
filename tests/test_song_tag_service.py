"""song_tag_service 단위 테스트 — 임시 DB 사용."""
import os
import sqlite3
import sys
import unicodedata

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from server.app.services import song_tag_service as svc  # noqa: E402
from server.app.services.song_tag_service import TagValidationError  # noqa: E402


@pytest.fixture(autouse=True)
def _db(tmp_path, monkeypatch):
    import server.app.services.db as db_mod
    path = str(tmp_path / "tags.db")
    monkeypatch.setattr(db_mod, "history_db_path", lambda: path)
    db_mod.init_history_db()
    return path


# ── 정규화 ────────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("title, expected", [
    ("주의 은혜라", "주의은혜라"),
    ("주의 은혜라, Your Grace", "주의은혜라"),        # 가사 DB와 같은 한국어 파트 키
    ("  주의   은혜라  ", "주의은혜라"),               # 띄어쓰기는 무시
    ("주의은혜라", "주의은혜라"),                      # '거룩 영원히' = '거룩영원히'
    ("마음의_예배", "마음의예배"),                      # 파일 이름식 밑줄
    ("Way Maker", "waymaker"),
    ("", ""),
])
def test_normalize_song_key(title, expected):
    assert svc.normalize_song_key(title) == expected


def test_normalize_song_key_nfd_equals_nfc():
    nfd = unicodedata.normalize("NFD", "주의 은혜라")
    assert nfd != "주의 은혜라"
    assert svc.normalize_song_key(nfd) == "주의은혜라"


@pytest.mark.parametrize("raw, expected", [
    ("경배", "경배"),
    ("#경배", "경배"),
    ("##경배", "경배"),
    ("  빠른   곡 ", "빠른 곡"),
    ("\t#\tCCM\n", "CCM"),
    ("a,b", "a b"),
    ("C#", "C#"),           # 뒤쪽 '#'은 유지
    ("", ""),
    ("   ", ""),
])
def test_normalize_tag(raw, expected):
    assert svc.normalize_tag(raw) == expected


# ── 조회 / 증분 수정 ──────────────────────────────────────────────────────────

def test_patch_add_and_get_in_insertion_order():
    tags = svc.patch_song_tags("주의 은혜라", add=["경배", "#빠른곡", "CCM"], user_id="u1")
    assert tags == ["경배", "빠른곡", "CCM"]
    assert svc.get_song_tags("주의 은혜라") == ["경배", "빠른곡", "CCM"]


def test_title_variants_share_tags():
    svc.patch_song_tags("주의 은혜라, Your Grace", add=["경배"])
    assert svc.get_song_tags("주의  은혜라") == ["경배"]
    assert svc.get_song_tags(unicodedata.normalize("NFD", "주의 은혜라")) == ["경배"]


def test_add_is_case_insensitive_and_idempotent():
    svc.patch_song_tags("곡", add=["CCM"])
    tags = svc.patch_song_tags("곡", add=["ccm", "CCM", "경배"])
    assert tags == ["CCM", "경배"]


def test_duplicates_within_one_request_are_collapsed():
    assert svc.patch_song_tags("곡", add=["A", "a", "#A"]) == ["A"]


def test_remove_is_case_insensitive_and_missing_is_noop():
    svc.patch_song_tags("곡", add=["CCM", "경배"])
    assert svc.patch_song_tags("곡", remove=["ccm", "없는태그"]) == ["경배"]


def test_remove_then_add_in_same_request():
    svc.patch_song_tags("곡", add=["느린곡"])
    assert svc.patch_song_tags("곡", add=["빠른곡"], remove=["느린곡"]) == ["빠른곡"]


def test_unknown_song_has_no_tags():
    assert svc.get_song_tags("없는 곡") == []
    assert svc.get_song_tags("") == []


def test_max_tags_per_song_rolls_back():
    first = [f"태그{i}" for i in range(svc.MAX_TAGS_PER_SONG)]
    assert len(svc.patch_song_tags("곡", add=first)) == svc.MAX_TAGS_PER_SONG
    with pytest.raises(TagValidationError):
        svc.patch_song_tags("곡", add=["하나더"], remove=[])
    assert svc.get_song_tags("곡") == first  # 롤백 확인


def test_tag_too_long_rejected():
    with pytest.raises(TagValidationError):
        svc.patch_song_tags("곡", add=["가" * (svc.MAX_TAG_LEN + 1)])
    assert svc.get_song_tags("곡") == []


@pytest.mark.parametrize("title", ["", "   ", ", English Only"])
def test_empty_title_rejected(title):
    with pytest.raises(TagValidationError):
        svc.patch_song_tags(title, add=["경배"])


def test_add_must_be_list():
    with pytest.raises(TagValidationError):
        svc.patch_song_tags("곡", add="경배")


# ── 곡 마스터(songs)와의 관계 ─────────────────────────────────────────────────

def _songs(path: str) -> list[tuple[str, str, str]]:
    with sqlite3.connect(path) as conn:
        return conn.execute("SELECT song_key, display_title, source FROM songs ORDER BY song_key").fetchall()


def test_tagging_a_new_song_registers_it_with_the_latest_title(_db):
    svc.patch_song_tags("주의 은혜라", add=["경배"])
    svc.patch_song_tags("주의 은혜라, Your Grace", add=["CCM"])
    assert _songs(_db) == [("주의은혜라", "주의 은혜라, Your Grace", "tag")]


def test_tags_do_not_rename_songs_from_sheets_or_repertoire(_db):
    from server.app.services.song_service import SOURCE_REPERTOIRE, ensure_song
    with sqlite3.connect(_db) as conn:
        ensure_song(conn, "Way Maker", SOURCE_REPERTOIRE)
        conn.commit()
    svc.patch_song_tags("WAY MAKER", add=["CCM"])
    assert _songs(_db) == [("waymaker", "Way Maker", "repertoire")]
    assert svc.get_song_tags("Way Maker") == ["CCM"]


def test_remove_only_does_not_register_a_song(_db):
    assert svc.patch_song_tags("없는 곡", remove=["경배"]) == []
    assert _songs(_db) == []


def test_rejected_patch_does_not_register_a_song(_db):
    too_many = [f"t{i}" for i in range(svc.MAX_TAGS_PER_SONG + 1)]
    with pytest.raises(TagValidationError):
        svc.patch_song_tags("새 곡", add=too_many)
    assert _songs(_db) == []


def test_tag_needs_a_parent_song(_db):
    """외래키를 켠 연결에서는 songs에 없는 곡에 태그를 넣을 수 없다."""
    with sqlite3.connect(_db) as conn:
        conn.execute("PRAGMA foreign_keys = ON")
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("INSERT INTO song_tags (song_key, tag, created_at) VALUES ('없는 곡', '경배', 'now')")


def test_deleting_a_song_deletes_its_tags(_db):
    svc.patch_song_tags("곡", add=["경배", "CCM"])
    svc.patch_song_tags("다른 곡", add=["경배"])
    with sqlite3.connect(_db) as conn:
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("DELETE FROM songs WHERE song_key = '곡'")
        conn.commit()
    assert svc.get_song_tags("곡") == []
    assert svc.get_song_tags("다른 곡") == ["경배"]


# ── 전체 태그 목록 ────────────────────────────────────────────────────────────

def test_list_all_tags_counts_and_order():
    svc.patch_song_tags("곡1", add=["경배", "빠른곡"])
    svc.patch_song_tags("곡2", add=["경배"])
    svc.patch_song_tags("곡3", add=["ccm"])
    svc.patch_song_tags("곡4", add=["CCM"])
    items = svc.list_all_tags()
    counts = {i["tag"].lower(): i["count"] for i in items}
    assert counts == {"경배": 2, "ccm": 2, "빠른곡": 1}
    assert items[-1]["tag"] == "빠른곡"


def test_list_all_tags_query_and_like_escaping():
    svc.patch_song_tags("곡1", add=["100%", "빠른곡"])
    assert [i["tag"] for i in svc.list_all_tags(q="빠")] == ["빠른곡"]
    assert [i["tag"] for i in svc.list_all_tags(q="%")] == ["100%"]
    assert svc.list_all_tags(q="_") == []


def test_list_all_tags_limit():
    svc.patch_song_tags("곡", add=[f"t{i}" for i in range(10)])
    assert len(svc.list_all_tags(limit=3)) == 3
