"""비밀 값이 git에 들어가지 않게 — .gitignore가 .env·Google 인증 파일·데이터 폴더를 계속 무시하는지,
.env.sample(커밋되는 예시 파일)에 실제 키·비밀번호가 들어가지 않았는지 확인한다."""
import os
import shutil
import subprocess

import pytest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))

SECRET_PATHS = [
    ".env", ".env.production", ".env.local", "env/.env",
    ".gdrive_oauth_token.json", ".google_auth.json", "token.json",
    "data/history/weekly_repertoire.db",
]
SECRET_KEY_ENDINGS = ("_SECRET", "_PASSWORD", "_API_KEY", "_TOKEN")  # PORR_PASSWORD_RESET_TTL_HOURS 같은 설정은 아님


def _ignored(path: str) -> bool:
    return subprocess.run(["git", "check-ignore", "-q", "--no-index", "--", path], cwd=ROOT).returncode == 0


@pytest.fixture
def git_repo():
    if shutil.which("git") is None or not os.path.exists(os.path.join(ROOT, ".git")):
        pytest.skip("git 저장소가 아님")


@pytest.mark.parametrize("path", SECRET_PATHS)
def test_secret_files_are_ignored(git_repo, path):
    assert _ignored(path), f"{path} 를 .gitignore가 무시하지 않는다 — 비밀 값이 커밋될 수 있다"


def test_env_sample_is_not_ignored(git_repo):
    assert not _ignored(".env.sample")


def test_env_sample_has_no_secret_values():
    with open(os.path.join(ROOT, ".env.sample"), encoding="utf-8") as f:
        for line in f:
            key, sep, value = line.strip().partition("=")
            if sep and not key.startswith("#") and key.strip().endswith(SECRET_KEY_ENDINGS):
                assert value.strip() == "", f".env.sample의 {key}에 값이 있다 — 실제 값은 .env에만 넣는다"
