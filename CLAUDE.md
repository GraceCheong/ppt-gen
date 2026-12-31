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
```

데스크톱 앱(Tauri `apps/desktop/`, 사이드카)과 CustomTkinter/ttk GUI(`src/main*.py`)는 2026-12에 코드를 삭제했다. 웹앱만 유지한다.

| 레이어 | 경로 | 비고 |
|---|---|---|
| 코어 로직 | `src/porr_core/` | repertoire, sequence, slide_estimator, schemas |
| 서버 | `server/app/` | FastAPI, routers/services/jobs/workers/storage |
| 웹앱 | `apps/web/src/` | React + Vite |
| DB | `weekly_repertoire.db` (SQLite) | lyrics_catalog + weekly_repertoire + songs(곡 마스터) ← song_tags · song_aliases(합친 곡) + disliked_songs/disliked_song_votes + users ← user_kakao_links(카카오 연동) + churches(교회 초대 코드) + church_signup_requests(새 교회 가입 신청 — 승인 전) 외 |

---

## 환경 설정

- **서버 포트**: `8010` (`src/constants.py`의 `SERVER_PORT`)
- **서버 실행**: Task Scheduler `PPTGenServer` (`docs/Service.md` 참고)
- **운영(리눅스)**: systemd `ppt-gen-server` (`deploy/ppt-gen-server.service`) — `127.0.0.1:8010`에서만 받고, 바깥 요청은 Cloudflare → Caddy(`deploy/Caddyfile`)를 거친다
- **`.env` 읽기 금지**: Claude는 운영 `.env`와 그 사본·백업의 내용을 읽지 않는다(열기·grep·스크립트로 읽기·키 이름 보기 모두 금지). 운영 체크아웃의 서버 코드도 Claude 명령으로 import하지 않는다(`server/app/config.py`가 `.env`를 읽는다). `.env`를 바꿔야 하면 사용자에게 SSH 명령을 드린다.

---

## 중요 규칙

한 번에 전체를 바꾸지 않는다. 항상 작은 단계로 작업한다.

각 작업 전:
1. `docs/ARCHITECTURE_MIGRATION.md` 읽기
2. 요청된 작업의 범위 파악
3. 해당 범위만 구현
4. 기존 동작 보존 — 웹앱과, 이미 설치된 예전 데스크톱 앱이 부르는 Legacy API가 계속 작동해야 함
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
| 5 | Tauri Desktop | (삭제) |
| 6 | Local FastAPI Sidecar | (삭제) |

### 웹 기능 (Phase 6 이후)

**셋리스트 패널**
- dnd-kit 드래그 정렬 + 모바일 ▲▼ 버튼 (`SetlistPanel`, `SongCard`)
- 가사 편집기(입력이 0.4초 멈추면 저장, 화면이 닫히면 바로 저장), 진행 순서 입력 (텍스트 입력 + 파트 배지 — 클릭해 파트를 붙이던 프리셋/삭제 버튼은 제거)
- 휴대폰(768px 미만)의 가사 입력 칸은 늘 첫 화면의 55%(`min-h-[55svh]`)다. 편집기 칸은 화면의 65%에서 시작해 내용만큼 늘고 화면 전체가 스크롤된다 (2026-12-30 사용자 요청 — 그 전에는 65%에 고정돼 태그·파트·악보가 많으면 가사 칸이 30px였다)
- 작업 중인 셋리스트(곡·고른 곡·템플릿·PPT 설정)는 계정마다 따로, 손님도 따로다 (`store/projectStore.ts`, 2026-12-30 사용자가 정함 — 그 전에는 한 브라우저의 모든 계정이 한 칸을 같이 써서, 로그아웃하고 다른 사람이 로그인하면 앞 사람의 셋리스트가 보였다)
  - 이 브라우저에만 저장한다(기기 사이에 이어지지 않는다). 로그아웃해도 남아 있고 다시 로그인하면 그대로다. 새 계정은 빈 셋리스트·기본 설정으로 시작한다
  - 손님으로 만들던 곡은 세 가지가 모두 맞을 때만 로그인·가입한 계정으로 옮긴다: 이 탭에서 손님으로 쓰다가 들어왔고(sessionStorage 표시), 손님에게 곡이 있고, 그 계정에 곡이 없을 때. 곡 목록과 고른 곡만 옮기고 손님 칸에서는 뺀다 — 교회 컴퓨터에서 앞 손님의 셋리스트를 받지 않게, 템플릿은 교회 기본이 골라지게
  - 나누기 전에 있던 셋리스트(`porr-project`)는 그 뒤 처음 들어온 계정(또는 손님)이 통째로 이어 받는다
- '목록 붙여넣기' (`PasteSongs`, 규칙은 `lib/setlistPaste.ts`, 2026-12-29): 카톡 등에서 받은 곡 목록을 한 번에 지금 셋리스트 뒤에 붙인다 (지우지 않는다). 버튼은 '노래 검색해 추가'가 위 한 줄, '직접 추가'·'목록 붙여넣기'가 아래 (데스크톱 셋리스트 칸이 272px라 셋이 한 줄에 안 들어간다). 설명 줄 없이 입력칸 placeholder만. 휴대폰의 셋리스트 칸은 화면 높이의 45%인데 입력칸이 열려 있는 동안은 내용만큼 늘린다(`AppShell`) — 주소창이 보이는 낮은 화면에서 '추가' 버튼이 가사 칸 밑에 가려 눌리지 않았다 (2026-12-30)
  - 한 줄에 한 곡 — '제목 순서'·'순서 제목'·제목만, 캘린더 '셋리스트 기록'과 같은 파서(`lib/repertoire.ts`). 여기서만 더 읽는 것: 줄 앞 번호·글머리('1. ' '④' '- '), 괄호 안 순서('(v-c-b)'), 제목 줄 + 순서 줄(예전 레파토리 글, `porr_core/repertoire.py`), 영어 제목 앞뒤의 순서('Born again v c b'). 영어 제목의 끝 단어('Way Maker'의 'Maker')는 순서로 보지 않는다
  - 조성·괄호 메모('(G)' · 'Bb' · 'G키' · '- G' · '(손경민)')는 찾기 전에 떼고, 모르는 곡도 뗀 제목으로 넣는다. 서버는 제목의 ', ' 뒤에 영문자가 둘 이상이면 앞부분만 곡 제목으로 보아서(`split_display_title`) '예배합니다, 기도합니다 (Am)'을 그대로 물으면 다른 곡 '예배합니다'가 온다. 홀로 쓴 한 글자('은혜 C')도 조성이다 — 기록된 진행 순서는 모두 두 파트 이상
  - 곡은 `/api/lyrics/by-title`로 찾는다 (띄어쓰기만 다른 제목·합친 곡의 옛 이름·영어 제목) — 제목은 곡 마스터, 가사와 함께. 순서는 줄에 적힌 것이 먼저, 없으면 가사 DB의 것. 모르는 곡은 적힌 제목으로 (가사 없이). 하나라도 찾다가 실패하면(404가 아닌 오류) 아무것도 넣지 않고 글을 그대로 둔다 — 가사 있는 곡이 빈 가사로 들어가지 않게

**열린 탭 자동 갱신** (`lib/autoUpdate.ts` 판단 + `components/layout/AutoUpdate.tsx` 화면, 2026-12-30 사용자 요청)
- 배포 뒤 열려 있던 탭이 스스로 새 화면으로 바뀐다. 탭이 돌리는 묶음(진입 js·css 이름)과 `GET /index.html`이 가리키는 묶음이 다르면 `location.reload()` — '더 새것이면'이 아니라 '다르면'이라 되돌리는 배포도 따라간다. 서버에는 5분에 한 번까지만 묻고, 앱 화면에서만 돈다(공개 페이지·개발 서버는 아님). 안내 문구는 없다
- 잃을 것이 없는 때에만 연다: 앱을 연 직후, 다른 페이지로 옮긴 뒤, 로그인·로그아웃 뒤, 30분 넘게 떠나 있다가 탭으로 돌아왔을 때. 저장·올리기 요청이나 파일 내려받기가 가는 중이거나, 창이 열려 있거나, 넣고 아직 보내지 않은 글이 있으면 다음 때까지 기다린다. 서버에 닿지 않을 때(물었는데 5초 안에 못 받음, 연결 끊김)도 열지 않는다 — 되던 화면이 브라우저의 오류 화면이 된다
- 새로 만들 때 지킬 것
  - 화면을 덮는 창(`fixed inset-0`)은 여는 상자에 `role="dialog" aria-modal="true"`를 단다 (`autoUpdate.test.ts`가 소스를 훑어 확인한다)
  - 바뀔 때마다 저장하는 입력칸과 검색칸에는 `data-reload-safe`를 단다. 없으면 사용자가 넣은 글이 있는 동안 새로 열지 않는다
  - 끊기면 안 되는 일 중 GET 요청은 `holdReload`로 감싼다 (GET이 아닌 요청은 `sessionFetch`가 알아서)
- 손님은 손님 그대로 이어진다(한 번 쓰는 sessionStorage 표시 — 손으로 새로고침하면 로그인 화면). 같은 판 때문에 두 번 열지 않고, 5분 안에 잇따라 열지도 않는다. 옛 조각을 못 받으면(`vite:preloadError`) 그 페이지를 한 번 새로 연다
- 배포할 때 묶음 파일(`assets`)을 먼저, `index.html`을 마지막에 올린다 — 열린 탭이 `index.html`을 보고 새로 연다

**DeckPanel**
- 슬라이드당 줄 수 / 글자 수 설정 (`type="text" inputMode="numeric"`, blur 시 검증)
- PPT 생성 / 송리스트 카드 생성 버튼
- 템플릿 올리기·관리(삭제·기본값)는 로그인 사용자만 — 손님에게는 안내 문구, 손님이 고른 템플릿은 브라우저에만 남는다 (서버의 손님 기본값은 모든 손님이 같이 쓰므로 바꾸지 않음)

**캘린더 페이지 (`/history`)**
- 두 보기가 같은 달·같은 토요일을 본다 (`CalendarView`의 `view`, 데이터는 `lib/monthRoster.ts`): **월별** = 달력 (`MonthGrid` — 토요일 칸을 넓게, 칸에 이벤트와 역할 라벨 + 이름, 셋리스트 곡 수는 보이지 않는다. 화면 글자는 토요일 대신 '안식일' (요일 머리·상세 패널 제목·'안식일 예배 N번'·안내 문구 — 2026-12-28 사용자가 정함, 코드 주석은 토요일). 줄마다 같은 최소 높이('날짜 + 담당자 세 줄')에서 시작해 이벤트·긴 이름은 자르지 않고 줄을 바꿔 그만큼 늘어난다), **목록** = 한 달 담당표 (`MonthRoster` — 토요일마다 한 줄). 빈 역할은 '미정', 위에 '미정'이 있는 주 수
- 이벤트가 있는 주는 '미정'을 달지 않는다 (`marksUndecided` — 연합 예배·수련회처럼 담당자를 따로 두지 않는 주가 많다). 담당자가 아무도 없으면 역할 칸 자리에 이벤트를 크게 (`isEventOnly`). 달력·담당표·상세 패널·공유 이미지가 같은 규칙
- 처음에는 다가오는 예배가 있는 달(그달 토요일이 다 지났으면 다음 달)과 이번 주를 연다. 달력은 이번 주 줄을 옅은 파랑으로, 담당표는 왼쪽 파란 선 + '이번 주' 표시
- 토요일을 누르면 상세 패널(데스크톱 오른쪽, 휴대폰은 아래): 담당자·셋리스트·불러오기·D-N·기록 지우기. 기록이 없는 토요일은 그 날짜로 바로 셋리스트 기록
- '일정표 공유': 그달 일정표를 PNG로 그려(`lib/staffCard.ts`, 캔버스 2D, 너비 1080px) 휴대폰 공유 창(Web Share — 카카오톡 등)으로 보내거나 저장 (`StaffCardDialog` → `ShareImageDialog`). 서버 요청 없음. 이미지 제목은 '♪ 27/01 일정표'(두 자리 연도/월, 그 아래 설명 줄 없음), 날짜 칸은 날짜만, 맨 아래는 'Schedule of January'처럼 그달 영어 이름 (2026-12-28 사용자가 정함 — 그 전에는 '1월 예배 담당'·'2027년 1월 · 토요일 예배 N번'·'첫째 주'·'PO,RR · sccatempo.app')
- 공유 이미지 글꼴 (`lib/cardFonts.ts`, 2026-12-28 사용자가 고름): 일정표는 나눔스퀘어라운드, 연간 결산은 마루 부리. 네이버 공식 웹폰트 woff2를 고치지 않고 `public/fonts`에 두고(SIL OFL 1.1 — 같은 폴더 `OFL.txt`, 루트 `.gitignore`의 `*.txt` 예외) 우리 주소에서 받는다. 공유 대화상자를 열 때만 받고 다 받은 뒤 그린다 — 하나라도 못 받거나 8초가 지나면 기기 시스템 글꼴. 화면 글꼴은 그대로
- 역할은 짧은 이름의 색 라벨 **리더 · 반주 · 지원** (`worship_leader`·`accompanist`·`prayer_person`, 지원 = 예배 준비·기도. `ROLE_META` + `RoleLabel` — 달력 칸·담당표 머리·상세 패널·입력 창·공유 이미지가 같은 색. 색은 앱 팔레트의 파랑·라벤더·분홍을 채도를 낮춰 같은 밝기로). 이름은 보통 굵기, 굵은 글씨는 제목에만 (작은 글씨가 굵으면 읽기 어렵다). 담당자 입력칸은 전에 쓴 이름을 추천(datalist, `useRoleSuggestions`), 휴대폰에서 글자 16px (아이폰 확대 방지)
- 머리글 '추가' 메뉴: 담당자 일정(여러 주를 한 번에) / 셋리스트 기록
- 주간 이력 등록(POST) / 곡 수정(PUT) / 담당자 수정(PUT) / 삭제(DELETE) — 모두 로그인 필요, 내 교회 이력만
- 이력 저장·수정 시 자동으로 `lyrics_catalog`에 upsert

**재미로 보는 통계 (`/graph`)** — 머리글 메뉴 이름 (예전 '워십 그래프'). 탭 세 개 (`StatsLayout`): **워십 그래프** `/graph` (곡 관계도, 손님도) · **열일 랭킹** `/graph/staff` (2026-12-28 '담당자 순위'에서 바꿈) · **연간 결산** `/graph/year` (뒤의 둘은 로그인 — 손님에게는 안내 `StatsNotice`)
- 열일 랭킹 (`StaffStatsPage`, 셈은 `lib/staffStats.ts`): 캘린더 기록(캘린더와 같은 `['history']` 쿼리)의 리더·반주·지원을 해마다 센다 — 새 API 없음. 기간 = 연도 칩(여러 해면 '전체', 미리 정한 일정만 있는 해도 칩), 처음엔 올해 — 새해가 되면 첫 예배 전이라도 새해이고, 칩에는 올해가 늘 있다 (2026-12-28 사용자가 정함. 그 전에는 지난 예배가 있는 해 중 가장 최근)
- 역할마다 1위 카드(`RoleTopCard`, 동점이면 함께) + 순위 목록 — 기준 합계/리더/반주/지원, 동점은 같은 순위(1,2,2,4)·이름 순, 0번은 빼고. 합계 막대는 역할 색 토막(`ROLE_META.bar`)
- 셈: 담당자가 한 명이라도 있는 **지난** 토요일 = 예배 1번(이벤트만 있는 주는 세지 않음). 한 칸에 이름 여럿(`,` `/` `&` `+` `·`)이면 사람마다 1번, 같은 주·같은 역할의 같은 이름은 1번. 아직 오지 않은 토요일(미리 정한 일정)은 세지 않는다 (2026-12-28까지는 미리 정한 일정도 세어, 새해 첫날 순위가 일정표만으로 매겨졌다)
- 문구(2026-12-28 사용자가 정함): 요약 줄 '예배 횟수 N회, 섬긴이 M명', 드린 예배가 없는 해는 '{연도}년에는 아직 드린 예배가 없습니다.'('전체'면 '아직 드린 예배가 없습니다.'). 미리 정한 예배 수나 세는 방법 같은 설명 문구는 두지 않는다 (연간 결산도 같다)
- 연간 결산 (`YearReviewPage`, 셈은 `lib/yearReview.ts`): 한 해의 예배 기록 주(담당자·셋리스트·이벤트 중 하나라도 있는 지난 토요일 — 빈 기록은 빼고)·부른 곡 수·섬긴 사람 수, 가장 많이 부른 곡 3곡(같은 횟수는 같은 순위, 3위와 같은 곡은 '같은 N번 M곡 더'), 역할마다 1위(열일 랭킹과 같은 셈). 처음 볼 해는 올해 — 1월에도 새해이고 칩에는 올해가 늘 있다. 올해 드린 예배가 아직 없으면 '{연도}년에는 아직 드린 예배가 없습니다.'(결산 공유는 꺼짐) (2026-12-28 사용자가 정함). 숫자 칸 아래와 결산 이미지 제목 아래의 'N월 N일 예배까지 · 담당자 기록 N주 · 셋리스트 N주' 줄은 없앴다 (2026-12-28 사용자가 정함)
- 곡 횟수는 `GET /api/stats/songs?year=` (`api/graph.py`, 그래프와 같은 `_get_usage()`): `song_usage_events`를 song_key로 묶어(합친 곡은 하나, 이름은 곡 마스터) 그 해 내 교회의 지난 주만, 한 주에 같은 곡은 한 번. 많이 부른 순 → 최근에 부른 곡 → 제목 순
- '결산 공유': 결산을 PNG로 그려(`lib/yearCard.ts`, 캔버스 2D, 1080×1350, 일정표 이미지와 같은 배경, 글꼴은 마루 부리) 공유하거나 저장 — 일정표 공유와 같은 대화상자(`components/share/ShareImageDialog`). 서버 요청 없음

**워십 그래프 — 곡 관계도 (`/graph` 첫 탭)**
- 머리글엔 설명과 '최소 공동 수록 횟수'만 (이름은 탭이 보여 준다)
- 데이터: `GET /api/graph`가 `song_usage_events` + `songs`를 읽는다 — 곡은 song_key로 묶고 이름은 songs 제목, 한 주에 같은 곡은 한 번
- `react-force-graph-2d` — 노드 반지름: 사용 횟수 min-max 정규화의 제곱근 → 9~28 (면적 ∝ 사용 횟수)
- 노드 색 = 최근 사용 순: 노드 `recency`(0..1, 서버가 마지막 사용 주를 최근 순으로 줄 세운 순위 — 같은 주는 같은 값; 로그인 사용자는 내 교회, 손님·기록 없는 교회는 전체 기록) → 회색 neutral-400(오래 전) → pink-300 → pink-500 → pink-600(최근, 진한 분홍)
- hover 툴팁·클릭 카드에 D+N (마지막 사용 후 경과 일수) 표시 (로그인 사용자)
- **고정 레이아웃 — 선이 교차하지 않게** (`lib/graphLayout.ts`, Web Worker `graphLayout.worker.ts` + `hooks/useGraphLayout.ts`): 곡 묶음(연결 요소)마다 d3로 넓게 펼친 뒤 충돌(선 교차·곡을 지나는 선·겹친 곡)에 얽힌 곡을 후보 자리로 옮겨 풀고, 실시간 레이아웃과 같은 힘(charge −20 `distanceMax` 260, 링크 거리 `rS + rT + 26/√w`, 충돌 `r + 7`, 중심 0.05 + 0.12·t)으로 충돌을 늘리지 않게 다듬은 뒤 묶음끼리 겹치지 않게 모은다. 노드 드래그·실시간 시뮬레이션 없음(`fx/fy` 고정, `cooldownTicks=0`), 확대·이동·hover·클릭은 그대로. 화면이 세로로 길면 90° 돌린다
- 교차: 현재 데이터(36곡) 0개(이전 레이아웃 약 55개). 평면 그래프는 곡 50개 안팎까지 거의 항상 0, 100곡 넘으면 몇 개 남을 수 있음. 계산량은 검사 횟수로 제한(같은 데이터 → 같은 배치)
- 레이블: 화면 px 고정(10~11.5px) + 흰 외곽선, 많이 쓰인 곡부터 배치하고 겹치면 생략 (확대하면 드러남)
- 화면 맞춤: 노드 반지름 포함(`nodeRelSize=1`, `nodeVal=r²`), 여백 48px, 최대 2배 확대

**가사 · 곡 검색 (`/app` 셋리스트 '노래 검색해 추가' 대화상자)**
- `GET /api/lyrics/search`(`search_songs`)는 가사 DB와 songs(곡 마스터)를 함께 찾는다 — 가사·레파토리가 없어도 악보·태그로 등록된 곡이 나온다 ('가사 없음' 배지, `source='song'`). 곡당 1건, 띄어쓰기 무시, 합친 곡의 옛 이름으로도 찾고, 제목이 검색어로 시작하는 곡 → 제목으로 찾은 나머지 → 태그로만 찾은 곡 순(각각 가사 있는 곡 먼저)
- 태그로도 찾는다: 검색어가 들어 있는 태그의 곡 — 띄어쓰기·앞의 '#' 무시('#하나님나라' → '하나님 나라'). 결과마다 맞은 태그(`matched_tags`)를 `#태그`로 보여 주고, 대화상자는 최대 50곡을 받는다 (태그 하나에 곡이 수십 개)
- Legacy `GET /lyrics/search`는 예전대로 `lyrics_catalog`만 찾는다
- FLO 가사 다운로드(`POST /api/lyrics/download`, 편집기 'FLO 음원 가사 자동 매칭' — 찬양 가사를 먼저 찾고, 없으면 연주곡이 아닌 첫 결과). 손님도 쓸 수 있지만 가사 DB에는 로그인 사용자가 찾은 것만 저장, 한 사람 분당 10번·서버 전체 분당 30번(넘으면 429 — 편집기는 '1분쯤 뒤에'), FLO 전용 스레드(`state.lyrics_executor`)에서 돈다
- `POST /api/lyrics/bulk`: 가사 없이도 title+sequence 일괄 등록. 가사 저장(`/api/lyrics`, `/api/lyrics/bulk`, 레거시 `/lyrics`)은 로그인 필요 — 웹앱은 부르지 않는다

