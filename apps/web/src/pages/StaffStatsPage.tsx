import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, Loader2 } from 'lucide-react'
import { fetchHistory } from '../api/history'
import { useAuthStore } from '../store/authStore'
import { ROLE_FIELDS, ROLE_META, type RoleField } from '../lib/monthRoster'
import {
  RANK_MEDALS, defaultPeriod, rankPeople, roleTop, staffStats, statsYears,
  type RankKey, type RankedPerson, type StatsPeriod,
} from '../lib/staffStats'
import { RoleLabel } from '../components/history/RoleLabel'
import { RoleTopCard } from '../components/stats/RoleTopCard'
import { StatsNotice } from '../components/stats/StatsNotice'

/** 재미로 보는 통계 › 담당자 순위 — 해마다 누가 어느 역할을 몇 번 맡았나 (캘린더 기록으로 센다) */
export function StaffStatsPage() {
  const navigate = useNavigate()
  const { mode } = useAuthStore()
  const { data: history = [], isLoading, isError } = useQuery({
    queryKey: ['history'],
    queryFn: () => fetchHistory(2020),
    staleTime: 60_000,
    enabled: mode === 'user',
  })
  const years = useMemo(() => statsYears(history), [history])
  const [picked, setPicked] = useState<StatsPeriod | null>(null)
  const period: StatsPeriod =
    picked !== null && (picked === 'all' || years.includes(picked)) ? picked : defaultPeriod(history)
  const [rankKey, setRankKey] = useState<RankKey>('total')
  const stats = useMemo(() => staffStats(history, period), [history, period])
  const ranking = useMemo(() => rankPeople(stats.people, rankKey), [stats, rankKey])

  if (mode !== 'user') {
    return (
      <StatsNotice
        title="로그인이 필요한 기능입니다"
        detail="담당자 순위는 내 교회 캘린더 기록으로 셉니다. 로그인 후에 볼 수 있어요."
        action="워십 그래프 보기"
        onAction={() => navigate('/graph')}
      />
    )
  }
  if (isLoading) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-neutral-400">
        <Loader2 className="w-5 h-5 text-primary-500 animate-spin" />
        <span>불러오는 중...</span>
      </div>
    )
  }
  if (isError) {
    return (
      <div className="m-5 text-xs text-danger-600 bg-danger-50 border border-danger-100 rounded-xl p-4 flex items-start gap-2.5 font-medium">
        <AlertCircle className="w-4 h-4 text-danger-500 shrink-0 mt-0.5" />
        <span>캘린더 기록을 불러올 수 없습니다. 인터넷이나 서버 상태를 확인해 주세요.</span>
      </div>
    )
  }
  if (years.length === 0) {
    return (
      <StatsNotice
        title="아직 담당자 기록이 없어요"
        detail="캘린더에서 토요일마다 리더·반주·지원을 적으면 여기서 셀 수 있어요."
        action="캘린더로 가기"
        onAction={() => navigate('/history')}
      />
    )
  }

  const periods: StatsPeriod[] = years.length > 1 ? [...years, 'all'] : years
  const keyLabel = rankKey === 'total' ? '담당' : ROLE_META[rankKey].label
  return (
    <div className="h-full overflow-y-auto bg-neutral-50/60">
      <div className="mx-auto max-w-3xl px-4 md:px-6 py-4 md:py-6 flex flex-col gap-4">
        {/* 기간 — 연도마다, 여러 해면 '전체'도 */}
        <div className="flex items-center gap-1.5 overflow-x-auto" role="group" aria-label="기간">
          {periods.map(p => (
            <button
              key={p}
              type="button"
              onClick={() => setPicked(p)}
              aria-pressed={p === period}
              className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer
                ${p === period ? 'bg-neutral-900 border-neutral-900 text-white' : 'bg-white border-neutral-200 text-neutral-600 hover:bg-neutral-50'}`}
            >
              {p === 'all' ? '전체' : `${p}년`}
            </button>
          ))}
        </div>
        <p className="px-1 -mt-1 text-xs text-neutral-500">
          예배 {stats.services}번 · 섬긴 사람 {stats.people.length}명
          {stats.upcoming > 0 && <span className="text-neutral-400"> · 예정된 {stats.upcoming}번은 그날이 지나면 들어가요</span>}
        </p>

        {stats.services === 0 ? (
          // 미리 정해 둔 일정만 있는 해 (새해 첫 주 등) — 아직 셀 예배가 없다
          <section className="rounded-2xl border border-neutral-200 bg-white shadow-sm px-4 py-10 text-center">
            <p className="text-sm font-semibold text-neutral-800">
              {period === 'all' ? '아직 지난 예배가 없어요' : `${period}년에는 아직 지난 예배가 없어요`}
            </p>
            <p className="mt-1 text-xs text-neutral-500">담당자 순위는 예배가 끝난 주만 셉니다.</p>
          </section>
        ) : (<>

        {/* 역할마다 가장 많이 맡은 사람 */}
        <section aria-label="역할별 1위" className="grid grid-cols-3 gap-2 md:gap-3">
          {ROLE_FIELDS.map(f => <RoleTopCard key={f} role={f} top={roleTop(stats.people, f)} />)}
        </section>

        {/* 순위 — 합계 또는 한 역할 기준 */}
        <section className="rounded-2xl border border-neutral-200 bg-white shadow-sm overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-neutral-100">
            <h2 className="text-sm font-bold text-neutral-900">담당 순위</h2>
            <div className="flex rounded-xl border border-neutral-200 p-0.5 gap-0.5 bg-white" role="group" aria-label="순위 기준">
              {(['total', ...ROLE_FIELDS] as RankKey[]).map(k => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setRankKey(k)}
                  aria-pressed={k === rankKey}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer
                    ${k === rankKey ? 'bg-neutral-900 text-white' : 'text-neutral-500 hover:text-neutral-800'}`}
                >
                  {k === 'total' ? '합계' : ROLE_META[k].label}
                </button>
              ))}
            </div>
          </div>
          {ranking.length === 0 ? (
            <p className="px-4 py-10 text-center text-xs text-neutral-400">이 기간에는 {keyLabel} 기록이 없어요.</p>
          ) : (
            <ol className="divide-y divide-neutral-100">
              {ranking.map(entry => (
                <RankRow key={entry.person.name} entry={entry} rankKey={rankKey} max={ranking[0].count} />
              ))}
            </ol>
          )}
        </section>
        </>)}
      </div>
    </div>
  )
}

