/**
 * 찬양 콘티 그래프의 고정 레이아웃 — 선끼리 교차하지 않도록 미리 계산한 좌표.
 *
 * 함께 쓴 적 없는 곡 묶음(연결 요소)은 따로 배치한 뒤 겹치지 않게 모은다 → 묶음끼리는 교차가 생기지 않는다.
 * 묶음마다:
 *   1. 첫 배치: d3-force — 실시간 레이아웃보다 세게 밀어 넓게 펼친다 (접힌 곳이 적을수록 풀기 쉽다)
 *   2. 교차 풀기: 선 교차, 이어지지 않은 곡을 지나가는 선, 겹친 곡(= 충돌)에 얽힌 곡을 여러 후보 자리로
 *      옮겨 보고 충돌이 줄어드는 자리로 옮긴다. 한 곡씩 → 한 곡에만 매달린 작은 묶음을 돌리거나 뒤집기.
 *      더 줄지 않으면 몇 곡을 흔들어 다시 풀어 본다.
 *   3. 충돌이 남으면 다른 시작 배치로 다시 해 보고 가장 나은 배치를 고른다.
 *   4. 다듬기: 이전 실시간 레이아웃과 같은 힘으로 간격을 좁히고 고르되, 충돌을 늘리는 이동은 받아들이지 않는다.
 * 마지막에 묶음들을 모으고, 가장 길게 퍼진 방향이 가로가 되도록 돌린다.
 *
 * 평면 그래프(교차 없이 그릴 수 있는 그래프)는 대개 교차 0이 되고(곡 50개 안팎까지는 거의 항상),
 * 아니면 교차를 줄인다. 계산량을 시간이 아니라 검사 횟수로 세므로 같은 데이터면 같은 배치가 나온다.
 */
// @ts-expect-error — d3-force-3d는 force-graph 내부에서 사용하는 패키지이며 타입 선언이 없음
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from 'd3-force-3d'

export interface LayoutNode {
  id: string
  r: number    // 원 반지름 (그래프 좌표)
  pull: number // 중심으로 당기는 힘 (forceX/forceY strength)
}

export interface LayoutLink {
  source: string
  target: string
  length: number // 원하는 선 길이 (두 곡 중심 사이 거리)
}

export interface LayoutForces {
  chargeStrength: number    // ManyBody 힘 (음수 = 반발)
  chargeDistanceMax: number // 이보다 먼 곡끼리는 밀어내지 않음
  collisionPad: number      // 원 바깥 여백 — 두 원 사이 간격은 2배
}

export interface GraphLayout {
  positions: Map<string, { x: number; y: number }>
  crossings: number // 남은 선 교차 수 (0이 목표)
  conflicts: number // 교차 + 이어지지 않은 곡을 지나는 선 + 겹친 곡
}

// ── 상수 ─────────────────────────────────────────────────────────────────────

const EDGE_CLEARANCE   = 3   // 선은 이어지지 않은 곡의 원에서 이만큼 떨어져 지나야 한다 (그래프 좌표)
const NODE_CLEARANCE   = 2   // 원끼리 이보다 가까우면 겹친 것으로 센다
const EDGE_SOFT_CLEAR  = 14  // 다듬기 단계에서 곡을 이어지지 않은 선에서 이만큼 떼어 놓는다

// 첫 배치는 실시간 레이아웃보다 세게 밀어 그래프를 넓게 펼친다 (접힌 곳이 적을수록 교차를 풀기 쉽다).
// 간격은 다듬기 단계가 원래 힘으로 다시 좁힌다.
const INIT_CHARGE       = -400
const INIT_DISTANCE_MAX = 1000
const INIT_PULL_SCALE   = 0.2
const SIM_ALPHA_DECAY   = 0.03
const SIM_MAX_TICKS     = 300

const UNTANGLE_SWEEPS  = 40   // 교차 풀기 최대 반복
const RELAX_ITERATIONS = 80   // 다듬기 최대 반복
const RELAX_MIN_MOVE   = 0.05 // 한 반복에서 가장 많이 움직인 거리가 이보다 작으면 다듬기 끝
const RESTARTS         = 8    // 충돌이 남을 때 다른 시작 배치로 다시 해 보는 최대 횟수
const SHAKE_PATIENCE   = 30   // 흔들기 — 이만큼 연속으로 나아지지 않으면 멈춤
const SHAKE_NODES      = 2    // 흔들기 한 번에 옮기는 곡 수
// 계산량 상한 — 검사 횟수로 세서 기기 속도와 관계없이 같은 결과. 곡이 아주 많아 교차를 다 풀 수 없을 때 여기서 멈춘다.
// 교차 풀기(흔들기·재시도 포함)는 SEARCH_BUDGET까지, 다듬기는 남은 몫(WORK_BUDGET까지)을 쓴다.
const SEARCH_BUDGET    = 45e6
const WORK_BUDGET      = 60e6
const TIME_LIMIT_MS    = 5000 // 아주 느린 기기용 안전장치

