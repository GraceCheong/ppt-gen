import { useCallback, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, Loader2, Share2 } from 'lucide-react'
import { fetchHistory } from '../api/history'
import { fetchYearSongs } from '../api/stats'
import { useAuthStore } from '../store/authStore'
import { ROLE_FIELDS } from '../lib/monthRoster'
import { RANK_MEDALS } from '../lib/staffStats'
import { buildYearReview, defaultReviewYear, reviewYears, yearReviewSubtitle, type YearReview } from '../lib/yearReview'
import { yearCardBlob } from '../lib/yearCard'
import { RoleTopCard } from '../components/stats/RoleTopCard'
import { StatsNotice } from '../components/stats/StatsNotice'
import { ShareImageDialog } from '../components/share/ShareImageDialog'

/**
 * 재미로 보는 통계 › 연간 결산 — 한 해 동안 기록한 주, 부른 곡, 가장 많이 부른 곡, 역할마다 가장 많이 섬긴 사람.
 * 주·담당자는 캘린더 기록(열일 랭킹과 같은 셈), 곡은 서버의 곡 마스터 기준(합친 곡은 하나). 지난 토요일까지만 센다.
 */
export function YearReviewPage() {
  const navigate = useNavigate()
  const { mode } = useAuthStore()
  const church = useAuthStore(s => s.user?.church ?? '')
  const history = useQuery({
    queryKey: ['history'],
    queryFn: () => fetchHistory(2020),
    staleTime: 60_000,
    enabled: mode === 'user',
  })
  const records = useMemo(() => history.data ?? [], [history.data])
  const years = useMemo(() => reviewYears(records), [records])
  const [picked, setPicked] = useState<number | null>(null)
  const year = picked !== null && years.includes(picked) ? picked : defaultReviewYear(years)
  const songs = useQuery({
    queryKey: ['stats', 'songs', year],
    queryFn: () => fetchYearSongs(year as number),
    staleTime: 60_000,
    enabled: mode === 'user' && year !== null,
  })
  const review = useMemo(
    () => (year !== null && songs.data ? buildYearReview(records, songs.data.songs, year) : null),
    [records, songs.data, year],
  )
  const [sharing, setSharing] = useState(false)

  if (mode !== 'user') {
    return (
      <StatsNotice
        title="로그인이 필요한 기능입니다"
        detail="연간 결산은 내 교회 캘린더 기록으로 셉니다. 로그인 후에 볼 수 있어요."
        action="워십 그래프 보기"
        onAction={() => navigate('/graph')}
      />
    )
  }
  if (history.isLoading) return <Loading />
  if (history.isError) return <LoadError />
  if (year === null) {
    return (
      <StatsNotice
        title="아직 지난 예배 기록이 없어요"
        detail="캘린더에 안식일마다 담당자나 셋리스트를 적으면 한 해를 돌아볼 수 있어요."
        action="캘린더로 가기"
        onAction={() => navigate('/history')}
      />
    )
  }

  return (
    <div className="h-full overflow-y-auto bg-neutral-50/60">
      <div className="mx-auto max-w-3xl px-4 md:px-6 py-4 md:py-6 flex flex-col gap-3 md:gap-4">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1 flex items-center gap-1.5 overflow-x-auto" role="group" aria-label="해">
            {years.map(y => (
              <button
                key={y}
                type="button"
                onClick={() => setPicked(y)}
                aria-pressed={y === year}
                className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer
                  ${y === year ? 'bg-neutral-900 border-neutral-900 text-white' : 'bg-white border-neutral-200 text-neutral-600 hover:bg-neutral-50'}`}
              >
                {y}년
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setSharing(true)}
            disabled={!review || review.recordWeeks === 0}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-primary-600 hover:bg-primary-700 active:bg-primary-800 disabled:opacity-40 text-white text-xs font-bold px-3 py-2 transition-colors cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            결산 공유
          </button>
        </div>

        {songs.isError ? (
          <LoadError inline />
        ) : !review ? (
          <Loading inline />
        ) : review.recordWeeks === 0 ? (
          // 새해 첫 예배 전처럼 올해 드린 예배가 아직 없다 — 열일 랭킹과 같은 문구
          <section className="rounded-2xl border border-neutral-200 bg-white shadow-sm px-4 py-10 text-center">
            <p className="text-sm font-semibold text-neutral-800">{review.year}년에는 아직 드린 예배가 없습니다.</p>
          </section>
        ) : (
          <ReviewBody review={review} />
        )}
      </div>

      {sharing && review && <YearCardDialog review={review} church={church} onClose={() => setSharing(false)} />}
    </div>
  )
}

function ReviewBody({ review }: { review: YearReview }) {
  const third = review.topSongs[review.topSongs.length - 1]
  return (
    <>
      <section aria-label="한 해 숫자" className="grid grid-cols-3 gap-2 md:gap-3">
        <Tile value={review.recordWeeks} unit="주" label="예배 기록" />
        <Tile value={review.songCount} unit="곡" label="부른 곡" />
        <Tile value={review.peopleCount} unit="명" label="섬긴 사람" />
      </section>
      <p className="px-1 -mt-1 text-xs text-neutral-500">{yearReviewSubtitle(review)}</p>

      <section className="rounded-2xl border border-neutral-200 bg-white shadow-sm overflow-hidden">
        <h2 className="px-4 pt-3 pb-1 text-sm font-bold text-neutral-900">가장 많이 부른 곡</h2>
        {review.topSongs.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-neutral-400">셋리스트 기록이 없어요.</p>
        ) : (
          <ol className="px-4 pb-2">
            {review.topSongs.map((song, i) => {
              const medal = RANK_MEDALS[song.rank - 1]
              return (
                <li key={i} className="grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-x-3 py-2">
                  <span
                    className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold tabular-nums"
                    style={{ backgroundColor: medal.bg, color: medal.text }}
                    aria-label={`${song.rank}위`}
                  >
                    {song.rank}
                  </span>
                  <span className="truncate text-[15px] text-neutral-900">{song.title}</span>
                  <span className="text-base font-semibold tabular-nums text-neutral-900">
                    {song.count}<span className="ml-0.5 text-xs font-medium text-neutral-400">번</span>
                  </span>
                </li>
              )
            })}
          </ol>
        )}
        {review.moreTied > 0 && third && (
          <p className="px-4 pb-3 -mt-1 pl-14 text-[11px] text-neutral-400">같은 {third.count}번 {review.moreTied}곡 더</p>
        )}
      </section>

      <section aria-label="가장 많이 섬긴 사람" className="flex flex-col gap-2">
        <h2 className="px-1 text-sm font-bold text-neutral-900">가장 많이 섬긴 사람</h2>
        <div className="grid grid-cols-3 gap-2 md:gap-3">
          {ROLE_FIELDS.map(f => <RoleTopCard key={f} role={f} top={review.roleTops[f]} />)}
        </div>
      </section>
    </>
  )
}

function Tile({ value, unit, label }: { value: number; unit: string; label: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-neutral-200 bg-white shadow-sm px-2 py-3 text-center">
      <p className="text-2xl md:text-3xl font-bold leading-none tabular-nums text-neutral-900">
        {value}<span className="ml-0.5 text-sm font-semibold text-neutral-500">{unit}</span>
      </p>
      <p className="mt-1.5 text-xs text-neutral-500">{label}</p>
    </div>
  )
}

function YearCardDialog({ review, church, onClose }: { review: YearReview; church: string; onClose: () => void }) {
  const makeBlob = useCallback(() => yearCardBlob({ review, church }), [review, church])
  return (
    <ShareImageDialog
      title={`${review.year}년 찬양 결산`}
      alt={`${review.year}년 찬양 결산 — 부른 곡과 섬긴 사람`}
      fileName={`찬양결산_${review.year}.png`}
      shareTitle={`${review.year}년 찬양 결산`}
      makeBlob={makeBlob}
      onClose={onClose}
    />
  )
}

function Loading({ inline = false }: { inline?: boolean }) {
  return (
    <div className={`${inline ? 'py-16' : 'h-full'} flex flex-col items-center justify-center gap-2 text-xs text-neutral-400`}>
      <Loader2 className="w-5 h-5 text-primary-500 animate-spin" />
      <span>불러오는 중...</span>
    </div>
  )
}

function LoadError({ inline = false }: { inline?: boolean }) {
  return (
    <div className={`${inline ? '' : 'm-5'} text-xs text-danger-600 bg-danger-50 border border-danger-100 rounded-xl p-4 flex items-start gap-2.5 font-medium`}>
      <AlertCircle className="w-4 h-4 text-danger-500 shrink-0 mt-0.5" />
      <span>기록을 불러올 수 없습니다. 인터넷이나 서버 상태를 확인해 주세요.</span>
    </div>
  )
}
