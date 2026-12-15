/**
 * 공개 페이지를 HTML로 미리 그린다 — `npm run build`가 SSR 번들로 빌드해 scripts/prerender.mjs에서 부른다.
 *
 * 웹앱은 브라우저에서 그리는 SPA라서 index.html에는 내용이 없다. 자바스크립트를 실행하지 않는 크롤러(검색·광고 심사)도
 * 소개와 개인정보처리방침을 읽을 수 있게, 같은 컴포넌트를 HTML로 그려 둔다. 브라우저에서는 앱이 다시 그린다.
 */
import type { ReactElement } from 'react'
import { renderToString } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'
import { LandingPage } from './pages/HomePage'
import { PrivacyPage } from './pages/PrivacyPage'

export interface PublicPage {
  /** 주소 */
  path: string
  /** dist 안에 쓸 파일 — 웹 서버(Caddy)가 이 주소에 이 파일을 준다 (deploy/Caddyfile) */
  file: string
  title: string
  description: string
  element: ReactElement
}

export const PUBLIC_PAGES: PublicPage[] = [
  {
    path: '/',
    file: 'home.html',
    title: 'PO,RR — 예배 PPT와 송리스트 카드 만들기',
    description: '교회 찬양팀을 위한 예배 준비 도구. 셋리스트를 정하면 가사 슬라이드 예배 PPT와 송리스트 카드를 만들고, '
      + '곡 가사·악보·예배 기록을 함께 관리합니다.',
    element: <LandingPage />,
  },
  {
    path: '/privacy',
    file: 'privacy/index.html',
    title: '개인정보처리방침 — PO,RR',
    description: 'PO,RR이 처리하는 개인정보 항목, 목적, 보유 기간, 쿠키와 Google AdSense 광고에 대한 안내',
    element: <PrivacyPage />,
  },
]

export function render(page: PublicPage): string {
  return renderToString(<StaticRouter location={page.path}>{page.element}</StaticRouter>)
}
