import type { QueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import { fetchMe, apiLogin, apiSignup, apiLogout, apiKakaoSignup, changePassword as apiChangePassword, updateEmail as apiUpdateEmail, type UserInfo } from '../api/auth'
import { setUnauthorizedHandler } from '../api/client'
import { takeGuestReload } from '../lib/autoUpdate'
import { createQueryClient } from '../lib/queryClient'
import { createProjectStore, openGuestProject, openUserProject, type ProjectStore } from './projectStore'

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
  /** 지금 계정(또는 손님)의 작업 중인 셋리스트 — 계정마다 따로 저장한다. 로그인 화면과 세션 확인 중에는 저장하지 않는 빈 것 */
  projectStore: ProjectStore
  /** 캐시가 바뀔 때마다 1씩 는다 — 화면을 새로 그리고(AccountProvider), 앞 계정의 늦은 응답을 알아본다 */
  accountSeq: number
  checkSession: () => Promise<void>
  /** 로그인 상태는 그대로 두고 회원 정보만 다시 받는다 (내 정보 — 카카오 연동 상태) */
  refreshUser: () => Promise<void>
  kakaoSignup: (payload: { church: string; nickname: string; invite_code?: string; drive_url?: string }) => Promise<void>
  login: (id: string, pw: string) => Promise<void>
  signup: (payload: { church: string; nickname: string; id: string; pw: string; email: string; invite_code?: string; drive_url?: string }) => Promise<void>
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

type Account = { mode: 'unauthenticated' | 'guest'; user: null } | { mode: 'user'; user: UserInfo }

/** 계정과 그 계정의 셋리스트 — 늘 함께 바꾼다. 따로 바꾸면 그 사이 앞 계정의 셋리스트가 새 계정 것으로 보인다 */
function withProject<T extends Account>(account: T): T & { projectStore: ProjectStore } {
  const projectStore = account.mode === 'user' ? openUserProject(account.user.id)
    : account.mode === 'guest' ? openGuestProject()
    : createProjectStore()
  return { ...account, projectStore }
}

export const useAuthStore = create<AuthState>((set, get) => {
  /** 계정이 바뀐다 — 그 계정의 셋리스트를 열고, 앞 계정의 화면 캐시를 버리고 새 캐시로 시작한다 */
  function enter(next: Account & { kakaoEnabled?: boolean }) {
    const { queryClient: previous, accountSeq } = get()
    set({ ...withProject(next), queryClient: createQueryClient(), accountSeq: accountSeq + 1 })
    previous.clear()
  }

  /** 다시 확인하고 있는 계정(accountSeq) — 401이 한꺼번에 여러 개 와도 한 번만 확인한다 */
  let recheckingSeq: number | null = null

  /** 로그인 상태에서 401을 받았다 — 세션이 정말 끊겼을 때만(만료, 다른 탭에서 로그아웃) 로그인 화면으로 보낸다.
   *  비밀번호가 틀린 401이면 세션은 살아 있고, 확인하지 못하면(네트워크·서버 오류) 로그인 상태로 둔다. */
  async function recheckSession(): Promise<void> {
    const { mode, user, accountSeq } = get()
    if (mode !== 'user' || recheckingSeq === accountSeq) return
    recheckingSeq = accountSeq
    try {
      const res = await fetchMe()
      if (get().accountSeq !== accountSeq) return // 그 사이 로그아웃했거나 다시 로그인했다
      if (res.mode === 'guest') {
        enter({ mode: 'unauthenticated', user: null, kakaoEnabled: res.kakao_enabled ?? false })
      } else if (res.user && res.user.id !== user?.id) {
        enter({ mode: 'user', user: res.user, kakaoEnabled: res.kakao_enabled ?? false }) // 다른 탭에서 다른 계정으로 로그인했다
      }
    } catch {
      // 다음 401에서 다시 확인한다
    } finally {
      if (recheckingSeq === accountSeq) recheckingSeq = null
    }
  }
  setUnauthorizedHandler(() => { void recheckSession() })

  return {
    mode: 'loading',
    user: null,
    kakaoEnabled: false,
    queryClient: createQueryClient(),
    projectStore: createProjectStore(),
    accountSeq: 0,

    checkSession: async () => {
      // 배포 뒤 스스로 새로 연 탭은 손님이면 손님 그대로 (손으로 새로고침하면 로그인 화면)
      const signedOut = { mode: takeGuestReload() ? 'guest' : 'unauthenticated', user: null } as const
      try {
        const res = await fetchMe()
        const kakaoEnabled = res.kakao_enabled ?? false
        if (res.mode === 'user' && res.user) {
          set(withProject({ mode: 'user', user: res.user, kakaoEnabled }))
        } else {
          set(withProject({ ...signedOut, kakaoEnabled }))
        }
      } catch {
        set(withProject(signedOut))
      }
    },

    refreshUser: async () => {
      const { accountSeq } = get()
      try {
        const res = await fetchMe()
        if (get().accountSeq !== accountSeq) return // 그 사이 계정이 바뀌었다
        if (res.mode !== 'user' || !res.user) return
        const kakaoEnabled = res.kakao_enabled ?? false
        if (res.user.id === get().user?.id) set({ user: res.user, kakaoEnabled })
        else enter({ mode: 'user', user: res.user, kakaoEnabled }) // 다른 탭에서 다른 계정으로 로그인했다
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
