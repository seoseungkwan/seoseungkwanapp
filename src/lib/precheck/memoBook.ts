import { jsonbBytes } from '@/lib/payload/jsonbText'
import type { DateRange } from '@/types/dates'
import { MEMO_BOOK_LIMITS, type MemoBook, type MemoBookGroup, type MemoBookMemo } from '@/types/memoBook'
import type { CatalogKind, History, HospitalCatalog } from '@/types/precheck'
import { personalTest } from './memo/learn'

// 그 의원 지난 메모 한 장(specs/memo-book design.md 1-3, REQ-10501). 순수 함수만 있다 [환자 자료 구역]
// 12개월 이력의 비트 청구메모를 같은 글끼리 모아, 서로 다른 환자 2명 이상에게 쓴 글만 글 그대로 싣고(개인정보 모양 · 금지어가 든 글은 뺌)
// 1명뿐인 글은 개수만 센다. 차트번호 · 진료 날짜는 세는 데만 쓰고 결과에 넣지 않는다. 결과의 날짜는 range · focus 네 값뿐이다

export type MemoBookInput = {
  history: History
  catalog: HospitalCatalog
  /** 이력 기간(historyRange) */
  range: DateRange
  /** 불러온 기간(period) */
  focus: DateRange
  /** 불러온 기간 환자의 이름 · 차트번호(Worker가 고른다). 2명 이상 글에 들면 그 글을 뺀다 */
  forbidden: readonly string[]
}

/** 장에 실을 수 있는 처방 코드 모양(서버 쪽 장 검사와 같은 모양): 영문 대문자 · 숫자로 시작, 점 · 줄표까지 20자. 아닌 코드는 묶음 열쇠에 넣지 않는다 */
export const MEMO_BOOK_CODE = /^[0-9A-Z][0-9A-Z.-]{0,19}$/

// 연도 든 날짜 모양(design.md 1-3 2번, 차례대로 바꾼다). 연도 없는 11/3 · 11월 3일 · 레벨 4/5는 그대로 둔다
const M = '(?:0?[1-9]|1[0-2])'
const D = '(?:0?[1-9]|[12]\\d|3[01])'
const DATE_SHAPES: readonly RegExp[] = [
  new RegExp(`\\b(?:19|20)?\\d{2}\\s*년\\s*${M}\\s*월\\s*${D}\\s*일`, 'g'),
  new RegExp(`\\b(?:19|20)\\d{2}[-./]\\s?${M}[-./]\\s?${D}\\b\\.?`, 'g'),
  /\b20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\b/g,
  new RegExp(`\\b\\d{2}\\.\\s?${M}\\.\\s?${D}\\b\\.?`, 'g'),
]
const DATE_MARK = '{날짜}'

/** 묶음 열쇠에 드는 처방 종류와 차례(시술 먼저) */
const KIND_RANK: Partial<Record<CatalogKind, number>> = { procedure: 0, drug: 1 }

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** max자까지 자른다. 서로게이트 쌍 가운데서 끊지 않는다(DB jsonb가 짝 잃은 서로게이트를 받지 않는다) */
function cut(text: string, max: number): string {
  if (text.length <= max) return text
  const last = text.charCodeAt(max - 1)
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max)
}

/** 메모 글 맞추기: 줄바꿈 \n · 줄 끝 공백 지움 · 앞뒤 빈 줄 지움 · 연도 든 날짜는 {날짜} · 500자까지 */
function memoText(raw: string): string {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n').map((line) => line.trimEnd())
  let start = 0
  let end = lines.length
  while (start < end && !lines[start]) start += 1
  while (end > start && !lines[end - 1]) end -= 1
  let text = lines.slice(start, end).join('\n')
  for (const shape of DATE_SHAPES) text = text.replace(shape, DATE_MARK)
  return cut(text, MEMO_BOOK_LIMITS.text)
}

type CatalogEntry = { kind: CatalogKind; name: string }

/** 처방 목록 표: 대문자 코드 → 첫 줄의 종류 · 이름 */
function catalogTable(catalog: HospitalCatalog): Map<string, CatalogEntry> {
  const table = new Map<string, CatalogEntry>()
  for (const code of catalog.codes) {
    const key = code.code.toUpperCase()
    if (!table.has(key)) table.set(key, { kind: code.kind, name: code.name })
  }
  return table
}

/** 글의 코드 모음(AC-10501.4): 진료 날 n의 ceil(0.8n) 이상 날에 나온 시술 · 약 코드. 시술 먼저, 같은 종류는 코드 차례, 6개까지 */
function commonCodes(days: readonly (readonly string[])[], table: ReadonlyMap<string, CatalogEntry>): string[] {
  const seen = new Map<string, number>()
  for (const codes of days) for (const code of new Set(codes)) seen.set(code, (seen.get(code) ?? 0) + 1)
  const need = Math.ceil((days.length * 4) / 5)
  const rank = (code: string) => KIND_RANK[table.get(code)?.kind ?? 'unknown']
  return [...seen]
    .filter(([code, count]) => count >= need && rank(code) !== undefined && MEMO_BOOK_CODE.test(code))
    .map(([code]) => code)
    .sort((a, b) => (rank(a) ?? 0) - (rank(b) ?? 0) || byText(a, b))
    .slice(0, MEMO_BOOK_LIMITS.codes)
}

/** 같은 글 하나: 진료 날마다 그날 코드 모음 · 쓴 차트 */
type Written = { days: string[][]; charts: Set<string> }
/** 만드는 동안의 묶음 */
type Draft = { key: string; codes: string[]; memos: MemoBookMemo[]; seen: number; once: { k: number; v: number }; charts: Set<string> }

