// 계정마다 따로 저장하는 작업 중인 셋리스트 (store/projectStore.ts, authStore.ts의 projectStore) — npm test.
// 서버(쿠키)는 fakeServer.ts, 브라우저 저장소는 fakeStorage.ts — 탭 여러 개가 쿠키와 localStorage를 같이 쓴다
import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { createAutoUpdate } from '../src/lib/autoUpdate.ts'
import { DEFAULT_SETTINGS } from '../src/types/project.ts'
import { fakeServer, later, settle, type FakeServer } from './fakeServer.ts'
import { newStorage, setStorage } from './fakeStorage.ts'

const member = (id: string) => ({ id, church: `${id}교회`, nickname: id, email: `${id}@example.com`, is_admin: false })
const song = (title: string) => ({ title, sequence: 'V-C', lyrics: `${title} 가사` })
const SIGNUP = { church: '', nickname: 'x', pw: 'password', email: 'x@example.com', invite_code: 'ABCD2345' }
const EMPTY = { songs: [], selectedSongId: null, templateId: null, settings: DEFAULT_SETTINGS }

let storage: Storage
let server: FakeServer
/** 로그인 쿠키 — 같은 브라우저의 탭은 쿠키도 하나다 */
let cookie: string | null

/** 새 브라우저 */
function newBrowser(refuses?: (key: string) => boolean) {
  storage = newStorage(refuses)
  setStorage('localStorage', storage)
  cookie = null
}

beforeEach(() => {
  newBrowser()
  server = fakeServer()
  server.on('/auth/me', () => ({ body: cookie ? { mode: 'user', user: member(cookie) } : { mode: 'guest', user: null } }))
  server.on('/auth/logout', () => { cookie = null; return { body: { ok: true } } })
  server.on('/api/x', { status: 401, body: { detail: '로그인이 필요합니다.' } })
})

/** 로그인·가입·카카오 가입이 되면 서버가 id의 쿠키를 준다 */
function accept(id: string) {
  const reply = () => { cookie = id; return { body: { ok: true, user: member(id) } } }
  for (const path of ['/auth/login', '/auth/signup', '/auth/kakao/signup']) server.on(path, reply)
}

let pages = 0
/** 탭을 연다. 모듈을 새로 불러오므로 메모리에 있던 것은 없다. 앞 탭의 sessionStorage를 주면 그 탭을 새로고침한 것이다 */
async function openTab(sessionStorage = newStorage()) {
  setStorage('sessionStorage', sessionStorage)
  const page = `?tab=${++pages}`
  const { useAuthStore } = await import(`../src/store/authStore.ts${page}`) as typeof import('../src/store/authStore.ts')
  const { openUserProject } = await import(`../src/store/projectStore.ts${page}`) as typeof import('../src/store/projectStore.ts')
  const { apiFetch } = await import(`../src/api/client.ts${page}`) as typeof import('../src/api/client.ts')
  const auth = () => useAuthStore.getState()
  const project = () => auth().projectStore.getState()
  return {
    useAuthStore, auth, project, openUserProject,
    titles: () => project().songs.map(s => s.title),
    login: (id: string) => { accept(id); return auth().login(id, 'pw') },
    reload: () => openTab(sessionStorage),
    /** 아무 요청이나 401을 받는다 — 로그인이 정말 끊겼는지 다시 확인한다 */
    async unauthorized() {
      await assert.rejects(apiFetch('/api/x'))
      await settle()
    },
  }
}

const savedTitles = (key: string): string[] => JSON.parse(storage.getItem(key)!).state.songs.map((s: { title: string }) => s.title)
/** 회원 칸들에 저장된 곡 제목 */
const memberSlots = () => Object.keys(storage).filter(key => key.startsWith('porr-project:user:')).map(savedTitles).sort()
const guestSlot = () => savedTitles('porr-project:guest')

