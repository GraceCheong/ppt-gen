import { PublicLayout } from '../components/layout/PublicLayout'
import { ArticleBody } from '../components/public/ArticleBody'
import type { Block } from '../content/types'
import { CONTACT_EMAIL } from '../constants/site'

const BODY: Block[] = [
  { type: 'p', text: 'PO,RR은 교회 찬양팀이 매주 되풀이하는 준비를 줄이려고 만든 웹 도구입니다. 부를 곡과 진행 순서를 정하면 가사 슬라이드와 송리스트 카드를 만들어 주고, 누가 섬겼고 무엇을 불렀는지 교회별로 기록합니다.' },
  { type: 'h2', text: '이런 분들을 위해 만들었습니다' },
  { type: 'ul', items: [
    '매주 가사 PPT를 만드는 자막 담당자',
    '곡을 고르고 순서를 정해 팀에 알려야 하는 인도자',
    '담당자 일정과 악보를 함께 보고 싶은 찬양팀',
  ] },
  { type: 'h2', text: '이렇게 운영합니다' },
  { type: 'ul', items: [
    '**가입하지 않아도 써 볼 수 있습니다.** 셋리스트 만들기와 PPT 생성은 Guest Mode에서도 됩니다.',
    '**교회의 기록은 그 교회 회원에게만 보입니다.** 새 교회는 관리자가 확인한 뒤에 가입됩니다.',
    '**결과물은 보통의 파일입니다.** PPT는 .pptx로, 카드와 일정표는 이미지로 받아 자유롭게 고치고 나눌 수 있습니다.',
  ] },
  { type: 'h2', text: '가이드에 대해' },
  { type: 'p', text: '[가이드](/guide)에는 PO,RR 사용법과 예배 준비에 도움이 되는 글을 올립니다. 화면이 바뀌면 글도 고칩니다. 글에 나오는 곡 제목과 가사, 사람 이름은 설명을 위해 지은 예시입니다. 틀린 내용을 찾으셨다면 알려 주세요.' },
  { type: 'h2', text: '문의' },
  { type: 'p', text: '사용법 질문, 오류 신고, 저작권과 개인정보에 관한 요청을 모두 아래 이메일로 받습니다. 오류를 알려 주실 때는 쓰던 기기와 화면 사진을 함께 보내 주시면 찾기 쉽습니다.' },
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
