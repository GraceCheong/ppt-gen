- **비밀번호 찾기(이메일 + 관리자 승인)** — ✅ 2026-09-10 완료. `SignupForm.tsx` 이메일 필수, `EmailPromptModal` (세션당 1회), `POST /auth/password-reset/request` → 관리자
# PO,RR 구현 메모

> 코드를 읽어도 알 수 없는 **결정 이유**와 **함정**만 기록한다.
> 마지막 업데이트: 2026-12-07

---

## 결정 이유

### 인증: 비밀번호 → 세션 쿠키

기존에는 `.env`의 `PORR_EDIT_PASSWORD`를 클라이언트가 직접 보내는 방식이었다. 교회별 이력 분리가 필요해지면서 "누가 저장했는가"를 서버가 알아야 해서 세션 기반으로 전환했다. 클라이언트가 보내는 `church` 값은 신뢰하지 않는다 — 서버가 세션에서 꺼낸 `auth.church`만 사용한다.

### 인증 모드가 4개인 이유 (`loading | unauthenticated | guest | user`)

3개(`loading | guest | user`)로 설계했다가, `checkSession()` 실패 시 `'guest'`로 설정하면 로그인 화면을 건너뛰는 버그가 생겼다. 비로그인 상태와 Guest 선택 상태를 구분하기 위해 `'unauthenticated'`를 추가했다.

### 그래프 데이터를 서버에서 빌드하는 이유

이력 API는 `require_user()`라서 Guest가 호출할 수 없다. 그래프는 Guest도 봐야 한다. 그래서 그래프 전용 엔드포인트(`GET /api/graph`)를 따로 만들어 노드/엣지는 전 교회 데이터로 계산하고, D±N은 로그인 사용자의 church 기준으로만 응답한다.

### `weekly_repertoire` PK를 테이블 재생성으로 변경한 이유

SQLite는 `ALTER TABLE ... DROP PRIMARY KEY`를 지원하지 않는다. `weekly_repertoire_new`를 만들어 복사한 뒤 rename하는 방식으로 처리했다. 기존 데이터는 `church='서울중앙'`으로 보정.

### `song_usage_events` 이력 저장 시 delete+insert

이력 수정 시 곡 목록이 바뀌면 usage events를 통째로 지우고 다시 넣는다. upsert나 diff 방식은 삭제된 곡을 처리하기 복잡하기 때문.

### 비밀번호 찾기 — 이메일 + 관리자 승인 방식을 택한 이유 (2026-09)

소규모 교회 단위 사용자라 자체 SMTP/도메인 인증 없이 "이메일로 재설정 링크" 같은 표준 플로우를 신뢰성 있게 보내기 어렵다(스팸 처리, 발신 도메인 신뢰도). 대신:

1. 회원가입 시 이메일을 필수로 받고(`users.email`), 기존 회원은 로그인 시 이메일이 없으면 등록을 유도하는 팝업을 띄운다(`EmailPromptModal`, 세션당 1회, 스킵 가능).
2. 비밀번호를 잊은 사용자는 아이디만 입력해 초기화를 "요청"한다(`POST /auth/password-reset/request`). 이메일이 없으면 정확히 이 문구를 반환한다: "이메일 미등록으로 비밀번호 변경이 불가합니다. 이메일을 입력해주시거나, 관리자에게 문의하세요."
3. 이메일이 있으면 `password_reset_requests`에 pending 레코드를 만들고, `ADMIN_USERS`(환경변수 `PORR_ADMIN_USERS`)에 해당하며 이메일이 등록된 관리자 전원에게 승인 링크 메일을 보낸다. 로그인 없이 부를 수 있어 같은 회원은 1시간에 한 번, 서버 전체는 하루 30번까지만 알린다 (2026-12-30).
4. 관리자는 이메일의 승인 링크(`GET /auth/admin/password-reset/{token}`)를 열어 승인/거절 버튼이 있는 HTML 확인 화면을 보고, 실제 처리는 별도 POST(`/approve`, `/reject`)에서 수행한다. **GET에서 상태를 바꾸지 않는 이유**: 이메일 클라이언트/보안 스캐너가 링크를 미리 열어보는(prefetch) 경우가 흔해서, GET이 부작용을 가지면 사용자 모르게 승인/거절이 발생할 수 있다.
5. 승인 시 사용자 이메일로 임시 비밀번호를 보내고, 보냈을 때만 `auth_service.set_password()`를 재사용해 비밀번호를 바꾸고 기존 세션을 모두 삭제한다 (2026-12-30까지는 먼저 바꿔서, 메일이 실패하면 사용자가 들어올 수 없었다). 거절 시에도 사용자에게 안내 메일을 보낸다. 하나를 처리하면 그 사용자의 다른 요청도 같이 닫는다.
6. 토큰은 capability-URL 패턴이다 — `secrets.token_urlsafe(32)`를 해시로 저장하고(`password_reset_requests.token_hash`), 1회성·`PORR_PASSWORD_RESET_TTL_HOURS`(기본 48시간) 만료다. 관리자가 별도로 로그인하지 않아도 링크 자체가 인증 수단이 되므로, 이메일 계정 보안이 곧 승인 권한의 보안 경계가 된다.
7. SMTP 미설정 환경(로컬 개발 등)에서도 서버가 죽지 않도록 `email_service.send_email()`은 `PORR_SMTP_HOST`가 없으면 발송을 건너뛰고 경고 로그만 남긴다. 이때 비밀번호를 찾는 사용자에게는 관리자에게 직접 문의하라고 알린다.

관련 환경변수: `PORR_SMTP_HOST/PORT/USER/PASSWORD/FROM/USE_TLS`, `PORR_PUBLIC_BASE_URL`(승인 링크의 base URL), `PORR_PASSWORD_RESET_TTL_HOURS`.

### 노래 태그 — 전역 + delta PATCH (2026-12)

태그는 가사 DB·악보처럼 교회와 무관한 곡 정보라 전역으로 둔다. 키는 `lyrics_catalog`와 `sheet_files`의 제목 키를 잇기 위해 `normalize_song_key()`(NFC → `split_display_title` 한국어 부분 → 공백 정리 → 소문자)로 만든다. 저장은 전체 교체가 아니라 `{add, remove}` delta다 — 편집기와 업로드 창이 각자 오래된 목록을 들고 있어도 서로의 태그를 지우지 않는다. 곡당 15개 제한은 트랜잭션 안에서 검사하고 넘으면 롤백한다. 악보 업로드 창은 태그를 **업로드보다 먼저** 저장하고, 실패하면 업로드를 시작하지 않는다(태그가 저장된 줄 알고 넘어가는 일을 막기 위함).

### "이 노래 싫어요" — 교회 범위, 1인 1표, 서버 oEmbed (2026-12)

- 목록·투표·삭제는 세션의 `auth.church` 범위다. 다른 교회 항목은 모두 404.
- 같은 영상은 URL 형태(`youtu.be`, `music.youtube.com`, `shorts` …)와 무관하게 11자 video id로 교회당 1건(`UNIQUE(church, video_id)`). 이미 있는 영상을 다시 등록하면 새 글 대신 싫어요 1표로 처리한다.
- 투표 PK `(song_id, user_id)` → 1인 1표, PUT/DELETE는 멱등.
- 제목·채널은 서버가 YouTube oEmbed로 조회한다. 요청 URL은 서버가 video id로 직접 조립한다(사용자가 보낸 URL로는 요청하지 않음 — SSRF 방지). 401/403 → 퍼가기 금지(`embeddable=0`, 링크로 대체), 400/404 → 없는 영상으로 거절, 그 밖의 오류·오프라인 → 메타 없이 등록.
- 목록은 썸네일만 보여 주고 클릭한 곡만 iframe으로 바꾼다 — 플레이어가 영상마다 무거워서 목록 전체를 임베드하면 페이지가 느려지고 여러 곡이 동시에 재생된다.

### 그래프 레이아웃 수치 — 오프라인 시뮬레이션으로 결정 (2026-12)

