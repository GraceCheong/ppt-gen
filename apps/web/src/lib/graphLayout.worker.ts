// 찬양 콘티 그래프 레이아웃 계산 워커 — 곡이 많으면 계산이 수백 ms 걸리므로 화면이 멈추지 않게 따로 돌린다
import { computeGraphLayout, type LayoutForces, type LayoutLink, type LayoutNode } from './graphLayout'

export interface LayoutRequest {
  nodes: LayoutNode[]
  links: LayoutLink[]
  forces: LayoutForces
}

export interface LayoutResponse {
  positions: [string, number, number][] // [곡 id, x, y]
  crossings: number
  conflicts: number
}

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<LayoutRequest>) => void) | null
  postMessage: (message: LayoutResponse) => void
}

scope.onmessage = (e) => {
  const { nodes, links, forces } = e.data
  const layout = computeGraphLayout(nodes, links, forces)
  scope.postMessage({
    positions: [...layout.positions].map(([id, p]) => [id, p.x, p.y]),
    crossings: layout.crossings,
    conflicts: layout.conflicts,
  })
}
