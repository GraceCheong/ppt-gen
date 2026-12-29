// 로그인 상태 (store/authStore.ts) — npm test. 서버 대신 tests/fakeServer.ts
import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { useAuthStore } from '../src/store/authStore.ts'
import { fakeServer, type FakeServer } from './fakeServer.ts'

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
