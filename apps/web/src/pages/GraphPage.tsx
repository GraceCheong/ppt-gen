import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import ForceGraph2D from 'react-force-graph-2d'
// @ts-expect-error — d3-force-3d는 force-graph 내부에서 사용하는 패키지이며 타입 선언이 없음
import { forceCollide, forceX, forceY } from 'd3-force-3d'
import { fetchGraph, type GraphNode, type GraphEdge } from '../api/graph'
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
const LABEL_FONT_PX       = 11   // 기본 글자 크기
const LABEL_FONT_BOOST_PX = 1.5  // 가장 많이 쓰인 곡의 추가 글자 크기
const LABEL_GAP_PX        = 3    // 노드 하단과 레이블 간격
const LABEL_BOX_PAD_PX    = 2    // 레이블끼리 최소 간격
const LABEL_HALO_PX       = 3    // 레이블 흰 외곽선 두께

// 레이아웃 force
const CHARGE_STRENGTH      = -18   // ManyBody 반발력 (이전 -50)
const CHARGE_DISTANCE_MAX  = 260   // 이보다 먼 노드끼리는 밀어내지 않음 → 따로 떨어진 곡 묶음이 멀리 날아가지 않음
const LINK_GAP             = 26    // 링크 길이 = 두 노드 반지름 합 + LINK_GAP / √(공동 수록 횟수)
const COLLISION_PAD        = 7     // 노드 사이 최소 여백 → 링크가 보이도록
const COLLISION_ITERATIONS = 1     // forceCollide 반복 횟수 (2면 틱당 비용이 크게 늘어남)
const CENTER_STRENGTH      = 0.05  // 중심으로 당기는 힘 (forceX/forceY)
const CENTER_HUB_BONUS     = 0.12  // 많이 쓰인 곡일수록 중심 쪽으로 더 당김

// 시뮬레이션
const WARMUP_TICKS   = 30    // 첫 화면 전 동기 계산 틱 — 많으면 화면이 잠시 멈춤
const COOLDOWN_TICKS = 250
const ALPHA_DECAY    = 0.03  // d3 기본 0.0228보다 조금 빠르게 → COOLDOWN_TICKS 안에 수렴
const VELOCITY_DECAY = 0.4   // 높을수록 드래그 후 빠르게 안정됨 (d3 기본값 0.4)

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

// ── 색상 스케일 (저빈도 → 고빈도) ────────────────────────────────────────────

const COLOR_STOPS = [
  [147, 197, 253],
  [99,  102, 241],
  [109,  40, 217],
] as const

