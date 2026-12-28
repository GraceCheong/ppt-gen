import { Crown } from 'lucide-react'
import type { RoleField } from '../../lib/monthRoster'
import { CROWN_COLOR, type RoleTop } from '../../lib/staffStats'
import { RoleLabel } from '../history/RoleLabel'

/** 한 역할을 가장 많이 맡은 사람 (동점이면 함께) — 담당자 순위와 연간 결산 */
export function RoleTopCard({ role, top }: { role: RoleField; top: RoleTop | null }) {
  return (
    <div className="min-w-0 rounded-2xl border border-neutral-200 bg-white shadow-sm px-2 py-3 md:p-4 flex flex-col items-center gap-1.5 text-center">
      <RoleLabel role={role} />
      {!top ? (
        <p className="py-3 text-xs text-neutral-400">기록 없음</p>
      ) : (
        <>
          <Crown className="w-4 h-4" style={{ color: CROWN_COLOR }} aria-hidden />
          <p className="text-[15px] md:text-base font-semibold leading-snug text-neutral-900 break-keep">
            {top.names.slice(0, 2).join(' · ')}
            {top.names.length > 2 && <span className="text-xs font-medium text-neutral-400"> 외 {top.names.length - 2}명</span>}
          </p>
          <p className="text-xs text-neutral-500">
            <span className="font-semibold tabular-nums text-neutral-800">{top.count}</span>번
          </p>
        </>
      )}
    </div>
  )
}
