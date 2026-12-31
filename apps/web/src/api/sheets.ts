import { apiFetch, holdReload, sessionFetch } from './client'

/** 악보·폴더에 적힌 사람 — 삭제된 회원이면 비어 있다 */
export const personName = (id: string | null) => id || '알 수 없음'

export interface SheetFile {
  id: string
  folder_id: string | null
  song_title_key: string
  display_title: string
  normalized_title: string
  key_root: string
  key_mode: string
  key_display?: string
  page_number: number
  page_count: number | null
  version: number
  original_filename: string
  stored_filename: string
  storage_path: string
  mime_type: string
  extension: string
  size_bytes: number
  sha256: string
  status: string
  uploaded_by: string
  uploaded_at: string
  updated_at: string
  deleted_by: string | null
  deleted_at: string | null
  replaced_file_id: string | null
  is_event_only: boolean
  subtitle: string
  /** 수정·휴지통·복구를 할 수 있는지 (올린 교회와 관리자만) — 검색·휴지통 목록에서만 온다 */
  can_edit?: boolean
  /** 곡 마스터(songs) 연결 — 띄어쓰기만 다른 제목('거룩 영원히'/'거룩영원히')도 같은 곡 */
  song_key?: string | null
  /** 곡 제목 (songs.display_title) — 목록 조회에서만 온다 */
  song_title?: string | null
  /** 곡 태그 — 목록 조회에서만 온다 (곡에 연결되지 않은 악보는 빈 목록) */
  tags?: string[]
  /** 검색어에 맞은 태그 — 검색할 때만 */
  matched_tags?: string[]
}

/** 악보를 곡 단위로 묶는 키 — 곡 마스터 연결이 있으면 그것, 없으면 악보 제목 키 */
export function sheetSongKey(file: SheetFile): string {
  return file.song_key || file.song_title_key
}

export interface SheetFolder {
  id: string
  parent_id: string | null
  name: string
  path: string
  status: string
  created_by: string
  created_at: string
  updated_at: string
  deleted_by: string | null
  deleted_at: string | null
  can_edit?: boolean
}

export interface UploadConflict {
  conflict: true
  existing_id: string
  title_key: string
  key_root: string
  key_mode: string
  page_number: number
  /** 있던 악보를 바꿀 수 있는지 — 다른 교회 악보면 false */
  can_replace?: boolean
}

export interface MeResponse {
  user_id: string
  is_super: boolean
}

export async function fetchSheetMe(): Promise<MeResponse> {
  return apiFetch<MeResponse>('/api/sheets/me')
}

export interface SyncStatus {
  enabled: boolean
  configured: boolean
  google_libs: boolean
  folder_id: string | null
}

export async function fetchSyncStatus(): Promise<SyncStatus> {
  return apiFetch<SyncStatus>('/api/sheets/sync/status')
}

export async function triggerSync(): Promise<{ message: string }> {
  return apiFetch('/api/sheets/sync', { method: 'POST' })
}

export async function searchSheets(params: {
  q?: string
  key_root?: string
  key_mode?: string
  folder_id?: string
  extension?: string
  is_event_only?: boolean
  has_key?: boolean
  uploaded_by?: string
  sort_by?: string
  sort_dir?: string
}): Promise<SheetFile[]> {
  const qs = new URLSearchParams()
  if (params.q) qs.set('q', params.q)
  if (params.key_root) qs.set('key_root', params.key_root)
  if (params.key_mode) qs.set('key_mode', params.key_mode)
  if (params.folder_id) qs.set('folder_id', params.folder_id)
  if (params.extension) qs.set('extension', params.extension)
  if (params.is_event_only != null) qs.set('is_event_only', String(params.is_event_only))
  if (params.has_key != null) qs.set('has_key', String(params.has_key))
  if (params.uploaded_by) qs.set('uploaded_by', params.uploaded_by)
  if (params.sort_by) qs.set('sort_by', params.sort_by)
  if (params.sort_dir) qs.set('sort_dir', params.sort_dir)
  const data = await apiFetch<{ items: SheetFile[] }>(`/api/sheets/search?${qs}`)
  return data.items
}

export async function uploadSheet(formData: FormData): Promise<SheetFile | UploadConflict> {
  const res = await sessionFetch('/api/sheets/upload', {
    method: 'POST',
    body: formData,
  })
  if (!res.ok) {
    let detail = res.statusText
    try {
      const body = await res.json()
      detail = body.detail ?? detail
    } catch {}
    throw new Error(`[${res.status}] ${detail}`)
  }
  return res.json()
}

export async function getSheet(fileId: string): Promise<SheetFile> {
  return apiFetch<SheetFile>(`/api/sheets/${fileId}`)
}

