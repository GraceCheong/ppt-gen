# CLAUDE.md

## Project: PO,RR

예배 PPT 및 송리스트 카드를 생성하는 도구.

---

## 현재 아키텍처

```
Python 생성 엔진 (ppt_builder, ppt_service, songlist_builder)
        ↓
FastAPI 서버 (server/app/)  —  port 8010
        ↓
React Web App (apps/web/)   —  Vite + TypeScript + Tailwind v4
        ↓
Tauri Desktop (apps/desktop/) — v2, local sidecar 포함
```

| 레이어 | 경로 | 비고 |
|---|---|---|
| GUI (Legacy) | `src/main_ttk.py`, `src/main.py` | ttkbootstrap / CustomTkinter |
| 코어 로직 | `src/porr_core/` | repertoire, sequence, slide_estimator, schemas |
| 서버 | `server/app/` | FastAPI, routers/services/jobs/workers/storage |
| 웹앱 | `apps/web/src/` | React + Vite |
| 데스크톱 | `apps/desktop/` | Tauri v2 |
| DB | `weekly_repertoire.db` (SQLite) | lyrics_catalog + weekly_repertoire + songs(곡 마스터) ← song_tags + disliked_songs/disliked_song_votes 외 |

---

## 환경 설정

- **비밀번호**: `.env` → `PORR_EDIT_PASSWORD=***REMOVED***` (gitignore 됨, 커밋 절대 금지)
- **서버 포트**: `8010` (`src/constants.py`의 `SERVER_PORT`)
- **서버 실행**: Task Scheduler `PPTGenServer` (`docs/Service.md` 참고)

---

## 중요 규칙

한 번에 전체를 바꾸지 않는다. 항상 작은 단계로 작업한다.

각 작업 전:
1. `docs/ARCHITECTURE_MIGRATION.md` 읽기
2. 요청된 작업의 범위 파악
3. 해당 범위만 구현
4. 기존 동작 보존 — CustomTkinter 앱이 계속 작동해야 함
5. PPT 생성 결과를 바꾸지 않음 (명시적 요청 없이)
6. 대규모 재작성 금지 — 추출·호환 래퍼를 선호

---

## 완료된 작업

### Phase 1–6 (아키텍처 마이그레이션)

| Phase | 내용 | 주요 경로 |
|---|---|---|
| 1 | 코어 추출 | `src/porr_core/` |
| 2 | 서버 API 리팩터 | `server/app/` |
| 3 | Job 기반 export API | `server/app/jobs/`, `workers/`, `storage/` |
| 4 | React Web MVP | `apps/web/` |
| 5 | Tauri Desktop | `apps/desktop/` |
| 6 | Local FastAPI Sidecar | `server/porr_server_main.py`, `tools/build_sidecar.py` |

### 웹 기능 (Phase 6 이후)

**셋리스트 패널**
- dnd-kit 드래그 정렬 + 모바일 ▲▼ 버튼 (`SetlistPanel`, `SongCard`)
- 가사 편집기, 진행 순서 입력 (텍스트 입력 + 파트 배지 — 클릭해 파트를 붙이던 프리셋/삭제 버튼은 제거)

**DeckPanel**
- 슬라이드당 줄 수 / 글자 수 설정 (`type="text" inputMode="numeric"`, blur 시 검증)
- PPT 생성 / 송리스트 카드 생성 버튼

**이력 페이지 (`/history`)**
- 달력 뷰: 월별 달력 + 선택된 토요일 상세 패널 (인도자·반주자·기도자·셋리스트)
- 목록 뷰: `N주차, YY.MM.DD` 형식, 인도자 굵게
- 주간 이력 등록(POST) / 곡 수정(PUT) / 담당자 수정(PUT) — 모두 비밀번호 필요
- 이력 저장·수정 시 자동으로 `lyrics_catalog`에 upsert

