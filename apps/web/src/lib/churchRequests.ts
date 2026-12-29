import { fetchChurchRequests } from '../api/auth'

/** 승인을 기다리는 새 교회 가입 신청 — 머리글의 신청 수와 회원 관리(/admin)가 같은 캐시를 본다. 회원 관리에서 승인·거절해
 *  다시 받으면 머리글 숫자도 바뀐다. 관리자가 아니면 부르지 않는다 (서버도 손님 401, 회원 403) */
export function churchRequestsQuery(isAdmin: boolean) {
  return {
    queryKey: ['church-requests'],
    queryFn: fetchChurchRequests,
    enabled: isAdmin,
  }
}
