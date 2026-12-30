// 레파토리 글 — 한 줄에 한 곡: '제목 순서' · '순서 제목' · 제목만.
// 캘린더 '셋리스트 기록'의 텍스트 일괄 붙여넣기와 작업 화면 '목록 붙여넣기'(setlistPaste.ts)가 같이 쓴다.

export interface RepertoireLine {
  title: string
  sequence: string
}

/** 'i-v-c o' → 'I-V-C-O' */
export function normalizeSeq(seq: string): string {
  const tokens = seq.trim().split(/[-\s]+/).filter(Boolean)
  if (!tokens.length) return ''
  return tokens.map(t => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase()).join('-')
}

export function parseRepertoireLine(line: string): RepertoireLine | null {
  line = line.trim()
  if (!line) return null
  const hasKorean = /[가-힣]/.test(line)
  if (hasKorean) {
    const m1 = line.match(/^([A-Za-z][A-Za-z0-9]*(?:[-][A-Za-z][A-Za-z0-9]*)*)\s+(.+)$/)
    if (m1) return { title: m1[2].trim(), sequence: normalizeSeq(m1[1]) }
    const m2 = line.match(/^(.+?)\s+([A-Za-z][A-Za-z0-9-\s]*)$/)
    if (m2 && /[가-힣]/.test(m2[1]) && !/[가-힣]/.test(m2[2]))
      return { title: m2[1].trim(), sequence: normalizeSeq(m2[2]) }
    return { title: line, sequence: '' }
  }
  const parts = line.split(/\s+/)
  if (parts.length >= 2 && /^[A-Za-z][A-Za-z0-9-]*$/.test(parts[parts.length - 1]))
    return { title: parts.slice(0, -1).join(' '), sequence: normalizeSeq(parts[parts.length - 1]) }
  return { title: line, sequence: '' }
}

export function parseRepertoireText(text: string): RepertoireLine[] {
  return text.split('\n').map(parseRepertoireLine).filter((r): r is RepertoireLine => r !== null && r.title !== '')
}
