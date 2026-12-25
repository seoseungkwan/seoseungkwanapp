import { isYmd } from '@/lib/analytics/dates'
import type { ShareRow } from '@/types/claimShare'
import { sameTyped } from '../memoCompare'
import { isSealedText, lock, unlock, type ShareKey } from './keys'

// 한 진료의 것을 모아 잠그고 합치는 셈(specs/claim-share design.md 3 · 4절) [환자 자료 구역].
// 한 진료의 것 = 달 작업 파일(drafts · done)에서 그 내원번호에 딸린 칸 모두: 고친 글 · 직접 씀 표시 · 특정내역 · 상병 · 완료 · 붙임 기록.
// 도우미의 진료마다 저장(WorkStoreVisits.BelongsTo)과 같은 것을 센다

/** 달 작업 파일의 두 칸 */
export type ShareCells = { drafts: ReadonlyMap<string, string>; done: ReadonlyMap<string, string | boolean> }
/** 한 진료의 것: d = drafts, x = done에서 그 진료에 딸린 칸 */
export type ShareState = { d: Record<string, string>; x: Record<string, string | boolean> }

const SYNC = ' sync:'
const WAS = ' was:'
/** 마지막으로 맞춘 지문 · 처음 맞출 때 진 글의 열쇠(drafts 칸). 이 PC의 것이라 서버로 보내지 않는다 */
export const syncKey = (visitKey: string) => SYNC + visitKey
export const wasKey = (visitKey: string) => WAS + visitKey
/** 맞추기가 두는 열쇠인가: 고친 메모 · 완료로 읽지 않는다 */
export const isShareMark = (key: string) => key.startsWith(SYNC) || key.startsWith(WAS)

/** 그 칸이 딸린 진료. 처방코드에는 '|'가 없다(extras.ts NOTE_CODE) */
export function ownerOf(key: string): string {
  if (!key.startsWith(' ')) return key
  const rest = key.slice(key.indexOf(':') + 1)
  return key.startsWith(' note:') && rest.includes('|') ? rest.slice(0, rest.lastIndexOf('|')) : rest
}

const blank = (): ShareState => ({ d: {}, x: {} })

/** 달 작업 파일의 모든 진료. finished는 도우미 입력 기록이 완료인가: 기록에만 남은 완료(입력 중에 떠남)도 완료로 담는다(AC-20602.3) */
export function statesOf(cells: ShareCells, finished: (visitKey: string) => boolean): Map<string, ShareState> {
  const states = new Map<string, ShareState>()
  const at = (key: string) => {
    const owner = ownerOf(key)
    const state = states.get(owner) ?? blank()
    states.set(owner, state)
    return state
  }
  for (const [key, value] of cells.drafts) if (!isShareMark(key)) at(key).d[key] = value
  for (const [key, value] of cells.done) at(key).x[key] = value
  for (const [visitKey, state] of states) withFinished(state, visitKey, finished(visitKey))
  return states
}
function withFinished(state: ShareState, visitKey: string, finished: boolean): ShareState {
  if (finished && !Object.hasOwn(state.x, visitKey)) state.x[visitKey] = true
  return state
}

/** 한 진료의 것 */
export function stateOf(cells: ShareCells, visitKey: string, finished: boolean): ShareState {
  const state = blank()
  for (const [key, value] of cells.drafts) if (!isShareMark(key) && ownerOf(key) === visitKey) state.d[key] = value
  for (const [key, value] of cells.done) if (ownerOf(key) === visitKey) state.x[key] = value
  return withFinished(state, visitKey, finished)
}

/** 받은 것으로 그 진료 칸을 통째로 바꾼다. 맞춘 표시 · 진 글과 다른 진료는 그대로다 */
export function putState(file: { drafts: Map<string, string>; done: Map<string, string | boolean> }, visitKey: string, state: ShareState): void {
  for (const key of [...file.drafts.keys()]) if (!isShareMark(key) && ownerOf(key) === visitKey) file.drafts.delete(key)
  for (const key of [...file.done.keys()]) if (ownerOf(key) === visitKey) file.done.delete(key)
  for (const [key, value] of Object.entries(state.d)) file.drafts.set(key, value)
  for (const [key, value] of Object.entries(state.x)) file.done.set(key, value)
}

const isBlank = (state: ShareState) => Object.keys(state.d).length === 0 && Object.keys(state.x).length === 0
const sorted = (cells: Record<string, string | boolean>) => Object.entries(cells).sort(([a], [b]) => (a < b ? -1 : 1))

