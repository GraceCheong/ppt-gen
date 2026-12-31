import type { ChurchChoice, ChurchMode } from '../../hooks/useChurchChoice'

const MODES: { id: ChurchMode; label: string }[] = [
  { id: 'code', label: '초대 코드' },
  { id: 'new', label: '새 교회' },
]

const INPUT =
  'w-full border border-neutral-200 rounded-lg px-3 py-2 text-sm outline-none bg-neutral-50/50 hover:bg-neutral-50 focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all duration-200 placeholder:text-neutral-400'

/** 교회 칸 — 초대 코드 / 새 교회 (회원가입 · 카카오 가입 공통). 교회 목록은 보여 주지 않는다 (2026-12-28 사용자가 정함) */
export function ChurchPicker({ choice }: { choice: ChurchChoice }) {
  return (
    <div>
      <label className="block text-xs font-semibold text-neutral-600 mb-1.5">교회 *</label>
      <div className="grid grid-cols-2 gap-1 p-1 mb-2 rounded-lg bg-neutral-100">
        {MODES.map(m => (
          <button
            key={m.id}
            type="button"
            aria-pressed={choice.mode === m.id}
            onClick={() => choice.setMode(m.id)}
            className={`rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              choice.mode === m.id ? 'bg-white text-primary-700 shadow-sm' : 'text-neutral-500 hover:text-neutral-700'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {choice.mode === 'code' ? (
        <input
          key="code"
          type="text"
          autoFocus={choice.switched}
          aria-label="초대 코드"
          value={choice.inviteCode}
          onChange={e => choice.setInviteCode(e.target.value)}
          placeholder="XXXX-XXXX"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className={`${INPUT} font-mono uppercase tracking-wider`}
        />
      ) : (
        <>
          <input
            key="new"
            type="text"
            autoFocus
            aria-label="교회 이름"
            value={choice.newChurch}
            onChange={e => choice.setNewChurch(e.target.value)}
            placeholder="예: 서울교회"
            className={INPUT}
          />
          <label className="block text-xs font-semibold text-neutral-600 mt-2 mb-1.5">
            악보 드라이브 폴더 링크 <span className="font-normal text-neutral-400">(선택)</span>
          </label>
          <input
            type="url"
            aria-label="악보 드라이브 폴더 링크"
            value={choice.driveUrl}
            onChange={e => choice.setDriveUrl(e.target.value)}
            placeholder="https://drive.google.com/drive/folders/…"
            className={INPUT}
          />
          <p className="text-[10px] text-neutral-400 mt-1">링크가 있는 사용자가 볼 수 있는 교회 폴더예요. 나중에 악보 드라이브에서 신청해도 돼요.</p>
          {choice.existing && (
            <div role="alert" className="mt-2 rounded-lg border border-warning-100 bg-warning-50 p-2.5">
              <p className="text-xs font-medium text-warning-600">이미 있는 교회예요. 교회 멤버에게 초대 코드를 받아 가입해 주세요.</p>
              <button
                type="button"
                onClick={() => choice.setMode('code')}
                className="mt-1.5 text-xs font-semibold text-primary-600 hover:text-primary-700 underline cursor-pointer"
              >
                초대 코드 입력
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
