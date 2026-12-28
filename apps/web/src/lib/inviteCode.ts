/** 교회 초대 코드 — 서버(church_service)와 같은 규칙: 8자리, 입력은 대소문자·띄어쓰기·'-'를 가리지 않는다 */
export const INVITE_CODE_LEN = 8

export function normalizeInviteCode(code: string): string {
  return code.replace(/[\s-]/g, '').toUpperCase()
}

/** 가입 화면에서 누를 때 확인 — 문제가 있으면 오류 문구, 없으면 null. 코드가 맞는지는 서버가 본다 (틀리면 403) */
export function inviteCodeProblem(code: string): string | null {
  const c = normalizeInviteCode(code)
  if (!c) return '초대 코드를 입력하세요.'
  if (c.length !== INVITE_CODE_LEN) return '초대 코드 8자리를 입력하세요.'
  return null
}