/** 한 번에 53비트를 섞는 셈(cyrb53). 같은가만 보는 값이라 암호 해시가 아니어도 된다 */
function mix(text: string, seed: number): string {
  let a = 0xdeadbeef ^ seed
  let b = 0x41c6ce57 ^ seed
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36).padStart(11, '0')
}
/** 지문: 같은 것이면 같고 칸 차례와 상관없다. 기다리지 않는 셈이라 합치는 동안 다른 고침이 끼지 않는다 */
export function printOf(state: ShareState): string {
  const text = JSON.stringify([sorted(state.d), sorted(state.x)])
  return mix(text, 1) + mix(text, 2)
}

// ── 잠그기 ──

const rowAad = (item: string, date: string) => `ssk-claim-share-v1|row|${item}|${date}`

export async function sealRow(key: ShareKey, visitKey: string, date: string, state: ShareState): Promise<ShareRow> {
  const item = await key.itemOf(visitKey)
  return { item, date, ...(await lock(key.text, rowAad(item, date), new TextEncoder().encode(JSON.stringify({ v: 1, k: visitKey, d: state.d, x: state.x })))) }
}

type Rec = Record<string, unknown>
const isRecord = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x)

/** 받은 줄을 연다. 다른 열쇠 · 바꿔 끼운 줄 · 모양이 틀린 글 · 남의 진료 칸이 든 글이면 null이다(AC-20602.2) */
export async function openRow(key: ShareKey, row: unknown): Promise<{ key: string; date: string; state: ShareState } | null> {
  if (!isRecord(row) || typeof row.item !== 'string' || typeof row.date !== 'string' || !isYmd(row.date) || !isSealedText(row)) return null
  const bytes = await unlock(key.text, rowAad(row.item, row.date), row)
  if (!bytes) return null
  let raw: unknown
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    return null
  }
  if (!isRecord(raw) || raw.v !== 1 || typeof raw.k !== 'string' || !isRecord(raw.d) || !isRecord(raw.x)) return null
  const visitKey = raw.k
  const mine = (cells: Rec) => Object.keys(cells).every((cell) => !isShareMark(cell) && ownerOf(cell) === visitKey)
  if (!mine(raw.d) || !mine(raw.x) || !Object.values(raw.d).every((value) => typeof value === 'string')) return null
  if (!Object.values(raw.x).every((value) => typeof value === 'string' || typeof value === 'boolean')) return null
  return { key: visitKey, date: row.date, state: { d: raw.d as ShareState['d'], x: raw.x as ShareState['x'] } }
}

// ── 합치기 ──

/** none = 할 일 없음, mark = 같으니 맞춘 표시만, take = 서버 것 받기(lost = 남겨 둘 진 글), push = 이 PC 것 올리기 */
export type ShareMerge = { act: 'none' | 'mark' | 'push' } | { act: 'take'; lost?: string }

/** 그 진료 칸이 아니라 완료 표시 · 글만 본다: 한 진료의 것에는 내원번호 그대로인 칸이 많아야 하나씩이다 */
const plain = <T>(cells: Record<string, T>): T | undefined => Object.entries(cells).find(([key]) => !key.startsWith(' '))?.[1]
const isDone = (state: ShareState) => {
  const mark = plain(state.x)
  return mark !== undefined && mark !== false
}

/** 이 PC 것 · 마지막으로 맞춘 지문 · 서버 것 → 할 일(design.md 4절 표) */
export function mergeShare(local: ShareState, base: string | undefined, remote: ShareState | undefined): ShareMerge {
  const now = printOf(local)
  if (!remote) return { act: isBlank(local) && (base === undefined || base === now) ? 'none' : 'push' }
  const theirs = printOf(remote)
  // 받으면 사라질 이 PC의 글은 작업 파일에 남겨 둔다(AC-20603.4): 처음 맞출 때 이겨 올린 PC의 것을 나중에 받는 PC도 같다
  const mine = plain(local.d)
  const take: ShareMerge = mine === undefined || mine === plain(remote.d) ? { act: 'take' } : { act: 'take', lost: mine }
  if (now === theirs) return { act: base === now || (base === undefined && isBlank(local)) ? 'none' : 'mark' }
  if (base !== undefined) {
    if (now === base) return take
    // 둘 다 바뀌었다: 다른 PC가 이 PC와 같은 글을 이미 비트에 넣었으면 그 완료를 받는다. 아니면 나중에 고친 이 PC 것이 남는다(AC-20603.3)
    const entered = plain(remote.x)
    const same = theirs !== base && plain(local.x) === undefined && mine !== undefined && typeof entered === 'string' && sameTyped(mine, entered)
    return same ? take : { act: 'push' }
  }
  if (isBlank(local)) return take
  // 다른 PC가 비운 것이 처음 맞추는 이 PC의 글을 지우지 않게 한다
  if (isBlank(remote) || (isDone(local) && !isDone(remote))) return { act: 'push' }
  return take
}
