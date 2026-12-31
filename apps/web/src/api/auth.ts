import { apiFetch } from './client'

export interface UserInfo {
  id: string
  church: string
  nickname: string
  email?: string
  is_admin?: boolean
  /** false면 카카오로 가입한 계정 — 비밀번호가 없어 카카오로만 로그인한다 */
  has_password?: boolean
  login_method?: 'password' | 'kakao'
  kakao_linked?: boolean
  kakao_nickname?: string
}

export interface MeResponse {
  mode: 'guest' | 'user'
  user: UserInfo | null
  /** 서버에 카카오 앱 키가 설정돼 있으면 true */
  kakao_enabled?: boolean
}

export interface AdminUserInfo {
  id: string
  church: string
  nickname: string
  email: string
  created_at: string
  is_admin: boolean
  /** 삭제할 수 있는 회원 — 관리자·악보 드라이브 슈퍼는 아니다 */
  can_delete: boolean
}

/** 승인을 기다리는 새 교회 가입 신청 (관리자 화면) — 승인하면 교회·회원이 생기고, 거절하면 지워진다 */
export interface ChurchRequestInfo {
  id: string
  church: string
  user_id: string
  nickname: string
  email: string
  /** 'kakao'면 카카오로 가입 신청 (비밀번호 없이 카카오로 로그인) */
  method: 'password' | 'kakao'
  kakao_nickname: string
  created_at: string
  /** 신청 때 적은 악보 드라이브 폴더 링크 — 안 적었으면 '' */
  drive_url: string
}

/** 승인을 기다리는 교회 악보 드라이브 신청 */
export interface DriveRequestInfo {
  church: string
  folder_url: string
  requested_by: string
  requested_at: string
}

export async function fetchDriveRequests(): Promise<DriveRequestInfo[]> {
  const data = await apiFetch<{ requests: DriveRequestInfo[] }>('/auth/admin/drive-requests')
  return data.requests
}

export async function decideDriveRequest(req: DriveRequestInfo, approve: boolean): Promise<void> {
  await apiFetch(`/auth/admin/drive-requests/${approve ? 'approve' : 'reject'}`, {
    method: 'POST',
    body: JSON.stringify({ church: req.church, folder_url: req.folder_url }),
  })
}

export async function fetchMe(): Promise<MeResponse> {
  return apiFetch<MeResponse>('/auth/me')
}

export async function apiLogin(id: string, pw: string): Promise<UserInfo> {
  const res = await apiFetch<{ ok: boolean; user: UserInfo }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ id, pw }),
  })
  return res.user
}

