import { useEffect, type ReactNode } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { CalendarDays, FileText, Image, Music, Network, Search } from 'lucide-react'
import { useAuthStore } from '../store/authStore'
import { PublicLayout } from '../components/layout/PublicLayout'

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

const FEATURES: { icon: ReactNode; title: string; body: string }[] = [
  {
    icon: <FileText className="h-5 w-5" />,
    title: '예배 PPT 자동 생성',
    body: '셋리스트의 곡마다 가사와 진행 순서(예: V1 C V2 C B C)를 정하면, 고른 템플릿에 맞춰 가사 슬라이드를 만듭니다. '
      + '슬라이드 한 장에 넣을 줄 수와 한 줄의 글자 수를 정해 화면에 맞게 나눕니다.',
  },
  {
    icon: <Image className="h-5 w-5" />,
    title: '송리스트 카드',
    body: '그 주에 부를 곡 목록을 디자인 템플릿에 맞춘 이미지 카드로 만듭니다. 곡 수에 맞춰 줄바꿈과 글자 크기를 '
      + '알아서 고르므로, 만든 카드를 단체 대화방이나 SNS에 바로 올릴 수 있습니다.',
  },
  {
    icon: <Search className="h-5 w-5" />,
    title: '곡 검색과 가사',
    body: '곡 제목이나 주제 태그(감사, 은혜, 성탄 등)로 곡을 찾아 셋리스트에 넣습니다. 띄어쓰기가 달라도 같은 곡으로 '
      + '찾고, 가사가 없는 곡은 음원 서비스의 가사를 찾아 채운 뒤 직접 고칠 수 있습니다.',
  },
  {
    icon: <Music className="h-5 w-5" />,
    title: '악보 드라이브',
    body: '회원들이 올린 악보를 한곳에 모아 두고 곡 이름, 조성, 태그로 찾습니다. 미리 보기로 확인하고 바로 내려받을 수 있습니다.',
  },
  {
    icon: <CalendarDays className="h-5 w-5" />,
    title: '예배 캘린더',
    body: '주마다 부른 곡과 인도자·반주자·기도자를 달력에 기록합니다. 언제 어떤 곡을 불렀는지 한눈에 보고, '
      + '지난 셋리스트를 다시 불러올 수 있습니다.',
  },
  {
    icon: <Network className="h-5 w-5" />,
    title: '워십 그래프',
    body: '같은 주에 함께 부른 곡끼리 선으로 이은 그래프입니다. 자주 부른 곡은 크게, 최근에 부른 곡은 진한 색으로 '
      + '보여 주어 다음 셋리스트를 고를 때 참고할 수 있습니다.',
  },
]

const STEPS: { title: string; body: string }[] = [
  {
    title: '가입하고 교회 고르기',
    body: '교회를 고르고 닉네임과 아이디로 가입하거나 카카오 계정으로 가입합니다. 같은 교회 회원끼리 예배 기록을 '
      + '함께 씁니다. 가입하지 않고 Guest Mode로 PPT만 만들어 볼 수도 있습니다.',
  },
  {
    title: '셋리스트 만들기',
    body: "'노래 검색해 추가'에서 곡 제목이나 태그로 곡을 찾아 넣고, 끌어서 순서를 바꿉니다.",
  },
  {
    title: '가사와 진행 순서 확인',
    body: '곡마다 가사를 확인하고 고친 뒤, 부를 순서대로 파트(V1, C, B 등)를 적습니다.',
  },
  {
    title: '내려받기',
    body: "템플릿을 고르고 'PPT 생성' 또는 '송리스트 카드 이미지 생성'을 누르면 파일이 만들어집니다.",
  },
]

const FAQ: { q: string; a: string }[] = [
  {
    q: 'Guest Mode와 회원은 무엇이 다른가요?',
    a: 'Guest Mode에서도 셋리스트를 만들고 PPT와 송리스트 카드를 만들 수 있습니다. 다만 교회 데이터와 연동되지 '
      + '않아서 예배 캘린더와 악보 드라이브는 회원만 쓸 수 있습니다.',
  },
  {
    q: '우리 교회 PPT 디자인을 쓸 수 있나요?',
    a: '쓰고 있는 PowerPoint 파일(.pptx)을 템플릿으로 올리면, 그 디자인 위에 가사 슬라이드를 만듭니다.',
  },
  {
    q: '내 정보는 어떻게 관리되나요?',
    a: '가입할 때 받는 정보와 보관 기간, 광고 쿠키에 대한 내용은 개인정보처리방침에 정리해 두었습니다.',
  },
]

/** 서비스 소개 — 로그인하지 않은 사람과 검색·광고 심사 크롤러가 보는 첫 화면 */
export function LandingPage() {
  return (
    <PublicLayout>
      <section className="border-b border-neutral-200 bg-white">
        <div className="mx-auto max-w-4xl px-4 py-14 sm:py-20">
          <p className="text-sm font-semibold text-primary-600">교회 찬양팀을 위한 예배 준비 도구</p>
          <h1 className="mt-3 text-3xl font-bold leading-tight tracking-tight text-neutral-900 sm:text-4xl">
            예배 PPT와 송리스트 카드를<br />몇 분 만에 만드세요
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-neutral-600">
            PO,RR은 부를 곡을 고르고 순서를 정하면 가사 슬라이드로 된 예배 PPT와 그 주의 찬양 목록 카드를 만들어 주는
            웹 서비스입니다. 곡 가사와 악보는 한곳에, 예배 기록은 교회별로 모아 두고 찬양팀이 함께 씁니다.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              to="/app"
              className="rounded-lg bg-primary-600 px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-primary-600/10 hover:bg-primary-700"
            >
              PO,RR 시작하기
            </Link>
            <a
              href="#features"
              className="rounded-lg border border-neutral-200 bg-white px-5 py-2.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
            >
              기능 살펴보기
            </a>
          </div>
        </div>
      </section>

      <section id="features" className="mx-auto max-w-4xl scroll-mt-16 px-4 py-14">
        <h2 className="text-2xl font-bold tracking-tight text-neutral-900">PO,RR로 할 수 있는 일</h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {FEATURES.map(feature => (
            <article key={feature.title} className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-50 text-primary-600">
                  {feature.icon}
                </span>
                <h3 className="text-base font-semibold text-neutral-900">{feature.title}</h3>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-neutral-600">{feature.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y border-neutral-200 bg-white">
        <div className="mx-auto max-w-4xl px-4 py-14">
          <h2 className="text-2xl font-bold tracking-tight text-neutral-900">사용 방법</h2>
          <ol className="mt-6 space-y-5">
            {STEPS.map((step, i) => (
              <li key={step.title} className="flex gap-4">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-600 text-sm font-bold text-white">
                  {i + 1}
                </span>
                <div>
                  <h3 className="font-semibold text-neutral-900">{step.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-neutral-600">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto max-w-4xl px-4 py-14">
        <h2 className="text-2xl font-bold tracking-tight text-neutral-900">자주 묻는 질문</h2>
        <dl className="mt-6 space-y-5">
          {FAQ.map(item => (
            <div key={item.q}>
              <dt className="font-semibold text-neutral-900">{item.q}</dt>
              <dd className="mt-1 text-sm leading-relaxed text-neutral-600">
                {item.a}
                {item.q.startsWith('내 정보') && (
                  <> <Link to="/privacy" className="font-medium text-primary-600 underline">개인정보처리방침 보기</Link></>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </PublicLayout>
  )
}