**곡 마스터 (`songs`)**
- 곡 하나 = 한 행: `song_key` PK (`normalize_song_key`: NFC → 한국어 제목 → 소문자, **띄어쓰기·밑줄 무시** — '거룩 영원히' = '거룩영원히'), `display_title`, `source` (sheet / repertoire / lyrics / tag)
- 악보(`sheet_files.song_key`)·가사(`lyrics_catalog.song_key`)·태그·사용 기록이 모두 songs를 가리키고, **곡 제목은 songs에서** 가져온다 (악보 목록 `song_title`, 가사 `song_title`)
- 곡 이름 = 레파토리에서 가장 많이 쓴 표기 → 띄어쓰기가 많은 표기 → 최근 표기 (`refresh_song_titles`). 레파토리에 없는 곡은 처음 등록된 이름
- 악보 이름에서 곡 이름만: '피아노'·'반주용'·'Intro' 같은 꼬리, 파일 이름의 '_C' 조성 표기와 밑줄을 뺀다 (`sheet_song_title`)
- 서버 시작 시(`_migrate_link_songs`): 같은 키가 된 곡 합치기 → 합친 곡(별칭) 다시 적용 → 악보·가사 연결 → `song_usage_events`를 `weekly_repertoire`와 맞추기 → 곡 이름 갱신. 쓰기 경로는 `song_service.ensure_song()`
- **곡 합치기** (`merge_song`): 옛 곡의 악보·가사·태그·사용 기록을 합칠 곡으로 옮기고 옛 곡을 지운 뒤, `song_aliases`(alias_key PK → song_key)에 옛 이름을 남긴다. 이후 옛 이름으로 들어오는 쓰기(`ensure_song`)와 조회(`resolve_song_key`, `song_key_for_title`)는 합친 곡으로 간다
- 행사용 악보 묶음(`sheet_files.is_event_only=1`)은 곡이 아니다 — song_key NULL, 악보로만 등록됐던 곡은 지운다 (`remove_orphan_sheet_songs`)
- 곡의 악보(`GET /api/sheets/by-title`)는 `get_sheets_for_title` — 제목 키 또는 song_key로 찾아 합친 곡의 옛 이름 악보도 나온다
- 일괄 작업 CLI `tools/song_db.py --data-dir DIR`: `merge 합칠곡 옛이름...`, `exclude-event-sheets`, `missing-lyrics`, `fetch-lyrics --out FILE`(FLO에서 찾기만, DB는 안 씀 — 제목만 같은 다른 곡이 있으니 악보와 맞춰 본 뒤) → `apply-lyrics FILE`, `apply-tags FILE`(`{곡: [태그]}` JSON)
- FLO 가사 찾기(`server/app/services/flo_lyrics.py` — FLO 웹이 쓰는 JSON API, 공개 API 아님): 정규화한 제목이 같은 곡만, Inst/MR 제외, 가사 없는 음반(합창·연주)은 건너뛰고 가사 있는 곡 3개까지(검색어당 최대 8곡 열람), 가사에 찬양 단어가 있는지 확인, 메들리('+')는 곡마다 찾아 이어 붙임, 일괄 작업은 요청 간격 1초. 받은 가사는 source='flo' (예전 Bugs 가사는 'bugs', 우선순위 manual > history > flo·bugs). 2026-12 벅스가 쿠키 확인 장치(첫 요청에 429)로 프로그램 요청을 막아 FLO로 바꿈

