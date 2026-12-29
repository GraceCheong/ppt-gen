/** 공개 글 한 덩어리 — 글자 안에서는 **굵게**, `기호`, [글자](주소)만 쓴다 (components/public/ArticleBody.tsx가 그린다) */
export type Block =
  | { type: 'h2'; text: string }
  | { type: 'p'; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  | { type: 'note'; text: string }
  | { type: 'code'; text: string; label?: string }
  | { type: 'table'; head: string[]; rows: string[][] }
  /** src는 public/guide-images의 파일 — width·height는 파일의 실제 비율 */
  | { type: 'image'; src: string; alt: string; caption: string; width: number; height: number }

export type GuideCategory = 'howto' | 'worship'

export interface Guide {
  /** 주소 /guide/{slug} — 한 번 공개하면 바꾸지 않는다 */
  slug: string
  category: GuideCategory
  title: string
  /** 목록과 검색 결과에 나오는 한두 문장 */
  description: string
  /** 처음 올린 날, 고친 날 (YYYY-MM-DD) */
  published: string
  updated: string
  body: Block[]
}
