import { hasPrivateShape } from '@/lib/payload/validate'
import { OWN_CODE, OWN_DX } from '@/lib/precheck/ownDx'
import type { AuditOwn, OwnCase, OwnCode, OwnItem, OwnKind } from '@/types/auditOwn'
import { CASE_GROUPS } from './cases'
import { PRIVATE_TEXT } from './prep'

// 실사 대비에 더한 볼 것 · 실사 사례의 글과 저장하는 값 고르기(specs/audit-own design.md 2절). kind와 id는 표 audit_own에 저장되므로 바꾸지 않는다

/** more: 조건 칸의 이름(없으면 처방 칸뿐) */
export const OWN_KINDS: readonly { id: OwnKind; name: string; more?: string }[] = [
  { id: 'code', name: '이 처방을 청구한 날 모두' },
  { id: 'pair', name: '두 처방을 같은 날 함께 청구', more: '함께 청구한 처방' },
  { id: 'without', name: '이 처방은 있는데 다른 처방이 없음', more: '없는 처방' },
  { id: 'dx', name: '이 처방은 있는데 상병이 없음', more: '없는 상병' },
  { id: 'word', name: '이 처방은 있는데 차트에 말이 없음', more: '차트에 없는 말' },
  { id: 'many', name: '한 사람에게 한 달에 몇 번 넘음', more: '한 달에' },
]
export const OWN_PREFIX = 'own-'
export const MAX_ITEMS = 30
export const MAX_CASES = 50
export const MAX_CODES = 10
export const MAX_TIMES = 30
const MAX_WORD = 30
export const MAX = { name: 60, memo: 300, title: 100, text: 300, check: 200, where: 100 } as const

export const NEW_ITEM: OwnItem = { id: '', kind: 'code', codes: [], more: [], dx: [], words: [], max: 0, name: '', memo: '' }
export const NEW_CASE: OwnCase = { id: '', group: 'block', title: '', text: '', check: '', where: '' }
export const EMPTY_OWN: AuditOwn = { items: [], cases: [] }

/** 저장 번호: own-… · case-…. 글자는 0-9a-z뿐이다(표시의 열쇠가 '|'로 나뉜다) */
export const newId = (prefix: string) => `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`
const ID = /^(?:own|case)-[0-9a-z]{1,20}$/

// ── 글 ──

/** 한글로 끝나면 받침이 있는지, 아니면 null(조사를 어림하지 않는다) */
function hasFinal(word: string): boolean | null {
  const code = word.charCodeAt(word.length - 1)
  return code >= 0xac00 && code <= 0xd7a3 ? (code - 0xac00) % 28 !== 0 : null
}
const label = ({ code, name }: OwnCode) => (name ? `${name}(${code})` : code)
const labels = (codes: readonly OwnCode[]) => codes.map(label).join(' · ')
/** 처방 칸 + 조사. 여럿이면 '중 하나', 한글로 끝나지 않으면 '처방'을 붙여 받침을 맞춘다 */
function rx(codes: readonly OwnCode[], withFinal: string, without: string): string {
  if (codes.length > 1) return `${labels(codes)} 중 하나${without}`
  const final = hasFinal(codes[0]?.name ?? '')
  return `${labels(codes)}${final === null ? ` 처방${withFinal}` : final ? withFinal : without}`
}
function noWords(words: readonly string[]): string {
  const quoted = words.map((word) => `'${word}'`)
  const finals = words.map(hasFinal)
  if (words.length > 2 || finals.includes(null)) return `${quoted.join(' · ')} 글이`
  const last = `${quoted.at(-1) ?? ''}${finals.at(-1) ? '이' : '가'}`
  return quoted.length > 1 ? `${quoted[0]}${finals[0] ? '이나' : '나'} ${last}` : last
}

/** 무엇을 찾는지 한 문장. 뒤에 '을 찾아요.'를 붙일 수 있다 */
export function ownSentence({ kind, codes, more, dx, words, max }: Pick<OwnItem, 'kind' | 'codes' | 'more' | 'dx' | 'words' | 'max'>): string {
  const claimed = rx(codes, '을', '를')
  if (kind === 'code') return `${claimed} 청구한 날`
  if (kind === 'pair') return `${rx(codes, '과', '와')} ${rx(more, '을', '를')} 같은 날 함께 청구한 날`
  if (kind === 'without') return `${claimed} 청구했는데 같은 날 ${more.length > 1 ? `${labels(more)} 중 하나도` : rx(more, '이', '가')} 없는 날`
  if (kind === 'dx') return `${claimed} 청구했는데 ${labels(dx)} 상병이${dx.length > 1 ? ' 하나도' : ''} 없는 날`
  if (kind === 'word') return `${claimed} 청구했는데 차트에 ${noWords(words)} 없는 날`
  return `한 사람에게 한 달에 ${claimed} ${max}번 넘게 청구한 것`
}

// ── 적은 값 ──

/** 쉼표로 나눈 찾을 말. 앞뒤 빈칸과 겹친 말을 지운다 */
export const splitWords = (text: string): string[] => [...new Set(text.split(',').map((word) => word.trim()).filter(Boolean))]

/** 처방 코드 자리에 넣은 전화 · 주민번호. 붙여 쓴 13자리는 약 표준코드와 가를 수 없어 보지 않는다(payload/validate.ts의 처방 코드와 같다) */
const isPrivateCode = (code: string) => !/^\d{13}$/.test(code) && hasPrivateShape(code)

