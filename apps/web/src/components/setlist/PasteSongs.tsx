import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { fetchLyricsByTitle } from '../../api/lyrics'
import { songsFromPaste } from '../../lib/setlistPaste'
import { useProjectStore } from '../../store/projectStore'

interface Props {
  onDone: () => void
}

/** 곡 목록 붙여넣기 — 한 줄에 한 곡씩 찾아 지금 셋리스트 뒤에 붙인다. 하나라도 찾다가 실패하면 아무것도 넣지 않고 글을 그대로 둔다 */
export function PasteSongs({ onDone }: Props) {
  const addSongs = useProjectStore(s => s.addSongs)
  const [text, setText] = useState('')
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleAdd() {
    setAdding(true)
    setError(null)
    try {
      addSongs(await songsFromPaste(text, fetchLyricsByTitle))
      onDone()
    } catch {
      setError('곡을 찾지 못했습니다. 잠시 뒤 다시 추가해 주세요.')
      setAdding(false)
    }
  }

  return (
    <div className="flex flex-col gap-1.5 mt-0.5 animate-in fade-in slide-in-from-top-1 duration-150">
      {/* 휴대폰은 16px — 아이폰이 입력칸을 누를 때 화면을 확대하지 않게 */}
      <textarea
        autoFocus
        rows={5}
        value={text}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Escape') onDone() }}
        placeholder={'한 줄에 한 곡씩\n예) 한나의노래 i-v-c-o\n예) i-v-c-o 한나의노래\n예) 한나의노래'}
        aria-label="붙여넣을 곡 목록"
        className="w-full border border-neutral-200 rounded-lg px-2.5 py-2 text-base sm:text-xs leading-relaxed outline-none bg-white hover:bg-neutral-50/50 focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all resize-none text-neutral-800 placeholder:text-neutral-400"
      />
      {error && <p role="alert" className="text-[11px] text-danger-500 font-medium">{error}</p>}
      <button
        onClick={() => void handleAdd()}
        disabled={adding || !text.trim()}
        className="flex items-center justify-center gap-1.5 text-xs font-bold bg-neutral-800 hover:bg-neutral-900 text-white rounded-lg px-3 py-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-default"
      >
        {adding && <Loader2 className="w-3 h-3 animate-spin" />}
        {adding ? '추가 중...' : '추가'}
      </button>
    </div>
  )
}
