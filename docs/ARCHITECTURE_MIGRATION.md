# PO,RR 아키텍처 마이그레이션 현황

> **상태**: Phase 1–6 완료. 현재는 기능 추가 단계.
>
> **2026-12**: 데스크톱 앱(Phase 5 Tauri, Phase 6 사이드카)과 CustomTkinter/ttk GUI 코드를 삭제했다. UI는 React 웹앱 하나다. 이미 설치된 데스크톱 앱이 운영 서버를 부를 수 있어 Legacy API는 서버에 남겨 둔다. 아래 Phase 5–6은 기록으로만 남긴다.

---

## 전체 목표 아키텍처 (달성됨)

```
Python 생성 엔진
    ↓
FastAPI 서버 (server/app/)
    ↓
Job 큐 / 변환 워커
    ↓
DB + 파일 저장소

UI 계층:
  React Web App (apps/web/)  — 데스크톱 앱·GUI는 2026-12 삭제
```

---

## Phase 완료 현황

### ✅ Phase 1 — 코어 추출

`src/porr_core/` 생성:
- `repertoire.py` — 레파토리 텍스트 파싱, 정규화
- `sequence.py` — 시퀀스 파트 정규화, 마지막 반복 파트 감지
- `slide_estimator.py` — 예상 슬라이드 수 계산
- `schemas.py` — SongEntry, PptSettings, PptGeneratePayload

CustomTkinter 앱은 새 core 모듈을 호출하는 방식으로 변경. 기존 동작 보존.

---

### ✅ Phase 2 — 서버 API 리팩터

`server/convert_server.py` → `server/app/` 구조로 분리:

```
server/app/
  main.py
  config.py        환경변수 로드 (PORR_EDIT_PASSWORD 등)
  state.py         전역 상태 (executor 등)
  api/
    health.py
    templates.py
    lyrics.py
    history.py
    exports.py
    jobs.py
    errors.py
  services/
    lyrics_service.py
    history_service.py
    template_service.py
    ppt_generation_service.py
    songlist_service.py
    db.py
```

기존 엔드포인트 유지 (레거시 GUI 호환). `/api` prefix 신규 엔드포인트 추가.

---

### ✅ Phase 3 — Job 기반 export API

메모리 기반 Job Store로 비동기 PPT 생성 구현:

```
server/app/
  jobs/
    job_store.py   메모리 dict 기반, job_id → ExportJob
    job_models.py  JobStatus(queued/running/succeeded/failed), ExportJob
  workers/
    ppt_worker.py
    songlist_worker.py
  storage/
    local_storage.py   out/ 경로 관리
```

추가 API:
```
POST /api/exports/pptx
POST /api/exports/songlist-card
GET  /api/jobs/{job_id}
GET  /api/jobs/{job_id}/download
```

---

### ✅ Phase 4 — React Web MVP

`apps/web/` — React + Vite + TypeScript + Tailwind v4:

- 3-panel 작업 화면 (`/app`)
- dnd-kit setlist 드래그 정렬
- TanStack Query로 서버 상태 관리
- Zustand store (`projectStore.ts`)
- Job polling → 완료 시 다운로드

---

### ✅ Phase 5 — Tauri Desktop (2026-12 삭제)

`apps/desktop/` — Tauri v2:

- React 웹 UI 재사용 (web dist)
- `get_server_url` Tauri command로 서버 URL 주입
- Rust sidecar 모듈 구조

---

### ✅ Phase 6 — Local FastAPI Sidecar (2026-12 삭제)

- `server/porr_server_main.py` — 단독 실행 진입점
- `tools/build_sidecar.py` — PyInstaller 패키징
- Tauri sidecar 연동

---

## Phase 6 이후 — 기능 추가

### 웹 UI 기능

