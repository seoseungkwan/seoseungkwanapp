import { deriveShare, makeShareKey, openHead, readHead, readSeedRows, slotSeeds, wrapHead, type ShareKey, type ShareSecret } from '@/lib/precheck/share/keys'
import { mergeShare, openRow, printOf, sealRow, stateOf, statesOf, syncKey, type ShareCells, type ShareState } from '@/lib/precheck/share/state'
import type { ShareHead, ShareRow } from '@/types/claimShare'
import type { DateRange } from '@/types/dates'
import type { Outcome } from '@/types/parse'
import type { PrecheckToScreen } from '@/types/precheck'

// 컴퓨터끼리 고친 청구메모 · 완료 표시 맞추기의 Worker 쪽(specs/claim-share design.md 2~5절, ADR-111) [환자 자료 구역].
// 병원 열쇠와 푼 글은 이 메모리에만 있다. 화면으로는 잠긴 줄 · 번호 · 수만 나간다. 네트워크는 화면(components/claim/share)이 한다

/** 열쇠를 여는 데 물어보는 달 수: 이번 자리 달과 서버에 있는 가장 새 달들 */
const OPEN_MONTHS = 3
/** 저장된 뒤 이만큼 모아 한 번에 올린다 */
const PUSH_MS = 1000

type VisitAt = { key: string; date: string; month: string }
export type SharedTake = { visit: VisitAt; state: ShareState; print: string; lost?: string }
export type SharedMark = { visit: Pick<VisitAt, 'key' | 'month'>; print: string }

export type ShareDeps = {
  post(message: PrecheckToScreen): void
  /** 도우미가 준 글(claim.memos) */
  take(id: string): Promise<Outcome<string>>
  /** 그 불러오기의 자료 · 작업 파일이 있고 비트에 넣는 중이 아닌가 */
  ready(load: number): boolean
  visits(range: DateRange): VisitAt[]
  visit(key: string): VisitAt | undefined
  file(month: string): ShareCells | undefined
  /** 도우미 입력 기록이 완료이고 풀지 않았나 */
  finished(key: string): boolean
  /** 이 화면에서 고쳐 아직 맞추지 않았나 */
  touched(key: string): boolean
  /** 받은 것 · 맞춘 표시를 작업 파일에 두고 저장한다 */
  apply(taken: readonly SharedTake[], marks: readonly SharedMark[]): void
}

export type ShareKeyAsk = { ask: number; head: unknown; target: string; id: string | null; month: string | null }
export type SharePullAsk = { ask: number; load: number; range: DateRange; rows: readonly unknown[]; all: boolean; hold: string | null }

