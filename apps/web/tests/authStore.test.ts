// 로그인 상태 (store/authStore.ts) — npm test. 서버 대신 tests/fakeServer.ts
import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { useAuthStore } from '../src/store/authStore.ts'
import { fakeServer, later, type FakeServer } from './fakeServer.ts'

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
