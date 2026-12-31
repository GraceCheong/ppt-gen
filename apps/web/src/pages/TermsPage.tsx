import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { PublicLayout } from '../components/layout/PublicLayout'
import { CONTACT_EMAIL } from '../constants/site'

/** 이 약관의 시행일 — 내용을 바꾸면 날짜도 바꾼다 */
const EFFECTIVE_DATE = '2026년 12월 31일'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="text-lg font-bold text-neutral-900">{title}</h2>
      <div className="mt-3 space-y-3 text-sm leading-relaxed text-neutral-700">{children}</div>
    </section>
  )
}

function List({ items }: { items: ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5">
      {items.map((item, i) => <li key={i}>{item}</li>)}
    </ul>
  )
}

const link = 'text-primary-600 underline'

/** 이용약관 (/terms) — 로그인 없이 보는 공개 페이지. 광고 코드는 넣지 않는다 */
export function TermsPage() {
  return (
    <PublicLayout title="이용약관 — PO,RR">
      <article className="mx-auto max-w-3xl px-4 py-12">
        <h1 className="text-2xl font-bold tracking-tight text-neutral-900 sm:text-3xl">이용약관</h1>
        <p className="mt-2 text-sm text-neutral-500">시행일: {EFFECTIVE_DATE}</p>
        <p className="mt-6 text-sm leading-relaxed text-neutral-700">
          PO,RR(sccatempo.app, porr.sccatempo.app)을 쓸 때 지켜야 할 것과 알아 둘 것이에요.
        </p>

        <Section title="1. 서비스">
          <p>
            교회 찬양팀이 예배 PPT와 송리스트 카드를 만들고, 가사·악보·예배 기록을 관리하는 서비스예요. 지금은 무료이고,
            광고가 붙어요.
          </p>
        </Section>

        <Section title="2. 가입">
          <List items={[
            '이미 쓰고 있는 교회에는 그 교회 회원에게 받은 초대 코드로 가입해요.',
            '새 교회는 가입을 신청하면 관리자가 확인해요. 승인한 뒤부터 로그인할 수 있고, 승인하지 않을 수도 있어요.',
            '로그인하지 않고 Guest Mode로 쓸 수도 있어요. 일부 기능은 로그인해야 쓸 수 있어요.',
          ]} />
        </Section>

        <Section title="3. 계정과 비밀번호">
          <List items={[
            '아이디와 비밀번호는 본인만 쓰고 다른 사람에게 알려 주지 마세요.',
            '누가 내 계정을 쓴 것 같으면 비밀번호를 바꾸고 알려 주세요.',
            '비밀번호를 잊으면 로그인 화면에서 초기화를 요청하세요. 관리자가 확인한 뒤 가입할 때 적은 이메일로 안내해요.',
            '초대 코드는 우리 교회 사람에게만 알려 주세요. 코드가 밖으로 나갔다면 내 정보에서 새로 만들 수 있어요.',
          ]} />
        </Section>

        <Section title="4. 올린 자료와 저작권">
          <List items={[
            '악보, 템플릿, 가사 등을 올리거나 적기 전에 써도 되는 자료인지 올리는 사람이 확인해 주세요. 저작권이 있으면 권리자의 허락이 필요할 수 있어요.',
            '가사와 곡 태그는 교회가 달라도 로그인한 회원이 함께 써요.',
            '악보 드라이브는 교회마다 따로예요. 신청해서 관리자가 승인한 교회만 쓰고, 드라이브에서는 우리 교회 악보만 보여요.',
            '작업 화면의 악보는 정해진 한 교회의 것이에요. 이 악보는 다른 교회 회원도 로그인하면 보고 내려받을 수 있어요.',
            '드라이브를 신청할 때 적은 Google Drive 공개 폴더의 파일은 서비스가 가져와 보관해요.',
            '함께 보는 자료에는 개인정보나 밖에 보이면 안 되는 내용을 넣지 마세요.',
            '올린 자료의 권리가 서비스로 넘어가지는 않아요. 서비스는 자료를 보관하고 보여 주는 데에 써요.',
            '권리를 침해한 자료를 발견하면 알려 주세요. 확인한 뒤 지울 수 있어요.',
          ]} />
        </Section>

        <Section title="5. 하면 안 되는 일">
          <List items={[
            '남의 계정이나 초대 코드를 허락 없이 쓰기',
            '쓸 권리가 없는 자료 올리기',
            '함께 쓰는 자료를 일부러 지우거나 망가뜨리기',
            '허락되지 않은 곳에 접근하려 하거나, 자동 프로그램 등으로 서비스에 무리를 주기',
            '그 밖에 법을 어기거나 다른 사람에게 피해를 주기',
          ]} />
          <p>이런 일이 있으면 자료를 지우거나 계정을 삭제할 수 있어요.</p>
        </Section>

        <Section title="6. 서비스 변경과 중단">
          <p>
            기능이 바뀌거나 없어질 수 있고, 점검이나 장애로 잠시 멈추거나 서비스를 끝낼 수도 있어요. 서비스를 끝낼 때는
            미리 이 사이트에서 알릴게요. 중요한 자료는 따로도 보관해 주세요.
          </p>
        </Section>

        <Section title="7. 탈퇴와 문의">
          <p>
            탈퇴와 그 밖의 문의는{' '}
            <a href={`mailto:${CONTACT_EMAIL}`} className={link}>{CONTACT_EMAIL}</a>로 보내 주세요. 탈퇴하면 회원 정보는
            지워요. 교회가 함께 쓰는 예배 기록, 악보, 템플릿 같은 자료는 남아요. 남는 것과 지우는 것은{' '}
            <Link to="/privacy" className={link}>개인정보처리방침</Link>에 적었어요.
          </p>
        </Section>

        <Section title="8. 약관의 변경">
          <p>약관이 바뀌면 시행하기 전에 이 페이지에서 알려요. 이 약관은 {EFFECTIVE_DATE}부터 시행해요.</p>
        </Section>
      </article>
    </PublicLayout>
  )
}
