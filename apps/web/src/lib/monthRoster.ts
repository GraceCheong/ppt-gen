/**
 * 캘린더의 한 달 담당표 — 그달 토요일마다 리더·반주·지원, 이벤트.
 * 화면(MonthRoster)과 공유 이미지(staffCard)가 같은 데이터를 쓴다.
 * 날짜는 로컬 날짜 문자열(YYYY-MM-DD)로만 다룬다 — toISOString은 UTC라 한국 시간에서 하루가 밀린다.
 */
import type { WeeklyHistoryItem } from '../api/history'

/** 담당 역할 — 이력의 열 이름. 이 순서로 화면·이미지에 놓는다 */
export const ROLE_FIELDS = ['worship_leader', 'accompanist', 'prayer_person'] as const
export type RoleField = (typeof ROLE_FIELDS)[number]

/**
 * 역할 라벨 — 화면(RoleLabel)과 공유 이미지(staffCard)가 이 색 하나를 같이 쓴다.
 * 앱 팔레트의 파랑(primary)·첫 화면 배경의 라벤더·곡 관계도의 분홍을 채도를 낮춰 차분하게.
 * 셋 다 같은 밝기·채도(OKLCH 바탕 L 0.94 C 0.016, 글자 L 0.45 C 0.055)라 어느 하나 튀지 않고,
 * 색 간격을 벌려(240°·305°·20°) 채도가 낮아도 구별된다. 글자 대비는 모두 6:1 안팎.
 * bar는 담당자 순위의 막대 색 — 같은 색 계열의 중간 밝기 (L 0.72 C 0.065).
 * 노랑·주황은 이벤트 표시, 빨강은 오류·삭제의 색이라 쓰지 않는다.
 * 열 이름은 그대로 두고 화면에는 짧은 이름만 쓴다 (지원 = 예배 준비·기도, 열 이름 prayer_person).
 */
export const ROLE_META: Record<RoleField, { label: string; chipBg: string; chipText: string; bar: string }> = {
  worship_leader: { label: '리더', chipBg: '#e2edf5', chipText: '#385a71', bar: '#7fabca' },
  accompanist: { label: '반주', chipBg: '#ede9f4', chipText: '#5d4e6f', bar: '#ae9bc6' },
  prayer_person: { label: '지원', chipBg: '#f6e7e7', chipText: '#714949', bar: '#ca9594' },
}

const ORDINALS = ['첫째 주', '둘째 주', '셋째 주', '넷째 주', '다섯째 주']

export interface RosterWeek {
  /** 토요일 YYYY-MM-DD */
  date: string
  /** 1–12 */
  month: number
  day: number
  /** 그달 몇째 토요일인지 — '첫째 주' */
  ordinal: string
  item: WeeklyHistoryItem | null
  roles: Record<RoleField, string>
  event: string
  isPast: boolean
  /** 오늘이거나 오늘 뒤 가장 가까운 토요일 — 이번 주 예배 */
  isThisWeek: boolean
  /** 오늘부터 며칠 남았는지 (오늘 0, 지난 예배는 음수) */
  daysLeft: number
}

export function toDateStr(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** 오늘이 토요일이면 오늘, 아니면 다음 토요일 */
export function upcomingSaturday(today: Date = new Date()): string {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7))
  return toDateStr(d)
}

/** 처음 보여 줄 달 — 다가오는 예배가 있는 달 (그달 토요일이 다 지났으면 다음 달) */
export function defaultMonth(today: Date = new Date()): Date {
  const [y, m] = upcomingSaturday(today).split('-').map(Number)
  return new Date(y, m - 1, 1)
}

/** 그달의 토요일 — month는 0–11 */
export function saturdaysOf(year: number, month: number): string[] {
  const result: string[] = []
  const d = new Date(year, month, 1)
  d.setDate(1 + ((6 - d.getDay() + 7) % 7))
  while (d.getMonth() === month) {
    result.push(toDateStr(d))
    d.setDate(d.getDate() + 7)
  }
  return result
}

export interface CalendarDay {
  /** YYYY-MM-DD */
  date: string
  day: number
  /** 0 일요일 – 6 토요일 */
  dow: number
  /** 그달 날짜인지 — 첫 주 앞, 마지막 주 뒤는 앞뒤 달 날짜 */
  inMonth: boolean
}

