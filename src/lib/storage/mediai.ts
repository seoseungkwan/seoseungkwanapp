import { supabaseBrowser } from '@/lib/supabase/browser'
import { privacyProblem } from '@/lib/worklog/notes'
import type { ErrorCode } from '@/types/errors'
import type {
  Cite,
  ComputerStore,
  DocRow,
  IndexedSection,
  LeftRow,
  Mine,
  NextJob,
  NoteRow,
  Section,
  SectionDraft,
  TopTitle,
  Verdict,
  VerdictKind,
} from '@/types/mediai'

// MediAi 저장 (specs/mediai design.md 6절, REQ-13001, ADR-079). 브라우저 Supabase 클라이언트로만 한다(ADR-004).
// 메뉴얼 글은 표 둘(mediai_docs · mediai_sections)에서 읽고, 나머지는 모두 정의자 함수로만 읽고 쓴다
// (supabase/migrations/20261213100000_mediai.sql, 권한은 supabase/mediai.rls.test.ts가 증명).
// 대화로 묻기(specs/mediai-chat design.md 5-1절): 질문과 함께 앞 대화(context)를 보내고, 답의 알아들은 말(heard) · 답 종류 route를 읽는다
// (supabase/migrations/20261218090000_mediai_chat.sql, supabase/mediai-chat.rls.test.ts).
// 개인정보 모양(전화 · 주민번호 · 메일)이 든 질문 · 앞 대화 글은 보내지 않는다. 화면이 먼저 막고 여기서 한 번 더 본다.
// 받은 값은 모양을 검사한다: 목록은 틀린 줄만 버리고, 하나뿐인 답은 틀리면 실패다. 실패는 MediaiError(번호) 하나이고
// Supabase 오류 글 · 질문 · 답 · 메뉴얼 글은 옮기지 않는다. 콘솔 · 브라우저 저장소를 쓰지 않는다

export type MediaiErrorCode = Extract<ErrorCode, `E-MEDIAI-${string}`>

export class MediaiError extends Error {
  readonly code: MediaiErrorCode
  constructor(code: MediaiErrorCode) {
    super(code)
    this.code = code
    this.name = 'MediaiError'
  }
}

type Reply = { data: unknown; error: unknown; status: number }
type Rec = Record<string, unknown>

const PAGE_ROWS = 1000 // Supabase 답은 한 번에 1,000줄까지
const INDEX_PAGE = 200 // mediai_index 한 쪽
const DAY_LIMIT = 'P0429' // mediai_ask: 한 사람이 하루 200번
const DENIED = '42501'
const REFUSED = '22023' // 값의 모양이 틀림
const QUESTION_MAX = 300 // 질문 글 · 앞 대화 한 줄(DB mediai_words)
const CONTEXT_MAX = 600 // 앞 대화를 줄바꿈으로 이은 글(DB char_length(context) <= 600)

const isRecord = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)
const isFilled = (v: unknown): v is string => typeof v === 'string' && v !== ''
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const isTime = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v))
const isVerdictKind = (v: unknown): v is VerdictKind => v === 'answer' || v === 'none' || v === 'check' || v === 'ask' || v === 'route'
/** DB char_length처럼 코드포인트로 센다 */
const lengthOf = (text: string) => [...text].length

// ── 부르기 ──────────────────────────────────────────────

/**
 * 연결 실패 · 거절 · 예외를 모두 정해 둔 번호 하나로. computer이면(AI 컴퓨터 창) 거부와 401은 '로그인이 풀렸어요'이고,
 * 모양이 틀려 거절된 저장은 다시 보내도 같으므로 보낸 것으로 친다(같은 답을 되풀이하면 다른 질문이 밀린다)
 */
async function send(run: () => PromiseLike<Reply>, code: MediaiErrorCode, computer = false): Promise<unknown> {
  let reply: Reply
  try {
    reply = await run()
  } catch {
    throw new MediaiError(code)
  }
  if (!reply.error) return reply.data
  const reason = isRecord(reply.error) ? reply.error.code : undefined
  if (reason === DAY_LIMIT) throw new MediaiError('E-MEDIAI-LIMIT')
  if (computer && code === 'E-MEDIAI-SAVE' && reason === REFUSED) return null
  throw new MediaiError(computer && (reason === DENIED || reply.status === 401) ? 'E-MEDIAI-LOGIN' : code)
}

const call = (fn: string, args: Rec, code: MediaiErrorCode, computer = false) => send(() => supabaseBrowser().rpc(fn, args), code, computer)