const RING_ANGLES      = 12   // 이웃 둘레 후보 방향 수
const BLOCK_MAX        = 8    // 한 곡에만 매달린 묶음을 통째로 돌려 볼 최대 곡 수
const BLOCK_ANGLES     = 24   // 묶음 돌리기 방향 수 (뒤집은 모양도 같은 수)

const PACK_GAP         = 28   // 묶음 사이 최소 간격
const PACK_PULL_X      = 0.03 // 묶음을 모으는 힘 — 가로를 약하게 해서 가로로 조금 긴 모양
const PACK_PULL_Y      = 0.06
const PACK_TICKS       = 300

// ── 기하 ─────────────────────────────────────────────────────────────────────

function orient(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
}

/** 점과 선분 사이 거리의 제곱, 가장 가까운 점은 out에 */
function segmentDist2(
  px: number, py: number, ax: number, ay: number, bx: number, by: number, out?: number[],
): number {
  const vx = bx - ax
  const vy = by - ay
  const len2 = vx * vx + vy * vy
  let t = len2 > 0 ? ((px - ax) * vx + (py - ay) * vy) / len2 : 0
  t = t < 0 ? 0 : t > 1 ? 1 : t
  const qx = ax + t * vx
  const qy = ay + t * vy
  if (out) { out[0] = qx; out[1] = qy }
  return (px - qx) * (px - qx) + (py - qy) * (py - qy)
}

