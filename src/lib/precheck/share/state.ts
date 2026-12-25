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

// ── 맞추는 단위 · 지문 ──

const HAND = ' hand:'
const APPENDED = ' appendedFrom:'
/** 청구메모 묶음: 글 · 직접 씀 표시 · 붙임 기록 · 완료는 함께 맞춘다. 특정내역마다 · 상병은 저마다 한 묶음이다(두 PC가 다른 칸을 고치면 둘 다 남게, AC-20603.3) */
const MEMO = 'memo'
/** 청구메모 묶음에서 글(직접 씀 표시까지)만의 지문: 글을 고친 것과 넣거나 완료를 풀기만 한 것을 가른다(AC-20603.7) */
const TEXT = 'text'
const groupOf = (key: string) => (!key.startsWith(' ') || key.startsWith(HAND) || key.startsWith(APPENDED) ? MEMO : key)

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
type Prints = Record<string, string>
const sorted = (cells: Record<string, string | boolean>) => Object.entries(cells).sort(([a], [b]) => (a < b ? -1 : 1))
/** 묶음마다의 지문. 빈 묶음은 없다. 기다리지 않는 셈이라 합치는 동안 다른 고침이 끼지 않는다 */
function printsOf(state: ShareState): Prints {
  const groups = groupsOf(state)
  const text = groups.get(MEMO)?.d ?? {}
  if (Object.keys(text).length > 0) groups.set(TEXT, { d: text, x: {} })
  return Object.fromEntries(
    [...groups.keys()].sort().map((group) => {
      const { d, x } = groups.get(group)!
      const cells = JSON.stringify([sorted(d), sorted(x)])
      return [group, mix(cells, 1) + mix(cells, 2)]
    }),
  )
}
function groupsOf(state: ShareState): Map<string, ShareState> {
  const groups = new Map<string, ShareState>()
  const at = (key: string) => {
    const group = groups.get(groupOf(key)) ?? blank()
    groups.set(groupOf(key), group)
    return group
  }
  for (const [key, value] of Object.entries(state.d)) at(key).d[key] = value
  for (const [key, value] of Object.entries(state.x)) at(key).x[key] = value
  return groups
}
/** 지문: 같은 것이면 같고 칸 차례와 상관없다. 맞춘 표시로 작업 파일에 둔다 */
export const printOf = (state: ShareState): string => JSON.stringify(printsOf(state))
/** 맞춘 표시를 읽는다. 없으면 undefined(처음 맞추는 진료), 읽지 못하는 글이면 아무것도 맞춘 적 없는 것이다 */
function readPrints(mark: string | undefined): Prints | undefined {
  if (mark === undefined) return undefined
  try {
    const raw: unknown = JSON.parse(mark)
    return isRecord(raw) && Object.values(raw).every((print) => typeof print === 'string') ? (raw as Prints) : {}
  } catch {
    return {}
  }
}

/** 그 줄이 지나온 지문(묶음마다 오래된 것부터, 빈 묶음은 ''). 잠긴 글 안에 함께 둔다 */
export type SharePast = Record<string, string[]>
/** 이만큼만 남긴다 */
const PAST = 8
/** before를 next로 바꿔 올릴 때 줄에 실을 자국 */
export function pastOf(past: SharePast, before: ShareState, next: ShareState): SharePast {
  const [was, now] = [printsOf(before), printsOf(next)]
  const made: SharePast = { ...past }
  for (const group of new Set([...Object.keys(was), ...Object.keys(now)])) if (group !== TEXT && was[group] !== now[group]) made[group] = [...(past[group] ?? []), was[group] ?? ''].slice(-PAST)
  return made
}

// ── 잠그기 ──

const rowAad = (item: string, date: string) => `ssk-claim-share-v1|row|${item}|${date}`

export async function sealRow(key: ShareKey, visitKey: string, date: string, state: ShareState, past: SharePast = {}): Promise<ShareRow> {
  const item = await key.itemOf(visitKey)
  return { item, date, ...(await lock(key.text, rowAad(item, date), new TextEncoder().encode(JSON.stringify({ v: 1, k: visitKey, d: state.d, x: state.x, p: past })))) }
}

type Rec = Record<string, unknown>
const isRecord = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x)

export type OpenedRow = { key: string; date: string; state: ShareState; past: SharePast }
/** 받은 줄을 연다. 다른 열쇠 · 바꿔 끼운 줄 · 모양이 틀린 글 · 남의 진료 칸이 든 글이면 null이다(AC-20602.2) */
export async function openRow(key: ShareKey, row: unknown): Promise<OpenedRow | null> {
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
  const past = isRecord(raw.p) && Object.values(raw.p).every((prints) => Array.isArray(prints) && prints.every((print) => typeof print === 'string')) ? (raw.p as SharePast) : {}
  return { key: visitKey, date: row.date, state: { d: raw.d as ShareState['d'], x: raw.x as ShareState['x'] }, past }
}

// ── 합치기 ──

/**
 * 합친 것. take = 이 PC가 바뀐다, push = 서버에 올린다(둘 다일 수 있다), mark = 새로 둘 맞춘 표시(그대로면 null),
 * memo = 바뀐 것에 청구메모 묶음이 있다, lost = 사라져 남겨 둘 이 PC의 글, news = 이 PC가 모르던 완료가 왔다(비트에 든 글이 받은 사본과 다르다)
 */
export type ShareMerge = { state: ShareState; take: boolean; push: boolean; memo: boolean; mark: string | null; lost?: string; news: boolean }

