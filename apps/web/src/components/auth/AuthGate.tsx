import { useEffect, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuthStore } from '../../store/authStore'
import { LoginForm } from './LoginForm'
import { SignupForm } from './SignupForm'
import { KakaoSignupForm } from './KakaoSignupForm'

type AuthScreen = 'login' | 'signup'

/** 카카오 가입 화면 — 연동된 회원이 없는 카카오 계정으로 로그인하면 서버가 여기로 보낸다 */
const KAKAO_SIGNUP_PATH = '/signup/kakao'

interface AuthGateProps {
  children: ReactNode
}

export function AuthGate({ children }: AuthGateProps) {
  const { mode, checkSession } = useAuthStore()
  const [screen, setScreen] = useState<AuthScreen>('login')
  const location = useLocation()
  const navigate = useNavigate()

  useEffect(() => {
    checkSession()
  }, [checkSession])

  if (mode === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-gray-400">
        불러오는 중...
      </div>
    )
  }

  // 로그인됐거나 게스트 선택 완료 → 앱 표시
  if (mode === 'user' || mode === 'guest') {
    return <>{children}</>
  }

  // mode === 'unauthenticated' → 로그인/회원가입/Guest 선택 화면
  if (location.pathname === KAKAO_SIGNUP_PATH) {
    return <KakaoSignupForm onCancel={() => { setScreen('login'); navigate('/', { replace: true }) }} />
  }
  if (screen === 'signup') {
    return <SignupForm onSwitchToLogin={() => setScreen('login')} />
  }
  const nextPath = location.pathname === '/' ? '/app' : location.pathname
  return (
    <LoginForm
      onSwitchToSignup={() => setScreen('signup')}
      nextPath={nextPath}
      kakaoNotice={new URLSearchParams(location.search).get('kakao')}
    />
  )
}