브라우저 없이 `d3-force-3d`(force-graph와 같은 엔진)로 합성 셋리스트 데이터(51~382곡, 고립된 곡 묶음 포함)를 돌려 이전/새 설정을 비교했다. 이전 설정은 노드 겹침이 많고(186곡 88쌍, 382곡 302쌍) alpha 0.025에서 멈춰 덜 수렴했으며, 다른 곡과 이어지지 않은 곡 묶음이 있으면 −50 반발력에 밀려 멀리 날아가 화면 맞춤 배율이 0.24까지 떨어졌다(노드 반지름 약 2px). 새 설정은 겹침 0, 배율 0.7~1.25, 많이 쓰인 곡이 중앙에 모인다. `forceCollide` 반복 2회는 틱당 비용이 커서(382곡 기준 틱당 약 7ms) 1회로 줄였다.

---

## 함정

### `argon2-cffi` 예외 클래스 이름

설치 버전(21.3.0)은 `InvalidHash`다. `InvalidHashError`로 import하면 런타임 에러.

```python
# 올바름
from argon2.exceptions import VerifyMismatchError, VerificationError, InvalidHash
```

### 날짜 처리 — `toISOString()` 금지

`new Date().toISOString()`은 UTC 기준이라 KST(UTC+9)에서 자정 전후로 날짜가 달라진다. 날짜 문자열은 항상 `getFullYear() / getMonth() / getDate()`로 직접 조합한다.

### `graphData` useMemo 고정

`react-force-graph-2d`는 `graphData` 참조가 바뀌면 시뮬레이션을 리셋한다. hover 상태가 바뀌어도 리셋되지 않도록 `useMemo(() => ({ nodes, links }), [nodes, links])`로 객체를 고정한다.

### `lyrics_catalog` 빈 가사 upsert

빈 가사로 upsert하면 기존 가사가 날아간다. `lyrics_service.py`의 upsert SQL에 `CASE WHEN excluded.lyrics != '' THEN excluded.lyrics ELSE lyrics_catalog.lyrics END` 조건이 있어야 기존 가사를 보존한다.

### force-graph가 link 객체를 직접 바꾼다

`graphData.links`로 넘긴 객체의 `source/target` 문자열이 시뮬레이션 시작 후 노드 객체로 바뀐다(d3 `forceLink` 동작). 쿼리 캐시의 원본 edge를 그대로 넘기면 (1) 필터("최소 공동 수록 횟수")를 바꿀 때 `connected.has(id)`가 모두 실패해 곡이 전부 사라지고 (2) `l.source === selected.id` 비교가 실패해 이웃 강조·"주요 연결 곡"이 비었다. `filterGraph()`에서 사본을 넘기고, 끝점은 `linkId()`로 읽는다.

### 그래프 force 설정 effect 타이밍

`ForceGraph2D`는 컨테이너 크기(`dim`)를 잰 뒤에 렌더된다. force 설정 effect가 `[nodes, links]`에만 의존하면 첫 실행 때 `graphRef.current`가 없어 그냥 끝나고, 데이터가 바뀌기 전까지 다시 실행되지 않는다(이전 코드에서 충돌 force가 첫 화면에 적용되지 않던 원인). `ready = dim !== null`을 deps에 넣는다.

### CORS — 개발 시에만 필요

Vite dev server(`localhost:5173`) ↔ FastAPI(`localhost:8010`) 간 크로스오리진이라 `credentials: 'include'`와 서버 측 CORSMiddleware가 필요하다. 프로덕션(동일 origin 배포)에서는 불필요하다.

### COM 작업 실행 계정

Task Scheduler로 서버를 띄울 때 실행 계정이 COM(PowerPoint) 오브젝트를 생성할 수 있어야 한다. 계정/권한 설정이 맞지 않으면 `songlist_builder`의 COM fallback이 조용히 실패한다. → `docs/Service.md` 참고.

---

## 향후 작업 아이디어

### UX