/** 저장하는 값만 견준다 (함수는 빼고) */
function assertProject(actual: object, expected: object) {
  const { songs, selectedSongId, templateId, settings } = actual as typeof EMPTY
  assert.deepEqual({ songs, selectedSongId, templateId, settings }, expected)
}

// ── 계정마다 따로 ─────────────────────────────────────────────────────────────

test('계정마다 자기 셋리스트·템플릿·줄 수 — 다시 들어오면 그대로이고, 손님도 따로다', async () => {
  const tab = await openTab()
  await tab.login('a')
  tab.project().loadSongs([{ id: 'hist_0', ...song('A의 곡') }]) // 캘린더에서 불러오기
  tab.project().setTemplateId('A 템플릿')
  tab.project().updateSettings({ maxLinesPerSlide: 4 })

  await tab.auth().logout()
  await tab.login('b')
  assertProject(tab.project(), EMPTY)
  tab.project().addSong(song('B의 곡'))
  assertProject(tab.project(), { ...EMPTY, songs: tab.project().songs, selectedSongId: tab.project().songs[0].id })

  await tab.auth().logout()
  tab.auth().enterGuestMode()
  assertProject(tab.project(), EMPTY)
  tab.project().addSong(song('손님의 곡'))

  for (const again of [tab, await tab.reload(), await openTab()]) {
    await again.login('a')
    assertProject(again.project(), {
      songs: [{ id: 'hist_0', ...song('A의 곡') }], selectedSongId: 'hist_0', templateId: 'A 템플릿', settings: { ...DEFAULT_SETTINGS, maxLinesPerSlide: 4 },
    })
    await again.login('b')
    assert.deepEqual(again.titles(), ['B의 곡'])
    await again.auth().logout()
    again.auth().enterGuestMode()
    assert.deepEqual(again.titles(), ['손님의 곡'])
  }
})

test('탭 두 개가 서로 다른 계정이면 각자 자기 칸에만 쓴다', async () => {
  const [one, two] = [await openTab(), await openTab()]
  await one.login('a')
  await two.login('b') // 쿠키는 B로 바뀌었지만 첫 탭은 아직 A 화면이다
  one.project().addSong(song('A의 곡'))
  two.project().addSong(song('B의 곡'))
  one.project().setTemplateId('A 템플릿')
  two.project().updateSettings({ maxLinesPerSlide: 5 })
  assert.deepEqual(memberSlots(), [['A의 곡'], ['B의 곡']])
  assert.equal(two.project().templateId, null)
  assert.equal(one.project().settings.maxLinesPerSlide, DEFAULT_SETTINGS.maxLinesPerSlide)
})

test('다른 탭에서 고친 셋리스트는 다시 들어오면 보인다', async () => {
  const [one, two] = [await openTab(), await openTab()]
  await one.login('a')
  one.project().addSong(song('첫 탭에서 넣은 곡'))
  await one.auth().logout()
  await two.login('a')
  two.project().addSong(song('다른 탭에서 넣은 곡'))
  await one.login('a')
  assert.deepEqual(one.titles(), ['첫 탭에서 넣은 곡', '다른 탭에서 넣은 곡'])
})

test('다른 탭에서 바뀐 계정을 알게 되면 셋리스트와 화면 캐시도 그 계정 것으로 바꾼다', async () => {
  const tab = await openTab()
  await tab.login('b')
  tab.project().addSong(song('B의 곡'))
  for (const notice of [tab.unauthorized, () => tab.auth().refreshUser()]) { // 401을 받았을 때, 내 정보를 열었을 때
    await tab.login('a')
    const { queryClient } = tab.auth()
    cookie = 'b'
    await notice()
    assert.equal(tab.auth().user?.id, 'b')
    assert.deepEqual(tab.titles(), ['B의 곡'])
    assert.notEqual(tab.auth().queryClient, queryClient)
  }
})