**곡 관계도 (`/graph`)**
- 데이터: `GET /api/graph`가 `song_usage_events` + `songs`를 읽는다 — 곡은 song_key로 묶고 이름은 songs 제목, 한 주에 같은 곡은 한 번
- `react-force-graph-2d` — 노드 반지름: 사용 횟수 min-max 정규화의 제곱근 → 9~28 (면적 ∝ 사용 횟수)
- 노드 색 = 최근 사용 순: 노드 `recency`(0..1, 서버가 마지막 사용 주를 최근 순으로 줄 세운 순위 — 같은 주는 같은 값; 로그인 사용자는 내 교회, 손님·기록 없는 교회는 전체 기록) → 앱 팔레트 primary-500(오래 전) → primary-300 → warning-500 → danger-500(최근)
- hover 툴팁·클릭 카드에 D+N (마지막 사용 후 경과 일수) 표시 (로그인 사용자)
- **고정 레이아웃 — 선이 교차하지 않게** (`lib/graphLayout.ts`, Web Worker `graphLayout.worker.ts` + `hooks/useGraphLayout.ts`): 곡 묶음(연결 요소)마다 d3로 넓게 펼친 뒤 충돌(선 교차·곡을 지나는 선·겹친 곡)에 얽힌 곡을 후보 자리로 옮겨 풀고, 실시간 레이아웃과 같은 힘(charge −20 `distanceMax` 260, 링크 거리 `rS + rT + 26/√w`, 충돌 `r + 7`, 중심 0.05 + 0.12·t)으로 충돌을 늘리지 않게 다듬은 뒤 묶음끼리 겹치지 않게 모은다. 노드 드래그·실시간 시뮬레이션 없음(`fx/fy` 고정, `cooldownTicks=0`), 확대·이동·hover·클릭은 그대로. 화면이 세로로 길면 90° 돌린다
- 교차: 현재 데이터(36곡) 0개(이전 레이아웃 약 55개). 평면 그래프는 곡 50개 안팎까지 거의 항상 0, 100곡 넘으면 몇 개 남을 수 있음. 계산량은 검사 횟수로 제한(같은 데이터 → 같은 배치)
- 레이블: 화면 px 고정(10~11.5px) + 흰 외곽선, 많이 쓰인 곡부터 배치하고 겹치면 생략 (확대하면 드러남)
- 화면 맞춤: 노드 반지름 포함(`nodeRelSize=1`, `nodeVal=r²`), 여백 48px, 최대 2배 확대

**가사 DB (`/lyrics`)**
- 검색 / 추가 / Bugs Music 자동 다운로드
- `POST /api/lyrics/bulk`: 가사 없이도 title+sequence 일괄 등록

**곡 마스터 (`songs`)**
- 곡 하나 = 한 행: `song_key` PK (`normalize_song_key`: NFC → 한국어 제목 → 소문자, **띄어쓰기·밑줄 무시** — '거룩 영원히' = '거룩영원히'), `display_title`, `source` (sheet / repertoire / lyrics / tag)
- 악보(`sheet_files.song_key`)·가사(`lyrics_catalog.song_key`)·태그·사용 기록이 모두 songs를 가리키고, **곡 제목은 songs에서** 가져온다 (악보 목록 `song_title`, 가사 `song_title`)
- 곡 이름 = 레파토리에서 가장 많이 쓴 표기 → 띄어쓰기가 많은 표기 → 최근 표기 (`refresh_song_titles`). 레파토리에 없는 곡은 처음 등록된 이름
- 악보 이름에서 곡 이름만: '피아노'·'반주용'·'Intro' 같은 꼬리, 파일 이름의 '_C' 조성 표기와 밑줄을 뺀다 (`sheet_song_title`)
- 서버 시작 시(`_migrate_link_songs`): 같은 키가 된 곡 합치기 → 악보·가사 연결 → `song_usage_events`를 `weekly_repertoire`와 맞추기 → 곡 이름 갱신. 쓰기 경로는 `song_service.ensure_song()`

**노래 태그**
- 곡 제목 기준 전역 태그 (`song_tags`, 키 = `normalize_song_key`)
- `song_tags`는 `songs`의 하위 테이블 (외래키 CASCADE). 처음 보는 곡에 태그를 달면 `songs`에 source='tag'로 등록, 곡 이름은 `songs`에만 둔다
- `/app` 가사 편집기(`SongTagsField`, 로그인 사용자만 편집)와 악보 업로드(`UploadModal`)에서 추가/삭제
- 저장은 add/remove **delta** PATCH — 화면에 없는 다른 사람의 태그를 덮어쓰지 않음. 태그 최대 20자, 곡당 15개

**송리스트 카드 (`POST /api/exports/songlist-card`)**
- `src/songlist_renderer.py`(Pillow)가 템플릿 PPTX를 직접 그린다 — 내장 글꼴(EOT)·회전·자간·네온까지 Canva 결과와 같게 (LibreOffice는 내장 글꼴·네온을 못 그려 디자인이 깨짐)
- 템플릿 대체 텍스트: `곡 N` 제목 칸(없으면 같은 서식 글상자 묶음), `song`/`list` 주차 색, `neon` Canva 네온 (`song neon`처럼 함께 써도 됨)
- 곡 수에 맞춰 줄 수가 가장 적고 고른 줄바꿈(쉼표 자리 우선) → 곡 사이 간격 압축 → 글자 축소 순으로 제목 칸 영역에 배치
- 그릴 수 없는 템플릿(그룹·표·그라데이션 등)이면 `UnsupportedTemplate` → 기존 경로(Windows COM → python-pptx + LibreOffice)

