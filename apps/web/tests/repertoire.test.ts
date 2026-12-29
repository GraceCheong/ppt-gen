// 레파토리 글 파서 (lib/repertoire.ts) — 캘린더 '셋리스트 기록'과 작업 화면 '목록 붙여넣기'가 같이 쓴다
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeSeq, parseRepertoireLine, parseRepertoireText } from '../src/lib/repertoire.ts'

test("'제목 순서' · '순서 제목' · 제목만", () => {
  const song = (title: string, sequence: string) => ({ title, sequence })
  assert.deepEqual(parseRepertoireLine('한나의노래 i-v-c-o'), song('한나의노래', 'I-V-C-O'))
  assert.deepEqual(parseRepertoireLine('i-v-c-o 한나의노래'), song('한나의노래', 'I-V-C-O'))
  assert.deepEqual(parseRepertoireLine('  거룩 영원히  V1 C V2 '), song('거룩 영원히', 'V1-C-V2'))
  assert.deepEqual(parseRepertoireLine('주님의 선하심'), song('주님의 선하심', ''))
  assert.deepEqual(parseRepertoireLine('Oceans v-c'), song('Oceans', 'V-C'))
  assert.equal(parseRepertoireLine('   '), null)
})

test('빈 줄은 건너뛰고 줄 순서대로', () => {
  assert.deepEqual(parseRepertoireText('은혜\r\n\n한나의노래 v-c\n'), [
    { title: '은혜', sequence: '' },
    { title: '한나의노래', sequence: 'V-C' },
  ])
  assert.deepEqual(parseRepertoireText(' \n '), [])
})

test('순서 표기 맞추기', () => {
  assert.equal(normalizeSeq('i-v c  o'), 'I-V-C-O')
  assert.equal(normalizeSeq('pc-INTER-v1'), 'Pc-Inter-V1')
  assert.equal(normalizeSeq('  '), '')
})
