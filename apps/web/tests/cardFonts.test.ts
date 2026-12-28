// 공유 이미지 글꼴 (lib/cardFonts.ts) — npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import {
  STAFF_CARD_FONT,
  SYSTEM_CARD_FONT,
  YEAR_CARD_FONT,
  cardFontFamily,
  loadCardFont,
  type CardFont,
} from '../src/lib/cardFonts.ts'

test('일정표는 나눔스퀘어라운드 R·B·EB, 연간 결산은 마루 부리 Regular·SemiBold·Bold — 파일과 라이선스가 public/fonts에', () => {
  assert.deepEqual(STAFF_CARD_FONT.faces.map(f => f.weight), [400, 700, 800])
  assert.deepEqual(YEAR_CARD_FONT.faces.map(f => f.weight), [400, 600, 700])
  for (const { file } of [...STAFF_CARD_FONT.faces, ...YEAR_CARD_FONT.faces]) {
    const path = new URL(`../public/fonts/${file}`, import.meta.url)
    assert.ok(existsSync(path), file)
    assert.equal(readFileSync(path).subarray(0, 4).toString('latin1'), 'wOF2', file)
  }
  const license = readFileSync(new URL('../public/fonts/OFL.txt', import.meta.url), 'utf8')
  assert.match(license, /SIL Open Font License, Version 1\.1/)
  assert.match(license, /NanumSquareRound/)
  assert.match(license, /MaruBuri/)
})

function testFont(family: string): CardFont {
  return { family, faces: [{ file: 'a.woff2', weight: 400 }, { file: 'b.woff2', weight: 700 }] }
}

test('다 받으면 고른 글꼴, 그다음 시스템 글꼴 — 굵기마다 /fonts/의 파일 하나씩', async () => {
  const calls: string[] = []
  const family = await loadCardFont(testFont('T ok'), {
    loadFace: async (name, url, weight) => {
      calls.push(`${name}|${url}|${weight}`)
    },
  })
  assert.equal(family, `"T ok", ${SYSTEM_CARD_FONT}`)
  assert.deepEqual(calls, ['T ok|/fonts/a.woff2|400', 'T ok|/fonts/b.woff2|700'])
})

test('하나라도 못 받으면 시스템 글꼴로 그리고, 다음에 열 때 다시 받는다', async () => {
  const font = testFont('T fail')
  let tries = 0
  const family = await loadCardFont(font, {
    loadFace: async (_name, url) => {
      tries++
      if (url.endsWith('b.woff2')) throw new Error('network')
    },
  })
  assert.equal(family, SYSTEM_CARD_FONT)
  assert.equal(tries, 2)
  assert.equal(await loadCardFont(font, { loadFace: async () => {} }), cardFontFamily(font))
})

test('오래 걸리면 시스템 글꼴로 그리고, 다 받은 뒤에 열면 다시 받지 않고 고른 글꼴', async () => {
  const font = testFont('T slow')
  let finish = () => {}
  const slow = new Promise<void>(resolve => {
    finish = resolve
  })
  assert.equal(await loadCardFont(font, { loadFace: () => slow, timeoutMs: 20 }), SYSTEM_CARD_FONT)
  finish()
  const again = await loadCardFont(font, { loadFace: () => Promise.reject(new Error('다시 받으면 안 된다')), timeoutMs: 20 })
  assert.equal(again, cardFontFamily(font))
})
