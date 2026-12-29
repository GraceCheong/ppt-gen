import type { QueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import { fetchMe, apiLogin, apiSignup, apiLogout, apiKakaoSignup, changePassword as apiChangePassword, updateEmail as apiUpdateEmail, type UserInfo } from '../api/auth'
import { createQueryClient } from '../lib/queryClient'

/**
 * loading: 세션 확인 중
 * unauthenticated: 비로그인, 로그인/회원가입/Guest 선택 화면
 * guest: Guest Mode 선택
 * user: 로그인됨
 */
type AuthMode = 'loading' | 'unauthenticated' | 'guest' | 'user'

interface AuthState {
  mode: AuthMode
  user: UserInfo | null
  /** 서버에 카카오 로그인이 설정돼 있으면 true (로그인·가입·내 정보의 카카오 버튼) */
  kakaoEnabled: boolean
  /** 지금 계정의 화면 캐시 — 계정이 바뀌면(로그인·가입·로그아웃·손님) 새것으로 바뀐다 */
  queryClient: QueryClient
  /** 캐시가 바뀔 때마다 1씩 는다 — 화면을 새로 그리고(AccountQueryProvider), 앞 계정의 늦은 응답을 알아본다 */
  accountSeq: number
  checkSession: () => Promise<void>
  /** 로그인 상태는 그대로 두고 회원 정보만 다시 받는다 (내 정보 — 카카오 연동 상태) */
  refreshUser: () => Promise<void>
  kakaoSignup: (payload: { church: string; nickname: string; invite_code?: string }) => Promise<void>
  login: (id: string, pw: string) => Promise<void>
  signup: (payload: { church: string; nickname: string; id: string; pw: string; email: string; invite_code?: string }) => Promise<void>
  logout: () => Promise<void>
  enterGuestMode: () => void
  changePassword: (oldPw: string, newPw: string) => Promise<void>
  updateEmail: (email: string) => Promise<void>
}

/** 방금 로그인·가입한 회원의 전체 정보 — 로그인·가입 응답에는 is_admin·has_password·login_method·kakao_*가 없다.
 *  다시 받지 못하면 응답의 회원 정보로 들어간다 (로그인은 이미 됐다) */
async function signedInUser(fromResponse: UserInfo): Promise<UserInfo> {
  try {
    const res = await fetchMe()
    return res.mode === 'user' && res.user ? res.user : fromResponse
  } catch {
    return fromResponse
  }
}

export const useAuthStore = create<AuthState>((set, get) => {
  /** 계정이 바뀐다 — 앞 계정의 화면 캐시를 버리고 새 캐시로 시작한다 */
  function enter(next: { mode: 'unauthenticated' | 'guest' | 'user'; user: UserInfo | null; kakaoEnabled?: boolean }) {
    const { queryClient: previous, accountSeq } = get()
    set({ ...next, queryClient: createQueryClient(), accountSeq: accountSeq + 1 })
    previous.clear()
  }

  return {
    mode: 'loading',
    user: null,
    kakaoEnabled: false,
    queryClient: createQueryClient(),
    accountSeq: 0,

    checkSession: async () => {
      try {
        const res = await fetchMe()
        const kakaoEnabled = res.kakao_enabled ?? false
        if (res.mode === 'user' && res.user) {
          set({ mode: 'user', user: res.user, kakaoEnabled })
        } else {
          set({ mode: 'unauthenticated', user: null, kakaoEnabled })
        }
      } catch {
        set({ mode: 'unauthenticated', user: null })
      }
    },

    refreshUser: async () => {
      const { accountSeq } = get()
      try {
        const res = await fetchMe()
        if (get().accountSeq !== accountSeq) return // 그 사이 계정이 바뀌었다
        if (res.mode === 'user' && res.user) set({ user: res.user, kakaoEnabled: res.kakao_enabled ?? false })
      } catch {
        // 다음에 다시 받는다
      }
    },

    kakaoSignup: async (payload) => {
      await apiKakaoSignup(payload)
      const res = await fetchMe()
      if (res.mode === 'user' && res.user) enter({ mode: 'user', user: res.user, kakaoEnabled: res.kakao_enabled ?? true })
    },

    login: async (id, pw) => {
      const user = await signedInUser(await apiLogin(id, pw))
      enter({ mode: 'user', user })
    },

    signup: async (payload) => {
      const user = await signedInUser(await apiSignup(payload))
      enter({ mode: 'user', user })
    },

    logout: async () => {
      await apiLogout()
      enter({ mode: 'unauthenticated', user: null })
    },

    enterGuestMode: () => {
      enter({ mode: 'guest', user: null })
    },

    changePassword: async (oldPw, newPw) => {
      await apiChangePassword(oldPw, newPw)
    },

    updateEmail: async (email) => {
      const { accountSeq } = get()
      const savedEmail = await apiUpdateEmail(email)
      if (get().accountSeq !== accountSeq) return // 그 사이 계정이 바뀌었다
      set(state => (state.user ? { user: { ...state.user, email: savedEmail } } : {}))
    },
  }
})
