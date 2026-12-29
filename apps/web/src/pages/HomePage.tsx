import { useEffect, type ReactNode } from 'react'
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
  { title: '부를 곡을 고릅니다', text: '제목이나 태그로 찾아 넣고, 끌어서 순서를 바꿉니다. 검색에 없는 곡은 직접 적습니다.' },
  { title: '진행 순서를 적습니다', text: 'V1-C-V2-C처럼 부를 차례만 적으면 됩니다. 후렴을 세 번 불러도 가사는 한 번만 씁니다.' },
  { title: '파일을 받습니다', text: '템플릿을 고르고 버튼을 누르면 .pptx 파일이 나옵니다. PowerPoint에서 바로 고칠 수 있습니다.' },
]

const FEATURES = [
  { title: '빠진 가사를 미리 찾습니다', text: '진행 순서에는 있는데 가사가 없는 파트를 색으로 보여 줍니다. 예배 중에 빈 슬라이드가 나오는 일을 막습니다.' },
  { title: '우리 교회 디자인을 씁니다', text: '쓰던 PowerPoint 템플릿을 올리면 그 배경과 글꼴로 가사 슬라이드를 만듭니다.' },
  { title: '담당자를 한눈에 봅니다', text: '리더, 반주, 지원 담당자를 한 달씩 적고, 일정표를 이미지로 만들어 대화방에 올립니다.' },
  { title: '지난 셋리스트를 다시 씁니다', text: '언제 무슨 곡을 불렀는지 남습니다. 지난 예배의 목록을 불러와 조금만 고쳐 쓸 수 있습니다.' },
  { title: '악보를 조별로 찾습니다', text: 'PDF와 이미지 악보를 올려 두고 제목, 태그, 조로 찾습니다.' },
  { title: '함께 부른 곡을 돌아봅니다', text: '자주 이어 부른 곡과 한 해 동안 많이 부른 곡을 그림과 순위로 보여 줍니다.' },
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
 * 첫 한 화면에는 제목과 '시작하기'만 짧게 두고, 아래로 내리면 만드는 순서·결과물 예시·기능·가이드가 나온다.
 * 화면 높이가 낮으면(작은 휴대폰, 가로 화면) 기능 칩, 그다음 윗줄·안내 문구를 숨긴다.
 */
export function LandingPage() {
  return (
    <PublicLayout title="PO,RR — 예배 PPT와 송리스트 카드 만들기" landing backdrop={<LandingBackdrop />}>
      <section className="flex min-h-[calc(88dvh-4rem)] flex-col items-center justify-center px-4 py-8 text-center">
        <p className="text-sm font-semibold text-primary-600 [@media(max-height:480px)]:hidden">
          교회 찬양팀을 위한 예배 준비 도구
        </p>
        <h1 className="mt-3 text-2xl font-extrabold leading-tight tracking-tight text-neutral-900 sm:text-4xl md:text-5xl">
          예배 PPT와 송리스트 카드를<br />몇 분 만에 만드세요
        </h1>
        <p className="mt-4 max-w-md text-[15px] leading-relaxed text-balance text-neutral-600 break-keep sm:text-base">
          부를 곡과 순서만 정하면 가사 슬라이드와 찬양 목록 카드가 완성됩니다.
        </p>
        <Link to="/app" className={`${startButton} mt-8`}>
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

      <div className="mx-auto max-w-4xl space-y-20 px-4 py-16 break-keep">
        <section>
          <SectionTitle>만드는 순서</SectionTitle>
          <ol className="mt-6 grid gap-8 sm:grid-cols-3">
            {STEPS.map((step, i) => (
              <li key={step.title}>
                <h3 className="font-bold text-neutral-900">{i + 1}. {step.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-neutral-600">{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section>
          <SectionTitle sub="진행 순서를 V1-C로 적었을 때 나오는 슬라이드의 모습입니다. 디자인은 고른 템플릿을 따릅니다.">이런 슬라이드가 나옵니다</SectionTitle>
          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            <SampleSlide>아침의 노래</SampleSlide>
            <SampleSlide title="아침의 노래">아침 햇살이 창에 들 때<br />고요히 두 손을 모읍니다</SampleSlide>
            <SampleSlide title="아침의 노래">오늘도 감사의 노래로<br />하루의 문을 엽니다</SampleSlide>
          </div>
          <p className="mt-3 text-sm text-neutral-500">곡 제목과 가사는 설명을 위해 지은 예시입니다.</p>
        </section>

        <section>
          <SectionTitle>매주 하는 준비를 덜어 줍니다</SectionTitle>
          <ul className="mt-6 grid gap-x-10 gap-y-8 sm:grid-cols-2">
            {FEATURES.map(feature => (
              <li key={feature.title}>
                <h3 className="font-bold text-neutral-900">{feature.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-neutral-600">{feature.text}</p>
              </li>
            ))}
          </ul>
          <p className="mt-8 text-sm text-neutral-500">캘린더, 악보, 템플릿 올리기는 로그인한 뒤에 쓸 수 있습니다.</p>
        </section>

        <section>
          <SectionTitle sub="사용법과 함께, 어느 찬양팀에나 도움이 될 글을 모았습니다.">예배 준비 가이드</SectionTitle>
          <ul className="mt-6 grid gap-4 sm:grid-cols-2">
            {GUIDES.filter(g => FEATURED_GUIDES.includes(g.slug)).map(g => <li key={g.slug}><GuideCard guide={g} /></li>)}
          </ul>
          <Link to="/guide" className="mt-6 inline-block font-semibold text-primary-600 underline underline-offset-4 hover:text-primary-700">
            가이드 {GUIDES.length}편 모두 보기
          </Link>
        </section>

        <section className="text-center">
          <SectionTitle sub="이번 주 부를 곡 하나만 넣어 봐도 어떤 도구인지 알 수 있습니다.">한 곡으로 먼저 해 보세요</SectionTitle>
          <Link to="/app" className={`${startButton} mt-6`}>
            시작하기
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </section>
      </div>
    </PublicLayout>
  )
}
