// 작업 화면 '목록 붙여넣기' (lib/setlistPaste.ts, api/lyrics.ts의 fetchLyricsByTitle, projectStore의 addSongs)
import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { fetchLyricsByTitle } from '../src/api/lyrics.ts'
import { songsFromPaste } from '../src/lib/setlistPaste.ts'
import type { LyricsCatalogItem } from '../src/types/lyrics.ts'
import { fakeServer } from './fakeServer.ts'

const item = (title: string, sequence: string, lyrics: string): LyricsCatalogItem =>
  ({ title, song_title: title, sequence, lyrics, source: 'manual', updated_at_utc: '' })
// 서버(/api/lyrics/by-title)처럼 띄어쓰기를 무시하고, 합친 곡의 옛 이름도 따른다
const SONGS: Record<string, LyricsCatalogItem> = {
  한나의노래: item('한나의 노래', 'I-V-C-O', '첫 가사'),
  거룩영원히: item('거룩 영원히', '', '둘째 가사'),
  은혜: item('은혜', 'V-C', '셋째 가사'),
  waymaker: item('Way Maker', 'V-C-B', '넷째 가사'),
}
const OLD_NAMES: Record<string, string> = { 옛한나: '한나의노래' }
let asked: string[]
const find = async (title: string) => {
  asked.push(title)
  const key = title.replace(/[\s_]+/g, '').toLowerCase()
  return SONGS[OLD_NAMES[key] ?? key] ?? null
}
/** 붙여넣은 결과를 '제목 순서'로 — 가사가 없으면 앞에 '?' */
const paste = async (text: string) =>
  (await songsFromPaste(text, find)).map(s => `${s.lyrics ? '' : '?'}${s.title}${s.sequence ? ` ${s.sequence}` : ''}`)

beforeEach(() => { asked = [] })

test('세 형식을 줄 순서대로 — 순서는 줄에 적힌 것이 먼저, 없으면 DB의 것', async () => {
  assert.deepEqual(await paste('은혜 v-b\n\ni-v-c 거룩 영원히\n한나의노래\r\n은혜'), [
    '은혜 V-B', '거룩 영원히 I-V-C', '한나의 노래 I-V-C-O', '은혜 V-C',
  ])
  // 한 줄에 한 번, 같은 제목은 한 번만 묻는다
  assert.deepEqual(asked.toSorted(), ['거룩 영원히', '은혜', '한나의노래'].toSorted())
})

test('띄어쓰기만 다른 제목·합친 곡의 옛 이름도 같은 곡', async () => {
  assert.deepEqual(await paste('한 나의노래\n거룩영원히\n옛 한나 v-c'), ['한나의 노래 I-V-C-O', '거룩 영원히', '한나의 노래 V-C'])
})

test('모르는 곡은 적힌 제목으로', async () => {
  assert.deepEqual(await paste('새노래 v1-c\n새 찬양'), ['?새노래 V1-C', '?새 찬양'])
})

test('영어 제목의 끝 단어를 진행 순서로 보지 않는다', async () => {
  assert.deepEqual(await paste('Way Maker\nWay Maker v-c\nGoodness of God\nWho Am I\n10,000 Reasons'), [
    'Way Maker V-C-B', 'Way Maker V-C', '?Goodness of God', '?Who Am I', '?10,000 Reasons',
  ])
})

test('번호·글머리와 괄호 메모', async () => {
  assert.deepEqual(await paste('1. 은혜\n2)은혜 v-c-b\n(3) 은혜\n④ 은혜\n5️⃣ 은혜\n- 은혜\n6 은혜'), [
    '은혜 V-C', '은혜 V-C-B', '은혜 V-C', '은혜 V-C', '은혜 V-C', '은혜 V-C', '은혜 V-C',
  ])
  assert.deepEqual(await paste('은혜 (G)\n은혜 [Bm] v-b\n은혜 v-b (G)\n은혜 (v-c-b)\n새노래 (G)'), [
    '은혜 V-C', '은혜 V-B', '은혜 V-B', '은혜 V-C-B', '?새노래 (G)',
  ])
})

test('제목 줄 + 순서 줄 (예전 레파토리 글)', async () => {
  assert.deepEqual(await paste('1. 한나의 노래\nI-V1-V2-C\n\n2) 은혜\n새노래\nv1 c v2\nWay Maker\nv-c'), [
    '한나의 노래 I-V1-V2-C', '은혜 V-C', '?새노래 V1-C-V2', 'Way Maker V-C',
  ])
  // 위 줄에 순서가 이미 있으면 따로 둔다 — 조용히 버리지 않는다
  assert.deepEqual(await paste('은혜 v-b\nv-c'), ['은혜 V-B', '?v-c'])
})

test('빈 글이면 아무 곡도 없다', async () => {
  assert.deepEqual(await paste(' \n\n- '), [])
  assert.deepEqual(asked, [])
})

test('찾다가 실패하면 던진다 — 가사 없는 곡으로 들어가지 않게', async () => {
  const flaky = async (title: string) => { if (title === '은혜') throw new Error('[502] 서버 오류'); return find(title) }
  await assert.rejects(songsFromPaste('한나의노래\n은혜', flaky), /502/)
})

test('제목으로 찾기 — 없는 곡(404)만 null, 다른 오류는 던진다', async () => {
  const server = fakeServer()
  const url = `/api/lyrics/by-title?title=${encodeURIComponent('은혜')}`
  server.on(url, { body: SONGS.은혜 })
  assert.deepEqual(await fetchLyricsByTitle('은혜'), SONGS.은혜)
  server.on(url, { status: 404, body: { detail: "'은혜' 가사를 찾을 수 없습니다." } })
  assert.equal(await fetchLyricsByTitle('은혜'), null)
  server.on(url, { status: 500, body: { detail: '가사 조회 실패' } })
  await assert.rejects(fetchLyricsByTitle('은혜'), /500/)
  server.on(url, new Error('network'))
  await assert.rejects(fetchLyricsByTitle('은혜'), /network/)
})

test('지금 셋리스트 뒤에 순서대로 붙이고 붙인 첫 곡을 고른다', async () => {
  const stored = new Map<string, string>()
  globalThis.localStorage = {
    getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => { stored.set(k, v) }, removeItem: (k: string) => { stored.delete(k) },
  } as Storage
  const { useProjectStore } = await import('../src/store/projectStore.ts')
  const store = () => useProjectStore.getState()
  store().addSong({ title: '원래 곡', sequence: 'V', lyrics: '원래 가사' })
  store().addSongs(await songsFromPaste('은혜\n새노래', find))
  assert.deepEqual(store().songs.map(s => s.title), ['원래 곡', '은혜', '새노래'])
  assert.equal(store().songs.find(s => s.id === store().selectedSongId)?.title, '은혜')
  assert.equal(new Set(store().songs.map(s => s.id)).size, 3)
  const before = store().songs
  store().addSongs([])
  assert.equal(store().songs, before)
})
