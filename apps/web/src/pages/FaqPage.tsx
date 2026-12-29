import { PublicLayout } from '../components/layout/PublicLayout'
import { InlineText } from '../components/public/ArticleBody'
import { FAQ } from '../content/faq'

/** 자주 묻는 질문 (/faq) */
export function FaqPage() {
  return (
    <PublicLayout title="자주 묻는 질문 — PO,RR">
      <div className="mx-auto max-w-2xl px-4 py-10 break-keep sm:py-14">
        <h1 className="text-2xl font-bold tracking-tight text-neutral-900 sm:text-3xl">자주 묻는 질문</h1>
        <dl className="mt-8 divide-y divide-neutral-200">
          {FAQ.map(item => (
            <div key={item.question} className="py-5">
              <dt className="font-bold text-neutral-900">{item.question}</dt>
              <dd className="mt-2 leading-relaxed text-neutral-700"><InlineText text={item.answer} /></dd>
            </div>
          ))}
        </dl>
      </div>
    </PublicLayout>
  )
}