**이 노래 싫어요 (`/dislikes`, 로그인 사용자 탭)**
- YouTube / YouTube Music 링크 등록 → 교회별 싫어요 랭킹 (동점은 같은 순위 1,2,2,4 · 먼저 등록된 곡이 위)
- 같은 영상(URL 형태 무관, 11자 video id 기준)은 교회당 1건 — 다시 등록하면 싫어요 1표로 처리, 1인 1표
- 썸네일 → 클릭 시 임베드 플레이어 (한 번에 하나), 퍼가기 금지 영상은 YouTube 링크로 대체
- 제목/채널은 서버가 YouTube oEmbed로 조회 (서버가 video id로 만든 URL만 요청). 삭제는 등록자·관리자

---

## 현재 활성 서버 API

### 웹앱용 (`/api` prefix)

```
GET    /api/health
GET    /api/templates
POST   /api/templates
GET    /api/lyrics/search?q=&limit=
GET    /api/lyrics/by-title?title=
POST   /api/lyrics
POST   /api/lyrics/bulk
POST   /api/lyrics/download
GET    /api/history/weekly?year_from=
POST   /api/history/weekly
PUT    /api/history/weekly/{date}/entries    # 비밀번호 필요
PUT    /api/history/weekly/{date}/roles      # 비밀번호 필요
GET    /api/history/db
POST   /api/exports/pptx
POST   /api/exports/songlist-card
GET    /api/jobs/{job_id}
GET    /api/jobs/{job_id}/download
GET    /api/tags?q=&limit=                   # 태그 목록 (사용 곡 수 순)
GET    /api/songs/tags?title=                # 곡 태그
PATCH  /api/songs/tags                       # {title, add, remove} — 로그인 필요
GET    /api/dislikes                         # 내 교회 싫어요 랭킹 — 로그인 필요 (이하 동일)
POST   /api/dislikes                         # {url, title?} 등록 (이미 있으면 싫어요 1표)
PUT    /api/dislikes/{id}/vote               # 싫어요
DELETE /api/dislikes/{id}/vote               # 싫어요 취소
DELETE /api/dislikes/{id}                    # 삭제 — 등록자·관리자
```

### Legacy GUI용

```
GET    /health
POST   /convert
POST   /generate-ppt
POST   /songlist-card
GET    /history/weekly
GET    /lyrics/search
POST   /lyrics
```

---

## 웹앱 주요 구조 (`apps/web/src/`)

```
api/
  client.ts        apiFetch 공통 함수
  history.ts       fetchHistory, saveHistoryEntry, updateHistoryEntry, updateHistoryRoles
  lyrics.ts        searchLyrics, fetchRecentLyrics, bulkSaveToLyricsDb, downloadLyrics
  exports.ts       createPptxJob, createSonglistJob
  jobs.ts          pollJob
  templates.ts     fetchTemplates
  tags.ts          fetchAllTags, fetchSongTags, patchSongTags (add/remove delta)
  dislikes.ts      fetchDislikes, createDislike, setDislikeVote, deleteDislike

components/
  deck/            DeckPanel, TemplateSelect, TemplatePreview, Checklist, JobProgressDialog
  editor/          LyricsEditor, SequenceInput
  history/         CalendarView (달력 + 토요일 상세패널 + RolesEditModal)
  layout/          RootLayout, Header, BottomNav
  lyrics/          LyricsSearchDialog
  setlist/         SetlistPanel, SongCard (▲▼ + drag handle)
  tags/            TagInput (칩 입력 + 자동완성), SongTagsField (/app 편집기 태그)

hooks/
  useDebouncedValue.ts

lib/
  youtube.ts       YouTube URL 파서(서버와 같은 규칙), 썸네일·임베드 URL
  graphLayout.ts   곡 관계도 고정 레이아웃 (선 교차 없애기) — graphLayout.worker.ts에서 실행

pages/
  AppPage.tsx      3-panel 작업 화면
  HistoryPage.tsx  이력 (달력/목록 뷰, HistoryEntryModal, WeekCard)
  LyricsPage.tsx   가사 DB
  GraphPage.tsx    곡 관계도
  TemplatesPage.tsx
  DislikePage.tsx  이 노래 싫어요 (랭킹 + 임베드 + 링크 추가)

store/
  projectStore.ts  Zustand (songs, selectedSongId, templateId, settings)

types/
  lyrics.ts, jobs.ts, project.ts
```

---

## 핵심 기술 결정 사항

