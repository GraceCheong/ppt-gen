import { AppShell } from '../components/layout/AppShell'
import { SetlistPanel } from '../components/setlist/SetlistPanel'
import { LyricsEditorPanel } from '../components/editor/LyricsEditorPanel'
import { DeckPanel } from '../components/deck/DeckPanel'
import { AdSenseBanner } from '../components/ads/AdSenseBanner'
import { APP_AD_SLOT } from '../constants/site'

export function AppPage() {
  return (
    <div className={`md:h-full ${APP_AD_SLOT ? 'md:overflow-y-auto' : ''}`}>
      <div className="md:h-full">
        <AppShell
          left={<SetlistPanel />}
          center={<LyricsEditorPanel />}
          right={<DeckPanel />}
        />
      </div>
      {/* 광고 한 칸은 작업 화면 맨 아래 — 버튼·가사 편집칸과 떨어뜨린다 */}
      {APP_AD_SLOT && <AdSenseBanner slot={APP_AD_SLOT} className="mx-auto my-16 max-w-3xl px-4" />}
    </div>
  )
}
