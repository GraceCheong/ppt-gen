import { apiFetch } from './client'
import type { LyricsCatalogItem } from '../types/lyrics'

export async function searchLyrics(q: string, limit = 10): Promise<LyricsCatalogItem[]> {
  const data = await apiFetch<{ items: LyricsCatalogItem[] }>(
    `/api/lyrics/search?q=${encodeURIComponent(q)}&limit=${limit}`
  )
  return data.items
}

export async function fetchRecentLyrics(limit = 30): Promise<LyricsCatalogItem[]> {
  const data = await apiFetch<{ items: LyricsCatalogItem[] }>(
    `/api/lyrics/recent?limit=${limit}`
  )
  return data.items
}

/** 제목으로 가사 DB의 곡 찾기 — 띄어쓰기만 다른 제목·합친 곡의 옛 이름·영어 제목도 찾는다. 없는 곡(404)이면 null, 다른 오류는 던진다 */
export async function fetchLyricsByTitle(title: string): Promise<LyricsCatalogItem | null> {
  try {
    return await apiFetch<LyricsCatalogItem>(
      `/api/lyrics/by-title?title=${encodeURIComponent(title)}`
    )
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('[404]')) return null
    throw err
  }
}

export async function bulkSaveToLyricsDb(
  songs: { title: string; sequence: string; lyrics: string }[]
): Promise<{ saved: number }> {
  return apiFetch<{ ok: boolean; saved: number }>('/api/lyrics/bulk', {
    method: 'POST',
    body: JSON.stringify({ items: songs }),
  })
}

export async function downloadLyrics(
  title: string,
  sequence?: string
): Promise<{ found: boolean; lyrics: string }> {
  return apiFetch<{ found: boolean; lyrics: string; title: string }>('/api/lyrics/download', {
    method: 'POST',
    body: JSON.stringify({ title, sequence: sequence ?? '' }),
  })
}
