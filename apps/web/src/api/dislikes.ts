import { apiFetch } from './client'
import type { YouTubeSource } from '../lib/youtube'

export interface DislikeItem {
  id: string
  /** 공동 순위 (1, 2, 2, 4 …) */
  rank: number
  video_id: string
  source: YouTubeSource
  url: string
  title: string
  author: string
  embeddable: boolean
  created_by_nickname: string
  created_at: string
  dislike_count: number
  disliked_by_me: boolean
  can_delete: boolean
}

export interface CreateDislikeResult {
  item: DislikeItem
  /** false면 이미 등록된 곡이라 표만 더해졌다 */
  created: boolean
  /** true면 이미 싫어요를 누른 곡이라 변화가 없다 */
  already_voted: boolean
}

export const dislikeKeys = {
  list: ['dislikes'] as const,
}

export async function fetchDislikes(): Promise<DislikeItem[]> {
  const data = await apiFetch<{ items: DislikeItem[] }>('/api/dislikes')
  return data.items
}

export async function createDislike(url: string, title = ''): Promise<CreateDislikeResult> {
  return apiFetch<CreateDislikeResult>('/api/dislikes', {
    method: 'POST',
    body: JSON.stringify({ url, title }),
  })
}

export async function setDislikeVote(id: string, voted: boolean): Promise<DislikeItem> {
  const data = await apiFetch<{ item: DislikeItem }>(
    `/api/dislikes/${encodeURIComponent(id)}/vote`,
    { method: voted ? 'PUT' : 'DELETE' },
  )
  return data.item
}

export async function deleteDislike(id: string): Promise<void> {
  await apiFetch(`/api/dislikes/${encodeURIComponent(id)}`, { method: 'DELETE' })
}
