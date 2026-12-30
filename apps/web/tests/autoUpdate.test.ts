// 배포 뒤 열려 있던 탭이 스스로 새로 열리는지 (lib/autoUpdate.ts) — npm test. 서버·시계·화면은 가짜다
import { beforeEach, mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { apiFetch, isReloadHeld } from '../src/api/client.ts'
import { downloadSheetFile, uploadSheet } from '../src/api/sheets.ts'
import { bundleOf, createAutoUpdate, takeGuestReload } from '../src/lib/autoUpdate.ts'
import { fakeServer, later, settle } from './fakeServer.ts'
import { newStorage, setStorage } from './fakeStorage.ts'

const MINUTE = 60_000

/** 빌드한 index.html — 묶음 이름만 다르다 */
const indexHtml = (name: string) => `<!doctype html>
<html lang="ko">
  <head>
    <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-0" crossorigin="anonymous"></script>
    <script type="module" crossorigin src="/assets/index-${name}.js"></script>
    <link rel="modulepreload" crossorigin href="/assets/authStore-${name}.js">
    <link rel="stylesheet" crossorigin href="/assets/index-${name}.css">
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`

/** 서버의 index.html. null이면 받지 못한다. 아직 오지 않은 답이면 Promise */
let served: string | null | Promise<string>
/** 서버에 물은 횟수 */
let asked: number

beforeEach(() => {
  mock.timers.reset()
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-30T09:00:00+09:00').getTime() })
  served = indexHtml('A')
  asked = 0
})

/** 묶음 name을 돌리는 탭. 같은 sessionStorage를 주면 그 탭을 새로 연 것이다 */
function openTab(name: string | null, { guest = false, session = newStorage() as Storage | 'blocked' } = {}) {
  setStorage('sessionStorage', session)
  const tab = {
    session,
    guest,
    /** 새로 열면 잃는 것이 있나 (cameBack이면 초점만 있어도) */
    holding: (() => false) as (cameBack: boolean) => boolean,
    reloads: 0,
  }
  const update = createAutoUpdate({
    bundle: name === null ? null : bundleOf(indexHtml(name)),
    fetchIndex: async () => { asked++; const html = await served; if (html === null) throw new Error('network'); return html },
    holding: cameBack => tab.holding(cameBack),
    isGuest: () => tab.guest,
    reload: () => { tab.reloads++ },
  })
  return Object.assign(tab, update)
}
const after = (ms: number) => mock.timers.tick(ms)

// ── 묶음 이름 ─────────────────────────────────────────────────────────────────

test('index.html에서 진입 js·css 이름을 찾는다 — 못 찾으면 null', () => {
  assert.equal(bundleOf(indexHtml('A')), '/assets/index-A.js /assets/index-A.css')
  // 화면의 문서를 글로 바꾸면 속성 모양이 조금 다르고, 나중에 붙은 조각이 섞여 있다
  const running = indexHtml('A').replaceAll(' crossorigin ', ' crossorigin="" ').replace('<!doctype html>\n', '')
    .replace('</head>', '<link rel="modulepreload" as="script" crossorigin="" href="/assets/GraphPage-Z.js"></head>')
  assert.equal(bundleOf(running), bundleOf(indexHtml('A')))
  const broken = [
    '', '<html><body>502 Bad Gateway</body></html>',
    '<!doctype html><html><head></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>', // 개발 서버
    indexHtml('A').slice(0, indexHtml('A').indexOf('</body>')), // 쓰는 중이라 잘린 파일
    indexHtml('A').replace(/<link rel="stylesheet".*\n/, ''),
  ]
  for (const html of broken) assert.equal(bundleOf(html), null, html.slice(0, 40))
})

// ── 새로 여는 때 ──────────────────────────────────────────────────────────────

test('화면이 새로 열릴 때(앱을 연 직후·페이지 이동·로그인·로그아웃) 묶음이 다르면 새로 연다 — 같으면 그대로', async () => {
  const same = openTab('A')
  await same.screenChanged()
  assert.deepEqual([same.reloads, asked], [0, 1])

  served = indexHtml('B')
  const tab = openTab('A')
  await tab.screenChanged()
  assert.equal(tab.reloads, 1)
  await tab.screenChanged() // 새로 열리는 중 — 두 번 부르지 않는다
  await tab.cameBack(60 * MINUTE)
  assert.equal(tab.reloads, 1)
})

test('되돌리는 배포도 따라간다 — 더 새것이 아니라 다르면', async () => {
  served = indexHtml('B')
  const tab = openTab('A')
  await tab.screenChanged()
  const updated = openTab('B', tab)
  await updated.screenChanged()
  assert.equal(updated.reloads, 0)

  served = indexHtml('A')
  after(10 * MINUTE)
  await updated.screenChanged()
  assert.equal(updated.reloads, 1)
})

test('떠나 있다가 돌아오면 30분이 넘었을 때만 바로 연다 — 아니면 다음에 화면이 바뀔 때', async () => {
  served = indexHtml('B')
  const long = openTab('A')
  await long.cameBack(30 * MINUTE)
  assert.equal(long.reloads, 1)

  const short = openTab('A')
  await short.cameBack(30 * MINUTE - 1)
  assert.equal(short.reloads, 0)
  await short.screenChanged()
  assert.equal(short.reloads, 1)
})

test('붙잡는 것이 있으면 기다렸다가, 다음 때에 없으면 연다', async () => {
  served = indexHtml('B')
  const tab = openTab('A')
  tab.holding = () => true
  await tab.screenChanged()
  await tab.cameBack(60 * MINUTE)
  assert.equal(tab.reloads, 0)
  tab.holding = cameBack => cameBack // 로그인 화면처럼 빈 칸에 초점만 있다 — 돌아왔을 때만 붙잡는다
  await tab.cameBack(60 * MINUTE)
  assert.equal(tab.reloads, 0)
  await tab.screenChanged()
  assert.equal(tab.reloads, 1)
})

test('묻는 사이에 창을 열었으면 기다린다', async () => {
  served = indexHtml('B')
  const tab = openTab('A')
  const checking = tab.screenChanged()
  tab.holding = () => true
  await checking
  assert.equal(tab.reloads, 0)
})

// ── 서버에 묻기 ───────────────────────────────────────────────────────────────

test('서버에는 5분에 한 번만 묻고, 그 사이에는 앞서 들은 답으로 정한다', async () => {
  const tab = openTab('A')
  await tab.screenChanged()
  served = indexHtml('B')
  for (let i = 0; i < 4; i++) { after(MINUTE); await tab.screenChanged(); await tab.cameBack(60 * MINUTE) }
  assert.deepEqual([asked, tab.reloads], [1, 0])
  after(MINUTE)
  await Promise.all([tab.screenChanged(), tab.cameBack(0), tab.screenChanged()]) // 한꺼번에 와도 한 번
  assert.deepEqual([asked, tab.reloads], [2, 1])

  asked = 0
  const waiting = openTab('A')
  await waiting.cameBack(0) // 다른 것을 알지만 아직 때가 아니다
  await waiting.screenChanged()
  assert.deepEqual([asked, waiting.reloads], [1, 1])
})

test('이번에 받지 못했으면 앞서 다른 것을 들었어도 열지 않는다 — 서버에 닿지 않는데 새로 열면 오류 화면이 된다. 다시 받으면 연다', async () => {
  const failures = [null, '', '<html>점검 중</html>', indexHtml('B').slice(0, 300)] // 못 받음 · 빈 답 · 오류 페이지 · 잘린 파일
  for (const reply of failures) {
    served = reply
    const tab = openTab('A')
    await tab.screenChanged()
    assert.equal(tab.reloads, 0)
  }

  served = indexHtml('B')
  const tab = openTab('A')
  await tab.cameBack(0) // 다른 것을 알지만 아직 때가 아니다
  for (const reply of failures) {
    served = reply
    after(6 * MINUTE)
    await tab.screenChanged()
    await tab.cameBack(60 * MINUTE)
    assert.equal(tab.reloads, 0)
  }
  served = indexHtml('B') // 다시 닿는다 — 다음에 물을 때 연다
  after(5 * MINUTE)
  await tab.screenChanged()
  assert.equal(tab.reloads, 1)
})

test('묻는 동안에는 앞서 들은 답으로 열지 않는다 — 연결이 나쁘면 답이 늦는다', async () => {
  served = indexHtml('B')
  const tab = openTab('A')
  await tab.cameBack(0)
  after(6 * MINUTE)
  let giveUp!: (e: Error) => void
  served = new Promise<string>((_, reject) => { giveUp = reject })
  const asking = tab.screenChanged()
  await tab.screenChanged() // 답을 기다리는 사이에 또 옮겼다
  assert.equal(tab.reloads, 0)
  giveUp(new Error('timeout'))
  await asking
  assert.equal(tab.reloads, 0)
})

test('돌리는 묶음을 모르면(개발 서버) 묻지도 않는다', async () => {
  served = indexHtml('B')
  const tab = openTab(null)
  await tab.screenChanged()
  await tab.cameBack(60 * MINUTE)
  assert.deepEqual([tab.reloads, asked], [0, 0])
})

// ── 되풀이하지 않기 ───────────────────────────────────────────────────────────

test('새로 열어도 옛 묶음이면 그 판으로는 다시 열지 않는다 — 다음 배포는 따라간다', async () => {
  served = indexHtml('B')
  const tab = openTab('A')
  await tab.screenChanged()
  for (let i = 0; i < 3; i++) {
    const stuck = openTab('A', tab) // 브라우저가 여전히 옛 화면을 준다
    await stuck.screenChanged()
    after(6 * MINUTE)
    await stuck.screenChanged()
    await stuck.cameBack(60 * MINUTE)
    assert.equal(stuck.reloads, 0)
  }
  served = indexHtml('C')
  const next = openTab('A', tab)
  await next.screenChanged()
  assert.equal(next.reloads, 1)
})

test('서버가 두 판을 번갈아 줘도 5분에 한 번 넘게 열지 않는다', async () => {
  let session: Storage | 'blocked' = newStorage()
  let reloads = 0
  for (let i = 0; i < 20; i++) {
    served = indexHtml(i % 2 ? 'A' : 'B')
    const tab = openTab(i % 2 ? 'B' : 'A', { session })
    await tab.screenChanged()
    reloads += tab.reloads
    session = tab.session
    after(1000)
  }
  assert.equal(reloads, 1)
})

test('적어 둘 곳이 없으면(저장소가 막히거나 가득 참) 스스로 열지 않는다', async () => {
  served = indexHtml('B')
  for (const session of ['blocked', newStorage(() => true)] as const) {
    const tab = openTab('A', { session })
    await tab.screenChanged()
    await tab.cameBack(60 * MINUTE)
    tab.chunkMissing()
    assert.equal(tab.reloads, 0)
  }
})

test('옛 조각을 못 받으면 한 번만 새로 연다 — 붙잡는 것이 있어도, 방금 스스로 열었어도', async () => {
  served = indexHtml('B')
  const first = openTab('A')
  await first.screenChanged()
  const tab = openTab('B', first)
  tab.holding = () => true
  tab.chunkMissing()
  assert.equal(tab.reloads, 1)
  const again = openTab('B', tab)
  again.chunkMissing()
  assert.equal(again.reloads, 0)
})

// ── 손님은 손님 그대로 ────────────────────────────────────────────────────────

test('손님인 채 스스로 새로 열면 한 번만 손님으로 돌아온다 — 회원이거나 손으로 새로고침하면 아니다', async () => {
  served = indexHtml('B')
  const guest = openTab('A', { guest: true })
  await guest.screenChanged()
  openTab('B', guest)
  assert.equal(takeGuestReload(), true)
  assert.equal(takeGuestReload(), false) // 그다음 손으로 새로고침

  const user = openTab('A')
  await user.screenChanged()
  openTab('B', user)
  assert.equal(takeGuestReload(), false)

  openTab('B', { session: 'blocked' })
  assert.equal(takeGuestReload(), false)
})

// ── 붙잡는 것이 스스로 알리는지 ───────────────────────────────────────────────

test('저장·올리기 요청과 파일 내려받기는 끝날 때까지 붙잡는다 — 읽기만 하는 요청은 아니다', async () => {
  const server = fakeServer()
  const requests: [string, () => Promise<unknown>, boolean][] = [
    ['/api/x', () => apiFetch('/api/x', { method: 'POST', body: '{}' }), true],
    ['/api/sheets/upload', () => uploadSheet(new FormData()), true],
    ['/api/sheets/1/download', () => downloadSheetFile('1'), true],
    ['/api/y', () => apiFetch('/api/y'), false],
  ]
  for (const [path, send, holds] of requests) {
    for (const reply of [{ status: 500, body: {} }, new Error('network')]) { // 실패해도 놓는다
      const answer = later()
      server.on(path, answer.route)
      const sent = assert.rejects(send())
      await settle()
      assert.equal(isReloadHeld(), holds, path)
      answer.reply(reply)
      await sent
      assert.equal(isReloadHeld(), false, path)
    }
  }
})


test('화면을 덮는 창은 모두 role="dialog"로 알린다 — 열려 있는 동안 새로 열지 않게', () => {
  const src = new URL('../src/', import.meta.url)
  let windows = 0
  for (const file of readdirSync(src, { recursive: true, encoding: 'utf-8' }).filter(f => f.endsWith('.tsx'))) {
    const code = readFileSync(new URL(file, src), 'utf-8')
    // 창 하나는 배경(fixed inset-0) 다음에 여는 상자 하나다
    const backdrops = code.split('fixed inset-0').slice(1)
    windows += backdrops.length
    backdrops.forEach((rest, i) => {
      const box = rest.slice(0, rest.indexOf('<h') === -1 ? 900 : rest.indexOf('<h'))
      assert.match(box, /role="dialog"\s+aria-modal="true"/, `${file}의 ${i + 1}번째 창`)
    })
  }
  assert.ok(windows >= 18, `창 ${windows}곳`)
})