function lerpColor(t: number): string {
  t = Math.max(0, Math.min(1, t))
  const [from, to, s] = t <= 0.5
    ? [COLOR_STOPS[0], COLOR_STOPS[1], t * 2]
    : [COLOR_STOPS[1], COLOR_STOPS[2], (t - 0.5) * 2]
  const r = Math.round(from[0] + (to[0] - from[0]) * s)
  const g = Math.round(from[1] + (to[1] - from[1]) * s)
  const b = Math.round(from[2] + (to[2] - from[2]) * s)
  return `rgb(${r},${g},${b})`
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
  const ready = dim !== null // ForceGraph2D가 마운트되어 graphRef를 쓸 수 있는 상태

  // nodes/links 레퍼런스가 바뀌어도 graphData 객체는 안정적으로 유지 → hover 시 시뮬 리셋 방지
  const graphData = useMemo(() => ({ nodes, links }), [nodes, links])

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
  const nodeColor = useCallback((weight: number) => lerpColor(norm(weight)), [norm])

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

  // 레이아웃 force 설정 + 재가열 — ForceGraph2D 마운트 직후(ready)와 데이터(필터) 변경 시 실행.
  // (이전에는 마운트 전에만 실행돼 collision force가 첫 화면에 적용되지 않았다)
  useEffect(() => {
    const g = graphRef.current
    if (!ready || !g) return
    const endR = (end: GraphNode | string) => (typeof end === 'object' ? radius(end.weight) : NODE_R_MIN)
    g.d3Force('charge')?.strength(CHARGE_STRENGTH).distanceMax(CHARGE_DISTANCE_MAX)
    g.d3Force('link')?.distance((l: ResolvedLink) =>
      endR(l.source) + endR(l.target) + LINK_GAP / Math.sqrt(Math.max(1, l.weight)),
    )
    g.d3Force(
      'collision',
      forceCollide((node: GraphNode) => radius(node.weight) + COLLISION_PAD).iterations(COLLISION_ITERATIONS),
    )
    // 따로 떨어진 곡 묶음도 화면 안에 모이도록 중심으로 당기고, 많이 쓰인 곡은 더 강하게 당겨 가운데에 둔다
    const pull = (node: GraphNode) => CENTER_STRENGTH + CENTER_HUB_BONUS * norm(node.weight)
    g.d3Force('x', forceX(0).strength(pull))
    g.d3Force('y', forceY(0).strength(pull))
    fitDone.current = false
    g.d3ReheatSimulation()
  }, [ready, nodes, links, radius, norm])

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
    ctx.fillStyle = dimmed
      ? 'rgba(200,200,215,0.3)'
      : isSel  ? '#4f46e5'
      : isHov  ? '#818cf8'
      : nodeColor(node.weight)
    ctx.fill()

    // 흰 테두리 — 노드가 가까이 붙어 있어도 경계가 보이도록
    ctx.strokeStyle = dimmed ? 'rgba(255,255,255,0.5)' : '#fff'
    ctx.lineWidth = (active ? NODE_RING_ACTIVE_PX : NODE_RING_PX) / globalScale
    ctx.stroke()
  }, [neighborIds, selected?.id, hovered?.id, nodeColor, radius])

  const paintPointer = useCallback((raw: object, color: string, ctx: CanvasRenderingContext2D) => {
    const node = raw as GraphNode & { x: number; y: number }
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(node.x, node.y, radius(node.weight) + NODE_HIT_PAD, 0, Math.PI * 2)
    ctx.fill()
  }, [radius])

  // getGraphBbox(화면 맞춤)가 실제 노드 반지름을 쓰도록 nodeRelSize=1, nodeVal=r²
  const nodeVal = useCallback((raw: object) => radius((raw as GraphNode).weight) ** 2, [radius])

  // 레이블 우선순위 — 많이 쓰인 곡부터 (겹치는 자리는 뒤쪽 곡의 레이블을 생략)
  const labelOrder = useMemo(() => [...nodes].sort((a, b) => b.weight - a.weight), [nodes])

  // 레이블 오버레이 (노드 아래). 글자 크기는 화면 px 고정 → 확대할수록 생략되던 레이블이 드러난다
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
      const x = n.x
      const y = n.y + radius(n.weight) + (isSel || isHov ? NODE_HOVER_BONUS : 0) + LABEL_GAP_PX / globalScale
      const box: [number, number, number, number] = [x - halfW - pad, y - pad, x + halfW + pad, y + fontPx + pad]
      if (!always && placed.some(p => box[0] < p[2] && box[2] > p[0] && box[1] < p[3] && box[3] > p[1])) return
      placed.push(box)
      drawn.add(n.id)
      ctx.strokeText(label, x, y)
      ctx.fillStyle = dimmed ? 'rgba(161,161,170,0.55)' : '#3f3f46'
      ctx.fillText(label, x, y)
    }

    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    ctx.lineJoin = 'round'
    ctx.lineWidth = LABEL_HALO_PX / globalScale
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'
    // 선택·hover 곡은 항상 → 선택 곡의 이웃 → 나머지 순으로, 자리가 있을 때만 표시
    for (const n of labelOrder) if (n.id === selected?.id || n.id === hovered?.id) draw(n, true)
    if (neighborIds) for (const n of labelOrder) if (neighborIds.has(n.id)) draw(n, false)
    for (const n of labelOrder) draw(n, false)
    ctx.restore()
  }, [labelOrder, neighborIds, selected?.id, hovered?.id, norm, radius])

  return (
    <div ref={containerRef} className="relative flex-1 min-h-0 overflow-hidden bg-neutral-50/10">
      {dim && (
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
          warmupTicks={WARMUP_TICKS}
          cooldownTicks={COOLDOWN_TICKS}
          d3AlphaDecay={ALPHA_DECAY}
          d3VelocityDecay={VELOCITY_DECAY}
          backgroundColor="#ffffff"
          onRenderFramePost={renderLabels}
        />
      )}

      {/* 색상 범례 */}
      {nodes.length > 1 && minW !== maxW && (
        <div className="absolute top-4 right-4 flex items-center gap-2.5 bg-white/95 backdrop-blur-xs rounded-xl px-3.5 py-2 border border-neutral-200/60 shadow-md select-none">
          <span className="text-[10px] font-bold text-neutral-400">{minW}회</span>
          <div className="w-20 h-1.5 rounded-full" style={{
            background: 'linear-gradient(to right, rgb(147,197,253), rgb(99,102,241), rgb(109,40,217))'
          }} />
          <span className="text-[10px] font-bold text-neutral-400">{maxW}회</span>
        </div>
      )}

      {/* 호버 툴팁 — 선택 중일 때는 숨김 */}
      {hovered && !selected && (
        <div className="absolute top-4 left-4 bg-neutral-900 text-white rounded-xl shadow-lg px-3.5 py-2.5 text-xs pointer-events-none border border-neutral-800/80 animate-in fade-in duration-100 select-none">
          <p className="font-bold">{hovered.id}</p>
          <p className="text-[10px] text-neutral-400 mt-0.5">총 {hovered.weight}회 예배에 사용됨</p>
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
            같은 셋리스트에 동시 편성된 횟수가 많을수록 긴밀하게 연결됩니다. 드래그나 휠 스크롤로 관계도를 탐색하세요.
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