| 기능 | 경로 | 주요 변경 |
|---|---|---|
| 모바일 셋리스트 정렬 | `SetlistPanel`, `SongCard` | ▲▼ 버튼 (dnd 대안) |
| 송리스트 카드 생성 | `DeckPanel` | `/api/exports/songlist-card` Job 연동 |
| 이력 페이지 달력 뷰 | `CalendarView.tsx` | 월별 달력 + 토요일 상세 패널 |
| 이력 수정 | `HistoryPage.tsx`, `history.py` | PUT endpoints, 비밀번호 인증 |
| 담당자 관리 | `CalendarView.tsx`, `history.py` | 인도자·반주자·기도자 upsert |
| 곡 관계도 | `GraphPage.tsx` | ForceGraph2D, 동적 색상, D+N |
| 노래 DB 자동 저장 | `lyrics.py`, `history.py` | 이력 저장 시 자동 upsert |
| 노래 태그 | `TagInput`, `SongTagsField`, `UploadModal`, `LyricsEditorPanel`, `LyricsSearchDialog`, `DrivePage`, `TagChips` | `/api/songs/tags` delta PATCH, 곡 제목 기준 전역 태그 (곡 마스터 `songs`의 하위 테이블). 셋리스트 '노래 검색해 추가'와 악보 페이지는 태그로도 찾는다 (`/api/lyrics/search`, `/api/sheets/search` — `matched_tags`), 악보 목록·격자는 곡 태그(`tags`)를 보여 준다. 매달 1일에는 Claude 에이전트가 태그 없는 곡에 태그를 단다 (`tools/monthly_tags`, `docs/MonthlyTags.md`) |
| 공개 페이지 · AdSense | `HomePage.tsx`, `PrivacyPage.tsx`, `PublicLayout.tsx`, `prerender.tsx`, `AdSenseBanner.tsx`, `deploy/Caddyfile` | 소개(`/`)·개인정보처리방침(`/privacy`)을 로그인 없이 공개하고 빌드 때 HTML로 미리 그림, `index.html` AdSense 스크립트, `ads.txt`, 루트 도메인 `sccatempo.app`은 공개 페이지만 (`docs/AdSense.md`) |
| 이 노래 싫어요 | `DislikePage.tsx`, `Header.tsx`, `App.tsx` | `/dislikes` 탭 — 교회별 싫어요 랭킹 + YouTube 임베드 |
| 진행 순서 입력 정리 | `SequenceInput.tsx` | 프리셋·마지막 파트 삭제 버튼 제거 (텍스트 입력 + 파트 배지) |
| 곡 관계도 레이아웃 | `GraphPage.tsx` | 반발력↓·노드↑·많이 쓰인 곡 중앙·레이블 겹침 생략, link 객체 변형 버그 수정 |

### 서버 API 추가

```
POST /api/lyrics/bulk                                    ← 가사 없어도 title+sequence 일괄 등록
POST /api/history/weekly                                ← 이력 생성 + lyrics_catalog 자동 upsert
PUT  /api/history/weekly/{date}/entries                 ← 곡 목록 수정 (비밀번호)
PUT  /api/history/weekly/{date}/roles                   ← 담당자 수정 (비밀번호)
PUT  /auth/email                                         ← 본인 이메일 등록/변경
POST /auth/password-reset/request                       ← 비밀번호 찾기 요청 (이메일 필요)
GET  /auth/admin/password-reset/{token}                 ← 관리자 승인/거절 확인 화면 (HTML)
POST /auth/admin/password-reset/{token}/approve         ← 관리자 승인
POST /auth/admin/password-reset/{token}/reject          ← 관리자 거절
GET    /api/tags?q=&limit=                              ← 태그 목록 (공개)
GET    /api/songs/tags?title=                           ← 곡 태그 (공개)
PATCH  /api/songs/tags                                  ← {title, add, remove} delta (로그인)
GET    /api/dislikes                                    ← 내 교회 싫어요 랭킹 (로그인, 이하 동일)
POST   /api/dislikes                                    ← {url, title?} 등록 / 이미 있으면 1표
PUT    /api/dislikes/{id}/vote                          ← 싫어요 (멱등)
DELETE /api/dislikes/{id}/vote                          ← 싫어요 취소 (멱등)
DELETE /api/dislikes/{id}                               ← 삭제 (등록자·관리자)
```

### DB 변경

**`weekly_repertoire` 테이블 컬럼 추가:**
- `worship_leader` — 인도자
- `accompanist` — 반주자
- `prayer_person` — 기도자

