import { Music2, Star } from 'lucide-react'
import {
  ROLE_META, addDays, calendarDays, shownRoles, toDateStr, upcomingSaturday, type RosterWeek,
} from '../../lib/monthRoster'

const DOW = ['일', '월', '화', '수', '목', '금', '토']

/** 토요일 칸을 넓게 — 담당자 세 명이 들어간다 */
const COLS = 'grid grid-cols-[repeat(6,minmax(0,1fr))_minmax(0,2.5fr)] lg:grid-cols-[repeat(6,minmax(0,1fr))_minmax(0,1.7fr)]'

/**
 * 줄 높이 — 모든 줄이 '날짜 + 담당자 세 줄' 높이에서 시작하고, 이벤트나 긴 이름이 있으면 그만큼 늘어난다.
 * 데스크톱은 남는 높이를 줄마다 고르게 나눈다 (auto 줄은 그리드 높이에 맞춰 늘어남).
 */
const ROWS = 'auto-rows-[minmax(6rem,auto)] md:flex-1 md:auto-rows-[minmax(6.25rem,auto)]'

/** 칸 사이 선 — 마지막 열과 마지막 줄은 바깥 테두리와 겹치지 않게 뺀다 */
const CELL = 'border-b border-r border-neutral-100 [&:nth-child(7n)]:border-r-0 [&:nth-last-child(-n+7)]:border-b-0'

type Tone = 'out' | 'past' | 'normal'

function DayNumber({ day, dow, isToday, tone }: { day: number; dow: number; isToday: boolean; tone: Tone }) {
  const color = isToday ? 'bg-primary-600 text-white'
    : dow === 0 ? { out: 'text-danger-500/30', past: 'text-danger-500/50', normal: 'text-danger-500' }[tone]
    : dow === 6 ? { out: 'text-primary-600/30', past: 'text-primary-600/50', normal: 'text-primary-600' }[tone]
    : { out: 'text-neutral-300', past: 'text-neutral-400', normal: 'text-neutral-700' }[tone]
  return (
    <span className={`inline-flex w-6 h-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${color}`}>
      {day}
    </span>
  )
}

/** 월별 달력 — 토요일 칸에 송리더·반주자·예배 준비, 누르면 그 주를 고른다. month는 0–11 */
export function MonthGrid({
  year, month, weeks, selectedDate, onSelect,
}: {
  year: number
  month: number
  weeks: RosterWeek[]
  selectedDate: string | null
  onSelect: (date: string) => void
}) {
  const now = new Date()
  const today = toDateStr(now)
  const thisSaturday = upcomingSaturday(now)
  const thisSunday = addDays(thisSaturday, -6)
  const bySaturday = new Map(weeks.map(w => [w.date, w]))

  return (
    <div className="rounded-2xl border border-neutral-200 bg-white overflow-hidden shadow-sm flex flex-col md:flex-1">
      <div className={`${COLS} bg-neutral-50 border-b border-neutral-200`}>
        {DOW.map((d, i) => (
          <span key={d} className={`py-2 text-center text-[11px] md:text-xs font-bold
            ${i === 0 ? 'text-danger-500' : i === 6 ? 'text-primary-600' : 'text-neutral-400'}`}>
            {d}
          </span>
        ))}
      </div>

      <div className={`${COLS} ${ROWS}`}>
        {calendarDays(year, month).map(c => {
          const inThisWeek = c.date >= thisSunday && c.date <= thisSaturday
          const week = c.inMonth ? bySaturday.get(c.date) : undefined
          if (week) {
            return (
              <SaturdayCell key={c.date} week={week} isToday={c.date === today}
                selected={week.date === selectedDate} onSelect={() => onSelect(week.date)} />
            )
          }
          const tone: Tone = !c.inMonth ? 'out' : c.date < today ? 'past' : 'normal'
          return (
            <div key={c.date} className={`${CELL} p-1 md:p-2 ${inThisWeek ? 'bg-primary-50/70' : ''}`}>
              <DayNumber day={c.day} dow={c.dow} isToday={c.date === today} tone={tone} />
            </div>
          )
        })}
      </div>
    </div>
  )
}

function SaturdayCell({
  week, isToday, selected, onSelect,
}: {
  week: RosterWeek
  isToday: boolean
  selected: boolean
  onSelect: () => void
}) {
  const roles = shownRoles(week)
  const label = [
    `${week.month}월 ${week.day}일 토요일`,
    week.event,
    ...roles.map(f => `${ROLE_META[f].label} ${week.roles[f] || '미정'}`),
  ].filter(Boolean).join(', ')
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={label}
      className={`${CELL} min-w-0 p-1.5 md:p-2 flex flex-col gap-1 text-left transition-colors cursor-pointer
        ${selected ? 'bg-primary-50 ring-2 ring-inset ring-primary-500'
          : week.isThisWeek ? 'bg-primary-50/70 hover:bg-primary-50' : 'hover:bg-neutral-50'}`}
    >
      <span className="flex flex-wrap items-center gap-1 min-w-0">
        <DayNumber day={week.day} dow={6} isToday={isToday} tone={week.isPast ? 'past' : 'normal'} />
        {week.isThisWeek && !isToday && (
          <span className="shrink-0 rounded-full bg-primary-600 px-1.5 py-px text-[10px] font-bold text-white">이번 주</span>
        )}
        {week.songCount > 0 && (
          <span className="ml-auto shrink-0 inline-flex items-center gap-0.5 text-[10px] md:text-[11px] font-semibold text-neutral-400"
            title={`셋리스트 ${week.songCount}곡`}>
            <Music2 className="w-3 h-3" />
            {week.songCount}
          </span>
        )}
      </span>

      {/* 이벤트·이름은 자르지 않고 줄을 바꾼다 — 칸이 그만큼 늘어난다 */}
      {week.event && (
        <span className="flex items-start gap-0.5 min-w-0 rounded-md border border-amber-200/70 bg-amber-50 px-1 py-px text-[10px] leading-3.5 md:text-[11px] md:leading-4 font-bold text-amber-700">
          <Star className="w-2.5 h-2.5 shrink-0 mt-0.5 md:mt-[3px] text-amber-500" />
          <span className="min-w-0 break-keep [overflow-wrap:anywhere]">{week.event}</span>
        </span>
      )}

      {roles.length > 0 && (
      <span className="flex flex-col gap-0.5 min-w-0">
        {roles.map(f => (
          <span key={f} className="flex items-start gap-1 min-w-0">
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 mt-[5px] ${ROLE_META[f].dotClass}`} />
            <span className={`min-w-0 break-keep [overflow-wrap:anywhere] text-xs md:text-[13px] leading-4 ${
              week.roles[f]
                ? `font-bold ${week.isPast ? 'text-neutral-500' : 'text-neutral-800'}`
                : 'font-medium text-neutral-300'}`}>
              {week.roles[f] || '미정'}
            </span>
          </span>
        ))}
      </span>
      )}
    </button>
  )
}