- **SetlistPanel 붙여넣기** — `한나의노래 V1-V2-C\n사랑해요 I-V-C` 형식 한 번에 붙여넣기. `HistoryPage.tsx`의 `parseRepertoireLine` 로직 재활용 가능.

- **세션 만료 자동 처리** — 현재 401 응답이 그냥 에러 alert으로 나온다. `apiFetch`에서 401 감지 시 `authStore.reset()`을 호출해 로그인 화면으로 보내야 한다.

- **그래프 곡 검색** — 곡이 많아지면 관계도에서 특정 노드를 찾기 어렵다. 검색창에 입력하면 해당 노드를 하이라이트하는 기능.

### 계정

- **비밀번호 변경** — 완료. 로그인 사용자는 `PUT /auth/password`(기존 비밀번호 검증 필요), 관리자는 `POST /auth/admin/users/{id}/reset-password`로 초기화 가능.

- **비밀번호 찾기(이메일 + 관리자 승인)** — 완료. `POST /auth/password-reset/request` → 관리자 이메일 승인 링크 → `GET/POST /auth/admin/password-reset/{token}` 승인·거절. 자세한 설계는 위 "결정 이유" 참고. 남은 과제:
  - 프로덕션 배포 시 `PORR_SMTP_*`, `PORR_PUBLIC_BASE_URL`을 실제 값으로 설정해야 실제 메일이 발송된다 (미설정 시 조용히 스킵됨 — 배포 체크리스트에 추가 필요).
  - 이메일 형식만 검증하고 실제 소유 확인(더블 옵트인)은 하지 않는다 — 필요 시 가입/등록 시 인증 메일 발송 단계 추가 고려.
  - `users.email`에 유니크 제약이 없다 — 회원 간 이메일 중복 등록이 가능한 상태(현재는 허용).
  - 요청자가 자신의 요청 처리 상태(대기/승인/거절)를 확인할 UI가 없다 — 필요하면 로그인 후 상태 조회 API 추가.

- **닉네임·교회 수정** — 회원가입 후 변경 불가. `PUT /auth/profile` 필요.

- **이력 날짜 오입력 수정 불가** — `week_end_date`가 PK라 수정이 안 된다. 향후 관리자 화면에서 삭제 또는 DB 직접 수정.

### 데이터

- **그래프 클러스터 필터** — minEdge 슬라이더는 있지만 곡군(예: 찬양/경배/봉헌) 단위 분류 표시는 없다. `lyrics_catalog`에 태그 컬럼을 추가하면 연결 가능.

- **이력 내보내기** — 월별/년별 이력을 CSV나 엑셀로 내보내는 기능이 없다. 인도자가 보고서 작성 시 유용.

---

## 보안·코드 품질 보강

### 완료

- `/api/history/db` 인증 추가 (`require_user`) — 레거시 `/history/db`는 GUI 호환을 위해 유지
- 500 에러 내부 예외 문자열 제거 — `exports.py` 전반, 서버 로그에만 기록
- 닉네임·교회명 50자 길이 제한 (`auth.py`)
- 쿠키 `secure` → `PORR_HTTPS=true` 환경변수로 제어 (`config.py`)
- CORS 오리진 → `PORR_CORS_ORIGINS` 환경변수로 제어 (`config.py`)
- 만료 세션 startup 시 자동 정리 (`auth_service.cleanup_expired_sessions`)
- SQLite WAL 모드 설정 (`PRAGMA journal_mode=WAL` in `db.py`)
- 파일 업로드 최대 크기 제한 — 기본 50MB, `PORR_MAX_UPLOAD_MB`로 변경 (`config.py`)
- `/api/graph` 이력 TTL 캐시 5분 + 이력 변경 시 즉시 무효화 (`graph.invalidate_graph_cache`)

- Rate Limiting — `slowapi`: `/auth/check-id` 20/분, `/auth/signup` 5/분, `/auth/login` 10/분
- 테스트 추가 — `tests/test_auth_service.py` (14개), `tests/test_db_migration.py` (13개), `tests/test_graph_api.py` (13개) / 전체 137개 통과