**`users` 테이블 컬럼 추가:**
- `email` — 비밀번호 찾기/계정 복구 용 (기존 회원은 빈 문자열로 migration)

**신규 테이블:**
- `password_reset_requests` — token_hash(PK), user_id, status(pending/approved/rejected/expired), requested_at, decided_at, expires_at
- `songs` — 곡 마스터. song_key(PK, `normalize_song_key`: NFC → 한국어 제목 → 소문자, 띄어쓰기·밑줄 제거), display_title, source(sheet/repertoire/lyrics/tag), created_at, updated_at
  - 서버 시작 시 레파토리·활성 악보 곡명으로 백필. 이후 이력 저장·악보 업로드/이름 변경·Drive 등록·가사 저장 시 `song_service.ensure_song()`
  - 곡 이름 = 레파토리에서 가장 많이 쓴 표기 → 띄어쓰기가 많은 표기 → 최근 표기 (`refresh_song_titles`, 시작 시 + 이력 저장 시)
  - `song_usage_events.song_key`도 같은 키 규칙. 그래프(`/api/graph`)가 이 표를 읽는다
- `sheet_files.song_key`, `lyrics_catalog.song_key` — songs 연결 (ON UPDATE CASCADE, ON DELETE SET NULL, 인덱스 `idx_<table>_song_key`). 곡 제목은 songs에서 (`song_title`)
  - 악보 → 곡 이름: `sheet_song_title()` — 악보 이름에서 '리드시트'·'피아노'·'반주용'·'Intro' 꼬리, '_C' 조성 표기, 밑줄 제거
  - 가사 → 곡 제목: songs 제목의 한국어 파트 (`lyrics_song_title`). `/api/lyrics/by-title`은 띄어쓰기만 다른 제목도 같은 곡 가사로 찾는다
- 서버 시작 시 `_migrate_link_songs()`: 같은 키가 된 곡 합치기(`merge_duplicate_songs`, 태그·사용 기록·연결 이동) → 악보·가사 연결(악보 이름 꼬리로 잘못 생긴 sheet 곡은 정리) → `resync_usage_events`(이력과 다른 주만 다시 만듦) → 곡 이름 갱신
- `song_tags` — songs의 하위 테이블. song_key → `songs(song_key)` ON UPDATE/DELETE CASCADE, (song_key, tag COLLATE NOCASE) PK, created_by, created_at. 인덱스 `idx_song_tags_tag`
  - 곡 이름은 songs에만 둔다. 초기 구조(태그 행마다 display_title, 외래키 없음)는 등록 순서(rowid)를 보존하며 재구성
  - 외래키 검사를 켜지 않은 연결에서 들어간 고아 태그는 서버 시작 시 부모 곡(source='tag')을 만들어 보정
- `disliked_songs` — id(PK), church, video_id, source(youtube/youtube_music), url, title, author, embeddable, created_by, created_at, `UNIQUE(church, video_id)`
- `disliked_song_votes` — (song_id, user_id) PK, created_at. 인덱스 `idx_disliked_song_votes_user`
- 모두 `init_history_db()` 마이그레이션 (song_tags 재구성 외에는 기존 테이블 변경 없음)

**인덱스 정리 (`_migrate_tune_indexes`):**
- 제거: `idx_history_church_date` — PK (church, week_end_date) 자동 인덱스와 같은 열이라 중복
- 추가: `idx_sheet_files_drive_file`, `idx_sheet_files_stored` (Drive 동기화가 파일마다 조회), `idx_auth_sessions_user` (비밀번호 변경 시 세션 삭제)
- `tests/test_db_migration.py`가 중복 인덱스와 행 단위 조회의 인덱스 사용을 검사한다

**외래키:** SQLite는 연결마다 `PRAGMA foreign_keys = ON`을 켜야 검사한다 — 현재는 `song_tag_service._connect()`만 켠다.

**`lyrics_catalog` upsert 정책 변경:**
- 빈 가사로 upsert 시 기존 가사 보존 (`CASE WHEN excluded.lyrics != '' THEN ...`)

---

## 현재 구현 규칙 (신규 작업 시 참고)

### 날짜
- 프론트: `toISOString()` 사용 금지 → `getFullYear()/getMonth()/getDate()` 사용 (UTC+9 오프셋)
- 서버: `datetime.date.fromisoformat()` 표준 처리

