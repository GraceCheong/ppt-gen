import { NavLink, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useAuthStore } from '../../store/authStore'
import { Presentation, Calendar, ChartColumn, LogOut, UserCircle, Building2, User, Music, KeyRound, ShieldCheck, ThumbsDown, UserCog } from 'lucide-react'
import { useState, useRef, useEffect } from 'react'
import { ChangePasswordModal } from '../auth/ChangePasswordModal'
import { churchRequestsQuery, driveRequestsQuery } from '../../lib/churchRequests'

const tabClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all duration-200 select-none ${
    isActive
      ? 'text-neutral-900 bg-neutral-100'
      : 'text-neutral-500 hover:text-neutral-900 hover:bg-neutral-50'
  }`

export function Header() {
  const { mode, user, logout } = useAuthStore()
  const navigate = useNavigate()
  const [profileOpen, setProfileOpen] = useState(false)
  const profileRef = useRef<HTMLDivElement>(null)
  const [showChangePassword, setShowChangePassword] = useState(false)
  const isAdmin = mode === 'user' && user?.is_admin === true
  /** 승인을 기다리는 새 교회 신청 수 — 메일 알림이 없어 관리자는 여기서 안다 */
  const { data: churchRequests } = useQuery(churchRequestsQuery(isAdmin))
  const { data: driveRequests } = useQuery(driveRequestsQuery(isAdmin))
  const pendingRequests = isAdmin ? (churchRequests?.length ?? 0) + (driveRequests?.length ?? 0) : 0

  async function handleLogout() {
    await logout()
    setProfileOpen(false)
    navigate('/app')
  }

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false)
      }
    }
    if (profileOpen) document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [profileOpen])

  return (
    <header className="h-14 flex items-center px-5 bg-white border-b border-neutral-200 shrink-0 gap-4 justify-between">
      <div className="flex items-center gap-6">
        {/* 브랜드 로고 */}
        <div className="flex items-center gap-2 cursor-pointer select-none" onClick={() => navigate('/app')}>
          <img src="/atempo.ico" className="w-8 h-8 object-contain rounded-lg shadow-sm" alt="Logo" />
          <span className="font-bold text-neutral-900 tracking-tight text-sm">PO,RR</span>
        </div>

        {/* 메인 네비게이션 */}
        <nav className="flex items-center gap-1">
          <NavLink to="/app" className={tabClass}>
            <Presentation className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">PPT 만들기</span>
          </NavLink>
          {/* Guest에게는 캘린더 탭 숨김 */}
          {mode === 'user' && (
            <NavLink to="/history" className={tabClass}>
              <Calendar className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">캘린더</span>
            </NavLink>
          )}
          <NavLink to="/graph" className={tabClass}>
            <ChartColumn className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">재미로 보는 통계</span>
          </NavLink>
          {mode === 'user' && (
            <NavLink to="/drive" className={tabClass}>
              <Music className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">악보 드라이브</span>
            </NavLink>
          )}
          {mode === 'user' && (
            <NavLink to="/dislikes" className={tabClass}>
              <ThumbsDown className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">이 노래 싫어요</span>
            </NavLink>
          )}
        </nav>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {/* 게스트 모드: 로그인 유도 아이콘 */}
        {mode === 'guest' && (
          <button
            onClick={() => logout()}
            title="로그인하기"
            className="w-8 h-8 flex items-center justify-center rounded-full border border-neutral-200 bg-neutral-100 text-neutral-400 hover:bg-neutral-200 hover:text-neutral-600 transition-all cursor-pointer"
          >
            <UserCircle className="w-5 h-5" />
          </button>
        )}

        {/* 로그인 사용자 표시 */}
        {mode === 'user' && user && (
          <div className="relative" ref={profileRef}>
            <button
              onClick={() => setProfileOpen(o => !o)}
              aria-label={pendingRequests > 0 ? `계정 메뉴 — 승인 대기 신청 ${pendingRequests}건` : '계정 메뉴'}
              aria-expanded={profileOpen}
              className={`relative w-8 h-8 flex items-center justify-center rounded-full border transition-all cursor-pointer
                ${profileOpen
                  ? 'bg-primary-50 border-primary-300 text-primary-600'
                  : 'bg-neutral-100 border-neutral-200 text-neutral-500 hover:bg-neutral-200 hover:text-neutral-700'}`}
            >
              <UserCircle className="w-5 h-5" />
              {pendingRequests > 0 && <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-primary-600 ring-2 ring-white" />}
            </button>

            {profileOpen && (
              <div className="absolute right-0 top-10 w-52 bg-white border border-neutral-200 rounded-2xl shadow-xl z-50 overflow-hidden">
                <div className="px-4 py-3.5 border-b border-neutral-100 bg-neutral-50/50">
                  <div className="flex items-center gap-2 text-[11px] text-neutral-500 font-medium mb-1">
                    <Building2 className="w-3 h-3 shrink-0" />
                    <span className="truncate">{user.church}</span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-neutral-800 font-bold">
                    <User className="w-3 h-3 shrink-0 text-neutral-400" />
                    <span className="truncate">{user.nickname}</span>
                  </div>
                </div>
                <div className="p-1.5">
                  <button
                    onClick={() => { setProfileOpen(false); navigate('/me') }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 rounded-xl transition-colors cursor-pointer"
                  >
                    <UserCog className="w-3.5 h-3.5" />
                    <span>내 정보</span>
                  </button>
                  {/* 카카오로 가입한 계정은 비밀번호가 없다 */}
                  {user.has_password !== false && (
                    <button
                      onClick={() => { setShowChangePassword(true); setProfileOpen(false) }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 rounded-xl transition-colors cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>비밀번호 변경</span>
                    </button>
                  )}
                  {user.is_admin && (
                    <button
                      onClick={() => { setProfileOpen(false); navigate('/admin') }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 rounded-xl transition-colors cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>회원 관리</span>
                      {pendingRequests > 0 && (
                        <span className="ml-auto min-w-[18px] rounded-full bg-primary-600 px-1.5 py-1 text-center text-[10px] font-bold leading-none text-white" title={`승인 대기 신청 ${pendingRequests}건`}>
                          {pendingRequests}
                        </span>
                      )}
                    </button>
                  )}
                  <button
                    onClick={handleLogout}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-danger-600 hover:bg-danger-50 rounded-xl transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>로그아웃</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {showChangePassword && <ChangePasswordModal onClose={() => setShowChangePassword(false)} />}
    </header>
  )
}

