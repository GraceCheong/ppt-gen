# PO,RR

예배 PPT와 송리스트 카드를 만드는 웹앱입니다. FastAPI 서버(`server/app/`)가 PPT 생성 엔진(`src/`)을 돌리고, React 웹앱(`apps/web/`)을 함께 서빙합니다.

## 파일 구성

```text
src/
  porr_core/              # 레파토리·진행 순서·슬라이드 계산
  ppt_service.py          # PPT 생성
  ppt_builder.py
  songlist_builder.py     # 송리스트 카드
  songlist_renderer.py    # 송리스트 카드 렌더러 (Pillow)
  powerpoint_com.py       # Windows PowerPoint COM (있으면 사용)
  auto_lyrics_downloader.py
  constants.py
server/
  app/                    # FastAPI 서버 (api / services / jobs / workers / storage)
  convert_server.py       # uvicorn 진입점 (server.convert_server:app)
  requirements.txt
apps/
  web/                    # React + Vite 웹앱
tools/
  server/run-server.bat
  song_db.py              # 곡 합치기 · 가사 다운로드 · 태그 일괄 작업
docs/
requirements.txt
```

## 개발 환경 설정

Python 3.12 이상이 필요합니다 (`docs/Server.md` 참고).

```powershell
pip install -r requirements.txt -r server/requirements.txt
```

## 웹 프론트엔드 (apps/web)

React + Vite 웹앱. Node.js/npm 설치가 필요합니다.

```powershell
cd apps/web
npm install

# 개발 서버 (핫 리로드, http://localhost:5173)
npm run dev

# 프로덕션 빌드 (apps/web/dist 생성)
npm run build
```

- 개발 중에는 `npm run dev`로 뜬 Vite 서버(`:5173`)가 FastAPI 서버(`:8010`)에 API 요청을 보냅니다.
- `npm run build`로 `apps/web/dist`를 생성하면, PPT 서버(`server/app/main.py`)가 이를 감지해 `http://localhost:8010`에서 웹앱을 직접 서빙합니다. `dist`가 없으면 `/`는 404를 반환합니다.

## PPT 서버

```powershell
pip install -r server/requirements.txt
uvicorn server.convert_server:app --host 0.0.0.0 --port 8010
```

포트: `8010` — 웹앱 API는 `/api/...` (목록은 `CLAUDE.md`)

### 예전 데스크톱 앱용 엔드포인트

데스크톱 앱 코드는 삭제했지만, 이미 설치된 앱이 운영 서버를 계속 부를 수 있어 서버에 남겨 둡니다.

| 엔드포인트 | 설명 |
|---|---|
| `GET /health` | 서버 상태 및 COM 사용 가능 여부 |
| `POST /generate-ppt` | 통합 PPT 생성 |
| `POST /songlist-card` | 송리스트 카드 PNG 생성 |
| `GET /lyrics/search` | 가사 DB 검색 |
| `GET /lyrics/by-title` | 곡명으로 가사 조회 |
| `POST /lyrics` | 가사 DB 저장/업데이트 |
| `POST /client-error-report` | 클라이언트 오류 리포트 수신 |

## 템플릿 구조

서버는 `assets/templates/`의 `.pptx` 파일을 템플릿 목록으로 씁니다. Google Drive 공유 폴더와 동기화되며, 새 템플릿이 있으면 내려받습니다.

슬라이드 마스터에 아래 레이아웃 이름이 있어야 합니다.

```text
제목    ← 곡 제목 슬라이드
가사    ← 가사 슬라이드
```

가사 슬라이드는 텍스트 자리 표시자를 두 개 권장합니다. 프로그램은 면적이 가장 큰 자리 표시자를 가사 본문, 두 번째를 곡 제목으로 사용합니다.

## 주요 상수 (`src/constants.py`)

| 상수 | 기본값 | 설명 |
|---|---|---|
| `SERVER_PORT` | `8010` | 서버 포트 |
| `ASSETS_DIR_NAME` / `TEMPLATE_DIR_NAME` | `assets` / `templates` | 템플릿 폴더 |
| `TEMPLATE_DOWNLOAD_URL` | Google Drive 폴더 | 템플릿 동기화 원본 |

## 로컬 산출물

| 경로 | 내용 |
|---|---|
| `out/integrated_lyrics.pptx` | 생성된 통합 PPT |
| `out/error_reports/` | 클라이언트 오류 리포트 (예전 데스크톱 앱) |
| `out/template_previews/` | 템플릿 썸네일 캐시 |
| `logs/service.log` | 서버 로그 (`.gitignore` 제외) |
