import { useEffect, useState } from 'react'
import { Download, Loader2, Share2, X } from 'lucide-react'

interface Props {
  /** 대화상자 제목 — '2027년 1월 일정표' */
  title: string
  /** 이미지 대체 텍스트 */
  alt: string
  /** 저장할 PNG 이름 */
  fileName: string
  /** 공유 창에 넘길 제목 */
  shareTitle: string
  /** 이미지를 그린다 — 열 때 한 번 부르므로 useCallback으로 넘긴다 */
  makeBlob: () => Promise<Blob>
  onClose: () => void
}

/**
 * 공유 이미지 대화상자 — 열 때 그려 두고, '공유하기'는 휴대폰 공유 창(카카오톡 등)으로, '이미지 저장'은 PNG로 받는다.
 * 사파리는 사용자가 누른 직후에만 공유 창을 열어 주므로, 이미지를 미리 만들어 두고 버튼에서는 바로 share를 부른다.
 * 일정표 공유(StaffCardDialog)와 연간 결산 공유가 같이 쓴다.
 */
export function ShareImageDialog({ title, alt, fileName, shareTitle, makeBlob, onClose }: Props) {
  const [card, setCard] = useState<{ file: File; url: string } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    let url: string | null = null
    makeBlob().then(
      blob => {
        if (!alive) return
        url = URL.createObjectURL(blob)
        setCard({ file: new File([blob], fileName, { type: 'image/png' }), url })
      },
      (e: unknown) => {
        if (alive) setError(e instanceof Error ? e.message : '이미지를 만들지 못했어요')
      },
    )
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [makeBlob, fileName])

  const canShare = !!card && typeof navigator.canShare === 'function' && navigator.canShare({ files: [card.file] })

  async function handleShare() {
    if (!card) return
    setError(null)
    try {
      await navigator.share({ files: [card.file], title: shareTitle })
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return
      setError('공유하지 못했어요. 이미지 저장을 눌러 주세요.')
    }
  }

  function handleSave() {
    if (!card) return
    const a = document.createElement('a')
    a.href = card.url
    a.download = card.file.name
    document.body.appendChild(a)
    a.click()
    a.remove()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-neutral-950/40 backdrop-blur-xs sm:px-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-image-title"
        className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[92dvh] overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-neutral-100">
          <div>
            <h2 id="share-image-title" className="text-sm font-bold text-neutral-900">
              {title}
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5">카카오톡 같은 메신저로 바로 보내거나 사진으로 저장하세요.</p>
          </div>
          <button onClick={onClose} title="닫기" className="text-neutral-400 hover:text-neutral-600 hover:bg-neutral-100 rounded-lg p-1.5 transition-colors cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-[16rem] overflow-y-auto bg-neutral-100/70 p-4 flex items-center justify-center">
          {card ? (
            <img src={card.url} alt={alt} className="w-full max-w-sm rounded-xl shadow-md" />
          ) : error ? (
            <p className="text-xs text-danger-600 font-medium text-center">{error}</p>
          ) : (
            <Loader2 className="w-5 h-5 text-primary-500 animate-spin" />
          )}
        </div>

        <div className="px-5 pt-3 pb-4 border-t border-neutral-100 flex flex-col gap-2">
          {error && card && <p className="text-xs text-danger-600 font-medium">{error}</p>}
          <div className="flex gap-2">
            {canShare && (
              <button
                onClick={handleShare}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary-600 hover:bg-primary-700 active:bg-primary-800 text-white text-sm font-bold py-3 transition-colors cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                공유하기
              </button>
            )}
            <button
              onClick={handleSave}
              disabled={!card}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl text-sm font-bold py-3 transition-colors cursor-pointer disabled:opacity-40
                ${canShare
                  ? 'px-4 border border-neutral-200 text-neutral-700 hover:bg-neutral-50'
                  : 'flex-1 bg-primary-600 hover:bg-primary-700 active:bg-primary-800 text-white'}`}
            >
              <Download className="w-4 h-4" />
              이미지 저장
            </button>
          </div>
          <p className="sm:hidden text-[11px] text-neutral-400 text-center">이미지를 길게 눌러 사진에 저장할 수도 있어요</p>
        </div>
      </div>
    </div>
  )
}
