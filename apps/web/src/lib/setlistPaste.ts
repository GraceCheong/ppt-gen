// 작업 화면 셋리스트 '목록 붙여넣기' — 카톡 등에서 받은 곡 목록을 셋리스트 곡으로 (한 줄에 한 곡).
// 줄은 캘린더와 같은 파서로 읽고(repertoire.ts), 곡은 제목으로 찾는다(find = api/lyrics.ts의 fetchLyricsByTitle —
// 곡 검색처럼 띄어쓰기만 다른 제목·합친 곡의 옛 이름·영어 제목도 찾는다).
//
// 조성·괄호 메모는 찾기 전에 뗀다. 서버는 제목의 ', ' 뒤에 영문자가 둘 이상이면 그 뒤를 영어 제목으로 보아서
// (lyrics_service.split_display_title) '예배합니다, 기도합니다 (Am)'을 그대로 물으면 다른 곡 '예배합니다'가 온다.
// 모르는 곡도 메모를 뗀 제목으로 넣는다 — '은혜 (G)'로 저장하면 곡 마스터에 곡이 하나 더 생긴다.
import type { LyricsCatalogItem } from '../types/lyrics'
import type { SongEntry } from '../types/project'
import { normalizeSeq, parseRepertoireLine, type RepertoireLine } from './repertoire'

export type NewSong = Omit<SongEntry, 'id'>
/** 제목 → 가사 DB의 곡. 없으면 null, 찾다가 실패하면 던진다 */
export type FindSong = (title: string) => Promise<LyricsCatalogItem | null>

const HANGUL = /[가-힣]/
/** 줄 앞의 번호·글머리 — '1. ' '2)' '(3)' '④' '5️⃣' '- ' '• ' (카톡 목록에 흔하다). '10,000'이나 '1.5'는 아니다 */
const LIST_MARKER = /^\s*(?:\(?\d{1,2}[.)](?!\d)|[①-⑳]|\d️?⃣|[-•·*▪◦]\s)\s*/
/** 끝의 괄호 — '(G)' '(손경민)' '(v-c-b)'. 곡 제목에는 괄호가 없다 */
const PAREN_AT_END = /^(.*?)\s*[([]([^()[\]]*)[)\]]$/

const KEY_WORD = '(?:[Kk][Ee][Yy]|키|코드)'
/** 조성 — 'Bb' 'F#m' 'Am' 'G' 'G키' 'Key: C'. 홀로 쓴 A~E는 파트 이름이기도 해서 여기 없다 (cleanSequence가 본다) */
const KEY = `(?:${KEY_WORD}\\s*(?:of\\s*)?[:=]?\\s*[A-Ga-g][#♯♭b]?m?|[A-Ga-g][#♯♭b]?m?\\s*${KEY_WORD}|[A-G][#♯♭b]m?|[A-G]m|[a-g][#♯♭]m?|[FGfg])`
const SEPARATORS = '[\\s\\-–—:·/|,]*'
const KEY_AT_END = new RegExp(`(?:^|[\\s,])${SEPARATORS}${KEY}$`)
// 앞의 괄호 안이면 'C'도 조성이다 — '(C) 은혜'
const KEY_AT_START = new RegExp(`^(?:[([]\\s*(?:${KEY}|[A-Ga-g])\\s*[)\\]]|${KEY}(?=[\\s,:]))${SEPARATORS}`)
const EDGE_SEPARATORS = new RegExp(`^${SEPARATORS}|${SEPARATORS}$`, 'g')
/** '은혜 v-c-b D' — '-'로 이은 순서 뒤에 띄어 쓴 글자 하나는 조성 */
const KEY_AFTER_SEQUENCE = /(\s\S+-\S+)\s+[A-G]$/

/** 진행 순서의 파트 이름 — V · C · V1 · Pc · V' · Inter … ('Way Maker'의 'Maker'는 아니다) */
const PART_NAME = "(?:[a-z]\\d{0,2}'?|pc|inter|intro|outro|pre|post|tag|end|ending|bridge|verse|chorus|refrain|solo|vamp|break|coda)\\d*"
const PART = new RegExp(`^${PART_NAME}$`, 'i')
/** 파트 이름이 둘 이상 이어진 것 — 'v-c-b' · 'v c b' */
const PARTS = `${PART_NAME}(?:[\\s-]+${PART_NAME})+`
const PARTS_THEN_TITLE = new RegExp(`^(${PARTS})\\s+(.+)$`, 'i')
const TITLE_THEN_PARTS = new RegExp(`^(.+?)\\s+(${PARTS})$`, 'i')

/** 순서인지 — 한글이 없는 줄은 끝 단어가 영어 제목의 것일 수 있어('Who Am I') 파트가 둘 이상이거나 번호가 있어야 한다 */
const isSequence = (seq: string, line: string) =>
  seq.split('-').every(p => PART.test(p)) && (HANGUL.test(line) || seq.includes('-') || /\d/.test(seq))

