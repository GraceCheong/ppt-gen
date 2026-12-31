import { useState } from 'react'
import { inviteCodeProblem, isExistingChurchError, normalizeInviteCode } from '../lib/inviteCode'

export type ChurchMode = 'code' | 'new'

/** 가입 화면의 교회 — 교회 목록 없이 초대 코드(그 코드의 교회로 가입) 또는 새 교회 이름 (2026-12-28 사용자가 정함).
 *  처음은 초대 코드. 코드가 맞는지는 서버가 본다 — 틀리면 403, '새 교회'에 이미 있는 교회 이름을 적으면 400(코드를 요구).
 *  그 400을 받으면 '새 교회' 칸 아래 초대 코드로 가입하라는 안내를 띄운다 (handleError). 두 칸의 입력은 서로 지우지 않는다. */
export function useChurchChoice() {
  const [mode, setModeState] = useState<ChurchMode>('code')
  const [switched, setSwitched] = useState(false)
  const [inviteCode, setInviteCode] = useState('')
  const [newChurch, setNewChurch] = useState('')
  const [driveUrl, setDriveUrl] = useState('')
  const [existingName, setExistingName] = useState<string | null>(null)
  const name = newChurch.trim()

  return {
    mode,
    inviteCode,
    newChurch,
    driveUrl,
    setDriveUrl,
    setMode: (m: ChurchMode) => { setModeState(m); setSwitched(true) },
    setInviteCode,
    setNewChurch,
    /** 사람이 칸을 바꿨는지 — 바꾼 칸에 바로 쓸 수 있게 (처음 열 때는 자판을 띄우지 않는다) */
    switched,
    /** '새 교회'에 적은 이름이 이미 있는 교회 — 이름을 고치면 안내가 사라진다 */
    existing: mode === 'new' && existingName !== null && existingName === name,
    /** 칸이 채워졌는지 — 가입 버튼을 켠다 */
    filled: mode === 'code' ? normalizeInviteCode(inviteCode) !== '' : name !== '',
    /** 누를 때 확인 — 문제가 있으면 오류 문구, 없으면 null */
    problem: (): string | null =>
      mode === 'code' ? inviteCodeProblem(inviteCode) : name ? null : '교회 이름을 입력하세요.',
    /** 서버에 보내는 값 — 코드로 가입하면 교회 이름은 비운다 (서버가 코드로 교회를 찾는다) */
    payload: mode === 'code'
      ? { church: '', invite_code: inviteCode }
      : { church: name, invite_code: '', drive_url: driveUrl.trim() },
    /** 가입 요청이 실패했을 때 — 이미 있는 교회 이름이라는 오류면 안내를 띄우고 true (폼은 아래 오류 칸을 비운다) */
    handleError: (err: unknown): boolean => {
      if (mode !== 'new' || !(err instanceof Error) || !isExistingChurchError(err.message)) return false
      setExistingName(name)
      return true
    },
  }
}

export type ChurchChoice = ReturnType<typeof useChurchChoice>