**노래 태그**
- 곡 제목 기준 전역 태그 (`song_tags`, 키 = `normalize_song_key`)
- `song_tags`는 `songs`의 하위 테이블 (외래키 CASCADE). 처음 보는 곡에 태그를 달면 `songs`에 source='tag'로 등록, 곡 이름은 `songs`에만 둔다
- `/app` 가사 편집기(`SongTagsField`, 로그인 사용자만 편집)와 악보 업로드(`UploadModal`)에서 추가/삭제
- 태그로 찾기: 셋리스트 '노래 검색해 추가'(`search_songs`)와 악보 페이지(`/drive`, `search_sheets`)가 태그로도 찾는다 — 띄어쓰기·앞의 '#' 무시 (`song_tag_service.tag_search_key` · `matching_tags`). 악보 목록·격자는 곡 태그를 `TagChips`로 보여 주고 검색어에 맞은 태그(`matched_tags`)는 강조
- 저장은 add/remove **delta** PATCH — 화면에 없는 다른 사람의 태그를 덮어쓰지 않음. 태그 최대 20자, 곡당 15개
- **매달 1일 자동 태그** (`tools/monthly_tags/`, 설치·로그인은 `docs/MonthlyTags.md`): systemd 타이머 `porr-monthly-tags`(한국 시간 6시)가 태그가 하나도 없는 곡을 모아 Claude 에이전트(`claude -p`, 프롬프트 `prompt.md`)에게 맡기고 답을 저장한다. 가사가 없으면 악보 그림을 읽고, 둘 다 없으면 건너뛴다. 저장 전에 DB 백업, `created_by='auto-monthly'`

**송리스트 카드 (`POST /api/exports/songlist-card`)**
- `src/songlist_renderer.py`(Pillow)가 템플릿 PPTX를 직접 그린다 — 내장 글꼴(EOT)·회전·자간·네온까지 Canva 결과와 같게 (LibreOffice는 내장 글꼴·네온을 못 그려 디자인이 깨짐)
- 템플릿 대체 텍스트: `곡 N` 제목 칸(없으면 같은 서식 글상자 묶음), `song`/`list` 주차 색, `neon` Canva 네온 (`song neon`처럼 함께 써도 됨)
- 곡 수에 맞춰 줄 수가 가장 적고 고른 줄바꿈(쉼표 자리 우선) → 곡 사이 간격 압축 → 글자 축소 순으로 제목 칸 영역에 배치
- 그릴 수 없는 템플릿(그룹·표·그라데이션 등)이면 `UnsupportedTemplate` → 기존 경로(Windows COM → python-pptx + LibreOffice)

