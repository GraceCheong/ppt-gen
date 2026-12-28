// 연간 결산 셈 (lib/yearReview.ts) — npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { WeeklyHistoryItem } from '../src/api/history.ts'
import type { YearSong } from '../src/api/stats.ts'
import { roleTop, staffStats } from '../src/lib/staffStats.ts'
import { buildYearReview, defaultReviewYear, reviewYears, yearReviewSubtitle } from '../src/lib/yearReview.ts'

function week(date: string, opts: { leader?: string; acc?: string; support?: string; event?: string; songs?: number } = {}): WeeklyHistoryItem {
  return {
    week_end_date: date, week_start_date: '', updated_at_utc: '',
    sequence_entries: Array.from({ length: opts.songs ?? 0 }, (_, i) => ({ title: `곡${i}`, sequence: '' })),
    lyrics_by_title: {}, max_lines_per_slide: 2, lyrics_font_size: null,
    worship_leader: opts.leader ?? '', accompanist: opts.acc ?? '', prayer_person: opts.support ?? '', event: opts.event ?? '',
  } as WeeklyHistoryItem
}

const history = [
  week('2025-12-27', { leader: '가', songs: 4 }),
  week('2026-01-03', { leader: '가', acc: '나', support: '다', songs: 4 }),
  week('2026-01-10', { leader: '나', acc: '나', songs: 5 }),
  week('2026-01-17', { event: '연합 예배' }),             // 이벤트만 — 기록한 주에는 들어가고 담당자 주에는 안 들어간다
  week('2026-01-24', { songs: 3 }),                       // 셋리스트만
  week('2026-02-07'),                                     // 빈 기록 — 세지 않는다
  week('2026-12-26', { leader: '가', acc: '라', support: '다' }),
  week('2027-01-02', { leader: '나', acc: '나', support: '나', songs: 4 }), // 아직 오지 않은 주
]
const dec28 = new Date(2026, 11, 28)
const jan1 = new Date(2027, 0, 1)

const songs: YearSong[] = [
  { title: '은혜', count: 3, last_used: '2026-01-24' },
  { title: '거룩 영원히', count: 2, last_used: '2026-01-10' },
  { title: '나는 믿네', count: 1, last_used: '2026-01-24' },
  { title: '주 은혜임을', count: 1, last_used: '2026-01-10' },
  { title: '꽃들도', count: 1, last_used: '2026-01-03' },
]

test('결산을 볼 수 있는 해와 처음 볼 해 — 올해, 1월에도 새해 (사용자 결정)', () => {
  assert.deepEqual(reviewYears(history, dec28), [2025, 2026])
  assert.deepEqual(reviewYears(history, jan1), [2025, 2026, 2027]) // 드린 예배가 아직 없어도 올해
  assert.deepEqual(reviewYears(history, new Date(2027, 0, 3)), [2025, 2026, 2027])
  assert.deepEqual(reviewYears([week('2027-01-02', { leader: '가' })], dec28), []) // 지난 기록이 없으면 빈 목록 — 안내 화면
  assert.equal(defaultReviewYear(reviewYears(history, dec28), dec28), 2026)
  assert.equal(defaultReviewYear(reviewYears(history, jan1), jan1), 2027)
  assert.equal(buildYearReview(history, [], 2027, jan1).recordWeeks, 0) // '2027년에는 아직 드린 예배가 없습니다.'
  assert.equal(defaultReviewYear([2024], new Date(2027, 0, 20)), 2024) // 목록에 올해가 없으면 가장 최근 해
  assert.equal(defaultReviewYear([], dec28), null)
})

test('한 해 숫자 — 지난 토요일만, 빈 기록은 빼고', () => {
  const r = buildYearReview(history, songs, 2026, jan1)
  assert.equal(r.recordWeeks, 5)   // 01-03, 01-10, 01-17(이벤트), 01-24, 12-26
  assert.equal(r.staffWeeks, 3)    // 열일 랭킹의 '예배 횟수 N회'와 같다
  assert.equal(r.staffWeeks, staffStats(history, 2026, jan1).services)
  assert.equal(r.setlistWeeks, 3)
  assert.equal(r.songCount, 5)
  assert.equal(r.peopleCount, 4)
  assert.equal(r.lastWeek, '2026-12-26')
  assert.equal(yearReviewSubtitle(r), '12월 26일 예배까지 · 담당자 기록 3주 · 셋리스트 3주')
})

test('가장 많이 부른 곡 — 같은 횟수는 같은 순위, 3위와 같은 곡 수', () => {
  const r = buildYearReview(history, songs, 2026, jan1)
  assert.deepEqual(r.topSongs, [
    { rank: 1, title: '은혜', count: 3 },
    { rank: 2, title: '거룩 영원히', count: 2 },
    { rank: 3, title: '나는 믿네', count: 1 },
  ])
  assert.equal(r.moreTied, 2)
  const tied = buildYearReview(history, songs.map(s => ({ ...s, count: 2 })), 2026, jan1)
  assert.deepEqual(tied.topSongs.map(s => s.rank), [1, 1, 1])
  assert.equal(tied.moreTied, 2)
  const none = buildYearReview(history, [], 2026, jan1)
  assert.deepEqual(none.topSongs, [])
  assert.equal(none.moreTied, 0)
})

test('역할마다 가장 많이 섬긴 사람 — 열일 랭킹의 1위와 같다, 동점이면 함께', () => {
  const r = buildYearReview(history, songs, 2026, jan1)
  const people = staffStats(history, 2026, jan1).people
  assert.deepEqual(r.roleTops.worship_leader, { names: ['가'], count: 2 })
  assert.deepEqual(r.roleTops.accompanist, { names: ['나'], count: 2 })
  assert.deepEqual(r.roleTops.prayer_person, { names: ['다'], count: 2 })
  for (const f of ['worship_leader', 'accompanist', 'prayer_person'] as const) {
    assert.deepEqual(r.roleTops[f], roleTop(people, f))
  }
  const tie = buildYearReview([week('2026-03-07', { leader: '나' }), week('2026-03-14', { leader: '가' })], [], 2026, jan1)
  assert.deepEqual(tie.roleTops.worship_leader, { names: ['가', '나'], count: 1 })
})

test('아직 오지 않은 주만 있는 해 — 숫자는 모두 0', () => {
  const r = buildYearReview(history, [], 2027, jan1)
  assert.equal(r.recordWeeks, 0)
  assert.equal(r.staffWeeks, 0)
  assert.equal(r.lastWeek, null)
  assert.deepEqual(r.roleTops, { worship_leader: null, accompanist: null, prayer_person: null })
  assert.equal(yearReviewSubtitle(r), '담당자 기록 0주 · 셋리스트 0주')
})
