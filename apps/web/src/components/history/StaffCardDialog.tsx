import { useCallback } from 'react'
import { staffCardBlob, type StaffCardInput } from '../../lib/staffCard'
import { ShareImageDialog } from '../share/ShareImageDialog'

/** 한 달 일정표 이미지 — 그리기는 lib/staffCard.ts, 공유·저장은 ShareImageDialog */
export function StaffCardDialog({ input, onClose }: { input: StaffCardInput; onClose: () => void }) {
  const makeBlob = useCallback(() => staffCardBlob(input), [input])
  return (
    <ShareImageDialog
      title={`${input.year}년 ${input.month}월 일정표`}
      alt={`${input.year}년 ${input.month}월 예배 일정표`}
      fileName={`예배일정표_${input.year}-${String(input.month).padStart(2, '0')}.png`}
      shareTitle={`${input.month}월 예배 일정표`}
      makeBlob={makeBlob}
      onClose={onClose}
    />
  )
}
