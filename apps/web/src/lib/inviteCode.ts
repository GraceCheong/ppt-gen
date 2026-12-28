/** 교회 초대 코드 — 서버(church_service)와 같은 규칙: 8자리, 입력은 대소문자·띄어쓰기·'-'를 가리지 않는다 */
export const INVITE_CODE_LEN = 8

export function normalizeInviteCode(code: string): string {
  return code.replace(/[\s-]/g, '').toUpperCase()
}

/** 가입 화면에서 누를 때 확인 — 문제가 있으면 오류 문구, 없으면 null. 코드가 맞는지는 서버가 본다 (틀리면 403).
 *  영문·숫자가 아닌 글자가 있으면(한글 자판으로 친 'ㅏ7ㅡ2…' 등) 길이보다 먼저 알린다 — 8자면 서버의 '맞지 않습니다'만
 *  보고 코드를 다시 물어보게 되므로 (2026-12-28 사용자가 정함) */
export function inviteCodeProblem(code: string): string | null {
  const c = normalizeInviteCode(code)
  if (!c) return '초대 코드를 입력하세요.'
  if (/[^A-Z0-9]/.test(c)) return '영문과 숫자로 입력하세요.'
  if (c.length !== INVITE_CODE_LEN) return '초대 코드 8자리를 입력하세요.'
  return null
}

/** '새 교회'에 이미 있는 교회 이름을 보냈을 때 서버가 주는 오류 (400, auth.require_invite_code)인지.
 *  가입 화면은 이때 초대 코드로 가입하라는 안내를 그 칸 아래 띄운다 — 이름 확인 주소를 따로 두지 않는다 */
export function isExistingChurchError(message: string): boolean {
  return /^\[400\]/.test(message) && message.includes('이미 있는 교회')
}
