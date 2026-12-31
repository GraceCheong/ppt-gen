import { useEffect, type ReactNode } from 'react'
import { leavesAdPage } from '../lib/adScript'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { ArrowRight, CalendarDays, FileText, Image, Search } from 'lucide-react'
import { useAuthStore } from '../store/authStore'
import { PublicLayout } from '../components/layout/PublicLayout'
import { GuideCard } from '../components/public/GuideCard'
import { GUIDES } from '../content/guides'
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

const STEPS = [
  { title: '곡을 넣고', text: '제목으로 찾아 넣어요. 없는 곡은 직접 적어요.' },
  { title: '순서를 적으면', text: 'V1-C-V2-C처럼 부를 차례만 써요. 후렴 가사는 한 번만 넣어요.' },
  { title: 'PPT가 나와요', text: 'PowerPoint 파일이라 받아서 더 고쳐도 돼요.' },
]

const FEATURES = [
  { title: '담당자 일정', text: '이번 달 리더, 반주, 지원을 적어 두고 이미지로 뽑아 단톡방에 올려요.' },
  { title: '지난 셋리스트', text: '언제 무슨 곡을 불렀는지 남아요. 불러와서 다시 써도 돼요.' },
  { title: '악보', text: '올려 둔 악보를 제목이나 조로 찾아요. 가사 고치는 화면에서도 바로 열려요.' },
  { title: '우리 교회 템플릿', text: '쓰던 디자인을 템플릿으로 올리면 가사가 그 모양대로 들어가요.' },
]

/** 첫 화면에 보여 줄 글 */
const FEATURED_GUIDES = ['getting-started', 'readable-lyrics-slides', 'building-a-setlist', 'worship-checklist']

/** 결과물 예시 — 가사와 제목은 설명용으로 지은 것 (실제 찬양 가사는 저작권이 있어 공개 페이지에 쓰지 않는다) */
function SampleSlide({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <div className="relative flex aspect-video items-center justify-center rounded-lg bg-gradient-to-br from-primary-800 to-neutral-900 px-3 text-center font-semibold leading-relaxed text-white">
      <p className="text-[13px] sm:text-base">{children}</p>
      {title && <span className="absolute bottom-2 right-3 text-[10px] font-normal text-white/60">{title}</span>}
    </div>
  )
}

function SectionTitle({ children, sub }: { children: ReactNode; sub?: string }) {
  return (
    <>
      <h2 className="text-2xl font-bold tracking-tight text-neutral-900">{children}</h2>
      {sub && <p className="mt-2 text-neutral-600">{sub}</p>}
    </>
  )
}

const startButton = 'group inline-flex items-center gap-2 rounded-full bg-primary-600 px-9 py-3.5 text-base font-semibold text-white shadow-lg shadow-primary-600/25 transition-colors hover:bg-primary-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary-200'

/**
 * 서비스 소개 — 로그인하지 않은 사람과 검색·광고 심사 크롤러가 보는 첫 화면.
 * 첫 한 화면에는 제목과 '시작하기'만 짧게 두고, 아래로 내리면 쓰는 순서·결과물 예시·로그인하면 되는 것·가이드가 나온다.
 * 화면 높이가 낮으면(작은 휴대폰, 가로 화면) 기능 칩, 그다음 윗줄·안내 문구를 숨긴다.
 */
export function LandingPage() {
  return (
    <PublicLayout title="PO,RR — 예배 PPT와 송리스트 카드 만들기" landing backdrop={<LandingBackdrop />}>
      <section className="flex min-h-[calc(88dvh-4rem)] flex-col items-center justify-center px-4 py-8 text-center">
        <p className="text-sm font-semibold text-primary-600 [@media(max-height:480px)]:hidden">
          교회 찬양팀을 위한 예배 준비 도구
        </p>
        {/* 두 줄 그대로 — 글자 크기를 화면 너비에 맞춰 휴대폰에서도 줄이 중간에 끊기지 않게 */}
        <h1 className="mt-3 text-[clamp(1.05rem,5.6vw,3rem)] font-extrabold leading-tight tracking-tight text-neutral-900">
          <span className="block whitespace-nowrap">더 이상 날 괴롭히는 PPT 작업은 그만!</span>
          <span className="block whitespace-nowrap">송리더 지옥에서 해방돼~</span>
        </h1>
        <p className="mt-4 max-w-md text-[15px] leading-relaxed text-balance text-neutral-600 break-keep sm:text-base">
          부를 곡과 순서만 정하면 가사 슬라이드와 찬양 목록 카드가 완성돼요.
        </p>
        <Link to="/app" reloadDocument={leavesAdPage()} className={`${startButton} mt-8`}>
          시작하기
          <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
        </Link>
        <p className="mt-3 text-xs text-neutral-500 [@media(max-height:480px)]:hidden">
          가입하지 않아도 Guest Mode로 써 볼 수 있어요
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

      <div className="mx-auto max-w-4xl space-y-20 px-4 py-16 break-keep">
        <section>
          <SectionTitle>이렇게 써요</SectionTitle>
          <ol className="mt-6 grid gap-8 sm:grid-cols-3">
            {STEPS.map((step) => (
              <li key={step.title}>
                <h3 className="font-bold text-neutral-900">{step.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-neutral-600">{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section>
          <SectionTitle sub="V1-C라고 적으면 이렇게 세 장이 나와요. 배경과 글꼴은 템플릿마다 달라요.">받아 보면 이런 모양</SectionTitle>
          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            <SampleSlide>아침의 노래</SampleSlide>
            <SampleSlide title="아침의 노래">아침 햇살이 창에 들 때<br />고요히 두 손을 모읍니다</SampleSlide>
            <SampleSlide title="아침의 노래">오늘도 감사의 노래로<br />하루의 문을 엽니다</SampleSlide>
          </div>
          <p className="mt-3 text-sm text-neutral-500">예시로 지은 곡이에요.</p>
        </section>

        <section>
          <SectionTitle>로그인하면</SectionTitle>
          <ul className="mt-6 grid gap-x-10 gap-y-8 sm:grid-cols-2">
            {FEATURES.map(feature => (
              <li key={feature.title}>
                <h3 className="font-bold text-neutral-900">{feature.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-neutral-600">{feature.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <SectionTitle >읽을거리</SectionTitle>
          <ul className="mt-6 grid gap-4 sm:grid-cols-2">
            {GUIDES.filter(g => FEATURED_GUIDES.includes(g.slug)).map(g => <li key={g.slug}><GuideCard guide={g} /></li>)}
          </ul>
          <Link to="/guide" className="mt-6 inline-block font-semibold text-primary-600 underline underline-offset-4 hover:text-primary-700">
            전체 {GUIDES.length}편 보기
          </Link>
        </section>

        <section className="text-center">
          <SectionTitle >이번 주 곡으로 한번 만들어 보세요</SectionTitle>
          <Link to="/app" reloadDocument={leavesAdPage()} className={`${startButton} mt-6`}>
            시작하기
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </section>
      </div>
    </PublicLayout>
  )
}
