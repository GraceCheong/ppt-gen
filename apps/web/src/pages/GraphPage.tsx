import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import ForceGraph2D from 'react-force-graph-2d'
import { fetchGraph, type GraphNode, type GraphEdge } from '../api/graph'
import { useGraphLayout } from '../hooks/useGraphLayout'
import type { LayoutForces, LayoutLink, LayoutNode } from '../lib/graphLayout'
import { TIPS } from '../constants/tooltips'
import { GitFork, X, AlertCircle, Loader2 } from 'lucide-react'

// ── 타입 ─────────────────────────────────────────────────────────────────────

// force-graph(d3 forceLink)는 넘겨받은 link 객체의 source/target 문자열을 노드 객체로 덮어쓴다.
// 그래서 link 끝점은 항상 endpointId()/linkId()로 읽는다.
type ResolvedLink = Omit<GraphEdge, 'source' | 'target'> & {
  source: GraphNode | string
  target: GraphNode | string
}

type PositionedNode = GraphNode & { x?: number; y?: number }

function endpointId(end: GraphNode | string): string {
  return typeof end === 'object' ? end.id : end
}

function linkId(link: ResolvedLink): [string, string] {
  return [endpointId(link.source), endpointId(link.target)]
}

// ── 상수 ─────────────────────────────────────────────────────────────────────

// 노드 반지름(그래프 좌표) — 사용 횟수를 min-max 정규화한 값의 제곱근에 비례 (면적 ∝ 사용 횟수)
const NODE_R_MIN          = 9    // 가장 적게 쓰인 곡
const NODE_R_MAX          = 28   // 가장 많이 쓰인 곡
const NODE_HOVER_BONUS    = 2    // hover/선택 시 반지름 추가량
const NODE_HIT_PAD        = 5    // 포인터 히트 영역 여유
const NODE_RING_PX        = 1.5  // 노드 흰 테두리 (화면 px)
const NODE_RING_ACTIVE_PX = 2.5  // hover/선택 노드 테두리 (화면 px)

// 레이블 — 화면 px 기준이라 줌과 무관하게 같은 크기. 겹치면 사용 횟수가 적은 곡부터 생략
const LABEL_MAX_CHARS     = 15   // 레이블 최대 글자 수
const LABEL_FONT_PX       = 10   // 기본 글자 크기 (이전 11)
const LABEL_FONT_BOOST_PX = 1.5  // 가장 많이 쓰인 곡의 추가 글자 크기
const LABEL_BOX_PAD_PX    = 2    // 레이블끼리 최소 간격
const LABEL_HALO_PX       = 3    // 레이블 흰 외곽선 두께

// 레이아웃 — 선이 교차하지 않도록 미리 계산한 고정 배치 (lib/graphLayout.ts). 간격을 정하는 힘은 이전 실시간 레이아웃과 같다
const CHARGE_STRENGTH      = -20   // ManyBody 반발력 (이전 -18)
const CHARGE_DISTANCE_MAX  = 260   // 이보다 먼 노드끼리는 밀어내지 않음
const LINK_GAP             = 26    // 링크 길이 = 두 노드 반지름 합 + LINK_GAP / √(공동 수록 횟수)
const COLLISION_PAD        = 7     // 노드 사이 최소 여백 → 링크가 보이도록
const CENTER_STRENGTH      = 0.05  // 중심으로 당기는 힘 (forceX/forceY)
const CENTER_HUB_BONUS     = 0.12  // 많이 쓰인 곡일수록 중심 쪽으로 더 당김
const LAYOUT_FORCES: LayoutForces = {
  chargeStrength: CHARGE_STRENGTH,
  chargeDistanceMax: CHARGE_DISTANCE_MAX,
  collisionPad: COLLISION_PAD,
}
const PORTRAIT_RATIO = 1.1 // 화면이 이만큼 세로로 길면 배치를 90° 돌려 세로로 길게

