/**
 * 담당자 순위 — 캘린더 기록에서 해마다 누가 어느 역할을 몇 번 맡았는지 센다.
 * 화면(StaffStatsPage)이 캘린더와 같은 기록(['history'] 쿼리)을 받아 브라우저에서 센다 — 서버 요청을 늘리지 않는다.
 */
import type { WeeklyHistoryItem } from '../api/history'
import { ROLE_FIELDS, toDateStr, type RoleField } from './monthRoster'

/** 고른 기간 — 연도 또는 전체 */
export type StatsPeriod = number | 'all'

/** 순위 기준 — 세 역할 합계 또는 한 역할 */
export type RankKey = 'total' | RoleField

export interface PersonStats {
  name: string
  counts: Record<RoleField, number>
  /** 세 역할 횟수의 합 (한 주에 두 역할을 맡으면 2) */
  total: number
}

export interface StaffStats {
  /** 담당자가 한 명이라도 적힌, 이미 지난 예배 수 */
  services: number
  /** 담당자를 미리 정해 둔, 아직 오지 않은 예배 수 — 순위에는 세지 않고 그날이 지나면 들어간다 */
  upcoming: number
  /** 이름 순 — 지난 예배만 센다 */
  people: PersonStats[]
}

export interface RankedPerson {
  /** 같은 횟수는 같은 순위 (1, 2, 2, 4) */
  rank: number
  person: PersonStats
  count: number
}

/** 1·2·3위 표시 — 금·은·동을 채도 낮게 (담당자 순위·연간 결산·결산 이미지가 같이 쓴다) */
export const RANK_MEDALS = [
  { bg: '#f2e3bd', text: '#6b5410' },
  { bg: '#e6e7ea', text: '#55585e' },
  { bg: '#f0dfd3', text: '#76503a' },
] as const
export const CROWN_COLOR = '#b8962e'

/** 한 칸에 이름을 여럿 적었으면(쉼표·빗금·& 등) 따로 센다. 띄어쓰기는 하나로 */
export function splitNames(value: string): string[] {
  return value
    .split(/[,/&+·、]/)
    .map(part => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}

function yearOf(item: WeeklyHistoryItem): number {
  return Number(item.week_end_date.slice(0, 4))
}

/** 담당자가 한 명이라도 적힌 주 */
export function hasStaff(item: WeeklyHistoryItem): boolean {
  return ROLE_FIELDS.some(f => splitNames(item[f] ?? '').length > 0)
}

/** 담당자 기록이 있는 해 (오름차순) — 미리 정해 둔 일정만 있는 해도 넣는다 */
export function statsYears(history: WeeklyHistoryItem[]): number[] {
  return [...new Set(history.filter(hasStaff).map(yearOf))].sort((a, b) => a - b)
}

/** 담당자가 적힌 예배가 이미 지난 해 (오름차순) */
export function finishedYears(history: WeeklyHistoryItem[], now = new Date()): number[] {
  const today = toDateStr(now)
  return [...new Set(history.filter(item => hasStaff(item) && item.week_end_date <= today).map(yearOf))]
    .sort((a, b) => a - b)
}

/**
 * 처음 볼 해 — 지난 예배가 있는 해 중 가장 최근. 새해 첫 주처럼 올해 예배가 아직 없으면 지난해다.
 * 지난 예배가 하나도 없으면 기록이 있는 가장 이른 해, 기록이 없으면 전체.
 */
export function defaultPeriod(history: WeeklyHistoryItem[], now = new Date()): StatsPeriod {
  const done = finishedYears(history, now)
  if (done.length) return done[done.length - 1]
  const years = statsYears(history)
  return years.length ? years[0] : 'all'
}

export function staffStats(history: WeeklyHistoryItem[], period: StatsPeriod, now = new Date()): StaffStats {
  const today = toDateStr(now)
  const byName = new Map<string, PersonStats>()
  let services = 0
  let upcoming = 0
  for (const item of history) {
    if (period !== 'all' && yearOf(item) !== period) continue
    if (!hasStaff(item)) continue
    // 아직 오지 않은 예배는 미리 정해 둔 일정이라 순위에 넣지 않는다 — 그날이 지나면 들어간다
    if (item.week_end_date > today) {
      upcoming += 1
      continue
    }
    services += 1
    for (const field of ROLE_FIELDS) {
      // 같은 주 같은 역할에 같은 이름을 두 번 적어도 한 번만
      for (const name of new Set(splitNames(item[field] ?? ''))) {
        let person = byName.get(name)
        if (!person) {
          person = { name, counts: { worship_leader: 0, accompanist: 0, prayer_person: 0 }, total: 0 }
          byName.set(name, person)
        }
        person.counts[field] += 1
        person.total += 1
      }
    }
  }
  const people = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  return { services, upcoming, people }
}

/** 순위 — 많이 맡은 순, 같으면 이름 순. 0번인 사람은 뺀다 */
export function rankPeople(people: PersonStats[], key: RankKey): RankedPerson[] {
  const countOf = (p: PersonStats) => (key === 'total' ? p.total : p.counts[key])
  const sorted = people
    .filter(p => countOf(p) > 0)
    .sort((a, b) => countOf(b) - countOf(a) || a.name.localeCompare(b.name, 'ko'))
  const ranked: RankedPerson[] = []
  sorted.forEach((person, i) => {
    const count = countOf(person)
    const rank = i > 0 && ranked[i - 1].count === count ? ranked[i - 1].rank : i + 1
    ranked.push({ rank, person, count })
  })
  return ranked
}

export interface RoleTop {
  /** 1위가 여럿이면 모두 (이름 순) */
  names: string[]
  count: number
}

/** 한 역할을 가장 많이 맡은 사람 — 담당자 순위의 1위 카드와 연간 결산이 같이 쓴다. 아무도 없으면 null */
export function roleTop(people: PersonStats[], role: RoleField): RoleTop | null {
  const top = rankPeople(people, role).filter(r => r.rank === 1)
  return top.length ? { names: top.map(r => r.person.name), count: top[0].count } : null
}
