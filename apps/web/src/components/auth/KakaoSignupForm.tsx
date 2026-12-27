import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuthStore } from '../../store/authStore'
import { fetchKakaoSignup, kakaoLoginUrl } from '../../api/auth'
import { useChurchChoice } from '../../hooks/useChurchChoice'
import { ChurchPicker } from './ChurchPicker'
import { KakaoButton } from './KakaoButton'

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message.replace(/^\[\d+\]\s*/, '') : fallback
}

interface KakaoSignupFormProps {
  /** 로그인 화면으로 */
  onCancel: () => void
}

/** 카카오로 가입 (/signup/kakao) — 연동된 회원이 없는 카카오 계정으로 로그인하면 서버가 여기로 보낸다.
 *  교회·닉네임만 받는다: 아이디는 서버가 만들고, 비밀번호 없이 카카오로 로그인한다. */
export function KakaoSignupForm({ onCancel }: KakaoSignupFormProps) {
  const { kakaoSignup } = useAuthStore()
  const churchChoice = useChurchChoice()
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing'>('loading')
  const [kakaoNickname, setKakaoNickname] = useState('')
  const [nickname, setNickname] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    fetchKakaoSignup()
      .then(info => {
        setKakaoNickname(info.nickname)
        setNickname(info.nickname)
        setStatus('ready')
      })
      .catch(() => setStatus('missing'))
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!churchChoice.value) {
      setError(churchChoice.mode === 'select' ? '교회를 고르세요.' : '교회명을 입력하세요.')
      return
    }
    if (churchChoice.needsCode && !churchChoice.inviteCode.trim()) {
      setError('교회 멤버에게 받은 초대 코드를 입력해 주세요.')
      return
    }
    if (!nickname.trim()) {
      setError('닉네임을 입력하세요.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      // 가입되면 로그인 상태가 되고, 앱이 /app으로 넘어간다
      await kakaoSignup({ church: churchChoice.value, nickname: nickname.trim(), invite_code: churchChoice.inviteCode })
    } catch (err) {
      setError(errorText(err, '가입에 실패했습니다.'))
      setSaving(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-neutral-50 px-4 py-8">
      <div className="bg-white border border-neutral-200/80 rounded-2xl shadow-xl w-full max-w-sm px-8 py-10">
        <div className="flex flex-col items-center mb-8">
          <img src="/atempo.ico" className="w-12 h-12 object-contain rounded-xl mb-2.5 shadow-sm" alt="Logo" />
          <h1 className="text-2xl font-bold text-neutral-900 tracking-tight">카카오로 가입</h1>
          <p className="text-xs text-neutral-400 mt-1 text-center">
            {kakaoNickname ? `카카오 계정 '${kakaoNickname}'(으)로 PO,RR 계정을 만듭니다` : '카카오 계정으로 PO,RR 계정을 만듭니다'}
          </p>
        </div>

        {status === 'loading' && <p className="text-center text-sm text-neutral-400 py-6">불러오는 중...</p>}

        {status === 'missing' && (
          <div className="space-y-3">
            <p className="text-xs text-warning-600 bg-warning-50 rounded-lg p-2.5 font-medium border border-warning-100">
              카카오 가입 정보가 없거나 만료되었습니다. 카카오로 다시 시작해 주세요.
            </p>
            <KakaoButton label="카카오로 다시 시작" onClick={() => { window.location.href = kakaoLoginUrl() }} />
            <button
              type="button"
              onClick={onCancel}
              className="w-full border border-neutral-200 text-neutral-700 rounded-lg py-2 text-sm font-medium hover:bg-neutral-50 transition-all duration-200 cursor-pointer"
            >
              로그인 화면으로
            </button>
          </div>
        )}

        {status === 'ready' && (
          <>
            <form onSubmit={handleSubmit} className="space-y-4">
              <ChurchPicker choice={churchChoice} />

              <div>
                <label className="block text-xs font-semibold text-neutral-600 mb-1.5">닉네임 *</label>
                <input
                  type="text"
                  value={nickname}
                  onChange={e => setNickname(e.target.value)}
                  maxLength={50}
                  placeholder="예배 인도자 이름 또는 직분"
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
                disabled={saving || !churchChoice.value || !nickname.trim()}
                className="w-full bg-primary-600 text-white rounded-lg py-2.5 text-sm font-semibold shadow-md shadow-primary-600/10 hover:bg-primary-700 hover:shadow-lg hover:shadow-primary-600/20 active:bg-primary-800 disabled:bg-neutral-100 disabled:text-neutral-400 disabled:shadow-none disabled:cursor-not-allowed transition-all duration-200 cursor-pointer"
              >
                {saving ? '가입 중...' : '가입하기'}
              </button>
            </form>

            <p className="text-[10px] text-neutral-400 mt-5 leading-relaxed">
              이미 PO,RR 아이디가 있다면 가입하지 말고, 아이디로 로그인한 뒤 <b className="text-neutral-500">내 정보</b>에서
              카카오 계정을 연동하세요. 그러면 기존 계정에 카카오로 로그인할 수 있습니다.
            </p>
            <button
              type="button"
              onClick={onCancel}
              className="w-full mt-3 border border-neutral-200 text-neutral-700 rounded-lg py-2 text-sm font-medium hover:bg-neutral-50 transition-all duration-200 cursor-pointer"
            >
              아이디로 로그인하기
            </button>
          </>
        )}
        <p className="text-center text-[10px] mt-4">
          <Link to="/privacy" className="text-neutral-400 hover:text-neutral-600 underline">개인정보처리방침</Link>
        </p>
      </div>
    </div>
  )
}
