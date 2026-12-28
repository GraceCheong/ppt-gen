import { apiFetch } from './client'

export interface YearSong {
  title: string
  /** 그 해에 부른 주 수 (한 주에 두 번이어도 한 번) */
  count: number
  /** 마지막으로 부른 토요일 YYYY-MM-DD */
  last_used: string
}

export interface YearSongs {
  year: number
  /** 셋리스트를 부른 지난 주 수 */
  weeks: number
  /** 많이 부른 순 (같으면 최근에 부른 곡 먼저) */
  songs: YearSong[]
}

/** 내 교회가 그 해에 부른 곡 — 곡 마스터 기준(합친 곡은 하나), 아직 오지 않은 주는 빼고. 로그인 필요 */
export async function fetchYearSongs(year: number): Promise<YearSongs> {
  return apiFetch<YearSongs>(`/api/stats/songs?year=${year}`)
}