/** 결정적 난수 (재시도 순서 섞기) */
function mulberry32(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 계산량 예산 — 모든 시도가 함께 쓴다 */
class Budget {
  work = 0
  limit = SEARCH_BUDGET // 교차 풀기 단계 상한 — 다듬기 전에 WORK_BUDGET으로 올린다
  private readonly deadline = performance.now() + TIME_LIMIT_MS

  get exhausted(): boolean {
    return this.work > this.limit || performance.now() > this.deadline
  }
}

// ── 그림 상태 ────────────────────────────────────────────────────────────────

interface Block {
  pivot: number   // 묶음이 매달린 곡
  nodes: number[] // 그 곡만 거쳐 나머지와 이어지는 곡들
}

class Drawing {
  readonly n: number
  readonly m: number
  readonly xs: Float64Array
  readonly ys: Float64Array
  readonly r: Float64Array
  readonly src: Int32Array
  readonly dst: Int32Array
  readonly len: Float64Array
  readonly inc: number[][] // 곡마다 닿은 선 번호
  readonly nbr: number[][] // 곡마다 이웃 곡
  readonly budget: Budget
  private readonly edgeMark: Int32Array
  private readonly nodeMark: Int32Array
  private mark = 0

  constructor(
    r: Float64Array, src: Int32Array, dst: Int32Array, len: Float64Array,
    xs: Float64Array, ys: Float64Array, budget: Budget,
  ) {
    this.budget = budget
    this.n = r.length
    this.m = src.length
    this.r = r
    this.src = src
    this.dst = dst
    this.len = len
    this.xs = xs
    this.ys = ys
    this.inc = Array.from({ length: this.n }, () => [])
    this.nbr = Array.from({ length: this.n }, () => [])
    for (let e = 0; e < this.m; e++) {
      this.inc[src[e]].push(e)
      this.inc[dst[e]].push(e)
      this.nbr[src[e]].push(dst[e])
      this.nbr[dst[e]].push(src[e])
    }
    this.edgeMark = new Int32Array(this.m)
    this.nodeMark = new Int32Array(this.n)
  }

  private sharesEnd(e: number, f: number): boolean {
    const a = this.src[e], b = this.dst[e], c = this.src[f], d = this.dst[f]
    return a === c || a === d || b === c || b === d
  }

  /** 끝점을 공유하지 않는 두 선이 교차하는가 (끝이 닿는 경우는 선-곡 검사가 잡는다) */
  private cross(e: number, f: number): boolean {
    const xs = this.xs, ys = this.ys
    const ax = xs[this.src[e]], ay = ys[this.src[e]], bx = xs[this.dst[e]], by = ys[this.dst[e]]
    const cx = xs[this.src[f]], cy = ys[this.src[f]], dx = xs[this.dst[f]], dy = ys[this.dst[f]]
    if (Math.max(ax, bx) < Math.min(cx, dx) || Math.max(cx, dx) < Math.min(ax, bx)) return false
    if (Math.max(ay, by) < Math.min(cy, dy) || Math.max(cy, dy) < Math.min(ay, by)) return false
    const d1 = orient(cx, cy, dx, dy, ax, ay)
    const d2 = orient(cx, cy, dx, dy, bx, by)
    if (d1 === 0 || d2 === 0 || (d1 > 0) === (d2 > 0)) return false
    const d3 = orient(ax, ay, bx, by, cx, cy)
    const d4 = orient(ax, ay, bx, by, dx, dy)
    return d3 !== 0 && d4 !== 0 && (d3 > 0) !== (d4 > 0)
  }

  /** 선 e가 (이어지지 않은) 곡 w의 원을 지나가는가 */
  private edgeHits(e: number, w: number): boolean {
    const xs = this.xs, ys = this.ys
    const a = this.src[e], b = this.dst[e]
    const reach = this.r[w] + EDGE_CLEARANCE
    const px = xs[w], py = ys[w]
    if (px + reach < Math.min(xs[a], xs[b]) || px - reach > Math.max(xs[a], xs[b])) return false
    if (py + reach < Math.min(ys[a], ys[b]) || py - reach > Math.max(ys[a], ys[b])) return false
    return segmentDist2(px, py, xs[a], ys[a], xs[b], ys[b]) < reach * reach
  }

  private overlap(v: number, w: number): boolean {
    const dx = this.xs[v] - this.xs[w]
    const dy = this.ys[v] - this.ys[w]
    const min = this.r[v] + this.r[w] + NODE_CLEARANCE
    return dx * dx + dy * dy < min * min
  }

  private edgeError(e: number): number {
    const a = this.src[e], b = this.dst[e]
    const d = Math.hypot(this.xs[a] - this.xs[b], this.ys[a] - this.ys[b])
    const err = (d - this.len[e]) / this.len[e]
    return err * err
  }

  /**
   * 곡 묶음 S가 움직일 때 바뀌는 비용 [hard, soft].
   * hard = S에 닿은 선의 교차 + 선-곡 겹침 + 곡-곡 겹침 (각 쌍을 한 번씩), soft = S에 닿은 선의 길이 오차.
   * S 밖끼리의 비용은 S를 옮겨도 그대로라 세지 않는다 → 두 자리의 값 차이가 전체 비용 차이와 같다.
   * hard가 limit을 넘으면 더 세지 않고 [hard, Infinity]를 돌려준다 (어차피 고르지 않을 후보).
   */
  cost(S: readonly number[], limit = Infinity): [number, number] {
    const mark = ++this.mark
    for (const v of S) this.nodeMark[v] = mark
    const edges: number[] = []
    for (const v of S) {
      for (const e of this.inc[v]) {
        if (this.edgeMark[e] !== mark) { this.edgeMark[e] = mark; edges.push(e) }
      }
    }
    this.budget.work += (edges.length + S.length) * (this.m + this.n)
    let hard = 0
    let soft = 0
    for (const e of edges) {
      const a = this.src[e], b = this.dst[e]
      for (let f = 0; f < this.m; f++) {
        if (f === e || (this.edgeMark[f] === mark && f < e) || this.sharesEnd(e, f)) continue
        if (this.cross(e, f) && ++hard > limit) return [hard, Infinity]
      }
      for (let w = 0; w < this.n; w++) {
        if (w !== a && w !== b && this.edgeHits(e, w) && ++hard > limit) return [hard, Infinity]
      }
      soft += this.edgeError(e)
    }
    for (const v of S) {
      for (let f = 0; f < this.m; f++) {
        if (this.edgeMark[f] !== mark && this.edgeHits(f, v) && ++hard > limit) return [hard, Infinity]
      }
      for (let w = 0; w < this.n; w++) {
        if (w === v || (this.nodeMark[w] === mark && w < v)) continue
        if (this.overlap(v, w) && ++hard > limit) return [hard, Infinity]
      }
    }
    return [hard, soft]
  }

  /** 전체 충돌 — 합계, 교차 수, 곡마다 얽힌 충돌 수 */
  conflicts(): { hard: number; crossings: number; perNode: Int32Array } {
    this.budget.work += this.m * (this.m + this.n) + this.n * this.n
    const per = new Int32Array(this.n)
    let crossings = 0
    let hard = 0
    for (let e = 0; e < this.m; e++) {
      for (let f = e + 1; f < this.m; f++) {
        if (this.sharesEnd(e, f) || !this.cross(e, f)) continue
        crossings++
        per[this.src[e]]++; per[this.dst[e]]++; per[this.src[f]]++; per[this.dst[f]]++
      }
      for (let w = 0; w < this.n; w++) {
        if (w === this.src[e] || w === this.dst[e] || !this.edgeHits(e, w)) continue
        hard++
        per[w]++; per[this.src[e]]++; per[this.dst[e]]++
      }
    }
    for (let v = 0; v < this.n; v++) {
      for (let w = v + 1; w < this.n; w++) {
        if (this.overlap(v, w)) { hard++; per[v]++; per[w]++ }
      }
    }
    return { hard: hard + crossings, crossings, perNode: per }
  }

  /**
   * S를 count개의 후보 배치(place)로 옮겨 보고, 충돌이 줄어드는 후보 중 (hard, soft)가 가장 작은 곳으로 옮긴다.
   * 줄어드는 후보가 없으면 원래 자리로 되돌리고 false.
   */
  private applyBest(
    S: readonly number[], count: number,
    place: (k: number, ox: Float64Array, oy: Float64Array) => void,
  ): boolean {
    const ox = Float64Array.from(S, v => this.xs[v])
    const oy = Float64Array.from(S, v => this.ys[v])
    const [h0] = this.cost(S)
    let bestK = -1
    let bestH = h0
    let bestS = Infinity
    for (let k = 0; k < count; k++) {
      place(k, ox, oy)
      // 나아진 후보가 아직 없으면 지금보다 나은 후보만 끝까지 센다. 찾은 뒤에는 같은 hard도 soft로 비교
      const [h, s] = this.cost(S, bestK >= 0 ? bestH : h0 - 1)
      if (h < bestH || (h === bestH && bestK >= 0 && s < bestS)) {
        bestK = k
        bestH = h
        bestS = s
      }
    }
    if (bestK < 0) {
      S.forEach((v, i) => { this.xs[v] = ox[i]; this.ys[v] = oy[i] })
      return false
    }
    place(bestK, ox, oy)
    return true
  }

  /**
   * 곡 v를 옮겨 볼 자리 [x0, y0, x1, y1, …] — 이웃 둘레(원하는 선 길이), 이웃 두 곡과 원하는 거리가 되는
   * 두 점(삼각형 꼭짓점), 이웃 두 곡을 잇는 직선의 반대편, 이웃 무게중심, 현재 자리 둘레
   */
  private candidates(v: number): number[] {
    const pts: number[] = []
    const x0 = this.xs[v], y0 = this.ys[v]
    const ends: [number, number][] = [] // [이웃, 원하는 선 길이]
    for (const e of this.inc[v]) ends.push([this.src[e] === v ? this.dst[e] : this.src[e], this.len[e]])
    let meanLen = 0
    for (const [u, l] of ends) {
      meanLen += l / ends.length
      for (let k = 0; k < RING_ANGLES; k++) {
        const t = (2 * Math.PI * (k + 0.5)) / RING_ANGLES
        pts.push(this.xs[u] + l * Math.cos(t), this.ys[u] + l * Math.sin(t))
      }
    }
    const pairs = Math.min(ends.length, 6)
    for (let i = 0; i < pairs; i++) {
      for (let j = i + 1; j < pairs; j++) {
        const [a, la] = ends[i], [b, lb] = ends[j]
        const ax = this.xs[a], ay = this.ys[a]
        const dx = this.xs[b] - ax, dy = this.ys[b] - ay
        const d2 = dx * dx + dy * dy
        if (d2 === 0) continue
        const d = Math.sqrt(d2)
        // 두 원(a 중심 la, b 중심 lb)의 교점 — 없으면 두 원이 가장 가까운 점
        const along = Math.max(-la, Math.min(la, (d2 + la * la - lb * lb) / (2 * d)))
        const side = Math.sqrt(Math.max(0, la * la - along * along))
        const mx = ax + (dx / d) * along, my = ay + (dy / d) * along
        pts.push(mx - (dy / d) * side, my + (dx / d) * side, mx + (dy / d) * side, my - (dx / d) * side)
        // 두 이웃을 잇는 직선에 대해 대칭 — 접힌 삼각형을 펴는 이동
        const t = ((x0 - ax) * dx + (y0 - ay) * dy) / d2
        pts.push(2 * (ax + t * dx) - x0, 2 * (ay + t * dy) - y0)
      }
    }
    if (ends.length >= 2) {
      let bx = 0, by = 0
      for (const [u] of ends) { bx += this.xs[u] / ends.length; by += this.ys[u] / ends.length }
      pts.push(bx, by)
    }
    const ring = meanLen || 40
    for (const s of [0.5, 1.2]) {
      for (let k = 0; k < 8; k++) {
        const t = (2 * Math.PI * k) / 8
        pts.push(x0 + ring * s * Math.cos(t), y0 + ring * s * Math.sin(t))
      }
    }
    return pts
  }

  /** 곡 하나를 충돌이 가장 많이 줄어드는 후보 자리로 */
  moveNode(v: number): boolean {
    const pts = this.candidates(v)
    return this.applyBest([v], pts.length / 2, (k) => {
      this.xs[v] = pts[2 * k]
      this.ys[v] = pts[2 * k + 1]
    })
  }

  /** 곡 하나를 무작위 후보 자리로 (나빠져도) — 막혔을 때 흔들기 */
  kick(v: number, rand: () => number): void {
    const pts = this.candidates(v)
    const k = Math.floor(rand() * (pts.length / 2))
    this.xs[v] = pts[2 * k]
    this.ys[v] = pts[2 * k + 1]
  }

  /** 한 곡에만 매달린 묶음을 그 곡을 중심으로 돌리거나 뒤집기 */
  rotateBlock(b: Block): boolean {
    const px = this.xs[b.pivot], py = this.ys[b.pivot]
    let cx = 0, cy = 0
    for (const v of b.nodes) { cx += this.xs[v] / b.nodes.length; cy += this.ys[v] / b.nodes.length }
    const base = Math.atan2(cy - py, cx - px) // 뒤집기 축: 매달린 곡 → 묶음 중심
    const c2 = Math.cos(2 * base), s2 = Math.sin(2 * base)
    return this.applyBest(b.nodes, BLOCK_ANGLES * 2 - 1, (k, ox, oy) => {
      const mirror = k >= BLOCK_ANGLES - 1
      const t = (2 * Math.PI * (mirror ? k - (BLOCK_ANGLES - 1) : k + 1)) / BLOCK_ANGLES
      const cos = Math.cos(t), sin = Math.sin(t)
      b.nodes.forEach((v, i) => {
        let dx = ox[i] - px, dy = oy[i] - py
        if (mirror) {
          const mx = dx * c2 + dy * s2
          dy = dx * s2 - dy * c2
          dx = mx
        }
        this.xs[v] = px + dx * cos - dy * sin
        this.ys[v] = py + dx * sin + dy * cos
      })
    })
  }

  /** 곡 v를 (dx, dy)만큼 — 충돌이 늘면 절반, 1/4로 줄여서 — 옮기고, 옮긴 거리를 돌려준다 */
  tryShift(v: number, dx: number, dy: number): number {
    const x0 = this.xs[v], y0 = this.ys[v]
    const [h0] = this.cost([v])
    for (let s = 1; s >= 0.25; s /= 2) {
      this.xs[v] = x0 + dx * s
      this.ys[v] = y0 + dy * s
      if (this.cost([v], h0)[0] <= h0) return Math.hypot(dx, dy) * s
    }
    this.xs[v] = x0
    this.ys[v] = y0
    return 0
  }
}

// ── 단계 ─────────────────────────────────────────────────────────────────────

/** 1. d3-force 첫 배치 — order는 d3에 넘기는 곡 순서 (초기 나선 배치 자리가 달라진다) */
function simulate(
  nodes: readonly LayoutNode[], src: Int32Array, dst: Int32Array, len: Float64Array,
  forces: LayoutForces, order: readonly number[],
): [Float64Array, Float64Array] {
  type SimNode = { i: number; r: number; pull: number; x?: number; y?: number }
  const simNodes: SimNode[] = order.map(i => ({ i, r: nodes[i].r, pull: nodes[i].pull }))
  const at = new Map(simNodes.map(s => [s.i, s]))
  const simLinks = Array.from(src, (s, e) => ({ source: at.get(s), target: at.get(dst[e]), length: len[e] }))
  const sim = forceSimulation(simNodes, 2)
    .alphaDecay(SIM_ALPHA_DECAY)
    .force('link', forceLink(simLinks).distance((l: { length: number }) => l.length))
    .force('charge', forceManyBody().strength(forces.chargeStrength).distanceMax(forces.chargeDistanceMax))
    .force('collision', forceCollide((n: SimNode) => n.r + forces.collisionPad))
    .force('x', forceX(0).strength((n: SimNode) => n.pull))
    .force('y', forceY(0).strength((n: SimNode) => n.pull))
    .stop()
  for (let t = 0; t < SIM_MAX_TICKS && sim.alpha() >= sim.alphaMin(); t++) sim.tick()
  const xs = new Float64Array(nodes.length)
  const ys = new Float64Array(nodes.length)
  for (const s of simNodes) { xs[s.i] = s.x ?? 0; ys[s.i] = s.y ?? 0 }
  return [xs, ys]
}

/** 2. 교차 풀기 — 충돌에 얽힌 곡을 한 곡씩, 그래도 막히면 매달린 묶음째 옮긴다 */
function untangle(d: Drawing, blocks: readonly Block[]): void {
  for (let sweep = 0; sweep < UNTANGLE_SWEEPS; sweep++) {
    const { hard, perNode } = d.conflicts()
    if (hard === 0 || d.budget.exhausted) return
    const involved = (vs: readonly number[]) => vs.some(v => perNode[v] > 0)
    const order = Array.from({ length: d.n }, (_, v) => v)
      .filter(v => perNode[v] > 0)
      .sort((a, b) => perNode[b] - perNode[a] || a - b)
    let moved = false
    for (const v of order) {
      if (d.budget.exhausted) return
      if (d.moveNode(v)) moved = true
    }
    if (moved) continue
    for (const b of blocks) if ((involved(b.nodes) || perNode[b.pivot] > 0) && d.rotateBlock(b)) moved = true
    if (!moved) return
  }
}

/**
 * 2-1. 흔들기 — 교차 풀기가 막혔을 때 충돌에 얽힌 곡 몇 개를 무작위 후보 자리로 옮긴 뒤 다시 푼다.
 * 나빠지면 가장 좋았던 배치로 돌아가고, SHAKE_PATIENCE번 연속 나아지지 않으면 멈춘다.
 */
function shake(d: Drawing, blocks: readonly Block[], rand: () => number): void {
  let best = d.conflicts().hard
  const bestX = Float64Array.from(d.xs)
  const bestY = Float64Array.from(d.ys)
  for (let stale = 0; best > 0 && stale < SHAKE_PATIENCE && !d.budget.exhausted;) {
    const { perNode } = d.conflicts()
    const bad: number[] = []
    perNode.forEach((c, v) => { if (c > 0) bad.push(v) })
    for (let i = 0; i < SHAKE_NODES && bad.length; i++) d.kick(bad[Math.floor(rand() * bad.length)], rand)
    untangle(d, blocks)
    const hard = d.conflicts().hard
    if (hard < best) {
      best = hard
      bestX.set(d.xs)
      bestY.set(d.ys)
      stale = 0
    } else {
      stale++
      if (hard > best) { d.xs.set(bestX); d.ys.set(bestY) }
    }
  }
  d.xs.set(bestX)
  d.ys.set(bestY)
}

/** 4. 다듬기 — 실시간 레이아웃과 같은 힘(반발·선 길이·충돌·중심)에 선에서 떼어 놓는 힘을 더하고, 충돌을 늘리지 않을 때만 옮긴다 */
function relax(
  d: Drawing, pull: Float64Array, linkK: Float64Array, forces: LayoutForces, step: number,
): void {
  const charge = -forces.chargeStrength
  const reach2 = forces.chargeDistanceMax * forces.chargeDistanceMax
  const pad = forces.collisionPad
  const { xs, ys, r } = d
  const q = [0, 0]
  for (let it = 0; it < RELAX_ITERATIONS; it++) {
    if (d.budget.exhausted) return
    d.budget.work += d.n * (d.n + d.m)
    const maxStep = step * (0.25 * (1 - it / RELAX_ITERATIONS) + 0.02)
    let moved = 0
    for (let v = 0; v < d.n; v++) {
      let fx = -xs[v] * pull[v]
      let fy = -ys[v] * pull[v]
      for (let w = 0; w < d.n; w++) {
        if (w === v) continue
        const dx = xs[v] - xs[w], dy = ys[v] - ys[w]
        const d2 = dx * dx + dy * dy
        if (d2 > reach2 || d2 === 0) continue
        fx += (dx * charge) / d2
        fy += (dy * charge) / d2
        const min = r[v] + r[w] + 2 * pad
        if (d2 < min * min) {
          const dist = Math.sqrt(d2)
          const push = ((min - dist) / dist) * 0.5
          fx += dx * push
          fy += dy * push
        }
      }
      for (const e of d.inc[v]) {
        const u = d.src[e] === v ? d.dst[e] : d.src[e]
        const dx = xs[u] - xs[v], dy = ys[u] - ys[v]
        const dist = Math.hypot(dx, dy) || 1
        const k = ((dist - d.len[e]) / dist) * linkK[e] * 0.5
        fx += dx * k
        fy += dy * k
      }
      for (let f = 0; f < d.m; f++) {
        if (d.src[f] === v || d.dst[f] === v) continue
        const clear = r[v] + EDGE_SOFT_CLEAR
        const a = d.src[f], b = d.dst[f]
        const d2 = segmentDist2(xs[v], ys[v], xs[a], ys[a], xs[b], ys[b], q)
        if (d2 >= clear * clear || d2 === 0) continue
        const dist = Math.sqrt(d2)
        const push = ((clear - dist) / dist) * 0.3
        fx += (xs[v] - q[0]) * push
        fy += (ys[v] - q[1]) * push
      }
      const mag = Math.hypot(fx, fy)
      if (mag < 1e-3) continue
      if (mag > maxStep) { fx *= maxStep / mag; fy *= maxStep / mag }
      moved = Math.max(moved, d.tryShift(v, fx, fy))
    }
    if (moved < RELAX_MIN_MOVE) return
  }
}

/** 한 곡만 거쳐 나머지와 이어지는 작은 묶음들 (그 곡을 중심으로 통째로 돌려 볼 대상) */
function pendantBlocks(nbr: readonly number[][]): Block[] {
  const n = nbr.length
  const blocks: Block[] = []
  const seen = new Int32Array(n).fill(-1)
  for (let h = 0; h < n; h++) {
    if (nbr[h].length < 2) continue
    for (const u of nbr[h]) {
      if (seen[u] === h) continue
      const comp = [u]
      seen[u] = h
      let small = true
      for (let i = 0; i < comp.length && small; i++) {
        for (const w of nbr[comp[i]]) {
          if (w === h || seen[w] === h) continue
          seen[w] = h
          comp.push(w)
          if (comp.length > BLOCK_MAX) { small = false; break }
        }
      }
      if (!small) continue
      const inside = new Set(comp)
      if (nbr[h].some(w => !inside.has(w))) blocks.push({ pivot: h, nodes: comp })
    }
  }
  return blocks
}

function components(nbr: readonly number[][]): number[][] {
  const seen = new Uint8Array(nbr.length)
  const out: number[][] = []
  for (let s = 0; s < nbr.length; s++) {
    if (seen[s]) continue
    const comp = [s]
    seen[s] = 1
    for (let i = 0; i < comp.length; i++) {
      for (const w of nbr[comp[i]]) if (!seen[w]) { seen[w] = 1; comp.push(w) }
    }
    out.push(comp)
  }
  return out
}

/** 가운데로 옮기고, 가장 길게 퍼진 방향(주성분)이 가로가 되도록 돌린다 */
function centerAndLevel(xs: Float64Array, ys: Float64Array): void {
  const n = xs.length
  if (!n) return
  let cx = 0, cy = 0
  for (let i = 0; i < n; i++) { cx += xs[i] / n; cy += ys[i] / n }
  let sxx = 0, syy = 0, sxy = 0
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - cx, dy = ys[i] - cy
    sxx += dx * dx; syy += dy * dy; sxy += dx * dy
  }
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy)
  const cos = Math.cos(-angle), sin = Math.sin(-angle)
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - cx, dy = ys[i] - cy
    xs[i] = dx * cos - dy * sin
    ys[i] = dx * sin + dy * cos
  }
}

