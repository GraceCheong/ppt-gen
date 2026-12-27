import { useEffect, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AtSign, Building2, CircleCheck, KeyRound, Link2Off, LogIn, Ticket, User, UserCog } from 'lucide-react'
import { useAuthStore } from '../store/authStore'
import { fetchChurchInvite, rotateChurchInvite, startKakaoLink, unlinkKakao } from '../api/auth'
import { ChangePasswordModal } from '../components/auth/ChangePasswordModal'
import { KakaoButton } from '../components/auth/KakaoButton'

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

/** 카카오 연동을 마치고 돌아왔을 때 (/me?kakao=...) */
const KAKAO_RESULTS: Record<string, { ok: boolean; text: string }> = {
  linked: { ok: true, text: '카카오 계정을 연동했습니다. 이제 카카오로 로그인할 수 있습니다.' },
  taken: { ok: false, text: '이 카카오 계정은 이미 다른 회원과 연동되어 있습니다.' },
  already: { ok: false, text: '이미 다른 카카오 계정이 연동되어 있습니다. 연동을 해제한 뒤 다시 시도해 주세요.' },
  cancelled: { ok: false, text: '카카오 연동을 취소했습니다.' },
  expired: { ok: false, text: '연동 시간이 지났습니다. 다시 시도해 주세요.' },
  error: { ok: false, text: '카카오 연동에 실패했습니다. 잠시 후 다시 시도해 주세요.' },
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message.replace(/^\[\d+\]\s*/, '') : fallback
}

function Row({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 px-4 py-3.5">
      <span className="mt-0.5 text-neutral-400">{icon}</span>
      <span className="w-16 shrink-0 pt-0.5 text-xs font-semibold text-neutral-500">{label}</span>
      <div className="min-w-0 flex-1 text-sm text-neutral-800">{children}</div>
    </div>
  )
}

const SMALL_BUTTON = 'rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-semibold text-neutral-600 hover:bg-neutral-50 disabled:opacity-50 cursor-pointer'