### 시퀀스 입력
- `onChange`: raw 값 저장
- `onBlur`: `normalizeSeq()` 호출
- 이유: 입력 중 `-` / 공백이 즉시 제거되는 버그 방지

### 비밀번호
- `.env` 파일의 `PORR_EDIT_PASSWORD`에만 저장 (값은 문서에도 적지 않음)
- `server/app/config.py`에서 `os.environ.get()` 로드
- 절대 git에 커밋하지 않음

### 그래프 컴포넌트 (`GraphPage.tsx`)
- 배치는 고정 레이아웃: `lib/graphLayout.ts`의 `computeGraphLayout()`을 Web Worker(`lib/graphLayout.worker.ts`)에서 돌리고(`hooks/useGraphLayout.ts`, 워커를 못 쓰면 화면 스레드), 결과를 노드의 `x/y/fx/fy`로 넘긴다 — 선 교차를 없애기 위해 실시간 시뮬레이션·노드 드래그를 끔 (`cooldownTicks=0`, `enableNodeDrag=false`)
  - 묶음(연결 요소)마다: d3로 넓게 펼침 → 충돌(선 교차·곡을 지나는 선·겹친 곡)에 얽힌 곡을 후보 자리로 옮겨 풀기(+ 흔들기, 재시도) → 실시간 레이아웃과 같은 힘으로 충돌을 늘리지 않게 다듬기 → 묶음끼리 겹치지 않게 모으기
  - 계산량은 시간이 아니라 검사 횟수(`SEARCH_BUDGET`/`WORK_BUDGET`)로 제한 — 같은 데이터면 같은 배치
  - 수치를 바꿀 때는 오프라인으로 교차 수를 비교한다: 실데이터(36곡 → 0개, 이전 약 55개)와 주당 3곡 합성 그래프(평면 32개 중 20개 0, 나머지 1~14개, 최대 약 1.1초)
- `graphData`는 배치 결과가 나올 때만 만든다 — 노드·link 모두 사본 (force-graph가 link의 `source/target`을 노드 객체로 바꾸므로 문자열 id 사본, 끝점은 항상 `linkId()`/`endpointId()`로 읽는다). 레이블도 좌표가 있는 `graphData.nodes`로 그린다
- 노드 색 = 서버가 주는 `recency`(최근 사용 순위 0..1) → 앱 팔레트 primary-500 → primary-300 → warning-500 → danger-500

### 주차 계산
- `isoWeekNum(dateStr)` — `CalendarView.tsx`에서 export
- `formatWeekLabel(weekEndDate)` — `N주차, YY.MM.DD` 형식

### PPT 템플릿 파일 처리 (`src/ppt_service.py`)
- `build_integrated_pptx()`는 `template_path`를 절대 직접 열지 않는다 — 항상 임시 작업 디렉터리로 복사한 뒤 그 복사본만 `Presentation()`으로 연다.
- 이유: `/api/exports/pptx` job 경로는 서버에 저장된 공유/Google Drive 동기화 템플릿 파일 경로를 그대로 넘겨받는다. 원본을 직접 열면 동기화 중 파일 잠금이나 동시 접근 문제가 생길 수 있다.
- 출력 경로(`output_pptx_path`)는 항상 템플릿과 다른 경로여야 한다 (`prs.save()`가 원본을 덮어쓰지 않도록).