// 화면 맞춤
const ZOOM_DURATION = 400  // 화면 맞춤 애니메이션 (ms)
const ZOOM_PADDING  = 48   // 화면 맞춤 여백 (px)
const FIT_MAX_ZOOM  = 2    // 곡이 적을 때 과도하게 확대되지 않도록
const CANVAS_MIN_H  = 400  // 캔버스 최소 높이 (px)

// 링크 — 너비는 화면 px, 굵기·진하기는 √(공동 수록 횟수 - 1)에 비례
const LINK_W_BASE      = 0.8
const LINK_W_SCALE     = 0.7
const LINK_W_MAX       = 4

const LINK_ALPHA_BASE  = 0.16 // 기본 링크 투명도 하한
const LINK_ALPHA_SCALE = 0.07 // 기본 링크 투명도 배율
const LINK_ALPHA_MAX   = 0.55 // 기본 링크 투명도 상한
const LINK_SEL_BASE    = 0.35 // 선택 강조 링크 투명도 하한
const LINK_SEL_SCALE   = 0.12 // 선택 강조 링크 투명도 배율
const LINK_SEL_MAX     = 0.9  // 선택 강조 링크 투명도 상한
const LINK_DIM_ALPHA   = 0.06 // 딤 처리 링크 투명도

const SELECTED_LINKS_LIMIT = 6  // 상세 카드에 표시할 연결 곡 최대 수

// ── 색상 — 최근에 쓴 곡일수록 붉고, 오래 전에 쓴 곡일수록 파랗다 ─────────────
// 앱 팔레트(index.css @theme)의 색: primary-500 → primary-300 → warning-500 → danger-500

const RECENCY_STOPS = [
  [0x47, 0x85, 0xb9], // primary-500 — 가장 오래 전
  [0xa3, 0xc6, 0xe1], // primary-300
  [0xf5, 0x9e, 0x0b], // warning-500
  [0xef, 0x44, 0x44], // danger-500 — 가장 최근
] as const

const RECENCY_GRADIENT = `linear-gradient(to right, ${RECENCY_STOPS.map(c => `rgb(${c.join(',')})`).join(', ')})`

/** 최근 사용 순위(0 = 가장 오래 전, 1 = 가장 최근) → 색 */
function recencyColor(t: number): string {
  t = Math.max(0, Math.min(1, t))
  const last = RECENCY_STOPS.length - 1
  const seg = Math.min(last - 1, Math.floor(t * last))
  const s = t * last - seg
  const from = RECENCY_STOPS[seg]
  const to = RECENCY_STOPS[seg + 1]
  const c = (i: number) => Math.round(from[i] + (to[i] - from[i]) * s)
  return `rgb(${c(0)},${c(1)},${c(2)})`
}

// ── 순수 유틸 — 컴포넌트 외부에 정의 ─────────────────────────────────────────

/** 사용 횟수 → 0..1 (현재 화면에 있는 곡들 기준 min-max) */
function weightNorm(weight: number, minW: number, maxW: number): number {
  if (maxW === minW) return 0.5
  return Math.max(0, Math.min(1, (weight - minW) / (maxW - minW)))
}

function nodeRadius(t: number): number {
  return NODE_R_MIN + (NODE_R_MAX - NODE_R_MIN) * Math.sqrt(t)
}

function linkStrength(weight: number): number {
  return Math.sqrt(Math.max(0, weight - 1))
}

function truncateLabel(id: string): string {
  return id.length > LABEL_MAX_CHARS ? id.slice(0, LABEL_MAX_CHARS - 1) + '…' : id
}

// ── 필터 ─────────────────────────────────────────────────────────────────────

function filterGraph(nodes: GraphNode[], edges: GraphEdge[], minEdge: number) {
  // force-graph가 link 객체를 직접 고치므로, 쿼리 캐시의 원본 edge 대신 문자열 id를 가진 사본을 넘긴다.
  // (원본을 넘기면 첫 렌더 뒤 source/target이 객체로 바뀌어 필터 변경 시 곡이 모두 사라졌다)
  const links: GraphEdge[] = []
  const connected = new Set<string>()
  for (const e of edges) {
    if (e.weight < minEdge) continue
    const [source, target] = linkId(e as ResolvedLink)
    links.push({ source, target, weight: e.weight })
    connected.add(source)
    connected.add(target)
  }
  return {
    nodes: nodes.filter(n => connected.has(n.id)),
    links,
  }
}

