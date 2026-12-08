export interface LyricsCatalogItem {
  title: string
  /** 곡 마스터(songs)의 제목 (한국어 파트) — 띄어쓰기만 다른 표기도 하나로 보인다 */
  song_title?: string
  song_key?: string | null
  english_title?: string
  sequence: string
  lyrics?: string
  source: string
  updated_at_utc: string
}
