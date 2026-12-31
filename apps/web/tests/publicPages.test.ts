// 공개 글과 공개 페이지 주소 (content/, constants/site.ts, deploy/Caddyfile) — npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { GUIDES, findGuide, nextGuides } from '../src/content/guides/index.ts'
import { FAQ } from '../src/content/faq.ts'
import { APP_AD_SLOT, appRedirectUrl, hasAds, isUnknownPublicPath } from '../src/constants/site.ts'
import { loadAdScript } from '../src/lib/adScript.ts'

const PAGES = new Set(['/', '/guide', '/faq', '/about', '/privacy', '/terms', ...GUIDES.map(g => `/guide/${g.slug}`)])

test('글 주소는 겹치지 않고 주소에 쓸 수 있는 글자만 쓴다', () => {
  assert.equal(new Set(GUIDES.map(g => g.slug)).size, GUIDES.length)
  for (const g of GUIDES) assert.match(g.slug, /^[a-z0-9-]+$/)
})

test('글과 자주 묻는 질문 속 안쪽 링크는 있는 페이지로 간다', () => {
  const text = JSON.stringify([GUIDES, FAQ])
  const links = [...text.matchAll(/\]\((\/[^)]*)\)/g)].map(m => m[1])
  assert.ok(links.length > 5)
  for (const link of links) assert.ok(PAGES.has(link), link)
})

test('글에 넣은 그림 파일이 있다', () => {
  for (const block of GUIDES.flatMap(g => g.body)) {
    if (block.type === 'image') assert.ok(existsSync(new URL(`../public${block.src}`, import.meta.url)), block.src)
  }
})

test('이어서 읽기는 같은 묶음의 다른 글 3편', () => {
  for (const g of GUIDES) {
    const next = nextGuides(g)
    assert.equal(new Set(next.map(n => n.slug)).size, 3)
    assert.ok(next.every(n => n.category === g.category && n.slug !== g.slug))
  }
  assert.equal(findGuide('none'), undefined)
})

test('루트 도메인: 앱 화면은 앱 주소로, 모르는 주소는 404 — porr은 예전대로', () => {
  const at = (hostname: string, pathname: string) => ({ hostname, pathname, search: '', hash: '' })
  for (const path of ['/app', '/graph/staff', '/signup/kakao']) {
    assert.equal(isUnknownPublicPath(at('sccatempo.app', path)), false)
    assert.equal(appRedirectUrl(at('sccatempo.app', path)), `https://porr.sccatempo.app${path}`)
  }
  assert.equal(isUnknownPublicPath(at('sccatempo.app', '/nope')), true)
  assert.equal(isUnknownPublicPath(at('porr.sccatempo.app', '/nope')), false)
})

test('Caddyfile의 앱 화면 경로가 site.ts의 APP_PATHS와 같다', () => {
  const caddy = readFileSync(new URL('../../../deploy/Caddyfile', import.meta.url), 'utf8')
  const site = readFileSync(new URL('../src/constants/site.ts', import.meta.url), 'utf8')
  const inSite = [...site.match(/APP_PATHS = new Set\(\[([^\]]*)\]/)![1].matchAll(/'([^']+)'/g)].map(m => m[1])
  const lines = [...caddy.matchAll(/not path (.*)/g)].map(m => m[1].split(' ')).flat()
  for (const path of inSite) assert.ok(lines.includes(`/${path}`), path)
})

test('광고 코드는 공개 글 페이지에만 — index.html(앱 화면)에는 없다', () => {
  for (const path of ['/', '/guide', '/faq', '/about', ...GUIDES.map(g => `/guide/${g.slug}`)]) assert.ok(hasAds(path), path)
  for (const path of ['/privacy', '/terms', '/404', '/app', '/signup/kakao']) assert.ok(!hasAds(path), path)
  assert.doesNotMatch(readFileSync(new URL('../index.html', import.meta.url), 'utf8'), /adsbygoogle\.js/)
})

test('작업 화면: 광고 단위 ID가 비어 있고, 스크립트는 한 번만 넣는다', () => {
  assert.equal(APP_AD_SLOT, '')
  const added: { src?: string }[] = []
  const doc = {
    querySelector: () => added[0] ?? null,
    createElement: () => ({}),
    head: { appendChild: (el: { src?: string }) => added.push(el) },
  } as unknown as Document
  loadAdScript(doc)
  loadAdScript(doc)
  assert.equal(added.length, 1)
  assert.match(added[0].src!, /adsbygoogle\.js\?client=ca-pub-/)
})

test('Caddyfile: 앱 주소는 광고가 있는 공개 글을 모두 sccatempo.app으로 보낸다', () => {
  const caddy = readFileSync(new URL('../../../deploy/Caddyfile', import.meta.url), 'utf8')
  const porr = caddy.slice(caddy.indexOf('\nporr.sccatempo.app {'), caddy.indexOf('\nsccatempo.app {'))
  const moved = /@articles path (.+)/.exec(porr)![1].split(' ')
  for (const page of [...PAGES].filter(p => p !== '/' && hasAds(p))) {
    assert.ok(moved.some(m => m.endsWith('/*') ? page.startsWith(m.slice(0, -1)) : page === m), page)
  }
  // 첫 주소와 미리 그린 첫 화면 파일도 앱 주소에서는 내주지 않는다
  assert.match(porr, /redir @home_visitor https:\/\/sccatempo\.app\/ 302/)
  assert.match(porr, /redir \/home\.html https:\/\/sccatempo\.app\/ 301/)
})