test('내 정보를 다시 받아도 같은 계정이면 셋리스트와 화면 캐시는 그대로다', async () => {
  const tab = await openTab()
  await tab.login('a')
  const { projectStore, queryClient } = tab.auth()
  await tab.auth().refreshUser()
  assert.equal(tab.auth().projectStore, projectStore)
  assert.equal(tab.auth().queryClient, queryClient)
})

test('칸 이름에 아이디를 남기지 않고, 계정마다 칸이 다르다', async () => {
  const tab = await openTab()
  await tab.login('kakao_3141592653') // 카카오로 가입한 아이디에는 카카오 회원번호가 들어 있다
  tab.project().addSong(song('카카오 회원의 곡'))
  assert.doesNotMatch(JSON.stringify(storage), /3141592653/)

  await tab.auth().logout()
  await tab.login('guest') // 아이디가 guest인 회원과 손님도 다르다
  tab.project().addSong(song('회원의 곡'))
  await tab.auth().logout()
  tab.auth().enterGuestMode()
  assert.deepEqual([tab.titles(), memberSlots()], [[], [['카카오 회원의 곡'], ['회원의 곡']]])

  newBrowser()
  for (let i = 0; i < 2000; i++) tab.openUserProject(`kakao_${3000000000 + i * 7919}`)
  assert.equal(memberSlots().length, 2000)
})

// ── 계정이 바뀌는 순간 ────────────────────────────────────────────────────────

test('로그인이 끊겼다가 같은 계정으로 들어오면 고치던 가사까지 그대로다', async () => {
  const tab = await openTab()
  await tab.login('a')
  tab.project().addSongs([song('첫 곡'), song('고치던 곡')])
  const editing = tab.project().songs[1]
  tab.project().selectSong(editing.id)
  const { updateSong } = tab.project() // 편집기가 들고 있는 것
  updateSong(editing.id, { lyrics: '고치던 가사' })
  const before = JSON.stringify(storage)

  cookie = null // 세션 만료
  await tab.unauthorized()
  assert.equal(tab.auth().mode, 'unauthenticated')
  assertProject(tab.project(), EMPTY) // 로그인 화면에는 메모리에도 없다
  assert.equal(JSON.stringify(storage), before) // 앞 칸을 빈 것으로 덮지 않는다
  updateSong(editing.id, { lyrics: '고치던 가사 끝까지' }) // 편집기는 화면이 닫힐 때 남은 입력을 저장한다

  await tab.login('a')
  assert.equal(tab.project().selectedSongId, editing.id)
  assert.deepEqual(tab.project().songs[1], { ...editing, lyrics: '고치던 가사 끝까지' })
  tab.project().updateSong(editing.id, { sequence: 'V' }) // 이어서 고쳐도 앞에 고친 것이 남는다
  const reloaded = await tab.reload()
  await reloaded.auth().checkSession()
  assert.deepEqual(reloaded.project().songs[1], { ...editing, lyrics: '고치던 가사 끝까지', sequence: 'V' })
})

test('계정이 바뀌는 순간에도 앞 계정의 셋리스트가 보이거나 새 계정 칸에 저장되지 않는다', async () => {
  const tab = await openTab()
  await tab.login('a')
  tab.project().addSong(song('A의 곡'))
  await tab.login('b')
  tab.project().addSong(song('B의 곡'))
  await tab.auth().logout()

  const owners: Record<string, string[]> = { a: ['A의 곡'], b: ['B의 곡'], guest: [], '': [] }
  let changes = 0
  tab.useAuthStore.subscribe(({ mode, user, projectStore }) => { // 바뀔 때마다 계정과 셋리스트가 맞는지
    changes++
    const owner = mode === 'user' ? user!.id : mode === 'guest' ? 'guest' : ''
    assert.deepEqual(projectStore.getState().songs.map(s => s.title), owners[owner], `${mode} ${owner}`)
  })
  await tab.login('a')
  cookie = 'b' // 다른 탭에서 B로 로그인했다 — 로그인 화면을 거치지 않고 바뀐다
  await tab.unauthorized()
  assert.equal(tab.auth().user?.id, 'b')
  cookie = null
  await tab.unauthorized()
  tab.auth().enterGuestMode()
  await tab.auth().logout()
  await tab.login('b')
  assert.ok(changes >= 6)
  assert.deepEqual([memberSlots(), guestSlot()], [[['A의 곡'], ['B의 곡']], []])
})

