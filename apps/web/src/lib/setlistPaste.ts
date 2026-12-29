// 작업 화면 셋리스트 '목록 붙여넣기' — 카톡 등에서 받은 곡 목록을 셋리스트 곡으로 (한 줄에 한 곡).
// 줄은 캘린더와 같은 파서로 읽고(repertoire.ts), 곡은 제목으로 찾는다(find = api/lyrics.ts의 fetchLyricsByTitle —
// 곡 검색처럼 띄어쓰기만 다른 제목·합친 곡의 옛 이름·영어 제목도 찾는다).
import type { LyricsCatalogItem } from '../types/lyrics'
import type { SongEntry } from '../types/project'
import { normalizeSeq, parseRepertoireLine, type RepertoireLine } from './repertoire'

export type NewSong = Omit<SongEntry, 'id'>
/** 제목 → 가사 DB의 곡. 없으면 null, 찾다가 실패하면 던진다 */
export type FindSong = (title: string) => Promise<LyricsCatalogItem | null>

/** 줄 앞의 번호·글머리 — '1. ' '2)' '(3)' '④' '5️⃣' '- ' '• ' (카톡 목록에 흔하다). '10,000'이나 '1.5'는 아니다 */
const LIST_MARKER = /^\s*(?:\(?\d{1,2}[.)](?!\d)|[①-⑳]|\d️?⃣|[-•·*▪◦]\s)\s*/
const TRAILING_PAREN = /\s*[([][^()[\]]*[)\]]$/
/** 진행 순서의 파트 이름 — V · C · V1 · Pc · V' · Inter … ('Way Maker'의 'Maker'는 아니다) */
const PART = /^(?:[a-z]\d{0,2}'?|pc|inter|intro|outro|pre|tag|ending|bridge|verse|chorus|refrain)\d*$/i

/** 순서인지 — 한글이 없는 줄은 끝 단어가 영어 제목의 것일 수 있어('Who Am I') 파트가 둘 이상이거나 번호가 있어야 한다 */
const isSequence = (seq: string, line: string) =>
  seq.split('-').every(p => PART.test(p)) && (/[가-힣]/.test(line) || seq.includes('-') || /\d/.test(seq))

/** 한 줄을 읽는 방법 — 앞의 것부터 곡을 찾아 본다. 모르는 곡이면 첫 번째로 넣는다 */
function readings(line: string): RepertoireLine[] {
  const parsed = parseRepertoireLine(line)
  if (!parsed) return []
  const paren = line.match(/^(.*\S)\s*[([]([^()[\]]*)[)\]]$/)
  const inParen = paren ? normalizeSeq(paren[2]) : ''
  const all = [
    // '은혜 (v-c-b)' — 괄호 안이 진행 순서
    paren && inParen.includes('-') && isSequence(inParen, '') ? { title: paren[1].trim(), sequence: inParen } : null,
    // 'Way Maker' — 파서가 영어 제목의 끝 단어를 순서로 보았으면 줄 전체가 제목
    parsed.sequence && !isSequence(parsed.sequence, line) ? { title: line, sequence: '' } : null,
    parsed,
    // '은혜 (G)' · '은혜 v-c (G)' · '은혜 (G) v-c' — 괄호는 조성·작곡가 같은 메모 (곡 제목에는 괄호가 없다)
    paren ? parseRepertoireLine(paren[1]) : null,
    { title: parsed.title.replace(TRAILING_PAREN, ''), sequence: parsed.sequence },
    // '1 은혜' — 점 없는 번호
    parseRepertoireLine(line.replace(/^\d{1,2}\s+/, '')),
  ]
  const titles = new Set<string>()
  return all.filter((r): r is RepertoireLine => {
    if (!r?.title || titles.has(r.title)) return false
    titles.add(r.title)
    return true
  })
}

/** 붙여넣은 곡 하나 — nextSequence는 바로 아래 줄에 따로 적힌 순서 */
interface PastedLine {
  line: string
  nextSequence: string
}

/** 줄마다 한 곡 — 순서만 적힌 줄은 바로 위 곡의 순서다 (제목 줄 + 순서 줄로 적는 예전 레파토리 글, porr_core/repertoire.py) */
function pastedLines(text: string): PastedLine[] {
  const out: PastedLine[] = []
  for (const raw of text.split('\n')) {
    const line = raw.replace(LIST_MARKER, '').trim()
    if (!line) continue
    const above = out.at(-1)
    const sequence = normalizeSeq(line)
    if (above && !above.nextSequence && isSequence(sequence, '') && !readings(above.line)[0]?.sequence) above.nextSequence = sequence
    else out.push({ line, nextSequence: '' })
  }
  return out
}

async function songFromLine({ line, nextSequence }: PastedLine, find: FindSong): Promise<NewSong | null> {
  const ways = readings(line)
  for (const { title, sequence } of ways) {
    const item = await find(title)
    // '노래 검색해 추가'와 같다 — 제목은 곡 마스터의 것. 순서는 적힌 것이 먼저, 없으면 가사 DB의 것
    if (item) return { title: item.song_title || item.title, sequence: sequence || nextSequence || item.sequence || '', lyrics: item.lyrics ?? '' }
  }
  return ways.length ? { title: ways[0].title, sequence: ways[0].sequence || nextSequence, lyrics: '' } : null
}

/** 붙여넣은 글 → 셋리스트에 넣을 곡 (줄 순서대로). 한 줄이라도 찾다가 실패하면 던진다 — 가사 없는 곡으로 잘못 들어가지 않게 */
export async function songsFromPaste(text: string, find: FindSong): Promise<NewSong[]> {
  const found = new Map<string, ReturnType<FindSong>>()
  const findOnce: FindSong = title => {
    const known = found.get(title)
    if (known) return known
    const asked = find(title)
    found.set(title, asked)
    return asked
  }
  const songs = await Promise.all(pastedLines(text).map(line => songFromLine(line, findOnce)))
  return songs.filter((s): s is NewSong => s !== null)
}