### 송리스트 카드 렌더링 (`src/songlist_renderer.py`)
- `songlist_builder.build_songlist_card()`는 렌더러를 먼저 쓰고, `UnsupportedTemplate`이나 예외가 나면 기존 경로(Windows COM → python-pptx + LibreOffice)로 만든다.
- 렌더러는 템플릿 첫 슬라이드의 그림(늘이기·자르기·투명도·회전·반전), 단색 사각형, 글상자(내장 글꼴 → 설치 글꼴(fc-match) → 한글 대체 글꼴, 테마 글꼴 `+mn-lt` 등)를 z-order대로 그린다. 그룹·표·차트·그라데이션·윤곽선·테마 색은 지원하지 않는다.
- 내장 글꼴은 `p:embeddedFont`의 EOT에서 꺼낸다 (XOR 암호화 지원, MTX 압축은 미지원 → 대체 글꼴).
- 대체 텍스트: `곡 N` 제목 칸, `song`/`list` 주차 색(`get_week_color`), `neon`/`네온` Canva 네온. Canva PPTX 내보내기는 네온 효과를 빼 버려서 대체 텍스트로 되살린다.
- Canva에 맞춘 규칙 (Canva PNG와 픽셀 비교로 확인): 줄 높이가 글꼴 높이보다 크면 남는 간격을 ascent:descent 비율로 나눈다. 네온 = 글자는 같은 색상(hue)으로 밝게, 빛은 명도 0.48의 진한 색으로 표준편차 0.03~0.48em 다섯 겹 가우시안의 합.
- 제목 배치: 제목 칸들의 영역 가운데에, 위·아래 회전 없는 글상자와 겹치지 않게. 넘치면 곡 사이 간격(최소 줄 높이 ×0.4) → 글자 크기(최소 ×0.58) 순으로 줄인다.
- 서버 템플릿(`assets/templates/songlist_template.pptx`)은 git에 없다 (`*.pptx` 무시, Drive 폴더에서 gdown `resume=True`로 받음 — 이미 있는 파일은 덮어쓰지 않으므로 템플릿을 바꿀 때는 서버 파일을 직접 교체한다).

---

## 현재 파일 구조

```
c:\dev\ppt-gen\
├── apps/
│   └── web/          React + Vite 웹앱
├── server/
│   ├── app/          FastAPI 앱 (main, api/, services/, jobs/, workers/, storage/)
│   └── convert_server.py         uvicorn 진입점 (server.convert_server:app)
├── src/
│   ├── porr_core/    코어 로직
│   └── constants.py  SERVER_PORT 등
├── tools/
│   ├── song_db.py    곡 합치기 · 가사 다운로드 · 태그 일괄 작업
│   └── monthly_tags/ 매달 1일 Claude 에이전트로 노래 태그 달기
├── deploy/
│   └── Caddyfile     운영 웹 서버 설정 (/etc/caddy/Caddyfile)
├── tests/
├── .env              PORR_EDIT_PASSWORD (gitignore)
└── docs/
    ├── AdSense.md
    ├── ARCHITECTURE_MIGRATION.md  (이 파일)
    ├── ImplementationMemory.md
    ├── MonthlyTags.md
    └── Service.md
```

---

## 향후 작업 아이디어

| 아이디어 | 설명 |
|---|---|
| 레파토리 붙여넣기 (웹) | `V1 한나의노래\nV2 사랑해요` 형식 → setlist 자동 구성 |
| 가사 자동 다운로드 (웹) | 곡 선택 시 FLO 가사 찾기 자동 실행 |
| 템플릿 미리보기 | 썸네일 API + 웹 표시 |
| 그래프 클러스터 필터 | 특정 곡군만 표시 |
| 태그 활용 | 셋리스트 카드 태그 표시, 그래프 태그 필터, 이력 등록 모달 태그 입력 |

---

## 보존해야 할 기존 동작

아래는 변경 시 반드시 검증해야 한다:

- **반복 파트 강조 없음**: `…-C-C`, `V1-V1` 등 연속 반복 파트를 특별 취급(스킵/볼드/색상 강조)하지 않는다. 모든 파트는 순서대로 각각 슬라이드가 생성된다 (2026-09-10 기능 제외 결정, `find_trailing_repeat_indices` 제거).
- **PPT 레이아웃 placeholder 폰트 상속**: `add_slide()` 직후 `lstStyle/pPr/rPr` 복사
- **가사 카탈로그 source 우선순위**: `manual > history > flo·bugs` (flo: FLO에서 받은 가사, bugs: 예전 Bugs 가사)
- **주간 이력 기준**: 토요일(`week_end_date`) 기준 저장
- **오류 리포트**: 가사 원문/레파토리 원문 제외
- **첫 화면**: 로그인했거나 Guest Mode면 `/`에서 `/app`으로 간다. 카카오 로그인 실패 알림(`/?kakao=…`)은 로그인 화면에 나온다

