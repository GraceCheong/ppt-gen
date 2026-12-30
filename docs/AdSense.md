# Google AdSense 연결

게시자 ID `pub-4380367797710421` (client `ca-pub-4380367797710421`).

## 주소 구성

| 주소 | 하는 일 |
|---|---|
| `porr.sccatempo.app` | 웹앱과 API. HTML에 광고 코드가 없다. `/`는 로그인 쿠키(`session`)나 `?kakao=`가 있으면 `/app`, 아니면 `sccatempo.app` 첫 화면으로 302(`no-store`). `/guide`·글·`/faq`·`/about`은 `sccatempo.app`의 같은 주소로 301. `/privacy`와 앱 화면은 그대로 |
| `sccatempo.app` | **AdSense에 등록하는 사이트.** 같은 웹앱 파일을 쓰되 공개 페이지(소개 `/`, 가이드 `/guide`, `/faq`, `/about`, 개인정보처리방침 `/privacy`)와 `ads.txt`만 보여 준다. 없는 주소는 404. 앱 화면(`/app` 등)을 열면 웹앱이 `porr.sccatempo.app`으로 보낸다 |
| `www.sccatempo.app` | `sccatempo.app`으로 301 |

- AdSense는 하위 도메인을 사이트로 받지 않는다 — 루트 도메인을 등록하면 하위 도메인에도 광고가 나간다.
- ads.txt는 루트 도메인(`sccatempo.app/ads.txt`)에서 읽는다. 루트에서 같은 도메인 안으로 리디렉션하는 것도 되지만, 여기서는 루트가 파일을 직접 준다.
- 심사는 등록한 주소의 내용을 본다. 그래서 루트 도메인에 공개 페이지를 둔다.
- 공개 글은 `sccatempo.app`에서만 연다(같은 글이 두 주소에 뜨지 않고, 광고 코드가 앱 주소로 따라오지 않게).
- 로그인과 앱 화면은 porr 한 곳에만 둔다 — 로그인 쿠키와 카카오 Redirect URI가 주소마다 갈리지 않게.

## 코드

| 파일 | 내용 |
|---|---|
| `apps/web/index.html` | `<head>`에 `google-adsense-account` 메타 태그 (광고 스크립트는 빌드 때 공개 글 페이지 HTML에만 넣는다) |
| `apps/web/public/ads.txt` | `google.com, pub-4380367797710421, DIRECT, f08c47fec0942fa0` |
| `apps/web/public/robots.txt` | 모든 크롤러 허용, 사이트맵 주소 |
| `apps/web/src/content/` | 공개 글과 자주 묻는 질문. 글을 더하면 목록·HTML·`sitemap.xml`에 함께 들어간다 |
| `apps/web/src/pages/HomePage.tsx` | 첫 화면 `/` — 로그인했거나 Guest Mode면 `/app`으로, 아니면 소개 |
| `apps/web/src/pages/PrivacyPage.tsx` | 개인정보처리방침 (AdSense 쿠키 고지 포함) |
| `apps/web/src/prerender.tsx`, `apps/web/scripts/prerender.mjs` | `npm run build` 마지막에 공개 페이지를 HTML로 미리 그린다 → `dist/home.html`, `dist/guide/…/index.html` 등과 `dist/404.html`, `dist/sitemap.xml`. 자바스크립트를 실행하지 않는 크롤러도 내용을 읽는다 |
| `apps/web/src/constants/site.ts` | 앱 주소, 게시자 ID, 개인정보 보호책임자 이메일 |
| `apps/web/src/components/ads/AdSenseBanner.tsx` | 광고 단위 컴포넌트 (작업 화면 맨 아래 자리만 있고 `APP_AD_SLOT`이 비어 있어 꺼짐) |
| `deploy/Caddyfile` | 운영 웹 서버 설정 — 서버의 `/etc/caddy/Caddyfile`과 같게 둔다 |

## 루트 도메인 연결 (한 번)

### 1. Cloudflare DNS

Cloudflare → `sccatempo.app` → DNS → 레코드:

| 유형 | 이름 | 내용 | 프록시 상태 |
|---|---|---|---|
| A | `@` | porr와 같은 서버의 공인 IP (DNS의 `porr` 레코드에 적힌 주소) | 프록시됨 (주황 구름) |
| CNAME | `www` | `sccatempo.app` | 프록시됨 |

- `www` 레코드가 이미 있으면(지금은 Error 1016) 위 값으로 고친다.
- SSL/TLS 모드와 '항상 HTTPS 사용'은 지금 그대로 둔다. 지금 '항상 HTTPS 사용'이 꺼져 있어서 Caddy가 HTTP로 인증서 확인을 받는다. 이 설정을 켜면 새 주소의 인증서 발급이 막힐 수 있다.

### 2. 웹 서버 (이 서버에서)

웹앱 빌드를 먼저 `/var/www/ppt-gen`에 올린 뒤 적용한다. 설정은 `home.html`이 있을 때만 첫 화면에 쓰므로, 순서가 바뀌어도 앱은 열린다.

```bash
sudo cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak-$(date -u +%Y%m%dT%H%M%SZ)
sudo install -m 644 deploy/Caddyfile /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo systemctl reload caddy
```

DNS가 들어가 있으면 Caddy가 1분 안에 `sccatempo.app`과 `www` 인증서를 받는다 (`journalctl -u caddy | grep "certificate obtained"`). DNS보다 먼저 적용하면 Caddy가 몇 분에서 몇 시간 간격으로 다시 시도하며, `sudo systemctl reload caddy`로 바로 다시 시도하게 할 수 있다.

### 3. AdSense

