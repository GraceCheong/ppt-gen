import { ROLE_META, type RoleField } from '../../lib/monthRoster'

/** 역할 색 라벨 — 리더·반주·지원 */
export function RoleLabel({ role, size = 'sm' }: { role: RoleField; size?: 'xs' | 'sm' }) {
  return (
    <span className={`inline-flex shrink-0 items-center justify-center rounded-md font-semibold leading-none
      ${size === 'xs' ? 'px-1 py-[3px] text-[10px]' : 'px-1.5 py-1 text-[11px]'} ${ROLE_META[role].chipClass}`}>
      {ROLE_META[role].label}
    </span>
  )
}
