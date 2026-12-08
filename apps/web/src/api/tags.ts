import { apiFetch } from './client'

export interface TagCount {
  tag: string
  count: number
}

export interface SongTags {
  title: string
  song_key: string
  tags: string[]
}

export interface TagDelta {
  add: string[]
  remove: string[]
}

/** 서버 song_tag_service와 같은 제한 */
export const TAG_MAX_LENGTH = 20
export const TAGS_PER_SONG_MAX = 15

export const tagKeys = {
  all: ['tags'] as const,
  songPrefix: ['song-tags'] as const,
  song: (title: string) => ['song-tags', title.trim()] as const,
}

export async function fetchAllTags(limit = 100): Promise<TagCount[]> {
  const data = await apiFetch<{ items: TagCount[] }>(`/api/tags?limit=${limit}`)
  return data.items
}

export async function fetchSongTags(title: string): Promise<SongTags> {
  return apiFetch<SongTags>(`/api/songs/tags?title=${encodeURIComponent(title)}`)
}

/** 증분 수정 — 보지 못한 태그를 지우지 않도록 전체 교체 대신 add/remove만 보낸다. */
export async function patchSongTags(title: string, delta: Partial<TagDelta>): Promise<SongTags> {
  return apiFetch<SongTags>('/api/songs/tags', {
    method: 'PATCH',
    body: JSON.stringify({ title, add: delta.add ?? [], remove: delta.remove ?? [] }),
  })
}

/** 서버 normalize_tag와 같은 규칙 (NFC, 쉼표·연속 공백 → 공백, 앞쪽 '#' 제거) */
export function normalizeTag(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/,/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^#+/, '')
    .trim()
}

/** SQLite COLLATE NOCASE와 같은 비교 (ASCII 대소문자만 무시) */
function nocase(tag: string): string {
  return tag.replace(/[A-Z]/g, c => c.toLowerCase())
}

export function sameTag(a: string, b: string): boolean {
  return nocase(a) === nocase(b)
}

export function hasTag(tags: string[], tag: string): boolean {
  return tags.some(t => sameTag(t, tag))
}

/** base → next 로 가는 add/remove */
export function diffTags(base: string[], next: string[]): TagDelta {
  return {
    add: next.filter(t => !hasTag(base, t)),
    remove: base.filter(t => !hasTag(next, t)),
  }
}

/** 서버와 같은 순서로 적용: remove 먼저, 그다음 add */
export function applyTagDelta(tags: string[], delta: TagDelta): string[] {
  const kept = tags.filter(t => !hasTag(delta.remove, t))
  for (const t of delta.add) if (!hasTag(kept, t)) kept.push(t)
  return kept
}