export function createShare(deps: ShareDeps) {
  let secret: ShareSecret | null = null
  let key: ShareKey | null = null
  /** 이 탭에서 읽은 달의 자리 열쇠. 달마다 한 번만 읽는다 */
  const seeds = new Map<string, Map<string, Uint8Array>>()
  /** 올린 줄(IV → 그 진료와 지문). 올라갔다는 답이 오면 맞춘 표시가 된다 */
  const sending = new Map<string, SharedMark>()
  const waiting = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | null = null

  async function readKey(m: ShareKeyAsk) {
    const reply = (rest: { ok: boolean; kid?: string; need?: string; start?: ShareHead; add?: ShareHead; why?: 'few' | 'key' | 'bad' }) => deps.post({ type: 'shareKey', ask: m.ask, ...rest })
    if (m.id !== null && m.month !== null) {
      const taken = await deps.take(m.id)
      const rows = taken.ok ? readSeedRows(parsed(taken.value)) : null
      if (!rows) return reply({ ok: false, why: 'bad' })
      seeds.set(m.month, await slotSeeds(m.month, rows))
    }
    if (m.head === null) {
      const mine = seeds.get(m.target)
      if (!mine) return reply({ ok: false, need: m.target })
      if (mine.size === 0) return reply({ ok: false, why: 'few' })
      // 다른 PC가 먼저 올렸으면 이 열쇠는 버려진다: 서버에 남은 머리로 다시 묻는다(AC-20601.3)
      const made = makeShareKey()
      const start = { kid: made.kid, wraps: await wrapHead(made, mine) }
      secret = made
      key = null
      return reply({ ok: false, start })
    }
    const head = readHead(m.head)
    if (!head) return reply({ ok: false, why: 'bad' })
    if (secret?.kid !== head.kid) {
      const months = [...new Set(Object.keys(head.wraps).map((slot) => slot.slice(0, 7)))].sort().reverse()
      const tries = months.includes(m.target) ? [m.target, ...months.filter((month) => month !== m.target)] : months
      let opened: ShareSecret | null = null
      for (const month of tries.slice(0, OPEN_MONTHS)) {
        const mine = seeds.get(month)
        if (!mine) return reply({ ok: false, need: month })
        opened = await openHead(head, mine)
        if (opened) break
      }
      if (!opened) {
        secret = null
        key = null
        return reply({ ok: false, why: 'key' })
      }
      secret = opened
      key = null
    }
    key ??= await deriveShare(secret)
    if (Object.keys(head.wraps).some((slot) => slot.startsWith(`${m.target}/`))) return reply({ ok: true, kid: head.kid })
    // 새 달로 넘어갔다: 다음에 켜는 PC가 새 달로 열 수 있게 자리를 더한다(AC-20601.5)
    const mine = seeds.get(m.target)
    if (!mine) return reply({ ok: false, need: m.target })
    reply({ ok: true, kid: head.kid, ...(mine.size > 0 ? { add: { kid: head.kid, wraps: await wrapHead(secret, mine, head.wraps) } } : {}) })
  }

  const baseOf = (visit: VisitAt) => deps.file(visit.month)?.drafts.get(syncKey(visit.key)) ?? (deps.touched(visit.key) ? '' : undefined)

  /** 잠가서 보낼 줄로. 잠그는 사이 또 바뀌면 지문이 달라 다음에 다시 올라간다 */
  function sealAll(by: ShareKey, list: readonly { visit: VisitAt; state: ShareState }[]): Promise<ShareRow[]> {
    return Promise.all(
      list.map(async ({ visit, state }) => {
        const print = printOf(state)
        const row = await sealRow(by, visit.key, visit.date, state)
        sending.set(row.iv, { visit, print })
        return row
      }),
    )
  }

  async function pull(m: SharePullAsk) {
    const fail = () => deps.post({ type: 'sharePull', ask: m.ask, ok: false })
    const by = key
    if (!by || !deps.ready(m.load)) return fail()
    const opened = await Promise.all(m.rows.map((row) => openRow(by, row)))
    // 푸는 사이 새로 불러왔거나 넣기 시작했으면 버린다. 여기서 합치기까지는 기다림이 없다: 다른 고침이 끼지 않는다
    if (by !== key || !deps.ready(m.load)) return fail()
    const remote = new Map(opened.flatMap((row) => (row ? [[row.key, row] as const] : [])))
    const states = new Map<string, Map<string, ShareState>>()
    const taken: SharedTake[] = []
    const marks: SharedMark[] = []
    const push: { visit: VisitAt; state: ShareState }[] = []
    let held = false
    for (const visit of deps.visits(m.range)) {
      const file = deps.file(visit.month)
      if (!file) continue // 저장한 작업을 받지 못한 달이다
      const month = states.get(visit.month) ?? statesOf(file, deps.finished)
      states.set(visit.month, month)
      const local = month.get(visit.key) ?? stateOf(EMPTY, visit.key, deps.finished(visit.key))
      const found = remote.get(visit.key)
      const theirs = found?.date === visit.date ? found.state : undefined
      // 지금 고치고 있는 사람의 글은 바꾸지 않는다(AC-20604.4). 손을 떼면 다시 받은 줄로 합친다
      if (theirs && visit.key === m.hold) {
        held = true
        continue
      }
      const base = baseOf(visit)
      // 새로 바뀐 줄만 읽었을 때 줄이 없는 것은 그대로라는 뜻이다
      if (!theirs && !m.all && base !== undefined && base === printOf(local)) continue
      const merged = mergeShare(local, base, theirs)
      if (merged.act === 'push') push.push({ visit, state: local })
      else if (theirs && merged.act === 'take') taken.push({ visit, state: theirs, print: printOf(theirs), ...(merged.lost === undefined ? {} : { lost: merged.lost }) })
      else if (theirs && merged.act === 'mark') marks.push({ visit, print: printOf(theirs) })
    }
    if (taken.length + marks.length > 0) deps.apply(taken, marks)
    deps.post({ type: 'sharePull', ask: m.ask, ok: true, changed: taken.length, push: await sealAll(by, push), ...(held ? { held: true as const } : {}) })
  }

  /** 도우미에 저장된 바뀜을 올린다(고친 글 · 완료 · 완료 풀림 · 특정내역 · 상병). 맞춘 표시만 저장한 것은 지문이 같아 올리지 않는다 */
  async function flush() {
    timer = null
    const by = key
    const keys = [...waiting]
    waiting.clear()
    if (!by) return
    const list = keys.flatMap((visitKey) => {
      const visit = deps.visit(visitKey)
      const file = visit && deps.file(visit.month)
      if (!visit || !file) return []
      const state = stateOf(file, visitKey, deps.finished(visitKey))
      const base = file.drafts.get(syncKey(visitKey))
      if (base === undefined ? mergeShare(state, base, undefined).act === 'none' : base === printOf(state)) return []
      return [{ visit, state }]
    })
    if (list.length > 0) deps.post({ type: 'sharePush', rows: await sealAll(by, list) })
  }

  return {
    readKey,
    pull,
    /** 올라갔다는 답: 그때의 지문을 맞춘 표시로 둔다 */
    pushed(ivs: readonly unknown[]) {
      const marks: SharedMark[] = []
      for (const iv of ivs) {
        const mark = typeof iv === 'string' ? sending.get(iv) : undefined
        if (typeof iv !== 'string' || !mark) continue
        sending.delete(iv)
        marks.push(mark)
      }
      if (marks.length > 0) deps.apply([], marks)
    },
    /** 이 진료들이 도우미에 저장됐다 */
    saved(visitKeys: Iterable<string>) {
      if (!key) return
      for (const visitKey of visitKeys) waiting.add(visitKey)
      if (waiting.size > 0) timer ??= setTimeout(() => void flush(), PUSH_MS)
    },
    /** 새 불러오기: 앞 자료의 답은 쓰지 않는다. 열쇠는 탭을 닫을 때까지 둔다 */
    reset() {
      sending.clear()
      waiting.clear()
    },
  }
}

const EMPTY: ShareCells = { drafts: new Map(), done: new Map() }

function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
