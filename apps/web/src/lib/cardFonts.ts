/**
 * 공유 이미지 글꼴 — 일정표는 나눔스퀘어라운드, 연간 결산은 마루 부리 (2026-12-28 사용자가 고름).
 * 파일은 네이버 공식 웹폰트(woff2)를 고치지 않고 public/fonts에 두고 우리 주소에서 받는다 — 바깥 CDN은 부르지 않는다.
 * 라이선스는 SIL OFL 1.1 (public/fonts/OFL.txt — 네이버 나눔글꼴 라이선스 안내 전문).
 * 공유 대화상자를 열 때만 받고(앱을 열 때는 받지 않는다) 다 받은 뒤 그린다. 못 받거나 오래 걸리면 기기 시스템 글꼴로 그린다.
 * FontFace로 앱 안에서만 쓰는 이름을 등록하므로 화면 글꼴은 그대로다.
 */

/** 기기 시스템 글꼴 — 고른 글꼴을 못 받았을 때, 그리고 고른 글꼴에 없는 글자(이모지 등)를 그릴 때 */
export const SYSTEM_CARD_FONT =
  'system-ui, -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", "Noto Sans CJK KR", "Malgun Gothic", sans-serif'

export interface CardFont {
  /** FontFace 이름 — 기기에 깔린 같은 글꼴과 섞이지 않게 앱 안에서만 쓰는 이름 */
  family: string
  /** public/fonts의 파일과 그 굵기. 그리는 굵기(500~800)에는 CSS 글꼴 맞춤 규칙대로 가장 가까운 파일이 쓰인다 */
  faces: readonly { file: string; weight: number }[]
}

/** 일정표 — 나눔스퀘어라운드 R·B·EB: 500 → R, 600·700 → B, 800 → EB */
export const STAFF_CARD_FONT: CardFont = {
  family: 'PORR NanumSquareRound',
  faces: [
    { file: 'NanumSquareRoundR.woff2', weight: 400 },
    { file: 'NanumSquareRoundB.woff2', weight: 700 },
    { file: 'NanumSquareRoundEB.woff2', weight: 800 },
  ],
}

/** 연간 결산 — 마루 부리 Regular·SemiBold·Bold: 500 → Regular, 600 → SemiBold, 700·800 → Bold */
export const YEAR_CARD_FONT: CardFont = {
  family: 'PORR MaruBuri',
  faces: [
    { file: 'MaruBuri-Regular.woff2', weight: 400 },
    { file: 'MaruBuri-SemiBold.woff2', weight: 600 },
    { file: 'MaruBuri-Bold.woff2', weight: 700 },
  ],
}

/** 글꼴 파일 주소 — public/fonts */
export const CARD_FONT_DIR = '/fonts/'

/** 이보다 오래 걸리면 시스템 글꼴로 그린다 (그동안 대화상자는 그리는 중) */
export const CARD_FONT_TIMEOUT_MS = 8000

/** 캔버스 font에 넣는 글꼴 목록 — 고른 글꼴, 그다음 시스템 글꼴 */
export function cardFontFamily(font: CardFont): string {
  return `"${font.family}", ${SYSTEM_CARD_FONT}`
}

/** 글꼴 파일 하나를 받아 쓸 수 있게 등록한다 */
export type LoadFace = (family: string, url: string, weight: number) => Promise<unknown>

/** 브라우저 — FontFace로 받아 document.fonts에 넣는다 (캔버스는 document.fonts의 글꼴로 그린다) */
const loadFaceInBrowser: LoadFace = async (family, url, weight) => {
  const face = await new FontFace(family, `url("${url}") format("woff2")`, { weight: String(weight) }).load()
  document.fonts.add(face)
}

/** 받는 중이거나 받은 글꼴 — 대화상자를 다시 열면 이것을 쓴다. 못 받았으면 지워서 다음에 다시 받는다 */
const jobs = new Map<string, Promise<void>>()

function fetchFaces(font: CardFont, loadFace: LoadFace): Promise<void> {
  const known = jobs.get(font.family)
  if (known) return known
  const job = Promise.all(font.faces.map(f => loadFace(font.family, CARD_FONT_DIR + f.file, f.weight))).then(() => undefined)
  jobs.set(font.family, job)
  job.catch(() => {
    if (jobs.get(font.family) === job) jobs.delete(font.family)
  })
  return job
}

/**
 * 고른 글꼴을 받고, 그릴 글꼴 목록을 돌려준다 — 다 받으면 cardFontFamily(font),
 * 하나라도 못 받았거나 timeoutMs가 지나면 SYSTEM_CARD_FONT (굵기마다 다른 글꼴이 섞이지 않게).
 */
export async function loadCardFont(
  font: CardFont,
  { loadFace = loadFaceInBrowser, timeoutMs = CARD_FONT_TIMEOUT_MS }: { loadFace?: LoadFace; timeoutMs?: number } = {},
): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<false>(resolve => {
    timer = setTimeout(() => resolve(false), timeoutMs)
  })
  try {
    const loaded = await Promise.race([fetchFaces(font, loadFace).then(() => true as const), late])
    return loaded ? cardFontFamily(font) : SYSTEM_CARD_FONT
  } catch {
    return SYSTEM_CARD_FONT
  } finally {
    clearTimeout(timer)
  }
}
