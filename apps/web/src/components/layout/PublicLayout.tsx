import { useEffect, type ReactNode } from 'react'
import { leavesAdPage } from '../../lib/adScript'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { CONTACT_EMAIL, isAppHost } from '../../constants/site'

interface PublicLayoutProps {
  children: ReactNode
  /** 브라우저 탭 이름 — prerender.tsx의 title과 같게 */
  title?: string
  /** 첫 화면 — 머리글을 배경 위에 투명하게 둔다. '시작하기'는 본문 가운데에 크게 있으므로 머리글에서 뺀다 */
  landing?: boolean
  /** 첫 한 화면 뒤에 까는 배경 (첫 화면의 `LandingBackdrop`) — 클릭을 막지 않고, 아래로 갈수록 흐려진다 */
  backdrop?: ReactNode
}

const NAV = [
  { to: '/guide', label: '가이드' },
  { to: '/faq', label: '자주 묻는 질문' },
  { to: '/about', label: '소개·문의' },
]

/**
 * 로그인 없이 보는 페이지(소개·가이드·개인정보처리방침 등)의 머리글·바닥글.
 * 빌드할 때 HTML로 미리 그려 두므로(scripts/prerender.mjs) 그리는 동안 브라우저 전용 API나 서버 요청을 쓰지 않는다.
 */
export function PublicLayout({ children, title, landing = false, backdrop }: PublicLayoutProps) {
  const { pathname } = useLocation()
  // 글에서 다른 글로 넘어가면 맨 위부터 보여 준다
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  // 새로고침 없이 옮겨 다녀도 탭 이름이 맞게 — 처음 연 페이지는 미리 그린 HTML의 <title>과 같다
  useEffect(() => {
    if (!title) return
    document.title = title
    return () => { document.title = 'PO,RR' }
  }, [title])

  return (
    <div className={`flex min-h-full shrink-0 flex-col bg-neutral-50 text-neutral-800 ${backdrop ? 'relative isolate' : ''}`}>
      {backdrop && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-dvh overflow-hidden [mask-image:linear-gradient(#000_75%,transparent)]">
          {backdrop}
        </div>
      )}
      <header className={landing ? undefined : 'sticky top-0 z-10 border-b border-neutral-200 bg-white/95 backdrop-blur'}>
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
          <Link to="/" reloadDocument={isAppHost()} className="flex items-center gap-2">
            <img src="/atempo.ico" alt="" className="h-8 w-8 rounded-lg object-contain shadow-sm" />
            <span className="text-lg font-bold tracking-tight text-neutral-900">PO,RR</span>
          </Link>
          {/* 휴대폰에서는 메뉴가 둘째 줄로 내려간다 */}
          <nav aria-label="메뉴" className="order-last -mx-2 flex w-full text-sm sm:order-none sm:mx-0 sm:ml-auto sm:w-auto">
            {NAV.map(item => (
              <NavLink
                key={item.to}
                to={item.to}
                reloadDocument={isAppHost()}
                className={({ isActive }) => `rounded-lg px-2 py-1.5 hover:text-neutral-900 sm:px-3 ${isActive ? 'font-semibold text-primary-700' : 'text-neutral-600'}`}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          {!landing && (
            <Link
              to="/app"
              reloadDocument={leavesAdPage()}
              className="ml-auto rounded-lg bg-primary-600 px-3.5 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-primary-700 sm:ml-0"
            >
              시작하기
            </Link>
          )}
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-neutral-200 bg-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-5 text-xs text-neutral-500">
          <span>© PO,RR</span>
          <Link to="/" reloadDocument={isAppHost()} className="hover:text-neutral-800">첫 화면</Link>
          {NAV.map(item => <Link key={item.to} to={item.to} reloadDocument={isAppHost()} className="hover:text-neutral-800">{item.label}</Link>)}
          <Link to="/terms" className="hover:text-neutral-800">이용약관</Link>
          <Link to="/privacy" className="font-semibold text-neutral-700 hover:text-neutral-900">개인정보처리방침</Link>
          {CONTACT_EMAIL && (
            <a href={`mailto:${CONTACT_EMAIL}`} className="hover:text-neutral-800">문의 {CONTACT_EMAIL}</a>
          )}
        </div>
      </footer>
    </div>
  )
}