// ── 캔버스 컴포넌트 ───────────────────────────────────────────────────────────

function GraphCanvas({ nodes, links }: { nodes: GraphNode[]; links: GraphEdge[] }) {
  const containerRef = useRef<HTMLDivElement>(null)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const graphRef = useRef<any>(null)
  const fitDone = useRef(false)

  const [dim, setDim] = useState<{ w: number; h: number } | null>(null)
  const [hovered, setHovered] = useState<GraphNode | null>(null)
  const [selected, setSelected] = useState<GraphNode | null>(null)

  // 컨테이너 크기 관찰
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const obs = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width > 0) setDim({ w: width, h: Math.max(CANVAS_MIN_H, height) })
    })
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  // min/max weight → 색상·크기 스케일 계산
  const { minW, maxW } = useMemo(() => {
    if (!nodes.length) return { minW: 0, maxW: 1 }
    let min = Infinity, max = -Infinity
    for (const n of nodes) {
      if (n.weight < min) min = n.weight
      if (n.weight > max) max = n.weight
    }
    return { minW: min, maxW: max }
  }, [nodes])

  const norm = useCallback((weight: number) => weightNorm(weight, minW, maxW), [minW, maxW])
  const radius = useCallback((weight: number) => nodeRadius(norm(weight)), [norm])

  // 고정 레이아웃 입력 — 원 크기·중심으로 당기는 힘·선 길이는 이전 실시간 레이아웃과 같은 규칙
  const layoutNodes = useMemo<LayoutNode[]>(
    () => nodes.map(n => ({ id: n.id, r: radius(n.weight), pull: CENTER_STRENGTH + CENTER_HUB_BONUS * norm(n.weight) })),
    [nodes, radius, norm],
  )
  const layoutLinks = useMemo<LayoutLink[]>(() => {
    const weightOf = new Map(nodes.map(n => [n.id, n.weight]))
    return links.map(l => {
      const [source, target] = linkId(l as ResolvedLink)
      const length = radius(weightOf.get(source) ?? minW) + radius(weightOf.get(target) ?? minW)
        + LINK_GAP / Math.sqrt(Math.max(1, l.weight))
      return { source, target, length }
    })
  }, [nodes, links, radius, minW])
  const layout = useGraphLayout(layoutNodes, layoutLinks, LAYOUT_FORCES)
  const portrait = dim !== null && dim.h > dim.w * PORTRAIT_RATIO

  // 계산된 자리에 고정(fx/fy)한 그래프 데이터 — 끌어서 옮기거나 다시 시뮬레이션하지 않는다.
  // force-graph가 link의 source/target을 노드 객체로 바꾸므로 link도 매번 문자열 id 사본을 넘긴다.
  const graphData = useMemo(() => {
    if (!layout) return null
    const placed = nodes.map(n => {
      const p = layout.positions.get(n.id) ?? { x: 0, y: 0 }
      const [x, y] = portrait ? [-p.y, p.x] : [p.x, p.y]
      return { ...n, x, y, fx: x, fy: y }
    })
    const copies = links.map(l => {
      const [source, target] = linkId(l as ResolvedLink)
      return { source, target, weight: l.weight }
    })
    return { nodes: placed, links: copies }
  }, [layout, nodes, links, portrait])

  // 화면 맞춤 — 노드 반지름까지 포함한 영역 기준(nodeVal), 곡이 적을 때는 FIT_MAX_ZOOM까지만 확대
  const fitView = useCallback(() => {
    const g = graphRef.current
    if (!g || !dim) return
    const box = g.getGraphBbox()
    if (!box) return
    const [x0, x1] = box.x as [number, number]
    const [y0, y1] = box.y as [number, number]
    if (![x0, x1, y0, y1].every(Number.isFinite)) return // 아직 좌표 계산 전
    const k = Math.min(
      FIT_MAX_ZOOM,
      (dim.w - ZOOM_PADDING * 2) / Math.max(1, x1 - x0),
      (dim.h - ZOOM_PADDING * 2) / Math.max(1, y1 - y0),
    )
    g.centerAt((x0 + x1) / 2, (y0 + y1) / 2, ZOOM_DURATION)
    g.zoom(Math.max(0.05, k), ZOOM_DURATION)
  }, [dim])

  // 탭 복귀 등 dim 변경 시 그래프를 뷰포트에 맞춤
  useEffect(() => {
    fitDone.current = false
    fitView()
  }, [fitView])

  // 새 배치(필터 변경 등)는 그려진 뒤(onEngineStop) 화면에 맞춘다
  useEffect(() => {
    fitDone.current = false
  }, [graphData])

  // 선택된 노드의 이웃 집합 (딤 처리 기준)
  const neighborIds = useMemo<Set<string> | null>(() => {
    if (!selected) return null
    const ids = new Set<string>([selected.id])
    for (const l of links) {
      const [s, t] = linkId(l as ResolvedLink)
      if (s === selected.id) ids.add(t)
      if (t === selected.id) ids.add(s)
    }
    return ids
  }, [selected, links])

  // 선택 노드와 연결된 상위 N개 링크
  const selectedLinks = useMemo(() => {
    if (!selected) return []
    const out: { partner: string; weight: number }[] = []
    for (const l of links) {
      const [s, t] = linkId(l as ResolvedLink)
      if (s === selected.id) out.push({ partner: t, weight: l.weight })
      else if (t === selected.id) out.push({ partner: s, weight: l.weight })
    }
    return out.sort((a, b) => b.weight - a.weight).slice(0, SELECTED_LINKS_LIMIT)
  }, [selected, links])

  // 노드 캔버스 페인터
  const paintNode = useCallback((raw: object, ctx: CanvasRenderingContext2D, globalScale: number) => {
    const node = raw as GraphNode & { x: number; y: number }
    const dimmed = neighborIds !== null && !neighborIds.has(node.id)
    const isSel = selected?.id === node.id
    const isHov = hovered?.id === node.id
    const active = isSel || isHov

    ctx.beginPath()
    ctx.arc(node.x, node.y, radius(node.weight) + (active ? NODE_HOVER_BONUS : 0), 0, Math.PI * 2)
    ctx.fillStyle = dimmed ? 'rgba(200,200,215,0.3)' : recencyColor(node.recency ?? 0)
    ctx.fill()

    // 테두리 — 평소에는 흰색(노드가 가까이 붙어 있어도 경계가 보이도록), hover/선택은 진한 색 (채우기는 최근 사용 색 그대로)
    ctx.strokeStyle = dimmed ? 'rgba(255,255,255,0.5)' : active ? '#27272a' : '#fff'
    ctx.lineWidth = (active ? NODE_RING_ACTIVE_PX : NODE_RING_PX) / globalScale
    ctx.stroke()
  }, [neighborIds, selected?.id, hovered?.id, radius])

  const paintPointer = useCallback((raw: object, color: string, ctx: CanvasRenderingContext2D) => {
    const node = raw as GraphNode & { x: number; y: number }
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(node.x, node.y, radius(node.weight) + NODE_HIT_PAD, 0, Math.PI * 2)
    ctx.fill()
  }, [radius])

  // getGraphBbox(화면 맞춤)가 실제 노드 반지름을 쓰도록 nodeRelSize=1, nodeVal=r²
  const nodeVal = useCallback((raw: object) => radius((raw as GraphNode).weight) ** 2, [radius])

  // 레이블 우선순위 — 많이 쓰인 곡부터 (겹치는 자리는 뒤쪽 곡의 레이블을 생략). 좌표가 있는 배치된 노드를 쓴다
  const labelOrder = useMemo<PositionedNode[]>(
    () => (graphData ? [...graphData.nodes].sort((a, b) => b.weight - a.weight) : []),
    [graphData],
  )

  // 레이블 오버레이 (노드 중앙). 글자 크기는 화면 px 고정 → 확대할수록 생략되던 레이블이 드러난다
  const renderLabels = useCallback((ctx: CanvasRenderingContext2D, globalScale: number) => {
    const placed: [number, number, number, number][] = []
    const drawn = new Set<string>()
    const pad = LABEL_BOX_PAD_PX / globalScale

    const draw = (node: GraphNode, always: boolean) => {
      const n = node as PositionedNode
      if (n.x == null || n.y == null || drawn.has(n.id)) return
      const isSel = selected?.id === n.id
      const isHov = hovered?.id === n.id
      const dimmed = neighborIds !== null && !neighborIds.has(n.id)
      const fontPx = (LABEL_FONT_PX + LABEL_FONT_BOOST_PX * norm(n.weight)) / globalScale
      ctx.font = `${isSel || isHov ? 'bold ' : ''}${fontPx}px sans-serif`
      const label = truncateLabel(n.id)
      const halfW = ctx.measureText(label).width / 2
      const halfH = fontPx / 2
      const x = n.x
      const y = n.y
      const box: [number, number, number, number] = [x - halfW - pad, y - halfH - pad, x + halfW + pad, y + halfH + pad]
      if (!always && placed.some(p => box[0] < p[2] && box[2] > p[0] && box[1] < p[3] && box[3] > p[1])) return
      placed.push(box)
      drawn.add(n.id)
      ctx.strokeText(label, x, y)
      ctx.fillStyle = dimmed ? 'rgba(161,161,170,0.55)' : '#3f3f46'
      ctx.fillText(label, x, y)
    }

    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    ctx.lineWidth = LABEL_HALO_PX / globalScale
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'
    // 선택·hover 곡은 항상 → 선택 곡의 이웃 → 나머지 순으로, 자리가 있을 때만 표시
    for (const n of labelOrder) if (n.id === selected?.id || n.id === hovered?.id) draw(n, true)
    if (neighborIds) for (const n of labelOrder) if (neighborIds.has(n.id)) draw(n, false)
    for (const n of labelOrder) draw(n, false)
    ctx.restore()
  }, [labelOrder, neighborIds, selected?.id, hovered?.id, norm])

  return (
    <div ref={containerRef} className="relative flex-1 min-h-0 overflow-hidden bg-neutral-50/10">
      {dim && !graphData && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-xs text-neutral-400 gap-2">
          <Loader2 className="w-5 h-5 text-primary-500 animate-spin" />
          <span>선이 겹치지 않게 배치하는 중...</span>
        </div>
      )}
      {dim && graphData && (
        <ForceGraph2D
          ref={graphRef}
          width={dim.w}
          height={dim.h}
          graphData={graphData}
          nodeId="id"
          nodeRelSize={1}
          nodeVal={nodeVal}
          nodeCanvasObject={paintNode}
          nodeCanvasObjectMode={() => 'replace'}
          nodePointerAreaPaint={paintPointer}
          linkWidth={(l) => Math.min(LINK_W_MAX, LINK_W_BASE + linkStrength((l as GraphEdge).weight) * LINK_W_SCALE)}
          linkColor={(l) => {
            const link = l as ResolvedLink
            const w = linkStrength(link.weight)
            if (!neighborIds) return `rgba(129,140,248,${Math.min(LINK_ALPHA_MAX, LINK_ALPHA_BASE + w * LINK_ALPHA_SCALE)})`
            const [s, t] = linkId(link)
            return neighborIds.has(s) && neighborIds.has(t)
              ? `rgba(79,70,229,${Math.min(LINK_SEL_MAX, LINK_SEL_BASE + w * LINK_SEL_SCALE)})`
              : `rgba(200,200,220,${LINK_DIM_ALPHA})`
          }}
          linkDirectionalArrowLength={0}
          onNodeHover={(node) => setHovered(node as GraphNode | null)}
          onNodeClick={(node) => {
            const n = node as GraphNode
            setSelected(prev => prev?.id === n.id ? null : n)
          }}
          onBackgroundClick={() => setSelected(null)}
          onEngineStop={() => {
            if (!fitDone.current) {
              fitDone.current = true
              fitView()
            }
          }}
          enableNodeDrag={false}
          warmupTicks={0}
          cooldownTicks={0}
          backgroundColor="#ffffff"
          onRenderFramePost={renderLabels}
        />
      )}

      {/* 범례 — 색 = 최근 사용 순, 크기 = 사용 횟수 */}
      {nodes.length > 1 && (
        <div className="absolute top-4 right-4 flex flex-col items-center gap-1 bg-white/95 backdrop-blur-xs rounded-xl px-3.5 py-2 border border-neutral-200/60 shadow-md select-none">
          <div className="flex items-center gap-2.5">
            <span className="text-[10px] font-bold text-neutral-400">오래 전</span>
            <div className="w-20 h-1.5 rounded-full" style={{ background: RECENCY_GRADIENT }} />
            <span className="text-[10px] font-bold text-neutral-400">최근</span>
          </div>
          {minW !== maxW && (
            <span className="text-[9px] text-neutral-400">원 크기 = 사용 횟수 ({minW}~{maxW}회)</span>
          )}
        </div>
      )}

      {/* 호버 툴팁 — 선택 중일 때는 숨김 */}
      {hovered && !selected && (
        <div className="absolute top-4 left-4 bg-neutral-900 text-white rounded-xl shadow-lg px-3.5 py-2.5 text-xs pointer-events-none border border-neutral-800/80 animate-in fade-in duration-100 select-none">
          <p className="font-bold">{hovered.id}</p>
          <p className="text-[10px] text-neutral-400 mt-0.5">총 {hovered.weight}회 예배에 사용됨</p>
          {hovered.lastUsed.visible && hovered.lastUsed.dLabel && (
            <p className="text-[10px] text-neutral-400">{hovered.lastUsed.dLabel} 마지막 사용</p>
          )}
        </div>
      )}

      {/* 선택 상세 카드 */}
      {selected && (
        <div
          className="absolute bg-white/95 backdrop-blur-xs rounded-2xl shadow-xl px-4 py-4 text-xs border border-neutral-200/80 min-w-[200px] max-w-[240px] z-10 select-none flex flex-col gap-3"
          style={{ top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }}
        >
          <div className="flex items-center justify-between gap-3 pb-2 border-b border-neutral-100">
            <p className="font-bold text-primary-600 truncate">{selected.id}</p>
            <button
              onClick={() => setSelected(null)}
              title={TIPS.graph.nodeClose}
              className="text-neutral-400 hover:text-neutral-600 hover:bg-neutral-100 rounded-lg p-1 transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="text-[11px] leading-relaxed text-neutral-500 space-y-1">
            <p className="font-semibold text-neutral-700">
              총 <span className="text-primary-600 font-bold">{selected.weight}회</span> 사용
            </p>
            <p className="text-[10px]">
              {(neighborIds?.size ?? 1) - 1}개 찬양과 동시 수록
            </p>
            {selected.lastUsed.visible && selected.lastUsed.dLabel && (
              <p className="text-primary-500 font-bold mt-1 bg-primary-50 rounded px-2 py-0.5 border border-primary-100/30 text-[10px] inline-block">
                {selected.lastUsed.dLabel} 마지막 사용
              </p>
            )}
          </div>

          {selectedLinks.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-neutral-100">
              <p className="text-[9px] font-bold text-neutral-400 uppercase tracking-wider">주요 연결 곡 (공동 편성)</p>
              <div className="space-y-1 max-h-[120px] overflow-y-auto pr-1">
                {selectedLinks.map(({ partner, weight }) => (
                  <div key={partner} className="flex items-center justify-between gap-3 text-[11px] py-0.5">
                    <span className="text-neutral-600 truncate font-medium">{partner}</span>
                    <span className="text-primary-500 shrink-0 font-bold">×{weight}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── 페이지 ───────────────────────────────────────────────────────────────────

export function GraphPage() {
  const [minEdge, setMinEdge] = useState(1)

  const { data, isLoading, isFetching, isError } = useQuery({
    queryKey: ['graph'],
    queryFn: fetchGraph,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  })

  const { nodes, links } = useMemo(
    () => filterGraph(data?.nodes ?? [], data?.edges ?? [], minEdge),
    [data, minEdge],
  )

  return (
    <div className="flex flex-col h-full bg-white select-none">
      <div className="px-6 py-4 border-b border-neutral-200 flex flex-wrap items-center gap-4 bg-neutral-50/20">
        <div>
          <div className="flex items-center gap-1.5 text-sm font-bold text-neutral-800">
            <GitFork className="w-4 h-4 text-primary-500" />
            <span>찬양 콘티 그래프</span>
          </div>
          <p className="text-[10px] text-neutral-400 mt-0.5">
            같은 셋리스트에 함께 쓴 곡끼리 선으로 이어집니다. 최근에 쓴 곡일수록 붉은색, 오래 전에 쓴 곡일수록 파란색입니다. 휠로 확대하고 드래그로 이동하세요.
          </p>
        </div>

        <div className="ml-auto flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <label className="text-[11px] font-bold text-neutral-500">최소 공동 수록 횟수</label>
            <input
              type="number"
              min={1}
              max={20}
              value={minEdge}
              onChange={e => setMinEdge(Math.max(1, Number(e.target.value) || 1))}
              title={TIPS.graph.minEdge}
              className="w-14 border border-neutral-200 rounded-lg px-2 py-1 text-xs font-bold text-center outline-none bg-white hover:bg-neutral-50 focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all text-neutral-800"
            />
          </div>
          <span className="text-[10px] font-bold text-neutral-400 bg-neutral-100 border border-neutral-200/50 rounded-full px-2.5 py-0.5">
            {nodes.length}곡 구성 · {links.length}연결 관계
          </span>
        </div>
      </div>

      <div className="flex-1 flex flex-col min-h-0">
        {(isLoading || (isFetching && nodes.length === 0)) && (
          <div className="flex-1 flex flex-col items-center justify-center text-xs text-neutral-400 gap-2">
            <Loader2 className="w-5 h-5 text-primary-500 animate-spin" />
            <span>불러오는 중...</span>
          </div>
        )}
        {!isLoading && !isFetching && isError && (
          <div className="m-5 text-xs text-danger-700 bg-danger-50 border border-danger-100 rounded-xl p-4 flex items-start gap-2.5 font-medium leading-normal">
            <AlertCircle className="w-4 h-4 text-danger-500 shrink-0 mt-0.5" />
            <span>그래프 데이터를 불러올 수 없습니다. 인터넷이나 서버 상태를 확인해 주세요.</span>
          </div>
        )}
        {!isLoading && !isFetching && !isError && (data?.nodes.length ?? 0) === 0 && (
          <div className="flex-1 flex flex-col items-center justify-center text-xs text-neutral-400 gap-2">
            <AlertCircle className="w-5 h-5 text-neutral-300 animate-pulse" />
            <span>분석할 예배 이력이 없습니다. 먼저 캘린더나 이력 탭에서 데이터를 기록하세요.</span>
          </div>
        )}
        {!isLoading && !isFetching && nodes.length === 0 && (data?.nodes.length ?? 0) > 0 && (
          <div className="flex-1 flex flex-col items-center justify-center text-xs text-neutral-400 gap-2">
            <AlertCircle className="w-5 h-5 text-neutral-300 animate-pulse" />
            <span>최소 공동 수록 횟수가 {minEdge}회 이상 연결된 찬양 조합이 없습니다. 설정값을 조절해 보세요.</span>
          </div>
        )}
        {!isLoading && nodes.length > 0 && (
          <GraphCanvas nodes={nodes} links={links} />
        )}
      </div>
    </div>
  )
}
