/**
 * YouTube / YouTube Music 링크 파서 — 서버 dislike_service.parse_youtube_url과 같은 규칙.
 * 입력 즉시 검증·미리보기용이며, 최종 판단은 서버가 한다.
 */

export type YouTubeSource = 'youtube' | 'youtube_music'

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/
const SHORT_HOSTS = new Set(['youtu.be', 'www.youtu.be'])
const YOUTUBE_HOSTS = new Set([
  'youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com',
  'youtube-nocookie.com', 'www.youtube-nocookie.com',
  ...SHORT_HOSTS,
])

export function parseYouTubeUrl(raw: string): { videoId: string; source: YouTubeSource } | null {
  let text = raw.trim()
  if (!text || text.length > 500) return null
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`

  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  const host = url.hostname.toLowerCase()
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !YOUTUBE_HOSTS.has(host)) return null

  let videoId = ''
  if (SHORT_HOSTS.has(host)) {
    videoId = url.pathname.replace(/^\/+/, '').split('/')[0]
  } else if (url.pathname.replace(/\/+$/, '') === '/watch') {
    videoId = url.searchParams.get('v') ?? ''
  } else {
    const m = url.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/)
    if (m) videoId = m[1]
  }

  if (!VIDEO_ID_RE.test(videoId)) return null
  return { videoId, source: host === 'music.youtube.com' ? 'youtube_music' : 'youtube' }
}

/** 16:9로 잘라 쓰는 썸네일 (hqdefault는 항상 존재) */
export function youtubeThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
}

/** 클릭 후 바로 재생되는 임베드 URL — YouTube Music 곡도 같은 영상 ID로 재생된다 */
export function youtubeEmbedUrl(videoId: string): string {
  return `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0&playsinline=1`
}

export const SOURCE_LABEL: Record<YouTubeSource, string> = {
  youtube: 'YouTube',
  youtube_music: 'YouTube Music',
}
