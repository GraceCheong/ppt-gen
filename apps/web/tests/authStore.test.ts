// 로그인 상태 (store/authStore.ts) — npm test. 서버 대신 tests/fakeServer.ts
import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { apiFetch } from '../src/api/client.ts'
import { downloadSheetFile, downloadSheetsBySongKey, uploadSheet } from '../src/api/sheets.ts'
import { uploadTemplate } from '../src/api/templates.ts'
import { useAuthStore } from '../src/store/authStore.ts'
import { fakeServer, later, settle, type FakeServer } from './fakeServer.ts'

// 로그인·가입 응답 — 서버(auth.py)처럼 is_admin 등이 없다
const SU = { id: 'su', church: '가교회', nickname: '관리', email: 'a@example.com' }
const SU_FULL = { ...SU, is_admin: true, has_password: true, login_method: 'password', kakao_linked: false, kakao_nickname: '' }
const SIGNUP = { church: '', nickname: '관리', id: 'su', pw: 'password', email: 'a@example.com', invite_code: 'ABCD2345' }

const auth = () => useAuthStore.getState()
const me = (user: unknown) => ({ body: { mode: user ? 'user' : 'guest', user, kakao_enabled: true } })

let server: FakeServer
beforeEach(() => {
  useAuthStore.setState({ mode: 'unauthenticated', user: null, kakaoEnabled: false })
  server = fakeServer()
  server.on('/auth/login', { body: { ok: true, user: SU } })
  server.on('/auth/signup', { body: { ok: true, user: SU } })
  server.on('/auth/logout', { body: { ok: true } })
  server.on('/auth/kakao/signup', { body: { ok: true } })
  server.on('/auth/me', me(SU_FULL))
})

test('로그인·가입 직후 관리자 여부까지 있는 회원 정보를 쓴다', async () => {
  await auth().login('su', 'pw')
  assert.equal(auth().mode, 'user')
  assert.deepEqual(auth().user, SU_FULL)

  useAuthStore.setState({ mode: 'unauthenticated', user: null })
  await auth().signup(SIGNUP)
  assert.equal(auth().mode, 'user')
  assert.deepEqual(auth().user, SU_FULL)
})

test('회원 정보를 다시 받지 못해도 로그인된다 — 로그인 응답의 회원 정보로', async () => {
  for (const reply of [new Error('network'), { status: 502 }, me(null)]) {
    useAuthStore.setState({ mode: 'unauthenticated', user: null })
    server.on('/auth/me', reply)
    await auth().login('su', 'pw')
    assert.equal(auth().mode, 'user')
    assert.deepEqual(auth().user, SU)
  }
})

test('로그인에 실패하면 로그인 화면에 남고 서버 오류를 그대로 던진다', async () => {
  server.on('/auth/login', { status: 401, body: { detail: '로그인 정보가 올바르지 않습니다.' } })
  await assert.rejects(auth().login('su', 'x'), { message: '[401] 로그인 정보가 올바르지 않습니다.' })
  assert.equal(auth().mode, 'unauthenticated')
  assert.equal(server.count('/auth/me'), 0)
})

const HISTORY = ['history']

/** 지금 계정의 캐시에 이력을 넣고, change로 계정을 바꾼 뒤 새 캐시에 남아 있는지 */
async function historyAfter(change: () => unknown): Promise<unknown> {
  const before = auth().queryClient
  before.setQueryData(HISTORY, '앞 계정 이력')
  await change()
  assert.notEqual(auth().queryClient, before)
  assert.equal(before.getQueryData(HISTORY), undefined) // 예전 캐시도 비운다
  return auth().queryClient.getQueryData(HISTORY)
}

test('로그인·가입(카카오 포함)·로그아웃·손님으로 계정이 바뀌면 화면 캐시를 비운다', async () => {
  assert.equal(await historyAfter(() => auth().login('su', 'pw')), undefined)
  assert.equal(await historyAfter(() => auth().logout()), undefined)
  assert.equal(await historyAfter(() => auth().signup(SIGNUP)), undefined)
  assert.equal(await historyAfter(() => auth().logout()), undefined)
  assert.equal(await historyAfter(() => auth().kakaoSignup({ church: '', nickname: '관리' })), undefined)
  assert.equal(auth().mode, 'user')
  assert.equal(await historyAfter(() => auth().logout()), undefined)
  assert.equal(await historyAfter(() => auth().enterGuestMode()), undefined)
  assert.equal(auth().mode, 'guest')
})

test('로그인에 실패하거나 이메일만 바꾸면 캐시는 그대로다', async () => {
  const { queryClient } = auth()
  server.on('/auth/login', { status: 401, body: { detail: '로그인 정보가 올바르지 않습니다.' } })
  await assert.rejects(auth().login('su', 'x'))
  assert.equal(auth().queryClient, queryClient)

  useAuthStore.setState({ mode: 'user', user: SU })
  server.on('/auth/email', { body: { ok: true, email: 'b@example.com' } })
  await auth().updateEmail('b@example.com')
  assert.equal(auth().user?.email, 'b@example.com')
  assert.equal(auth().queryClient, queryClient)
})

