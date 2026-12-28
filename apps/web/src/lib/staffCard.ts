/**
 * 한 달 예배 담당표 이미지 — 캘린더의 '담당표 공유'가 그려서 공유하거나 저장한다.
 * 토요일마다 한 줄, 리더·반주·지원(열 머리의 색 라벨)을 큰 글씨로. 캔버스 2D만 쓰고 서버에 묻지 않는다.
 * 제목은 '♪ 27/01 일정표'(두 자리 연도/월, 아래 설명 줄 없음), 날짜 칸은 날짜만,
 * 맨 아래는 'Schedule of January'처럼 그달 영어 이름 (2026-12-28 사용자가 정함).
 * 글꼴은 나눔스퀘어라운드 (lib/cardFonts.ts — 공유 대화상자를 열 때 받고, 못 받으면 기기 시스템 글꼴. 2026-12-28 사용자가 고름).
 */
import { STAFF_CARD_FONT, cardFontFamily, loadCardFont } from './cardFonts'
import { ROLE_FIELDS, ROLE_META, isEventOnly, marksUndecided, type RoleField, type RosterWeek } from './monthRoster'

export interface StaffCardWeek {
  /** 1–12 */
  month: number
  day: number
  roles: Record<RoleField, string>
  event: string
}

export interface StaffCardInput {
  year: number
  /** 1–12 */
  month: number
  /** 교회 이름 — 비어 있으면 줄을 비운다 */
  church: string
  weeks: StaffCardWeek[]
}

/** 일정표 글꼴 목록 — 나눔스퀘어라운드, 그다음 기기 시스템 글꼴 */
const STAFF_CARD_FAMILY = cardFontFamily(STAFF_CARD_FONT)

const WIDTH = 1080
const TABLE_X = 48
const TABLE_W = WIDTH - TABLE_X * 2
const DATE_W = 216
const ROLE_W = (TABLE_W - DATE_W) / 3
/** 제목 영역 — 표가 이 높이에서 시작한다 (교회 이름 + 제목 한 줄) */
const HEADER_H = 288
const HEAD_ROW_H = 92
/** 이름이 한 줄인 토요일 줄의 높이 */
const ROW_H = 140
/** 한 칸에 여러 명이면 한 줄에 한 명 — 늘어나는 줄 간격 */
const NAME_LINE_H = 52
const EVENT_H = 62
const TABLE_PAD_BOTTOM = 12
const FOOTER_H = 116
/** 맨 아래 'Schedule of January' — 그달 영어 이름 */
const MONTH_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

const COLOR = {
  ink: '#18181b', // neutral-900
  sub: '#71717a', // neutral-500
  faint: '#a1a1aa', // neutral-400
  line: '#e9eef3',
  brand: '#396da1', // primary-600
  bgTop: '#e5eff6', // primary-100
  bgBottom: '#f3f8fc', // primary-50
  headBand: '#f6f9fc',
  eventBg: '#fffbeb',
  eventLine: '#fde68a',
  eventText: '#b45309',
}

type Ctx = CanvasRenderingContext2D

/** 한 칸에 여러 명 — 쉼표·빗금·가운뎃점 등으로 나눈다 (띄어쓰기는 '김하늘 집사'처럼 한 사람일 수 있어 나누지 않는다) */
export function splitNames(value: string): string[] {
  return value.split(/\s*[,，、/·&+]\s*/).map(s => s.trim()).filter(Boolean)
}

function nameLines(week: StaffCardWeek): number {
  return Math.max(1, ...ROLE_FIELDS.map(f => splitNames(week.roles[f]).length))
}

function namesHeight(week: StaffCardWeek): number {
  return ROW_H + (nameLines(week) - 1) * NAME_LINE_H
}

/** 이벤트는 이름 아래 한 줄 더 — 담당자가 없는 이벤트 주는 이름 자리에 놓아서 줄이 늘지 않는다 */
function rowHeight(week: StaffCardWeek): number {
  return namesHeight(week) + (week.event && !isEventOnly(week) ? EVENT_H : 0)
}

export function staffCardSize(input: StaffCardInput): { width: number; height: number } {
  const rows = input.weeks.reduce((sum, w) => sum + rowHeight(w), 0)
  return { width: WIDTH, height: HEADER_H + HEAD_ROW_H + rows + TABLE_PAD_BOTTOM + FOOTER_H }
}

