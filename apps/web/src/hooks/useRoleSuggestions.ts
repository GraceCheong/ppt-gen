import { useMemo } from 'react'
import type { WeeklyHistoryItem } from '../api/history'
import { roleSuggestions, type RoleField } from '../lib/monthRoster'

/** 담당자 입력칸에 추천할 이름 — 역할마다 전에 많이 쓴 이름 순 (RoleSuggestionLists가 datalist로 그린다) */
export function useRoleSuggestions(history: WeeklyHistoryItem[]): Record<RoleField, string[]> {
  return useMemo(() => ({
    worship_leader: roleSuggestions(history, 'worship_leader'),
    accompanist: roleSuggestions(history, 'accompanist'),
    prayer_person: roleSuggestions(history, 'prayer_person'),
  }), [history])
}
