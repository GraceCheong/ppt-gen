import { useEffect, type ReactNode } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { ArrowRight, CalendarDays, FileText, Image, Search } from 'lucide-react'
import { useAuthStore } from '../store/authStore'
import { PublicLayout } from '../components/layout/PublicLayout'
import { LandingBackdrop } from '../components/layout/LandingBackdrop'

/** 첫 화면(/) — 로그인했거나 Guest Mode면 앱으로, 아니면 서비스 소개 */
export function HomePage() {
  const { mode, checkSession } = useAuthStore()
  const location = useLocation()

  useEffect(() => {
    if (mode === 'loading') checkSession()
  }, [mode, checkSession])

  // 카카오 로그인이 끝나지 못하고 돌아왔을 때(/?kakao=...) — 로그인 화면에서 알린다
  if (new URLSearchParams(location.search).has('kakao')) {
    return <Navigate to={{ pathname: '/app', search: location.search }} replace />
  }
  if (mode === 'user' || mode === 'guest') return <Navigate to="/app" replace />
  // 로그인을 확인하는 동안에도 소개를 보여 준다 — 빌드 때 미리 그린 HTML(home.html)과 같은 화면
  return <LandingPage />
}

const HIGHLIGHTS: { icon: ReactNode; label: string }[] = [
  { icon: <FileText className="h-3.5 w-3.5" />, label: '예배 PPT' },
  { icon: <Image className="h-3.5 w-3.5" />, label: '송리스트 카드' },
  { icon: <Search className="h-3.5 w-3.5" />, label: '가사·악보 검색' },
  { icon: <CalendarDays className="h-3.5 w-3.5" />, label: '예배 캘린더' },
]

/**
 * 서비스 소개 — 로그인하지 않은 사람과 검색·광고 심사 크롤러가 보는 첫 화면.
 * 스크롤 없이 한 화면에 들어가게 짧게 두고, '시작하기'는 화면 가운데에 둔다.
 * 화면 높이가 낮으면(작은 휴대폰, 가로 화면) 기능 칩, 그다음 윗줄·안내 문구를 숨긴다.
 */
export function LandingPage() {
  return (
    <PublicLayout landing backdrop={<LandingBackdrop />}>
      <section className="flex flex-1 flex-col items-center justify-center px-4 py-8 text-center">
        <p className="text-sm font-semibold text-primary-600 [@media(max-height:480px)]:hidden">
          교회 찬양팀을 위한 예배 준비 도구
        </p>
        <h1 className="mt-3 text-2xl font-extrabold leading-tight tracking-tight text-neutral-900 sm:text-4xl md:text-5xl">
          예배 PPT와 송리스트 카드를<br />몇 분 만에 만드세요
        </h1>
        <p className="mt-4 max-w-md text-[15px] leading-relaxed text-neutral-600 sm:text-base">
          부를 곡과 순서만 정하면 가사 슬라이드와 찬양 목록 카드가 완성됩니다.
        </p>
        <Link
          to="/app"
          className="group mt-8 inline-flex items-center gap-2 rounded-full bg-primary-600 px-9 py-3.5 text-base font-semibold text-white shadow-lg shadow-primary-600/25 transition-colors hover:bg-primary-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary-200"
        >
          시작하기
          <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
        </Link>
        <p className="mt-3 text-xs text-neutral-500 [@media(max-height:480px)]:hidden">
          가입하지 않아도 Guest Mode로 써 볼 수 있습니다
        </p>
        <ul className="mt-8 flex max-w-xs flex-wrap justify-center gap-2 sm:max-w-none [@media(max-height:620px)]:hidden">
          {HIGHLIGHTS.map(item => (
            <li
              key={item.label}
              className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white/80 px-3 py-1 text-xs font-medium text-neutral-600"
            >
              <span className="text-primary-500">{item.icon}</span>
              {item.label}
            </li>
          ))}
        </ul>
      </section>
    </PublicLayout>
  )
}
