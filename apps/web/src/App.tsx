import { lazy, Suspense, useEffect, useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate, Outlet } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Header } from './components/layout/Header'
import { AuthGate } from './components/auth/AuthGate'
import { EmailPromptModal } from './components/auth/EmailPromptModal'
import { useAuthStore } from './store/authStore'
import { AppPage } from './pages/AppPage'
import { HistoryPage } from './pages/HistoryPage'
import { AdminPage } from './pages/AdminPage'
import { MyPage } from './pages/MyPage'
import { HomePage } from './pages/HomePage'
import { PrivacyPage } from './pages/PrivacyPage'
import { appRedirectUrl } from './constants/site'
import './index.css'

// react-force-graph-2d가 크므로 관계도 페이지는 lazy load
const GraphPage = lazy(() => import('./pages/GraphPage').then(m => ({ default: m.GraphPage })))
const DrivePage = lazy(() => import('./pages/DrivePage').then(m => ({ default: m.DrivePage })))
const DislikePage = lazy(() => import('./pages/DislikePage').then(m => ({ default: m.DislikePage })))

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30_000 } },
})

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
  const redirectTo = appRedirectUrl(window.location)
  useEffect(() => {
    if (redirectTo) window.location.replace(redirectTo)
  }, [redirectTo])
  if (redirectTo) return null
  return (
    <AuthGate>
      <Outlet />
    </AuthGate>
  )
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          {/* 로그인 없이 보는 공개 페이지 — 빌드 때 HTML로도 미리 그린다 (scripts/prerender.mjs) */}
          <Route path="/" element={<HomePage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route element={<AppGate />}>
            <Route element={<RootLayout />}>
              <Route path="/app" element={<AppPage />} />
              <Route path="/history" element={<HistoryPage />} />
              <Route
                path="/graph"
                element={
                  <Suspense fallback={
                    <div className="flex-1 flex items-center justify-center h-full text-sm text-gray-400">
                      로딩 중...
                    </div>
                  }>
                    <GraphPage />
                  </Suspense>
                }
              />
              <Route
                path="/drive"
                element={
                  <Suspense fallback={<div className="flex-1 flex items-center justify-center h-full text-sm text-gray-400">로딩 중...</div>}>
                    <DrivePage />
                  </Suspense>
                }
              />
              <Route
                path="/dislikes"
                element={
                  <Suspense fallback={<div className="flex-1 flex items-center justify-center h-full text-sm text-gray-400">로딩 중...</div>}>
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
    </QueryClientProvider>
  )
}

export default App
