import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { updateHistoryRoles, type WeeklyHistoryItem } from '../../api/history'
import { TIPS } from '../../constants/tooltips'
import { useAuthStore } from '../../store/authStore'
import {
  ROLE_FIELDS, ROLE_META, buildRoster, defaultMonth, defaultWeek, shownRoles, weeksMissingRoles,
  type RoleField, type RosterWeek,
} from '../../lib/monthRoster'
import { staffCardInput } from '../../lib/staffCard'
import { useRoleSuggestions } from '../../hooks/useRoleSuggestions'
import { MonthGrid } from './MonthGrid'
import { MonthRoster } from './MonthRoster'
import { StaffCardDialog } from './StaffCardDialog'
import { ChevronLeft, ChevronRight, X, Edit, Plus, FolderOpen, Star, Share2, Trash2 } from 'lucide-react'

// ── 날짜 유틸 ─────────────────────────────────────────────────────────────────

export function isoWeekNum(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  const dayNum = date.getDay() === 0 ? 7 : date.getDay()
  date.setDate(date.getDate() + 4 - dayNum)
  const yearStart = new Date(date.getFullYear(), 0, 1)
  return Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
}

export function formatWeekLabel(weekEndDate: string): string {
  const week = isoWeekNum(weekEndDate)
  const [y, m, d] = weekEndDate.split('-')
  return `${week}주차 (${y.slice(2)}.${m}.${d})`
}

/** 담당자 입력칸 — 휴대폰에서 16px(아이폰이 확대하지 않는 크기), 큰 화면에서 작게 */
const ROLE_INPUT_CLASS =
  'w-full border border-neutral-200 rounded-lg px-3 py-2 text-base sm:text-sm outline-none bg-neutral-50/50 hover:bg-neutral-50 '
  + 'focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all placeholder:text-neutral-400 text-neutral-800'

/** 전에 쓴 이름 추천 목록 — 입력칸의 list 속성이 이 id를 가리킨다 */
export function RoleSuggestionLists({ idPrefix, suggestions }: { idPrefix: string; suggestions: Record<RoleField, string[]> }) {
  return (
    <>
      {ROLE_FIELDS.map(f => (
        <datalist key={f} id={`${idPrefix}-${f}`}>
          {suggestions[f].map(name => <option key={name} value={name} />)}
        </datalist>
      ))}
    </>
  )
}

// ── 담당자 수정 모달 ──────────────────────────────────────────────────────────

