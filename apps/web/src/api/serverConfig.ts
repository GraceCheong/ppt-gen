/**
 * API 서버 URL.
 *
 * 웹앱은 API와 같은 출처에서 열린다 (개발: Vite 프록시, 운영: 서버가 dist를 직접 서빙)
 * → 빈 문자열이면 상대 경로로 요청한다.
 */
export async function getServerUrl(): Promise<string> {
  return ''
}
