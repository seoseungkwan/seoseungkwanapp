import { isPrivateText } from '@/lib/forms/private'
import type { DxLine, DxPickRow, ExtraNote, ExtraPick, NoteCode, RxLine, VisitExtra } from '@/types/precheck'
import { bitBytes } from './bitBytes'
import { cleanDx } from './ownDx'

// 청구메모와 함께 넣을 특정내역 · 상병(specs/dx-input) [환자 자료 구역, 순수 계산].
// 무엇을 넣을지는 사람이 정한다: 특정내역 글은 사람이 쓰거나 의원이 정한 문구로 만들고(채우기는 memo/engine.ts noteText, REQ-18511), 상병은 점검이 추천한 것 가운데 사람이 고르거나 적는다.
// 적은 글 · 고른 상병 · 넣은 표시는 도우미가 그 PC에 암호화해 두는 달 작업 파일로만 간다(서버로 가지 않는다).
// 보이는 것과 보내는 것이 늘 같다: 보낼 것은 화면 줄(VisitExtra)에서만 고른다

// ── 특정내역을 넣을 처방코드(의원 설정, 환자 정보 아님) ──

export const MAX_NOTE_CODES = 100
export const MAX_NOTE_NAME = 30
/** 도우미가 받는 처방코드 모양(design.md 1절). `도수` · `eb422`처럼 한글 · 작은 글자도 된다 */
const NOTE_CODE = /^[0-9A-Za-z가-힣_.-]{1,10}$/
/** 비트는 처방코드의 대소문자를 가리지 않는다 */
export const codeId = (code: string) => code.trim().toUpperCase()

export type NoteCodeProblem = 'shape' | 'name' | 'same' | 'many' | 'tplLong' | 'tplToken' | 'private'

/** 문구에 쓸 수 있는 자동 채움(AC-18511.1). 화면 단추 차례이고, 채우기는 memo/engine.ts noteText가 한다 */
export const NOTE_TOKENS = ['한글방향', '한글부위', '좌우', '부위', '레벨', '시술', '회차', '투여량', '골절', '처방명', '주상병'] as const
const NOTE_TOKEN = new RegExp(`\\{(?:${NOTE_TOKENS.join('|')})\\}`, 'g')

/** 문구를 쓸 수 없는 까닭(AC-18511.2). 괜찮으면 null */
function tplProblem(tpl: string): NoteCodeProblem | null {
  if (noteSize(tpl).over) return 'tplLong'
  if (/[{}]/.test(tpl.replace(NOTE_TOKEN, ''))) return 'tplToken'
  return isPrivateText(tpl) ? 'private' : null
}

/** 더하거나(was 없음) 고칠(was = 고치는 줄의 코드) 때의 까닭. 괜찮으면 null(AC-18501.2) */
export function noteCodeProblem(codes: readonly NoteCode[], next: NoteCode, was?: string): NoteCodeProblem | null {
  if (!NOTE_CODE.test(next.code)) return 'shape'
  if (next.name.length > MAX_NOTE_NAME) return 'name'
  const others = codes.filter((row) => was === undefined || codeId(row.code) !== codeId(was))
  if (others.some((row) => codeId(row.code) === codeId(next.code))) return 'same'
  if (others.length >= MAX_NOTE_CODES) return 'many'
  return next.tpl === undefined ? null : tplProblem(next.tpl)
}

/** 더하기는 맨 뒤, 고치기는 제자리. 고치던 줄을 다른 창이 지웠으면 맨 뒤에 둔다 */
export function putNoteCode(codes: readonly NoteCode[], next: NoteCode, was?: string): NoteCode[] {
  const at = was === undefined ? -1 : codes.findIndex((row) => codeId(row.code) === codeId(was))
  return at < 0 ? [...codes, next] : codes.map((row, index) => (index === at ? next : row))
}

export const dropNoteCode = (codes: readonly NoteCode[], code: string): NoteCode[] => codes.filter((row) => codeId(row.code) !== codeId(code))

/** 받은 값(DB · 화면이 보낸 값) → 코드 · 이름 · 문구만. 틀린 줄 · 겹친 줄은 버리고 이름은 30자까지다. 쓸 수 없는 문구는 문구만 버린다 */
export function readNoteCodes(value: unknown): NoteCode[] {
  if (!Array.isArray(value)) return []
  const out = new Map<string, NoteCode>()
  for (const item of value as unknown[]) {
    if (typeof item !== 'object' || item === null) continue
    const { code, name, tpl } = item as Record<string, unknown>
    const clean = typeof code === 'string' ? code.trim() : ''
    if (!NOTE_CODE.test(clean) || out.has(codeId(clean))) continue
    const words = typeof tpl === 'string' ? cleanNote(tpl) : ''
    out.set(codeId(clean), { code: clean, name: typeof name === 'string' ? name.trim().slice(0, MAX_NOTE_NAME) : '', ...(words && tplProblem(words) === null ? { tpl: words } : {}) })
  }
  return [...out.values()].slice(0, MAX_NOTE_CODES)
}

export const isNoteCode = (code: string) => NOTE_CODE.test(code)

