import { useState } from 'react'
import { inviteCodeProblem, normalizeInviteCode } from '../lib/inviteCode'

export type ChurchMode = 'code' | 'new'

/** 가입 화면의 교회 — 교회 목록 없이 초대 코드(그 코드의 교회로 가입) 또는 새 교회 이름 (2026-12-28 사용자가 정함).
 *  처음은 초대 코드. 코드가 맞는지는 서버가 본다 — 틀리면 403, '새 교회'에 이미 있는 교회 이름을 적으면 400(코드를 요구). */
export function useChurchChoice() {
  const [mode, setMode] = useState<ChurchMode>('code')
  const [inviteCode, setInviteCode] = useState('')
  const [newChurch, setNewChurch] = useState('')
  const name = newChurch.trim()

  return {
    mode,
    inviteCode,
    newChurch,
    setMode,
    setInviteCode,
    setNewChurch,
    /** 칸이 채워졌는지 — 가입 버튼을 켠다 */
    filled: mode === 'code' ? normalizeInviteCode(inviteCode) !== '' : name !== '',
    /** 누를 때 확인 — 문제가 있으면 오류 문구, 없으면 null */
    problem: (): string | null =>
      mode === 'code' ? inviteCodeProblem(inviteCode) : name ? null : '교회 이름을 입력하세요.',
    /** 서버에 보내는 값 — 코드로 가입하면 교회 이름은 비운다 (서버가 코드로 교회를 찾는다) */
    payload: mode === 'code' ? { church: '', invite_code: inviteCode } : { church: name, invite_code: '' },
  }
}

export type ChurchChoice = ReturnType<typeof useChurchChoice>
