import { Link } from 'react-router-dom'
import type { Guide } from '../../content/types'

/** 글 목록·첫 화면·'이어서 읽기'의 글 한 칸 */
export function GuideCard({ guide }: { guide: Guide }) {
  return (
    <Link
      to={`/guide/${guide.slug}`}
      className="flex h-full flex-col rounded-2xl border border-neutral-200 bg-white p-5 transition-colors break-keep hover:border-primary-300 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary-200"
    >
      <h3 className="font-bold leading-snug text-neutral-900">{guide.title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-neutral-600">{guide.description}</p>
    </Link>
  )
}