**교회별 악보 드라이브 (`/drive`, 2026-12-31 사용자가 정함)**
- 드라이브 탭은 자기 교회 악보·폴더만. 고치기·휴지통·복구는 그 교회와 관리자·슈퍼 (`sheet_service.can_edit`). 응답에는 교회 이름을 넣지 않는다
- 작업 화면(`/app` 가사 편집기의 악보)은 어느 교회에서나 `HOME_CHURCH`(기본 '서울중앙', `PORR_HOME_CHURCH`) 악보 — 거기서 업로드는 그 교회 회원만
- 드라이브는 승인된 교회만 (`church_drives`, `church_drive_service`): 새 교회 가입 때 폴더 링크(선택)를 적었으면 가입 승인과 함께, 아니면 드라이브 탭에서 신청 → 관리자가 회원 관리에서 승인. 두 교회가 같은 폴더를 쓰지 못한다
- 동기화는 교회마다 따로 (`gdrive_sync._sync_church`). 공개 링크는 읽기용, 폴더에 올리려면 서버의 Google 계정을 편집자로 추가. 다른 교회 폴더에서는 PDF·그림(SVG 제외)만, 50MB까지, 디스크 여유 1GB 아래면 받지 않는다
- 처음 켤 때 한 번: 그때까지의 악보·폴더는 모두 `HOME_CHURCH` 것이 되고, 그 교회는 서버 설정의 폴더(`GDRIVE_FOLDER_ID`)를 계속 쓴다

**이 노래 싫어요 (`/dislikes`, 로그인 사용자 탭)**
- YouTube / YouTube Music 링크 등록 → 교회별 싫어요 랭킹 (동점은 같은 순위 1,2,2,4 · 먼저 등록된 곡이 위)
- 같은 영상(URL 형태 무관, 11자 video id 기준)은 교회당 1건 — 다시 등록하면 싫어요 1표로 처리, 1인 1표
- 썸네일 → 클릭 시 임베드 플레이어 (한 번에 하나), 퍼가기 금지 영상은 YouTube 링크로 대체
- 제목/채널은 서버가 YouTube oEmbed로 조회 (서버가 video id로 만든 URL만 요청). 삭제는 등록자·관리자
- 카드 / 목록 보기 전환 (목록은 작은 썸네일 한 줄, 재생하면 아래로 펼침) — 선택은 브라우저에 기억 (`porr.dislikes.view`)
- 색은 다른 탭과 같은 primary/neutral 팔레트 (danger는 오류·삭제에만)

**공개 페이지 · Google AdSense** (설정·확인 방법은 `docs/AdSense.md`)
- 로그인 없이 열리는 페이지: 첫 화면 `/`(서비스 소개, `HomePage`), 가이드 `/guide`·`/guide/:slug`, `/faq`, `/about`(소개·문의), `/privacy`(개인정보처리방침 — AdSense 쿠키 고지, 위탁·국외 이전, 보유 기간). 라우터에서 `AuthGate` 밖에 있다
- 이용약관 `/terms`(`TermsPage`, 시행일은 그 파일의 `EFFECTIVE_DATE`): 광고 스크립트를 넣지 않고, 공개 페이지 바닥글과 가입 화면에서 연결한다. 가입·탈퇴·올린 자료를 함께 쓰는 범위가 바뀌면 약관도 고친다
- 공개 글(간결한 요체 — 2026-12-30 사용자가 정함)은 `src/content/guides/`(사용법 `howto.ts`, 예배 준비 `worship.ts`)의 데이터 — 글을 더하면 목록·미리 그린 HTML·사이트맵에 함께 들어간다. 직접 쓴 글만 두고 **실제 찬양 가사·악보는 쓰지 않는다**(저작권 — 예시 가사는 지은 것). 화면이 바뀌면 사용법 글과 `public/guide-images`의 화면 사진도 고친다 (`tests/publicPages.test.ts`가 링크·그림을 확인)
- 첫 화면의 처음 한 화면: 제목·한 줄 소개·가운데 큰 '시작하기' 버튼·기능 칩 (`PublicLayout landing` — 머리글에는 '시작하기'가 없다). 화면이 낮으면 기능 칩부터 숨긴다. 아래로 내리면 쓰는 순서·슬라이드 예시·로그인하면 되는 것·가이드 (2026-12-29 — 그 전에는 스크롤 없는 한 화면이었는데 애드센스 심사에 떨어져 내용을 늘렸다). 배경 효과는 `LandingBackdrop`(`PublicLayout backdrop`): 떠다니는 색 번짐 세 개 + 왼쪽으로 흐르는 오선, CSS 애니메이션만 쓰고(`index.css`의 `--animate-landing-*`) 기기의 '동작 줄이기' 설정이면 멈춘다
- `/`는 로그인했거나 Guest Mode면 `/app`으로, `/?kakao=…`(카카오 로그인 실패 알림)는 `/app?kakao=…`로 보낸다. 로그인 화면은 `/app` 등 앱 경로에서 나온다
- `AuthGate`는 mode가 'loading'일 때만 세션을 확인한다 — 공개 페이지와 앱을 오가도 Guest Mode가 풀리지 않게
- 빌드(`npm run build`) 마지막에 공개 페이지를 모두 HTML로 미리 그린다: `src/prerender.tsx`(SSR 번들) → `scripts/prerender.mjs` → `dist/home.html`, `dist/privacy/index.html`, `dist/guide/…`, `dist/404.html`, `dist/sitemap.xml`. 브라우저에서는 `createRoot`가 다시 그린다. 공개 페이지 컴포넌트는 브라우저 전용 API·서버 요청 없이 그려져야 한다
- AdSense 스크립트는 `index.html`에 없다 (2026-12-30, '게시자 콘텐츠 없는 화면의 광고'로 거절돼서) — 빌드 때 공개 글 페이지 HTML에만 넣는다 (`site.ts`의 `hasAds`: `/`·`/guide…`·`/faq`·`/about`). 그 페이지에서 앱으로 가는 링크는 새로 연다 (`lib/adScript.ts`의 `leavesAdPage`). `index.html`에는 `google-adsense-account` 메타(`ca-pub-4380367797710421`)만 남고, `public/ads.txt`·`robots.txt`는 그대로 (루트 `.gitignore`의 `*.txt` 예외)
- 앱 주소(porr)의 HTML에는 광고 코드가 없다 (2026-12-30): Caddy가 porr의 `/`를 로그인 쿠키(`session`)나 `?kakao=`가 있으면 `/app`, 아니면 `sccatempo.app`으로 보내고(302, no-store), `/home.html`·`/guide…`·`/faq`·`/about`은 `sccatempo.app`으로 301. `/privacy`는 그대로. porr에서 열린 공개 페이지의 링크는 새로 연다(`isAppHost`). 광고가 있는 공개 글 페이지를 더하면 Caddyfile의 `@articles`, `prerender.mjs`의 `AD_PAGE`도 고친다
- 주소: 루트 도메인 `sccatempo.app`이 AdSense 사이트 — 같은 빌드를 서빙하고, 앱 화면을 열면 `AppGate`가 `porr.sccatempo.app`으로 보낸다 (`constants/site.ts`). `www`는 Caddy가 루트로 301. 운영 Caddy 설정은 `deploy/Caddyfile` (`/`→home.html, `/privacy`→privacy/index.html, 있는 파일은 그대로, 나머지는 index.html. 루트 도메인에서 앱 화면도 파일도 아닌 주소는 404.html + 404 — 앱 화면 경로를 더하면 `site.ts`의 `APP_PATHS`와 Caddyfile `@unknown`을 함께 고친다)
- `AdSenseBanner`(`components/ads/`): 광고 단위 한 칸, 경로가 바뀌면 다시 요청. 작업 화면 맨 아래 한 칸만 자리를 만들어 뒀다 — `APP_AD_SLOT`이 비어 있어 꺼져 있고(승인 뒤 ID를 넣는다), ID가 있을 때만 스크립트를 불러온다. 로그인·가입, 버튼·가사 편집칸 바로 옆, 악보 드라이브(저작권 있는 내용)에는 두지 않는다
- 개인정보 보호책임자 이메일은 `CONTACT_EMAIL`, 방침 시행일은 `PrivacyPage.tsx`의 `EFFECTIVE_DATE`. 회원 정보·쿠키·브라우저 저장소·위탁 업체가 바뀌면 방침도 고친다