/** 달력 칸 — 일요일부터 한 주씩, 첫 주 앞과 마지막 주 뒤는 앞뒤 달 날짜로 채운다. month는 0–11 */
export function calendarDays(year: number, month: number): CalendarDay[] {
  const lead = new Date(year, month, 1).getDay()
  const total = Math.ceil((lead + new Date(year, month + 1, 0).getDate()) / 7) * 7
  return Array.from({ length: total }, (_, i) => {
    const d = new Date(year, month, 1 - lead + i)
    return { date: toDateStr(d), day: d.getDate(), dow: d.getDay(), inMonth: d.getMonth() === month }
  })
}

/** 날짜 문자열에 날 수를 더한다 */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return toDateStr(new Date(y, m - 1, d + days))
}

function daysBetween(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number)
  const [y2, m2, d2] = to.split('-').map(Number)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000)
}

/** 그달 토요일마다 한 줄 — 기록이 없는 토요일도 빈 줄로 넣는다. month는 0–11 */
export function buildRoster(
  byDate: Map<string, WeeklyHistoryItem>,
  year: number,
  month: number,
  today: Date = new Date(),
): RosterWeek[] {
  const todayStr = toDateStr(today)
  const thisWeek = upcomingSaturday(today)
  return saturdaysOf(year, month).map((date, i) => {
    const item = byDate.get(date) ?? null
    return {
      date,
      month: month + 1,
      day: Number(date.slice(8)),
      ordinal: ORDINALS[i] ?? `${i + 1}째 주`,
      item,
      roles: {
        worship_leader: (item?.worship_leader ?? '').trim(),
        accompanist: (item?.accompanist ?? '').trim(),
        prayer_person: (item?.prayer_person ?? '').trim(),
      },
      event: (item?.event ?? '').trim(),
      isPast: date < todayStr,
      isThisWeek: date === thisWeek,
      daysLeft: daysBetween(todayStr, date),
    }
  })
}

/** 처음 고를 토요일 — 지나지 않은 첫 토요일 (이번 달이면 이번 주), 다 지난 달이면 마지막 토요일 */
export function defaultWeek(weeks: RosterWeek[]): RosterWeek | null {
  return weeks.find(w => !w.isPast) ?? weeks[weeks.length - 1] ?? null
}

/**
 * 빈 역할에 '미정'을 다는지 — 이벤트가 있는 주는 달지 않는다.
 * 연합 예배·수련회처럼 이벤트 주는 담당자를 따로 두지 않는 때가 많다.
 */
export function marksUndecided(week: { event: string }): boolean {
  return !week.event
}

/** 담당자가 한 명도 없는 이벤트 주 — 역할 칸 자리에 이벤트를 크게 보인다 */
export function isEventOnly(week: { event: string; roles: Record<RoleField, string> }): boolean {
  return !!week.event && ROLE_FIELDS.every(f => !week.roles[f])
}

/** 보일 역할 — 이벤트 주는 이름이 적힌 역할만 */
export function shownRoles(week: { event: string; roles: Record<RoleField, string> }): RoleField[] {
  return ROLE_FIELDS.filter(f => week.roles[f] || marksUndecided(week))
}

/** '미정'이 보이는 주 수 — 이벤트 주는 세지 않는다 */
export function weeksMissingRoles(weeks: RosterWeek[]): number {
  return weeks.filter(w => marksUndecided(w) && ROLE_FIELDS.some(f => !w.roles[f])).length
}

/** 입력칸에 추천할 이름 — 이 역할에 많이 쓴 이름 먼저, 그다음 다른 역할에 적힌 이름 */
export function roleSuggestions(history: WeeklyHistoryItem[], field: RoleField): string[] {
  const own = new Map<string, number>()
  const other = new Map<string, number>()
  for (const item of history) {
    for (const f of ROLE_FIELDS) {
      const name = (item[f] ?? '').trim()
      if (!name) continue
      const counts = f === field ? own : other
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
  }
  const byCount = (m: Map<string, number>) =>
    [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko')).map(([name]) => name)
  const first = byCount(own)
  const seen = new Set(first)
  return [...first, ...byCount(other).filter(name => !seen.has(name))]
}