/** 순서 앞뒤에 붙은 조성을 뗀다 — 'Bb-V-C' → 'V-C'. 한 글자만 남은 A~E도 조성이다: 기록된 셋리스트 순서는 모두 두 파트 이상이다 */
function cleanSequence(sequence: string): string {
  const isKey = (p: string) => /^(?:[A-G][b#♯♭]m?|[A-G]m|[FG])$/.test(p)
  let parts = sequence.split('-').filter(Boolean)
  while (parts.length && isKey(parts[0])) parts = parts.slice(1)
  while (parts.length && isKey(parts[parts.length - 1])) parts = parts.slice(0, -1)
  return parts.length === 1 && /^[A-E]$/.test(parts[0]) ? '' : parts.join('-')
}

/** 끝의 괄호(안이 진행 순서면 sequence로)와 앞뒤의 조성을 뗀 글 */
function withoutMemo(line: string): { text: string; sequence: string } {
  const korean = HANGUL.test(line)
  let text = line.trim()
  let sequence = ''
  for (;;) {
    const paren = text.match(PAREN_AT_END)
    if (paren) {
      const inside = cleanSequence(normalizeSeq(paren[2]))
      if (!sequence && inside.includes('-') && isSequence(inside, '')) sequence = inside
      text = paren[1].trim()
      continue
    }
    const key = text.match(KEY_AT_END) ?? text.match(KEY_AT_START)
    // 한글이 없는 줄의 'Am'은 영어 단어일 수 있다 ('Here I Am')
    if (key && (korean || !/^[^A-Za-z]*am[^A-Za-z]*$/i.test(key[0]))) {
      const at = key.index ?? 0
      text = (text.slice(0, at) + text.slice(at + key[0].length)).trim()
      continue
    }
    const afterSequence = text.match(KEY_AFTER_SEQUENCE)
    if (afterSequence && isSequence(normalizeSeq(afterSequence[1]), '')) {
      text = text.slice(0, -1).trim()
      continue
    }
    return { text, sequence }
  }
}

/** 한 줄을 읽는 방법 — 앞의 것부터 곡을 찾아 본다. 모르는 곡이면 첫 번째로 넣는다. 조성·메모만 있는 줄은 빈 목록 */
function readings(line: string): RepertoireLine[] {
  const { text, sequence: inParen } = withoutMemo(line)
  const korean = HANGUL.test(text)
  const read = (from: string): RepertoireLine & { mistaken: boolean } | null => {
    const parsed = parseRepertoireLine(from)
    if (!parsed) return null
    const cleaned = cleanSequence(parsed.sequence)
    const real = isSequence(cleaned, from)
    const title = withoutMemo(parsed.title).text || parsed.title  // '은혜 (G) v-c' · '은혜 F# v-c'
    return {
      title: (parsed.sequence && title.replace(EDGE_SEPARATORS, '')) || title,  // '은혜 - v-c' · '은혜, C'
      sequence: inParen || (real ? cleaned : ''),
      // 파서가 순서로 본 말이 순서가 아니다 — 제목의 일부일 수 있다 ('Way Maker' · '살아계신 주 Because He Lives')
      mistaken: !!parsed.sequence && !real && (!korean || !!cleaned),
    }
  }
  const main = read(text)
  if (!main) return []
  // 한글이 없는 줄 — 'v-c Born again' · 'Born again v c b' (파서는 끝의 한 단어만 순서로 읽는다)
  const front = korean ? null : text.match(PARTS_THEN_TITLE)
  const back = korean ? null : text.match(TITLE_THEN_PARTS)
  const all = [
    front ? { title: front[2], sequence: inParen || cleanSequence(normalizeSeq(front[1])) } : null,
    back ? { title: back[1], sequence: inParen || cleanSequence(normalizeSeq(back[2])) } : null,
    main.mistaken ? { title: text, sequence: inParen } : null,
    main,
    read(text.replace(/^\d{1,2}\s+/, '')),  // '1 은혜' — 점 없는 번호
  ]
  const titles = new Set<string>()
  return all.flatMap(r => {
    if (!r?.title || titles.has(r.title)) return []
    titles.add(r.title)
    return [{ title: r.title, sequence: r.sequence }]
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
    const bare = withoutMemo(line)
    const sequence = bare.text ? cleanSequence(normalizeSeq(bare.text)) : bare.sequence
    const above = out.at(-1)
    if (above && !above.nextSequence && isSequence(sequence, '') && !readings(above.line)[0]?.sequence) above.nextSequence = sequence
    else if (bare.text && !/^[A-Za-z]$/.test(bare.text)) out.push({ line, nextSequence: '' })  // 조성·메모만 적힌 줄은 곡이 아니다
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
