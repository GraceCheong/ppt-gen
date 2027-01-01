import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  deleteHistoryEntry,
  fetchHistory,
  saveHistoryEntry,
  updateHistoryEntry,
  updateHistoryRoles,
  type WeeklyHistoryItem,
  type ManualEntry,
} from '../api/history'
import { useProjectStore } from '../store/projectStore'
import { useAuthStore } from '../store/authStore'
import { CalendarView, formatWeekLabel, RoleSuggestionLists } from '../components/history/CalendarView'
import { ROLE_FIELDS, ROLE_META } from '../lib/monthRoster'
import { normalizeSeq, parseRepertoireText } from '../lib/repertoire'
import { RoleLabel } from '../components/history/RoleLabel'
import { useRoleSuggestions } from '../hooks/useRoleSuggestions'
import { TIPS } from '../constants/tooltips'
import {
  Plus, X, List, Calendar as CalendarIcon, ArrowLeftRight, AlertCircle, Loader2, ChevronDown, Users, ListMusic,
} from 'lucide-react'
import { errorText } from '../lib/errorText'

// ── 날짜 ─────────────────────────────────────────────────────────────────────

function toLocalDateStr(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function thisOrNextSaturday(): string {
  const d = new Date()
  const diff = (6 - d.getDay() + 7) % 7
  d.setDate(d.getDate() + diff)
  return toLocalDateStr(d)
}

// ── 추가/수정 모달 ────────────────────────────────────────────────────────────

interface HistoryEntryModalProps {
  existing?: WeeklyHistoryItem
  /** 새로 적을 때 처음 날짜 — 캘린더에서 고른 토요일 */
  initialDate?: string
  onClose: () => void
  onSaved: () => void
}

function HistoryEntryModal({ existing, initialDate, onClose, onSaved }: HistoryEntryModalProps) {
  const isEdit = !!existing
  const [date, setDate] = useState(() =>
    existing ? existing.week_end_date : (initialDate ?? thisOrNextSaturday())
  )
  const [entries, setEntries] = useState<ManualEntry[]>(() =>
    existing?.sequence_entries.length
      ? existing.sequence_entries.map(e => ({ title: e.title, sequence: e.sequence }))
      : [{ title: '', sequence: '' }]
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pasteMode, setPasteMode] = useState(false)
  const [pasteText, setPasteText] = useState('')

  function addRow() { setEntries(p => [...p, { title: '', sequence: '' }]) }
  function removeRow(i: number) { setEntries(p => p.filter((_, idx) => idx !== i)) }
  function updateRow(i: number, field: keyof ManualEntry, val: string) {
    setEntries(p => p.map((e, idx) => idx === i ? { ...e, [field]: val } : e))
  }

  function applyPasteText() {
    const parsed = parseRepertoireText(pasteText)
    if (parsed.length) {
      setEntries(parsed)
      setPasteMode(false)
      setPasteText('')
    }
  }

  async function handleSave() {
    const valid = entries.filter(e => e.title.trim())
    if (!valid.length) { setError('곡을 하나 이상 입력하세요.'); return }
    setSaving(true); setError(null)
    try {
      const cleaned = valid.map(e => ({ title: e.title.trim(), sequence: e.sequence.trim() }))
      if (isEdit) {
        await updateHistoryEntry(existing!.week_end_date, { sequence_entries: cleaned })
      } else {
        await saveHistoryEntry(date, cleaned)
      }
      onSaved(); onClose()
    } catch (e) {
      setError(errorText(e, '저장 실패'))
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/40 backdrop-blur-xs px-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEdit ? '예배 셋리스트 수정' : '셋리스트 기록 추가'}
        className="bg-white border border-neutral-200/80 rounded-2xl shadow-2xl w-full max-w-md flex flex-col max-h-[85vh] overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 pt-5 pb-3 border-b border-neutral-100 bg-neutral-50/20">
          <h2 className="text-sm font-bold text-neutral-900">
            {isEdit ? '예배 셋리스트 수정' : '셋리스트 기록 추가'}
          </h2>
          <button 
            onClick={onClose} 
            title="닫기" 
            className="text-neutral-400 hover:text-neutral-600 hover:bg-neutral-100 rounded-lg p-1.5 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 px-6 py-4 space-y-4">
          {/* 날짜 */}
          <div className="flex flex-col gap-1.5">
            <label className="block text-[11px] font-bold text-neutral-500">예배 날짜 (주 안식일 기준)</label>
            {isEdit ? (
              <p className="text-xs font-bold text-neutral-800 bg-neutral-50 border border-neutral-200/50 rounded-lg px-3 py-2">{formatWeekLabel(existing!.week_end_date)}</p>
            ) : (
              <input
                type="date"
                value={date}
                onChange={e => setDate(e.target.value)}
                className="w-full border border-neutral-200 rounded-lg px-3 py-2 text-xs font-semibold outline-none bg-neutral-50/50 hover:bg-neutral-50 focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all text-neutral-800"
              />
            )}
          </div>

          {/* 곡 목록 */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold text-neutral-500">예배 곡 목록</label>
              <button
                onClick={() => { setPasteMode(v => !v); setPasteText('') }}
                className="text-[11px] font-bold text-primary-500 hover:text-primary-600 flex items-center gap-1 cursor-pointer"
                title={TIPS.history.pasteToggle(pasteMode)}
              >
                <ArrowLeftRight className="w-3 h-3" />
                <span>{pasteMode ? '개별 목록 편집' : '텍스트 일괄 붙여넣기'}</span>
              </button>
            </div>

            {pasteMode ? (
              <div className="space-y-2">
                <textarea
                  autoFocus
                  value={pasteText}
                  onChange={e => setPasteText(e.target.value)}
                  rows={8}
                  placeholder={'한 줄에 한 곡씩 입력하세요.\n예) 한나의노래 i-v-c-o\n예) i-v-c-o 한나의노래\n예) 한나의노래 (순서가 없는 경우도 가능)'}
                  className="w-full border border-neutral-200 rounded-xl px-4 py-3 text-xs outline-none bg-neutral-50/50 hover:bg-neutral-50 focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all resize-none font-mono leading-relaxed text-neutral-700"
                />
                <button
                  onClick={applyPasteText}
                  title={TIPS.history.pasteApply}
                  className="w-full text-xs font-semibold bg-neutral-800 hover:bg-neutral-900 text-white rounded-lg py-2 shadow-sm transition-all cursor-pointer"
                >
                  텍스트 분석하여 적용
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="space-y-2">
                  {entries.map((entry, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <span className="text-[10px] font-bold bg-neutral-100 text-neutral-500 w-5 h-5 flex items-center justify-center rounded-full shrink-0 select-none">{i + 1}</span>
                      <input
                        type="text" placeholder="곡 제목" value={entry.title}
                        onChange={e => updateRow(i, 'title', e.target.value)}
                        className="flex-1 border border-neutral-200 rounded-lg px-2.5 py-1.5 text-xs outline-none bg-neutral-50/50 hover:bg-neutral-50 focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all text-neutral-800"
                      />
                      <input
                        type="text" placeholder="순서 (i-v-c)" value={entry.sequence}
                        onChange={e => updateRow(i, 'sequence', e.target.value)}
                        onBlur={e => updateRow(i, 'sequence', normalizeSeq(e.target.value))}
                        className="w-24 border border-neutral-200 rounded-lg px-2.5 py-1.5 text-xs outline-none bg-neutral-50/50 hover:bg-neutral-50 focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all font-mono uppercase text-neutral-700 text-center"
                      />
                      <button 
                        onClick={() => removeRow(i)} 
                        title={TIPS.history.rowRemove} 
                        className="text-neutral-400 hover:text-danger-500 p-1 rounded hover:bg-neutral-100 shrink-0 cursor-pointer transition-colors"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
                <button 
                  onClick={addRow} 
                  title={TIPS.history.rowAdd} 
                  className="text-xs font-semibold text-primary-500 hover:text-primary-600 flex items-center gap-1 cursor-pointer select-none py-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>새 곡 행 추가</span>
                </button>
              </div>
            )}
          </div>
          {error && <p className="text-xs text-danger-500 font-medium">{error}</p>}
        </div>

        <div className="px-6 pb-5 pt-3 border-t border-neutral-100 flex gap-2 justify-end">
          <button onClick={onClose} title={TIPS.history.modalCancel} className="text-xs font-semibold border border-neutral-200 text-neutral-700 rounded-xl px-4 py-2.5 hover:bg-neutral-50 cursor-pointer">취소</button>
          <button
            onClick={handleSave} disabled={saving}
            title={TIPS.history.modalSave(isEdit)}
            className="text-xs font-bold bg-primary-600 text-white rounded-xl px-4 py-2.5 hover:bg-primary-700 active:bg-primary-800 transition-all cursor-pointer"
          >
            {saving ? '저장 중...' : (isEdit ? '수정 사항 저장' : '기록 저장')}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── 일정 추가 모달 ────────────────────────────────────────────────────────────

interface ScheduleRow {
  date: string
  worshipLeader: string
  accompanist: string
  prayerPerson: string
}

function nextSaturdays(n: number): string[] {
  const result: string[] = []
  const d = new Date()
  const diff = (6 - d.getDay() + 7) % 7 || 7
  d.setDate(d.getDate() + diff)
  for (let i = 0; i < n; i++) {
    result.push(toLocalDateStr(new Date(d)))
    d.setDate(d.getDate() + 7)
  }
  return result
}

function emptyRow(date: string): ScheduleRow {
  return { date, worshipLeader: '', accompanist: '', prayerPerson: '' }
}

/** 일정 입력칸 ↔ 이력의 역할 열 */
const SCHEDULE_FIELDS = [
  { key: 'worshipLeader', role: 'worship_leader' },
  { key: 'accompanist', role: 'accompanist' },
  { key: 'prayerPerson', role: 'prayer_person' },
] as const

interface ConflictEntry {
  newRow: ScheduleRow
  existing: WeeklyHistoryItem
  choice: 'keep' | 'replace'
}

function ScheduleAddModal({
  existingData,
  onClose,
  onSaved,
}: {
  existingData: WeeklyHistoryItem[]
  onClose: () => void
  onSaved: () => void
}) {
  const [rows, setRows] = useState<ScheduleRow[]>(() =>
    nextSaturdays(4).map(emptyRow)
  )
  const [conflicts, setConflicts] = useState<ConflictEntry[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const suggestions = useRoleSuggestions(existingData)

  function addRow() {
    const last = rows[rows.length - 1]?.date
    let next = ''
    if (last) {
      const d = new Date(last + 'T00:00:00')
      d.setDate(d.getDate() + 7)
      next = toLocalDateStr(d)
    }
    setRows(p => [...p, emptyRow(next)])
  }

  function removeRow(i: number) { setRows(p => p.filter((_, idx) => idx !== i)) }

  function updateRow(i: number, field: keyof ScheduleRow, val: string) {
    setRows(p => p.map((r, idx) => idx === i ? { ...r, [field]: val } : r))
  }

  function handleCheckConflicts() {
    const valid = rows.filter(r => r.date)
    if (!valid.length) { setError('날짜를 하나 이상 입력하세요.'); return }
    setError(null)

    const found: ConflictEntry[] = valid.reduce<ConflictEntry[]>((acc, r) => {
      const ex = existingData.find(d => d.week_end_date === r.date)
      if (ex && (ex.worship_leader || ex.accompanist || ex.prayer_person)) {
        acc.push({ newRow: r, existing: ex, choice: 'keep' })
      }
      return acc
    }, [])

    if (found.length > 0) {
      setConflicts(found)
    } else {
      doSave(valid, [])
    }
  }

  async function doSave(valid: ScheduleRow[], resolvedConflicts: ConflictEntry[]) {
    const skipDates = new Set(
      resolvedConflicts.filter(c => c.choice === 'keep').map(c => c.newRow.date)
    )
    const toSave = valid.filter(r => !skipDates.has(r.date))

    setSaving(true); setError(null)
    try {
      await Promise.all(toSave.map(r =>
        updateHistoryRoles(r.date, {
          worship_leader: r.worshipLeader.trim(),
          accompanist: r.accompanist.trim(),
          prayer_person: r.prayerPerson.trim(),
          event: '',
        })
      ))
      onSaved(); onClose()
    } catch (e) {
      setError(errorText(e, '저장 실패'))
      setSaving(false)
    }
  }

  function handleConflictConfirm() {
    const valid = rows.filter(r => r.date)
    doSave(valid, conflicts!)
  }

  function setConflictChoice(date: string, choice: 'keep' | 'replace') {
    setConflicts(prev => prev!.map(c =>
      c.newRow.date === date ? { ...c, choice } : c
    ))
  }

  const isConflictStage = conflicts !== null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/40 backdrop-blur-xs px-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="담당자 일정 추가"
        className="bg-white border border-neutral-200/80 rounded-2xl shadow-2xl w-full max-w-2xl flex flex-col max-h-[85vh] overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* 헤더 */}
        <div className="flex items-center justify-between px-6 pt-5 pb-3 border-b border-neutral-100 bg-neutral-50/20">
          <div>
            <h2 className="text-sm font-bold text-neutral-900">
              {isConflictStage ? '일정 충돌 확인' : '담당자 일정 추가'}
            </h2>
            <p className="text-[11px] text-neutral-500 mt-0.5 break-keep">
              {isConflictStage
                ? '이미 저장된 일정과 겹칩니다. 각 날짜별로 유지할 일정을 선택하세요.'
                : '안식일마다 리더·반주·지원을 적고 한꺼번에 저장합니다.'}
            </p>
          </div>
          <button onClick={onClose} className="text-neutral-400 hover:text-neutral-600 hover:bg-neutral-100 rounded-lg p-1.5 transition-colors cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 px-4 sm:px-6 py-4">
          {!isConflictStage ? (
            <>
              {/* 큰 화면은 표, 휴대폰은 토요일마다 카드 (날짜 한 줄 + 담당자 세 칸) */}
              <div className="hidden sm:grid grid-cols-[1.25fr_1fr_1fr_1fr_1.75rem] gap-2 mb-2 px-1">
                <span className="text-[11px] font-semibold text-neutral-500">날짜</span>
                {ROLE_FIELDS.map(f => (
                  <span key={f}><RoleLabel role={f} /></span>
                ))}
              </div>
              <div className="flex flex-col gap-2">
                {rows.map((row, i) => (
                  <div key={i} className="flex flex-col gap-2 rounded-xl border border-neutral-200 p-3 sm:grid sm:grid-cols-[1.25fr_1fr_1fr_1fr_1.75rem] sm:items-center sm:rounded-none sm:border-0 sm:p-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="date"
                        value={row.date}
                        onChange={e => updateRow(i, 'date', e.target.value)}
                        className="flex-1 min-w-0 border border-neutral-200 rounded-lg px-2.5 py-1.5 text-base sm:text-xs font-semibold outline-none bg-neutral-50/50 hover:bg-neutral-50 focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all text-neutral-800"
                      />
                      <button onClick={() => removeRow(i)} title={TIPS.history.rowRemove} className="sm:hidden text-neutral-400 hover:text-danger-500 p-1.5 rounded hover:bg-neutral-100 shrink-0 cursor-pointer transition-colors">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    {/* 휴대폰은 칸 위에 역할 이름 — 칸이 좁아 안내 글자가 잘린다 (크롬은 추천 목록 단추 자리도 비워 둔다) */}
                    <div className="grid grid-cols-3 gap-2 sm:contents">
                      {SCHEDULE_FIELDS.map(({ key, role }) => (
                        <label key={key} className="flex flex-col gap-1 min-w-0 sm:contents">
                          <span className="sm:hidden">
                            <RoleLabel role={role} size="xs" />
                          </span>
                          <input
                            type="text"
                            list={`schedule-suggest-${role}`}
                            value={row[key]}
                            placeholder="이름"
                            aria-label={ROLE_META[role].label}
                            onChange={e => updateRow(i, key, e.target.value)}
                            className="w-full min-w-0 border border-neutral-200 rounded-lg px-2 sm:px-2.5 py-1.5 text-base sm:text-xs outline-none bg-neutral-50/50 hover:bg-neutral-50 focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all text-neutral-700 placeholder:text-neutral-300"
                          />
                        </label>
                      ))}
                    </div>
                    <button onClick={() => removeRow(i)} title={TIPS.history.rowRemove} className="hidden sm:block text-neutral-300 hover:text-danger-500 p-1 rounded hover:bg-neutral-100 shrink-0 cursor-pointer transition-colors">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <RoleSuggestionLists idPrefix="schedule-suggest" suggestions={suggestions} />
              <button
                onClick={addRow}
                className="mt-3 text-xs font-semibold text-primary-500 hover:text-primary-600 flex items-center gap-1 cursor-pointer select-none py-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>행 추가</span>
              </button>
            </>
          ) : (
            <div className="flex flex-col gap-3">
              {conflicts.map(c => (
                <div
                  key={c.newRow.date}
                  className="border border-neutral-200/80 rounded-xl overflow-hidden"
                >
                  <div className="px-4 py-2.5 bg-neutral-50 border-b border-neutral-100">
                    <span className="text-xs font-bold text-neutral-800">{formatWeekLabel(c.newRow.date)}</span>
                  </div>
                  <div className="grid grid-cols-2 divide-x divide-neutral-100">
                    {/* 기존 */}
                    <button
                      onClick={() => setConflictChoice(c.newRow.date, 'keep')}
                      className={`p-4 text-left transition-colors cursor-pointer ${c.choice === 'keep' ? 'bg-primary-50' : 'bg-white hover:bg-neutral-50'}`}
                    >
                      <div className="flex items-center gap-1.5 mb-2">
                        <div className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center shrink-0 ${c.choice === 'keep' ? 'border-primary-500 bg-primary-500' : 'border-neutral-300'}`}>
                          {c.choice === 'keep' && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                        </div>
                        <span className={`text-[10px] font-bold ${c.choice === 'keep' ? 'text-primary-600' : 'text-neutral-400'}`}>기존 유지</span>
                      </div>
                      <RolesDisplay leader={c.existing.worship_leader} accompanist={c.existing.accompanist} prayer={c.existing.prayer_person} />
                    </button>
                    {/* 신규 */}
                    <button
                      onClick={() => setConflictChoice(c.newRow.date, 'replace')}
                      className={`p-4 text-left transition-colors cursor-pointer ${c.choice === 'replace' ? 'bg-primary-50' : 'bg-white hover:bg-neutral-50'}`}
                    >
                      <div className="flex items-center gap-1.5 mb-2">
                        <div className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center shrink-0 ${c.choice === 'replace' ? 'border-primary-500 bg-primary-500' : 'border-neutral-300'}`}>
                          {c.choice === 'replace' && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                        </div>
                        <span className={`text-[10px] font-bold ${c.choice === 'replace' ? 'text-primary-600' : 'text-neutral-400'}`}>새 일정으로 교체</span>
                      </div>
                      <RolesDisplay leader={c.newRow.worshipLeader} accompanist={c.newRow.accompanist} prayer={c.newRow.prayerPerson} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {error && <p className="mt-2 text-xs text-danger-500 font-medium">{error}</p>}
        </div>

        <div className="px-6 pb-5 pt-3 border-t border-neutral-100 flex gap-2 justify-end">
          {isConflictStage ? (
            <>
              <button
                onClick={() => setConflicts(null)}
                className="text-xs font-semibold border border-neutral-200 text-neutral-700 rounded-xl px-4 py-2.5 hover:bg-neutral-50 cursor-pointer"
              >
                돌아가기
              </button>
              <button
                onClick={handleConflictConfirm}
                disabled={saving}
                className="text-xs font-bold bg-primary-600 text-white rounded-xl px-4 py-2.5 hover:bg-primary-700 active:bg-primary-800 transition-all cursor-pointer disabled:opacity-50"
              >
                {saving ? '저장 중...' : '확인 후 저장'}
              </button>
            </>
          ) : (
            <>
              <button onClick={onClose} className="text-xs font-semibold border border-neutral-200 text-neutral-700 rounded-xl px-4 py-2.5 hover:bg-neutral-50 cursor-pointer">취소</button>
              <button
                onClick={handleCheckConflicts}
                disabled={saving}
                className="text-xs font-bold bg-primary-600 text-white rounded-xl px-4 py-2.5 hover:bg-primary-700 active:bg-primary-800 transition-all cursor-pointer disabled:opacity-50"
              >
                일정 저장
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function RolesDisplay({ leader, accompanist, prayer }: { leader: string; accompanist: string; prayer: string }) {
  const empty = !leader && !accompanist && !prayer
  if (empty) return <p className="text-[10px] text-neutral-300 font-medium">담당자 없음</p>
  return (
    <div className="flex flex-col gap-0.5">
      {[[ROLE_META.worship_leader.label, leader], [ROLE_META.accompanist.label, accompanist], [ROLE_META.prayer_person.label, prayer]].map(([label, val]) =>
        val ? (
          <p key={label} className="text-[10px] text-neutral-600">
            <span className="text-neutral-400 font-bold">{label} </span>{val}
          </p>
        ) : null
      )}
    </div>
  )
}

// ── '추가' 메뉴 ──────────────────────────────────────────────────────────────

function AddMenu({ onAddSchedule, onAddEntry }: { onAddSchedule: () => void; onAddEntry: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function handleOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [open])

  const items = [
    { icon: Users, title: '담당자 일정', desc: '여러 주의 리더·반주·지원을 한 번에', onClick: onAddSchedule },
    { icon: ListMusic, title: '셋리스트 기록', desc: '부른 곡과 진행 순서를 저장', onClick: onAddEntry },
  ]

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(o => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={TIPS.history.add}
        className="shrink-0 text-xs font-bold bg-primary-600 text-white hover:bg-primary-700 rounded-xl pl-3 pr-2.5 py-2 cursor-pointer shadow-sm transition-colors flex items-center gap-1"
      >
        <Plus className="w-3.5 h-3.5" />
        <span>추가</span>
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full mt-1.5 w-64 bg-white border border-neutral-200 rounded-2xl shadow-xl z-30 p-1.5">
          {items.map(({ icon: Icon, title, desc, onClick }) => (
            <button
              key={title}
              role="menuitem"
              onClick={() => { setOpen(false); onClick() }}
              className="w-full text-left flex items-start gap-3 px-3 py-2.5 rounded-xl hover:bg-neutral-50 transition-colors cursor-pointer"
            >
              <Icon className="w-4 h-4 text-primary-500 mt-0.5 shrink-0" />
              <span className="min-w-0">
                <span className="block text-sm font-bold text-neutral-800">{title}</span>
                <span className="block text-[11px] text-neutral-500 mt-0.5">{desc}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ── 불러오기 전에 묻기 ────────────────────────────────────────────────────────

function LoadChoiceDialog({ count, onPick, onClose }: {
  count: number
  onPick: (how: 'replace' | 'append') => void
  onClose: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/40 backdrop-blur-xs px-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="셋리스트 불러오기"
        className="bg-white border border-neutral-200/80 rounded-2xl shadow-2xl w-full max-w-xs p-5 flex flex-col gap-2"
        onClick={e => e.stopPropagation()}
        onKeyDown={e => { if (e.key === 'Escape') onClose() }}
      >
        <p className="text-sm font-bold text-neutral-900 mb-1">작업 중인 곡이 {count}곡 있어요</p>
        <button onClick={() => onPick('replace')} className="text-sm font-bold bg-primary-600 text-white hover:bg-primary-700 rounded-xl px-3 py-2.5 cursor-pointer transition-colors">
          바꾸기
        </button>
        <button onClick={() => onPick('append')} className="text-sm font-bold border border-neutral-200 text-neutral-800 hover:bg-neutral-50 rounded-xl px-3 py-2.5 cursor-pointer transition-colors">
          뒤에 붙이기
        </button>
        <button autoFocus onClick={onClose} className="text-sm font-bold text-neutral-500 hover:text-neutral-800 rounded-xl px-3 py-2 cursor-pointer">
          취소
        </button>
      </div>
    </div>
  )
}

// ── 페이지 ───────────────────────────────────────────────────────────────────

type ViewMode = 'calendar' | 'list'

export function HistoryPage() {
  const navigate = useNavigate()
  const { songs, loadSongs, addSongs } = useProjectStore()
  const { mode: authMode } = useAuthStore()
  const queryClient = useQueryClient()
  /** 셋리스트 새로 적기 — 값은 처음 날짜 (null이면 닫힘, ''이면 다가오는 토요일) */
  const [addEntryDate, setAddEntryDate] = useState<string | null>(null)
  const [showAddSchedule, setShowAddSchedule] = useState(false)
  const [editingItem, setEditingItem] = useState<WeeklyHistoryItem | null>(null)
  const [viewMode, setViewMode] = useState<ViewMode>('calendar')
  /** 지금 셋리스트에 곡이 있어, 어떻게 불러올지 묻는 중인 기록 */
  const [loadingItem, setLoadingItem] = useState<WeeklyHistoryItem | null>(null)

  const { data = [], isLoading, isError } = useQuery({
    queryKey: ['history'],
    queryFn: () => fetchHistory(2020),
    staleTime: 60_000,
    enabled: authMode === 'user',
  })

  // Guest 차단 화면
  if (authMode !== 'user') {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4 text-center px-6 py-20 bg-white select-none">
        <div className="w-12 h-12 rounded-full bg-neutral-50 border border-neutral-100 flex items-center justify-center">
          <AlertCircle className="w-6 h-6 text-neutral-300 animate-pulse" />
        </div>
        <div>
          <p className="text-xs font-semibold text-neutral-700">로그인이 필요한 기능입니다</p>
          <p className="text-[10px] text-neutral-400 mt-1">예배 이력 확인 및 캘린더 기능은 로그인 후에 제공됩니다.</p>
        </div>
        <button
          onClick={() => navigate('/app')}
          className="text-xs font-bold text-primary-500 hover:text-primary-600 border border-primary-200/50 hover:bg-primary-50/30 rounded-xl px-4 py-2 cursor-pointer transition-all mt-2"
        >
          작업 화면으로 돌아가기
        </button>
      </div>
    )
  }

  /** 이력의 곡을 작업 화면으로 — 바꾸기(replace) 또는 지금 곡 뒤에 붙이기(append) */
  function applyLoad(item: WeeklyHistoryItem, how: 'replace' | 'append') {
    const loaded = item.sequence_entries.map((e, i) => ({
      id: `hist_${item.week_end_date}_${i}`,
      title: e.title,
      sequence: e.sequence,
      lyrics: item.lyrics_by_title[e.title] ?? '',
    }))
    if (how === 'replace') loadSongs(loaded)
    else addSongs(loaded.map(({ title, sequence, lyrics }) => ({ title, sequence, lyrics })))
    navigate('/app')
  }

  function handleLoad(item: WeeklyHistoryItem) {
    if (songs.length) setLoadingItem(item)
    else applyLoad(item, 'replace')
  }

  function handleSaved() {
    queryClient.invalidateQueries({ queryKey: ['history'] })
    queryClient.invalidateQueries({ queryKey: ['graph'] })
  }

  async function handleDelete(item: WeeklyHistoryItem) {
    const [, m, d] = item.week_end_date.split('-').map(Number)
    if (!window.confirm(`${m}월 ${d}일 기록을 지울까요?\n담당자와 셋리스트가 모두 지워집니다.`)) return
    try {
      await deleteHistoryEntry(item.week_end_date)
      handleSaved()
    } catch (e) {
      alert(errorText(e, '삭제 실패'))
    }
  }

  return (
    <div className="flex flex-col h-full bg-white select-none">
      {/* 상단 헤더 */}
      <div className="px-4 sm:px-6 py-3 border-b border-neutral-200 flex items-center gap-3 shrink-0 justify-between bg-white">
        <div className="min-w-0">
          <h1 className="text-base font-bold text-neutral-900">예배 캘린더</h1>
          <p className="hidden sm:block text-[11px] text-neutral-500 mt-0.5">안식일 예배의 담당자와 셋리스트를 한 달씩 봅니다.</p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-xl overflow-hidden border border-neutral-200 shrink-0 p-0.5 gap-0.5 bg-white">
            {(['calendar', 'list'] as ViewMode[]).map(v => (
              <button
                key={v}
                onClick={() => setViewMode(v)}
                title={v === 'calendar' ? TIPS.history.viewCalendar : TIPS.history.viewList}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer flex items-center gap-1
                  ${viewMode === v ? 'bg-neutral-900 text-white' : 'bg-transparent text-neutral-500 hover:text-neutral-800'}`}
              >
                {v === 'calendar' ? <CalendarIcon className="w-3 h-3" /> : <List className="w-3 h-3" />}
                <span>{v === 'calendar' ? '월별' : '목록'}</span>
              </button>
            ))}
          </div>

          <AddMenu onAddSchedule={() => setShowAddSchedule(true)} onAddEntry={() => setAddEntryDate('')} />
        </div>
      </div>

      {isLoading && (
        <div className="flex-1 flex flex-col items-center justify-center text-xs text-neutral-400 gap-2">
          <Loader2 className="w-5 h-5 text-primary-500 animate-spin" />
          <span>불러오는 중...</span>
        </div>
      )}
      {isError && (
        <div className="m-5 text-xs text-danger-700 bg-danger-50 border border-danger-100 rounded-xl p-4 flex items-start gap-2.5 font-medium leading-normal">
          <AlertCircle className="w-4 h-4 text-danger-500 shrink-0 mt-0.5" />
          <span>이력을 불러오지 못했습니다. 서버 상태나 인터넷 연결을 확인해 주세요.</span>
        </div>
      )}

      {!isLoading && !isError && (
        <CalendarView
          history={data}
          view={viewMode}
          onLoad={handleLoad}
          onEditEntries={setEditingItem}
          onAddEntries={setAddEntryDate}
          onDelete={handleDelete}
        />
      )}

      {showAddSchedule && (
        <ScheduleAddModal
          existingData={data}
          onClose={() => setShowAddSchedule(false)}
          onSaved={handleSaved}
        />
      )}

      {addEntryDate !== null && (
        <HistoryEntryModal
          initialDate={addEntryDate || undefined}
          onClose={() => setAddEntryDate(null)}
          onSaved={handleSaved}
        />
      )}

      {loadingItem && (
        <LoadChoiceDialog
          count={songs.length}
          onPick={(how) => applyLoad(loadingItem, how)}
          onClose={() => setLoadingItem(null)}
        />
      )}

      {editingItem && (
        <HistoryEntryModal
          existing={editingItem}
          onClose={() => setEditingItem(null)}
          onSaved={handleSaved}
        />
      )}
    </div>
  )
}

