import type { ChurchChoice } from '../../hooks/useChurchChoice'

/** 교회 선택 칸 — 목록에서 고르기 / 직접 입력 (회원가입 · 카카오 가입 공통) */
export function ChurchPicker({ choice }: { choice: ChurchChoice }) {
  return (
    <div>
      <label className="block text-xs font-semibold text-neutral-600 mb-1.5">교회 *</label>

      {choice.mode === 'select' ? (
        <>
          <select
            value={choice.church}
            onChange={e => choice.setChurch(e.target.value)}
            className="w-full border border-neutral-200 rounded-lg px-3 py-2 text-sm outline-none bg-neutral-50/50 hover:bg-neutral-50 focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all duration-200"
          >
            <option value="" disabled>교회를 고르세요</option>
            {choice.churches.map(c => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={choice.typeNew}
            className="text-[10px] text-primary-500 hover:text-primary-700 mt-1.5 underline cursor-pointer"
          >
            목록에 없는 교회라면 직접 입력
          </button>
        </>
      ) : (
        <>
          <input
            type="text"
            autoFocus
            value={choice.newChurch}
            onChange={e => choice.setNewChurch(e.target.value)}
            placeholder="예: 서울중앙"
            className="w-full border border-neutral-200 rounded-lg px-3 py-2 text-sm outline-none bg-neutral-50/50 hover:bg-neutral-50 focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all duration-200 placeholder:text-neutral-400"
          />
          <p className="text-[10px] text-neutral-400 mt-1">'교회'를 제외한 교회명만 입력해 주세요.</p>
          {choice.churches.length > 0 && (
            <button
              type="button"
              onClick={choice.pickFromList}
              className="text-[10px] text-primary-500 hover:text-primary-700 mt-0.5 underline cursor-pointer"
            >
              기존 교회 목록에서 선택
            </button>
          )}
        </>
      )}

      {choice.needsCode && (
        <div className="mt-3">
          <label className="block text-xs font-semibold text-neutral-600 mb-1.5">초대 코드 *</label>
          <input
            type="text"
            value={choice.inviteCode}
            onChange={e => choice.setInviteCode(e.target.value)}
            placeholder="예: K7M2-PQ4X"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            className="w-full border border-neutral-200 rounded-lg px-3 py-2 text-sm font-mono tracking-wider outline-none bg-neutral-50/50 hover:bg-neutral-50 focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all duration-200 placeholder:text-neutral-400 placeholder:font-sans placeholder:tracking-normal"
          />
          <p className="text-[10px] text-neutral-400 mt-1">이미 있는 교회는 그 교회 멤버에게 받은 초대 코드가 있어야 가입할 수 있어요. 멤버는 '내 정보'에서 코드를 볼 수 있어요.</p>
        </div>
      )}
    </div>
  )
}