test('앞 계정이 보낸 요청이 늦게 끝나도 새 계정 캐시·회원 정보에 들어가지 않는다', async () => {
  await auth().login('su', 'pw')
  const before = auth().queryClient
  const list = later()
  const fetching = before.fetchQuery({ queryKey: HISTORY, queryFn: async () => (await list.route(), '앞 계정 이력') }).catch(() => {})
  const refresh = later()
  server.on('/auth/me', refresh.route)
  const refreshing = auth().refreshUser()
  const email = later()
  server.on('/auth/email', email.route)
  const updating = auth().updateEmail('old@example.com')

  await auth().logout()
  const other = { id: 'b', church: '나교회', nickname: '나', email: 'n@example.com', is_admin: false }
  server.on('/auth/login', { body: { ok: true, user: other } })
  server.on('/auth/me', me(other))
  await auth().login('b', 'pw')

  list.reply({})
  refresh.reply(me(SU_FULL))
  email.reply({ body: { ok: true, email: 'old@example.com' } })
  await Promise.all([fetching, refreshing, updating])
  before.setQueryData(HISTORY, '앞 계정 이력') // useMutation의 onSuccess는 그 화면이 쓰던 예전 캐시에 쓴다
  assert.equal(auth().queryClient.getQueryData(HISTORY), undefined)
  assert.deepEqual(auth().user, other)
})

const EXPIRED = { status: 401, body: { detail: '로그인이 필요합니다.' } }

/** 로그인한 상태에서 시작한다 — 로그인하면서 부른 /auth/me는 세지 않게 새 서버로 */
async function signedIn() {
  await auth().login('su', 'pw')
  server = fakeServer()
  server.on('/api/x', EXPIRED)
}

test('로그인이 끊긴 401이면 로그인 화면으로 — 여러 개가 한꺼번에 와도 한 번만 확인한다', async () => {
  await signedIn()
  const before = auth().queryClient
  before.setQueryData(HISTORY, '앞 계정 이력')
  server.on('/auth/me', me(null))
  await Promise.all([1, 2, 3].map(() => assert.rejects(apiFetch('/api/x'), { message: '[401] 로그인이 필요합니다.' })))
  await settle()
  assert.equal(auth().mode, 'unauthenticated')
  assert.equal(auth().user, null)
  assert.equal(auth().queryClient.getQueryData(HISTORY), undefined)
  assert.equal(server.count('/auth/me'), 1)
})

test('현재 비밀번호가 틀린 401이면 로그인은 그대로, 서버 오류를 던진다', async () => {
  await signedIn()
  const { queryClient } = auth()
  server.on('/auth/me', me(SU_FULL))
  server.on('/auth/password', { status: 401, body: { detail: '현재 비밀번호가 올바르지 않습니다.' } })
  await assert.rejects(auth().changePassword('x', 'newpassword'), { message: '[401] 현재 비밀번호가 올바르지 않습니다.' })
  await settle()
  assert.equal(auth().mode, 'user')
  assert.deepEqual(auth().user, SU_FULL)
  assert.equal(auth().queryClient, queryClient)
})

test('다시 확인하지 못하면(네트워크·서버 오류) 로그인 상태로 두고, 다음 401에서 다시 확인한다', async () => {
  await signedIn()
  // /auth/me가 401이어도 자기 자신을 다시 부르지 않는다
  const failures = [new Error('network'), { status: 502 }, { status: 401 }]
  for (const [i, reply] of failures.entries()) {
    server.on('/auth/me', reply)
    await assert.rejects(apiFetch('/api/x'))
    await settle()
    assert.equal(auth().mode, 'user')
    assert.equal(server.count('/auth/me'), i + 1)
  }
  server.on('/auth/me', me(null))
  await assert.rejects(apiFetch('/api/x'))
  await settle()
  assert.equal(auth().mode, 'unauthenticated')
})

test('손님 모드와 로그인 화면은 401을 받아도 그대로다', async () => {
  server.on('/api/x', EXPIRED)
  for (const mode of ['guest', 'unauthenticated'] as const) {
    useAuthStore.setState({ mode, user: null })
    await assert.rejects(apiFetch('/api/x'))
    await settle()
    assert.equal(auth().mode, mode)
  }
  assert.equal(server.count('/auth/me'), 0)
})

test('다른 탭에서 다른 계정으로 로그인했으면 그 계정과 새 캐시로 바꾼다', async () => {
  await signedIn()
  const { queryClient } = auth()
  const other = { id: 'b', church: '나교회', nickname: '나', is_admin: false }
  server.on('/auth/me', me(other))
  await assert.rejects(apiFetch('/api/x'))
  await settle()
  assert.equal(auth().mode, 'user')
  assert.deepEqual(auth().user, other)
  assert.notEqual(auth().queryClient, queryClient)
})

test('확인하는 사이 다시 로그인했으면 늦게 온 답으로 내보내지 않는다', async () => {
  await signedIn()
  const recheck = later()
  server.on('/auth/me', recheck.route)
  await assert.rejects(apiFetch('/api/x'))
  server.on('/auth/logout', { body: { ok: true } })
  await auth().logout()
  server.on('/auth/login', { body: { ok: true, user: SU } })
  server.on('/auth/me', me(SU_FULL))
  await auth().login('su', 'pw')
  recheck.reply(me(null))
  await settle()
  assert.equal(auth().mode, 'user')
  assert.deepEqual(auth().user, SU_FULL)
})

test('apiFetch를 거치지 않는 올리기·내려받기의 401도 확인한다', async () => {
  const file = new File(['x'], 'x.pptx')
  const requests: [string, () => Promise<unknown>][] = [
    ['/api/sheets/upload', () => uploadSheet(new FormData())],
    ['/api/sheets/1/download', () => downloadSheetFile('1')],
    ['/api/sheets/by-song/a/download?key_root=C&key_mode=major', () => downloadSheetsBySongKey('a', 'C', 'major')],
    ['/api/templates/upload', () => uploadTemplate(file)],
  ]
  for (const [path, request] of requests) {
    server.on('/auth/login', { body: { ok: true, user: SU } })
    server.on('/auth/me', me(SU_FULL))
    await signedIn()
    server.on(path, EXPIRED)
    server.on('/auth/me', me(null))
    await assert.rejects(request())
    await settle()
    assert.equal(auth().mode, 'unauthenticated', path)
  }
})
