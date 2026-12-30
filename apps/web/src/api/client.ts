import { getServerUrl } from './serverConfig'

let onUnauthorized: (() => void) | null = null

/** 401을 받을 때마다 부를 함수 — authStore가 로그인이 정말 끊겼는지 다시 확인한다 (여기서 authStore를 부르면 서로 import한다) */
export function setUnauthorizedHandler(handler: () => void): void {
  onUnauthorized = handler
}

let held = 0

/** 이 일이 끝날 때까지 탭을 스스로 새로 열지 않는다 (AutoUpdate) — 새로 열면 끊긴다.
 *  저장·올리기 요청(GET이 아닌 것)은 sessionFetch가 붙잡고, 파일 내려받기는 부르는 쪽에서 감싼다 */
export async function holdReload<T>(work: Promise<T>): Promise<T> {
  held++
  try {
    return await work
  } finally {
    held--
  }
}

export function isReloadHeld(): boolean {
  return held > 0
}

/** 세션 쿠키를 보내는 fetch — API 요청은 모두 이 함수를 거친다 (apiFetch를 못 쓰는 파일 올리기·내려받기도).
 *  401은 만료만이 아니다(로그인 실패, 현재 비밀번호 틀림) — 응답은 그대로 돌려주어 부르는 쪽이 오류를 보여 준다. */
export async function sessionFetch(path: string, init?: RequestInit): Promise<Response> {
  const base = await getServerUrl()
  const request = fetch(base + path, { credentials: 'include', ...init })
  const res = await ((init?.method ?? 'GET') === 'GET' ? request : holdReload(request))
  // /auth/me는 다시 확인할 때 쓰는 주소 — 자기 자신을 다시 부르지 않게
  if (res.status === 401 && path !== '/auth/me') onUnauthorized?.()
  return res
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await sessionFetch(path, {
    headers: { 'Content-Type': 'application/json', ...init?.headers },
    ...init,
  })
  if (!res.ok) {
    let detail = res.statusText
    try {
      const body = await res.json()
      detail = body.detail ?? detail
    } catch {}
    throw new Error(`[${res.status}] ${detail}`)
  }
  return res.json() as Promise<T>
}
