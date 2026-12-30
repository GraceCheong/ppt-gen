import { createContext, useContext } from 'react'
import { createStore, useStore, type StoreApi } from 'zustand'
import type { SongEntry, PptSettings } from '../types/project'
import { DEFAULT_SETTINGS } from '../types/project'

let _idCounter = 0
function genId(): string {
  return `song_${Date.now()}_${++_idCounter}`
}

/** 작업 중인 셋리스트 — 브라우저에 저장하는 것 */
interface Project {
  songs: SongEntry[]
  selectedSongId: string | null
  templateId: string | null
  settings: PptSettings
}

interface ProjectState extends Project {
  addSong: (song: Omit<SongEntry, 'id'>) => SongEntry
  /** 여러 곡을 순서대로 지금 셋리스트 뒤에 붙이고, 붙인 첫 곡을 고른다 (목록 붙여넣기) */
  addSongs: (songs: Omit<SongEntry, 'id'>[]) => void
  updateSong: (id: string, patch: Partial<Omit<SongEntry, 'id'>>) => void
  removeSong: (id: string) => void
  reorderSongs: (from: number, to: number) => void
  selectSong: (id: string | null) => void
  setTemplateId: (id: string | null) => void
  updateSettings: (patch: Partial<PptSettings>) => void
  /** 이력에서 불러올 때: 현재 songs 전체를 교체한다. */
  loadSongs: (songs: SongEntry[]) => void
}

export type ProjectStore = StoreApi<ProjectState>

function emptyProject(): Project {
  return { songs: [], selectedSongId: null, templateId: null, settings: { ...DEFAULT_SETTINGS } }
}

/** 저장하지 않는 셋리스트 — 아직 누구인지 모를 때(세션 확인 중, 로그인 화면) */
export function createProjectStore(project: Project = emptyProject()): ProjectStore {
  return createStore<ProjectState>()((set) => ({
    ...project,

    addSong: (songData) => {
      const song: SongEntry = { id: genId(), ...songData }
      set((state) => ({ songs: [...state.songs, song], selectedSongId: song.id }))
      return song
    },

    addSongs: (songsData) => {
      if (!songsData.length) return
      const added: SongEntry[] = songsData.map((s) => ({ id: genId(), ...s }))
      set((state) => ({ songs: [...state.songs, ...added], selectedSongId: added[0].id }))
    },

    updateSong: (id, patch) =>
      set((state) => ({
        songs: state.songs.map((s) => (s.id === id ? { ...s, ...patch } : s)),
      })),

    removeSong: (id) =>
      set((state) => {
        const next = state.songs.filter((s) => s.id !== id)
        const selected =
          state.selectedSongId === id
            ? (next[0]?.id ?? null)
            : state.selectedSongId
        return { songs: next, selectedSongId: selected }
      }),

    reorderSongs: (from, to) =>
      set((state) => {
        const songs = [...state.songs]
        const [moved] = songs.splice(from, 1)
        songs.splice(to, 0, moved)
        return { songs }
      }),

    selectSong: (id) => set({ selectedSongId: id }),

    setTemplateId: (id) => set({ templateId: id }),

    updateSettings: (patch) =>
      set((state) => ({ settings: { ...state.settings, ...patch } })),

    loadSongs: (songs) =>
      set({ songs, selectedSongId: songs[0]?.id ?? null }),
  }))
}

// ── 브라우저 저장 — 계정마다 한 칸, 손님도 한 칸 ───────────────────────────────

const SLOT_PREFIX = 'porr-project:'
const GUEST_SLOT = SLOT_PREFIX + 'guest'
/** 2026-12-30까지 모든 계정이 같이 쓰던 한 칸 — 그 뒤 처음 들어온 계정(또는 손님)이 이어 받는다 */
const SHARED_SLOT = 'porr-project'
/** 이 탭에서 손님으로 썼다는 표시 (sessionStorage — 새로고침해도 남고, 탭을 닫으면 사라진다) */
const GUEST_MARK = 'porr-guest'

/** 회원의 칸 이름 — 아이디 대신 짧은 해시(FNV-1a)를 쓴다. 카카오로 가입한 아이디에는 카카오 회원번호가 들어 있다 */
function userSlot(userId: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < userId.length; i++) hash = Math.imul(hash ^ userId.charCodeAt(i), 0x01000193)
  return `${SLOT_PREFIX}user:${(hash >>> 0).toString(36)}`
}

function readSlot(slot: string): Project | null {
  try {
    const state = JSON.parse(localStorage.getItem(slot) ?? 'null')?.state
    if (!Array.isArray(state?.songs)) return null
    const { songs, selectedSongId, templateId, settings }: Project = { ...emptyProject(), ...state }
    return { songs, selectedSongId, templateId, settings }
  } catch {
    return null
  }
}