/** 목록을 주는 함수. 틀린 줄은 버리고, 목록이 아니면 실패 */
async function callList<T>(fn: string, toRow: (row: unknown) => T | null): Promise<T[]> {
  const data = await call(fn, {}, 'E-MEDIAI-READ')
  if (!Array.isArray(data)) throw new MediaiError('E-MEDIAI-READ')
  return data.flatMap((row: unknown) => toRow(row) ?? [])
}

/** 짧은 쪽이 올 때까지 읽는다. 쪽 하나라도 실패하거나 목록이 아니면 반쪽 목록 대신 실패 */
async function readPages(size: number, page: (from: number) => Promise<unknown>): Promise<unknown[]> {
  const all: unknown[] = []
  for (;;) {
    const data = await page(all.length)
    if (!Array.isArray(data)) throw new MediaiError('E-MEDIAI-READ')
    all.push(...(data as unknown[]))
    if (data.length < size) return all
  }
}

// ── 받은 값 모양 ───────────────────────────────────────────

function toCite(v: unknown): Cite | null {
  if (!isRecord(v) || !isFilled(v.id) || !Array.isArray(v.quotes)) return null
  return { id: v.id, quotes: v.quotes.filter(isFilled) }
}

/**
 * mediai_my 답 → Mine. 하나라도 틀리면 null. heard(알아들은 말)는 서버가 준 글 그대로이고,
 * 칸이 없는 답(옛 서버 · 체험판 팩)은 heard 없이 읽는다(= 친 글 그대로 알아들음)
 */
function toMine(v: unknown): Mine | null {
  if (!isRecord(v) || !isCount(v.ahead) || typeof v.on !== 'boolean') return null
  const { state, kind, answer, cites, heard, ahead, on } = v
  if (heard !== undefined && typeof heard !== 'string') return null
  if (state === 'wait' || state === 'work' || state === 'gone') return { state, verdict: null, ahead, on }
  if (state !== 'done' || !isVerdictKind(kind) || typeof answer !== 'string' || !Array.isArray(cites)) return null
  const verdict = { kind, answer, cites: cites.flatMap((cite: unknown) => toCite(cite) ?? []) }
  return { state, verdict: heard === undefined ? verdict : { ...verdict, heard }, ahead, on }
}

const toTitle = (v: unknown): TopTitle | null => (isRecord(v) && isFilled(v.id) && isFilled(v.title) ? { id: v.id, title: v.title } : null)

const toNote = (v: unknown): NoteRow | null =>
  isRecord(v) && isFilled(v.id) && isFilled(v.title) && isFilled(v.body) ? { id: v.id, title: v.title, body: v.body } : null

function toDoc(v: unknown): DocRow | null {
  if (!isRecord(v) || !isFilled(v.id) || !isFilled(v.name) || (v.kind !== 'file' && v.kind !== 'note')) return null
  if (!isCount(v.count) || !isCount(v.ready) || !isTime(v.createdAt)) return null
  return { id: v.id, name: v.name, kind: v.kind, count: v.count, ready: v.ready, createdAt: v.createdAt }
}

function toLeft(v: unknown): LeftRow | null {
  if (!isRecord(v) || !isFilled(v.id) || !isFilled(v.text) || !Array.isArray(v.hospitals) || !v.hospitals.every(isFilled)) return null
  if (!isCount(v.times) || v.times === 0 || !isTime(v.lastAt)) return null
  return { id: v.id, text: v.text, hospitals: [...v.hospitals], times: v.times, lastAt: v.lastAt }
}

/** mediai_next 답 → NextJob. 질문의 앞 대화는 서버 글을 줄마다 나눈 목록(칸이 없는 옛 서버 답이면 빈 목록) */
function toJob(v: unknown): NextJob | null {
  if (!isRecord(v) || !isCount(v.ver) || !isCount(v.todo) || !isCount(v.today)) return null
  const { question, ver, todo, today } = v
  if (question === null) return { question, ver, todo, today }
  if (!isRecord(question) || !isFilled(question.id) || !isFilled(question.text)) return null
  const { context = '' } = question
  if (typeof context !== 'string') return null
  return { question: { id: question.id, text: question.text, context: context.split('\n').filter((line) => line !== '') }, ver, todo, today }
}

/** 찾기 값(int8의 base64) 풀기. 없거나 못 풀면 null */
function unpack(v: unknown): Int8Array | null {
  if (!isFilled(v)) return null
  try {
    return Int8Array.from(atob(v), (letter) => letter.charCodeAt(0))
  } catch {
    return null
  }
}

