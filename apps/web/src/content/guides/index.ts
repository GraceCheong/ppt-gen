import type { Guide, GuideCategory } from '../types'
import { HOWTO_GUIDES } from './howto'
import { WORSHIP_GUIDES } from './worship'

/** 공개 글 전체 — 목록(/guide), 미리 그리기(prerender.tsx), 사이트맵이 이 순서를 쓴다 */
export const GUIDES: Guide[] = [...HOWTO_GUIDES, ...WORSHIP_GUIDES]

export const GUIDE_CATEGORIES: { id: GuideCategory; title: string; description: string }[] = [
  { id: 'howto', title: 'PO,RR 사용법', description: 'PPT 만들기부터 캘린더까지, 화면 쓰는 법이에요.' },
  { id: 'worship', title: '예배 준비 글', description: 'PO,RR을 안 써도 읽을 만한 글이에요.' },
]

export function findGuide(slug: string | undefined): Guide | undefined {
  return GUIDES.find(guide => guide.slug === slug)
}

/** 글 아래 '이어서 읽기' — 같은 묶음에서 다음 글부터 count개 (끝에 닿으면 처음으로 돌아간다) */
export function nextGuides(guide: Guide, count = 3): Guide[] {
  const same = GUIDES.filter(g => g.category === guide.category)
  const at = same.findIndex(g => g.slug === guide.slug)
  return Array.from({ length: Math.min(count, same.length - 1) }, (_, i) => same[(at + 1 + i) % same.length])
}