const isDone = (mark: string | boolean | undefined) => mark !== undefined && mark !== false

/** 이 PC 것 · 마지막으로 맞춘 표시 · 서버 것 → 합친 것(design.md 4절 표). entered = 이 PC 도우미의 입력 기록이 완료인가, past = 서버 줄이 지나온 지문 */
export function mergeShare(visitKey: string, local: ShareState, mark: string | undefined, remote: ShareState | undefined, entered = false, past: SharePast = {}): ShareMerge {
  const now = printOf(local)
  if (!remote) return { state: local, take: false, push: !isBlank(local), memo: false, mark: null, news: false }
  const [mine, theirs, base] = [printsOf(local), printsOf(remote), readPrints(mark)]
  const [here, there] = [groupsOf(local), groupsOf(remote)]
  const state = blank()
  const [wrote, theyWrote] = [mine[TEXT] !== base?.[TEXT], theirs[TEXT] !== base?.[TEXT]]
  const writer = wrote === theyWrote ? null : wrote ? 'own' : 'other'
  for (const group of new Set([...here.keys(), ...there.keys()])) {
    const own = here.get(group) ?? blank()
    const other = there.get(group) ?? blank()
    const side = sideOf(mine[group], base, base?.[group], theirs[group], past[group])
    const kept = mine[group] === theirs[group] ? own : group === MEMO ? pickMemo(own, other, side, writer, visitKey) : side === 'own' || side === 'both' ? own : other
    Object.assign(state.d, kept.d)
    Object.assign(state.x, kept.x)
  }
  // 이 PC 도우미의 입력 기록이 남아 있으면 완료 표시가 없는 글도 완료로 읽힌다: 넣지 않은 새 글이 완료로 보이지 않게 풀림을 둔다
  if (entered && !Object.hasOwn(state.x, visitKey)) state.x[visitKey] = false
  const made = printOf(state)
  const text = local.d[visitKey]
  return {
    state,
    take: made !== now,
    push: made !== printOf(remote),
    memo: mine[MEMO] !== printsOf(state)[MEMO],
    mark: printOf(remote) === mark || (mark === undefined && isBlank(state) && isBlank(remote)) ? null : printOf(remote),
    ...(text !== undefined && text !== state.d[visitKey] ? { lost: text } : {}),
    // 풀림(false)만 온 것도 그새 누가 넣었다는 뜻이다
    news: remote.x[visitKey] !== undefined && (isDone(remote.x[visitKey]) ? remote.x[visitKey] !== local.x[visitKey] : local.x[visitKey] === undefined) && (!base || theirs[MEMO] !== base[MEMO]),
  }
}

/** 어느 쪽인가: first = 처음 맞추는데 둘 다 있다, both = 맞춘 뒤 둘 다 바뀌었다. 빈 묶음의 지문은 undefined다 */
type Side = 'own' | 'other' | 'first' | 'both'
function sideOf(mine: string | undefined, base: Prints | undefined, was: string | undefined, theirs: string | undefined, past: readonly string[] = []): Side {
  if (base && mine === was) return 'other'
  if (base && theirs === was) return 'own'
  // 이 PC 것이 서버 줄이 지나온 것이면(올렸는데 답을 못 받았다) 서버 것이 그 뒤에 고친 것이다(AC-20603.8). 맞춘 것보다 앞의 것이면 일부러 되돌린 것이다
  const at = past.lastIndexOf(mine ?? '')
  if (at >= 0 && (!base || at > past.lastIndexOf(was ?? ''))) return 'other'
  if (base) return 'both'
  // 처음 맞추는 PC의 빈 칸은 다른 PC의 것을 지우지 않고, 다른 PC가 비운 것도 이 PC의 것을 지우지 않는다
  return mine === undefined ? 'other' : theirs === undefined ? 'own' : 'first'
}

/** 청구메모 묶음에서 남길 것. writer = 맞춘 뒤 글을 바꾼 쪽이 하나뿐이면 그쪽 */
function pickMemo(own: ShareState, other: ShareState, side: Side, writer: 'own' | 'other' | null, visitKey: string): ShareState {
  if (side === 'own' || side === 'other') return side === 'own' ? own : other
  const [ownDone, otherDone] = [isDone(own.x[visitKey]), isDone(other.x[visitKey])]
  if (side === 'first') return ownDone && !otherDone ? own : other
  // 글은 한쪽만 바꿨다(다른 쪽은 넣거나 완료를 풀기만 했다): 그 글이 남고, 어느 쪽이 풀었으면 풀림도 남는다
  const [mine, theirs] = writer === 'other' ? [other, own] : [own, other]
  if (ownDone === otherDone) return mine
  if (writer !== null && isDone(mine.x[visitKey])) return { d: mine.d, x: { ...mine.x, [visitKey]: false } }
  // 한쪽만 비트에 넣었다: 같은 글이면 완료, 다른 글로 고쳤으면 고친 글이 남고 완료를 푼다(AC-20603.3 · AC-20603.7)
  const [done, edited] = isDone(mine.x[visitKey]) ? [mine, theirs] : [theirs, mine]
  const mark = done.x[visitKey]
  const text = edited.d[visitKey]
  const put = typeof mark === 'string' ? mark : done.d[visitKey]
  if (text === undefined ? done === own : put !== undefined && sameTyped(text, put)) return done
  const from = done.x[APPENDED + visitKey]
  return { d: edited.d, x: { ...edited.x, [visitKey]: false, ...(from === undefined ? {} : { [APPENDED + visitKey]: from }) } }
}
