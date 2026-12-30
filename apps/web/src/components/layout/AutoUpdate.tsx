import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { isReloadHeld } from '../../api/client'
import { bundleOf, createAutoUpdate } from '../../lib/autoUpdate'
import { useAuthStore } from '../../store/authStore'

const TEXT_FIELD = 'textarea, input:not([type]), input[type="text"], input[type="email"], input[type="password"], input[type="url"]'

/** 사용자가 글을 넣은 칸 — 처음부터 글이 있던 칸(지금 이메일 등)과 가린다 */
const typed = new WeakSet<EventTarget>()
const markTyped = (e: Event) => { if (e.target) typed.add(e.target) }

/** 글이 있는 칸인가. 브라우저가 채운 아이디·비밀번호는 다시 채워지므로 빼고 본다 */
const hasText = (field: HTMLInputElement | HTMLTextAreaElement) => field.value !== '' && !field.matches(':autofill')

/**
 * 새로 열면 안 되는 까닭이 있나 — 있으면 기다린다.
 * - 연결이 끊겨 있음 — 새로 열면 되던 화면까지 못 쓴다
 * - 가는 중인 저장·올리기 요청, 받는 중인 파일
 * - 열려 있는 창 (화면을 덮는 창은 모두 role="dialog"를 단다 — tests/autoUpdate.test.ts가 확인한다)
 * - 넣고 아직 보내지 않은 글. 바뀔 때마다 저장하는 칸과 검색칸은 data-reload-safe를 단다
 * - 초점이 있는 칸. 빈 칸이면 떠나 있다가 돌아온 때만 (로그인 화면은 열리면서 스스로 초점을 둔다)
 */
function holding(cameBack: boolean): boolean {
  if (!navigator.onLine || isReloadHeld() || document.querySelector('[role="dialog"]')) return true
  const fields = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(TEXT_FIELD)]
  if (fields.some(f => typed.has(f) && hasText(f) && !f.matches('[data-reload-safe]'))) return true
  const focused = document.activeElement
  if (!focused?.matches('input, textarea, select, [contenteditable]')) return false
  return cameBack || fields.some(f => f === focused && hasText(f))
}

const update = createAutoUpdate({
  bundle: bundleOf(document.documentElement.outerHTML),
  // 5초 안에 못 받으면 못 받은 것으로 친다 — 연결이 나쁠 때 새로 열면 빈 화면이 오래간다
  fetchIndex: async () => {
    const res = await fetch('/index.html', { cache: 'no-store', signal: AbortSignal.timeout(5000) })
    return res.ok ? res.text() : ''
  },
  holding,
  isGuest: () => useAuthStore.getState().mode === 'guest',
  reload: () => window.location.reload(),
})

let hiddenAt = 0
function handleVisibility() {
  if (document.hidden) hiddenAt = Date.now()
  else if (hiddenAt) void update.cameBack(Date.now() - hiddenAt)
}

/** 배포 뒤 열려 있던 탭을 스스로 새로 연다 (lib/autoUpdate.ts). 앱 화면에만 둔다 — 공개 페이지는 열 때마다 새로 받는다 */
export function AutoUpdate() {
  const { pathname } = useLocation()
  const accountSeq = useAuthStore(s => s.accountSeq)

  useEffect(() => {
    document.addEventListener('input', markTyped, true)
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('vite:preloadError', update.chunkMissing)
    return () => {
      document.removeEventListener('input', markTyped, true)
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('vite:preloadError', update.chunkMissing)
    }
  }, [])

  // 앱을 연 직후, 다른 페이지로 옮긴 뒤, 로그인·로그아웃 뒤. 한 박자 늦춰 주소까지 다 바뀐 다음에 본다 (로그아웃은 /app으로 옮긴다)
  useEffect(() => {
    const timer = setTimeout(() => void update.screenChanged(), 0)
    return () => clearTimeout(timer)
  }, [pathname, accountSeq])

  return null
}
