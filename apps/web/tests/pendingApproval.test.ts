// 새 교회 가입 승인 대기 안내 (lib/pendingApproval.ts) — npm test. 서버 문구는 tests/test_church_signup_approval.py가 지킨다
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PENDING_APPROVAL, isPendingApproval } from '../src/lib/pendingApproval.ts'

test('서버의 403 승인 대기 문구만 알아본다', () => {
  assert.equal(PENDING_APPROVAL, '관리자 승인 후 로그인할 수 있어요.')
  assert.equal(isPendingApproval(new Error('[403] 관리자 승인 후 로그인할 수 있어요.')), true)
  // 다른 403 (초대 코드가 틀림) · 다른 상태 · 문구만 · Error가 아닌 값은 아니다
  assert.equal(isPendingApproval(new Error('[403] 초대 코드가 맞지 않습니다. 교회 멤버에게 다시 확인해 주세요.')), false)
  assert.equal(isPendingApproval(new Error('[401] 관리자 승인 후 로그인할 수 있어요.')), false)
  assert.equal(isPendingApproval(new Error('관리자 승인 후 로그인할 수 있어요.')), false)
  assert.equal(isPendingApproval('[403] 관리자 승인 후 로그인할 수 있어요.'), false)
  assert.equal(isPendingApproval(null), false)
})