export function staffCardInput(weeks: RosterWeek[], year: number, month: number, church: string): StaffCardInput {
  return {
    year,
    month,
    church: church.trim(),
    weeks: weeks.map(w => ({ month: w.month, day: w.day, roles: w.roles, event: w.event })),
  }
}

/** 이미지 제목 — 2027년 1월이면 '♪ 27/01 일정표' (사용자가 쓴 그대로) */
export function staffCardTitle(year: number, month: number): string {
  const yy = String(year % 100).padStart(2, '0')
  const mm = String(month).padStart(2, '0')
  return `♪ ${yy}/${mm} 일정표`
}

export function setFont(ctx: Ctx, weight: number, size: number, family: string) {
  ctx.font = `${weight} ${size}px ${family}`
}

/** 너비에 맞을 때까지 글자를 줄이고, 가장 작게 해도 넘치면 말줄임 — 고른 크기로 ctx.font를 맞춰 둔다 */
export function fitText(ctx: Ctx, text: string, maxWidth: number, weight: number, size: number, minSize: number, family: string): string {
  let s = size
  setFont(ctx, weight, s, family)
  while (ctx.measureText(text).width > maxWidth && s > minSize) {
    s -= 2
    setFont(ctx, weight, s, family)
  }
  if (ctx.measureText(text).width <= maxWidth) return text
  let cut = text
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1)
  return `${cut}…`
}

/** 둥근 사각형 경로 — ctx.roundRect가 없는 예전 iOS도 그리게 arcTo로 */
export function roundRectPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function roleCenter(index: number): number {
  return TABLE_X + DATE_W + ROLE_W * index + ROLE_W / 2
}

/** 이벤트 알약 — 역할 세 칸 너비, 글자는 가운데 */
function drawEventPill(ctx: Ctx, event: string, top: number, h: number, size: number, family: string) {
  const x = TABLE_X + DATE_W + 12
  const w = TABLE_X + TABLE_W - 36 - x
  ctx.fillStyle = COLOR.eventBg
  roundRectPath(ctx, x, top, w, h, h / 2)
  ctx.fill()
  ctx.strokeStyle = COLOR.eventLine
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.fillStyle = COLOR.eventText
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(fitText(ctx, `★ ${event}`, w - 48, 600, size, size - 6, family), x + w / 2, top + h / 2 + 1)
}

