import { Link } from 'react-router-dom'
import { PublicLayout } from '../components/layout/PublicLayout'

/** 없는 페이지 — 웹 서버가 404 상태로 dist/404.html을 준다 (deploy/Caddyfile) */
export function NotFoundPage() {
  return (
    <PublicLayout title="페이지를 찾을 수 없습니다 — PO,RR">
      <div className="mx-auto max-w-2xl px-4 py-20 text-center">
        <h1 className="text-2xl font-bold text-neutral-900">페이지를 찾을 수 없습니다</h1>
        <p className="mt-3 text-neutral-600">주소가 바뀌었거나 잘못 적힌 것 같습니다.</p>
        <p className="mt-8 flex justify-center gap-6 font-semibold text-primary-600">
          <Link to="/" className="underline underline-offset-2">첫 화면</Link>
          <Link to="/guide" className="underline underline-offset-2">가이드 보기</Link>
        </p>
      </div>
    </PublicLayout>
  )
}
