// 열일 랭킹 셈 (lib/staffStats.ts) — npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { WeeklyHistoryItem } from '../src/api/history.ts'
import { defaultPeriod, rankPeople, splitNames, staffStats, statsYears } from '../src/lib/staffStats.ts'

function week(date: string, leader = '', accompanist = '', support = '', event = ''): WeeklyHistoryItem {
  return {
    week_end_date: date, week_start_date: '', updated_at_utc: '', sequence_entries: [], lyrics_by_title: {},
    max_lines_per_slide: 2, lyrics_font_size: null, worship_leader: leader, accompanist, prayer_person: support, event,
  }
}

const history = [
  week('2026-01-03', '가', '나', '다'),
  week('2026-01-10', '가', '나', '라'),
  week('2026-01-17', '나', '가, 다', ''),       // 한 칸에 두 사람
  week('2026-01-24', '', '', '', '연합 예배'),   // 담당자 없는 이벤트 주 — 세지 않는다
  week('2026-12-26', '라', '나', '가'),
  week('2027-01-02', '가', '나', '다'),          // 새해 — 미리 정해 둔 일정
  week('2027-01-09', '나', '가', '라'),
  week('2025-06-07', '', '', ''),                // 빈 주 — 해 목록에도 없다
]
const dec27 = new Date(2026, 11, 27)
const jan1 = new Date(2027, 0, 1)
const jan2 = new Date(2027, 0, 2)

test('한 칸의 여러 이름을 나누고 띄어쓰기를 하나로', () => {
  assert.deepEqual(splitNames('가, 나/다 & 라'), ['가', '나', '다', '라'])
  assert.deepEqual(splitNames('  김  하늘 '), ['김 하늘'])
  assert.deepEqual(splitNames(''), [])
})

test('해 목록 — 미리 정한 일정만 있는 해도, 기록이 없는 올해도 칩으로 보인다', () => {
  assert.deepEqual(statsYears(history, dec27), [2026, 2027])
  assert.deepEqual(statsYears(history, jan1), [2026, 2027])
  assert.deepEqual(statsYears([week('2025-06-14', '가')], jan1), [2025, 2027]) // 올해 기록이 없어도 올해
  assert.deepEqual(statsYears([week('2025-06-07')], jan1), []) // 담당자 기록이 없으면 빈 목록 — 안내 화면
})

test('처음 볼 해 — 올해, 새해 첫날에도 새해 (사용자 결정)', () => {
  assert.equal(defaultPeriod(dec27), 2026)
  assert.equal(defaultPeriod(jan1), 2027) // 첫 예배 전이라도 — '2027년에는 아직 드린 예배가 없습니다.'
  assert.equal(defaultPeriod(jan2), 2027)
  assert.equal(staffStats(history, defaultPeriod(jan1), jan1).services, 0)
})

test('아직 오지 않은 예배는 순위에 세지 않는다 (B1)', () => {
  const y2027 = staffStats(history, 2027, jan1)
  assert.equal(y2027.services, 0)
  assert.equal(y2027.upcoming, 2)
  assert.deepEqual(y2027.people, [])
  assert.deepEqual(rankPeople(y2027.people, 'total'), [])

  const after = staffStats(history, 2027, jan2)
  assert.equal(after.services, 1)
  assert.equal(after.upcoming, 1)
  assert.deepEqual(after.people.map(p => [p.name, p.total]), [['가', 1], ['나', 1], ['다', 1]])
})

test('2026년 셈과 동점 순위 (1, 1, 3, 3)', () => {
  const s = staffStats(history, 2026, jan1)
  assert.equal(s.services, 4)
  assert.equal(s.upcoming, 0)
  const byName = Object.fromEntries(s.people.map(p => [p.name, p]))
  assert.deepEqual(byName['가'].counts, { worship_leader: 2, accompanist: 1, prayer_person: 1 })
  assert.deepEqual(byName['나'].counts, { worship_leader: 1, accompanist: 3, prayer_person: 0 })
  assert.deepEqual(rankPeople(s.people, 'total').map(r => [r.person.name, r.count, r.rank]),
    [['가', 4, 1], ['나', 4, 1], ['다', 2, 3], ['라', 2, 3]])
  assert.deepEqual(rankPeople(s.people, 'worship_leader').map(r => [r.person.name, r.count, r.rank]),
    [['가', 2, 1], ['나', 1, 2], ['라', 1, 2]])
  assert.equal(rankPeople(s.people, 'prayer_person').some(r => r.person.name === '나'), false) // 0번은 빠진다
})

test('전체 기간도 지난 예배만', () => {
  const all = staffStats(history, 'all', jan2)
  assert.equal(all.services, 5)
  assert.equal(all.upcoming, 1)
})
