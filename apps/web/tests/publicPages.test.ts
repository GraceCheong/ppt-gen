// 공개 글과 공개 페이지 주소 (content/, constants/site.ts, deploy/Caddyfile) — npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { GUIDES, findGuide, nextGuides } from '../src/content/guides/index.ts'
import { FAQ } from '../src/content/faq.ts'
import { appRedirectUrl, isUnknownPublicPath } from '../src/constants/site.ts'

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
