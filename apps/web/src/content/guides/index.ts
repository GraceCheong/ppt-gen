import type { Guide, GuideCategory } from '../types'
import { HOWTO_GUIDES } from './howto'
import { WORSHIP_GUIDES } from './worship'

/** 공개 글 전체 — 목록(/guide), 미리 그리기(prerender.tsx), 사이트맵이 이 순서를 쓴다 */
export const GUIDES: Guide[] = [...HOWTO_GUIDES, ...WORSHIP_GUIDES]

export const GUIDE_CATEGORIES: { id: GuideCategory; title: string; description: string }[] = [
  { id: 'howto', title: 'PO,RR 사용법', description: '셋리스트를 만들고 PPT를 받기까지, 화면을 따라가며 설명합니다.' },
  { id: 'worship', title: '예배 준비 글', description: '찬양팀과 자막 담당자가 매주 하는 일을 조금 더 쉽게 하는 방법입니다.' },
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