/** 파일을 받아 저장한다. 다 받을 때까지 탭을 스스로 새로 열지 않는다 */
function saveFile(path: string, fallbackName: string): Promise<void> {
  return holdReload((async () => {
    const res = await sessionFetch(path)
    if (!res.ok) throw new Error(`[${res.status}] 다운로드 실패`)
    const disposition = res.headers.get('Content-Disposition') ?? ''
    const match = disposition.match(/filename="(.+?)"/)
    const filename = match ? match[1] : fallbackName
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    URL.revokeObjectURL(url)
  })())
}

export function downloadSheetFile(fileId: string): Promise<void> {
  return saveFile(`/api/sheets/${fileId}/download`, 'download')
}

export async function deleteSheet(fileId: string): Promise<void> {
  await apiFetch(`/api/sheets/${fileId}`, { method: 'DELETE' })
}

export async function restoreSheet(fileId: string): Promise<SheetFile | { conflict: true; conflicting_id: string }> {
  return apiFetch(`/api/sheets/${fileId}/restore`, { method: 'POST' })
}

export async function permanentDeleteSheet(fileId: string): Promise<void> {
  await apiFetch(`/api/sheets/${fileId}/permanent`, { method: 'DELETE' })
}

export async function listTrash(q?: string): Promise<SheetFile[]> {
  const qs = q ? `?q=${encodeURIComponent(q)}` : ''
  const data = await apiFetch<{ items: SheetFile[] }>(`/api/sheets/trash${qs}`)
  return data.items
}

export async function listFolders(parentId?: string | null): Promise<SheetFolder[]> {
  const qs = parentId ? `?parent_id=${encodeURIComponent(parentId)}` : ''
  const data = await apiFetch<{ items: SheetFolder[] }>(`/api/sheets/folders${qs}`)
  return data.items
}

export async function createFolder(name: string, parentId?: string | null): Promise<SheetFolder> {
  return apiFetch<SheetFolder>('/api/sheets/folders', {
    method: 'POST',
    body: JSON.stringify({ name, parent_id: parentId ?? null }),
  })
}

export async function renameFolder(folderId: string, name: string): Promise<SheetFolder> {
  return apiFetch<SheetFolder>(`/api/sheets/folders/${folderId}`, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  })
}

export async function deleteFolder(folderId: string): Promise<void> {
  await apiFetch(`/api/sheets/folders/${folderId}`, { method: 'DELETE' })
}

export async function restoreFolder(folderId: string): Promise<void> {
  await apiFetch(`/api/sheets/folders/${folderId}/restore`, { method: 'POST' })
}

export async function permanentDeleteFolder(folderId: string): Promise<void> {
  await apiFetch(`/api/sheets/folders/${folderId}/permanent`, { method: 'DELETE' })
}

export async function getSheetsBySong(titleKey: string): Promise<SheetFile[]> {
  const data = await apiFetch<{ items: SheetFile[] }>(`/api/sheets/by-song/${encodeURIComponent(titleKey)}`)
  return data.items
}

/** 작업 화면의 악보 — 어느 교회에서나 기준 교회(서울중앙) 것. canUpload는 기준 교회 회원만 */
export async function fetchSheetsByTitle(title: string): Promise<{ items: SheetFile[]; canUpload: boolean }> {
  const data = await apiFetch<{ items: SheetFile[]; can_upload: boolean }>(`/api/sheets/by-title?title=${encodeURIComponent(title)}`)
  return { items: data.items, canUpload: data.can_upload }
}

/** 우리 교회 악보 드라이브 — none(신청 전) · pending(승인 대기) · approved */
export interface ChurchDrive {
  status: 'none' | 'pending' | 'approved'
  folder_url: string
  /** 앱에서 올린 악보를 폴더에 넣으려면 편집자로 추가할 서버의 Google 계정 — 모르면 '' */
  server_account: string
}

export async function fetchChurchDrive(): Promise<ChurchDrive> {
  return apiFetch<ChurchDrive>('/api/sheets/drive')
}

export async function requestChurchDrive(url: string): Promise<void> {
  await apiFetch('/api/sheets/drive', { method: 'POST', body: JSON.stringify({ url }) })
}

export async function getSheetsByTitles(
  titleKeys: string[]
): Promise<Record<string, (SheetFile & { key_display: string })[]>> {
  return apiFetch('/api/sheets/by-titles', {
    method: 'POST',
    body: JSON.stringify({ title_keys: titleKeys }),
  })
}

export function downloadSheetsBySongKey(
  titleKey: string,
  keyRoot: string,
  keyMode: string
): Promise<void> {
  const qs = new URLSearchParams({ key_root: keyRoot, key_mode: keyMode })
  return saveFile(`/api/sheets/by-song/${encodeURIComponent(titleKey)}/download?${qs}`, 'sheets.zip')
}