**카카오 로그인 · 내 정보 (`/me`)**
- 로그인·회원가입 화면의 카카오 버튼 → 카카오 동의 → `/auth/kakao/callback`: 연동된 회원이면 로그인, 없으면 카카오 가입 화면(`/signup/kakao` — 교회·닉네임만 입력). 새 교회 가입 신청이 승인을 기다리는 카카오 계정이면 가입 화면 대신 로그인 화면에 승인 대기 안내(`/?kakao=pending`)
- 가입 화면(회원가입·카카오 가입)에는 교회 목록이 없다 — '초대 코드'·'새 교회' 중 하나를 골라 코드나 새 교회 이름을 적는다, 처음은 초대 코드 (`useChurchChoice` + `ChurchPicker`, 2026-12-28 사용자가 정함 — 그 전에는 '교회를 고르세요' 목록 + 직접 입력, 2026-12-27까지는 첫 교회를 미리 골라 둬서 그대로 가입하면 남의 교회 이력을 봤다). 교회 이름 목록 `GET /auth/churches`는 410. '새 교회'에 이미 있는 교회 이름(띄어쓰기만 달라도)을 적고 가입을 누르면 서버의 400을 받아 그 칸 아래 '이미 있는 교회예요. 교회 멤버에게 초대 코드를 받아 가입해 주세요.'와 '초대 코드 입력' 버튼을 보여 준다 — 입력은 그대로, 이름 확인 주소는 따로 두지 않는다(교회 이름을 하나씩 맞혀 보는 길을 늘리지 않게. 2026-12-28 사용자가 정함). 코드 칸에 영문·숫자가 아닌 글자(한글 자판으로 친 'ㅏ7ㅡ2…' 등)가 있으면 누를 때 '영문과 숫자로 입력하세요.' (`inviteCodeProblem`, 2026-12-28 사용자가 정함 — 그 전에는 8자면 서버의 '초대 코드가 맞지 않습니다'만 나왔다)
- **교회 초대 코드** (`church_service`, `churches.invite_code`): 가입할 교회는 `auth.signup_church`가 정한다 (회원가입·카카오 가입 공통). 교회 이름 없이 코드만 오면 그 코드의 교회 (`church_for_code`, 맞는 교회가 없으면 403). 교회 이름이 오면 예전처럼 — 이미 있는 교회면 그 교회 코드가 맞아야 하고(없으면 400, 틀리면 403, `require_invite_code`), 띄어쓰기만 다른 이름('우리 교회' ↔ '우리교회')도 이미 있는 교회로 보고 코드가 맞으면 그 교회 이름으로 가입한다(`churches_named`, 2026-12-28 — 그 전에는 빈 교회가 하나 더 생겼다). 보이지 않는 글자(zero-width space 같은 서식 문자, 한글 채움 문자 'ㅤ', 점자 빈칸 U+2800)만 다른 이름도 같고, 그런 글자뿐인 이름은 이름이 없는 것과 같다(`name_key`). 없는 교회는 바로 만들지 않고 관리자 승인 신청이 된다 — 승인할 때 교회와 코드가 생긴다 (아래 '새 교회 가입 승인'. 교회 이름과 같이 온 코드는 예전 화면 호환으로 보지 않는다). 둘 다 없으면 400
- **새 교회 가입 승인** (`church_signup_service`, `church_signup_requests`, 2026-12-28 사용자가 정함 — "새로운 교회 가입은 관리자 승인을 통해서만 가입 가능하게 해줘"): 없는 교회 이름으로 가입하면(회원가입·카카오 가입) 회원 대신 신청을 남기고 403 '관리자 승인 후 로그인할 수 있어요.'(세션 없음) — 승인 전에는 계정도 교회도 없다. '새 교회'를 고르면 가입 버튼이 '가입 신청'이고, 신청에는 보이지 않는 글자를 뺀 교회 이름을 저장한다(`visible_name` — 관리자가 보는 이름이 실제 이름). 가입 화면은 폼 자리에 그 문구 하나와 '로그인으로 돌아가기'만(`PendingApprovalNotice`), 승인 전에 로그인하면 아이디·비밀번호가 맞을 때만 같은 문구(파란 안내 상자, 틀리면 예전처럼 401). 관리자는 회원 관리(`/admin`) '새 교회 신청'에서 승인(교회+초대 코드·회원·카카오 연동을 쓰기 잠금 안의 한 트랜잭션으로 — 두 번 눌러도 하나만 되고 나머지는 404, 그 사이 같은 이름 교회·같은 아이디·연동된 카카오가 생겼거나 다른 UNIQUE 충돌이면 409)·거절(신청을 지운다). 신청 중인 아이디·카카오 계정·교회 이름(띄어쓰기 무시 — 이미 있는 교회와 같은 400)은 다른 가입이 쓰지 못한다. 메일은 보내지 않는다 — 관리자는 머리글에서 안다: 기다리는 신청이 있으면 프로필 버튼에 점, 메뉴의 '회원 관리' 옆에 신청 수 (`churchRequestsQuery` — 관리자만 요청하고, 회원 관리와 같은 캐시라 승인·거절하면 바로 바뀐다, 2026-12-29). 초대 코드로 이미 있는 교회에 가입하는 것은 그대로 바로 된다
- 코드는 8자리(0·O·1·I 없음), 'ABCD-EFGH'로 보이고 입력은 대소문자·띄어쓰기·'-'를 가리지 않는다. 회원은 내 정보(`InviteCodeRow`)에서 보고 복사하거나 새로 만든다 — 새로 만들면 예전 코드로는 가입할 수 없고, 이미 가입한 회원은 그대로다
- 카카오로 가입한 회원: 아이디 `kakao_<카카오 회원번호>`, 비밀번호 없음(`password_hash=''` — 아이디·비밀번호 로그인은 늘 실패), 이메일은 카카오가 확인한 주소만 받고 이메일 등록 안내 창은 띄우지 않음
- 내 정보(프로필 메뉴 → `/me`): 교회·닉네임·아이디·이메일(등록/변경), 비밀번호 변경, 카카오 연동/해제. 연동은 카카오 계정 하나 ↔ 회원 하나(`user_kakao_links`), 비밀번호 없는 회원은 해제 불가. 연동한 회원은 아이디·비밀번호 로그인도 그대로 된다
- **회원 삭제** (회원 관리 `/admin`, `auth_service.delete_user`, 2026-12-30 사용자 요청): 관리자만. 관리자·슈퍼 목록의 아이디(본인도 여기 든다)는 지울 수 없다 — 화면은 목록 응답의 `can_delete`로만 '삭제'를 보여 준다. 확인 창에 닉네임·아이디·교회, 그 교회의 마지막 회원이면 그것도 적는다
  - 계정·세션·카카오 연동·비밀번호 초기화 요청·싫어요 표는 지운다(`MEMBER_ROWS`). 교회 자료(예배 기록, 악보·템플릿·태그, 싫어요 곡)는 남기고 적힌 아이디만 ''로 바꾼다(`MEMBER_MARKS`) — 화면에는 '알 수 없음'. 교회와 초대 코드는 마지막 회원을 지워도 남는다
  - 새 표나 열에 회원 아이디를 적기 시작하면 그 목록에도 넣는다 (`test_delete_member.py`가 DB 구조를 훑어 빠진 열을 찾는다)
  - 카카오 쪽 연결은 끊지 않는다 (카카오 앱 Admin 키가 있어야 한다)
- **비밀번호 찾기 메일** (`auth.request_password_reset`, `email_service`, 2026-12-30): 아이디를 적으면 이메일이 등록된 관리자에게 승인 링크(48시간)가 가고, 승인하면 회원 이메일로 임시 비밀번호가 간다. 메일은 이 일에만 쓴다 (업체 Resend, 설정은 `.env`의 `PORR_SMTP_*`·`PORR_PUBLIC_BASE_URL`)
  - 로그인 없이 누를 수 있어 메일 수를 막는다: 같은 회원은 1시간에 한 번(그 사이에 또 누르면 같은 안내만), 서버 전체는 하루 30번(넘으면 429). 관리자에게 알리지 못했으면 요청을 남기지 않고 503 '관리자에게 직접 문의해 주세요'
  - 승인은 메일을 먼저 보내고, 보냈을 때만 비밀번호를 바꾼다. 못 보냈으면 비밀번호는 그대로고 같은 링크로 다시 승인할 수 있다. 하나를 승인·거절하면 그 회원의 다른 링크도 닫힌다
  - 승인 화면은 서버가 그리는 HTML이고 앱과 같은 주소에서 열린다 (`_reset_page`) — 회원이 적은 글자는 `escape`를 거쳐 넣고, 응답 헤더(CSP)로도 스크립트를 막는다
  - `send_email`은 다 보낼 때까지 기다린다. `async` 함수에서는 `run_in_threadpool`로 부른다 (바로 부르면 그동안 서버 전체가 멈춘다). 로그에 메일 주소·닉네임을 적지 않는다
- 카카오로 로그인한 세션(`auth_sessions.login_method='kakao'`)은 웹이 열릴 때(`/auth/me`)마다 만료를 30일 뒤로 늘리고 쿠키도 다시 준다
- 설정(`.env`): `PORR_KAKAO_REST_API_KEY`(비어 있으면 카카오 버튼이 안 보임), `PORR_KAKAO_REDIRECT_URI`(카카오 앱에 등록한 주소와 글자까지 같게), 카카오 앱에서 Client Secret을 켰으면 `PORR_KAKAO_CLIENT_SECRET`

---

## 현재 활성 서버 API

### 웹앱용 (`/api` prefix)

```
GET    /api/health
GET    /api/templates                        # 서버 공용 + 내 교회 템플릿 (손님은 공용만)
POST   /api/templates/upload                 # 로그인 필요 — 50MB, 한 사람 시간당 10번, 디스크 여유 1GB 아래면 507
PUT    /api/templates/default                # 로그인 필요 (내 교회 기본값)
DELETE /api/templates/{id}                   # 로그인 필요 (내 교회 템플릿만)
GET    /api/lyrics/search?q=&limit=      # 제목·태그로 가사 DB + 곡 목록 (가사 없는 곡도)
GET    /api/lyrics/by-title?title=
POST   /api/lyrics                           # 로그인 필요
POST   /api/lyrics/bulk                      # 로그인 필요
POST   /api/lyrics/download                  # FLO 찾기 — 한 사람 분당 10번·전체 30번, 저장은 로그인 사용자 요청만
GET    /api/history/weekly?year_from=
POST   /api/history/weekly
PUT    /api/history/weekly/{date}/entries    # 로그인 필요 (내 교회 이력만)
PUT    /api/history/weekly/{date}/roles      # 로그인 필요 (내 교회 이력만)
GET    /api/history/db                       # 관리자 전용 — DB 파일 (회원 정보 포함). 레거시 /history/db는 410
GET    /api/graph                            # 워십 그래프 — 곡 관계도 (손님도)
GET    /api/stats/songs?year=                # 연간 결산 — 내 교회가 그 해 부른 곡 (곡 마스터 기준, 지난 주만) — 로그인 필요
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
GET    /api/sheets/drive                     # 우리 교회 드라이브 상태 (none·pending·approved) — 로그인 필요
POST   /api/sheets/drive                     # {url} 드라이브 신청 — 로그인 필요, 시간당 10번
```

