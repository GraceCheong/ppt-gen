import { ROLE_META, type RoleField } from '../../lib/monthRoster'

/** 역할 색 라벨 — 리더·반주·지원 (색은 ROLE_META, 공유 이미지와 같은 값) */
export function RoleLabel({ role, size = 'sm' }: { role: RoleField; size?: 'xs' | 'sm' }) {
  const { label, chipBg, chipText } = ROLE_META[role]
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-md font-semibold leading-none
        ${size === 'xs' ? 'px-1 py-[3px] text-[10px]' : 'px-1.5 py-1 text-[11px]'}`}
      style={{ backgroundColor: chipBg, color: chipText }}
    >
      {label}
    </span>
  )
}
