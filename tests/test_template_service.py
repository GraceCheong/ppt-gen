"""템플릿 이름 → 파일 찾기 — 폴더 목록에서 같은 이름만 찾는다 (2026-12-27 전에는 삭제가 이름을 따로 다듬어
띄어쓰기 있는 템플릿을 못 지웠고, 조회는 '../'를 따라가 다른 교회 폴더의 템플릿도 가리킬 수 있었다)."""
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))


@pytest.fixture
def svc(tmp_path, monkeypatch):
    import server.app.services.template_service as template_svc

    root = tmp_path / "templates"
    root.mkdir()
    monkeypatch.setattr(template_svc, "_server_template_dir", lambda: str(root))
    for name in ("공용.pptx", "songlist_template.pptx"):
        (root / name).write_bytes(b"pptx")
    other = root / "scopes" / "church_B교회"
    other.mkdir(parents=True)
    (other / "비밀.pptx").write_bytes(b"pptx")
    (tmp_path / "바깥.pptx").write_bytes(b"pptx")  # 템플릿 폴더 밖의 .pptx
    template_svc.root = root
    return template_svc


def test_templates_with_spaces_and_brackets_can_be_deleted(svc):
    scoped = svc._scoped_template_dir("church_A교회")
    for name in ("우리 템플릿.pptx", "주일 (2).pptx", "v1.2 성탄.pptx"):
        open(os.path.join(scoped, name), "wb").close()

    listed = [t["id"] for t in svc.list_templates_for_scope("church_A교회") if t["deletable"]]
    assert sorted(listed) == ["v1.2 성탄", "우리 템플릿", "주일 (2)"]
    for template_id in listed:  # 목록에 나온 이름 그대로 지운다
        svc.delete_scoped_template("church_A교회", template_id)
    assert os.listdir(scoped) == []

    with pytest.raises(FileNotFoundError):
        svc.delete_scoped_template("church_A교회", "우리 템플릿")
    # 전역 템플릿과 다른 교회 템플릿은 지울 수 없다
    for template_id in ("공용", "../church_B교회/비밀", "../../공용"):
        with pytest.raises(FileNotFoundError):
            svc.delete_scoped_template("church_A교회", template_id)
    assert (svc.root / "공용.pptx").exists() and (svc.root / "scopes" / "church_B교회" / "비밀.pptx").exists()


def test_resolve_finds_scope_then_server_templates(svc):
    scoped = svc._scoped_template_dir("church_A교회")
    open(os.path.join(scoped, "우리 템플릿.pptx"), "wb").close()

    assert svc.resolve_template_path("우리 템플릿", scope="church_A교회") == os.path.join(scoped, "우리 템플릿.pptx")
    assert svc.resolve_template_path("우리 템플릿.pptx", scope="church_A교회") == os.path.join(scoped, "우리 템플릿.pptx")
    assert svc.resolve_template_path("공용", scope="church_A교회") == os.path.join(str(svc.root), "공용.pptx")
    assert svc.resolve_songlist_template_path("songlist_template") == os.path.join(str(svc.root), "songlist_template.pptx")


def test_resolve_does_not_follow_paths_out_of_the_folder(svc):
    fallback = svc.resolve_template_path(None, scope="guest")  # 이름이 없을 때 쓰는 템플릿
    for template_id in ("../church_B교회/비밀", "scopes/church_B교회/비밀", "../../../바깥", "../../바깥.pptx"):
        assert svc.resolve_template_path(template_id, scope="guest") == fallback
    default = os.path.join(str(svc.root), "songlist_template.pptx")
    for template_id in ("scopes/church_B교회/비밀", "../바깥", "../../바깥"):
        assert svc.resolve_songlist_template_path(template_id) == default
