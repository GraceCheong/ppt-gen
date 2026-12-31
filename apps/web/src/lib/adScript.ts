import { ADSENSE_SCRIPT_URL } from '../constants/site'

/** 광고 스크립트를 한 번만 넣는다 (공개 글 페이지는 빌드 때 HTML에 이미 있다) */
export function loadAdScript(doc: Document): void {
  if (hasAdScript(doc)) return
  const script = doc.createElement('script')
  script.async = true
  script.crossOrigin = 'anonymous'
  script.src = ADSENSE_SCRIPT_URL
  doc.head.appendChild(script)
}

export function hasAdScript(doc: Document): boolean {
  return !!doc.querySelector('script[src*="adsbygoogle.js"]')
}

/** 광고 스크립트가 있는 공개 페이지에서 앱으로 갈 때는 새로 연다 — 로그인·작업 화면에 스크립트가 따라가지 않게 */
export function leavesAdPage(): boolean {
  return typeof document !== 'undefined' && hasAdScript(document)
}
