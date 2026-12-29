import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuthStore } from '../../store/authStore'
import { kakaoLoginUrl } from '../../api/auth'
import { PENDING_APPROVAL, isPendingApproval } from '../../lib/pendingApproval'
import { ForgotPasswordModal } from './ForgotPasswordModal'
import { KakaoButton } from './KakaoButton'
import { errorText } from '../../lib/errorText'

/** 카카오 로그인이 끝나지 못하고 돌아왔을 때 (/?kakao=...) */
const KAKAO_NOTICES: Record<string, string> = {
  expired: '카카오 로그인 시간이 지났습니다. 다시 시도해 주세요.',
  cancelled: '카카오 로그인을 취소했습니다.',
  error: '카카오 로그인에 실패했습니다. 잠시 후 다시 시도해 주세요.',
  disabled: '카카오 로그인이 아직 설정되지 않았습니다.',
  // 새 교회 가입 신청이 관리자 승인을 기다린다 (서버가 카카오 로그인 뒤 /?kakao=pending으로 보낸다)
  pending: PENDING_APPROVAL,
}

/** 승인 대기 안내 — 오류가 아니라 파란 안내 상자 (가입 화면의 신청 완료 안내와 같은 색) */
const INFO_BOX = 'text-primary-700 bg-primary-50 border-primary-100'
const WARNING_BOX = 'text-warning-600 bg-warning-50 border-warning-100'

interface LoginFormProps {
  onSwitchToSignup: () => void
  /** 카카오 로그인 뒤 돌아갈 화면 */
  nextPath: string
  /** 카카오 로그인 결과 (?kakao=) */
  kakaoNotice: string | null
}

export function LoginForm({ onSwitchToSignup, nextPath, kakaoNotice }: LoginFormProps) {
  const { login, enterGuestMode, kakaoEnabled } = useAuthStore()
  const [id, setId] = useState('')
  const [pw, setPw] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  /** 아이디·비밀번호는 맞는데 새 교회 신청이 승인을 기다린다 (서버 403) */
  const [pending, setPending] = useState(false)
  const [showForgotPassword, setShowForgotPassword] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!id.trim() || !pw) return
    setLoading(true)
    setError(null)
    setPending(false)
    try {
      await login(id.trim(), pw)
    } catch (err) {
      if (isPendingApproval(err)) setPending(true)
      // '[401] '처럼 앞에 붙은 상태 번호는 떼고 보여 준다 (가입 화면과 같게)
      else setError(errorText(err, '로그인에 실패했습니다.'))
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-neutral-50 px-4">
      <div className="bg-white border border-neutral-200/80 rounded-2xl shadow-xl w-full max-w-sm px-8 py-10 transition-all duration-300">
        <div className="flex flex-col items-center mb-8">
          <img src="/atempo.ico" className="w-12 h-12 object-contain rounded-xl mb-2.5 shadow-sm" alt="Logo" />
          <h1 className="text-2xl font-bold text-neutral-900 tracking-tight">PO,RR</h1>
          <p className="text-xs text-neutral-400 mt-1">예배 PPT 자동 생성 플랫폼</p>
        </div>

        {kakaoNotice && KAKAO_NOTICES[kakaoNotice] && (
          <p role="status" className={`mb-4 text-xs rounded-lg p-2.5 font-medium border ${kakaoNotice === 'pending' ? INFO_BOX : WARNING_BOX}`}>
            {KAKAO_NOTICES[kakaoNotice]}
          </p>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-neutral-600 mb-1.5">아이디</label>
            <input
              type="text"
              autoFocus
              value={id}
              onChange={e => setId(e.target.value)}
              placeholder="아이디 입력"
              className="w-full border border-neutral-200 rounded-lg px-3 py-2 text-sm outline-none bg-neutral-50/50 hover:bg-neutral-50 focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all duration-200 placeholder:text-neutral-400"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-neutral-600 mb-1.5">비밀번호</label>
            <input
              type="password"
              value={pw}
              onChange={e => setPw(e.target.value)}
              placeholder="비밀번호 입력"
              className="w-full border border-neutral-200 rounded-lg px-3 py-2 text-sm outline-none bg-neutral-50/50 hover:bg-neutral-50 focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all duration-200 placeholder:text-neutral-400"
            />
            <button
              type="button"
              onClick={() => setShowForgotPassword(true)}
              className="text-[10px] text-primary-500 hover:text-primary-700 mt-1.5 underline cursor-pointer"
            >
              비밀번호를 잊으셨나요?
            </button>
          </div>

          {pending && (
            <p role="status" className={`text-xs rounded-lg p-2.5 font-medium border ${INFO_BOX}`}>{PENDING_APPROVAL}</p>
          )}

          {error && (
            <p className="text-xs text-danger-500 bg-danger-50 rounded-lg p-2.5 font-medium border border-danger-100">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading || !id.trim() || !pw}
            className="w-full bg-primary-600 text-white rounded-lg py-2.5 text-sm font-semibold shadow-md shadow-primary-600/10 hover:bg-primary-700 hover:shadow-lg hover:shadow-primary-600/20 active:bg-primary-800 disabled:bg-neutral-100 disabled:text-neutral-400 disabled:shadow-none disabled:cursor-not-allowed transition-all duration-200 cursor-pointer"
          >
            {loading ? '로그인 중...' : '로그인'}
          </button>
        </form>

        <div className="relative my-6">
          <div className="absolute inset-0 flex items-center" aria-hidden="true">
            <div className="w-full border-t border-neutral-200"></div>
          </div>
          <div className="relative flex justify-center text-xs font-medium uppercase">
            <span className="bg-white px-2.5 text-neutral-400">또는</span>
          </div>
        </div>

        <div className="space-y-3">
          {kakaoEnabled && (
            <KakaoButton label="카카오 로그인" onClick={() => { window.location.href = kakaoLoginUrl(nextPath) }} />
          )}
          <button
            onClick={onSwitchToSignup}
            className="w-full border border-neutral-200 text-neutral-700 rounded-lg py-2 text-sm font-medium hover:bg-neutral-50 focus:bg-neutral-50 active:bg-neutral-100 transition-all duration-200 cursor-pointer"
          >
            회원가입하기
          </button>
          <button
            onClick={enterGuestMode}
            className="w-full border border-neutral-200 text-neutral-700 rounded-lg py-2 text-sm font-medium hover:bg-neutral-50 focus:bg-neutral-50 active:bg-neutral-100 transition-all duration-200 cursor-pointer"
          >
            로그인 없이 Guest Mode로 시작
          </button>
        </div>

        <p className="text-center text-[10px] text-neutral-400 mt-5">
          로그인 없이 Guest Mode 를 사용하면 교회 데이터와 연동이 불가합니다.
        </p>

        <p className="text-center text-[10px] mt-4">
          <Link to="/privacy" className="text-neutral-400 hover:text-neutral-600 underline">개인정보처리방침</Link>
        </p>
      </div>

      {showForgotPassword && <ForgotPasswordModal onClose={() => setShowForgotPassword(false)} />}
    </div>
  )
}

