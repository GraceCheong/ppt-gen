import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CONTACT_EMAIL } from '../../constants/site'

interface PublicLayoutProps {
  children: ReactNode
  /**
   * 첫 화면 — 스크롤 없는 한 화면. 머리글·바닥글은 배경 없이 두고 본문이 그 사이를 채워 내용을 가운데에 놓는다.
   * '시작하기'는 본문 가운데에 크게 있으므로 머리글에서 뺀다.
   */
  landing?: boolean
  /** 화면 전체 뒤에 까는 배경 (첫 화면의 `LandingBackdrop`) — 클릭을 막지 않고, 화면 밖으로 나간 부분은 잘린다 */
  backdrop?: ReactNode
}

/**
 * 로그인 없이 보는 페이지(소개·개인정보처리방침)의 머리글·바닥글.
 * 빌드할 때 HTML로 미리 그려 두므로(scripts/prerender.mjs) 브라우저 전용 API나 서버 요청을 쓰지 않는다.
 */
export function PublicLayout({ children, landing = false, backdrop }: PublicLayoutProps) {
  return (
    <div className={`flex min-h-full shrink-0 flex-col bg-neutral-50 text-neutral-800 ${backdrop ? 'relative isolate' : ''}`}>
      {backdrop && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
          {backdrop}
        </div>
      )}
      <header className={landing ? undefined : 'sticky top-0 z-10 border-b border-neutral-200 bg-white/95 backdrop-blur'}>
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-4 py-3">
          <Link to="/" className="flex items-center gap-2">
            <img src="/atempo.ico" alt="" className="h-8 w-8 rounded-lg object-contain shadow-sm" />
            <span className="text-lg font-bold tracking-tight text-neutral-900">PO,RR</span>
          </Link>
          <nav className="ml-auto flex items-center gap-1 text-sm">
            <Link to="/privacy" className="hidden rounded-lg px-3 py-1.5 text-neutral-600 hover:bg-neutral-100 sm:block">
              개인정보처리방침
            </Link>
            {!landing && (
              <Link
                to="/app"
                className="rounded-lg bg-primary-600 px-3.5 py-1.5 font-semibold text-white shadow-sm hover:bg-primary-700"
              >
                시작하기
              </Link>
            )}
          </nav>
        </div>
      </header>

      <main className={landing ? 'flex flex-1 flex-col' : 'flex-1'}>{children}</main>

      <footer className={landing ? undefined : 'border-t border-neutral-200 bg-white'}>
        <div
          className={`mx-auto flex max-w-4xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-4 text-xs text-neutral-500 ${landing ? 'justify-center' : ''}`}
        >
          <span>© PO,RR</span>
          {/* 휴대폰에서는 한 줄에 들어가게 뺀다 — 머리글의 로고가 같은 곳으로 간다 */}
          <Link to="/" className="hidden hover:text-neutral-800 sm:inline">서비스 소개</Link>
          <Link to="/privacy" className="font-semibold text-neutral-700 hover:text-neutral-900">개인정보처리방침</Link>
          {CONTACT_EMAIL && (
            <a href={`mailto:${CONTACT_EMAIL}`} className="hover:text-neutral-800">문의 {CONTACT_EMAIL}</a>
          )}
        </div>
      </footer>
    </div>
  )
}
