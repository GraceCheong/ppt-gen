# 매달 1일 노래 태그 — Claude 에이전트

매달 1일 오전 6시(한국 시간)에 서버가 **태그가 하나도 없는 곡**을 모아 Claude 에이전트에게 맡기고, 에이전트가 고른 태그를 저장한다.

| 파일 (`tools/monthly_tags/`) | 하는 일 |
|---|---|
| `prompt.md` | 에이전트에게 시키는 말. 태그 고르는 기준을 바꾸려면 이 파일만 고친다 |
| `tag_songs.py` | 곡 모으기 → 에이전트 부르기 → 답 다듬기 → DB 백업 → 태그 저장 |
| `porr-monthly-tags.timer` · `.service` | 서버 예약 작업 (systemd) |
| `login.sh` | 에이전트의 Claude 로그인 (1년에 한 번) |

## 규칙

- 태그가 하나라도 있는 곡은 건드리지 않는다.
- 가사가 있으면 가사를, 없으면 악보를 보고 고른다. 둘 다 없는 곡은 건너뛰고 다음 달에 다시 본다.
- 지금 쓰는 태그에서 2~3개(최대 4개)를 고른다. 새 태그는 곡마다 하나까지만 만든다.
- 에이전트는 작업 폴더에 놓인 악보 그림을 읽는 것 말고는 아무것도 하지 못한다 (`--restricted --tools Read`). 저장은 `tag_songs.py`가 하고, 저장하기 전에 DB를 `weekly_repertoire.before-monthly-tags-<UTC 시각>.db`로 백업한다.
- 에이전트가 단 태그는 `song_tags.created_by`가 `auto-monthly`다.

## 설치 (서버에서 한 번)

1. Claude Code 설치. 시험해 본 버전으로 고정하고 자동으로 올리지 않는다.

   ```bash
   curl -fsSL https://claude.ai/install.sh | bash -s 2.1.335
   ```

2. 로그인. 토큰은 `~/.config/porr/claude.env`에만 저장된다 (git에 올리지 않는다).

   ```bash
   bash /home/ubuntu/ws/ppt-gen/tools/monthly_tags/login.sh
   ```

3. 예약 등록

   ```bash
   cd /home/ubuntu/ws/ppt-gen/tools/monthly_tags && sudo install -m 644 porr-monthly-tags.service porr-monthly-tags.timer /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now porr-monthly-tags.timer
   ```

## 자주 쓰는 명령

| 하고 싶은 일 | 명령 |
|---|---|
| 다음 실행 시각 보기 | `systemctl list-timers porr-monthly-tags.timer` |
| 지난 결과 보기 | `journalctl -u porr-monthly-tags -n 50 --no-pager` |
| 지금 한 번 실행 | `sudo systemctl start porr-monthly-tags` |
| 저장 없이 시험 | `python tools/monthly_tags/tag_songs.py --data-dir /home/ubuntu/ws/data --dry-run` |
| 에이전트에게 보낼 내용만 보기 | 위 명령에서 `--dry-run` 대신 `--show` |
| 끄기 | `sudo systemctl disable --now porr-monthly-tags.timer` |

실패하면(인터넷 끊김, 사용량 초과 등) 한 시간 뒤에 다시 하고, 하루에 네 번까지 한다. 로그인은 1년 뒤에 끝난다 — 결과에 로그인 오류가 보이면 `login.sh`를 다시 실행한다.
