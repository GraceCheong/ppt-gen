import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuthStore } from '../../store/authStore'
import { checkIdAvailable, kakaoLoginUrl } from '../../api/auth'
import { useChurchChoice } from '../../hooks/useChurchChoice'
import { isPendingApproval } from '../../lib/pendingApproval'
import { ChurchPicker } from './ChurchPicker'
import { KakaoButton } from './KakaoButton'
import { PendingApprovalNotice } from './PendingApprovalNotice'
import { errorText } from '../../lib/errorText'

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

interface SignupFormProps {
  onSwitchToLogin: () => void
}

export function SignupForm({ onSwitchToLogin }: SignupFormProps) {
  const { signup, enterGuestMode, kakaoEnabled } = useAuthStore()
  const churchChoice = useChurchChoice()

  const [nickname, setNickname] = useState('')
  const [id, setId] = useState('')
  const [pw, setPw] = useState('')
  const [email, setEmail] = useState('')
  const [idStatus, setIdStatus] = useState<'idle' | 'checking' | 'ok' | 'taken' | 'invalid' | 'error'>('idle')
  const [checkedId, setCheckedId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  /** 새 교회 — 관리자 승인 신청을 받았다 (서버 403). 폼 대신 안내만 */
  const [applied, setApplied] = useState(false)

  async function handleCheckId() {
    const trimmed = id.trim()
    if (!trimmed) return
    setIdStatus('checking')
    try {
      const res = await checkIdAvailable(trimmed)
      setCheckedId(res.available === true ? trimmed : '')
      setIdStatus(res.available === true ? 'ok' : res.reason ? 'invalid' : 'taken')
    } catch {
      setCheckedId('')
      setIdStatus('error')
    }
  }

  function handleIdChange(v: string) {
    setId(v)
    setIdStatus('idle')
    setCheckedId('')
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (idStatus !== 'ok' || checkedId !== id.trim()) {
      setError('아이디 중복 확인을 해주세요.')
      return
    }
    const churchProblem = churchChoice.problem()
    if (churchProblem) {
      setError(churchProblem)
      return
    }
    if (!EMAIL_RE.test(email)) {
      setError('비밀번호 찾기를 위해 올바른 이메일 주소를 입력해주세요.')
      return
    }
    setLoading(true)
    setError(null)
    try {
      await signup({ ...churchChoice.payload, nickname: nickname.trim(), id: id.trim(), pw, email: email.trim() })
    } catch (err) {
      setLoading(false)
      if (isPendingApproval(err)) {
        setApplied(true)
        return
      }
      // '새 교회'에 이미 있는 교회 이름 — 교회 칸 아래 안내가 뜬다
      setError(churchChoice.handleError(err) ? null : errorText(err, '회원가입에 실패했습니다.'))
    }
  }

  const idHint =
    idStatus === 'ok' ? '사용 가능한 아이디입니다.' :
    idStatus === 'taken' ? '이미 사용 중인 아이디입니다.' :
    idStatus === 'invalid' ? '유효하지 않은 아이디입니다.' :
    idStatus === 'error' ? '아이디 확인 서버에 연결할 수 없습니다. 잠시 후 다시 시도해주세요.' : null

  const idHintColor =
    idStatus === 'ok' ? 'text-success-600 bg-success-50 border-success-100' :
    idStatus === 'error' ? 'text-warning-600 bg-warning-50 border-warning-100' :
    'text-danger-600 bg-danger-50 border-danger-100'

  const submitDisabled = loading || !churchChoice.filled || !nickname.trim() || !id.trim() || !pw || !EMAIL_RE.test(email) || idStatus !== 'ok' || checkedId !== id.trim()

  return (
    <div className="min-h-screen shrink-0 flex items-center justify-center bg-neutral-50 px-4 py-8">
      <div className="bg-white border border-neutral-200/80 rounded-2xl shadow-xl w-full max-w-sm px-8 py-10">
        <div className="flex flex-col items-center mb-8">
          <img src="/atempo.ico" className="w-12 h-12 object-contain rounded-xl mb-2.5 shadow-sm" alt="Logo" />
          <h1 className="text-2xl font-bold text-neutral-900 tracking-tight">회원가입</h1>
          <p className="text-xs text-neutral-400 mt-1">교회 계정을 만들어 예배 찬양 PPT를 관리하세요</p>
        </div>

        {applied ? (
          <PendingApprovalNotice onBack={onSwitchToLogin} backLabel="로그인으로 돌아가기" />
        ) : (
          <>
            {kakaoEnabled && (
              <div className="mb-6">
                <KakaoButton label="카카오로 가입하기" onClick={() => { window.location.href = kakaoLoginUrl() }} />
                <p className="text-[10px] text-neutral-400 mt-1.5 text-center">아이디·비밀번호 없이 카카오 계정으로 가입하고 로그인합니다.</p>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">

              <ChurchPicker choice={churchChoice} />

              <div>
                <label className="block text-xs font-semibold text-neutral-600 mb-1.5">닉네임 *</label>
                <input
                  type="text"
                  value={nickname}
                  onChange={e => setNickname(e.target.value)}
                  placeholder="예배 인도자 이름 또는 직분"
                  className="w-full border border-neutral-200 rounded-lg px-3 py-2 text-sm outline-none bg-neutral-50/50 hover:bg-neutral-50 focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all duration-200 placeholder:text-neutral-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-600 mb-1.5">아이디 *</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={id}
                    onChange={e => handleIdChange(e.target.value)}
                    placeholder="영문·숫자 (2~30자)"
                    className="flex-1 border border-neutral-200 rounded-lg px-3 py-2 text-sm outline-none bg-neutral-50/50 hover:bg-neutral-50 focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all duration-200 placeholder:text-neutral-400 min-w-0"
                  />
                  <button
                    type="button"
                    onClick={handleCheckId}
                    disabled={!id.trim() || idStatus === 'checking'}
                    className="shrink-0 text-xs font-medium border border-neutral-200 rounded-lg px-3 py-2 hover:bg-neutral-50 disabled:bg-neutral-100 disabled:text-neutral-400 transition-all duration-200 cursor-pointer"
                  >
                    {idStatus === 'checking' ? '확인 중' : '중복 확인'}
                  </button>
                </div>
                {idHint && (
                  <p className={`text-xs mt-1.5 px-2.5 py-1.5 border rounded-lg font-medium ${idHintColor}`}>{idHint}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-600 mb-1.5">이메일 *</label>
                <input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="example@email.com"
                  className="w-full border border-neutral-200 rounded-lg px-3 py-2 text-sm outline-none bg-neutral-50/50 hover:bg-neutral-50 focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all duration-200 placeholder:text-neutral-400"
                />
                <p className="text-[10px] text-neutral-400 mt-1">비밀번호를 잊었을 때 본인 확인 및 계정 복구 안내를 받는 데 사용돼요. 다른 용도로는 사용되지 않습니다.</p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-600 mb-1.5">비밀번호 * (8자 이상)</label>
                <input
                  type="password"
                  value={pw}
                  onChange={e => setPw(e.target.value)}
                  placeholder="비밀번호 입력"
                  className="w-full border border-neutral-200 rounded-lg px-3 py-2 text-sm outline-none bg-neutral-50/50 hover:bg-neutral-50 focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all duration-200 placeholder:text-neutral-400"
                />
              </div>

              {error && (
                <p className="text-xs text-danger-500 bg-danger-50 rounded-lg p-2.5 font-medium border border-danger-100">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitDisabled}
                className="w-full bg-primary-600 text-white rounded-lg py-2.5 text-sm font-semibold shadow-md shadow-primary-600/10 hover:bg-primary-700 hover:shadow-lg hover:shadow-primary-600/20 active:bg-primary-800 disabled:bg-neutral-100 disabled:text-neutral-400 disabled:shadow-none disabled:cursor-not-allowed transition-all duration-200 cursor-pointer"
              >
                {/* 새 교회는 관리자 승인 신청 (2026-12-28 기획/QA — 설명 줄 없이 버튼 이름으로) */}
                {churchChoice.mode === 'new' ? (loading ? '신청 중...' : '가입 신청') : loading ? '가입 중...' : '회원가입'}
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
              <button
                onClick={onSwitchToLogin}
                className="w-full border border-neutral-200 text-neutral-700 rounded-lg py-2 text-sm font-medium hover:bg-neutral-50 focus:bg-neutral-50 active:bg-neutral-100 transition-all duration-200 cursor-pointer"
              >
                로그인으로 돌아가기
              </button>
              <button
                onClick={enterGuestMode}
                className="w-full text-neutral-400 hover:text-neutral-600 text-xs font-medium py-1 transition-all duration-200 cursor-pointer hover:underline"
              >
                로그인 없이 Guest Mode로 시작
              </button>
            </div>
          </>
        )}

        <p className="text-center text-[10px] mt-4">
          <Link to="/terms" className="text-neutral-400 hover:text-neutral-600 underline">이용약관</Link>
          <span className="mx-1.5 text-neutral-300" aria-hidden="true">·</span>
          <Link to="/privacy" className="text-neutral-400 hover:text-neutral-600 underline">개인정보처리방침</Link>
        </p>
      </div>
    </div>
  )
}