function toIndexed(v: unknown): IndexedSection | null {
  const note = toNote(v) // 꼭지도 id · 제목 · 글이다
  return note && { ...note, vec: unpack((v as Rec).vec) }
}

// ── 묻는 사람 ─────────────────────────────────────────────

/**
 * 앞 대화 글들(최근 것부터) → 서버가 받는 한 글. 글마다 앞뒤 빈칸을 빼고 글 안 줄바꿈은 빈칸으로 바꾸며,
 * 서버가 거절할 글(2~300자 밖 · 글자나 숫자 없음)과 개인정보 모양은 뺀다. 줄바꿈으로 이어 600자를 넘으면 그 글부터 오래된 것을 뺀다
 */
function contextOf(lines: readonly string[]): string {
  const kept: string[] = []
  let length = -1 // 이을 때 넣는 줄바꿈을 함께 센다
  for (const line of lines) {
    const one = line.replace(/[\r\n]+/g, ' ').trim()
    const size = lengthOf(one)
    if (size < 2 || size > QUESTION_MAX || !/[\p{L}\p{N}]/u.test(one) || privacyProblem(one)) continue
    if (length + 1 + size > CONTEXT_MAX) break
    kept.push(one)
    length += 1 + size
  }
  return kept.join('\n')
}

/**
 * 질문 보내기. 2~300자가 아니거나 개인정보 모양이면(관리자가 넣은 제목 fromTitle은 안 봄) 보내지 않고 E-MEDIAI-ASK, 하루 한도는 E-MEDIAI-LIMIT.
 * context = 앞 대화 가운데 메뉴얼 · 가격 차례의 알아들은 질문(최근 것부터, specs/mediai-chat AC-13904.1). 줄바꿈으로 이어 보낸다
 */
export async function ask(text: string, fromTitle = false, context: readonly string[] = []): Promise<{ id: string; ahead: number }> {
  const question = text.trim()
  const length = lengthOf(question)
  if (length < 2 || length > QUESTION_MAX || (!fromTitle && privacyProblem(question))) throw new MediaiError('E-MEDIAI-ASK')
  const data = await call('mediai_ask', { p_text: question, p_context: contextOf(context) }, 'E-MEDIAI-ASK')
  if (!isRecord(data) || !isFilled(data.id) || !isCount(data.ahead)) throw new MediaiError('E-MEDIAI-ASK')
  return { id: data.id, ahead: data.ahead }
}

/** 내 질문의 지금. 없는 질문 · 남의 질문은 null */
export async function readMine(id: string): Promise<Mine | null> {
  const data = await call('mediai_my', { p_id: id }, 'E-MEDIAI-READ')
  if (data === null) return null
  const mine = toMine(data)
  if (mine === null) throw new MediaiError('E-MEDIAI-READ')
  return mine
}

/** 기다리는 내 질문 거두기. 이미 끝났으면 아무 일 없음 */
export async function dropQuestion(id: string): Promise<void> {
  await call('mediai_drop', { p_id: id }, 'E-MEDIAI-SAVE')
}

/** [담당자에게 남기기]. 서버에는 질문 글이 남아 있지 않아 화면에 있는 글을 다시 보낸다 */
export async function leaveQuestion(id: string, text: string): Promise<void> {
  await call('mediai_leave', { p_id: id, p_text: text }, 'E-MEDIAI-SAVE')
}

/** AI 컴퓨터가 켜져 있나(소식이 30초 안) */
export async function isOn(): Promise<boolean> {
  const data = await call('mediai_on', {}, 'E-MEDIAI-READ')
  if (typeof data !== 'boolean') throw new MediaiError('E-MEDIAI-READ')
  return data
}

/** 자주 묻는 것 8개까지 */
export const topTitles = (): Promise<TopTitle[]> => callList('mediai_top', toTitle)

