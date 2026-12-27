import { Music2, Star } from 'lucide-react'
import { ROLE_FIELDS, ROLE_META, isEventOnly, marksUndecided, type RosterWeek } from '../../lib/monthRoster'

/** 휴대폰: 날짜 + 역할 3칸 (이벤트·곡 수는 아랫줄), 데스크톱: 이벤트·셋리스트 칸이 하나 더 */
const GRID = 'grid grid-cols-[4.25rem_repeat(3,minmax(0,1fr))] md:grid-cols-[6.5rem_repeat(3,minmax(0,1fr))_minmax(0,1.4fr)]'

/** 한 달 담당표 — 토요일마다 한 줄, 누르면 그 주를 고른다 */
export function MonthRoster({
  weeks, selectedDate, onSelect,
}: {
  weeks: RosterWeek[]
  selectedDate: string | null
  onSelect: (date: string) => void
}) {
  return (
    <div className="rounded-2xl border border-neutral-200 bg-white overflow-hidden shadow-sm">
      <div className={`${GRID} items-center gap-x-2 px-3 md:px-4 py-2.5 bg-neutral-50 border-b border-neutral-200 text-[11px] md:text-xs font-bold text-neutral-500`}>
        <span>날짜</span>
        {ROLE_FIELDS.map(f => (
          <span key={f} className="flex items-center justify-center gap-1.5 min-w-0">
            <span className={`w-2 h-2 rounded-full shrink-0 ${ROLE_META[f].dotClass}`} />
            <span className="truncate">{ROLE_META[f].label}</span>
          </span>
        ))}
        <span className="hidden md:block pl-2">이벤트 · 셋리스트</span>
      </div>
      <ul className="divide-y divide-neutral-100">
        {weeks.map(week => (
          <li key={week.date}>
            <RosterRow week={week} selected={week.date === selectedDate} onSelect={() => onSelect(week.date)} />
          </li>
        ))}
      </ul>
    </div>
  )
}

function EventPill({ event, large = false }: { event: string; large?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1 min-w-0 max-w-full rounded-full border border-amber-200/70 bg-amber-50 font-bold text-amber-700
      ${large ? 'px-3 py-1 text-[13px] md:text-sm' : 'px-2 py-0.5 text-[11px] md:text-xs'}`}>
      <Star className={`${large ? 'w-3.5 h-3.5' : 'w-3 h-3'} shrink-0 text-amber-500`} />
      <span className="truncate">{event}</span>
    </span>
  )
}

function RosterRow({ week, selected, onSelect }: { week: RosterWeek; selected: boolean; onSelect: () => void }) {
  // 담당자가 없는 이벤트 주는 역할 세 칸 자리에 이벤트를 놓는다
  const eventOnly = isEventOnly(week)
  const smallEvent = !!week.event && !eventOnly
  const hasExtra = smallEvent || week.songCount > 0
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`${GRID} w-full text-left items-center gap-x-2 gap-y-2 px-3 md:px-4 py-3 transition-colors cursor-pointer
        ${selected ? 'bg-primary-50' : 'hover:bg-neutral-50'}
        ${week.isThisWeek ? 'shadow-[inset_3px_0_0_var(--color-primary-500)]' : ''}`}
    >
      <span className="min-w-0">
        <span className={`block text-[15px] md:text-base font-extrabold leading-tight ${week.isPast ? 'text-neutral-400' : 'text-neutral-900'}`}>
          {week.month}/{week.day}
        </span>
        {week.isThisWeek ? (
          <span className="mt-1 inline-block rounded-full bg-primary-600 px-1.5 py-px text-[10px] font-bold text-white">
            {week.daysLeft === 0 ? '오늘' : '이번 주'}
          </span>
        ) : (
          <span className="block mt-0.5 text-[11px] font-semibold text-neutral-400">{week.ordinal}</span>
        )}
      </span>

      {eventOnly ? (
        <span className="col-span-3 flex justify-center min-w-0">
          <EventPill event={week.event} large />
        </span>
      ) : ROLE_FIELDS.map(f => (
        <span key={f} className="flex justify-center min-w-0">
          {week.roles[f] ? (
            <span className={`text-center text-[15px] md:text-base font-bold leading-snug break-keep ${week.isPast ? 'text-neutral-500' : 'text-neutral-900'}`}>
              {week.roles[f]}
            </span>
          ) : marksUndecided(week) && (
            <span className="rounded-full border border-dashed border-neutral-300 px-2 py-0.5 text-[11px] font-semibold text-neutral-400">
              미정
            </span>
          )}
        </span>
      ))}

      {hasExtra && (
        <span className="col-start-2 col-span-3 md:col-start-auto md:col-span-1 flex flex-wrap items-center gap-1.5 min-w-0 md:pl-2">
          {smallEvent && <EventPill event={week.event} />}
          {week.songCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] md:text-xs font-semibold text-neutral-500">
              <Music2 className="w-3 h-3" />
              {week.songCount}곡
            </span>
          )}
        </span>
      )}
    </button>
  )
}
