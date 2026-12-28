/**
 * 연간 결산 이미지 — '재미로 보는 통계 › 연간 결산'의 '결산 공유'가 그려서 공유하거나 저장한다.
 * 일정표 공유 이미지(staffCard.ts)와 같은 배경·색이고, 글꼴은 마루 부리 (lib/cardFonts.ts — 2026-12-28 사용자가 고름).
 * 캔버스 2D만 쓴다 (서버에 묻지 않는다). 1080 × 1350 (4:5).
 */
import { YEAR_CARD_FONT, cardFontFamily, loadCardFont } from './cardFonts'
import { ROLE_FIELDS, ROLE_META } from './monthRoster'
import { fitText, roundRectPath, setFont, type CanvasLike } from './staffCard'
import { RANK_MEDALS, type RoleTop } from './staffStats'
import type { YearReview } from './yearReview'

export interface YearCardInput {
  review: YearReview
  /** 교회 이름 — 비어 있으면 줄을 비운다 */
  church: string
}

const WIDTH = 1080
const HEIGHT = 1350
const PAD = 48
const INNER = WIDTH - PAD * 2
/** 연간 결산 글꼴 목록 — 마루 부리, 그다음 기기 시스템 글꼴 */
const YEAR_CARD_FAMILY = cardFontFamily(YEAR_CARD_FONT)

const COLOR = {
  ink: '#18181b', // neutral-900
  sub: '#71717a', // neutral-500
  faint: '#a1a1aa', // neutral-400
  brand: '#396da1', // primary-600
  bgTop: '#e5eff6', // primary-100
  bgBottom: '#f3f8fc', // primary-50
  plainRank: { bg: '#f4f4f5', text: '#71717a' },
}

type Ctx = CanvasRenderingContext2D

/** 그림자 진 흰 카드 */
function card(ctx: Ctx, x: number, y: number, w: number, h: number, r = 36) {
  ctx.save()
  ctx.shadowColor = 'rgba(48, 88, 132, 0.14)'
  ctx.shadowBlur = 32
  ctx.shadowOffsetY = 10
  ctx.fillStyle = '#ffffff'
  roundRectPath(ctx, x, y, w, h, r)
  ctx.fill()
  ctx.restore()
}

function namesText(top: RoleTop): string {
  if (top.names.length === 1) return top.names[0]
  if (top.names.length === 2) return `${top.names[0]} · ${top.names[1]}`
  return `${top.names[0]} 외 ${top.names.length - 1}명`
}

