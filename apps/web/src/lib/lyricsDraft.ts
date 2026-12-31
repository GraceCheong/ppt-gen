/**
 * 가사 칸에 입력하고 아직 저장하지 않은 글. 입력이 잠깐 멈추면 저장한다.
 * 가사 칸은 PC용과 휴대폰용이 같이 그려져 있어, 직접 입력한 것만 저장한다 — 칸에 남은 예전 글을 다시 쓰지 않는다.
 */
export function createLyricsDraft(save: (songId: string, lyrics: string) => void, delayMs = 400) {
  let unsaved: { songId: string; lyrics: string } | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  function clear() {
    if (timer) clearTimeout(timer)
    timer = null
  }

  /** 입력한 것이 남아 있으면 지금 저장한다 */
  function flush() {
    clear()
    if (!unsaved) return
    const { songId, lyrics } = unsaved
    unsaved = null
    save(songId, lyrics)
  }

  return {
    flush,
    type(songId: string, lyrics: string) {
      clear()
      unsaved = { songId, lyrics }
      timer = setTimeout(flush, delayMs)
    },
    /** 그 곡에 입력하던 것을 버린다 (찾아 온 가사로 바꿀 때) */
    drop(songId: string) {
      if (unsaved?.songId !== songId) return
      clear()
      unsaved = null
    },
    has: (songId: string) => unsaved?.songId === songId,
  }
}
