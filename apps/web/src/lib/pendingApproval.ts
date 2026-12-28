/** 새 교회 가입은 관리자 승인을 거친다 (2026-12-28 사용자가 정함). 서버는 새 교회 가입 신청을 받았을 때와
 *  승인 전에 로그인할 때 403과 이 문구를 준다 (server/app/api/auth.py PENDING_APPROVAL —
 *  tests/test_church_signup_approval.py가 문구를 지킨다).
 *
 *  2xx가 아닌 까닭: 배포 전에 열린 예전 화면은 가입 요청이 2xx면 로그인된 것처럼 바뀐다. 403이면 이 문구를 오류 칸에
 *  그대로 보여 준다. 새 화면은 이 문구로 알아보고, 가입 화면은 폼 자리에 · 로그인 화면은 안내 칸에 띄운다. */
export const PENDING_APPROVAL = '관리자 승인 후 로그인할 수 있어요.'

/** apiFetch가 던진 오류('[403] …')가 승인 대기 안내인지 */
export function isPendingApproval(err: unknown): boolean {
  return err instanceof Error && /^\[403\]/.test(err.message) && err.message.includes(PENDING_APPROVAL)
}
