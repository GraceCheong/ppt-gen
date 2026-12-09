import { useState, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { searchLyrics, fetchRecentLyrics } from '../../api/lyrics'
import type { LyricsCatalogItem } from '../../types/lyrics'
import { TIPS } from '../../constants/tooltips'
import { Search, X, Clock } from 'lucide-react'

/** 태그 하나에 곡이 수십 개라 넉넉히 받는다 (서버 최대 50) */
const SEARCH_LIMIT = 50

interface Props {
  onSelect: (item: LyricsCatalogItem) => void
  onClose: () => void
}

export function LyricsSearchDialog({ onSelect, onClose }: Props) {
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 300)
    return () => clearTimeout(t)
  }, [q])

  const { data: searchResults } = useQuery({
    queryKey: ['lyrics-search', debounced],
    queryFn: () => searchLyrics(debounced, SEARCH_LIMIT),
    enabled: debounced.length > 0,
  })

  const { data: recentResults } = useQuery({
    queryKey: ['lyrics-recent'],
    queryFn: () => fetchRecentLyrics(20),
    enabled: debounced.length === 0,
  })

  const items = debounced ? (searchResults ?? []) : (recentResults ?? [])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/40 backdrop-blur-xs px-4" onClick={onClose}>
      <div
        className="bg-white border border-neutral-200/80 rounded-2xl shadow-2xl w-full max-w-md max-h-[70vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Raycast-style Search bar */}
        <div className="p-3.5 border-b border-neutral-100 flex items-center gap-2.5 bg-neutral-50/30">
          <Search className="w-4 h-4 text-neutral-400 shrink-0 ml-1" />
          <input
            autoFocus
            type="text"
            placeholder="노래 제목 또는 태그를 입력해주세요"
            className="flex-1 text-xs font-semibold outline-none bg-transparent placeholder:text-neutral-400 text-neutral-800"
            value={q}
            onChange={e => setQ(e.target.value)}
          />
          <button 
            onClick={onClose} 
            title={TIPS.setlist.searchClose} 
            className="text-neutral-400 hover:text-neutral-600 hover:bg-neutral-100 rounded-lg p-1 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 결과 리스트 */}
        <div className="overflow-y-auto flex-1 py-1 divide-y divide-neutral-100/50">
          {items.length === 0 && (
            <div className="flex flex-col items-center justify-center py-12 px-4 text-center gap-2">
              <Search className="w-5 h-5 text-neutral-300 animate-pulse" />
              <p className="text-xs text-neutral-400 font-semibold">
                {debounced ? '검색 결과가 없습니다' : '최근 추가된 찬양이 없습니다'}
              </p>
            </div>
          )}
          {items.map(item => {
            const noLyrics = !item.lyrics?.trim()
            return (
              <div key={item.song_key || item.title} className="border-b border-neutral-100/50 last:border-0">
                <button
                  title={TIPS.setlist.searchItem(item.sequence)}
                  className="w-full text-left px-5 py-3.5 hover:bg-primary-50/40 active:bg-primary-50/80 flex items-center justify-between gap-4 transition-all cursor-pointer group"
                  onClick={() => { onSelect(item); onClose() }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-neutral-800 group-hover:text-primary-600 transition-colors">{item.song_title || item.title}</div>
                    {item.english_title && (
                      <div className="text-[10px] text-neutral-400 mt-0.5">{item.english_title}</div>
                    )}
                    {!!item.matched_tags?.length && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {item.matched_tags.map(tag => (
                          <span
                            key={tag}
                            className="inline-flex items-center text-[9px] font-semibold text-primary-700 bg-primary-50 border border-primary-100 rounded px-1.5 py-0.5"
                          >
                            <span className="text-primary-400">#</span>{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 오른쪽 배지(가사 없음 · 진행 순서)는 줄 너비의 60%까지 — 긴 진행 순서는 줄바꿈해 제목 자리를 남긴다 */}
                  {(noLyrics || item.sequence) && (
                    <div className="shrink-0 max-w-[60%] flex items-center justify-end gap-4">
                      {noLyrics && (
                        <span
                          className="shrink-0 text-[9px] font-bold text-neutral-400 bg-neutral-50 border border-neutral-200/60 rounded px-1.5 py-0.5"
                          title="가사가 아직 없는 곡입니다. 추가한 뒤 편집기에서 가사를 받거나 입력하세요."
                        >
                          가사 없음
                        </span>
                      )}
                      {item.sequence && (
                        <span className="min-w-0 [overflow-wrap:anywhere] text-[9px] font-bold font-mono bg-neutral-100 text-neutral-500 border border-neutral-200/50 rounded px-1.5 py-0.5 group-hover:bg-primary-100/50 group-hover:text-primary-600 group-hover:border-primary-200/50 transition-all">
                          {item.sequence}
                        </span>
                      )}
                    </div>
                  )}
                </button>

              </div>
            )
          })}
        </div>

        {/* 리스트 하단 풋터 */}
        {!debounced && (
          <div className="px-5 py-2.5 text-[9px] font-bold text-neutral-400 border-t border-neutral-100 bg-neutral-50/40 flex items-center gap-1.5 select-none uppercase tracking-wider">
            <Clock className="w-3 h-3 text-neutral-400" />
            <span>최근 추가된 찬양 목록</span>
          </div>
        )}
      </div>
    </div>
  )
}