1. 사이트 → 새 사이트 → `sccatempo.app`
2. 연결 방법은 무엇을 골라도 된다 — AdSense 코드 스니펫, ads.txt, 메타 태그가 모두 들어 있다.
3. 확인 → 검토 요청. 심사는 보통 며칠, 길면 2~4주 걸린다. ads.txt 상태도 반영까지 며칠 걸릴 수 있다.
4. 유럽·영국 방문자가 있다면: 개인 정보 보호 및 메시지 → 유럽 규정 메시지. Google은 EEA·영국·스위스 사용자에게 광고하려면 인증된 동의 관리 도구를 요구한다.

### 4. 다시 신청할 때

2026-12-16 첫 심사에서 거절됐다. 메일에는 사유가 없었고, 그때 공개 페이지는 소개(약 200자)와 개인정보처리방침뿐이었다. 2026-12-29에 공개 글, 자주 묻는 질문, 소개·문의, 메뉴, 사이트맵, 404 페이지를 더했다.

1. 웹앱을 배포하고 `deploy/Caddyfile`을 적용한다 (위 2번). 웹앱 빌드가 먼저다.
2. 아래 '배포 뒤 확인'을 한다.
3. Google Search Console에 `https://sccatempo.app/sitemap.xml`을 내고, 글이 검색에 잡히는지 본다.
4. AdSense → 사이트 → `sccatempo.app` → 검토 요청.

## 광고 넣기 (승인 뒤)

- 직접 넣기: AdSense에서 디스플레이 광고 단위를 만들고 ID를 `apps/web/src/constants/site.ts`의 `APP_AD_SLOT`에 넣으면 작업 화면 맨 아래에 나온다. 경로가 바뀔 때마다 칸을 새로 만들어 광고를 다시 요청한다.
- 자동 광고를 켜면 로그인 화면이나 앱 화면에도 광고가 들어갈 수 있다. 켜려면 자동 광고 설정의 '페이지 제외'로 앱 화면을 뺀다.
- 두지 않을 곳 (AdSense 정책):
  - 로그인·가입 화면, 작업 진행 팝업처럼 운영자 콘텐츠가 없는 화면
  - 가사 편집칸 바로 옆과 악보 드라이브 — 가사와 악보는 저작권이 있는 내용이라 옆에 광고를 붙이면 안 된다

## 개인정보처리방침 고치기

- 연락처는 `CONTACT_EMAIL`(`apps/web/src/constants/site.ts`), 시행일은 `PrivacyPage.tsx`의 `EFFECTIVE_DATE`.
- 다음이 바뀌면 방침도 고친다: 받는 회원 정보, 쿠키, 서버 위치(AWS 시드니), Cloudflare, 이메일 발송(Resend — 업체·도메인의 발송 지역·메일에 담는 항목), 광고.
  - 메일은 비밀번호 초기화 안내에만 쓴다. Resend는 발송 지역과 상관없이 메일 기록을 미국에 30일 둔다. 지역(Region)은 메일을 내보내는 곳이라, 바꾸면 5번 표의 나라도 고친다.
- '서버 기록 최대 1년'은 journald 설정 `/etc/systemd/journald.conf.d/porr-retention.conf`(`MaxRetentionSec=1year`)으로 지킨다.

## 배포 뒤 확인

ads.txt — `200`, `content-type: text/plain`, 게시자 줄이 나와야 한다:

```bash
curl -sS -D - https://sccatempo.app/ads.txt
```

http로 열면 https로 넘어가야 한다 (`308 https://sccatempo.app/ads.txt`):

```bash
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' http://sccatempo.app/ads.txt
```

첫 화면 HTML에 AdSense 스크립트와 소개 글이 들어 있어야 한다 (자바스크립트 없이 받은 그대로):

```bash
curl -sS https://sccatempo.app/ | grep -oE 'adsbygoogle\.js\?client=ca-pub-4380367797710421|<title>[^<]*|송리더 지옥에서 해방돼'
```

개인정보처리방침에 AdSense 쿠키 고지가 들어 있어야 한다:

```bash
curl -sS https://sccatempo.app/privacy | grep -oE '<title>[^<]*|Google AdSense|adssettings\.google\.com' | sort -u
```

가이드는 `200`, 없는 주소는 `404`가 나와야 한다:

```bash
for p in /guide /guide/song-sequence /faq /about /sitemap.xml /no-such-page; do curl -sS -o /dev/null -w "$p %{http_code}\n" https://sccatempo.app$p; done
```

www는 루트로 (`301 https://sccatempo.app/`):

```bash
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' https://www.sccatempo.app/
```

porr은 공개 글을 루트로 보낸다 (`302 https://sccatempo.app/`, `301 https://sccatempo.app/guide`, 쿠키가 있으면 `302 https://porr.sccatempo.app/app`):

```bash
for p in / /guide; do curl -sS -o /dev/null -w "$p %{http_code} %{redirect_url}\n" https://porr.sccatempo.app$p; done
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' -H 'Cookie: session=x' https://porr.sccatempo.app/
```

porr도 같은 ads.txt를 준다:

```bash
curl -sS -D - https://porr.sccatempo.app/ads.txt
```

Cloudflare가 예전 응답을 캐시하고 있으면 Cloudflare → 캐싱 → 구성 → 캐시 제거에서 해당 주소를 지운다.

Cloudflare가 내보내는 내용을 조금 바꾼다 (2026-12-15 확인):

- robots.txt 앞에 AI 학습 크롤러(GPTBot, Google-Extended 등)를 막는 규칙을 붙인다 (Cloudflare 관리형 robots.txt). Googlebot과 AdSense 크롤러(Mediapartners-Google)는 막지 않는다.
- '이메일 주소 난독화'가 켜져 있어 HTML 속 이메일이 `[email protected]`로 바뀐다. 브라우저에서는 웹앱이 다시 그려 제대로 보인다.