/** 우리 교회 초대 코드 — 같은 교회 사람이 가입할 때 입력한다 (보기 · 복사 · 새로 만들기) */
function InviteCodeRow() {
  const [code, setCode] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    fetchChurchInvite()
      .then(r => setCode(r.invite_code))
      .catch(err => setError(errorText(err, '초대 코드를 불러오지 못했습니다.')))
  }, [])

  async function handleCopy() {
    if (!code) return
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('복사하지 못했습니다. 코드를 직접 옮겨 적어 주세요.')
    }
  }

  async function handleRotate() {
    if (!window.confirm('새 초대 코드를 만들까요? 예전 코드로는 더 가입할 수 없습니다. 이미 가입한 사람은 그대로입니다.')) return
    setBusy(true)
    setError(null)
    try {
      setCode((await rotateChurchInvite()).invite_code)
    } catch (err) {
      setError(errorText(err, '새 코드를 만들지 못했습니다.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Row icon={<Ticket className="h-4 w-4" />} label="초대 코드">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[13px] tracking-wider">{code ?? '…'}</span>
        <button type="button" onClick={handleCopy} disabled={!code} className={SMALL_BUTTON}>
          {copied ? '복사됨' : '복사'}
        </button>
        <button type="button" onClick={handleRotate} disabled={busy || !code} className={SMALL_BUTTON}>
          새 코드
        </button>
      </div>
      <p className="mt-1 text-[11px] text-neutral-400">같은 교회 사람이 가입할 때 입력해요. 코드를 아는 사람은 누구나 우리 교회로 가입할 수 있으니, 함께 섬기는 분에게만 알려 주세요.</p>
      {error && <p className="mt-1 text-[11px] text-danger-600">{error}</p>}
    </Row>
  )
}

/** 내 정보 (/me) — 계정 정보(교회 초대 코드 포함), 비밀번호, 카카오 연동 */
export function MyPage() {
  const { user, kakaoEnabled, refreshUser, updateEmail } = useAuthStore()
  const [searchParams, setSearchParams] = useSearchParams()
  const [kakaoResult] = useState(() => KAKAO_RESULTS[searchParams.get('kakao') ?? ''] ?? null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(kakaoResult)
  const [busy, setBusy] = useState(false)
  const [showChangePassword, setShowChangePassword] = useState(false)
  const [editingEmail, setEditingEmail] = useState(false)
  const [email, setEmail] = useState('')
  const [emailError, setEmailError] = useState<string | null>(null)

  useEffect(() => {
    // 연동 상태를 새로 받는다 (아이디로 로그인한 직후에는 화면에 없는 정보)
    void refreshUser()
    // 결과 메시지는 한 번만 — 주소의 ?kakao= 는 지운다
    if (searchParams.has('kakao')) {
      setSearchParams(params => { params.delete('kakao'); return params }, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!user) return null
  const hasPassword = user.has_password !== false
  const linked = !!user.kakao_linked

  async function handleLink() {
    setBusy(true)
    setMessage(null)
    try {
      window.location.href = await startKakaoLink()
    } catch (err) {
      setMessage({ ok: false, text: errorText(err, '카카오 연동을 시작하지 못했습니다.') })
      setBusy(false)
    }
  }

  async function handleUnlink() {
    if (!window.confirm('카카오 계정 연동을 해제할까요? 해제하면 카카오로 로그인할 수 없습니다.')) return
    setBusy(true)
    setMessage(null)
    try {
      await unlinkKakao()
      await refreshUser()
      setMessage({ ok: true, text: '카카오 계정 연동을 해제했습니다.' })
    } catch (err) {
      setMessage({ ok: false, text: errorText(err, '연동을 해제하지 못했습니다.') })
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveEmail(e: React.FormEvent) {
    e.preventDefault()
    if (!EMAIL_RE.test(email.trim())) {
      setEmailError('올바른 이메일 주소를 입력해주세요.')
      return
    }
    setBusy(true)
    setEmailError(null)
    try {
      await updateEmail(email.trim())
      setEditingEmail(false)
    } catch (err) {
      setEmailError(errorText(err, '이메일을 저장하지 못했습니다.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="h-full overflow-y-auto bg-neutral-50 px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-2xl">
        <div className="mb-6">
          <div className="mb-2 flex items-center gap-2 text-primary-600">
            <UserCog className="h-5 w-5" />
            <span className="text-xs font-bold uppercase tracking-widest">My</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-neutral-900">내 정보</h1>
          <p className="mt-1 text-sm text-neutral-500">계정 정보와 로그인 방법을 확인하고 바꿀 수 있습니다.</p>
        </div>

        {message && (
          <p className={`mb-4 rounded-lg border px-3 py-2 text-sm ${message.ok
            ? 'border-success-100 bg-success-50 text-success-600'
            : 'border-danger-100 bg-danger-50 text-danger-600'}`}
          >
            {message.text}
          </p>
        )}

        <section className="mb-5 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
          <h2 className="border-b border-neutral-100 px-4 py-3 text-sm font-bold text-neutral-800">계정</h2>
          <div className="divide-y divide-neutral-100">
            <Row icon={<Building2 className="h-4 w-4" />} label="교회">{user.church}</Row>
            <InviteCodeRow />
            <Row icon={<User className="h-4 w-4" />} label="닉네임">{user.nickname}</Row>
            <Row icon={<LogIn className="h-4 w-4" />} label="아이디">
              <span className="font-mono text-[13px]">{user.id}</span>
              {user.is_admin && <span className="ml-2 rounded bg-primary-50 px-1.5 py-0.5 text-[10px] font-semibold text-primary-600">관리자</span>}
            </Row>
            <Row icon={<AtSign className="h-4 w-4" />} label="이메일">
              {editingEmail ? (
                <form onSubmit={handleSaveEmail} className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="email"
                      autoFocus
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                      placeholder="example@email.com"
                      className="min-w-0 flex-1 rounded-lg border border-neutral-200 bg-neutral-50/50 px-3 py-1.5 text-xs outline-none transition-all focus:border-primary-500 focus:bg-white focus:ring-2 focus:ring-primary-100"
                    />
                    <button type="submit" disabled={busy} className="rounded-lg bg-primary-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-700 disabled:opacity-50 cursor-pointer">저장</button>
                    <button type="button" onClick={() => { setEditingEmail(false); setEmailError(null) }} className="rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:bg-neutral-50 cursor-pointer">취소</button>
                  </div>
                  {emailError && <p className="text-xs text-danger-600">{emailError}</p>}
                </form>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className={user.email ? '' : 'text-neutral-400'}>{user.email || '미등록'}</span>
                  <button
                    type="button"
                    onClick={() => { setEmail(user.email ?? ''); setEditingEmail(true) }}
                    className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-semibold text-neutral-600 hover:bg-neutral-50 cursor-pointer"
                  >
                    {user.email ? '변경' : '등록'}
                  </button>
                </div>
              )}
            </Row>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
          <h2 className="border-b border-neutral-100 px-4 py-3 text-sm font-bold text-neutral-800">로그인 방법</h2>
          <div className="divide-y divide-neutral-100">
            <Row icon={<KeyRound className="h-4 w-4" />} label="비밀번호">
              {hasPassword ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>아이디·비밀번호로 로그인할 수 있습니다.</span>
                  <button
                    type="button"
                    onClick={() => setShowChangePassword(true)}
                    className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-semibold text-neutral-600 hover:bg-neutral-50 cursor-pointer"
                  >
                    비밀번호 변경
                  </button>
                </div>
              ) : (
                <span className="text-neutral-500">카카오로 가입한 계정이라 비밀번호가 없습니다. 카카오로 로그인합니다.</span>
              )}
            </Row>

            <Row
              icon={<span className="inline-flex h-4 w-4 items-center justify-center rounded bg-[#FEE500] text-[9px] font-black text-black/85">K</span>}
              label="카카오"
            >
              {linked ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5">
                      <CircleCheck className="h-4 w-4 text-success-600" />
                      연동됨{user.kakao_nickname ? ` · ${user.kakao_nickname}` : ''}
                    </span>
                    {hasPassword && (
                      <button
                        type="button"
                        onClick={() => void handleUnlink()}
                        disabled={busy}
                        className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-semibold text-neutral-600 hover:border-danger-200 hover:bg-danger-50 hover:text-danger-600 disabled:opacity-50 cursor-pointer"
                      >
                        <Link2Off className="h-3.5 w-3.5" />
                        연동 해제
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-neutral-400">
                    {user.login_method === 'kakao'
                      ? '지금 카카오로 로그인했습니다. 앱을 열 때마다 로그인이 30일씩 연장됩니다.'
                      : '로그인 화면의 카카오 로그인 버튼으로 이 계정에 로그인할 수 있습니다.'}
                    {!hasPassword && ' 카카오로 가입한 계정은 연동을 해제할 수 없습니다.'}
                  </p>
                </div>
              ) : kakaoEnabled ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-neutral-500">연동 안 됨</span>
                    <KakaoButton compact label="카카오 계정 연동" onClick={() => void handleLink()} disabled={busy} />
                  </div>
                  <p className="text-xs text-neutral-400">연동하면 아이디·비밀번호 없이 카카오로 로그인하고, 로그인이 유지됩니다.</p>
                </div>
              ) : (
                <span className="text-neutral-400">카카오 로그인이 아직 설정되지 않았습니다.</span>
              )}
            </Row>
          </div>
        </section>
      </div>

      {showChangePassword && <ChangePasswordModal onClose={() => setShowChangePassword(false)} />}
    </main>
  )
}