### 인증 (`/auth` — Caddy가 서버로 보냄, 회원가입·로그인·비밀번호는 `server/app/api/auth.py`)

```
GET    /auth/me                              # 로그인 상태 + kakao_enabled · has_password · kakao_linked (카카오 세션은 30일 연장)
GET    /auth/churches                        # 410 — 가입 화면의 교회 이름 목록은 닫았다 (2026-12-28)
GET    /auth/kakao/login?next=               # 카카오 동의 화면으로 → 로그인 또는 카카오 가입
GET    /auth/kakao/callback                  # 카카오 Redirect URI
GET    /auth/kakao/signup                    # 카카오 가입 대기 정보 (카카오 닉네임)
POST   /auth/kakao/signup                    # {invite_code 또는 새 church, nickname} → 비밀번호 없는 회원 + 연동 + 로그인 (코드면 그 코드의 교회, 새 교회는 승인 신청만 — 403)
POST   /auth/kakao/link                      # 내 정보에서 연동 시작 → {url} — 로그인 필요
DELETE /auth/kakao/link                      # 연동 해제 — 비밀번호 있는 회원만
GET    /auth/church/invite                   # 내 교회 초대 코드 {church, invite_code} — 로그인 필요
POST   /auth/church/invite                   # 초대 코드 새로 만들기 (예전 코드 무효) — 로그인 필요, 시간당 10번
POST   /auth/signup                          # 새 교회면 승인 신청만 — 403 '관리자 승인 후 로그인할 수 있어요.' (코드로 이미 있는 교회면 가입 + 로그인)
POST   /auth/password-reset/request          # {id} → 관리자에게 승인 메일 — 한 사람 분당 5번, 같은 회원 1시간 1번, 서버 전체 하루 30번(429), 알리지 못하면 503
GET    /auth/admin/password-reset/{token}    # 메일의 승인 링크 — 로그인 없이 여는 HTML 화면 (이하 동일)
POST   /auth/admin/password-reset/{token}/approve  # 회원에게 임시 비밀번호 메일 → 보냈으면 비밀번호를 바꾼다
POST   /auth/admin/password-reset/{token}/reject   # 거절 — 회원에게 안내 메일
GET    /auth/admin/church-requests           # 승인을 기다리는 새 교회 가입 신청 (오래된 것부터) — 관리자 전용 (이하 동일)
POST   /auth/admin/church-requests/{id}/approve  # 승인 — 교회·초대 코드·회원(카카오면 연동)을 만든다, 그 사이 겹치는 게 생겼으면 409
DELETE /auth/admin/church-requests/{id}     # 거절 — 신청을 지운다
GET    /auth/admin/drive-requests            # 교회 드라이브 신청 — 관리자 전용 (이하 동일)
POST   /auth/admin/drive-requests/{approve|reject}  # {church, folder_url}
DELETE /auth/admin/users/{id}                # 회원 삭제 — 관리자·슈퍼 목록의 아이디(본인 포함)는 403. 교회 자료는 남고 적힌 아이디만 지운다
```

### Legacy (예전 데스크톱 앱용 — 설치된 앱 호환을 위해 유지)

```
GET    /health
POST   /convert
POST   /generate-ppt
POST   /songlist-card
GET    /history/weekly
GET    /lyrics/search
POST   /lyrics                               # 로그인 필요 (2026-12-27부터 — 예전 앱은 저장 실패를 무시하고 넘어간다)
```

---

## 웹앱 주요 구조 (`apps/web/src/`)