function RolesEditModal({
  weekEndDate, existing, suggestions, onClose, onSaved,
}: {
  weekEndDate: string
  existing: WeeklyHistoryItem | null
  suggestions: Record<RoleField, string[]>
  onClose: () => void
  onSaved: () => void
}) {
  const [roles, setRoles] = useState<Record<RoleField, string>>({
    worship_leader: existing?.worship_leader ?? '',
    accompanist: existing?.accompanist ?? '',
    prayer_person: existing?.prayer_person ?? '',
  })
  const [event, setEvent] = useState(existing?.event ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSave() {
    setSaving(true); setError(null)
    try {
      await updateHistoryRoles(weekEndDate, {
        worship_leader: roles.worship_leader.trim(),
        accompanist: roles.accompanist.trim(),
        prayer_person: roles.prayer_person.trim(),
        event: event.trim(),
      })
      onSaved(); onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장 실패')
      setSaving(false)
    }
  }

  const [, m, d] = weekEndDate.split('-').map(Number)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/40 backdrop-blur-xs px-4" onClick={onClose}>
      <div className="bg-white border border-neutral-200/80 rounded-2xl shadow-2xl w-full max-w-sm" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 pt-5 pb-3 border-b border-neutral-100">
          <div>
            <h2 className="text-sm font-bold text-neutral-900">{m}월 {d}일 예배 담당자</h2>
            <p className="text-[11px] text-neutral-400 mt-0.5">{formatWeekLabel(weekEndDate)}</p>
          </div>
          <button
            onClick={onClose}
            title={TIPS.calendar.rolesClose}
            className="text-neutral-400 hover:text-neutral-600 hover:bg-neutral-50 rounded-lg p-1.5 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="px-6 py-4 space-y-4">
          {ROLE_FIELDS.map(f => (
            <label key={f} className="flex flex-col gap-1.5">
              <span className="text-xs font-bold text-neutral-500 flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full ${ROLE_META[f].dotClass}`} />
                {ROLE_META[f].label}
              </span>
              <input
                type="text"
                list={`roles-suggest-${f}`}
                value={roles[f]}
                onChange={e => setRoles(r => ({ ...r, [f]: e.target.value }))}
                className={ROLE_INPUT_CLASS}
                placeholder={f === 'prayer_person' ? '예배 준비·기도 담당' : '이름'}
              />
            </label>
          ))}
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-bold text-neutral-500 flex items-center gap-1.5">
              <Star className="w-3.5 h-3.5 text-amber-400" />
              이벤트 <span className="font-medium text-neutral-400">(선택)</span>
            </span>
            <input type="text" value={event} onChange={e => setEvent(e.target.value)}
              className={ROLE_INPUT_CLASS}
              placeholder="예: 여름 수련회, 안교 순서" />
          </label>
          <RoleSuggestionLists idPrefix="roles-suggest" suggestions={suggestions} />
          {error && <p className="text-xs text-danger-500 font-medium">{error}</p>}
        </div>
        <div className="px-6 pb-5 pt-3 border-t border-neutral-100 flex gap-2 justify-end">
          <button onClick={onClose} title={TIPS.calendar.rolesCancel} className="text-xs font-semibold border border-neutral-200 text-neutral-700 rounded-xl px-4 py-2.5 hover:bg-neutral-50 cursor-pointer">취소</button>
          <button onClick={handleSave} disabled={saving} title={TIPS.calendar.rolesSave}
            className="text-xs font-semibold bg-primary-600 text-white rounded-xl px-4 py-2.5 hover:bg-primary-700 disabled:opacity-40 cursor-pointer">
            {saving ? '저장 중...' : '저장'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── 고른 토요일 상세 (데스크톱 오른쪽, 휴대폰은 달력·담당표 아래) ────────────

function DayBadge({ week }: { week: RosterWeek }) {
  const base = 'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold'
  if (week.daysLeft === 0) return <span className={`${base} bg-primary-600 text-white`}>오늘</span>
  if (week.isThisWeek) return <span className={`${base} bg-primary-100 text-primary-700`}>이번 주 · D-{week.daysLeft}</span>
  if (week.daysLeft > 0) return <span className={`${base} bg-neutral-100 text-neutral-600`}>D-{week.daysLeft}</span>
  return <span className={`${base} bg-neutral-100 text-neutral-400`}>지난 예배</span>
}

function DetailPanel({
  week, onLoad, onEditRoles, onEditEntries, onAddEntries, onDelete,
}: {
  week: RosterWeek
  onLoad: (item: WeeklyHistoryItem) => void
  onEditRoles: () => void
  onEditEntries: (item: WeeklyHistoryItem) => void
  onAddEntries?: (date: string) => void
  onDelete?: (item: WeeklyHistoryItem) => void
}) {
  const { item } = week
  const songs = item?.sequence_entries ?? []
  const hasRoles = ROLE_FIELDS.some(f => week.roles[f]) || !!week.event
  const roles = shownRoles(week)

  return (
    <div className="flex flex-col h-full bg-white">
      <div className="px-5 py-4 border-b border-neutral-100 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="text-base font-extrabold text-neutral-900">{week.month}월 {week.day}일 토요일</h2>
          <DayBadge week={week} />
        </div>
        <p className="text-[11px] text-neutral-400 font-semibold mt-1">{week.ordinal} · {formatWeekLabel(week.date)}</p>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-neutral-100">
        <section className="px-5 py-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-bold text-neutral-500">담당자</h3>
            <button onClick={onEditRoles}
              title={hasRoles ? TIPS.calendar.rolesEdit : TIPS.calendar.rolesAdd}
              className="text-xs font-bold text-primary-600 hover:text-primary-700 flex items-center gap-1 cursor-pointer">
              {hasRoles ? <Edit className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              <span>{hasRoles ? '수정' : '정하기'}</span>
            </button>
          </div>
          {week.event && (
            <div className="mb-2 flex items-center gap-2 rounded-xl border border-amber-200/60 bg-amber-50 px-3 py-2">
              <Star className="w-4 h-4 text-amber-500 shrink-0" />
              <span className="text-sm font-bold text-amber-800 truncate">{week.event}</span>
            </div>
          )}
          {roles.length > 0 && (
          <dl className="space-y-1.5">
            {roles.map(f => (
              <div key={f} className="flex items-center gap-3 rounded-xl bg-neutral-50 px-3 py-2.5">
                <dt className="flex items-center gap-1.5 w-20 shrink-0 text-xs font-semibold text-neutral-500">
                  <span className={`w-2 h-2 rounded-full ${ROLE_META[f].dotClass}`} />
                  {ROLE_META[f].label}
                </dt>
                <dd className={`min-w-0 truncate text-sm ${week.roles[f] ? 'font-bold text-neutral-900' : 'font-semibold text-neutral-400'}`}>
                  {week.roles[f] || '미정'}
                </dd>
              </div>
            ))}
          </dl>
          )}
        </section>

        <section className="px-5 py-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-bold text-neutral-500">
              셋리스트{songs.length > 0 && <span className="font-semibold text-neutral-400"> · {songs.length}곡</span>}
            </h3>
            {item ? (
              <button onClick={() => onEditEntries(item)}
                title={TIPS.calendar.entriesEdit}
                className="text-xs font-bold text-primary-600 hover:text-primary-700 flex items-center gap-1 cursor-pointer">
                {songs.length ? <Edit className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                <span>{songs.length ? '수정' : '곡 넣기'}</span>
              </button>
            ) : onAddEntries && (
              <button onClick={() => onAddEntries(week.date)}
                title={TIPS.calendar.entriesAdd}
                className="text-xs font-bold text-primary-600 hover:text-primary-700 flex items-center gap-1 cursor-pointer">
                <Plus className="w-3.5 h-3.5" />
                <span>기록하기</span>
              </button>
            )}
          </div>
          {songs.length > 0 ? (
            <ol className="space-y-1.5">
              {songs.map((e, i) => (
                <li key={i} className="flex gap-3 items-center rounded-xl border border-neutral-100 bg-neutral-50/50 px-3 py-2">
                  <span className="text-[11px] font-bold bg-neutral-200 text-neutral-600 w-5 h-5 flex items-center justify-center rounded-full shrink-0">{i + 1}</span>
                  <span className="flex-1 min-w-0 text-sm font-semibold text-neutral-800 truncate">{e.title}</span>
                  {e.sequence && (
                    <span className="shrink-0 text-[10px] font-bold font-mono bg-neutral-200/60 text-neutral-500 rounded px-1.5 py-0.5">{e.sequence}</span>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-xs text-neutral-400">아직 곡이 없어요.</p>
          )}
        </section>

        {item && onDelete && (
          <section className="px-5 py-3">
            <button onClick={() => onDelete(item)}
              title={TIPS.calendar.delete}
              className="inline-flex items-center gap-1 text-xs font-semibold text-neutral-400 hover:text-danger-600 transition-colors cursor-pointer">
              <Trash2 className="w-3.5 h-3.5" />
              <span>이 날 기록 지우기</span>
            </button>
          </section>
        )}
      </div>

      {item && songs.length > 0 && (
        <div className="px-5 py-4 border-t border-neutral-100 shrink-0">
          <button onClick={() => onLoad(item)}
            title={TIPS.calendar.load}
            className="w-full text-sm font-bold bg-primary-600 text-white rounded-xl py-3 hover:bg-primary-700 active:bg-primary-800 transition-colors flex items-center justify-center gap-1.5 cursor-pointer">
            <FolderOpen className="w-4 h-4" />
            <span>셋리스트 불러오기</span>
          </button>
        </div>
      )}
    </div>
  )
}

// ── 캘린더 본체: 월별 달력 / 목록(한 달 담당표) ───────────────────────────────

interface Props {
  history: WeeklyHistoryItem[]
  /** 월별 = 달력, 목록 = 토요일마다 한 줄인 담당표. 달·고른 토요일은 둘이 같이 쓴다 */
  view: 'calendar' | 'list'
  onLoad: (item: WeeklyHistoryItem) => void
  onEditEntries: (item: WeeklyHistoryItem) => void
  /** 기록이 없는 토요일에 셋리스트를 새로 적는다 */
  onAddEntries?: (date: string) => void
  /** 그 토요일 기록(담당자·셋리스트)을 지운다 */
  onDelete?: (item: WeeklyHistoryItem) => void
}

export function CalendarView({ history, view, onLoad, onEditEntries, onAddEntries, onDelete }: Props) {
  const queryClient = useQueryClient()
  const church = useAuthStore(s => s.user?.church ?? '')

  const [viewDate, setViewDate] = useState(() => defaultMonth())
  const year = viewDate.getFullYear()
  const month = viewDate.getMonth()
  const home = defaultMonth()
  const isHomeMonth = home.getFullYear() === year && home.getMonth() === month

  const byDate = useMemo(() => new Map(history.map(item => [item.week_end_date, item])), [history])
  const weeks = useMemo(() => buildRoster(byDate, year, month), [byDate, year, month])
  const missing = weeksMissingRoles(weeks)
  const suggestions = useRoleSuggestions(history)

  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const selectedWeek = weeks.find(w => w.date === selectedDate) ?? defaultWeek(weeks)

  const [editingDate, setEditingDate] = useState<string | null>(null)
  const [sharing, setSharing] = useState(false)
  const cardInput = useMemo(() => staffCardInput(weeks, year, month + 1, church), [weeks, year, month, church])

  function showMonth(d: Date) {
    setViewDate(d)
    setSelectedDate(null)
  }

  return (
    <div className="flex flex-col md:flex-row flex-1 min-h-0 md:overflow-hidden bg-white">

      {/* ── 달력 / 한 달 담당표 ── */}
      <div className="flex flex-col flex-1 min-w-0 md:overflow-y-auto bg-neutral-50/60 border-b md:border-b-0 md:border-r border-neutral-100">

        <div className="flex items-center gap-1 px-3 md:px-5 py-3 border-b border-neutral-100 bg-white shrink-0">
          <button onClick={() => showMonth(new Date(year, month - 1, 1))}
            title={TIPS.calendar.prevMonth}
            className="text-neutral-500 hover:text-neutral-800 w-9 h-9 flex items-center justify-center rounded-lg hover:bg-neutral-100 transition-colors cursor-pointer">
            <ChevronLeft className="w-5 h-5" />
          </button>
          <h2 className="min-w-[6.5rem] text-center text-base font-extrabold text-neutral-900">{year}년 {month + 1}월</h2>
          <button onClick={() => showMonth(new Date(year, month + 1, 1))}
            title={TIPS.calendar.nextMonth}
            className="text-neutral-500 hover:text-neutral-800 w-9 h-9 flex items-center justify-center rounded-lg hover:bg-neutral-100 transition-colors cursor-pointer">
            <ChevronRight className="w-5 h-5" />
          </button>
          {!isHomeMonth && (
            <button onClick={() => showMonth(defaultMonth())}
              title={TIPS.calendar.today}
              className="ml-1 text-xs font-bold text-primary-600 border border-primary-200 hover:bg-primary-50 rounded-full px-2.5 py-1 transition-colors cursor-pointer">
              오늘
            </button>
          )}
          <button onClick={() => setSharing(true)}
            title={TIPS.calendar.share}
            className="ml-auto inline-flex items-center gap-1.5 text-xs font-bold text-primary-700 bg-primary-50 hover:bg-primary-100 border border-primary-200 rounded-xl px-3 py-2 transition-colors cursor-pointer">
            <Share2 className="w-3.5 h-3.5" />
            <span>담당표 공유</span>
          </button>
        </div>

        <div className="p-3 md:p-5 flex flex-col gap-2.5 md:flex-1">
          <div className="px-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p className="text-xs text-neutral-500">
              토요일 예배 {weeks.length}번 ·{' '}
              {missing > 0
                ? <span className="font-bold text-amber-700">담당자가 빈 주 {missing}번</span>
                : <span className="font-semibold text-success-600">담당자가 모두 정해졌어요</span>}
            </p>
            {view === 'calendar' && (
              <ul className="flex items-center gap-2.5 text-[11px] font-semibold text-neutral-500">
                {ROLE_FIELDS.map(f => (
                  <li key={f} className="flex items-center gap-1">
                    <span className={`w-2 h-2 rounded-full ${ROLE_META[f].dotClass}`} />
                    {ROLE_META[f].label}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {view === 'calendar'
            ? <MonthGrid year={year} month={month} weeks={weeks} selectedDate={selectedWeek?.date ?? null} onSelect={setSelectedDate} />
            : <MonthRoster weeks={weeks} selectedDate={selectedWeek?.date ?? null} onSelect={setSelectedDate} />}
        </div>
      </div>

      {/* ── 고른 토요일 상세 ── */}
      <div className="md:w-80 lg:w-88 shrink-0 flex flex-col min-h-[300px] md:min-h-0">
        {selectedWeek && (
          <DetailPanel
            week={selectedWeek}
            onLoad={onLoad}
            onEditRoles={() => setEditingDate(selectedWeek.date)}
            onEditEntries={onEditEntries}
            onAddEntries={onAddEntries}
            onDelete={onDelete}
          />
        )}
      </div>

      {editingDate && (
        <RolesEditModal
          weekEndDate={editingDate}
          existing={byDate.get(editingDate) ?? null}
          suggestions={suggestions}
          onClose={() => setEditingDate(null)}
          onSaved={() => queryClient.invalidateQueries({ queryKey: ['history'] })}
        />
      )}

      {sharing && <StaffCardDialog input={cardInput} onClose={() => setSharing(false)} />}
    </div>
  )
}
