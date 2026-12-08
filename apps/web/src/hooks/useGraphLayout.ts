import { useEffect, useState } from 'react'
import { computeGraphLayout, type GraphLayout, type LayoutForces, type LayoutLink, type LayoutNode } from '../lib/graphLayout'
import type { LayoutRequest, LayoutResponse } from '../lib/graphLayout.worker'

/**
 * 그래프 고정 레이아웃을 Web Worker에서 계산한다 (워커를 못 쓰면 화면 스레드에서).
 * 입력이 바뀌면 진행 중인 계산은 버리고, 지금 입력의 결과가 나오기 전까지는 null.
 */
export function useGraphLayout(
  nodes: readonly LayoutNode[], links: readonly LayoutLink[], forces: LayoutForces,
): GraphLayout | null {
  const [result, setResult] = useState<{
    nodes: readonly LayoutNode[]
    links: readonly LayoutLink[]
    layout: GraphLayout
  } | null>(null)

  useEffect(() => {
    let cancelled = false
    let worker: Worker | null = null
    const finish = (layout: GraphLayout) => {
      if (!cancelled) setResult({ nodes, links, layout })
    }
    const computeHere = () => {
      worker?.terminate()
      worker = null
      finish(computeGraphLayout(nodes, links, forces))
    }
    try {
      worker = new Worker(new URL('../lib/graphLayout.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (e: MessageEvent<LayoutResponse>) => {
        worker?.terminate()
        worker = null
        finish({
          positions: new Map(e.data.positions.map(([id, x, y]) => [id, { x, y }])),
          crossings: e.data.crossings,
          conflicts: e.data.conflicts,
        })
      }
      worker.onerror = computeHere
      const request: LayoutRequest = { nodes: [...nodes], links: [...links], forces }
      worker.postMessage(request)
    } catch {
      computeHere()
    }
    return () => {
      cancelled = true
      worker?.terminate()
    }
  }, [nodes, links, forces])

  return result && result.nodes === nodes && result.links === links ? result.layout : null
}
