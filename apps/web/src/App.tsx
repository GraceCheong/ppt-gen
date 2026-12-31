import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { BrowserRouter, Routes, Route, Navigate, Outlet } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { Header } from './components/layout/Header'
import { AutoUpdate } from './components/layout/AutoUpdate'
import { AuthGate } from './components/auth/AuthGate'
import { EmailPromptModal } from './components/auth/EmailPromptModal'
import { useAuthStore } from './store/authStore'
import { ProjectStoreContext } from './store/projectStore'
import { AppPage } from './pages/AppPage'
import { HistoryPage } from './pages/HistoryPage'
import { AdminPage } from './pages/AdminPage'
import { MyPage } from './pages/MyPage'
import { HomePage } from './pages/HomePage'
import { PrivacyPage } from './pages/PrivacyPage'
import { TermsPage } from './pages/TermsPage'
import { AboutPage } from './pages/AboutPage'
import { FaqPage } from './pages/FaqPage'
import { GuideListPage } from './pages/GuideListPage'
import { GuidePage } from './pages/GuidePage'
import { NotFoundPage } from './pages/NotFoundPage'
import { StatsLayout } from './components/stats/StatsLayout'
import { appRedirectUrl, isUnknownPublicPath } from './constants/site'
import './index.css'

// react-force-graph-2d가 크므로 관계도 페이지는 lazy load (열일 랭킹·악보·싫어요도 처음 열 때 받는다)
const GraphPage = lazy(() => import('./pages/GraphPage').then(m => ({ default: m.GraphPage })))
const DrivePage = lazy(() => import('./pages/DrivePage').then(m => ({ default: m.DrivePage })))
const DislikePage = lazy(() => import('./pages/DislikePage').then(m => ({ default: m.DislikePage })))
const StaffStatsPage = lazy(() => import('./pages/StaffStatsPage').then(m => ({ default: m.StaffStatsPage })))
const YearReviewPage = lazy(() => import('./pages/YearReviewPage').then(m => ({ default: m.YearReviewPage })))

function PageLoading() {
  return <div className="flex-1 flex items-center justify-center h-full text-sm text-gray-400">로딩 중...</div>
}

/** 지금 계정의 화면 캐시와 작업 중인 셋리스트를 쓴다. 계정이 바뀌면 key가 달라져 화면을 처음부터 다시 그린다 */
function AccountProvider({ children }: { children: ReactNode }) {
  const queryClient = useAuthStore(s => s.queryClient)
  const projectStore = useAuthStore(s => s.projectStore)
  const accountSeq = useAuthStore(s => s.accountSeq)
  return (
    <QueryClientProvider key={accountSeq} client={queryClient}>
      <ProjectStoreContext.Provider value={projectStore}>{children}</ProjectStoreContext.Provider>
    </QueryClientProvider>
  )
}

function RootLayout() {
  const { mode, user } = useAuthStore()
  const [emailPromptDismissed, setEmailPromptDismissed] = useState(false)
  // 이메일은 비밀번호 찾기용 — 비밀번호가 없는 카카오 가입 계정에는 묻지 않는다
  const needsEmail = mode === 'user' && !!user && !user.email && user.has_password !== false && !emailPromptDismissed

  return (
    <div className="flex flex-col h-screen">
      <Header />
      <div className="flex-1 min-h-0 md:overflow-hidden overflow-y-auto">
        <Outlet />
      </div>
      {needsEmail && <EmailPromptModal onDismiss={() => setEmailPromptDismissed(true)} />}
    </div>
  )
}

function MyRoute() {
  const { mode } = useAuthStore()
  if (mode !== 'user') return <Navigate to="/app" replace />
  return <MyPage />
}

function AdminRoute() {
  const { mode, user } = useAuthStore()
  if (mode !== 'user' || !user?.is_admin) return <Navigate to="/app" replace />
  return <AdminPage />
}

/** 앱 화면은 로그인(또는 Guest Mode) 뒤에. 루트 도메인(sccatempo.app)에서 열면 앱 주소로 보낸다 */
function AppGate() {
  const unknown = isUnknownPublicPath(window.location)
  const redirectTo = unknown ? null : appRedirectUrl(window.location)
  useEffect(() => {
    if (redirectTo) window.location.replace(redirectTo)
  }, [redirectTo])
  if (unknown) return <NotFoundPage />
  if (redirectTo) return null
  return (
    <>
      <AutoUpdate />
      <AuthGate>
        <AccountProvider>
          <Outlet />
        </AccountProvider>
      </AuthGate>
    </>
  )
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* 로그인 없이 보는 공개 페이지 — 빌드 때 HTML로도 미리 그린다 (scripts/prerender.mjs) */}
        <Route path="/" element={<HomePage />} />
        <Route path="/guide" element={<GuideListPage />} />
        <Route path="/guide/:slug" element={<GuidePage />} />
        <Route path="/faq" element={<FaqPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route element={<AppGate />}>
          <Route element={<RootLayout />}>
            <Route path="/app" element={<AppPage />} />
            <Route path="/history" element={<HistoryPage />} />
            {/* 재미로 보는 통계 — 곡 관계도 / 열일 랭킹 / 연간 결산 탭 */}
            <Route path="/graph" element={<StatsLayout />}>
              <Route index element={<Suspense fallback={<PageLoading />}><GraphPage /></Suspense>} />
              <Route path="staff" element={<Suspense fallback={<PageLoading />}><StaffStatsPage /></Suspense>} />
              <Route path="year" element={<Suspense fallback={<PageLoading />}><YearReviewPage /></Suspense>} />
            </Route>
            <Route
              path="/drive"
              element={
                <Suspense fallback={<PageLoading />}>
                  <DrivePage />
                </Suspense>
              }
            />
            <Route
              path="/dislikes"
              element={
                <Suspense fallback={<PageLoading />}>
                  <DislikePage />
                </Suspense>
              }
            />
            <Route path="/me" element={<MyRoute />} />
            <Route path="/admin" element={<AdminRoute />} />
            <Route path="*" element={<Navigate to="/app" replace />} />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

export default App
