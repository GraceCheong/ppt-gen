import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CONTACT_EMAIL } from '../../constants/site'

/**
 * 로그인 없이 보는 페이지(소개·개인정보처리방침)의 머리글·바닥글.
 * 빌드할 때 HTML로 미리 그려 두므로(scripts/prerender.mjs) 브라우저 전용 API나 서버 요청을 쓰지 않는다.
 */
export function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-full shrink-0 flex-col bg-neutral-50 text-neutral-800">
      <header className="sticky top-0 z-10 border-b border-neutral-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-4 py-3">
          <Link to="/" className="flex items-center gap-2">
            <img src="/atempo.ico" alt="" className="h-8 w-8 rounded-lg object-contain shadow-sm" />
            <span className="text-lg font-bold tracking-tight text-neutral-900">PO,RR</span>
          </Link>
          <nav className="ml-auto flex items-center gap-1 text-sm">
            <Link to="/privacy" className="hidden rounded-lg px-3 py-1.5 text-neutral-600 hover:bg-neutral-100 sm:block">
              개인정보처리방침
            </Link>
            <Link
              to="/app"
              className="rounded-lg bg-primary-600 px-3.5 py-1.5 font-semibold text-white shadow-sm hover:bg-primary-700"
            >
              시작하기
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-neutral-200 bg-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-6 text-xs text-neutral-500">
          <span>© PO,RR</span>
          <Link to="/" className="hover:text-neutral-800">서비스 소개</Link>
          <Link to="/privacy" className="font-semibold text-neutral-700 hover:text-neutral-900">개인정보처리방침</Link>
          {CONTACT_EMAIL && (
            <a href={`mailto:${CONTACT_EMAIL}`} className="hover:text-neutral-800">문의 {CONTACT_EMAIL}</a>
          )}
        </div>
      </footer>
    </div>
  )
}
