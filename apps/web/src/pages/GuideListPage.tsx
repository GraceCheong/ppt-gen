import { PublicLayout } from '../components/layout/PublicLayout'
import { GuideCard } from '../components/public/GuideCard'
import { GUIDES, GUIDE_CATEGORIES } from '../content/guides'

/** 공개 글 목록 (/guide) */
export function GuideListPage() {
  return (
    <PublicLayout title="예배 준비 가이드 — PO,RR">
      <div className="mx-auto max-w-4xl px-4 py-10 sm:py-14">
        <h1 className="text-2xl font-bold tracking-tight text-neutral-900 sm:text-3xl">가이드</h1>
        <p className="mt-3 text-neutral-600">PO,RR 사용법과, 어느 찬양팀에나 도움이 될 예배 준비 글을 모았습니다.</p>
        {GUIDE_CATEGORIES.map(category => (
          <section key={category.id} className="mt-12">
            <h2 className="text-xl font-bold text-neutral-900">{category.title}</h2>
            <p className="mt-1 text-sm text-neutral-600">{category.description}</p>
            <ul className="mt-5 grid gap-4 sm:grid-cols-2">
              {GUIDES.filter(g => g.category === category.id).map(g => <li key={g.slug}><GuideCard guide={g} /></li>)}
            </ul>
          </section>
        ))}
      </div>
    </PublicLayout>
  )
}
