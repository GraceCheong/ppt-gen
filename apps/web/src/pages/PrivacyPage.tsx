import type { ReactNode } from 'react'
import { PublicLayout } from '../components/layout/PublicLayout'
import { CONTACT_EMAIL } from '../constants/site'

/** 이 방침의 시행일 — 내용을 바꾸면 날짜도 바꾼다 */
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

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary-600 underline break-all">
      {children}
    </a>
  )
}

const cell = 'border border-neutral-200 px-3 py-2 align-top'

/** 처리 위탁·국외 이전 — 받는 곳, 하는 일, 나라, 항목, 시기와 방법, 보유 기간 */
const TRANSFERS: [string, string, string, string, string, string][] = [
  [
    'Amazon Web Services, Inc.',
    '서버 운영과 데이터 보관',
    '호주 (시드니)',
    '이 방침에 적은 모든 항목',
    '서비스를 이용할 때 네트워크로 전송되어 저장',
    '회원 탈퇴 또는 위탁 종료 때까지',
  ],
  [
    'Cloudflare, Inc.',
    '웹 접속 전달과 보안 (DDoS 방어 등)',
    '미국 등 Cloudflare 데이터센터가 있는 나라',
    '접속 정보 (IP 주소, 요청 주소, 브라우저 정보, 쿠키)',
    '서비스에 접속할 때마다 네트워크로 전송',
    'Cloudflare 개인정보처리방침에 따름',
  ],
  [
    'Plus Five Five, Inc. (Resend)',
    '안내 메일 발송 (비밀번호 초기화)',
    '미국 (보관), 일본 (메일 발송)',
    '이메일 주소와 메일 내용 (교회 이름, 닉네임, 아이디, 임시 비밀번호)',
    '메일을 보낼 때 네트워크로 전송',
    '메일을 보낸 날부터 30일',
  ],
]