// ── 특정내역 글 ──

/** 심평원 JX999 한도(AC-18502.4) */
export const MAX_NOTE_CHARS = 350
export const MAX_NOTE_BYTES = 700

/** 줄바꿈을 맞추고, 도우미가 거절하는 제어 글자(줄바꿈 · 탭 말고)와 앞뒤 빈칸을 뺀다 */
export const cleanNote = (text: string) =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')
    .trim()

/**
 * 글자 수와 비트 글자표(CP949) 바이트 수: 영문 · 숫자 1, 한글 등 나머지 2. 줄바꿈은 비트에 들어가는 윈도우 줄바꿈(2자)으로 센다.
 * 도우미의 셈(BatchCheck.ValidNoteText)과 같아야 한다: 한 사람의 글만 길어도 도우미가 묶음 전체를 거절한다
 */
export function noteSize(text: string): { chars: number; bytes: number; over: boolean } {
  const typed = text.replace(/\r\n?|\n/g, '\r\n')
  const bytes = bitBytes(typed)
  return { chars: typed.length, bytes, over: typed.length > MAX_NOTE_CHARS || bytes > MAX_NOTE_BYTES }
}

/** 비트에 있는 글과 견준다(AC-18502.3): 비트에 없음 · 같음(우리 글이 비었어도) · 다름 */
export function noteState(text: string, inBit: string | undefined): 'none' | 'same' | 'other' {
  if (inBit === undefined || cleanNote(inBit) === '') return 'none'
  const mine = cleanNote(text)
  return mine === '' || mine === cleanNote(inBit) ? 'same' : 'other'
}

/** 글에 남은 못 채운 칸(`[부위 확인]` · `{회차}`), 나온 차례로 한 번씩. 있으면 비트에 보내지 않는다(AC-18511.5). 청구메모의 unfinished와 같은 뜻이다 */
export const noteHoles = (text: string): string[] => [...new Set(text.match(/\[[^\]\n]*확인\]|\{[^{}\n]+\}/g) ?? [])]

// ── 넣을 상병 ──

/** 한 사람에게 한 번에 넣는 상병 수(AC-18503.3)와 특정내역 수(design.md 1절). 넘는 것은 다음에 보낸다 */
export const MAX_EXTRA_DX = 8
const MAX_EXTRA_NOTES = 10
const DX_CODE = /^[A-Z][0-9A-Z]{2,7}$/
/** 적은 글 → 상병 코드(점 · 빈칸을 뺀 대문자). 모양이 아니면 null(AC-18503.2) */
export function cleanDxCode(text: string): string | null {
  const code = cleanDx(text)
  return DX_CODE.test(code) ? code : null
}
/** 작업 파일의 상병 목록(쉼표 이음) → 코드. 모양이 틀린 것은 버린다 */
export const readDxList = (value: string | undefined): string[] => [...new Set((value ?? '').split(',').flatMap((code) => cleanDxCode(code) ?? []))]
export const dxListText = (codes: readonly string[]) => codes.join(',')

// ── 작업 파일 열쇠(design.md 4절) ──

// 내원번호는 앞뒤 빈칸을 뗀 글이라(shape.ts) 빈칸으로 시작하는 이 열쇠와 겹치지 않는다. 값은 모두 글자라 옛 판 웹도 거절하지 않는다(붙임 기록과 같은 길)
const NOTE_KEY = ' note:'
const DX_KEY = ' dx:'
export const noteKey = (visitKey: string, code: string) => `${NOTE_KEY}${visitKey}|${codeId(code)}`
export const dxKey = (visitKey: string) => DX_KEY + visitKey
/** 문구로 만든 글을 사람이 모두 지웠다는 표시(AC-18511.4). 열쇠를 지우면 문구로 만든 글이 다시 나오므로 빈칸 한 자를 둔다 */
export const KEPT_BLANK = ' '
/** 특정내역 · 상병의 열쇠인가. 고친 메모 · 완료 표시를 세는 곳은 이 열쇠를 건너뛴다(AC-18509.2) */
export const isExtraKey = (key: string) => key.startsWith(NOTE_KEY) || key.startsWith(DX_KEY)

// ── 화면 줄과 보낼 것 ──

export type ExtraSource = {
  visit: { key: string; rx: readonly RxLine[]; dx: readonly DxLine[] }
  /** 의료급여(비트 보험 51 · 52) */
  medicaid: boolean
  codes: readonly NoteCode[]
  /** 점검이 추천한 상병(규칙마다 온 것을 모두 이은 것) */
  picks: readonly DxPickRow[]
  /** 적은 글 · 고른 상병과 넣은 것(작업 파일 열쇠 → 글) */
  drafts: ReadonlyMap<string, string>
  done: ReadonlyMap<string, string>
  /** 비트에 있는 이 진료의 특정내역: 처방코드(대문자) → 글 */
  inBit: ReadonlyMap<string, string> | undefined
  /** 상병 이름(모르면 빈 글) */
  dxName(code: string): string
  /** 문구가 있는 처방의, 이 진료 값으로 채운 글(REQ-18511). 만들 수 없으면 undefined */
  made?(row: NoteCode & { tpl: string }): string | undefined
}

