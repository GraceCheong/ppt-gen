import { Link, useParams } from 'react-router-dom'
import { PublicLayout } from '../components/layout/PublicLayout'
import { ArticleBody } from '../components/public/ArticleBody'
import { GuideCard } from '../components/public/GuideCard'
import { GUIDE_CATEGORIES, findGuide, nextGuides } from '../content/guides'
import { NotFoundPage } from './NotFoundPage'

/** '2026-12-29' → '2026년 12월 29일' */
function koreanDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  return `${year}년 ${month}월 ${day}일`
}

/** 공개 글 한 편 (/guide/:slug) */
export function GuidePage() {
  const guide = findGuide(useParams().slug)
  if (!guide) return <NotFoundPage />
  const category = GUIDE_CATEGORIES.find(c => c.id === guide.category)
  return (
    <PublicLayout title={`${guide.title} — PO,RR`}>
      <article className="mx-auto max-w-2xl px-4 py-10 sm:py-14">
        <p className="text-sm font-semibold text-primary-600"><Link to="/guide" className="hover:underline">{category?.title}</Link></p>
        <h1 className="mt-2 text-2xl font-bold leading-snug tracking-tight text-neutral-900 break-keep sm:text-3xl">{guide.title}</h1>
        <p className="mt-3 text-sm text-neutral-500">
          <time dateTime={guide.published}>{koreanDate(guide.published)}</time>
          {guide.updated !== guide.published && <> · <time dateTime={guide.updated}>{koreanDate(guide.updated)}</time> 고침</>}
        </p>
        <div className="mt-8"><ArticleBody body={guide.body} /></div>
      </article>
      <aside className="mx-auto max-w-4xl px-4 pb-14">
        <h2 className="text-lg font-bold text-neutral-900">이어서 읽기</h2>
        <ul className="mt-4 grid gap-4 sm:grid-cols-3">
          {nextGuides(guide).map(g => <li key={g.slug}><GuideCard guide={g} /></li>)}
        </ul>
      </aside>
    </PublicLayout>
  )
}
