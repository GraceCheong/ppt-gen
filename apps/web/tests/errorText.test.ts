// 화면에 보여 줄 오류 문구 (lib/errorText.ts) — npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { apiFetch } from '../src/api/client.ts'
import { errorText } from '../src/lib/errorText.ts'
import { isExistingChurchError } from '../src/lib/inviteCode.ts'
import { PENDING_APPROVAL, isPendingApproval } from '../src/lib/pendingApproval.ts'
import { fakeServer } from './fakeServer.ts'

test('앞에 붙은 상태 번호만 뗀다', () => {
  assert.equal(errorText(new Error('[401] 로그인이 필요합니다.'), '실패'), '로그인이 필요합니다.')
  assert.equal(errorText(new Error('이미 있는 [401] 문구'), '실패'), '이미 있는 [401] 문구')
  assert.equal(errorText(new Error('Failed to fetch'), '실패'), 'Failed to fetch')
})

test('번호뿐이거나 Error가 아니면 대신할 문구를 쓴다', () => {
  assert.equal(errorText(new Error('[502] '), '저장 실패'), '저장 실패')
  assert.equal(errorText(new Error('[502]'), '저장 실패'), '저장 실패')
  assert.equal(errorText('x', '저장 실패'), '저장 실패')
  assert.equal(errorText(null, '저장 실패'), '저장 실패')
})

/** 서버가 status와 detail로 답할 때 apiFetch가 던지는 오류 */
async function apiError(status: number, detail: string): Promise<Error> {
  fakeServer().on('/api/x', { status, body: { detail } })
  return apiFetch('/api/x').then(() => assert.fail('오류가 나야 한다'), (e: Error) => e)
}

test('번호로 판단하는 곳은 그대로 — apiFetch 오류에는 번호가 남아 있다', async () => {
  assert.equal(isPendingApproval(await apiError(403, PENDING_APPROVAL)), true)
  assert.equal(isPendingApproval(await apiError(401, PENDING_APPROVAL)), false)
  assert.equal(isExistingChurchError((await apiError(400, '이미 있는 교회입니다.')).message), true)
  assert.equal(isExistingChurchError((await apiError(403, '이미 있는 교회입니다.')).message), false)
  // LyricsEditorPanel의 FLO 찾기 횟수 제한 — 화면 코드라 조건이 그대로 있는지만 본다
  assert.equal((await apiError(429, 'x')).message.startsWith('[429]'), true)
  const panel = readFileSync(new URL('../src/components/editor/LyricsEditorPanel.tsx', import.meta.url), 'utf-8')
  assert.ok(panel.includes("e.message.startsWith('[429]')"))
})
