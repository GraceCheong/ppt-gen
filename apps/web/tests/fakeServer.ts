// 로그인 상태 테스트(authStore.test.ts 등)용 가짜 서버 — globalThis.fetch를 바꿔 두고 주소마다 답을 정한다.
// 이름이 *.test.ts가 아니라 npm test가 따로 돌리지 않는다.

export type Reply = { status?: number; body?: unknown } | Error
type Route = Reply | (() => Reply | Promise<Reply>)

export interface FakeServer {
  /** '/auth/me' 같은 주소의 답을 정한다. Error면 네트워크 오류 */
  on: (path: string, route: Route) => void
  /** 그 주소로 온 요청 수 */
  count: (path: string) => number
}

export function fakeServer(): FakeServer {
  const routes = new Map<string, Route>()
  const calls: string[] = []
  globalThis.fetch = (async (input: string | URL | Request) => {
    const path = String(input)
    calls.push(path)
    const route = routes.get(path)
    if (!route) throw new Error(`정하지 않은 주소: ${path}`)
    const reply = typeof route === 'function' ? await route() : route
    if (reply instanceof Error) throw reply
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status ?? 200 })
  }) as typeof fetch
  return {
    on: (path, route) => { routes.set(path, route) },
    count: path => calls.filter(c => c === path).length,
  }
}

/** 답을 나중에 주는 주소 — 늦게 도착하는 응답 */
export function later(): { route: () => Promise<Reply>; reply: (r: Reply) => void } {
  let reply!: (r: Reply) => void
  const promise = new Promise<Reply>(resolve => { reply = resolve })
  return { route: () => promise, reply }
}

/** 밀려 있는 비동기 작업을 끝낸다 */
export const settle = () => new Promise<void>(resolve => { setTimeout(resolve, 5) })
