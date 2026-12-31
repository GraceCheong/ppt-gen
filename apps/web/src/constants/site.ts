/**
 * 사이트 주소와 광고 설정 (docs/AdSense.md).
 *
 * - 앱 화면(로그인·셋리스트·캘린더 등)은 porr.sccatempo.app 한 곳에서만 연다.
 * - 루트 도메인 sccatempo.app은 AdSense에 등록하는 사이트다. 공개 페이지(소개·가이드·개인정보처리방침 등)와
 *   ads.txt만 보여 주고, 앱 화면을 열면 앱 주소로 보낸다 — 로그인 쿠키가 앱 주소 한 곳에만 생기게.
 */

export const APP_ORIGIN = 'https://porr.sccatempo.app'

/** 공개 페이지의 대표 주소 — canonical 태그와 사이트맵에 쓴다 (porr에서 공개 글을 열면 웹 서버가 여기로 보낸다) */
export const SITE_ORIGIN = 'https://sccatempo.app'

/** 공개 페이지만 보여 주는 주소 (www는 웹 서버가 루트로 보낸다) */
const PUBLIC_ONLY_HOSTS = new Set(['sccatempo.app', 'www.sccatempo.app'])

/** AdSense 게시자 ID — index.html의 메타 태그, public/ads.txt와 같은 값 */
export const ADSENSE_CLIENT = 'ca-pub-4380367797710421'

export const ADSENSE_SCRIPT_URL = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`

/** 작업 화면 아래 광고 단위 ID — AdSense 승인 뒤에 넣는다. 비어 있으면 칸도 광고 스크립트도 없다 */
export const APP_AD_SLOT: string = ''

/** 광고 코드를 넣는 공개 글 페이지인지 — 빌드 때 그 HTML에만 넣는다. 개인정보처리방침·404·앱 화면에는 없다 */
export function hasAds(path: string): boolean {
  return path === '/' || path === '/faq' || path === '/about' || path === '/guide' || path.startsWith('/guide/')
}

/** 개인정보 보호책임자 연락처 — 개인정보처리방침과 공개 페이지 바닥글에 나온다 */
export const CONTACT_EMAIL = 'ddoa@kakao.com'

/** 앱 화면의 첫 경로 — deploy/Caddyfile의 `@unknown`과 같게 둔다. 루트 도메인에서 이 밖의 주소는 없는 페이지(404)다 */
const APP_PATHS = new Set(['app', 'history', 'graph', 'drive', 'dislikes', 'me', 'admin', 'signup'])

/** 루트 도메인에서 앱도 공개 페이지도 아닌 주소를 열었는지 (공개 페이지는 라우터가 먼저 받는다) */
export function isUnknownPublicPath(location: Pick<Location, 'hostname' | 'pathname'>): boolean {
  return PUBLIC_ONLY_HOSTS.has(location.hostname) && !APP_PATHS.has(location.pathname.split('/')[1])
}

/** 앱 주소에서 열었는지 — 공개 글로 가는 링크는 새로 열어야 웹 서버가 sccatempo.app으로 보낸다 */
export function isAppHost(): boolean {
  return typeof location !== 'undefined' && location.hostname === new URL(APP_ORIGIN).hostname
}

/** 루트 도메인에서 앱 화면을 열었으면 보낼 앱 주소, 아니면 null */
export function appRedirectUrl(location: Pick<Location, 'hostname' | 'pathname' | 'search' | 'hash'>): string | null {
  if (!PUBLIC_ONLY_HOSTS.has(location.hostname)) return null
  return `${APP_ORIGIN}${location.pathname}${location.search}${location.hash}`
}