```
api/
  client.ts        apiFetch 공통 함수, sessionFetch (모든 API 요청이 거치는 fetch — 401이면 로그인을 다시 확인), holdReload (끝날 때까지 탭을 스스로 새로 열지 않게)
  history.ts       fetchHistory, saveHistoryEntry, updateHistoryEntry, updateHistoryRoles
  lyrics.ts        searchLyrics, fetchRecentLyrics, fetchLyricsByTitle (없는 곡만 null, 다른 오류는 던짐), bulkSaveToLyricsDb, downloadLyrics
  exports.ts       createPptxJob, createSonglistJob
  jobs.ts          pollJob
  templates.ts     fetchTemplates
  tags.ts          fetchAllTags, fetchSongTags, patchSongTags (add/remove delta)
  dislikes.ts      fetchDislikes, createDislike, setDislikeVote, deleteDislike
  stats.ts         fetchYearSongs (연간 결산 — 그 해 부른 곡 횟수)
  auth.ts          fetchMe, 로그인·가입, kakaoLoginUrl, startKakaoLink, unlinkKakao, apiKakaoSignup

components/
  auth/            AuthGate, LoginForm, SignupForm, KakaoSignupForm, KakaoButton, ChurchPicker, PendingApprovalNotice (새 교회 신청 뒤 안내), 비밀번호·이메일 모달
  ads/             AdSenseBanner (광고 단위 — 경로가 바뀌면 다시 요청)
  deck/            DeckPanel, TemplateSelect, TemplatePreview, Checklist, JobProgressDialog
  editor/          LyricsEditor, SequenceInput
  history/         CalendarView (달 이동 + 토요일 상세패널 + RolesEditModal), MonthGrid (월별 달력), MonthRoster (목록 = 한 달 담당표), RoleLabel (리더·반주·지원 색 라벨), StaffCardDialog (일정표 이미지 공유)
  public/          ArticleBody (공개 글 본문), GuideCard (글 목록 한 칸)
  layout/          RootLayout, Header, BottomNav, PublicLayout (공개 페이지 머리글·바닥글), LandingBackdrop (첫 화면 배경 효과), AutoUpdate (배포 뒤 열린 탭 새로 열기)
  lyrics/          LyricsSearchDialog
  setlist/         SetlistPanel, SongCard (▲▼ + drag handle), PasteSongs (곡 목록 붙여넣기)
  share/           ShareImageDialog (공유 이미지 — 미리 그려 두고 공유 창 또는 PNG 저장. 일정표·연간 결산)
  stats/           StatsLayout (재미로 보는 통계 — 워십 그래프 / 열일 랭킹 / 연간 결산 탭), StatsNotice (손님·기록 없음 안내), RoleTopCard (역할별 1위)
  tags/            TagInput (칩 입력 + 자동완성), SongTagsField (/app 편집기 태그), TagChips (태그 표시 — 곡 검색·악보 목록)

hooks/
  useDebouncedValue.ts
  useChurchChoice.ts  가입 화면 교회 (초대 코드 / 새 교회 — 교회 목록 없음)
  useRoleSuggestions.ts  담당자 입력칸 추천 이름 (역할마다 많이 쓴 순)

lib/
  youtube.ts       YouTube URL 파서(서버와 같은 규칙), 썸네일·임베드 URL
  graphLayout.ts   곡 관계도 고정 레이아웃 (선 교차 없애기) — graphLayout.worker.ts에서 실행
  monthRoster.ts   캘린더 데이터 (토요일 목록, 달력 칸, 이번 주, 역할 이름·색, 추천 이름)
  staffStats.ts    열일 랭킹 (해마다 역할별 횟수 — 지난 예배만, 동점은 같은 순위), 순위 색(RANK_MEDALS)
  staffCard.ts     일정표 공유 이미지 (캔버스 2D로 그림 — 브라우저 밖에서도 같은 그림)
  yearReview.ts    연간 결산 (지난 토요일만 — 주·담당자는 캘린더 기록, 곡은 서버 곡 마스터 기준)
  yearCard.ts      연간 결산 공유 이미지 (캔버스 2D, staffCard.ts와 같은 배경, 글꼴은 마루 부리)
  cardFonts.ts     공유 이미지 글꼴 (일정표 나눔스퀘어라운드 · 연간 결산 마루 부리 — public/fonts, 대화상자를 열 때 받고 못 받으면 시스템 글꼴)
  inviteCode.ts    가입 화면 초대 코드 확인 (서버와 같은 규칙 — 8자리, 대소문자·띄어쓰기·'-' 무시, 영문·숫자만)
  errorText.ts     화면에 보여 줄 오류 문구 — apiFetch 오류의 '[401] ' 같은 상태 번호를 뗀다 (오류를 보여 줄 때는 이 함수로)
  queryClient.ts   화면 캐시(react-query) 만들기 — 계정마다 하나
  autoUpdate.ts    배포 뒤 열린 탭을 새로 열지 정하기 (묶음 비교, 5분·30분, 두 번 열지 않기, 손님 이어 가기)
  pendingApproval.ts  새 교회 가입 승인 대기 — 서버 403 문구 알아보기 (가입·로그인 화면)
  churchRequests.ts  새 교회 신청 목록 쿼리 — 머리글 신청 수와 회원 관리가 같이 쓴다 (관리자만 요청)
  repertoire.ts    레파토리 글 파서 — 한 줄에 한 곡 (캘린더 '셋리스트 기록' + 작업 화면 '목록 붙여넣기')
  setlistPaste.ts  셋리스트 '목록 붙여넣기' — 줄 읽기(번호·조성·괄호 메모·순서 줄)와 곡 찾기

constants/
  site.ts          앱 주소, 루트 도메인 → 앱 주소 보내기, AdSense 게시자 ID, 개인정보 보호책임자 이메일

pages/
  HomePage.tsx     첫 화면 / (서비스 소개 — 로그인했으면 /app으로)
  PrivacyPage.tsx  개인정보처리방침 /privacy
  GuideListPage.tsx, GuidePage.tsx, FaqPage.tsx, AboutPage.tsx, NotFoundPage.tsx  공개 페이지 (글은 content/)
  AppPage.tsx      3-panel 작업 화면
  HistoryPage.tsx  캘린더 (월별 달력/목록 담당표 전환, '추가' 메뉴, HistoryEntryModal, ScheduleAddModal)
  GraphPage.tsx    워십 그래프 — 곡 관계도 (/graph 첫 탭)
  StaffStatsPage.tsx  열일 랭킹 /graph/staff (연도별 · 역할별 횟수)
  YearReviewPage.tsx  연간 결산 /graph/year (한 해 숫자 · 많이 부른 곡 · 역할별 1위 · 결산 공유)
  DrivePage.tsx    악보
  AdminPage.tsx    관리자 (새 교회 신청 승인·거절, 회원 비밀번호 초기화·삭제 — 휴대폰은 표 대신 목록)
  DislikePage.tsx  이 노래 싫어요 (랭킹 + 임베드 + 링크 추가, 카드/목록 보기)
  MyPage.tsx       내 정보 (계정, 비밀번호, 카카오 연동)

prerender.tsx      공개 페이지를 HTML로 미리 그리는 SSR 진입점 (scripts/prerender.mjs가 부름)

store/
  projectStore.ts  Zustand (songs, selectedSongId, templateId, settings) — 계정마다 따로 만들고 저장한다, 화면에서는 useProjectStore()
  authStore.ts     Zustand (로그인 상태, kakaoEnabled, refreshUser, 계정마다 새로 만드는 화면 캐시 queryClient, 그 계정의 셋리스트 projectStore)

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
| 매달 태그 에이전트 | 서버의 systemd 타이머 + Claude Code CLI. 에이전트는 작업 폴더의 악보 그림만 읽고(`--restricted --tools Read`), 저장은 스크립트가 한다 | DB가 서버에 있고, 사용자 컴퓨터가 꺼져 있어도 돌아야 함. 사람 없이 돌기 때문에, 가사 속 글에 속아도 할 수 있는 일이 엉뚱한 태그뿐이게 |
| 싫어요 게시판 | 교회 범위(`auth.church`), 영상당 1건·1인 1표, oEmbed는 서버가 만든 URL만 요청 | 교회 간 데이터 분리, 중복·어뷰징 방지, SSRF 방지 |
| PPT 템플릿 오픈 | `build_integrated_pptx()`가 `template_path`를 임시 디렉터리에 복사한 뒤 복사본만 `Presentation()`으로 연다 | 서버 저장 템플릿(공유/Google Drive 동기화 대상)을 job 워커가 직접 읽는 경로가 있어, 원본 잠금·동시 수정 문제 방지 |
| 일정표 공유 이미지 | 브라우저 캔버스 2D로 그리고(서버 요청 없음) Web Share API로 공유, 못 하면 PNG 저장. 대화상자를 열 때 미리 그려 둔다. 글꼴은 그때 우리 주소(`public/fonts`)에서 받는다 | 화면에 이미 있는 데이터라 서버를 거칠 필요가 없고 웹만 배포하면 된다. 사파리는 누른 직후에만 공유 창을 열어 주므로 누른 뒤에 그리면 공유가 막힌다. 바깥 글꼴 CDN을 부르면 방문자 IP가 그 회사로 가서 개인정보처리방침을 다시 봐야 하고, 앱을 열 때 받으면 모든 화면이 글꼴 2MB를 더 받는다 |
| 송리스트 카드 렌더링 | `songlist_renderer`(Pillow)가 1순위, 실패·미지원 템플릿이면 COM → LibreOffice | LibreOffice는 Canva가 넣은 내장 글꼴(EOT)과 네온/글로우를 그리지 못함. 네온 수치는 Canva PNG와 픽셀 비교로 맞춤 |
| 곡 마스터 | 곡 하위 데이터는 `songs(song_key)`를 외래키로 참조, 곡 등록은 `ensure_song()` (ON CONFLICT DO NOTHING) | 악보·레파토리·태그가 같은 곡 키를 공유. 태그 편집이 악보·레파토리 곡 이름을 바꾸지 않음 |
| 곡 합치기 | `song_aliases`에 옛 이름 → 합친 곡을 저장(외래키 없음), 쓰기·조회가 별칭을 따라간다 | 악보 이름은 서버 시작·Drive 동기화 때마다 다시 연결되므로, 합친 결과가 유지되려면 결정을 따로 저장해야 함. 외래키가 없어야 곡이 지워지거나 다시 만들어져도 결정이 남음 |
| 곡 검색 | 웹 검색은 `search_songs`(가사 DB + songs, 제목·태그), Legacy `/lyrics/search`는 그대로 | 가사·레파토리 없는 곡도, 주제(태그)로도 찾게. 예전 데스크톱 앱이 받는 응답 형식은 유지 |
| SQLite 외래키 | 외래키를 쓰는 서비스의 연결에서 `PRAGMA foreign_keys = ON` (현재 `song_tag_service`, `kakao_auth_service`) | SQLite는 연결마다 꺼져 있음. 켜지 않은 연결로 들어간 고아 태그는 서버 시작 시 부모 곡을 만들어 보정 |
| 카카오 로그인 | 인가 코드 방식, state는 무작위 값을 httponly 쿠키(`/auth/kakao` 경로, 10분)에도 넣어 콜백에서 비교, 연동 시작은 로그인 회원의 POST + state에 그 회원 아이디. 카카오 토큰은 저장하지 않고 회원번호만 연동에 쓴다. 가입 대기는 쿠키에 무작위 토큰, DB엔 해시만(30분) | 다른 사람의 인가 코드를 끼워 넣는 로그인·연동(CSRF) 방지. 토큰을 두지 않아 유출될 것이 없음 |
| 카카오 세션 유지 | 카카오 로그인 세션만 `/auth/me`에서 만료 연장 + 쿠키 재발급 (비밀번호 세션은 예전대로 30일) | 웹은 열릴 때마다 `/auth/me`를 부르므로 따로 갱신 요청이 필요 없음 |
| 공개 페이지 미리 그리기 | 빌드 때 `react-dom/server`로 HTML을 만들어 두고, 브라우저에서는 `createRoot`가 다시 그린다 (hydrate 안 함) | SPA의 index.html은 비어 있어 자바스크립트를 실행하지 않는 크롤러(광고 심사·검색)가 내용을 못 본다. 다시 그리면 로그인 상태에 따라 화면이 달라도 hydration 불일치가 없다 |
| 루트 도메인 | `sccatempo.app`은 공개 페이지만, 앱 화면은 `porr.sccatempo.app`으로 보낸다 (웹앱 `AppGate`) | AdSense는 루트 도메인만 사이트로 받고 ads.txt도 루트에서 읽는다. 로그인 쿠키와 카카오 Redirect URI는 porr 한 곳에 둔다 |
| 인덱스 | PK와 같은 열의 인덱스는 만들지 않고, 행 단위 조회 열에는 인덱스 (`_migrate_tune_indexes`, `test_db_migration.py`가 검사) | 중복 인덱스는 쓰기만 느리게 하고, 인덱스 없는 조회는 매번 전체 스캔 |
| DB 파일 내려받기 | `/api/history/db`는 관리자만, 예전 데스크톱 앱용 `/history/db`는 410 (`test_history_db_download.py`) | DB 파일에 회원 이메일·비밀번호 해시·카카오 연동이 들어 있다. 2026-12-27까지 레거시 경로로 누구나 받을 수 있었다 |
| 손님이 바꿀 수 없는 것 | 가사 저장(`/lyrics`, `/api/lyrics`, `/api/lyrics/bulk`)과 템플릿 업로드·삭제·기본값은 로그인. FLO 찾기는 손님도 되지만 저장은 로그인 사용자 요청만 (`test_write_routes_guard.py`) | 가사 DB는 모든 교회가 같이 쓰고 'manual'이 가장 앞선다. 손님 템플릿 공간(`guest`)은 모든 손님이 같이 써서, 한 손님이 올리거나 기본값을 바꾸면 모든 손님에게 보였다 (2026-12-27까지) |
| 횟수 제한 기준 IP | `rate_limit.client_ip`: Cloudflare 주소에서 온 요청은 `CF-Connecting-IP`, 아니면 접속 주소. 서버 전체 제한은 `key_func=everyone`. 주소가 아니라 기능(함수)마다 센다(`key_style="endpoint"`) | 운영에서 서버가 보는 접속 주소는 모두 Cloudflare 주소라 그대로 세면 여러 사람이 한 칸을 나눠 쓴다. 헤더는 누구나 넣을 수 있어 Cloudflare에서 온 요청일 때만 믿는다. Cloudflare 주소 목록이 바뀌면 `CLOUDFLARE_NETWORKS`도 고친다. slowapi 기본값은 주소마다 세어, `/auth/admin/users/{id}`처럼 주소에 변수가 있으면 회원마다 따로 세졌다 (2026-12-30까지) |
| FLO 찾기 스레드 | `state.lyrics_executor`(1개) — PPT·송리스트 카드의 `state.executor`와 따로 | 같은 스레드를 쓰면 FLO 찾기가 몰릴 때 모든 사람의 PPT 생성이 멈춘다. 한 번에 하나씩이라 FLO에도 요청이 겹치지 않는다 |
| 템플릿 크기 한도 | 다른 업로드와 같은 50MB(`PORR_MAX_UPLOAD_MB`) + 디스크 여유 1GB(`MIN_FREE_DISK_BYTES`) | 쓰는 템플릿 하나가 110MB(움직이는 GIF 배경 + 내장 글꼴 19MB)라 10MB 같은 작은 한도는 정상 템플릿을 막는다. 디스크가 작아(여유 약 2GB) 업로드가 디스크를 채우지 않게 |
| 템플릿 이름 → 파일 | `template_service._template_file_in`: 폴더 목록에서 같은 이름만 찾는다 (삭제, PPT·송리스트 카드의 템플릿 조회) — `test_template_service.py` | 입력으로 경로를 만들면 '../'로 다른 교회 폴더의 템플릿이나 서버의 다른 .pptx를 가리킬 수 있었고, 삭제만 이름을 따로 다듬어 띄어쓰기·괄호 있는 템플릿을 못 지웠다 (2026-12-27까지) |
| 교회 초대 코드 | 가입할 때만 확인. 교회마다 코드 하나(`churches.invite_code`, UNIQUE, NULL=아직 없음 — 서버 시작 때 채움), 그 교회 회원 누구나 보고 새로 만든다. 코드는 그대로 저장 (`test_church_invite.py`) | 2026-12-27까지는 교회를 고르기만 하면 그 교회 이력을 보고 고치고 지울 수 있었다. 회원이 코드를 언제든 다시 보여 줘야 해서 해시가 아니라 그대로 둔다(DB 파일은 관리자만 받는다). 32⁸(약 1조) 가지라 가입 횟수 제한(분당 5번)으로는 맞힐 수 없다. 이미 있는 교회는 교회 관리자 역할이 없어 승인 대신 코드(교회 회원이 나눠 준다), 새 교회는 서비스 관리자가 승인한다(아래 '새 교회 가입 승인', 2026-12-28). 가입 화면은 목록 없이 코드로 교회를 찾고 교회 이름 목록(`/auth/churches`)은 닫았다 — 목록이 있으면 누구나 교회 이름을 본다 (2026-12-28) |
| 새 교회 가입 승인 | 신청은 회원과 다른 표(`church_signup_requests`)에 두고, 승인할 때 교회·회원·카카오 연동을 한 트랜잭션으로 만든다. 신청을 받으면 2xx가 아니라 403 + 문구 (`test_church_signup_approval.py`) | 신청을 회원 표에 '대기' 상태로 두면 로그인·세션·관리자 목록·서버 시작 때 회원에서 교회를 채우는 마이그레이션까지 모두 상태를 봐야 하고, 하나라도 빠지면 승인 전에 로그인되거나 교회가 생긴다. 403인 까닭: 배포 전에 열린 예전 화면은 가입이 2xx면 회원 정보 없이 로그인된 것처럼 바뀌는데, 403이면 그 문구를 오류 칸에 보여 준다. 이미 있는 교회는 초대 코드(교회 회원이 정함), 새 교회는 서비스 관리자 승인 |
| 비밀번호 찾기의 하루 한도 | slowapi로 요청을 세지 않고 `password_reset_requests`에서 하루 안에 만든 줄을 센다 — 관리자에게 알린 요청만 줄로 남는다 (`test_password_reset.py`) | 요청을 세면 없는 아이디로 30번만 눌러도 그날 아무도 비밀번호를 찾지 못한다. 줄은 서버를 다시 켜도 남아 있고, 새로 저장하는 정보가 없다 |
| 관리자·슈퍼 목록의 아이디 | `.env`의 `PORR_ADMIN_USERS`·`PORR_SUPER_USERS`에 있는 아이디로는 가입할 수 없고('이미 사용 중') 삭제할 수도 없다 (`auth_service.is_reserved`). 신청한 뒤에 목록에 넣은 아이디는 승인도 409. 도구가 자료에 남기는 이름(`TOOL_NAMES` — 'auto-monthly' 등)으로도 가입할 수 없다. 관리자로 쓸 아이디는 먼저 가입한 뒤에 목록에 넣는다 | 권한을 아이디로만 정하므로, 목록에 있고 계정이 없는 아이디로 누가 가입하면 그 사람이 관리자가 된다 (2026-12-30까지 막지 않았다) |
| 회원을 지울 때 남는 아이디 | NULL이 아니라 ''로 바꾼다 — 열이 모두 NOT NULL이라 구조를 바꾸지 않아도 되고, 아이디는 2자부터라 ''는 누구의 것도 아니다. 세션은 있는 회원에게만 만든다(`create_session`) | 아이디를 그대로 두면 같은 아이디로 새로 가입한 사람이 지운 회원이 등록한 싫어요 곡의 주인이 된다 |
| 웹앱 catch-all | 서버의 `serve_spa`(`main.mount_web_app`)는 없는 `/api/*`·`/auth/*`와 예전 앱용 `/history/…`·`/lyrics/…` 주소에 404 JSON(`/history` 자체는 캘린더 페이지), 파일은 dist 안의 것만 준다(realpath로 확인) — `test_spa_fallback.py` | 주소를 잘못 쓴 API 요청이 200과 index.html을 받아 오류가 헷갈렸다. 예전 코드는 주소를 그대로 이어 붙여 '..'·절대 경로로 dist 밖 파일도 줄 수 있었다 (운영은 Caddy가 api·auth 같은 주소만 넘기고 dist에 그런 폴더가 없어 새지 않았다, 2026-12-28 수정) |
| 화면 캐시와 계정 | 계정(또는 손님)이 바뀔 때마다 `QueryClient`를 새로 만든다 (`authStore`의 `enter` → `AccountProvider`) (`authStore.test.ts`) | 쿼리 키에 계정이 없어 앞 계정의 이력·악보·템플릿이 잠깐 남았다. 한 캐시를 비우기만 하면 앞 계정의 늦은 저장 요청(`setQueryData`)이 새 계정 캐시에 쓸 수 있다 |
| 작업 중인 셋리스트와 계정 | 셋리스트 store를 계정마다 따로 만들고, `authStore`가 계정과 한 번에 바꾼다(`withProject`). 화면은 `AccountProvider`의 context로 받는다. localStorage 칸도 계정마다 하나(`porr-project:user:<아이디 해시>`, 손님은 `porr-project:guest`), 누구인지 모를 때(세션 확인 중·로그인 화면)는 저장하지 않는 빈 것 (`projectStore.test.ts`) | 한 store의 저장 칸만 바꾸면, 계정이 바뀐 뒤 늦게 끝난 요청(가사 찾기·템플릿 올리기)이 새 계정 칸에 쓴다. 칸 이름이 해시인 까닭은 카카오 아이디에 회원번호가 들어 있어서다. 예전 칸은 새 칸에 옮겨진 것을 확인한 뒤에만 지우고, 누가 들어온 뒤에 다시 생긴 것(배포 전에 연 탭이 쓴 것)은 읽지 않는다 — 다음 계정이 받지 않게 |
| 401을 받았을 때 | API 요청은 모두 `client.ts`의 `sessionFetch`를 거친다 (올리기·내려받기도 `fetch`를 바로 부르지 않는다). 로그인 상태에서 401이 오면 `authStore`가 `/auth/me`로 다시 확인해 정말 끊겼을 때만 로그인 화면으로, 확인하지 못하면 그대로 둔다 (`authStore.test.ts`) | 세션이 만료되거나 다른 탭에서 로그아웃해도 화면은 로그인 상태로 남았다. 로그인 실패와 현재 비밀번호 틀림도 401이라 401만 보고 내보내면 안 된다 |
| 열린 탭이 새 배포를 아는 법 | 빌드에 판 번호를 넣지 않고, `index.html`이 가리키는 진입 js·css 이름을 지금 문서의 것과 견준다. 판단과 화면을 나눠 서버·시계를 가짜로 두고 시험한다 (`autoUpdate.test.ts`) | 배포한 뒤에도 열려 있던 탭이 며칠씩 옛 화면으로 돌아, 고친 것이 안 보인다는 문의가 왔다. 빌드에 시각 같은 값을 넣으면 같은 코드의 빌드 해시가 달라져, 배포 전에 해시를 맞춰 보는 확인이 깨진다 |
| 웹 단위 테스트 | `npm test` = `node --experimental-strip-types` + resolve 훅(`scripts/ts-hooks.mjs` — 확장자 없는 상대 import를 `.ts`로), 테스트는 `apps/web/tests/*.test.ts`. import 주소에 `?tab=2`를 붙이면 그 파일이 부르는 파일까지 새로 불러온다 — 탭을 새로 열거나 새로고침한 것처럼 (`projectStore.test.ts`) | 새 의존성 없이 lib의 셈(열일 랭킹·연간 결산)을 확인한다. 서버 디스크·메모리가 작아 vitest 같은 도구를 들이지 않는다 |
| 서버 주소 | uvicorn은 `127.0.0.1:8010` (`deploy/ppt-gen-server.service`) | 바깥 요청은 Cloudflare → Caddy로만 들어오게. 0.0.0.0이면 Caddy를 건너뛰고 포트로 바로 붙을 수 있었다. 2026-09-15 이후 포트로 바로 온 바깥 요청은 없었다(예전 데스크톱 앱도 도메인으로 붙는다) |

---

## 향후 작업 아이디어 (우선순위 없음)

- **가사 자동 다운로드** (웹) — 곡 선택 시 FLO 가사 찾기 자동 실행
- **템플릿 미리보기** — 썸네일 이미지 생성 API + 웹 UI
- **그래프 클러스터 필터** — 특정 곡군만 표시
- **태그 활용** — 셋리스트 카드에 태그 표시, 그래프 태그 필터, 이력 등록 모달에서 태그 입력 (곡 검색은 태그로도 찾음)
