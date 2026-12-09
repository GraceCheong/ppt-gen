interface Props {
  tags?: string[] | null
  /** 검색어에 맞은 태그 — 강조해서 보여 준다 */
  matched?: string[] | null
  /** 작은 글씨 (검색 결과 · 격자 카드) */
  small?: boolean
  className?: string
}

/** 곡 태그 칩 목록 — 검색어에 맞은 태그는 primary 색, 나머지는 회색. 태그가 없으면 아무것도 그리지 않는다 */
export function TagChips({ tags, matched, small = false, className = '' }: Props) {
  if (!tags?.length) return null
  const size = small ? 'text-[9px]' : 'text-[10px]'
  return (
    <div className={`flex flex-wrap gap-1 ${className}`}>
      {tags.map(tag => {
        const hit = matched?.includes(tag) ?? false
        return (
          <span
            key={tag}
            className={`inline-flex items-center ${size} font-semibold rounded px-1.5 py-0.5 border ${
              hit ? 'text-primary-700 bg-primary-50 border-primary-100' : 'text-neutral-500 bg-neutral-50 border-neutral-200/70'
            }`}
          >
            <span className={hit ? 'text-primary-400' : 'text-neutral-300'}>#</span>{tag}
          </span>
        )
      })}
    </div>
  )
}
