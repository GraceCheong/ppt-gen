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
  /** 담당자가 한 명이라도 적힌 예배 수 */
  services: number
  /** 그중 아직 오지 않은 예배 수 (일정만 정해 둔 주) */
  upcoming: number
  /** 이름 순 */
  people: PersonStats[]
}

export interface RankedPerson {
  /** 같은 횟수는 같은 순위 (1, 2, 2, 4) */
  rank: number
  person: PersonStats
  count: number
}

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

function hasStaff(item: WeeklyHistoryItem): boolean {
  return ROLE_FIELDS.some(f => splitNames(item[f] ?? '').length > 0)
}

/** 담당자 기록이 있는 해 (오름차순) */
export function statsYears(history: WeeklyHistoryItem[]): number[] {
  return [...new Set(history.filter(hasStaff).map(yearOf))].sort((a, b) => a - b)
}

/** 처음 볼 해 — 올해 기록이 있으면 올해, 없으면 지난 해 중 가장 최근, 그것도 없으면 가장 이른 해 */
export function defaultPeriod(years: number[], now = new Date()): StatsPeriod {
  if (years.length === 0) return 'all'
  const thisYear = now.getFullYear()
  if (years.includes(thisYear)) return thisYear
  const past = years.filter(y => y < thisYear)
  return past.length ? past[past.length - 1] : years[0]
}

export function staffStats(history: WeeklyHistoryItem[], period: StatsPeriod, now = new Date()): StaffStats {
  const today = toDateStr(now)
  const byName = new Map<string, PersonStats>()
  let services = 0
  let upcoming = 0
  for (const item of history) {
    if (period !== 'all' && yearOf(item) !== period) continue
    if (!hasStaff(item)) continue
    services += 1
    if (item.week_end_date > today) upcoming += 1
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
