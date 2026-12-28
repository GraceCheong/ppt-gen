// 가입 화면 초대 코드 확인 (lib/inviteCode.ts) — npm test. 서버 church_service.normalize_code와 같은 규칙
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inviteCodeProblem, isExistingChurchError, normalizeInviteCode } from '../src/lib/inviteCode.ts'

test("코드는 대소문자·띄어쓰기·'-'를 가리지 않는다", () => {
  assert.equal(normalizeInviteCode(' k7m2-pq4x '), 'K7M2PQ4X')
  assert.equal(normalizeInviteCode('K7M2 PQ4X'), 'K7M2PQ4X')
  assert.equal(normalizeInviteCode(' - '), '')
})

test('누를 때 확인 — 비었거나 8자가 아니면 문구, 맞는지는 서버가 본다', () => {
  assert.equal(inviteCodeProblem(''), '초대 코드를 입력하세요.')
  assert.equal(inviteCodeProblem(' - '), '초대 코드를 입력하세요.')
  assert.equal(inviteCodeProblem('K7M2-PQ4'), '초대 코드 8자리를 입력하세요.')
  assert.equal(inviteCodeProblem('K7M2-PQ4XZ'), '초대 코드 8자리를 입력하세요.')
  assert.equal(inviteCodeProblem('k7m2 pq4x'), null)
})

test("'새 교회'에 이미 있는 교회 이름 — 서버 400 문구로 알아본다 (test_church_invite.py가 문구를 지킨다)", () => {
  assert.equal(isExistingChurchError('[400] 이미 있는 교회입니다. 교회 멤버에게 받은 초대 코드를 입력해 주세요.'), true)
  assert.equal(isExistingChurchError('[403] 초대 코드가 맞지 않습니다. 교회 멤버에게 다시 확인해 주세요.'), false)
  assert.equal(isExistingChurchError('[400] 비밀번호는 최소 8자 이상이어야 합니다.'), false)
  assert.equal(isExistingChurchError('이미 있는 교회'), false)
})