/** 개인정보처리방침 (/privacy) — 로그인 없이 보는 공개 페이지. AdSense 쿠키 고지를 포함한다 */
export function PrivacyPage() {
  return (
    <PublicLayout title="개인정보처리방침 — PO,RR">
      <article className="mx-auto max-w-3xl px-4 py-12">
        <h1 className="text-2xl font-bold tracking-tight text-neutral-900 sm:text-3xl">개인정보처리방침</h1>
        <p className="mt-2 text-sm text-neutral-500">시행일: {EFFECTIVE_DATE}</p>
        <p className="mt-6 text-sm leading-relaxed text-neutral-700">
          PO,RR(이하 &lsquo;서비스&rsquo;)은 「개인정보 보호법」에 따라 이용자의 개인정보를 보호하고, 이와 관련한 고충을
          빠르게 처리할 수 있도록 다음과 같이 개인정보처리방침을 둡니다. 이 방침은 PO,RR 웹사이트(sccatempo.app,
          porr.sccatempo.app)에 적용됩니다.
        </p>

        <Section title="1. 처리하는 개인정보 항목과 수집 방법">
          <List items={[
            <><b>아이디로 회원가입:</b> 교회 이름, 닉네임, 아이디, 이메일, 비밀번호</>,
            <>
              <b>카카오로 회원가입·로그인:</b> 카카오 회원번호, 카카오 닉네임, 카카오 계정 이메일(카카오가 확인한 이메일을
              제공받은 경우), 가입 화면에서 입력한 교회 이름과 닉네임
            </>,
            <>
              <b>서비스를 이용하며 입력하는 정보:</b> 예배 기록(날짜, 셋리스트, 인도자·반주자·기도자 이름, 행사 이름),
              올린 악보와 PPT 템플릿 파일, 곡 태그, &lsquo;이 노래 싫어요&rsquo;에 등록한 YouTube 링크와 싫어요 표시
            </>,
            <><b>자동으로 생기는 정보:</b> 로그인 세션 정보(세션 쿠키, 마지막 이용 시각), 서버 기록(접속 시각, 요청 주소 등)</>,
            <><b>광고:</b> Google 광고 쿠키와 기기·브라우저 정보 (아래 7번)</>,
          ]} />
          <p>
            예배 기록에 적는 인도자·반주자·기도자 이름은 같은 교회 회원에게 보입니다. 이름 대신 직분이나 별칭을 적어도
            됩니다. 로그인하지 않은 Guest Mode에서는 회원 정보를 받지 않습니다.
          </p>
        </Section>

        <Section title="2. 처리 목적">
          <List items={[
            '회원 확인, 로그인 유지, 카카오 계정 연동',
            '새 교회 가입 신청 확인 (관리자 승인)',
            '같은 교회 회원 사이에 예배 기록과 ‘이 노래 싫어요’ 목록을 함께 보여 주기',
            '비밀번호 초기화 요청 처리 (관리자 확인 후 이메일로 안내)',
            '예배 PPT·송리스트 카드 만들기, 곡·악보 검색 등 서비스 제공',
            '부정 이용 방지, 장애 대응과 보안',
            '광고 게재 (Google AdSense)',
          ]} />
        </Section>

        <Section title="3. 보유 및 이용 기간">
          <List items={[
            '회원 정보(교회 이름, 닉네임, 아이디, 이메일, 비밀번호, 카카오 연동 정보)와 ‘이 노래 싫어요’의 싫어요 표시: 회원 탈퇴를 처리할 때까지',
            '새 교회 가입 신청: 관리자가 승인하면 회원 정보가 되고, 거절하면 바로 삭제',
            '로그인 세션: 로그인한 뒤 30일 (카카오로 로그인한 경우 서비스를 열 때마다 30일 연장). 로그아웃하면 바로 삭제',
            '카카오 로그인 확인 값: 10분, 카카오 가입 진행 정보: 30분',
            '비밀번호 초기화 요청: 요청 후 48시간 동안 유효',
            '서버 기록(접속 시각, 요청 주소 등): 최대 1년',
            '예배 기록과 올린 악보·템플릿·태그, ‘이 노래 싫어요’에 등록한 YouTube 링크: 교회와 찬양팀이 함께 쓰는 자료라서 회원이 탈퇴해도 남고, 자료에 적힌 그 회원의 아이디는 지웁니다. 지우기를 원하면 아래 연락처로 요청해 주세요.',
          ]} />
          <p>법령에 따라 보관해야 하는 정보는 그 법령이 정한 기간 동안 보관합니다.</p>
        </Section>

        <Section title="4. 개인정보의 제3자 제공">
          <p>
            서비스는 이용자의 개인정보를 제3자에게 제공하지 않습니다. 다만 이용자가 미리 동의했거나 법령에 특별한 규정이
            있는 경우는 예외로 합니다.
          </p>
        </Section>

        <Section title="5. 처리 위탁과 국외 이전">
          <p>서비스는 운영을 위해 다음 회사에 개인정보 처리를 맡기며, 이 과정에서 개인정보가 국외로 이전됩니다.</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead className="bg-neutral-100 text-neutral-800">
                <tr>
                  {['받는 곳', '맡기는 일', '나라', '이전 항목', '이전 시기와 방법', '보유 기간'].map(h => (
                    <th key={h} className={cell}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {TRANSFERS.map(row => (
                  <tr key={row[0]}>
                    {row.map((value, i) => <td key={i} className={cell}>{value}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            각 회사의 개인정보 처리는 해당 회사의 방침을 따릅니다:{' '}
            <ExternalLink href="https://aws.amazon.com/privacy/">AWS 개인정보 처리방침</ExternalLink>,{' '}
            <ExternalLink href="https://www.cloudflare.com/privacypolicy/">Cloudflare 개인정보처리방침</ExternalLink>,{' '}
            <ExternalLink href="https://resend.com/legal/privacy-policy">Resend 개인정보처리방침</ExternalLink>.
            국외 이전을 원하지 않으면 회원 탈퇴를 요청할 수 있으며, 이 경우 서비스를 이용할 수 없습니다.
          </p>
          <p>
            카카오 로그인을 선택하면 주식회사 카카오가 위 1번의 카카오 정보를 서비스에 제공합니다
            (<ExternalLink href="https://www.kakao.com/policy/privacy">카카오 개인정보처리방침</ExternalLink>).
            서비스는 카카오 로그인 토큰을 저장하지 않습니다.
          </p>
        </Section>

        <Section title="6. 개인정보의 파기">
          <p>
            보유 기간이 끝나거나 처리 목적을 이루면 개인정보를 지체 없이 파기합니다. 전자 파일은 복구할 수 없는 방법으로
            지우고, 장애 복구용 데이터베이스 백업에 남은 정보는 그 백업을 지울 때 함께 지워집니다.
          </p>
        </Section>

        <Section title="7. 쿠키와 광고">
          <p><b>서비스가 쓰는 쿠키</b></p>
          <List items={[
            <><code>session</code>: 로그인 유지 (30일)</>,
            <><code>kakao_oauth</code>: 카카오 로그인 요청 확인 (10분)</>,
            <><code>kakao_signup</code>: 카카오 가입 진행 (30분)</>,
            '브라우저 저장소: 작업 중인 셋리스트와 PPT 설정(계정마다 따로), ‘이 노래 싫어요’의 카드/목록 보기 선택. '
              + '이 브라우저에만 저장되고 로그아웃해도 남으며, 브라우저에서 이 사이트의 데이터를 지우면 지워집니다.',
          ]} />
          <p><b>광고 쿠키 (Google AdSense)</b></p>
          <p>
            서비스는 Google AdSense 광고를 게재합니다. Google을 비롯한 제3자 공급업체는 쿠키를 사용하여 이용자가 이
            웹사이트나 다른 웹사이트를 방문한 기록을 바탕으로 광고를 게재합니다. Google은 광고 쿠키를 사용하여 Google과
            파트너가 이용자의 이 사이트 및 인터넷의 다른 사이트 방문 기록을 바탕으로 이용자에게 광고를 게재할 수 있도록
            합니다.
          </p>
          <List items={[
            <>
              <ExternalLink href="https://adssettings.google.com">Google 광고 설정</ExternalLink>에서 개인 맞춤 광고를 끌 수
              있습니다.
            </>,
            <>
              <ExternalLink href="https://www.aboutads.info/choices/">www.aboutads.info</ExternalLink>에서 제3자 공급업체의
              개인 맞춤 광고용 쿠키 사용을 거부할 수 있습니다.
            </>,
            <>
              Google이 광고에 쿠키를 쓰는 방법:{' '}
              <ExternalLink href="https://policies.google.com/technologies/ads">policies.google.com/technologies/ads</ExternalLink>
            </>,
            <>
              Google이 이 사이트에서 정보를 수집·이용하는 방법:{' '}
              <ExternalLink href="https://policies.google.com/technologies/partner-sites">
                policies.google.com/technologies/partner-sites
              </ExternalLink>
            </>,
          ]} />
          <p>
            <b>행태정보(맞춤형 광고):</b> Google LLC(미국)는 이용자가 광고가 있는 페이지를 열 때 쿠키로 방문 기록과
            광고 조회·클릭 기록을 수집해 맞춤형 광고에 씁니다. 보유 기간은{' '}
            <ExternalLink href="https://policies.google.com/privacy">Google 개인정보처리방침</ExternalLink>을 따릅니다.
          </p>
          <p>
            <b>쿠키를 거부하는 방법:</b> 브라우저 설정에서 쿠키 저장을 막거나 저장된 쿠키를 지울 수 있습니다 (예: Chrome은
            설정 &gt; 개인정보 보호 및 보안 &gt; 서드 파티 쿠키). 로그인 쿠키를 막으면 로그인이 필요한 기능을 쓸 수 없습니다.
          </p>
        </Section>

        <Section title="8. 이용자의 권리와 행사 방법">
          <p>
            이용자는 언제든지 자신의 개인정보를 열람하거나 고치거나 지우도록, 또는 처리를 멈추도록 요구할 수 있습니다.
            이메일 등록·변경, 비밀번호 변경, 카카오 연동 해제는 로그인한 뒤 &lsquo;내 정보&rsquo;에서 직접 할 수 있습니다.
            회원 탈퇴와 그 밖의 요청은 아래 연락처로 보내 주시면 10일 안에 처리하고 결과를 알려 드립니다. 대리인을 통해서도
            요청할 수 있습니다.
          </p>
        </Section>

        <Section title="9. 안전성 확보 조치">
          <List items={[
            '비밀번호는 되돌릴 수 없는 방식(Argon2)으로 바꿔 저장합니다.',
            '로그인 세션 값은 해시로만 저장하고, 카카오 로그인 토큰은 저장하지 않습니다.',
            '모든 접속은 HTTPS로 암호화됩니다.',
            '서버와 데이터베이스에는 운영자만 접근할 수 있습니다.',
          ]} />
        </Section>

        <Section title="10. 개인정보 보호책임자">
          <List items={[
            '개인정보 보호책임자: PO,RR 운영자',
            CONTACT_EMAIL
              ? <>이메일: <a href={`mailto:${CONTACT_EMAIL}`} className="text-primary-600 underline">{CONTACT_EMAIL}</a></>
              : '이메일: (준비 중)',
          ]} />
          <p>개인정보와 관련한 문의, 불만, 피해 구제 요청은 위 연락처로 보내 주세요.</p>
        </Section>

        <Section title="11. 권익침해 구제 방법">
          <p>개인정보 침해에 대한 신고나 상담이 필요하면 아래 기관에 문의할 수 있습니다.</p>
          <List items={[
            <>개인정보분쟁조정위원회: 1833-6972 (<ExternalLink href="https://www.kopico.go.kr">www.kopico.go.kr</ExternalLink>)</>,
            <>개인정보침해신고센터: 118 (<ExternalLink href="https://privacy.kisa.or.kr">privacy.kisa.or.kr</ExternalLink>)</>,
            <>대검찰청: 1301 (<ExternalLink href="https://www.spo.go.kr">www.spo.go.kr</ExternalLink>)</>,
            <>경찰청: 182 (<ExternalLink href="https://ecrm.police.go.kr">ecrm.police.go.kr</ExternalLink>)</>,
          ]} />
        </Section>

        <Section title="12. 방침의 변경">
          <p>이 방침이 바뀌면 시행 전에 이 페이지에서 알립니다. 이 방침은 {EFFECTIVE_DATE}부터 시행합니다.</p>
        </Section>
      </article>
    </PublicLayout>
  )
}
