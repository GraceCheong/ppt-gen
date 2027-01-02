"""PPT 완료 문구 — 가사가 없어 빠진 곡을 알린다."""
from server.app.workers.ppt_worker import done_message


def test_all_songs_included():
    assert done_message({"appended_count": 2, "skipped_titles": []}) == "PPT 생성 완료 (2곡)"


def test_skipped_songs_are_named():
    message = done_message({"appended_count": 1, "skipped_titles": ["지어낸 곡 하나", "지어낸 곡 둘"]})
    assert message == "PPT 생성 완료 (1곡) · 가사가 없어 빠진 곡: 지어낸 곡 하나, 지어낸 곡 둘"
