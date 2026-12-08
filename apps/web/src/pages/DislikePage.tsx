import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle, ExternalLink, LayoutGrid, List, Loader2, Play, Plus, ThumbsDown, Trash2, X,
} from 'lucide-react'
import { useAuthStore } from '../store/authStore'
import {
  createDislike,
  deleteDislike,
  dislikeKeys,
  fetchDislikes,
  setDislikeVote,
  type CreateDislikeResult,
  type DislikeItem,
} from '../api/dislikes'
import {
  parseYouTubeUrl,
  SOURCE_LABEL,
  youtubeEmbedUrl,
  youtubeThumbnailUrl,
  type YouTubeSource,
} from '../lib/youtube'

// ── 유틸 ─────────────────────────────────────────────────────────────────────

/** 로컬 날짜 YYYY.MM.DD — toISOString()은 UTC라 사용하지 않는다 */
function formatDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}.${m}.${day}`
}

/** apiFetch 오류의 '[400] ' 접두어 제거 */
function errorText(e: unknown, fallback: string): string {
  return e instanceof Error ? e.message.replace(/^\[\d+\]\s*/, '') : fallback
}

type Notice = { text: string; tone: 'info' | 'error' }

/** 카드: 큰 썸네일 / 리스트: 한 줄에 한 곡 (작은 썸네일, 누르면 줄 아래에서 재생) */
type ViewMode = 'card' | 'list'
const VIEW_KEY = 'porr.dislikes.view'

function loadViewMode(): ViewMode {
  try {
    return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'card'
  } catch {
    return 'card'
  }
}

function saveViewMode(mode: ViewMode) {
  try {
    localStorage.setItem(VIEW_KEY, mode)
  } catch {
    // 저장소를 못 쓰는 브라우저(사생활 보호 모드 등) — 이번 방문에만 적용
  }
}

// ── 페이지 ───────────────────────────────────────────────────────────────────

export function DislikePage() {
  const mode = useAuthStore(s => s.mode)
  const navigate = useNavigate()

  if (mode !== 'user') {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4 text-center px-6 py-20 bg-white select-none">
        <div className="w-12 h-12 rounded-full bg-neutral-50 border border-neutral-100 flex items-center justify-center">
          <ThumbsDown className="w-6 h-6 text-neutral-300" />
        </div>
        <div>
          <p className="text-xs font-semibold text-neutral-700">로그인이 필요한 기능입니다</p>
          <p className="text-[10px] text-neutral-400 mt-1">'이 노래 싫어요' 랭킹은 같은 교회 팀원끼리 공유됩니다.</p>
        </div>
        <button
          onClick={() => navigate('/app')}
          className="text-xs font-bold text-primary-500 hover:text-primary-600 border border-primary-200/50 hover:bg-primary-50/30 rounded-xl px-4 py-2 cursor-pointer transition-all mt-2"
        >
          작업 화면으로 돌아가기
        </button>
      </div>
    )
  }

  return <DislikeBoard />
}

function DislikeBoard() {
  const qc = useQueryClient()
  const { data: items = [], isLoading, isError } = useQuery({
    queryKey: dislikeKeys.list,
    queryFn: fetchDislikes,
    staleTime: 15_000,
  })

  const [playingId, setPlayingId] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<ViewMode>(loadViewMode)
  const [showAdd, setShowAdd] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [highlightId, setHighlightId] = useState<string | null>(null)

  const timers = useRef<number[]>([])
  useEffect(() => {
    const pending = timers.current
    return () => pending.forEach(t => window.clearTimeout(t))
  }, [])
  function later(fn: () => void, ms: number) {
    timers.current.push(window.setTimeout(fn, ms))
  }

  function showNotice(text: string, tone: Notice['tone'] = 'info') {
    setNotice({ text, tone })
    later(() => setNotice(n => (n?.text === text ? null : n)), 3500)
  }

  // 방금 등록한 곡으로 스크롤 (목록이 다시 로드된 뒤에도 위치를 따라간다)
  useEffect(() => {
    if (!highlightId) return
    document
      .getElementById(`dislike-${highlightId}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [highlightId, items])

  const vote = useMutation({
    mutationFn: ({ id, voted }: { id: string; voted: boolean }) => setDislikeVote(id, voted),
    onMutate: async ({ id, voted }) => {
      await qc.cancelQueries({ queryKey: dislikeKeys.list })
      const prev = qc.getQueryData<DislikeItem[]>(dislikeKeys.list)
      // 낙관적 반영 — 순서는 서버 응답(재조회) 후 다시 정렬된다
      qc.setQueryData<DislikeItem[]>(dislikeKeys.list, old =>
        old?.map(it =>
          it.id !== id || it.disliked_by_me === voted
            ? it
            : { ...it, disliked_by_me: voted, dislike_count: Math.max(0, it.dislike_count + (voted ? 1 : -1)) },
        ),
      )
      return { prev }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(dislikeKeys.list, ctx.prev)
      showNotice('싫어요를 반영하지 못했습니다. 잠시 후 다시 시도해 주세요.', 'error')
    },
    onSettled: () => qc.invalidateQueries({ queryKey: dislikeKeys.list }),
  })

  const remove = useMutation({
    mutationFn: (id: string) => deleteDislike(id),
    onSuccess: (_r, id) => {
      setPlayingId(p => (p === id ? null : p))
      showNotice('목록에서 삭제했어요.')
    },
    onError: e => showNotice(errorText(e, '삭제에 실패했습니다.'), 'error'),
    onSettled: () => qc.invalidateQueries({ queryKey: dislikeKeys.list }),
  })

  function handleDelete(item: DislikeItem) {
    const name = item.title || '제목 없는 곡'
    if (!window.confirm(`'${name}'을(를) 목록에서 삭제할까요?\n싫어요 기록도 함께 삭제됩니다.`)) return
    remove.mutate(item.id)
  }

  function handleAdded(res: CreateDislikeResult) {
    qc.invalidateQueries({ queryKey: dislikeKeys.list })
    const id = res.item.id
    setHighlightId(id)
    later(() => setHighlightId(h => (h === id ? null : h)), 2500)
    showNotice(
      res.created ? '등록했어요. 내 싫어요 1표가 함께 반영됐어요.'
      : res.already_voted ? '이미 등록된 곡이고, 이미 싫어요를 누르셨어요.'
      : '이미 등록된 곡이라 싫어요 1표를 더했어요.',
    )
  }

  const totalDislikes = items.reduce((sum, it) => sum + it.dislike_count, 0)

  function changeView(mode: ViewMode) {
    setViewMode(mode)
    saveViewMode(mode)
  }

  return (
    <div className="flex flex-col h-full bg-white">
      {/* 상단 헤더 */}
      <div className="px-6 py-3 border-b border-neutral-200 flex items-center gap-3 shrink-0 justify-between bg-neutral-50/20">
        <div className="min-w-0">
          <h1 className="text-sm font-bold text-neutral-800 flex items-center gap-1.5">
            <ThumbsDown className="w-4 h-4 text-primary-500" />
            <span>이 노래 싫어요</span>
          </h1>
          <p className="text-[10px] text-neutral-400 mt-0.5">
            우리 교회 팀원들이 올린 '싫은 노래' 랭킹이에요. 싫어요는 곡마다 한 번씩 누를 수 있어요.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex rounded-xl overflow-hidden border border-neutral-200 shrink-0 p-0.5 gap-0.5 bg-white">
            {(['card', 'list'] as ViewMode[]).map(v => (
              <button
                key={v}
                onClick={() => changeView(v)}
                aria-pressed={viewMode === v}
                title={v === 'card' ? '카드로 보기' : '리스트로 보기 (작게)'}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer flex items-center gap-1
                  ${viewMode === v ? 'bg-neutral-900 text-white' : 'bg-transparent text-neutral-500 hover:text-neutral-800'}`}
              >
                {v === 'card' ? <LayoutGrid className="w-3 h-3" /> : <List className="w-3 h-3" />}
                <span className="hidden sm:inline">{v === 'card' ? '카드' : '리스트'}</span>
              </button>
            ))}
          </div>
          <button
            onClick={() => setShowAdd(true)}
            className="shrink-0 text-xs font-bold bg-primary-600 text-white hover:bg-primary-700 rounded-xl px-4 py-2 cursor-pointer shadow-sm shadow-primary-600/5 hover:shadow-md hover:shadow-primary-600/10 transition-all flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">링크 추가</span>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-neutral-50/20">
        <div className="max-w-3xl mx-auto flex flex-col gap-3">
          {notice && (
            <div
              role="status"
              className={`text-xs font-semibold rounded-xl px-4 py-2.5 border flex items-center gap-2
                ${notice.tone === 'error'
                  ? 'text-danger-600 bg-danger-50 border-danger-100'
                  : 'text-primary-700 bg-primary-50 border-primary-100'}`}
            >
              {notice.tone === 'error' ? <AlertCircle className="w-4 h-4 shrink-0" /> : <ThumbsDown className="w-4 h-4 shrink-0" />}
              <span>{notice.text}</span>
            </div>
          )}

          {isLoading && (
            <div className="flex flex-col items-center justify-center py-20 text-xs text-neutral-400 gap-2">
              <Loader2 className="w-5 h-5 text-primary-500 animate-spin" />
              <span>불러오는 중...</span>
            </div>
          )}

          {isError && (
            <div className="text-xs text-danger-600 bg-danger-50 border border-danger-100 rounded-xl p-4 flex items-start gap-2.5 font-medium leading-normal">
              <AlertCircle className="w-4 h-4 text-danger-500 shrink-0 mt-0.5" />
              <span>목록을 불러오지 못했습니다. 서버 상태나 인터넷 연결을 확인해 주세요.</span>
            </div>
          )}

          {!isLoading && !isError && items.length === 0 && (
            <div className="flex flex-col items-center justify-center py-20 px-4 text-center gap-3">
              <div className="w-12 h-12 rounded-full bg-white border border-neutral-100 flex items-center justify-center">
                <ThumbsDown className="w-6 h-6 text-neutral-300" />
              </div>
              <div>
                <p className="text-xs font-semibold text-neutral-700">아직 등록된 곡이 없습니다</p>
                <p className="text-[10px] text-neutral-400 mt-1">부르기 싫은 노래의 YouTube 또는 YouTube Music 링크를 올려 보세요.</p>
              </div>
              <button
                onClick={() => setShowAdd(true)}
                className="text-xs font-bold text-primary-500 hover:text-primary-600 border border-primary-200/50 hover:bg-primary-50/30 rounded-xl px-4 py-2 cursor-pointer transition-all flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                첫 번째 곡 올리기
              </button>
            </div>
          )}

          {items.length > 0 && (
            <>
              <p className="text-[10px] font-bold text-neutral-400 px-1 select-none">
                총 {items.length}곡 · 싫어요 {totalDislikes}개
              </p>
              <ol className={`flex flex-col ${viewMode === 'list' ? 'gap-1.5' : 'gap-3'}`}>
                {items.map(item => {
                  const Item = viewMode === 'list' ? DislikeRow : DislikeCard
                  return (
                    <Item
                      key={item.id}
                      item={item}
                      playing={playingId === item.id}
                      highlighted={highlightId === item.id}
                      votePending={vote.isPending && vote.variables?.id === item.id}
                      deletePending={remove.isPending && remove.variables === item.id}
                      onPlay={() => setPlayingId(item.id)}
                      onVote={() => vote.mutate({ id: item.id, voted: !item.disliked_by_me })}
                      onDelete={() => handleDelete(item)}
                    />
                  )
                })}
              </ol>
            </>
          )}
        </div>
      </div>

      {showAdd && <DislikeAddModal onClose={() => setShowAdd(false)} onAdded={handleAdded} />}
    </div>
  )
}

// ── 랭킹 카드 ────────────────────────────────────────────────────────────────

interface DislikeCardProps {
  item: DislikeItem
  playing: boolean
  highlighted: boolean
  votePending: boolean
  deletePending: boolean
  onPlay: () => void
  onVote: () => void
  onDelete: () => void
}

function DislikeCard({
  item, playing, highlighted, votePending, deletePending, onPlay, onVote, onDelete,
}: DislikeCardProps) {
  return (
    <li
      id={`dislike-${item.id}`}
      className={`bg-white border rounded-2xl shadow-sm hover:shadow-md transition-all duration-200
        ${highlighted ? 'border-primary-200 ring-2 ring-primary-100' : 'border-neutral-200/80'}`}
    >
      <div className="flex gap-3 sm:gap-4 p-3 sm:p-4">
        <RankBadge rank={item.rank} />

        <div className="flex-1 min-w-0 flex flex-col sm:flex-row gap-3 sm:gap-4">
          <div className="w-full sm:w-64 shrink-0">
            <YouTubePlayer item={item} active={playing} onPlay={onPlay} />
          </div>

          <div className="flex-1 min-w-0 flex flex-col gap-2">
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-neutral-900 leading-snug break-words line-clamp-2">
                {item.title || '제목 없음'}
              </h3>
              <div className="flex items-center gap-1.5 mt-1 min-w-0">
                <SourceBadge source={item.source} />
                {item.author && <span className="text-[11px] text-neutral-500 truncate">{item.author}</span>}
              </div>
              <p className="text-[10px] text-neutral-400 mt-1.5">
                {item.created_by_nickname || '알 수 없음'} 님이 등록 · {formatDate(item.created_at)}
              </p>
            </div>

            <div className="mt-auto flex items-center gap-2 flex-wrap pt-1">
              <DislikeButton
                count={item.dislike_count}
                active={item.disliked_by_me}
                pending={votePending}
                onClick={onVote}
              />
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-neutral-500 hover:text-neutral-800 border border-neutral-200 hover:border-neutral-300 bg-white rounded-full px-2.5 py-1.5 transition-colors"
              >
                <ExternalLink className="w-3 h-3" />
                <span>{SOURCE_LABEL[item.source]}에서 열기</span>
              </a>
              {item.can_delete && (
                <button
                  type="button"
                  onClick={onDelete}
                  disabled={deletePending}
                  title="목록에서 삭제"
                  className="ml-auto inline-flex items-center gap-1 text-[11px] font-semibold text-neutral-400 hover:text-danger-600 hover:bg-danger-50 rounded-full px-2.5 py-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-wait"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>삭제</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </li>
  )
}

// ── 리스트 한 줄 ─────────────────────────────────────────────────────────────

function DislikeRow({
  item, playing, highlighted, votePending, deletePending, onPlay, onVote, onDelete,
}: DislikeCardProps) {
  return (
    <li
      id={`dislike-${item.id}`}
      className={`bg-white border rounded-xl transition-all duration-200 hover:shadow-sm
        ${highlighted ? 'border-primary-200 ring-2 ring-primary-100' : 'border-neutral-200/80'}`}
    >
      <div className="flex items-center gap-2.5 sm:gap-3 px-2.5 py-2">
        <RankBadge rank={item.rank} compact />
        <div className="w-20 sm:w-24 shrink-0">
          <YouTubePlayer item={item} active={false} onPlay={onPlay} compact />
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="text-xs font-bold text-neutral-900 truncate" title={item.title || undefined}>
            {item.title || '제목 없음'}
          </h3>
          <div className="flex items-center gap-1.5 mt-0.5 min-w-0 text-[10px] text-neutral-400">
            <SourceBadge source={item.source} />
            {item.author && <span className="text-neutral-500 truncate">{item.author}</span>}
            <span className="hidden sm:inline shrink-0">
              · {item.created_by_nickname || '알 수 없음'} · {formatDate(item.created_at)}
            </span>
          </div>
        </div>
        <DislikeButton
          count={item.dislike_count}
          active={item.disliked_by_me}
          pending={votePending}
          onClick={onVote}
          compact
        />
        <a
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          title={`${SOURCE_LABEL[item.source]}에서 열기`}
          className="hidden sm:inline-flex shrink-0 items-center justify-center w-7 h-7 rounded-full text-neutral-400 hover:text-neutral-800 hover:bg-neutral-100 transition-colors"
        >
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
        {item.can_delete && (
          <button
            type="button"
            onClick={onDelete}
            disabled={deletePending}
            title="목록에서 삭제"
            className="shrink-0 inline-flex items-center justify-center w-7 h-7 rounded-full text-neutral-300 hover:text-danger-600 hover:bg-danger-50 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-wait"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      {playing && item.embeddable && (
        <div className="px-2.5 pb-2.5">
          <div className="max-w-xl">
            <YouTubePlayer item={item} active onPlay={onPlay} />
          </div>
        </div>
      )}
    </li>
  )
}

/** 1~3위는 앱 기본색(파랑)의 진하기로, 나머지는 회색 */
const RANK_STYLE: Record<number, string> = {
  1: 'bg-primary-600 text-white shadow-sm shadow-primary-600/20',
  2: 'bg-primary-400 text-white',
  3: 'bg-primary-200 text-primary-700',
}

function RankBadge({ rank, compact = false }: { rank: number; compact?: boolean }) {
  const style = RANK_STYLE[rank] ?? 'bg-neutral-100 text-neutral-500'
  if (compact) {
    return (
      <span
        aria-label={`${rank}위`}
        className={`shrink-0 w-7 h-7 rounded-lg flex items-center justify-center text-xs font-black tabular-nums select-none ${style}`}
      >
        {rank}
      </span>
    )
  }
  return (
    <div className="shrink-0 flex flex-col items-center gap-0.5 w-9 pt-0.5 select-none" aria-label={`${rank}위`}>
      <span className={`w-9 h-9 rounded-xl flex items-center justify-center text-sm font-black tabular-nums ${style}`}>
        {rank}
      </span>
      <span className="text-[9px] font-bold text-neutral-300">위</span>
    </div>
  )
}

function SourceBadge({ source }: { source: YouTubeSource }) {
  return (
    <span
      className={`shrink-0 text-[9px] font-bold rounded px-1.5 py-0.5 border
        ${source === 'youtube_music'
          ? 'bg-primary-50 text-primary-600 border-primary-100'
          : 'bg-neutral-100 text-neutral-600 border-neutral-200/60'}`}
    >
      {SOURCE_LABEL[source]}
    </span>
  )
}

function DislikeButton({
  count, active, pending, onClick, compact = false,
}: { count: number; active: boolean; pending: boolean; onClick: () => void; compact?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={pending}
      aria-pressed={active}
      title={active ? '싫어요 취소' : '싫어요'}
      className={`shrink-0 inline-flex items-center rounded-full font-bold border transition-all cursor-pointer select-none disabled:opacity-60 disabled:cursor-wait
        ${compact ? 'gap-1 px-2.5 py-1 text-[11px]' : 'gap-1.5 px-3 py-1.5 text-xs'}
        ${active
          ? 'bg-primary-600 border-primary-600 text-white hover:bg-primary-700'
          : 'bg-white border-neutral-200 text-neutral-600 hover:border-primary-200 hover:text-primary-600 hover:bg-primary-50'}`}
    >
      <ThumbsDown className={`${compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} ${active ? 'fill-current' : ''}`} />
      {!compact && <span>싫어요</span>}
      <span className="tabular-nums">{count}</span>
    </button>
  )
}

// ── 플레이어 (썸네일 → 클릭 시 임베드) ────────────────────────────────────────

/**
 * 목록에 iframe을 미리 깔지 않고 썸네일만 보여준 뒤, 누른 곡만 YouTube 플레이어로 바꾼다.
 * (영상마다 플레이어 스크립트가 ~1MB라 목록 전체를 임베드하면 무겁고, 여러 곡이 동시에 재생된다)
 * 퍼가기가 막힌 영상(embeddable=false)은 YouTube로 연결한다.
 * compact: 리스트 보기의 작은 썸네일 — 재생은 줄 아래의 큰 플레이어에서 한다.
 */
function YouTubePlayer({
  item, active, onPlay, compact = false,
}: { item: DislikeItem; active: boolean; onPlay: () => void; compact?: boolean }) {
  const frame = `relative block aspect-video w-full overflow-hidden bg-neutral-900 ${compact ? 'rounded-lg' : 'rounded-xl'}`

  if (active && item.embeddable) {
    return (
      <div className={frame}>
        <iframe
          className="absolute inset-0 w-full h-full"
          src={youtubeEmbedUrl(item.video_id)}
          title={item.title || 'YouTube 동영상'}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
        />
      </div>
    )
  }

  const cover = (
    <>
      <img
        src={youtubeThumbnailUrl(item.video_id)}
        alt=""
        loading="lazy"
        className="absolute inset-0 w-full h-full object-cover"
      />
      <span className="absolute inset-0 bg-black/10 group-hover:bg-black/25 transition-colors" />
      <span className="absolute inset-0 flex items-center justify-center">
        <span
          className={`rounded-full bg-black/70 group-hover:bg-primary-600 flex items-center justify-center transition-colors shadow-lg
            ${compact ? 'w-7 h-7' : 'w-12 h-12'}`}
        >
          {item.embeddable
            ? <Play className={`text-white fill-white ${compact ? 'w-3 h-3 ml-px' : 'w-5 h-5 ml-0.5'}`} />
            : <ExternalLink className={`text-white ${compact ? 'w-3 h-3' : 'w-5 h-5'}`} />}
        </span>
      </span>
      {!item.embeddable && !compact && (
        <span className="absolute bottom-2 inset-x-2 text-[10px] font-semibold text-white bg-black/70 rounded-md px-2 py-1 text-center">
          퍼가기가 막힌 영상이에요 · 누르면 {SOURCE_LABEL[item.source]}에서 열려요
        </span>
      )}
    </>
  )

  if (!item.embeddable) {
    return (
      <a
        href={item.url}
        target="_blank"
        rel="noopener noreferrer"
        className={`group ${frame}`}
        aria-label={`${item.title || '동영상'} ${SOURCE_LABEL[item.source]}에서 열기`}
      >
        {cover}
      </a>
    )
  }
  return (
    <button
      type="button"
      onClick={onPlay}
      className={`group ${frame} cursor-pointer`}
      aria-label={`${item.title || '동영상'} 재생`}
    >
      {cover}
    </button>
  )
}

// ── 링크 추가 모달 ───────────────────────────────────────────────────────────

function DislikeAddModal({
  onClose, onAdded,
}: { onClose: () => void; onAdded: (res: CreateDislikeResult) => void }) {
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [error, setError] = useState<string | null>(null)

  const parsed = parseYouTubeUrl(url)
  const invalid = url.trim() !== '' && !parsed

  const mutation = useMutation({
    mutationFn: () => createDislike(url.trim(), title.trim()),
    onSuccess: res => {
      onAdded(res)
      onClose()
    },
    onError: e => setError(errorText(e, '등록에 실패했습니다.')),
  })

  function submit() {
    if (!parsed || mutation.isPending) return
    setError(null)
    mutation.mutate()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/40 backdrop-blur-xs px-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-neutral-200/80 rounded-2xl shadow-2xl w-full max-w-md flex flex-col max-h-[85vh] overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 pt-5 pb-3 border-b border-neutral-100 bg-neutral-50/20">
          <div>
            <h2 className="text-sm font-bold text-neutral-900">싫은 노래 링크 추가</h2>
            <p className="text-[10px] text-neutral-400 mt-0.5">등록하면 내 싫어요 1표가 함께 반영돼요.</p>
          </div>
          <button
            onClick={onClose}
            title="닫기"
            className="text-neutral-400 hover:text-neutral-600 hover:bg-neutral-100 rounded-lg p-1.5 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 px-6 py-4 flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="dislike-url" className="text-[11px] font-bold text-neutral-500">
              YouTube / YouTube Music 링크
            </label>
            <input
              id="dislike-url"
              autoFocus
              type="url"
              inputMode="url"
              value={url}
              onChange={e => { setUrl(e.target.value); setError(null) }}
              onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit() }}
              placeholder="https://youtu.be/… 또는 https://music.youtube.com/watch?v=…"
              className={`w-full border rounded-lg px-3 py-2 text-xs outline-none bg-neutral-50/50 hover:bg-neutral-50 focus:bg-white focus:ring-2 transition-all text-neutral-800 placeholder:text-neutral-400
                ${invalid ? 'border-danger-300 focus:border-danger-500 focus:ring-danger-100' : 'border-neutral-200 focus:border-primary-500 focus:ring-primary-100'}`}
            />
            {invalid && (
              <p className="text-[11px] text-danger-500 font-medium">
                YouTube 또는 YouTube Music 영상 링크만 등록할 수 있어요. (재생목록·채널 링크는 안 돼요)
              </p>
            )}
          </div>

          {parsed && (
            <div className="flex items-center gap-3 bg-neutral-50 border border-neutral-200/70 rounded-xl p-2">
              <img
                src={youtubeThumbnailUrl(parsed.videoId)}
                alt=""
                className="w-28 aspect-video object-cover rounded-lg bg-neutral-200 shrink-0"
              />
              <div className="min-w-0 flex flex-col gap-1">
                <SourceBadge source={parsed.source} />
                <p className="text-[10px] text-neutral-400 font-mono truncate">영상 ID {parsed.videoId}</p>
              </div>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="dislike-title" className="text-[11px] font-bold text-neutral-500">
              곡 제목 <span className="font-normal text-neutral-400">(선택)</span>
            </label>
            <input
              id="dislike-title"
              type="text"
              maxLength={100}
              value={title}
              onChange={e => setTitle(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit() }}
              placeholder="비워두면 YouTube 제목을 자동으로 가져와요"
              className="w-full border border-neutral-200 rounded-lg px-3 py-2 text-xs outline-none bg-neutral-50/50 hover:bg-neutral-50 focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all text-neutral-800 placeholder:text-neutral-400"
            />
          </div>

          {error && <p className="text-xs text-danger-500 font-medium">{error}</p>}
        </div>

        <div className="px-6 pb-5 pt-3 border-t border-neutral-100 flex gap-2 justify-end">
          <button
            onClick={onClose}
            className="text-xs font-semibold border border-neutral-200 text-neutral-700 rounded-xl px-4 py-2.5 hover:bg-neutral-50 cursor-pointer"
          >
            취소
          </button>
          <button
            onClick={submit}
            disabled={!parsed || mutation.isPending}
            className="text-xs font-bold bg-primary-600 text-white rounded-xl px-4 py-2.5 hover:bg-primary-700 active:bg-primary-800 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            {mutation.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {mutation.isPending ? '등록 중...' : '등록'}
          </button>
        </div>
      </div>
    </div>
  )
}