function RankRow({ entry, rankKey, max }: { entry: RankedPerson; rankKey: RankKey; max: number }) {
  const { rank, person, count } = entry
  const medal = rank <= 3 ? RANK_MEDALS[rank - 1] : null
  // 합계면 역할마다 한 토막씩, 한 역할이면 한 토막 — 막대 길이는 1위 대비
  const segments: { role: RoleField; n: number }[] = rankKey === 'total'
    ? ROLE_FIELDS.filter(f => person.counts[f] > 0).map(f => ({ role: f, n: person.counts[f] }))
    : [{ role: rankKey, n: count }]
  return (
    <li className="grid grid-cols-[1.75rem_minmax(0,1fr)_3.25rem] items-center gap-x-3 px-4 py-3">
      <span
        className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold tabular-nums
          ${medal ? '' : 'bg-neutral-100 text-neutral-500'}`}
        style={medal ? { backgroundColor: medal.bg, color: medal.text } : undefined}
        aria-label={`${rank}위`}
      >
        {rank}
      </span>
      <div className="min-w-0">
        <p className="truncate text-[15px] font-medium text-neutral-900">{person.name}</p>
        <div className="mt-1.5 h-2 rounded-full bg-neutral-100 overflow-hidden">
          <div className="flex h-full gap-0.5" style={{ width: `${(count / max) * 100}%` }}>
            {segments.map(s => (
              <span key={s.role} className="h-full first:rounded-l-full last:rounded-r-full"
                style={{ flex: `${s.n} 1 0%`, backgroundColor: ROLE_META[s.role].bar }} />
            ))}
          </div>
        </div>
        {rankKey === 'total' && (
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {segments.map(s => (
              <span key={s.role} className="inline-flex items-center gap-1">
                <RoleLabel role={s.role} size="xs" />
                <span className="text-xs font-medium tabular-nums text-neutral-700">{s.n}</span>
              </span>
            ))}
          </p>
        )}
      </div>
      {/* 횟수 칸 너비를 고정해 줄마다 막대 길이의 기준이 같게 */}
      <span className="text-right text-base font-semibold tabular-nums text-neutral-900">
        {count}<span className="ml-0.5 text-xs font-medium text-neutral-400">번</span>
      </span>
    </li>
  )
}
