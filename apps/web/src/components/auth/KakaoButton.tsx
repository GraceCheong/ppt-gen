interface KakaoButtonProps {
  label: string
  onClick: () => void
  disabled?: boolean
  /** 내 정보 화면처럼 줄 안에 들어가는 작은 버튼 */
  compact?: boolean
}

/** 카카오 버튼 — 카카오 로그인 디자인 가이드의 색 (#FEE500 바탕, 검정 말풍선, 85% 검정 글자) */
export function KakaoButton({ label, onClick, disabled, compact }: KakaoButtonProps) {
  const size = compact ? 'px-3 py-2 text-xs' : 'w-full py-2.5 text-sm'
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`${size} inline-flex items-center justify-center gap-2 rounded-lg bg-[#FEE500] font-semibold text-black/85 hover:brightness-95 active:brightness-90 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 cursor-pointer`}
    >
      <svg viewBox="0 0 24 24" className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} aria-hidden="true">
        <path
          fill="#000000"
          d="M12 3.5c-5.25 0-9.5 3.32-9.5 7.42 0 2.65 1.77 4.98 4.44 6.29l-.9 3.32c-.08.3.26.53.52.36l3.96-2.62c.48.05.97.08 1.48.08 5.25 0 9.5-3.32 9.5-7.43S17.25 3.5 12 3.5z"
        />
      </svg>
      {label}
    </button>
  )
}
