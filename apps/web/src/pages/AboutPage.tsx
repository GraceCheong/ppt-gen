import { PublicLayout } from '../components/layout/PublicLayout'
import { ArticleBody } from '../components/public/ArticleBody'
import type { Block } from '../content/types'
import { CONTACT_EMAIL } from '../constants/site'

const BODY: Block[] = [
  { type: 'p', text: '경배와 찬양 PPT 만드는 게 힘들어서 PO,RR을 만들었습니다. 곡과 순서를 넣으면 가사 PPT가 나오고, 그 주에 누가 섬겼고 무슨 곡을 불렀는지도 남겨 둘 수 있습니다.' },
  { type: 'p', text: '가입하지 않아도 PPT는 만들 수 있습니다. 로그인하면 같은 교회 사람끼리 일정과 악보를 같이 봅니다. 새로 가입하는 교회는 관리자가 확인한 뒤에 열어 드립니다.' },
  { type: 'p', text: '[가이드](/guide)에는 쓰는 법과 예배 준비에 도움이 될 만한 이야기를 적고 있습니다. 거기 나오는 곡과 가사, 사람 이름은 다 지어낸 것입니다. 틀린 내용이 있으면 알려 주세요.' },
  { type: 'h2', text: '문의' },
  { type: 'p', text: '안 되는 게 있거나 궁금한 게 있으면 메일 주세요. 오류라면 화면을 찍어서 같이 보내 주시면 빨리 찾을 수 있습니다. 저작권이나 개인정보 관련 요청도 이쪽으로 받습니다.' },
]

/** 소개·문의 (/about) */
export function AboutPage() {
  return (
    <PublicLayout title="소개·문의 — PO,RR">
      <div className="mx-auto max-w-2xl px-4 py-10 sm:py-14">
        <h1 className="mb-8 text-2xl font-bold tracking-tight text-neutral-900 sm:text-3xl">소개·문의</h1>
        <ArticleBody body={BODY} />
        <a href={`mailto:${CONTACT_EMAIL}`} className="mt-4 inline-block font-semibold text-primary-600 underline underline-offset-2">{CONTACT_EMAIL}</a>
      </div>
    </PublicLayout>
  )
}
