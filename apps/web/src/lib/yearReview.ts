/**
 * 연간 결산 — 한 해 동안 기록한 주, 부른 곡, 가장 많이 부른 곡, 역할마다 가장 많이 섬긴 사람.
 * 주 수와 담당자는 캘린더 기록(['history'] 쿼리, 열일 랭킹과 같은 셈)으로, 곡 횟수는 서버의 곡 마스터 기준
 * (GET /api/stats/songs — 합친 곡은 하나)으로 센다. 아직 오지 않은 주는 넣지 않는다.
 */
import type { WeeklyHistoryItem } from '../api/history'
import type { YearSong } from '../api/stats'
import { ROLE_FIELDS, toDateStr, type RoleField } from './monthRoster'
import { hasStaff, roleTop, staffStats, type RoleTop } from './staffStats'

export interface TopSong {
  /** 같은 횟수는 같은 순위 */
  rank: number
  title: string
  count: number
}

export interface YearReview {
  year: number
  /** 센 마지막 토요일 YYYY-MM-DD — 기록이 없으면 null */
  lastWeek: string | null
  /** 기록(담당자·셋리스트·이벤트 중 하나라도)이 있는 지난 토요일 */
  recordWeeks: number
  /** 담당자가 적힌 지난 토요일 — 열일 랭킹의 '예배 횟수 N회'와 같다 */
  staffWeeks: number
  /** 셋리스트가 있는 지난 토요일 */
  setlistWeeks: number
  /** 부른 곡 수 */
  songCount: number
  /** 섬긴 사람 수 */
  peopleCount: number
  /** 가장 많이 부른 곡 — 최대 3곡 */
  topSongs: TopSong[]
  /** 3위와 같은 횟수인데 목록에 못 넣은 곡 수 */
  moreTied: number
  roleTops: Record<RoleField, RoleTop | null>
}

function yearOf(item: WeeklyHistoryItem): number {
  return Number(item.week_end_date.slice(0, 4))
}

function hasRecord(item: WeeklyHistoryItem): boolean {
  return hasStaff(item) || item.sequence_entries.length > 0 || !!item.event?.trim()
}

/**
 * 결산을 볼 수 있는 해 — 지난 토요일 기록이 있는 해와 올해 (오름차순).
 * 올해는 드린 예배가 아직 없어도 넣는다 — 처음 볼 해가 올해다. 지난 기록이 하나도 없으면 빈 목록.
 */
export function reviewYears(history: WeeklyHistoryItem[], now = new Date()): number[] {
  const today = toDateStr(now)
  const years = new Set(history.filter(w => w.week_end_date <= today && hasRecord(w)).map(yearOf))
  if (years.size === 0) return []
  years.add(now.getFullYear())
  return [...years].sort((a, b) => a - b)
}

/** 처음 볼 해 — 올해, 1월에도 새해다 (2026-12-28 사용자가 정함). 목록에 올해가 없으면 가장 최근 해, 목록이 비면 null */
export function defaultReviewYear(years: number[], now = new Date()): number | null {
  if (years.length === 0) return null
  const thisYear = now.getFullYear()
  return years.includes(thisYear) ? thisYear : years[years.length - 1]
}

export function buildYearReview(
  history: WeeklyHistoryItem[],
  songs: YearSong[],
  year: number,
  now = new Date(),
): YearReview {
  const today = toDateStr(now)
  const weeks = history.filter(w => yearOf(w) === year && w.week_end_date <= today)
  const stats = staffStats(history, year, now)

  const ranked: TopSong[] = []
  songs.forEach((song, i) => {
    const rank = i > 0 && songs[i - 1].count === song.count ? ranked[i - 1].rank : i + 1
    ranked.push({ rank, title: song.title, count: song.count })
  })
  const topSongs = ranked.slice(0, 3)
  const third = topSongs[2]
  const moreTied = third ? ranked.slice(3).filter(s => s.count === third.count).length : 0

  const roleTops = {} as Record<RoleField, RoleTop | null>
  for (const field of ROLE_FIELDS) roleTops[field] = roleTop(stats.people, field)

  const recorded = weeks.filter(hasRecord)
  return {
    year,
    lastWeek: recorded.reduce<string | null>((last, w) => (last && last >= w.week_end_date ? last : w.week_end_date), null),
    recordWeeks: recorded.length,
    staffWeeks: stats.services,
    setlistWeeks: weeks.filter(w => w.sequence_entries.length > 0).length,
    songCount: songs.length,
    peopleCount: stats.people.length,
    topSongs,
    moreTied,
    roleTops,
  }
}

/** '12월 26일 예배까지 · 담당자 기록 20주 · 셋리스트 16주' — 화면과 결산 이미지가 같은 문구 */
export function yearReviewSubtitle(review: YearReview): string {
  const parts = [`담당자 기록 ${review.staffWeeks}주`, `셋리스트 ${review.setlistWeeks}주`]
  if (review.lastWeek) {
    const [, m, d] = review.lastWeek.split('-').map(Number)
    parts.unshift(`${m}월 ${d}일 예배까지`)
  }
  return parts.join(' · ')
}
