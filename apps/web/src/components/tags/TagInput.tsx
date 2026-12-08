import { useId, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { hasTag, normalizeTag, TAG_MAX_LENGTH, TAGS_PER_SONG_MAX, type TagCount } from '../../api/tags'

const SUGGESTION_LIMIT = 8

interface TagInputProps {
  value: string[]
  onChange: (next: string[]) => void
  /** 자동완성 후보 (사용 많은 순) */
  suggestions?: TagCount[]
  readOnly?: boolean
  disabled?: boolean
  placeholder?: string
  maxTags?: number
  /** 포커스를 잃을 때 입력 중인 텍스트를 태그로 확정 */
  commitOnBlur?: boolean
  id?: string
}

/**
 * 칩 형태 태그 입력 — Enter/쉼표로 추가, × 로 삭제, 자동완성(↑↓ Enter Esc).
 * 한글 IME 조합 중 Enter는 무시해 마지막 글자가 따로 태그가 되는 문제를 막는다.
 */
export function TagInput({
  value,
  onChange,
  suggestions = [],
  readOnly = false,
  disabled = false,
  placeholder = '태그 입력 후 Enter',
  maxTags = TAGS_PER_SONG_MAX,
  commitOnBlur = false,
  id,
}: TagInputProps) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [hint, setHint] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listId = useId()
  const full = value.length >= maxTags

  const matches = useMemo(() => {
    const q = normalizeTag(text).toLowerCase()
    return suggestions
      .filter(s => !hasTag(value, s.tag))
      .filter(s => !q || s.tag.toLowerCase().includes(q))
      .slice(0, SUGGESTION_LIMIT)
  }, [suggestions, value, text])

  const showList = open && !readOnly && !disabled && !full && matches.length > 0

  function addTags(raw: string[]) {
    const next = [...value]
    let tooLong = false
    let overLimit = false
    for (const r of raw) {
      const tag = normalizeTag(r)
      if (!tag || hasTag(next, tag)) continue
      if (tag.length > TAG_MAX_LENGTH) { tooLong = true; continue }
      if (next.length >= maxTags) { overLimit = true; break }
      next.push(tag)
    }
    setHint(
      tooLong ? `태그는 ${TAG_MAX_LENGTH}자 이하로 입력해 주세요.`
      : overLimit ? `태그는 최대 ${maxTags}개까지 추가할 수 있어요.`
      : null,
    )
    if (next.length !== value.length) onChange(next)
  }

  function commitText() {
    if (!text.trim()) return
    addTags([text])
    setText('')
    setActive(-1)
  }

  function pick(tag: string) {
    addTags([tag])
    setText('')
    setActive(-1)
    inputRef.current?.focus()
  }

  function removeTag(tag: string) {
    onChange(value.filter(t => t !== tag))
    setHint(null)
  }

  function handleTextChange(next: string) {
    // 쉼표(붙여넣기 포함)가 들어오면 앞부분은 태그로 확정하고 마지막 조각만 입력창에 남긴다
    if (next.includes(',')) {
      const parts = next.split(',')
      const rest = parts.pop() ?? ''
      addTags(parts)
      setText(rest)
    } else {
      setText(next)
      if (hint) setHint(null)
    }
    setOpen(true)
    setActive(-1)
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'ArrowDown' && matches.length > 0) {
      e.preventDefault()
      setOpen(true)
      setActive(i => (i + 1) % matches.length)
    } else if (e.key === 'ArrowUp' && matches.length > 0) {
      e.preventDefault()
      setOpen(true)
      setActive(i => (i <= 0 ? matches.length - 1 : i - 1))
    } else if (e.key === 'Escape' && showList) {
      e.preventDefault()
      setOpen(false)
      setActive(-1)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (showList && active >= 0 && active < matches.length) pick(matches[active].tag)
      else commitText()
    }
  }

  return (
    <div className="relative">
      <div
        className={`flex flex-wrap items-center gap-1.5 min-h-9 w-full border border-neutral-200 rounded-lg px-2 py-1.5 transition-all
          ${readOnly ? 'bg-neutral-50/50' : 'bg-neutral-50/50 hover:bg-neutral-50 focus-within:bg-white focus-within:border-primary-500 focus-within:ring-2 focus-within:ring-primary-100 cursor-text'}
          ${disabled ? 'opacity-60' : ''}`}
        onClick={() => inputRef.current?.focus()}
      >
        {value.map(tag => (
          <span
            key={tag}
            className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-primary-700 bg-primary-50 border border-primary-100 rounded-md pl-1.5 pr-1 py-0.5 select-none"
          >
            <span className="text-primary-400">#</span>
            {tag}
            {!readOnly && (
              <button
                type="button"
                disabled={disabled}
                onClick={e => { e.stopPropagation(); removeTag(tag) }}
                aria-label={`${tag} 태그 삭제`}
                title="태그 삭제"
                className="ml-0.5 rounded p-0.5 text-primary-400 hover:text-danger-500 hover:bg-white transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            )}
          </span>
        ))}

        {readOnly && value.length === 0 && (
          <span className="text-[11px] text-neutral-400 px-0.5">태그 없음</span>
        )}

        {!readOnly && !full && (
          <input
            ref={inputRef}
            id={id}
            type="text"
            value={text}
            disabled={disabled}
            onChange={e => handleTextChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onFocus={() => setOpen(true)}
            onBlur={() => {
              if (commitOnBlur) commitText()
              setOpen(false)
              setActive(-1)
            }}
            placeholder={value.length ? '' : placeholder}
            role="combobox"
            aria-expanded={showList}
            aria-controls={listId}
            aria-autocomplete="list"
            className="flex-1 min-w-[6rem] bg-transparent outline-none text-xs py-0.5 text-neutral-800 placeholder:text-neutral-400 disabled:cursor-not-allowed"
          />
        )}

        {!readOnly && full && (
          <span className="text-[10px] text-neutral-400 px-0.5">최대 {maxTags}개</span>
        )}
      </div>

      {showList && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-30 mt-1 w-full max-h-48 overflow-y-auto bg-white border border-neutral-200 rounded-lg shadow-lg py-1"
        >
          {matches.map((s, i) => (
            <li
              key={s.tag}
              role="option"
              aria-selected={i === active}
              onMouseDown={e => e.preventDefault()}
              onClick={() => pick(s.tag)}
              onMouseEnter={() => setActive(i)}
              className={`flex items-center justify-between gap-2 px-3 py-1.5 text-xs cursor-pointer
                ${i === active ? 'bg-primary-50 text-primary-700' : 'text-neutral-700'}`}
            >
              <span className="truncate">#{s.tag}</span>
              <span className="text-[10px] text-neutral-400 shrink-0">{s.count}곡</span>
            </li>
          ))}
        </ul>
      )}

      {hint && <p className="text-[10px] text-warning-600 mt-1">{hint}</p>}
    </div>
  )
}
