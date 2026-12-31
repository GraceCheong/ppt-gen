import { useCallback, useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Church, Clipboard, KeyRound, RefreshCw, Search, ShieldCheck, Trash2, Users } from 'lucide-react'
import {
  adminDeleteUser, adminResetPassword, approveChurchRequest, decideDriveRequest, fetchAdminUsers, rejectChurchRequest,
  type AdminUserInfo, type ChurchRequestInfo, type DriveRequestInfo,
} from '../api/auth'
import { errorText } from '../lib/errorText'
import { churchRequestsQuery, driveRequestsQuery } from '../lib/churchRequests'

/** 신청 시각 — '12. 28. 오후 10:15' (이 기기 시간대) */
function requestTime(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

const joinedDate = (user: AdminUserInfo) => (user.created_at ? new Date(user.created_at).toLocaleDateString('ko-KR') : '-')

const ACTION = 'inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-2.5 py-1.5 text-xs font-semibold text-neutral-600 disabled:opacity-50'

export function AdminPage() {
  const queryClient = useQueryClient()
  const [users, setUsers] = useState<AdminUserInfo[]>([])
  /** 승인을 기다리는 새 교회 가입 신청 (2026-12-28 — 새 교회는 관리자가 승인해야 생긴다) */
  const [requests, setRequests] = useState<ChurchRequestInfo[]>([])
  const [driveRequests, setDriveRequests] = useState<DriveRequestInfo[]>([])
  const [decidingId, setDecidingId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [resettingId, setResettingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [temporaryPassword, setTemporaryPassword] = useState<{ userId: string; value: string } | null>(null)
  const [copied, setCopied] = useState(false)

  const loadUsers = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [userList, requestList, driveList] = await Promise.all([
        fetchAdminUsers(),
        // 머리글의 신청 수와 같은 캐시에 새로 받는다 — 승인·거절 뒤 그 숫자도 바로 바뀐다
        queryClient.fetchQuery({ ...churchRequestsQuery(true), staleTime: 0 }),
        queryClient.fetchQuery({ ...driveRequestsQuery(true), staleTime: 0 }),
      ])
      setUsers(userList)
      setRequests(requestList)
      setDriveRequests(driveList)
    } catch (err) {
      setError(errorText(err, '회원 목록을 불러오지 못했습니다.'))
    } finally {
      setLoading(false)
    }
  }, [queryClient])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadUsers()
  }, [loadUsers])

  async function handleReset(user: AdminUserInfo) {
    if (!window.confirm(`${user.nickname}님의 비밀번호를 초기화할까요?`)) return
    setResettingId(user.id)
    setTemporaryPassword(null)
    setError(null)
    try {
      const result = await adminResetPassword(user.id)
      if (result.tempPassword) setTemporaryPassword({ userId: user.id, value: result.tempPassword })
    } catch (err) {
      setError(errorText(err, '비밀번호 초기화에 실패했습니다.'))
    } finally {
      setResettingId(null)
    }
  }

  async function handleDelete(user: AdminUserInfo) {
    const isLastMember = users.filter(u => u.church === user.church).length === 1
    const question = [
      `${user.nickname} (${user.id}) · ${user.church}`,
      ...(isLastMember ? ['이 교회의 마지막 회원입니다.'] : []),
      '이 회원을 삭제할까요? 되돌릴 수 없습니다.',
    ].join('\n')
    if (!window.confirm(question)) return
    setDeletingId(user.id)
    setError(null)
    try {
      await adminDeleteUser(user.id)
      setUsers(list => list.filter(u => u.id !== user.id))
      setTemporaryPassword(shown => (shown?.userId === user.id ? null : shown))
    } catch (err) {
      setError(errorText(err, '회원을 삭제하지 못했습니다.'))
    } finally {
      setDeletingId(null)
    }
  }

  async function handleDecide(req: ChurchRequestInfo, approve: boolean) {
    const question = approve
      ? `'${req.church}' 교회를 만들고 ${req.nickname}님의 가입을 승인할까요?`
      : `${req.nickname}님의 '${req.church}' 가입 신청을 거절할까요? 신청 정보는 지워집니다.`
    if (!window.confirm(question)) return
    setDecidingId(req.id)
    setError(null)
    try {
      if (approve) await approveChurchRequest(req.id)
      else await rejectChurchRequest(req.id)
      await loadUsers()
    } catch (err) {
      setError(errorText(err, '신청을 처리하지 못했습니다.'))
    } finally {
      setDecidingId(null)
    }
  }

  async function handleDrive(req: DriveRequestInfo, approve: boolean) {
    if (!window.confirm(`'${req.church}' 교회의 악보 드라이브 신청을 ${approve ? '승인' : '거절'}할까요?`)) return
    setDecidingId(req.church)
    setError(null)
    try {
      await decideDriveRequest(req, approve)
      await loadUsers()
    } catch (err) {
      setError(errorText(err, '신청을 처리하지 못했습니다.'))
    } finally {
      setDecidingId(null)
    }
  }

  async function copyPassword() {
    if (!temporaryPassword) return
    await navigator.clipboard.writeText(temporaryPassword.value)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  const normalizedQuery = query.trim().toLowerCase()
  const filteredUsers = users.filter(user =>
    !normalizedQuery || [user.id, user.nickname, user.church].some(value => value.toLowerCase().includes(normalizedQuery)),
  )

  const renderActions = (user: AdminUserInfo) => (
    <>
      <button type="button" onClick={() => void handleReset(user)} disabled={resettingId === user.id} className={`${ACTION} hover:border-primary-200 hover:bg-primary-50 hover:text-primary-700`}>
        <KeyRound className="h-3.5 w-3.5" />{resettingId === user.id ? '처리 중' : '비밀번호 초기화'}
      </button>
      {user.can_delete && (
        <button type="button" onClick={() => void handleDelete(user)} disabled={deletingId !== null} className={`${ACTION} hover:border-danger-200 hover:bg-danger-50 hover:text-danger-600`}>
          <Trash2 className="h-3.5 w-3.5" />{deletingId === user.id ? '처리 중' : '삭제'}
        </button>
      )}
    </>
  )

  return (
    <main className="h-full overflow-y-auto bg-neutral-50 px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="mb-2 flex items-center gap-2 text-primary-600">
              <ShieldCheck className="h-5 w-5" />
              <span className="text-xs font-bold uppercase tracking-widest">Admin</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-neutral-900">회원 관리</h1>
            <p className="mt-1 text-sm text-neutral-500">가입 회원을 확인하고 비밀번호를 초기화할 수 있습니다.</p>
          </div>
          <button
            type="button"
            onClick={() => void loadUsers()}
            disabled={loading}
            title="회원 목록 새로고침"
            className="flex items-center gap-2 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-xs font-semibold text-neutral-700 shadow-sm transition hover:bg-neutral-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            새로고침
          </button>
        </div>

        {error && <p className="mb-4 rounded-lg border border-danger-100 bg-danger-50 px-3 py-2 text-sm text-danger-600">{error}</p>}

        {temporaryPassword && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning-100 bg-warning-50 px-4 py-3">
            <div>
              <p className="text-xs font-semibold text-warning-600">{temporaryPassword.userId} 임시 비밀번호</p>
              <code className="mt-1 block text-base font-bold tracking-wider text-neutral-900">{temporaryPassword.value}</code>
            </div>
            <button type="button" onClick={() => void copyPassword()} className="flex items-center gap-1.5 rounded-md border border-warning-200 bg-white px-3 py-2 text-xs font-semibold text-warning-700 hover:bg-warning-50">
              <Clipboard className="h-3.5 w-3.5" />
              {copied ? '복사됨' : '복사'}
            </button>
          </div>
        )}

        <section className="mb-5 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
          <div className="flex items-center gap-2 border-b border-neutral-100 px-4 py-3 text-sm font-bold text-neutral-800">
            <Church className="h-4 w-4 text-primary-500" />
            새 교회 신청 <span className="text-neutral-400">{requests.length}건</span>
          </div>
          {loading ? <p className="px-4 py-6 text-center text-sm text-neutral-400">불러오는 중...</p> : requests.length === 0 ? <p className="px-4 py-6 text-center text-sm text-neutral-400">신청이 없습니다.</p> : (
            <ul className="divide-y divide-neutral-100">
              {requests.map(req => (
                <li key={req.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-neutral-800 break-words">{req.church}</p>
                    <p className="mt-0.5 text-xs text-neutral-500 break-words">
                      {req.nickname} · {req.user_id}
                      {req.method === 'kakao' && <span className="ml-1.5 rounded bg-[#FEE500] px-1.5 py-0.5 text-[10px] font-semibold text-black/85">카카오</span>}
                      {req.email && <> · {req.email}</>}
                    </p>
                    {req.drive_url && (
                      <a href={req.drive_url} target="_blank" rel="noreferrer" className="mt-0.5 block text-xs text-primary-600 underline break-all">악보 드라이브 폴더 (승인하면 함께 연결)</a>
                    )}
                    <p className="mt-0.5 text-[11px] text-neutral-400">{requestTime(req.created_at)}</p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button type="button" onClick={() => void handleDecide(req, true)} disabled={decidingId !== null} className="rounded-md bg-primary-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-700 disabled:opacity-50">
                      {decidingId === req.id ? '처리 중' : '승인'}
                    </button>
                    <button type="button" onClick={() => void handleDecide(req, false)} disabled={decidingId !== null} className="rounded-md border border-neutral-200 px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:border-danger-200 hover:bg-danger-50 hover:text-danger-600 disabled:opacity-50">
                      거절
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {driveRequests.length > 0 && (
          <section className="mb-5 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
            <div className="border-b border-neutral-100 px-4 py-3 text-sm font-bold text-neutral-800">
              악보 드라이브 신청 <span className="text-neutral-400">{driveRequests.length}건</span>
            </div>
            <ul className="divide-y divide-neutral-100">
              {driveRequests.map(req => (
                <li key={req.church} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-neutral-800 break-words">{req.church}</p>
                    <a href={req.folder_url} target="_blank" rel="noreferrer" className="mt-0.5 block text-xs text-primary-600 underline break-all">{req.folder_url}</a>
                    <p className="mt-0.5 text-[11px] text-neutral-400">{req.requested_by || '알 수 없음'} · {requestTime(req.requested_at)}</p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button type="button" onClick={() => void handleDrive(req, true)} disabled={decidingId !== null} className="rounded-md bg-primary-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-700 disabled:opacity-50">승인</button>
                    <button type="button" onClick={() => void handleDrive(req, false)} disabled={decidingId !== null} className="rounded-md border border-neutral-200 px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:border-danger-200 hover:bg-danger-50 hover:text-danger-600 disabled:opacity-50">거절</button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 px-4 py-3">
            <div className="flex items-center gap-2 text-sm font-bold text-neutral-800">
              <Users className="h-4 w-4 text-primary-500" />
              전체 회원 <span className="text-neutral-400">{users.length}명</span>
            </div>
            <label className="flex w-full items-center gap-2 rounded-md border border-neutral-200 bg-neutral-50 px-2.5 py-1.5 sm:w-64">
              <Search className="h-3.5 w-3.5 text-neutral-400" />
              <input data-reload-safe value={query} onChange={e => setQuery(e.target.value)} placeholder="아이디, 닉네임, 교회 검색" className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-neutral-400" />
            </label>
          </div>

          {loading ? <p className="px-4 py-10 text-center text-sm text-neutral-400">불러오는 중...</p> : filteredUsers.length === 0 ? <p className="px-4 py-10 text-center text-sm text-neutral-400">회원이 없습니다.</p> : (
            <>
              {/* 휴대폰은 표 대신 목록 — 가로로 밀지 않고 버튼까지 보이게 */}
              <ul className="divide-y divide-neutral-100 md:hidden">
                {filteredUsers.map(user => (
                  <li key={user.id} className="px-4 py-3">
                    <p className="break-words text-sm font-semibold text-neutral-800">
                      {user.nickname}
                      {user.is_admin && <span className="ml-2 rounded bg-primary-50 px-1.5 py-0.5 text-[10px] text-primary-600">관리자</span>}
                    </p>
                    <p className="mt-0.5 break-words text-xs text-neutral-500">{user.id} · {user.church}</p>
                    <p className="mt-0.5 break-words text-[11px] text-neutral-400">{user.email || '이메일 미등록'} · {joinedDate(user)}</p>
                    <div className="mt-2 flex flex-wrap gap-2">{renderActions(user)}</div>
                  </li>
                ))}
              </ul>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[700px] text-left text-sm">
                  <thead className="bg-neutral-50 text-xs text-neutral-500">
                    <tr><th className="px-4 py-3 font-semibold">아이디</th><th className="px-4 py-3 font-semibold">닉네임</th><th className="px-4 py-3 font-semibold">교회</th><th className="px-4 py-3 font-semibold">이메일</th><th className="px-4 py-3 font-semibold">가입일</th><th className="px-4 py-3 text-right font-semibold">관리</th></tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {filteredUsers.map(user => (
                      <tr key={user.id} className="hover:bg-neutral-50/70">
                        <td className="px-4 py-3 font-semibold text-neutral-800">{user.id}{user.is_admin && <span className="ml-2 rounded bg-primary-50 px-1.5 py-0.5 text-[10px] text-primary-600">관리자</span>}</td>
                        <td className="px-4 py-3 text-neutral-600">{user.nickname}</td>
                        <td className="px-4 py-3 text-neutral-600">{user.church}</td>
                        <td className="px-4 py-3 text-neutral-500">{user.email || <span className="text-neutral-300">미등록</span>}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-neutral-400">{joinedDate(user)}</td>
                        <td className="px-4 py-3"><div className="flex justify-end gap-2 whitespace-nowrap">{renderActions(user)}</div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>
    </main>
  )
}