export async function apiSignup(payload: {
  /** 새 교회 이름 — 초대 코드로 가입하면 '' (서버가 코드로 교회를 찾는다) */
  church: string
  nickname: string
  id: string
  pw: string
  email: string
  /** 교회 회원에게 받은 초대 코드 — 그 코드의 교회로 가입한다 */
  invite_code?: string
  /** 새 교회의 악보 드라이브 폴더 링크 (선택) */
  drive_url?: string
}): Promise<UserInfo> {
  const res = await apiFetch<{ ok: boolean; user: UserInfo }>('/auth/signup', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return res.user
}

export async function apiLogout(): Promise<void> {
  await apiFetch('/auth/logout', { method: 'POST' })
}

export async function checkIdAvailable(id: string): Promise<{ available: boolean; reason?: string }> {
  return apiFetch(`/auth/check-id?id=${encodeURIComponent(id)}`)
}

export async function changePassword(oldPw: string, newPw: string): Promise<void> {
  await apiFetch('/auth/password', {
    method: 'PUT',
    body: JSON.stringify({ old_pw: oldPw, new_pw: newPw }),
  })
}

export async function updateEmail(email: string): Promise<string> {
  const res = await apiFetch<{ ok: boolean; email: string }>('/auth/email', {
    method: 'PUT',
    body: JSON.stringify({ email }),
  })
  return res.email
}

export async function requestPasswordReset(id: string): Promise<string> {
  const res = await apiFetch<{ ok: boolean; message: string }>('/auth/password-reset/request', {
    method: 'POST',
    body: JSON.stringify({ id }),
  })
  return res.message
}

export async function fetchAdminUsers(): Promise<AdminUserInfo[]> {
  const data = await apiFetch<{ users: AdminUserInfo[] }>('/auth/admin/users')
  return data.users
}

export async function fetchChurchRequests(): Promise<ChurchRequestInfo[]> {
  const data = await apiFetch<{ requests: ChurchRequestInfo[] }>('/auth/admin/church-requests')
  return data.requests
}

/** 승인 — 교회(+초대 코드)와 회원을 만든다. 그 사이 같은 이름의 교회·아이디가 생겼으면 409 */
export async function approveChurchRequest(id: string): Promise<void> {
  await apiFetch(`/auth/admin/church-requests/${encodeURIComponent(id)}/approve`, { method: 'POST' })
}

/** 거절 — 신청을 지운다 */
export async function rejectChurchRequest(id: string): Promise<void> {
  await apiFetch(`/auth/admin/church-requests/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function adminResetPassword(
  userId: string,
  newPw?: string,
): Promise<{ tempPassword: string | null }> {
  const res = await apiFetch<{ ok: boolean; temp_password: string | null }>(
    `/auth/admin/users/${encodeURIComponent(userId)}/reset-password`,
    { method: 'POST', body: JSON.stringify(newPw ? { new_pw: newPw } : {}) },
  )
  return { tempPassword: res.temp_password }
}

/** 회원 삭제 — 되돌릴 수 없다. 교회와 교회 자료(예배 기록·악보·태그)는 남는다 */
export async function adminDeleteUser(userId: string): Promise<void> {
  await apiFetch(`/auth/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE' })
}

// ── 카카오 ───────────────────────────────────────────────────────────────────

/** 카카오 로그인 주소 — 페이지를 이 주소로 옮기면 서버가 카카오 동의 화면으로 보낸다.
 *  연동된 회원은 로그인 후 next로, 연동된 회원이 없으면 카카오 가입 화면(/signup/kakao)으로 돌아온다. */
export function kakaoLoginUrl(next = '/app'): string {
  return `/auth/kakao/login?next=${encodeURIComponent(next)}`
}

/** 로그인한 회원에 카카오 연동 시작 — 돌려받은 카카오 동의 화면 주소로 이동한다 (끝나면 /me?kakao=...). */
export async function startKakaoLink(): Promise<string> {
  const res = await apiFetch<{ url: string }>('/auth/kakao/link', { method: 'POST' })
  return res.url
}

export async function unlinkKakao(): Promise<void> {
  await apiFetch('/auth/kakao/link', { method: 'DELETE' })
}

/** 카카오 가입 대기 정보 (카카오 닉네임) — 없거나 만료되면 404 */
export async function fetchKakaoSignup(): Promise<{ nickname: string; has_email: boolean }> {
  return apiFetch('/auth/kakao/signup')
}

export async function apiKakaoSignup(payload: { church: string; nickname: string; invite_code?: string; drive_url?: string }): Promise<void> {
  await apiFetch('/auth/kakao/signup', { method: 'POST', body: JSON.stringify(payload) })
}

/** 내 교회 초대 코드 ('ABCD-EFGH') — 같은 교회 사람이 가입할 때 입력한다 */
export async function fetchChurchInvite(): Promise<{ church: string; invite_code: string }> {
  return apiFetch('/auth/church/invite')
}

/** 초대 코드를 새로 만든다 — 예전 코드로는 더 가입할 수 없다 */
export async function rotateChurchInvite(): Promise<{ church: string; invite_code: string }> {
  return apiFetch('/auth/church/invite', { method: 'POST' })
}
