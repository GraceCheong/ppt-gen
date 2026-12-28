// 일정표 공유 이미지 제목 (lib/staffCard.ts) — npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { staffCardTitle } from '../src/lib/staffCard.ts'

test("제목은 두 자리 연도·월 + '일정' — 사용자가 쓴 '27. 01. 일정' 그대로", () => {
  assert.equal(staffCardTitle(2027, 1), '27. 01. 일정')
  assert.equal(staffCardTitle(2026, 12), '26. 12. 일정')
  assert.equal(staffCardTitle(2030, 9), '30. 09. 일정')
  assert.equal(staffCardTitle(2100, 3), '00. 03. 일정')
})