/** 고친 글이 없을 때 문구로 만든 글을 저절로 쓰나(AC-18511.4): 비트에 글이 없거나 만든 글과 같을 때만 */
export const usesMade = (made: string | undefined, inBit: string | undefined): made is string => !!made && ['', made].includes(cleanNote(inBit ?? ''))

/** 환자 상세의 두 칸(AC-18502.1 · AC-18503.1). 의료급여면 상병 칸이 비어 있다: 상병은 [저장]을 눌러야 들어간다(AC-18504.1) */
export function visitExtra({ visit, medicaid, codes, picks, drafts, done, inBit, dxName, made: madeOf }: ExtraSource): VisitExtra {
  const rxNames = new Map<string, string>()
  for (const line of visit.rx) if (!rxNames.get(codeId(line.code))) rxNames.set(codeId(line.code), line.name)
  const notes = codes.flatMap((row): ExtraNote[] => {
    const name = rxNames.get(codeId(row.code))
    if (name === undefined) return []
    const key = noteKey(visit.key, row.code)
    const there = inBit?.get(codeId(row.code))
    const made = row.tpl ? cleanNote(madeOf?.({ ...row, tpl: row.tpl }) ?? '') || undefined : undefined
    const draft = drafts.get(key)
    const auto = draft === undefined && usesMade(made, there)
    const text = auto ? made : cleanNote(draft ?? '')
    return [{
      code: row.code,
      name: row.name || name,
      text,
      ...(there === undefined ? {} : { inBit: there }),
      ...(text !== '' && done.get(key) === text ? { sent: true as const } : {}),
      ...(made === undefined ? {} : { made }),
      ...(auto ? { auto: true as const } : {}),
    }]
  })
  if (medicaid) return { medicaid: true, notes, picks: [] }
  // 주 · 부상병으로 있는 코드는 보이지 않는다(AC-18503.4). 배제상병으로만 있으면 보이고, 넣을지는 도우미가 정한다
  const there = new Set(visit.dx.filter((line) => line.m !== 'x').map((line) => cleanDx(line.c)))
  const chosen = readDxList(drafts.get(dxKey(visit.key)))
  const sent = new Set(readDxList(done.get(dxKey(visit.key))))
  const rows = new Map<string, DxPickRow>()
  for (const pick of picks) {
    const code = cleanDx(pick.code)
    if (!code || there.has(code)) continue
    const known = rows.get(code)
    // 더 긴 세부 코드가 있는 추천과 모양이 짧은 추천(M5)은 그대로 넣을 수 없다: 세부 코드를 적게 한다(AC-18503.2)
    const more = pick.more || known?.more || !DX_CODE.test(code)
    rows.set(code, { code, name: known?.name || pick.name, n: Math.max(known?.n ?? 0, pick.n), ...(more ? { more: true as const } : {}) })
  }
  const recommended = [...rows.values()].sort((a, b) => b.n - a.n).map((row): ExtraPick => ({ ...row, on: !row.more && chosen.includes(row.code), ...(sent.has(row.code) && !row.more ? { sent: true as const } : {}) }))
  // 적어 더한 코드와, 추천이 사라졌지만 골라 둔 코드. 보이지 않는 것을 보내지 않게 늘 함께 보인다
  const typed = chosen.filter((code) => !rows.has(code) && !there.has(code)).map((code): ExtraPick => ({ code, name: dxName(code), n: 0, on: true, ...(sent.has(code) ? { sent: true as const } : {}) }))
  return { medicaid: false, notes, picks: [...recommended, ...typed] }
}

/** ifEmpty = 문구로 만든 글이다: 불러온 뒤 비트에 다른 글이 생겼으면 도우미가 바꾸지 않는다(AC-18506.7). 사람이 쓰거나 [문구로 바꾸기]를 누른 글에는 없다 */
export type ExtraNoteItem = { code: string; text: string; ifEmpty?: true }
export type PendingExtra = { notes: ExtraNoteItem[]; dx: string[] }

/** 지금 보낼 것(AC-18505.1): 비트에 이미 있는 같은 글 · 넣은 글 · 길이를 넘은 글 · 못 채운 칸이 남은 글(AC-18511.5) · 넣은 상병은 뺀다. 비트에 다른 글이 있으면 보낸다(도우미가 바꾼다). 남은 것이 없으면 null */
export function pendingExtra(extra: VisitExtra): PendingExtra | null {
  const notes = extra.notes.filter((row) => cleanNote(row.text) !== '' && !row.sent && noteState(row.text, row.inBit) !== 'same' && !noteSize(row.text).over && noteHoles(row.text).length === 0).slice(0, MAX_EXTRA_NOTES).map(({ code, text, auto }) => ({ code, text, ...(auto ? { ifEmpty: true as const } : {}) }))
  const dx = extra.picks.filter((row) => row.on && !row.sent && !row.more).slice(0, MAX_EXTRA_DX).map((row) => row.code)
  return notes.length || dx.length ? { notes, dx } : null
}