/** 묶음 하나 배치 — 곡 번호(comp)는 전체 기준, 결과 좌표는 xs/ys의 그 자리에 (묶음 중심 = 원점 근처) */
function layoutComponent(
  comp: readonly number[], nodes: readonly LayoutNode[], links: readonly [number, number, number][],
  inc: readonly number[][], forces: LayoutForces, budget: Budget, xs: Float64Array, ys: Float64Array,
): { hard: number; crossings: number } {
  const k = comp.length
  const local = new Map(comp.map((v, i) => [v, i]))
  const edgeIds = [...new Set(comp.flatMap(v => inc[v]))].sort((a, b) => a - b)
  const src = Int32Array.from(edgeIds, e => local.get(links[e][0])!)
  const dst = Int32Array.from(edgeIds, e => local.get(links[e][1])!)
  const len = Float64Array.from(edgeIds, e => links[e][2])
  const sub = comp.map(v => nodes[v])
  const r = Float64Array.from(sub, node => node.r)
  const pull = Float64Array.from(sub, node => node.pull)

  // d3 forceLink 기본 strength = 1 / min(두 끝 곡의 선 수)
  const degree = new Int32Array(k)
  for (let e = 0; e < src.length; e++) { degree[src[e]]++; degree[dst[e]]++ }
  const linkK = Float64Array.from(src, (s, e) => 1 / Math.min(degree[s], degree[dst[e]]))
  const step = len.length ? len.reduce((a, b) => a + b, 0) / len.length : 40
  const blocks = pendantBlocks(new Drawing(r, src, dst, len, new Float64Array(k), new Float64Array(k), budget).nbr)

  const unfold = sub.map(node => ({ ...node, pull: node.pull * INIT_PULL_SCALE }))
  const unfoldForces = { ...forces, chargeStrength: INIT_CHARGE, chargeDistanceMax: INIT_DISTANCE_MAX }
  const rand = mulberry32(k * 7919 + src.length * 31 + comp[0])
  const order = Array.from({ length: k }, (_, i) => i)
  // 시작 배치를 바꿔 가며 교차를 풀고, 충돌이 가장 적은 배치를 다듬는다
  let best: Drawing | null = null
  let bestHard = Infinity
  let bestCrossings = Infinity
  for (let attempt = 0; attempt < RESTARTS; attempt++) {
    if (attempt > 0) {
      for (let i = k - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1))
        ;[order[i], order[j]] = [order[j], order[i]]
      }
    }
    const [lx, ly] = simulate(unfold, src, dst, len, unfoldForces, order)
    const d = new Drawing(r, src, dst, len, lx, ly, budget)
    if (k > 2) {
      untangle(d, blocks)
      shake(d, blocks, rand)
    }
    const { hard, crossings } = d.conflicts()
    if (hard < bestHard || (hard === bestHard && crossings < bestCrossings)) {
      best = d
      bestHard = hard
      bestCrossings = crossings
    }
    if (bestHard === 0 || budget.exhausted) break
  }
  const final = best!
  if (k > 2) {
    const searchLimit = budget.limit
    budget.limit = WORK_BUDGET
    relax(final, pull, linkK, forces, step)
    untangle(final, blocks)
    budget.limit = searchLimit
  }
  const result = final.conflicts()
  comp.forEach((v, i) => { xs[v] = final.xs[i]; ys[v] = final.ys[i] })
  return { hard: result.hard, crossings: result.crossings }
}

