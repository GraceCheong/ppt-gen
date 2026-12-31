import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { createLyricsDraft } from '../src/lib/lyricsDraft.ts'

function setup() {
  const saved: [string, string][] = []
  return { saved, draft: createLyricsDraft((id, lyrics) => saved.push([id, lyrics])) }
}

test('입력이 멈추면 그 곡에 한 번 저장한다', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const { saved, draft } = setup()
  draft.type('a', '첫')
  draft.type('a', '첫 줄')
  mock.timers.tick(400)
  draft.flush()
  assert.deepEqual(saved, [['a', '첫 줄']])
  mock.timers.reset()
})

test('입력하지 않은 칸을 눌렀다 나오면 아무것도 저장하지 않는다', () => {
  const { saved, draft } = setup()
  draft.flush()
  assert.deepEqual(saved, [])
})

test('찾아 온 가사로 바꿀 때 그 곡에 입력하던 것만 버린다', () => {
  const { saved, draft } = setup()
  draft.type('b', '다른 곡 입력')
  draft.drop('a')
  assert.equal(draft.has('b'), true)
  draft.drop('b')
  draft.flush()
  assert.deepEqual(saved, [])
})
