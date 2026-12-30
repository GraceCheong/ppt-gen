import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { ADSENSE_CLIENT } from '../../constants/site'
import { loadAdScript } from '../../lib/adScript'

declare global {
  interface Window {
    adsbygoogle?: object[]
  }
}

interface AdSenseBannerProps {
  /** AdSense에서 만든 디스플레이 광고 단위의 ID (data-ad-slot) */
  slot: string
  /** data-ad-format — 기본 'auto' (반응형) */
  format?: string
  className?: string
}

/**
 * AdSense 디스플레이 광고 한 칸 (docs/AdSense.md).
 *
 * SPA는 화면을 바꿀 때 페이지를 새로 읽지 않으므로, 경로가 바뀌면 칸을 새로 만들어 광고를 다시 요청한다.
 * 광고 단위 ID가 있을 때만 광고 스크립트(adsbygoogle.js)를 불러온다. ID가 비어 있으면 아무것도 그리지 않는다.
 * 가사·악보가 보이는 화면, 로그인 화면처럼 운영자의 내용이 없는 화면에는 두지 않는다 (AdSense 정책).
 */
export function AdSenseBanner({ slot, format = 'auto', className }: AdSenseBannerProps) {
  const { pathname } = useLocation()
  if (!slot) return null
  return <AdSlot key={pathname} slot={slot} format={format} className={className} />
}

function AdSlot({ slot, format, className }: Required<Pick<AdSenseBannerProps, 'slot' | 'format'>> & { className?: string }) {
  const requested = useRef(false)

  useEffect(() => {
    // 개발 모드(StrictMode)는 effect를 두 번 돌린다 — 같은 칸에 두 번 요청하면 AdSense가 오류를 낸다
    if (requested.current) return
    requested.current = true
    loadAdScript(document)
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({})
    } catch {
      // 광고 차단기 등으로 광고를 못 받으면 빈칸으로 둔다
    }
  }, [])

  return (
    <ins
      className={`adsbygoogle${className ? ` ${className}` : ''}`}
      style={{ display: 'block' }}
      data-ad-client={ADSENSE_CLIENT}
      data-ad-slot={slot}
      data-ad-format={format}
      data-full-width-responsive="true"
    />
  )
}
