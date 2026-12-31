/**
 * 공개 페이지를 HTML로 미리 그린다 — `npm run build`가 SSR 번들로 빌드해 scripts/prerender.mjs에서 부른다.
 *
 * 웹앱은 브라우저에서 그리는 SPA라서 index.html에는 내용이 없다. 자바스크립트를 실행하지 않는 크롤러(검색·광고 심사)도
 * 소개·가이드·개인정보처리방침을 읽을 수 있게, 같은 컴포넌트를 HTML로 그려 둔다. 브라우저에서는 앱이 다시 그린다.
 */
import type { ReactElement } from 'react'
import { renderToString } from 'react-dom/server'
import { Route, Routes, StaticRouter } from 'react-router-dom'
import { LandingPage } from './pages/HomePage'
import { PrivacyPage } from './pages/PrivacyPage'
import { TermsPage } from './pages/TermsPage'
import { AboutPage } from './pages/AboutPage'
import { FaqPage } from './pages/FaqPage'
import { GuideListPage } from './pages/GuideListPage'
import { GuidePage } from './pages/GuidePage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ADSENSE_SCRIPT_URL, SITE_ORIGIN, hasAds } from './constants/site'
import { GUIDES } from './content/guides'

export interface PublicPage {
  /** 주소 */
  path: string
  /** dist 안에 쓸 파일 — 웹 서버(Caddy)가 이 주소에 이 파일을 준다 (deploy/Caddyfile) */
  file: string
  title: string
  description: string
  element: ReactElement
  /** 마지막으로 고친 날 (YYYY-MM-DD) — 사이트맵에 쓴다 */
  updated?: string
  /** 404.html — 대표 주소와 사이트맵에서 뺀다 */
  notFound?: boolean
}

export const PUBLIC_PAGES: PublicPage[] = [
  {
    path: '/',
    file: 'home.html',
    title: 'PO,RR — 예배 PPT와 송리스트 카드 만들기',
    description: '교회 찬양팀을 위한 예배 준비 도구. 셋리스트를 정하면 가사 슬라이드 예배 PPT와 송리스트 카드를 만들고, '
      + '곡 가사·악보·예배 기록을 함께 관리해요.',
    element: <LandingPage />,
  },
  {
    path: '/privacy',
    file: 'privacy/index.html',
    title: '개인정보처리방침 — PO,RR',
    description: 'PO,RR이 처리하는 개인정보 항목, 목적, 보유 기간, 쿠키와 Google AdSense 광고에 대한 안내',
    element: <PrivacyPage />,
  },
  {
    path: '/terms',
    file: 'terms/index.html',
    title: '이용약관 — PO,RR',
    description: 'PO,RR 가입, 계정, 올린 자료의 저작권, 금지하는 일, 탈퇴에 관한 약속',
    element: <TermsPage />,
  },
  {
    path: '/guide',
    file: 'guide/index.html',
    title: '예배 준비 가이드 — PO,RR',
    description: 'PO,RR 사용법, 셋리스트 짜기, 가사 슬라이드 만들기, 찬양팀 일정 정하기',
    element: <GuideListPage />,
  },
  ...GUIDES.map(guide => ({
    path: `/guide/${guide.slug}`,
    file: `guide/${guide.slug}/index.html`,
    title: `${guide.title} — PO,RR`,
    description: guide.description,
    // GuidePage는 주소에서 글을 찾는다
    element: <Routes><Route path="/guide/:slug" element={<GuidePage />} /></Routes>,
    updated: guide.updated,
  })),
  {
    path: '/faq',
    file: 'faq/index.html',
    title: '자주 묻는 질문 — PO,RR',
    description: '가입, Guest Mode, 템플릿, 글꼴, 저장 위치 등 PO,RR을 쓰면서 자주 묻는 질문과 답',
    element: <FaqPage />,
  },
  {
    path: '/about',
    file: 'about/index.html',
    title: '소개·문의 — PO,RR',
    description: 'PO,RR 소개와 문의 메일',
    element: <AboutPage />,
  },
  {
    path: '/404',
    file: '404.html',
    title: '페이지를 찾을 수 없어요 — PO,RR',
    description: '페이지를 찾을 수 없어요',
    element: <NotFoundPage />,
    notFound: true,
  },
]

/** 페이지마다 <head>에 넣을 태그 — porr에서도 같은 페이지가 열리므로 대표 주소를 루트 도메인으로 알린다 */
export function headTags(page: PublicPage): string {
  if (page.notFound) return '<meta name="robots" content="noindex" />'
  const canonical = `<link rel="canonical" href="${SITE_ORIGIN}${page.path}" />`
  if (!hasAds(page.path)) return canonical
  return `${canonical}\n    <script async src="${ADSENSE_SCRIPT_URL}" crossorigin="anonymous"></script>`
}

/** dist/sitemap.xml — public/robots.txt가 가리킨다 */
export function sitemap(): string {
  const urls = PUBLIC_PAGES.filter(page => !page.notFound).map(page =>
    `  <url><loc>${SITE_ORIGIN}${page.path}</loc>${page.updated ? `<lastmod>${page.updated}</lastmod>` : ''}</url>`)
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`
}

export function render(page: PublicPage): string {
  return renderToString(<StaticRouter location={page.path}>{page.element}</StaticRouter>)
}