test('앞 계정 화면에서 늦게 끝난 요청은 앞 계정 칸에만 쓰고, 다시 들어와 고친 것은 덮지 않는다', async () => {
  const tab = await openTab()
  await tab.login('a')
  tab.project().addSong(song('A의 곡'))
  const { addSongs, setTemplateId } = tab.project() // 붙여넣기·템플릿 올리기가 끝나기를 기다리는 화면
  await tab.auth().logout()
  await tab.login('b')
  addSongs([song('A가 붙여넣은 곡')])
  setTemplateId('A 템플릿')
  assertProject(tab.project(), EMPTY)
  assert.deepEqual(memberSlots(), [[], ['A의 곡', 'A가 붙여넣은 곡']])

  await tab.login('a')
  assert.equal(tab.project().templateId, 'A 템플릿')
  tab.project().addSong(song('다시 들어와 넣은 곡'))
  addSongs([song('더 늦은 곡')])
  assert.deepEqual(memberSlots(), [[], ['A의 곡', 'A가 붙여넣은 곡', '다시 들어와 넣은 곡']])
})

test('새로고침해서 세션을 확인하는 동안에는 빈 셋리스트이고, 저장된 것을 건드리지 않는다', async () => {
  const before = await openTab()
  await before.login('a')
  before.project().addSong(song('A의 곡'))
  const everything = JSON.stringify(storage)

  const tab = await before.reload()
  const me = later()
  server.on('/auth/me', me.route)
  const checking = tab.auth().checkSession()
  assert.equal(tab.auth().mode, 'loading')
  assertProject(tab.project(), EMPTY)
  tab.project().addSong(song('주인을 모르는 곡'))
  assert.equal(JSON.stringify(storage), everything)

  me.reply({ body: { mode: 'user', user: member('a') } })
  await checking
  assert.deepEqual(tab.titles(), ['A의 곡'])
})

// ── 손님 → 회원 ───────────────────────────────────────────────────────────────

/** 손님으로 곡 둘을 넣고 로그인 화면으로 간 탭 */
async function guestTab() {
  const tab = await openTab()
  tab.auth().enterGuestMode()
  tab.project().addSongs([song('손님 곡 1'), song('손님 곡 2')])
  tab.project().selectSong(tab.project().songs[1].id)
  tab.project().setTemplateId('공용 템플릿')
  tab.project().updateSettings({ maxLinesPerSlide: 1 })
  const { songs, selectedSongId } = tab.project()
  await tab.auth().logout()
  return { tab, moved: { songs, selectedSongId } }
}

test('이 탭에서 손님으로 만들던 곡은 로그인·가입한 계정으로 옮긴다 — 템플릿과 줄 수는 그 계정 것', async () => {
  type Tab = Awaited<ReturnType<typeof openTab>>
  const ways: [string, (tab: Tab) => Promise<Tab>][] = [
    ['로그인', async tab => { await tab.login('new'); return tab }],
    ['가입', async tab => { accept('new'); await tab.auth().signup({ ...SIGNUP, id: 'new' }); return tab }],
    ['카카오 가입', async tab => { accept('new'); await tab.auth().kakaoSignup({ church: '', nickname: 'new' }); return tab }],
    // 카카오에 다녀오거나 새로고침하면 화면을 새로 연다
    ['카카오 로그인', async tab => { cookie = 'new'; const back = await tab.reload(); await back.auth().checkSession(); return back }],
    ['새로고침한 뒤 로그인', async tab => { const back = await tab.reload(); await back.login('new'); return back }],
  ]
  for (const [way, enter] of ways) {
    newBrowser()
    const { tab, moved } = await guestTab()
    const entered = await enter(tab)
    assert.equal(entered.auth().user?.id, 'new', way)
    assertProject(entered.project(), { ...EMPTY, ...moved })
    await entered.auth().logout()
    entered.auth().enterGuestMode()
    assertProject(entered.project(), { ...EMPTY, templateId: '공용 템플릿', settings: { ...DEFAULT_SETTINGS, maxLinesPerSlide: 1 } })
  }
})

