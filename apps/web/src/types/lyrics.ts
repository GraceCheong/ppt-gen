export interface LyricsCatalogItem {
  title: string
  /** 곡 마스터(songs)의 제목 (한국어 파트) — 띄어쓰기만 다른 표기도 하나로 보인다 */
  song_title?: string
  song_key?: string | null
  english_title?: string
  sequence: string
  lyrics?: string
  /** manual · flo · bugs · history (flo·bugs = 음원 사이트에서 받은 가사) — 'song'은 가사 DB에 없고 곡 목록(songs)에만 있는 곡 (검색 결과) */
  source: string
  updated_at_utc: string
  /** 검색 결과에서만: 검색어에 맞은 이 곡의 태그 (제목으로만 찾은 곡은 빈 목록) */
  matched_tags?: string[]
}