/** 묶음들을 원으로 감싸 겹치지 않게 모은다 (큰 묶음이 가운데) */
function packComponents(groups: readonly number[][], xs: Float64Array, ys: Float64Array, r: Float64Array): void {
  if (groups.length < 2) return
  type Disc = { g: number; cx: number; cy: number; R: number; x?: number; y?: number }
  const discs: Disc[] = groups.map((g, i) => {
    let cx = 0, cy = 0
    for (const v of g) { cx += xs[v] / g.length; cy += ys[v] / g.length }
    let R = 0
    for (const v of g) R = Math.max(R, Math.hypot(xs[v] - cx, ys[v] - cy) + r[v])
    return { g: i, cx, cy, R }
  }).sort((a, b) => b.R - a.R || a.g - b.g)
  const sim = forceSimulation(discs, 2)
    .force('collision', forceCollide((d: Disc) => d.R + PACK_GAP / 2).iterations(3))
    .force('x', forceX(0).strength(PACK_PULL_X))
    .force('y', forceY(0).strength(PACK_PULL_Y))
    .stop()
  for (let t = 0; t < PACK_TICKS; t++) sim.tick()
  // collide가 남긴 겹침을 마저 떼어 놓는다
  for (let pass = 0; pass < 200; pass++) {
    let moved = false
    for (let i = 0; i < discs.length; i++) {
      for (let j = i + 1; j < discs.length; j++) {
        const a = discs[i], b = discs[j]
        let dx = (b.x ?? 0) - (a.x ?? 0), dy = (b.y ?? 0) - (a.y ?? 0)
        let dist = Math.hypot(dx, dy)
        const min = a.R + b.R + PACK_GAP
        if (dist >= min) continue
        if (dist === 0) { dx = 1; dy = 0; dist = 1 }
        const push = (min - dist) / 2 / dist
        a.x = (a.x ?? 0) - dx * push; a.y = (a.y ?? 0) - dy * push
        b.x = (b.x ?? 0) + dx * push; b.y = (b.y ?? 0) + dy * push
        moved = true
      }
    }
    if (!moved) break
  }
  for (const d of discs) {
    for (const v of groups[d.g]) {
      xs[v] += (d.x ?? 0) - d.cx
      ys[v] += (d.y ?? 0) - d.cy
    }
  }
}

