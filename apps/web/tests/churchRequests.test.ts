// 새 교회 가입 신청 수 (lib/churchRequests.ts) — 머리글의 '회원 관리' 옆 숫자
import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { churchRequestsQuery } from '../src/lib/churchRequests.ts'
import { fakeServer, settle, type FakeServer } from './fakeServer.ts'

const PATH = '/auth/admin/church-requests'
const requests = (n: number) => ({ body: { requests: Array.from({ length: n }, (_, i) => ({ id: `r${i}`, church: `새교회${i}` })) } })

let server: FakeServer
beforeEach(() => { server = fakeServer(); server.on(PATH, requests(2)) })

/** 머리글(useQuery)처럼 구독한다 — 받은 신청 수를 돌려주는 함수 */
function watch(client: QueryClient, isAdmin: boolean): () => number {
  const observer = new QueryObserver(client, churchRequestsQuery(isAdmin))
  observer.subscribe(() => {})
  return () => observer.getCurrentResult().data?.length ?? 0
}

test('관리자만 신청 목록을 부른다', async () => {
  watch(new QueryClient(), false)
  await settle()
  assert.equal(server.count(PATH), 0)

  const pending = watch(new QueryClient(), true)
  await settle()
  assert.equal(server.count(PATH), 1)
  assert.equal(pending(), 2)
})

test('회원 관리에서 승인·거절해 다시 받으면 머리글 숫자도 바로 바뀐다', async () => {
  const client = new QueryClient()
  const pending = watch(client, true)
  await settle()
  server.on(PATH, requests(1))
  await client.fetchQuery({ ...churchRequestsQuery(true), staleTime: 0 })  // AdminPage의 loadUsers
  assert.equal(pending(), 1)
  server.on(PATH, requests(0))
  await client.fetchQuery({ ...churchRequestsQuery(true), staleTime: 0 })
  assert.equal(pending(), 0)
  client.clear()
})