function writeSlot(slot: string, { songs, selectedSongId, templateId, settings }: Project): void {
  try {
    localStorage.setItem(slot, JSON.stringify({ state: { songs, selectedSongId, templateId, settings }, version: 0 }))
  } catch {
    // 저장소가 막혀 있거나 가득 찼다 — 화면에서는 그대로 쓴다
  }
}

/** 아직 아무도 이어 받지 않은 예전 칸. 계정마다 나눈 뒤 누가 들어왔으면 null — 배포 전에 연 탭이 예전 칸에 다시 써도
 *  다음 계정이 이어 받지 않게 */
function readSharedSlot(): Project | null {
  try {
    if (Object.keys(localStorage).some((key) => key.startsWith(SLOT_PREFIX))) return null
  } catch {
    return null
  }
  return readSlot(SHARED_SLOT)
}

/** 칸마다 몇 번째로 연 것인지 — 가장 나중에 연 셋리스트만 그 칸에 저장한다 */
const turns = new Map<string, number>()

/** 칸을 열고, 바뀔 때마다 그 칸에 저장한다. 계정이 바뀐 뒤 늦게 끝난 요청(가사 찾기·템플릿 올리기)은 요청한 계정의 칸에만
 *  쓰고, 같은 계정이 다시 들어와 고친 것은 덮지 않는다 */
function openSlot(slot: string): ProjectStore {
  // 예전 칸을 먼저 읽는다 — 같이 열린 다른 탭이 그 사이 옮기고 지웠으면, 옮긴 것이 내 칸에 보인다
  const shared = readSharedSlot()
  const saved = readSlot(slot)
  const store = createProjectStore(saved ?? shared ?? emptyProject())
  const turn = (turns.get(slot) ?? 0) + 1
  turns.set(slot, turn)
  store.subscribe((project) => { if (turns.get(slot) === turn) writeSlot(slot, project) })
  if (!saved) {
    writeSlot(slot, store.getState())
    // 옮겨진 것을 확인한 뒤에만 예전 칸을 지운다
    if (shared && JSON.stringify(readSlot(slot)) === JSON.stringify(shared)) localStorage.removeItem(SHARED_SLOT)
  }
  return store
}

/** 손님의 셋리스트를 연다 */
export function openGuestProject(): ProjectStore {
  try {
    sessionStorage.setItem(GUEST_MARK, '1')
  } catch {
    // 표시를 남기지 못하면 로그인해도 손님 곡을 옮기지 않는다
  }
  return openSlot(GUEST_SLOT)
}

/** 회원의 셋리스트를 연다. 이 탭에서 손님으로 만들던 곡이 있고 회원의 셋리스트에 곡이 없으면 그 곡들을 옮겨 온다 */
export function openUserProject(userId: string): ProjectStore {
  const slot = userSlot(userId)
  const store = openSlot(slot)
  if (takeGuestMark() && !store.getState().songs.length) moveGuestSongs(store, slot)
  return store
}

/** 손님 표시를 읽고 지운다 — 옮기지 않아도 지운다. 다음에 이 탭으로 들어온 다른 회원이 받지 않게 */
function takeGuestMark(): boolean {
  try {
    const marked = sessionStorage.getItem(GUEST_MARK) !== null
    sessionStorage.removeItem(GUEST_MARK)
    return marked
  } catch {
    return false
  }
}

/** 곡 목록과 고른 곡만 옮긴다 — 템플릿과 줄 수는 회원 것을 쓴다. 옮겨진 것을 확인한 뒤에만 손님 칸에서 뺀다 */
function moveGuestSongs(store: ProjectStore, slot: string): void {
  const guest = openSlot(GUEST_SLOT)
  const { songs, selectedSongId } = guest.getState()
  if (!songs.length) return
  store.setState({ songs, selectedSongId })
  if (JSON.stringify(readSlot(slot)?.songs) === JSON.stringify(songs)) guest.setState({ songs: [], selectedSongId: null })
}

// ── 화면에서 쓰기 ──────────────────────────────────────────────────────────────

/** 지금 계정의 셋리스트 (App.tsx의 AccountProvider가 authStore의 것을 준다) */
export const ProjectStoreContext = createContext<ProjectStore | null>(null)

const whole = (state: ProjectState) => state

export function useProjectStore(): ProjectState
export function useProjectStore<T>(selector: (state: ProjectState) => T): T
export function useProjectStore<T>(selector: (state: ProjectState) => T | ProjectState = whole): T | ProjectState {
  const store = useContext(ProjectStoreContext)
  if (!store) throw new Error('useProjectStore는 AccountProvider 안에서만 쓸 수 있습니다')
  return useStore(store, selector)
}