// ── 공개 함수 ────────────────────────────────────────────────────────────────

export function computeGraphLayout(
  nodes: readonly LayoutNode[], links: readonly LayoutLink[], forces: LayoutForces,
): GraphLayout {
  const n = nodes.length
  const index = new Map(nodes.map((node, i) => [node.id, i]))
  const pairs = new Set<string>()
  const kept: [number, number, number][] = []
  for (const l of links) {
    const s = index.get(l.source), t = index.get(l.target)
    if (s === undefined || t === undefined || s === t) continue
    const key = s < t ? `${s}:${t}` : `${t}:${s}`
    if (pairs.has(key)) continue
    pairs.add(key)
    kept.push([s, t, Math.max(1, l.length)])
  }
  const inc: number[][] = Array.from({ length: n }, () => [])
  const nbr: number[][] = Array.from({ length: n }, () => [])
  kept.forEach(([s, t], e) => { inc[s].push(e); inc[t].push(e); nbr[s].push(t); nbr[t].push(s) })

  // 작은 묶음부터 — 큰 묶음이 계산량을 다 쓰더라도 작은 묶음은 끝까지 푼다
  const groups = components(nbr).sort((a, b) => a.length - b.length || a[0] - b[0])
  const budget = new Budget()
  const xs = new Float64Array(n)
  const ys = new Float64Array(n)
  let crossings = 0
  let conflicts = 0
  for (const comp of groups) {
    const res = layoutComponent(comp, nodes, kept, inc, forces, budget, xs, ys)
    crossings += res.crossings
    conflicts += res.hard
  }
  packComponents(groups, xs, ys, Float64Array.from(nodes, node => node.r))
  centerAndLevel(xs, ys)

  const positions = new Map<string, { x: number; y: number }>()
  nodes.forEach((node, i) => positions.set(node.id, { x: xs[i], y: ys[i] }))
  return { positions, crossings, conflicts }
}

/** 주어진 좌표에서 선 교차 수 (끝점을 공유하는 선끼리는 세지 않음) — 확인용 */
export function countCrossings(
  positions: ReadonlyMap<string, { x: number; y: number }>, links: readonly { source: string; target: string }[],
): number {
  const ids = [...positions.keys()]
  const index = new Map(ids.map((id, i) => [id, i]))
  const kept = links.filter(l => index.has(l.source) && index.has(l.target) && l.source !== l.target)
  const src = Int32Array.from(kept, l => index.get(l.source)!)
  const dst = Int32Array.from(kept, l => index.get(l.target)!)
  const d = new Drawing(
    new Float64Array(ids.length), src, dst, new Float64Array(kept.length).fill(1),
    Float64Array.from(ids, id => positions.get(id)!.x), Float64Array.from(ids, id => positions.get(id)!.y),
    new Budget(),
  )
  return d.conflicts().crossings
}
