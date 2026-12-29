import { QueryClient } from '@tanstack/react-query'

/** 화면 캐시 — 계정(또는 손님)마다 새로 만든다 (authStore의 enter). 키에 계정이 없어서, 한 캐시를 이어 쓰면
 *  앞 계정의 이력·악보·템플릿이 남는다. 비우기만 하면 앞 계정이 보낸 저장 요청이 늦게 끝나면서
 *  (useMutation의 setQueryData) 새 계정 캐시에 쓸 수 있다 — 캐시가 따로면 그 화면이 쓰던 예전 캐시에만 쓴다. */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: 1, staleTime: 30_000 } },
  })
}