export function drawStaffCard(ctx: Ctx, input: StaffCardInput, family: string = STAFF_CARD_FAMILY): void {
  const { width, height } = staffCardSize(input)

  // 배경 — 옅은 하늘색, 오른쪽 위에 첫 화면과 같은 연보라 번짐
  const bg = ctx.createLinearGradient(0, 0, 0, height)
  bg.addColorStop(0, COLOR.bgTop)
  bg.addColorStop(1, COLOR.bgBottom)
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, width, height)
  const glow = ctx.createRadialGradient(width - 140, 40, 0, width - 140, 40, 460)
  glow.addColorStop(0, 'rgba(214, 205, 251, 0.85)')
  glow.addColorStop(1, 'rgba(214, 205, 251, 0)')
  ctx.fillStyle = glow
  // 번짐은 캔버스 전체에 — 제목 영역에서 자르면 표 오른쪽 여백에 경계가 보인다
  ctx.fillRect(0, 0, width, height)

  // 제목
  const textLeft = TABLE_X + 24
  const textMax = TABLE_W - 48
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  if (input.church) {
    ctx.fillStyle = COLOR.brand
    ctx.fillText(fitText(ctx, input.church, textMax, 700, 34, 24, family), textLeft, 122)
  }
  ctx.fillStyle = COLOR.ink
  ctx.fillText(fitText(ctx, staffCardTitle(input.year, input.month), textMax, 800, 84, 56, family), textLeft, 216)

  // 표 — 그림자 진 흰 카드
  const tableTop = HEADER_H
  const tableH = height - HEADER_H - FOOTER_H
  ctx.save()
  ctx.shadowColor = 'rgba(48, 88, 132, 0.16)'
  ctx.shadowBlur = 44
  ctx.shadowOffsetY = 14
  ctx.fillStyle = '#ffffff'
  roundRectPath(ctx, TABLE_X, tableTop, TABLE_W, tableH, 40)
  ctx.fill()
  ctx.restore()

  // 열 이름 — 역할마다 화면과 같은 색 라벨
  ctx.save()
  roundRectPath(ctx, TABLE_X, tableTop, TABLE_W, tableH, 40)
  ctx.clip()
  ctx.fillStyle = COLOR.headBand
  ctx.fillRect(TABLE_X, tableTop, TABLE_W, HEAD_ROW_H)
  ctx.restore()
  const headMid = tableTop + HEAD_ROW_H / 2
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  setFont(ctx, 600, 28, family)
  ctx.fillStyle = COLOR.sub
  ctx.fillText('날짜', TABLE_X + 40, headMid)
  ctx.textAlign = 'center'
  ROLE_FIELDS.forEach((field, i) => {
    const { label, chipBg, chipText } = ROLE_META[field]
    const chipW = ctx.measureText(label).width + 44
    const chipH = 50
    ctx.fillStyle = chipBg
    roundRectPath(ctx, roleCenter(i) - chipW / 2, headMid - chipH / 2, chipW, chipH, 14)
    ctx.fill()
    ctx.fillStyle = chipText
    ctx.fillText(label, roleCenter(i), headMid + 1)
  })
  ctx.fillStyle = COLOR.line
  ctx.fillRect(TABLE_X, tableTop + HEAD_ROW_H - 2, TABLE_W, 2)

  // 토요일마다 한 줄
  let rowTop = tableTop + HEAD_ROW_H
  input.weeks.forEach((week, wi) => {
    const namesH = namesHeight(week)

    // 날짜만 (몇째 주는 적지 않는다) — 첫 이름 줄과 같은 높이
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = COLOR.ink
    setFont(ctx, 700, 50, family)
    ctx.fillText(`${week.month}/${week.day}`, TABLE_X + 40, rowTop + ROW_H / 2)

    if (isEventOnly(week)) {
      // 담당자가 없는 이벤트 주 — 이름 자리에 이벤트를 크게
      drawEventPill(ctx, week.event, rowTop + namesH / 2 - 34, 68, 34, family)
    } else {
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ROLE_FIELDS.forEach((field, i) => {
        const cx = roleCenter(i)
        const names = splitNames(week.roles[field])
        if (!names.length) {
          // 이벤트 주는 빈 칸을 그냥 둔다
          if (marksUndecided(week)) {
            ctx.fillStyle = COLOR.faint
            setFont(ctx, 500, 34, family)
            ctx.fillText('미정', cx, rowTop + namesH / 2)
          }
          return
        }
        const firstY = rowTop + namesH / 2 - ((names.length - 1) * NAME_LINE_H) / 2
        ctx.fillStyle = COLOR.ink
        names.forEach((name, li) => {
          ctx.fillText(fitText(ctx, name, ROLE_W - 28, 500, 42, 28, family), cx, firstY + li * NAME_LINE_H)
        })
      })
      if (week.event) drawEventPill(ctx, week.event, rowTop + namesH - 10, 50, 27, family)
    }

    const h = rowHeight(week)
    if (wi < input.weeks.length - 1) {
      ctx.fillStyle = COLOR.line
      ctx.fillRect(TABLE_X + 32, rowTop + h - 1, TABLE_W - 64, 2)
    }
    rowTop += h
  })

  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = COLOR.faint
  setFont(ctx, 700, 26, family)
  ctx.fillText(`Schedule of ${MONTH_EN[input.month - 1] ?? ''}`, width / 2, height - 48)
}

/** 캔버스 — 브라우저의 HTMLCanvasElement, 확인용으로는 node 캔버스 */
export interface CanvasLike {
  width: number
  height: number
  getContext(contextId: '2d'): CanvasRenderingContext2D | null
}

export function renderStaffCard<T extends CanvasLike>(
  input: StaffCardInput,
  createCanvas: (width: number, height: number) => T,
  family: string = STAFF_CARD_FAMILY,
): T {
  const { width, height } = staffCardSize(input)
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('이 브라우저에서는 이미지를 그릴 수 없어요')
  drawStaffCard(ctx, input, family)
  return canvas
}

/** 브라우저에서 PNG로 — 글꼴을 다 받은 뒤 그린다 (못 받으면 시스템 글꼴) */
export async function staffCardBlob(input: StaffCardInput): Promise<Blob> {
  const family = await loadCardFont(STAFF_CARD_FONT)
  const canvas = renderStaffCard(input, (width, height) => {
    const c = document.createElement('canvas')
    c.width = width
    c.height = height
    return c
  }, family)
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('이미지를 만들지 못했어요'))), 'image/png')
  })
}