test('곡이 없는 계정이면 처음이 아니어도 옮기고, 그 계정의 템플릿과 줄 수는 그대로 둔다', async () => {
  const before = await openTab()
  await before.login('a')
  before.project().setTemplateId('A 템플릿')
  before.project().updateSettings({ maxLinesPerSlide: 4 })
  await before.auth().logout()

  const { tab, moved } = await guestTab()
  await tab.login('a')
  assertProject(tab.project(), { ...moved, templateId: 'A 템플릿', settings: { ...DEFAULT_SETTINGS, maxLinesPerSlide: 4 } })

  await tab.auth().logout()
  await tab.login('b') // 이미 옮겼다 — 다음 계정은 받지 않는다
  assertProject(tab.project(), EMPTY)
})

test('계정에 곡이 있으면 옮기지 않고, 같은 탭의 다음 계정도 받지 않는다', async () => {
  const before = await openTab()
  await before.login('a')
  before.project().addSong(song('A의 곡'))
  await before.auth().logout()

  const { tab } = await guestTab()
  await tab.login('a')
  assert.deepEqual([tab.titles(), guestSlot()], [['A의 곡'], ['손님 곡 1', '손님 곡 2']])
  await tab.auth().logout()
  await tab.login('b')
  assertProject(tab.project(), EMPTY)
  assert.deepEqual(guestSlot(), ['손님 곡 1', '손님 곡 2'])
})

test('다른 탭에서 손님이 만든 곡은 옮기지 않는다 — 교회 컴퓨터에서 앞 손님의 것을 받지 않게', async () => {
  await guestTab()
  const tab = await openTab()
  await tab.login('a')
  assertProject(tab.project(), EMPTY)
  assert.deepEqual(guestSlot(), ['손님 곡 1', '손님 곡 2'])
})

test('옮겨진 것을 확인한 뒤에만 손님 칸에서 빼고, 손님 화면에서 늦게 끝난 요청이 되살리지 않는다', async () => {
  const { tab, moved } = await guestTab()
  tab.auth().enterGuestMode()
  const { updateSong } = tab.project() // 가사 찾기가 끝나기를 기다리는 손님 화면
  await tab.login('a')
  updateSong(moved.selectedSongId!, { lyrics: '늦게 찾은 가사' })
  assert.deepEqual([tab.titles(), guestSlot()], [['손님 곡 1', '손님 곡 2'], []])

  newBrowser(key => key.startsWith('porr-project:user:')) // 회원 칸을 만들 자리가 없다
  const full = await guestTab()
  await full.tab.login('a')
  assert.deepEqual([full.tab.titles(), guestSlot()], [['손님 곡 1', '손님 곡 2'], ['손님 곡 1', '손님 곡 2']])
})

// ── 배포 뒤 탭이 스스로 새로 열릴 때 (lib/autoUpdate.ts) ───────────────────────

/** 서버의 묶음이 바뀌어 탭이 스스로 새로 열린다 — 새로 열린 탭을 돌려준다 */
async function updateItself(tab: Awaited<ReturnType<typeof openTab>>) {
  let reloads = 0
  await createAutoUpdate({
    bundle: '/assets/index-A.js /assets/index-A.css',
    fetchIndex: async () => '<script src="/assets/index-B.js"></script><link href="/assets/index-B.css"></html>',
    holding: () => false,
    isGuest: () => tab.auth().mode === 'guest',
    reload: () => { reloads++ },
  }).screenChanged()
  assert.equal(reloads, 1)
  const reopened = await tab.reload()
  await reopened.auth().checkSession()
  return reopened
}

