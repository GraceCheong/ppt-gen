import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Tag } from 'lucide-react'
import {
  applyTagDelta,
  diffTags,
  fetchAllTags,
  fetchSongTags,
  patchSongTags,
  tagKeys,
  type SongTags,
  type TagDelta,
} from '../../api/tags'
import { useAuthStore } from '../../store/authStore'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { TagInput } from './TagInput'
import { errorText } from '../../lib/errorText'

interface Variables extends TagDelta {
  title: string
}

/**
 * 레파토리 입력 화면(곡 편집기)의 태그 편집 필드 — 추가/삭제 즉시 서버에 저장한다.
 * 곡이 바뀌면 새로 마운트되도록 부모에서 key={song.id}를 준다.
 */
export function SongTagsField({ title }: { title: string }) {
  const canEdit = useAuthStore(s => s.mode === 'user')
  const qc = useQueryClient()
  const trimmed = title.trim()
  const debounced = useDebouncedValue(trimmed, 400)
  const settled = debounced === trimmed
  const [error, setError] = useState<string | null>(null)

  const { data, isLoading, isError } = useQuery({
    queryKey: tagKeys.song(debounced),
    queryFn: () => fetchSongTags(debounced),
    enabled: !!debounced,
    staleTime: 30_000,
  })

  const { data: allTags } = useQuery({
    queryKey: tagKeys.all,
    queryFn: () => fetchAllTags(),
    enabled: canEdit,
    staleTime: 60_000,
  })

  const mutation = useMutation({
    mutationFn: (v: Variables) => patchSongTags(v.title, v),
    onMutate: async (v) => {
      const key = tagKeys.song(v.title)
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<SongTags>(key)
      qc.setQueryData<SongTags>(key, old => (old ? { ...old, tags: applyTagDelta(old.tags, v) } : old))
      setError(null)
      return { key, prev }
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(ctx.key, ctx.prev)
      setError(errorText(e, '태그 저장에 실패했습니다.'))
    },
    onSuccess: (res, v) => {
      qc.setQueryData(tagKeys.song(v.title), res)
      // 같은 곡을 다른 표기(띄어쓰기·영문 부제)로 연 화면도 새로고침
      qc.invalidateQueries({
        queryKey: tagKeys.songPrefix,
        predicate: q => q.queryKey[1] !== v.title,
      })
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: tagKeys.all })
    },
  })

  const tags = data?.tags ?? []

  function handleChange(next: string[]) {
    const delta = diffTags(tags, next)
    if (!delta.add.length && !delta.remove.length) return
    mutation.mutate({ title: debounced, ...delta })
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider flex items-center gap-1">
        <Tag className="w-2.5 h-2.5" />
        <span>태그</span>
        {mutation.isPending && <Loader2 className="w-2.5 h-2.5 animate-spin text-primary-400" />}
      </label>

      {!trimmed ? (
        <p className="text-[10px] text-neutral-400">곡 제목을 입력하면 태그를 추가할 수 있어요.</p>
      ) : (
        <TagInput
          value={tags}
          onChange={handleChange}
          suggestions={allTags}
          readOnly={!canEdit}
          disabled={!settled || isLoading || isError}
          commitOnBlur
          placeholder="예: 경배, 빠른곡 (Enter로 추가)"
        />
      )}

      {trimmed && !canEdit && (
        <p className="text-[10px] text-neutral-400">로그인하면 태그를 편집할 수 있어요.</p>
      )}
      {isError && <p className="text-[10px] text-danger-500">태그를 불러오지 못했습니다.</p>}
      {error && <p className="text-[10px] text-danger-500">{error}</p>}
    </div>
  )
}