/** 저장할 수 없으면 그 까닭, 괜찮으면 null */
export function itemProblem({ kind, codes, more, dx, words, max, name, memo }: OwnItem): string | null {
  const second = OWN_KINDS.find(({ id }) => id === kind)?.more
  if (codes.length === 0) return '처방을 하나 이상 넣어 주세요.'
  if ((kind === 'pair' || kind === 'without') && more.length === 0) return `${second}을 하나 이상 넣어 주세요.`
  if ((kind === 'pair' || kind === 'without') && more.some(({ code }) => codes.some((item) => item.code === code))) return '두 칸에 같은 처방이 있어요. 하나를 빼 주세요.'
  if (kind === 'dx' && dx.length === 0) return `${second}을 하나 이상 넣어 주세요.`
  if (kind === 'word' && words.length === 0) return '차트에서 찾을 말을 적어 주세요.'
  if (kind === 'word' && words.length > MAX_CODES) return `찾을 말은 ${MAX_CODES}개까지 적을 수 있어요.`
  if (kind === 'word' && words.some((word) => word.length > MAX_WORD)) return `찾을 말은 하나에 ${MAX_WORD}자까지예요.`
  if (kind === 'many' && !isTimes(max)) return `한 달에 몇 번인지 1부터 ${MAX_TIMES} 사이 숫자로 적어 주세요.`
  return [name, memo, ...words].some(hasPrivateShape) || [...codes, ...more].some(({ code }) => isPrivateCode(code)) ? PRIVATE_TEXT : null
}
export function caseProblem({ title, text, check, where }: OwnCase): string | null {
  if (!title.trim()) return '제목을 적어 주세요.'
  if (!text.trim()) return '무슨 일이었는지 적어 주세요.'
  return [title, text, check, where].some(hasPrivateShape) ? PRIVATE_TEXT : null
}
const isTimes = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 1 && Number(value) <= MAX_TIMES

/** 조건이 같으면 앞 번호를 이어 쓰고(건수 · 표시가 남는다), 바뀌었거나 새 항목이면 새 번호 */
export function keepId(was: OwnItem | null, next: OwnItem): OwnItem {
  const rule = ({ kind, codes, more, dx, words, max }: OwnItem) => JSON.stringify([kind, ...[codes, more, dx].map((list) => list.map(({ code }) => code)), words, max])
  return { ...next, id: was && rule(was) === rule(next) ? was.id : newId(OWN_PREFIX) }
}

// ── 저장하는 값 ──

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const cleanText = (value: unknown, max: number) => (typeof value === 'string' && !hasPrivateShape(value) ? value.trim().slice(0, max) : '')
function cleanCodes(value: unknown, shape: RegExp): OwnCode[] {
  const codes = new Map<string, OwnCode>()
  for (const item of listOf(value)) if (isRecord(item) && typeof item.code === 'string' && shape.test(item.code) && !isPrivateCode(item.code)) codes.set(item.code, { code: item.code, name: cleanText(item.name, MAX.name) })
  return [...codes.values()].slice(0, MAX_CODES)
}
function cleanItem(value: unknown): OwnItem | null {
  if (!isRecord(value) || typeof value.id !== 'string' || !ID.test(value.id) || !value.id.startsWith(OWN_PREFIX)) return null
  const kind = OWN_KINDS.find(({ id }) => id === value.kind)?.id
  if (!kind) return null
  const item: OwnItem = {
    id: value.id,
    kind,
    codes: cleanCodes(value.codes, OWN_CODE),
    more: kind === 'pair' || kind === 'without' ? cleanCodes(value.more, OWN_CODE) : [],
    dx: kind === 'dx' ? cleanCodes(value.dx, OWN_DX) : [],
    words: kind === 'word' ? [...new Set(listOf(value.words).map((word) => cleanText(word, MAX_WORD)).filter(Boolean))].slice(0, MAX_CODES) : [],
    max: kind === 'many' && isTimes(value.max) ? value.max : 0,
    name: cleanText(value.name, MAX.name),
    memo: cleanText(value.memo, MAX.memo),
  }
  return itemProblem(item) === null ? item : null
}
function cleanCase(value: unknown): OwnCase | null {
  if (!isRecord(value) || typeof value.id !== 'string' || !ID.test(value.id)) return null
  const group = CASE_GROUPS.find(({ id }) => id === value.group)?.id
  if (!group) return null
  const item: OwnCase = { id: value.id, group, title: cleanText(value.title, MAX.title), text: cleanText(value.text, MAX.text), check: cleanText(value.check, MAX.check), where: cleanText(value.where, MAX.where) }
  return caseProblem(item) === null ? item : null
}
/** 같은 번호는 앞의 것만 */
const once = <T extends { id: string }>(list: readonly (T | null)[], max: number): T[] =>
  list.filter((item): item is T => item !== null).filter((item, i, all) => all.findIndex(({ id }) => id === item.id) === i).slice(0, max)

/** 읽은 값과 보낼 값에서 아는 칸만 남긴다(AC-15606.2). 개인정보 모양 글은 비우고 조건이 모자란 항목은 버린다 */
export function cleanOwn(value: unknown): AuditOwn {
  const raw = isRecord(value) ? value : {}
  return { items: once(listOf(raw.items).map(cleanItem), MAX_ITEMS), cases: once(listOf(raw.cases).map(cleanCase), MAX_CASES) }
}