test('손님이면 손님 그대로 만들던 셋리스트로 열린다 — 그 뒤 손으로 새로고침하면 로그인 화면이고, 로그인하면 옮긴다', async () => {
  const tab = await openTab()
  tab.auth().enterGuestMode()
  tab.project().addSong(song('손님의 곡'))
  const reopened = await updateItself(tab)
  assert.deepEqual([reopened.auth().mode, reopened.titles()], ['guest', ['손님의 곡']])

  const byHand = await reopened.reload()
  await byHand.auth().checkSession()
  assert.equal(byHand.auth().mode, 'unauthenticated')
  await byHand.login('a')
  assert.deepEqual([byHand.titles(), guestSlot()], [['손님의 곡'], []])
})

test('로그인하자마자 새로 열려도 손님 곡은 한 번만 옮겨지고, 로그아웃한 뒤 새로 열려도 다음 계정이 받지 않는다', async () => {
  const { tab } = await guestTab()
  await tab.login('a')
  const reopened = await updateItself(tab)
  assert.equal(reopened.auth().user?.id, 'a')
  assert.deepEqual([reopened.titles(), memberSlots(), guestSlot()], [['손님 곡 1', '손님 곡 2'], [['손님 곡 1', '손님 곡 2']], []])

  newBrowser()
  const before = await guestTab() // 손님 → '로그인하기' → 로그인 화면이 새로 열림 → 로그인
  const loginScreen = await updateItself(before.tab)
  assert.equal(loginScreen.auth().mode, 'unauthenticated')
  await loginScreen.login('a')
  assert.deepEqual(loginScreen.titles(), ['손님 곡 1', '손님 곡 2'])
  await loginScreen.auth().logout()
  await loginScreen.login('b')
  assertProject(loginScreen.project(), EMPTY)
})

// ── 배포 전부터 있던 셋리스트 — 모든 계정이 같이 쓰던 칸 'porr-project' ─────────

const OLD_SLOT = 'porr-project'
const OLD_PROJECT = {
  songs: [{ id: 'song_1', ...song('예전 곡') }, { id: 'song_2', ...song('예전 곡 2') }],
  selectedSongId: 'song_2',
  templateId: '우리 교회 템플릿',
  settings: { maxLinesPerSlide: 4, maxCharsPerLine: 18, lyricsFontSize: 40 },
}
const OLD_TITLES = ['예전 곡', '예전 곡 2']
/** 예전 웹앱(zustand persist)이 저장한 모양 */
const saveOldProject = () => storage.setItem(OLD_SLOT, JSON.stringify({ state: OLD_PROJECT, version: 0 }))

test('배포 전부터 있던 셋리스트는 처음 들어온 계정이 통째로 이어 받는다 — 다음 계정과 손님은 빈 셋리스트', async () => {
  saveOldProject()
  cookie = 'a' // 로그인한 채로 새 화면을 연다
  const tab = await openTab()
  await tab.auth().checkSession()
  assertProject(tab.project(), OLD_PROJECT)
  assert.equal(storage.getItem(OLD_SLOT), null)

  await tab.auth().logout()
  await tab.login('b')
  assertProject(tab.project(), EMPTY)
  await tab.auth().logout()
  tab.auth().enterGuestMode()
  assertProject(tab.project(), EMPTY)

  const reloaded = await tab.reload()
  await reloaded.login('a')
  assertProject(reloaded.project(), OLD_PROJECT)
})

test('손님이 처음 들어오면 손님이 이어 받는다 — 로그인 화면만 열었을 때는 그대로 둔다', async () => {
  saveOldProject()
  const tab = await openTab()
  await tab.auth().checkSession()
  assert.equal(tab.auth().mode, 'unauthenticated')
  assert.deepEqual(savedTitles(OLD_SLOT), OLD_TITLES)
  tab.auth().enterGuestMode()
  assertProject(tab.project(), OLD_PROJECT)
  assert.equal(storage.getItem(OLD_SLOT), null)
})

