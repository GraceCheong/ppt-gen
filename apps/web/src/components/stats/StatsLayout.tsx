import { NavLink, Outlet } from 'react-router-dom'

const TABS = [
  { to: '/graph', label: '워십 그래프', end: true },
  { to: '/graph/staff', label: '담당자 순위', end: false },
  { to: '/graph/year', label: '연간 결산', end: false },
]

/**
 * 재미로 보는 통계 — 워십 그래프(곡 관계도, /graph, 손님도), 담당자 순위(/graph/staff), 연간 결산(/graph/year)을
 * 탭으로 나눈다. 뒤의 둘은 로그인 (내 교회 기록)
 */
export function StatsLayout() {
  return (
    <div className="flex flex-col h-full bg-white">
      <div className="shrink-0 px-4 sm:px-6 py-2.5 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 className="text-base font-bold text-neutral-900">재미로 보는 통계</h1>
        <nav className="flex rounded-xl border border-neutral-200 p-0.5 gap-0.5 bg-white" aria-label="통계 종류">
          {TABS.map(tab => (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={tab.end}
              className={({ isActive }) => `px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors
                ${isActive ? 'bg-neutral-900 text-white' : 'text-neutral-500 hover:text-neutral-800'}`}
            >
              {tab.label}
            </NavLink>
          ))}
        </nav>
      </div>
      <div className="flex-1 min-h-0">
        <Outlet />
      </div>
    </div>
  )
}
