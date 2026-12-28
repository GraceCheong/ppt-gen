import { PENDING_APPROVAL } from '../../lib/pendingApproval'

/** 새 교회 가입 신청을 받은 뒤 — 가입 폼 자리에 안내 하나와 로그인으로 돌아가는 버튼만 (2026-12-28 사용자가 정함) */
export function PendingApprovalNotice({ onBack, backLabel }: { onBack: () => void; backLabel: string }) {
  return (
    <div className="space-y-3">
      <p role="status" className="rounded-lg border border-primary-100 bg-primary-50 p-3 text-center text-sm font-semibold text-primary-700">
        {PENDING_APPROVAL}
      </p>
      <button
        type="button"
        onClick={onBack}
        className="w-full border border-neutral-200 text-neutral-700 rounded-lg py-2 text-sm font-medium hover:bg-neutral-50 focus:bg-neutral-50 active:bg-neutral-100 transition-all duration-200 cursor-pointer"
      >
        {backLabel}
      </button>
    </div>
  )
}