| 항목 | 결정 | 이유 |
|---|---|---|
| 비밀번호 | `.env` + `config.py` 로드, 커밋 금지 | 보안 |
| 날짜 처리 | `getFullYear()/getMonth()/getDate()` (toISOString 금지) | UTC+9 오프셋 버그 |
| 시퀀스 정규화 | `onChange`에서 raw 유지, `onBlur`에서 정규화 | 입력 중 `-` / 공백 입력 가능하도록 |
| ISO 주차 | `isoWeekNum()` — `CalendarView.tsx`에서 export, `HistoryPage.tsx`에서 import | 공통 사용 |
| 그래프 레이아웃 | 실시간 force 시뮬레이션 대신 미리 계산한 고정 좌표(`fx/fy`), Web Worker에서 계산 | 실시간 레이아웃은 선이 수십 개 교차(36곡 기준 약 55개). 교차를 없애려면 배치를 고정해야 하고, 곡이 많으면 계산이 수백 ms라 화면 스레드를 막지 않게 |
| 노래 DB upsert | 빈 가사로 upsert 시 기존 가사 보존 | `lyrics_service.py` CASE 조건 |
| Windows 로그 | asyncio WinError 10054 필터링 | `server/app/main.py` logging.Filter |
| 그래프 link 객체 | `graphData`를 만들 때마다 문자열 id link 사본을 넘기고, 끝점은 `linkId()`로 읽는다 | force-graph(d3 forceLink)가 link의 source/target을 노드 객체로 직접 덮어씀 → 원본을 넘기면 필터 변경 시 곡이 모두 사라지고 이웃 강조가 깨짐 |
| 그래프 레이블 | 좌표가 있는 `graphData.nodes`(배치된 사본)로 그린다 | force-graph에 넘긴 노드는 사본이라 props의 원본 노드에는 x/y가 없음 |
| 태그 저장 | add/remove delta PATCH, 키는 `normalize_song_key` | 전체 교체 방식은 다른 화면·사용자가 추가한 태그를 지움 |
| 싫어요 게시판 | 교회 범위(`auth.church`), 영상당 1건·1인 1표, oEmbed는 서버가 만든 URL만 요청 | 교회 간 데이터 분리, 중복·어뷰징 방지, SSRF 방지 |
| PPT 템플릿 오픈 | `build_integrated_pptx()`가 `template_path`를 임시 디렉터리에 복사한 뒤 복사본만 `Presentation()`으로 연다 | 서버 저장 템플릿(공유/Google Drive 동기화 대상)을 job 워커가 직접 읽는 경로가 있어, 원본 잠금·동시 수정 문제 방지 |
| 송리스트 카드 렌더링 | `songlist_renderer`(Pillow)가 1순위, 실패·미지원 템플릿이면 COM → LibreOffice | LibreOffice는 Canva가 넣은 내장 글꼴(EOT)과 네온/글로우를 그리지 못함. 네온 수치는 Canva PNG와 픽셀 비교로 맞춤 |
| 곡 마스터 | 곡 하위 데이터는 `songs(song_key)`를 외래키로 참조, 곡 등록은 `ensure_song()` (ON CONFLICT DO NOTHING) | 악보·레파토리·태그가 같은 곡 키를 공유. 태그 편집이 악보·레파토리 곡 이름을 바꾸지 않음 |
| SQLite 외래키 | 외래키를 쓰는 서비스의 연결에서 `PRAGMA foreign_keys = ON` (현재 `song_tag_service`) | SQLite는 연결마다 꺼져 있음. 켜지 않은 연결로 들어간 고아 태그는 서버 시작 시 부모 곡을 만들어 보정 |
| 인덱스 | PK와 같은 열의 인덱스는 만들지 않고, 행 단위 조회 열에는 인덱스 (`_migrate_tune_indexes`, `test_db_migration.py`가 검사) | 중복 인덱스는 쓰기만 느리게 하고, 인덱스 없는 조회는 매번 전체 스캔 |

---

## 향후 작업 아이디어 (우선순위 없음)

- **레파토리 붙여넣기** — `V1 한나의노래\nV2 사랑해요` 형식 → setlist 자동 구성 (웹)
- **가사 자동 다운로드** (웹) — 곡 선택 시 Bugs 크롤러 연동 버튼
- **템플릿 미리보기** — 썸네일 이미지 생성 API + 웹 UI
- **릴리스 파이프라인** — GitHub Actions: Tauri 앱 빌드 + 서명 + 배포
- **그래프 클러스터 필터** — 특정 곡군만 표시
- **태그 활용** — 셋리스트 카드에 태그 표시, 그래프·가사 검색 태그 필터, 이력 등록 모달에서 태그 입력
