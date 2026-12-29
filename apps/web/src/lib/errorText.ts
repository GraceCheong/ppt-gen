/** 화면에 보여 줄 오류 문구 — apiFetch 오류 앞에 붙은 상태 번호('[401] ')는 뗀다. 문구가 없으면 fallback.
 *  번호를 보고 판단하는 코드(pendingApproval, inviteCode, LyricsEditorPanel의 429)는 err.message를 그대로 본다. */
export function errorText(err: unknown, fallback: string): string {
  return (err instanceof Error && err.message.replace(/^\[\d+\]\s*/, '')) || fallback
}