export function drawYearCard(ctx: Ctx, input: YearCardInput, family: string = YEAR_CARD_FAMILY): void {
  const { review } = input

  // 배경 — 일정표 이미지와 같은 하늘색, 오른쪽 위 연보라 번짐
  const bg = ctx.createLinearGradient(0, 0, 0, HEIGHT)
  bg.addColorStop(0, COLOR.bgTop)
  bg.addColorStop(1, COLOR.bgBottom)
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  const glow = ctx.createRadialGradient(WIDTH - 140, 40, 0, WIDTH - 140, 40, 460)
  glow.addColorStop(0, 'rgba(214, 205, 251, 0.85)')
  glow.addColorStop(1, 'rgba(214, 205, 251, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, WIDTH, HEIGHT) // 번짐이 끝나는 곳에 선이 생기지 않게 캔버스 전체에

  // 제목 — 아래 설명 줄은 두지 않는다 (2026-12-28 사용자가 정함). 자리는 일정표 이미지와 같다
  const textLeft = PAD + 24
  const textMax = INNER - 48
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  if (input.church) {
    ctx.fillStyle = COLOR.brand
    ctx.fillText(fitText(ctx, input.church, textMax, 700, 34, 24, family), textLeft, 122)
  }
  ctx.fillStyle = COLOR.ink
  ctx.fillText(fitText(ctx, `${review.year}년 찬양 결산`, textMax, 800, 84, 56, family), textLeft, 216)

  // 숫자 세 칸
  const tiles: [number, string, string][] = [
    [review.recordWeeks, '주', '예배 기록'],
    [review.songCount, '곡', '부른 곡'],
    [review.peopleCount, '명', '섬긴 사람'],
  ]
  const gap = 24
  const tileW = (INNER - gap * 2) / 3
  tiles.forEach(([value, unit, label], i) => {
    const x = PAD + i * (tileW + gap)
    card(ctx, x, 300, tileW, 196, 32)
    const cx = x + tileW / 2
    setFont(ctx, 800, 84, family)
    const numW = ctx.measureText(String(value)).width
    setFont(ctx, 700, 38, family)
    const unitW = ctx.measureText(unit).width
    const startX = cx - (numW + 6 + unitW) / 2
    ctx.textAlign = 'left'
    ctx.fillStyle = COLOR.ink
    setFont(ctx, 800, 84, family)
    ctx.fillText(String(value), startX, 404)
    ctx.fillStyle = COLOR.sub
    setFont(ctx, 700, 38, family)
    ctx.fillText(unit, startX + numW + 6, 404)
    ctx.textAlign = 'center'
    setFont(ctx, 600, 30, family)
    ctx.fillText(label, cx, 458)
  })

  // 가장 많이 부른 곡
  const songsTop = 536
  const songsH = 378
  card(ctx, PAD, songsTop, INNER, songsH)
  ctx.textAlign = 'left'
  ctx.fillStyle = COLOR.ink
  setFont(ctx, 700, 36, family)
  ctx.fillText('가장 많이 부른 곡', PAD + 40, songsTop + 66)
  if (review.topSongs.length === 0) {
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = COLOR.faint
    setFont(ctx, 500, 34, family)
    ctx.fillText('셋리스트 기록이 없어요', WIDTH / 2, songsTop + songsH / 2 + 30)
  } else {
    review.topSongs.forEach((song, i) => {
      const cy = songsTop + 136 + i * 82
      const medal = song.rank <= 3 ? RANK_MEDALS[song.rank - 1] : COLOR.plainRank
      ctx.fillStyle = medal.bg
      ctx.beginPath()
      ctx.arc(PAD + 68, cy, 28, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = medal.text
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      setFont(ctx, 700, 30, family)
      ctx.fillText(String(song.rank), PAD + 68, cy + 1)

      ctx.textAlign = 'right'
      ctx.fillStyle = COLOR.ink
      setFont(ctx, 700, 40, family)
      const countText = `${song.count}번`
      const countW = ctx.measureText(countText).width
      ctx.fillText(countText, WIDTH - PAD - 40, cy + 1)

      ctx.textAlign = 'left'
      const titleX = PAD + 124
      ctx.fillText(fitText(ctx, song.title, WIDTH - PAD - 40 - countW - 32 - titleX, 500, 42, 28, family), titleX, cy + 1)
    })
    if (review.moreTied > 0) {
      ctx.textAlign = 'left'
      ctx.textBaseline = 'alphabetic'
      ctx.fillStyle = COLOR.faint
      setFont(ctx, 500, 26, family)
      const third = review.topSongs[review.topSongs.length - 1]
      ctx.fillText(`같은 ${third.count}번 ${review.moreTied}곡 더`, PAD + 124, songsTop + songsH - 26)
    }
  }

  // 역할마다 가장 많이 섬긴 사람
  const peopleTop = 950
  const peopleH = 290
  card(ctx, PAD, peopleTop, INNER, peopleH)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = COLOR.ink
  setFont(ctx, 700, 36, family)
  ctx.fillText('가장 많이 섬긴 사람', PAD + 40, peopleTop + 66)
  const colW = INNER / 3
  ROLE_FIELDS.forEach((field, i) => {
    const cx = PAD + colW * i + colW / 2
    const { label, chipBg, chipText } = ROLE_META[field]
    setFont(ctx, 600, 30, family)
    const chipW = ctx.measureText(label).width + 44
    ctx.fillStyle = chipBg
    roundRectPath(ctx, cx - chipW / 2, peopleTop + 100, chipW, 50, 14)
    ctx.fill()
    ctx.fillStyle = chipText
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, cx, peopleTop + 126)

    const top = review.roleTops[field]
    if (!top) {
      ctx.fillStyle = COLOR.faint
      setFont(ctx, 500, 34, family)
      ctx.fillText('기록 없음', cx, peopleTop + 196)
      return
    }
    ctx.fillStyle = COLOR.ink
    ctx.fillText(fitText(ctx, namesText(top), colW - 32, 600, 44, 28, family), cx, peopleTop + 194)
    ctx.fillStyle = COLOR.sub
    setFont(ctx, 500, 30, family)
    ctx.fillText(`${top.count}번`, cx, peopleTop + 246)
  })

  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = COLOR.faint
  setFont(ctx, 700, 26, family)
  ctx.fillText('PO,RR · sccatempo.app', WIDTH / 2, HEIGHT - 48)
}

export function renderYearCard<T extends CanvasLike>(
  input: YearCardInput,
  createCanvas: (width: number, height: number) => T,
  family: string = YEAR_CARD_FAMILY,
): T {
  const canvas = createCanvas(WIDTH, HEIGHT)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('이 브라우저에서는 이미지를 그릴 수 없어요')
  drawYearCard(ctx, input, family)
  return canvas
}

/** 브라우저에서 PNG로 — 글꼴을 다 받은 뒤 그린다 (못 받으면 시스템 글꼴) */
export async function yearCardBlob(input: YearCardInput): Promise<Blob> {
  const family = await loadCardFont(YEAR_CARD_FONT)
  const canvas = renderYearCard(input, (width, height) => {
    const c = document.createElement('canvas')
    c.width = width
    c.height = height
    return c
  }, family)
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('이미지를 만들지 못했어요'))), 'image/png')
  })
}