test('새 칸에 옮겨진 것을 확인한 뒤에만 예전 칸을 지운다', async () => {
  newBrowser(key => key.startsWith('porr-project:')) // 새 칸을 만들 자리가 없다
  saveOldProject()
  cookie = 'a'
  for (const tab of [await openTab(), await openTab()]) { // 다시 열어도 이어 받는다
    await tab.auth().checkSession()
    assert.equal(tab.auth().mode, 'user')
    assertProject(tab.project(), OLD_PROJECT)
    assert.deepEqual(savedTitles(OLD_SLOT), OLD_TITLES)
  }
})

test('옮긴 뒤 배포 전에 연 탭이 예전 칸에 다시 써도 다음 계정이 이어 받지 않는다', async () => {
  saveOldProject()
  const tab = await openTab()
  await tab.login('a')
  tab.project().addSong(song('A의 새 곡'))
  saveOldProject() // 예전 화면이 아직 떠 있는 탭
  await tab.auth().logout()
  await tab.login('b')
  assertProject(tab.project(), EMPTY)
  await tab.login('a')
  assert.deepEqual(tab.titles(), [...OLD_TITLES, 'A의 새 곡'])
})

test('탭 두 개가 같이 열려 다른 탭이 먼저 옮겨도 이어 받은 셋리스트를 빈 것으로 덮지 않는다', async () => {
  for (let nth = 1; nth <= 3; nth++) { // 둘째 탭이 저장소를 nth번째로 읽는 순간에 첫 탭이 옮긴다
    newBrowser()
    saveOldProject()
    const [first, second] = [await openTab(), await openTab()]
    const reading = Object.getPrototypeOf(storage)
    const { getItem } = reading
    let reads = 0
    reading.getItem = function (this: Storage, key: string) {
      if (++reads === nth) first.openUserProject('a')
      return getItem.call(this, key)
    }
    const titles = second.openUserProject('a').getState().songs.map(s => s.title)
    assert.ok(reads > nth, `${nth}번째 읽기`)
    assert.deepEqual([titles, memberSlots(), storage.getItem(OLD_SLOT)], [OLD_TITLES, [OLD_TITLES], null], `${nth}번째 읽기`)
  }
})

// ── 저장소가 이상할 때 ────────────────────────────────────────────────────────

test('저장소가 막혀 있거나 가득 차도 로그인되고 셋리스트를 만들 수 있다', async () => {
  const breakStorage = [
    () => { setStorage('localStorage', 'blocked'); setStorage('sessionStorage', 'blocked') },
    () => { newBrowser(() => true); setStorage('sessionStorage', newStorage(() => true)) },
  ]
  for (const broken of breakStorage) {
    const tab = await openTab()
    broken()
    tab.auth().enterGuestMode()
    tab.project().addSong(song('손님의 곡'))
    assert.deepEqual(tab.titles(), ['손님의 곡'])
    await tab.auth().logout()
    await tab.login('a')
    tab.project().addSong(song('A의 곡'))
    assert.deepEqual([tab.auth().user?.id, tab.titles()], ['a', ['A의 곡']])
  }
})

test('저장된 것이 망가져 있으면 빈 셋리스트로 시작한다', async () => {
  for (const broken of ['{', 'null', '{"state":{}}', '[]']) {
    newBrowser()
    const tab = await openTab()
    await tab.login('a')
    const [slot] = Object.keys(storage)
    storage.setItem(slot, broken)
    storage.setItem(OLD_SLOT, broken)
    await tab.login('a')
    assertProject(tab.project(), EMPTY)
    tab.project().addSong(song('새 곡'))
    assert.deepEqual(memberSlots(), [['새 곡']])
  }
})