/** 한 명 글이 갈 묶음 고르기(AC-10501.5): 코드 많은 → 보이는 글 진료 수 많은 → 열쇠 차례 앞 */
const better = (a: Draft, b: Draft) =>
  a.codes.length !== b.codes.length ? a.codes.length > b.codes.length : a.seen !== b.seen ? a.seen > b.seen : byText(a.key, b.key) < 0

/** 크기 줄이기(design.md 1-3 9번): jsonb 글 바이트가 한도를 넘으면 진료 수 적은 글(같으면 뒤 묶음 · 뒤 글)부터 빼서 그 묶음 extra로 센다 */
function fitBytes(book: MemoBook): void {
  let bytes = jsonbBytes(book)
  if (bytes <= MEMO_BOOK_LIMITS.bytes) return
  const order = book.groups
    .flatMap((group, g) => group.memos.map((memo, i) => ({ group, g, i, memo })))
    .sort((a, b) => a.memo.v - b.memo.v || b.g - a.g || b.i - a.i)
  const dropped = new Set<MemoBookMemo>()
  let next = 0
  while (bytes > MEMO_BOOK_LIMITS.bytes && next < order.length) {
    // 뺄 때마다 다시 재지 않고 뺀 글의 바이트(배열의 ', ' 포함)를 빼 가며 센다. 다 뺀 뒤 한 번 더 잰다(extra 자릿수 같은 몇 바이트)
    while (bytes > MEMO_BOOK_LIMITS.bytes && next < order.length) {
      const { group, memo } = order[next]
      next += 1
      dropped.add(memo)
      group.extra += 1
      bytes -= jsonbBytes(memo) + 2
    }
    for (const group of book.groups) group.memos = group.memos.filter((memo) => !dropped.has(memo))
    bytes = jsonbBytes(book)
  }
}

/** 지난 메모 한 장 만들기(AC-10501.1~.7). 실은 묶음이 없으면 null */
export function buildMemoBook(input: MemoBookInput): MemoBook | null {
  const table = catalogTable(input.catalog)

  // 1. 같은 글끼리 모으기(메모가 빈 날은 세지 않는다)
  const written = new Map<string, Written>()
  for (const [chart, days] of input.history) {
    for (const { codes, memo } of days.values()) {
      const text = memoText(memo)
      if (!text) continue
      const entry = written.get(text) ?? { days: [], charts: new Set<string>() }
      entry.days.push(codes)
      entry.charts.add(chart)
      written.set(text, entry)
    }
  }

  // 2. 2명 이상 글: 개인정보면 버리고(세지 않음), 아니면 코드 모음 열쇠로 묶는다
  const isPersonal = personalTest(input.forbidden)
  const drafts = new Map<string, Draft>()
  const draftOf = (codes: string[]) => {
    const key = codes.join('+')
    const known = drafts.get(key)
    if (known) return known
    const draft: Draft = { key, codes, memos: [], seen: 0, once: { k: 0, v: 0 }, charts: new Set() }
    drafts.set(key, draft)
    return draft
  }
  const singles: Written[] = []
  for (const [t, entry] of written) {
    if (entry.charts.size < 2) {
      singles.push(entry)
      continue
    }
    if (isPersonal(t)) continue
    const draft = draftOf(commonCodes(entry.days, table))
    draft.memos.push({ t, v: entry.days.length, p: entry.charts.size })
    draft.seen += entry.days.length
    for (const chart of entry.charts) draft.charts.add(chart)
  }

  // 3. 1명 글(검사 없음): 묶음 코드 ⊆ 그 글 코드 모음인 보이는 글 묶음 가운데 가장 맞는 묶음, 없으면 빈 열쇠 묶음
  const visible = [...drafts.values()]
  const placed = new Map<string, Draft>()
  for (const entry of singles) {
    const codes = commonCodes(entry.days, table)
    const key = codes.join('+')
    let target = placed.get(key)
    if (!target) {
      const have = new Set(codes)
      for (const draft of visible) if (draft.codes.every((code) => have.has(code)) && (!target || better(draft, target))) target = draft
      target ??= draftOf([])
      placed.set(key, target)
    }
    target.once.k += 1
    target.once.v += entry.days.length
    for (const chart of entry.charts) target.charts.add(chart)
  }

  // 4. 차례 · 한도: 묶음 v↓ → 열쇠, 120개까지. 묶음 안 글 v↓ → p↓ → 글, 묶음마다 30개 · 모두 1,500개까지(묶음 차례대로)
  const ranked = [...drafts.values()]
    .map((draft) => ({ draft, v: draft.seen + draft.once.v }))
    .sort((a, b) => b.v - a.v || byText(a.draft.key, b.draft.key))
  const loaded = ranked.slice(0, MEMO_BOOK_LIMITS.groups)
  if (!loaded.length) return null
  let room = MEMO_BOOK_LIMITS.memos
  const groups = loaded.map(({ draft, v }): MemoBookGroup => {
    const memos = [...draft.memos].sort((a, b) => b.v - a.v || b.p - a.p || byText(a.t, b.t))
    const take = Math.min(memos.length, MEMO_BOOK_LIMITS.memosPerGroup, room)
    room -= take
    return {
      codes: draft.codes.map((c) => ({ c, n: cut(table.get(c)?.name ?? '', MEMO_BOOK_LIMITS.name) })),
      v,
      p: draft.charts.size,
      memos: memos.slice(0, take),
      once: { k: draft.once.k, v: draft.once.v },
      extra: memos.length - take,
    }
  })

  const book: MemoBook = {
    v: 1,
    from: input.range.from,
    to: input.range.to,
    focusFrom: input.focus.from,
    focusTo: input.focus.to,
    memoVisits: groups.reduce((sum, group) => sum + group.v, 0),
    groups,
    extraGroups: ranked.length - loaded.length,
  }
  fitBytes(book)
  return book
}
