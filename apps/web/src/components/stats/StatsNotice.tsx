import { AlertCircle } from 'lucide-react'

/** 통계 탭의 안내 화면 — 손님(로그인 필요), 기록 없음 */
export function StatsNotice({ title, detail, action, onAction }: { title: string; detail: string; action: string; onAction: () => void }) {
  return (
    <div className="h-full flex flex-col items-center justify-center gap-4 text-center px-6 py-20 bg-white select-none">
      <div className="w-12 h-12 rounded-full bg-neutral-50 border border-neutral-100 flex items-center justify-center">
        <AlertCircle className="w-6 h-6 text-neutral-300" />
      </div>
      <div>
        <p className="text-xs font-semibold text-neutral-700">{title}</p>
        <p className="text-[11px] text-neutral-400 mt-1">{detail}</p>
      </div>
      <button
        type="button"
        onClick={onAction}
        className="text-xs font-semibold text-primary-600 hover:text-primary-700 border border-primary-200/60 hover:bg-primary-50/40 rounded-xl px-4 py-2 cursor-pointer transition-colors"
      >
        {action}
      </button>
    </div>
  )
}