/** 안 빠진 꼭지 모두(메뉴얼 넣은 차례 · 꼭지 차례). 읽는 사이 빠진 메뉴얼의 꼭지는 버린다 */
export async function listSections(): Promise<Section[]> {
  const docs = await readPages(PAGE_ROWS, (from) =>
    send(
      () =>
        supabaseBrowser()
          .from('mediai_docs')
          .select('id,name')
          .is('gone_at', null)
          .order('created_at')
          .order('id')
          .range(from, from + PAGE_ROWS - 1),
      'E-MEDIAI-READ',
    ),
  )
  const found = await readPages(PAGE_ROWS, (from) =>
    send(
      () =>
        supabaseBrowser()
          .from('mediai_sections')
          .select('id,doc_id,ord,title,body')
          .is('gone_at', null)
          .order('doc_id')
          .order('ord')
          .order('id')
          .range(from, from + PAGE_ROWS - 1),
      'E-MEDIAI-READ',
    ),
  )
  const books = new Map<string, { name: string; sections: Map<string, Section> }>()
  for (const doc of docs) if (isRecord(doc) && isFilled(doc.id) && isFilled(doc.name)) books.set(doc.id, { name: doc.name, sections: new Map() })
  for (const row of found) {
    const section = toNote(row)
    const docId = (row as Rec | null)?.doc_id
    const book = isFilled(docId) ? books.get(docId) : undefined
    if (section && book && isFilled(docId)) book.sections.set(section.id, { ...section, docId, docName: book.name })
  }
  return [...books.values()].flatMap((book) => [...book.sections.values()])
}

// ── 메뉴얼 관리(관리자) ────────────────────────────────────────

export const listDocs = (): Promise<DocRow[]> => callList('mediai_docs_list', toDoc)

/** 메뉴얼 넣기. replaceId가 있으면 그 메뉴얼이 같은 때에 빠진다. 파일이 아니라 나눈 글만 보낸다 */
export async function putDoc(name: string, sections: readonly SectionDraft[], replaceId: string | null): Promise<void> {
  await call(
    'mediai_put_doc',
    { p_name: name.trim(), p_sections: sections.map(({ title, body }) => ({ title, body })), p_replace: replaceId },
    'E-MEDIAI-SAVE',
  )
}

export async function dropDoc(id: string): Promise<void> {
  await call('mediai_drop_doc', { p_id: id }, 'E-MEDIAI-SAVE')
}

/** 남긴 질문(같은 글끼리 한 줄) */
export const listLeft = (): Promise<LeftRow[]> => callList('mediai_left_list', toLeft)

/** 남긴 질문에 답 적기: '직접 적은 답'에 꼭지가 하나 늘고 그 묶음이 목록에서 빠진다 */
export async function writeAnswer(id: string, title: string, text: string): Promise<void> {
  await call('mediai_write_answer', { p_id: id, p_title: title.trim(), p_answer: text.trim() }, 'E-MEDIAI-SAVE')
}

/** 답 없이 치우기 */
export async function closeLeft(id: string): Promise<void> {
  await call('mediai_left_close', { p_id: id }, 'E-MEDIAI-SAVE')
}

/** 직접 적은 답 모두 */
export const listNotes = (): Promise<NoteRow[]> => callList('mediai_notes', toNote)

/** 직접 적은 답 고치기. 빈 글이면 그 답을 뺀다. 고치면 꼭지 id가 바뀐다 */
export async function saveNote(id: string, text: string): Promise<void> {
  await call('mediai_note_save', { p_id: id, p_body: text.trim() }, 'E-MEDIAI-SAVE')
}

// ── AI 컴퓨터 창 ────────────────────────────────────────────

/** AI 컴퓨터 창이 쓰는 저장 넷. 관리자가 아니거나 로그인이 풀리면 E-MEDIAI-LOGIN */
export function computerStore(): ComputerStore {
  return {
    async next(take: boolean): Promise<NextJob> {
      const job = toJob(await call('mediai_next', { p_take: take }, 'E-MEDIAI-READ', true))
      if (job === null) throw new MediaiError('E-MEDIAI-READ')
      return job
    },
    async answer(id: string, { kind, answer, cites, heard = '' }: Verdict): Promise<void> {
      const args = { p_id: id, p_kind: kind, p_answer: answer, p_cites: cites.map((cite) => ({ id: cite.id, quotes: cite.quotes })), p_heard: heard }
      await call('mediai_answer', args, 'E-MEDIAI-SAVE', true)
    },
    async index(): Promise<IndexedSection[]> {
      const rows = await readPages(INDEX_PAGE, (from) => call('mediai_index', { p_from: from }, 'E-MEDIAI-READ', true))
      return rows.flatMap((row) => toIndexed(row) ?? [])
    },
    async setVecs(rows: readonly { id: string; vec: string }[]): Promise<void> {
      if (rows.length === 0) return
      await call('mediai_set_vecs', { p_rows: rows.map(({ id, vec }) => ({ id, vec })) }, 'E-MEDIAI-SAVE', true)
    },
  }
}
