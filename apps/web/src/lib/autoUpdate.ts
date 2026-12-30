/**
 * 배포 뒤 열려 있던 탭을 스스로 새로 연다.
 *
 * 탭이 돌리는 묶음(진입 js·css)과 서버의 index.html이 가리키는 묶음이 다르면, 잃을 것이 없는 때에
 * location.reload()를 부른다. '더 새것이면'이 아니라 '다르면'이다 — 되돌리는 배포도 따라간다.
 * 여기는 판단만 하고, 화면과 잇는 일은 components/layout/AutoUpdate.tsx가 한다.
 */

/** 서버에 묻는 간격. 그 사이에는 앞서 들은 답으로 정한다 */
const CHECK_EVERY_MS = 5 * 60_000
/** 이만큼 떠나 있다가 돌아왔으면 화면이 그대로여도 새로 연다 */
const LONG_AWAY_MS = 30 * 60_000

/** 이 탭을 무엇 때문에, 언제 스스로 새로 열었나 (sessionStorage) */
const RELOADED = 'porr-reloaded'
/** 손님인 채 스스로 새로 열었다 — 한 번 읽고 지운다 (sessionStorage) */
const RELOADED_AS_GUEST = 'porr-reloaded-guest'

/** index.html이 가리키는 묶음. 못 찾으면 null — 개발 서버, 오류 페이지, 쓰는 중이라 잘린 파일 */
export function bundleOf(html: string): string | null {
  const js = /<script\b[^>]*\bsrc="(\/assets\/index-[^"]+\.js)"/.exec(html)?.[1]
  const css = /<link\b[^>]*\bhref="(\/assets\/index-[^"]+\.css)"/.exec(html)?.[1]
  return js && css && html.trimEnd().endsWith('</html>') ? `${js} ${css}` : null
}

/** 스스로 새로 열기 직전에 손님이었나 — 손으로 새로고침한 것과 가리려고 한 번 읽으면 지운다 */
export function takeGuestReload(): boolean {
  try {
    const guest = sessionStorage.getItem(RELOADED_AS_GUEST) !== null
    sessionStorage.removeItem(RELOADED_AS_GUEST)
    return guest
  } catch {
    return false
  }
}

export interface Tab {
  /** 지금 돌리는 묶음. null이면 아무것도 하지 않는다 */
  bundle: string | null
  /** 서버가 지금 주는 index.html */
  fetchIndex: () => Promise<string>
  /** 새로 열면 안 되는 까닭이 있나 (잃는 것, 연결 끊김). cameBack — 떠나 있다가 돌아온 때인가 */
  holding: (cameBack: boolean) => boolean
  isGuest: () => boolean
  reload: () => void
}

export function createAutoUpdate(tab: Tab) {
  /** 서버가 주는 묶음 — 마지막으로 물었을 때 들은 것. 듣지 못했으면 null */
  let served: string | null = null
  let checkedAt = -Infinity

  async function isOutdated(): Promise<boolean> {
    if (!tab.bundle) return false
    if (Date.now() - checkedAt >= CHECK_EVERY_MS) {
      checkedAt = Date.now()
      // 앞서 들은 답은 버리고 묻는다 — 서버에 닿지 않는데 새로 열면, 되던 화면이 브라우저의 오류 화면이 된다
      served = null
      served = bundleOf(await tab.fetchIndex().catch(() => ''))
    }
    return served !== null && served !== tab.bundle
  }

  /** 같은 까닭으로는 두 번 열지 않는다 — 새로 열어도 옛 화면이면 또 열어도 같다. 적어 두지 못하면 열지 않는다 */
  function reloadFor(reason: string, force = false): void {
    try {
      const last = JSON.parse(sessionStorage.getItem(RELOADED) ?? 'null') as { reason: string; at: number } | null
      if (last?.reason === reason) return
      if (last && !force && Date.now() - last.at < CHECK_EVERY_MS) return // 방금 열었다 — 어떤 때에도 잇따라 열지 않게
      sessionStorage.setItem(RELOADED, JSON.stringify({ reason, at: Date.now() }))
      if (tab.isGuest()) sessionStorage.setItem(RELOADED_AS_GUEST, '1')
    } catch {
      return
    }
    tab.reload()
  }

  return {
    /** 화면이 새로 열렸다 — 앱을 연 직후, 다른 페이지로 옮김, 로그인·로그아웃 */
    async screenChanged(): Promise<void> {
      if (await isOutdated() && !tab.holding(false)) reloadFor(served!)
    },

    /** 떠나 있던 탭으로 돌아왔다 */
    async cameBack(awayMs: number): Promise<void> {
      if (await isOutdated() && awayMs >= LONG_AWAY_MS && !tab.holding(true)) reloadFor(served!)
    },

    /** 페이지 조각을 받지 못했다 — 배포하면서 옛 조각을 지웠다. 그 페이지는 어차피 열지 못하므로 기다리지 않는다 */
    chunkMissing(): void {
      if (tab.bundle) reloadFor(`missing ${tab.bundle}`, true)
    },
  }
}
