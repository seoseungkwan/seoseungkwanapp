import { deriveShare, makeShareKey, openHead, readHead, readSeedRows, slotSeeds, wrapHead, type ShareKey, type ShareSecret } from '@/lib/precheck/share/keys'
import { mergeShare, openRow, pastOf, printOf, sealRow, stateOf, statesOf, syncKey, type ShareCells, type ShareMerge, type SharePast, type ShareState } from '@/lib/precheck/share/state'
import type { ShareHead, SharePush } from '@/types/claimShare'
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
/** 받아 바뀔 진료: state = 합친 것, print = 맞춘 표시(서버 것의 지문), 나머지는 ShareMerge의 뜻 그대로 */
export type SharedTake = { visit: VisitAt; state: ShareState; print: string } & Pick<ShareMerge, 'memo' | 'news' | 'lost'>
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
  /** 도우미 입력 기록이 완료인가(풀었어도) */
  entered(key: string): boolean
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
  /** 서버에 있다고 아는 줄(진료 → 연 것). 이 줄 위에 고친 것만 올린다: 그새 바뀐 서버 줄을 덮지 않는다(ShareRow의 prev) */
  const known = new Map<string, Known>()
  /** 이 PC에도 서버에도 아무것도 없는 것을 본 진료: 그 뒤에 생긴 것은 처음 맞추는 것이 아니라 저마다 바꾼 것이다(AC-20603.7) */
  const bare = new Set<string>()
  /** 올리는 줄(IV → 그 진료와 올린 것). 올라갔다는 답이 오면 서버 줄이고 맞춘 표시가 된다 */
  const sending = new Map<string, { visit: VisitAt; row: Known; /** 잠글 때의 맞춘 표시 */ mark: string | undefined }>()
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
      takeKey(made)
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
      takeKey(opened)
      if (!opened) return reply({ ok: false, why: 'key' })
    }
    const mineKey = secret
    if (!mineKey) return reply({ ok: false, why: 'key' })
    key ??= await deriveShare(mineKey)
    if (Object.keys(head.wraps).some((slot) => slot.startsWith(`${m.target}/`))) return reply({ ok: true, kid: head.kid })
    // 새 달로 넘어갔다: 다음에 켜는 PC가 새 달로 열 수 있게 자리를 더한다(AC-20601.5)
    const mine = seeds.get(m.target)
    if (!mine) return reply({ ok: false, need: m.target })
    reply({ ok: true, kid: head.kid, ...(mine.size > 0 ? { add: { kid: head.kid, wraps: await wrapHead(mineKey, mine, head.wraps) } } : {}) })
  }

  /** 앞 열쇠로 안 것은 쓰지 않는다 */
  function takeKey(next: ShareSecret | null) {
    secret = next
    key = null
    known.clear()
    bare.clear()
    sending.clear()
  }

  const markOf = (visit: VisitAt) => deps.file(visit.month)?.drafts.get(syncKey(visit.key))

  /** 잠가서 보낼 줄로. 잠그는 사이 또 바뀌면 지문이 달라 다음에 다시 올라간다 */
  function sealAll(by: ShareKey, list: readonly { visit: VisitAt; state: ShareState }[]): Promise<SharePush[]> {
    return Promise.all(
      list.map(async ({ visit, state }) => {
        const before = known.get(visit.key)
        const mark = markOf(visit)
        const past = before ? pastOf(before.past, before.state, state) : {}
        const row = await sealRow(by, visit.key, visit.date, state, past)
        sending.set(row.iv, { visit, row: { iv: row.iv, state, past }, mark })
        return { ...row, prev: before?.iv ?? null }
      }),
    )
  }

  async function pull(m: SharePullAsk) {
    const fail = () => deps.post({ type: 'sharePull', ask: m.ask, ok: false })
    const by = key
    if (!by || !deps.ready(m.load)) return fail()
    // 겹쳐 읽은 줄 가운데 이미 합친 것은 다시 풀지 않는다
    const seen = new Set(m.all ? [] : [...known.values()].map((row) => row.iv))
    const opened = await Promise.all(m.rows.filter((row) => !seen.has((row as { iv?: string } | null)?.iv ?? '')).map(async (row) => ({ row, got: await openRow(by, row) })))
    // 푸는 사이 새로 불러왔거나 넣기 시작했으면 버린다. 여기서 합치기까지는 기다림이 없다: 다른 고침이 끼지 않는다
    if (by !== key || !deps.ready(m.load)) return fail()
    const fresh = new Map(opened.flatMap(({ row, got }) => (got ? [[got.key, { iv: (row as { iv: string }).iv, state: got.state, past: got.past }] as const] : [])))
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
      const mark = markOf(visit)
      // 새로 바뀐 줄만 읽었을 때 줄이 없는 것은 아는 그대로라는 뜻이다
      const old = known.get(visit.key)
      const theirs = fresh.get(visit.key) ?? (m.all ? undefined : old)
      // 지금 고치고 있는 사람의 글은 바꾸지 않는다(AC-20604.4). 손을 떼면 다시 받은 줄로 합친다
      if (theirs && visit.key === m.hold && (theirs.iv !== old?.iv || (mark ?? NOTHING) !== printOf(theirs.state))) {
        held = true
        continue
      }
      if (theirs) known.set(visit.key, theirs)
      else known.delete(visit.key)
      const merged = mergeShare(visit.key, local, mark ?? (deps.touched(visit.key) || bare.has(visit.key) ? '' : undefined), theirs?.state, deps.entered(visit.key), theirs?.past)
      if (!theirs && !merged.push) bare.add(visit.key)
      if (merged.push) push.push({ visit, state: merged.state })
      if (theirs && merged.take) taken.push({ visit, state: merged.state, print: printOf(theirs.state), memo: merged.memo, news: merged.news, ...(merged.lost === undefined ? {} : { lost: merged.lost }) })
      else if (merged.mark !== null) marks.push({ visit, print: merged.mark })
      // 아무것도 없는 것도 맞춘 것이다: 넣거나 고치고 올리기 전에 탭을 닫아도 다음에 '처음 맞추는 진료'로 보지 않게 도우미에 남긴다(AC-20603.7)
      else if (mark === undefined && !merged.push) marks.push({ visit, print: NOTHING })
    }
    if (taken.length + marks.length > 0) deps.apply(taken, marks)
    deps.post({ type: 'sharePull', ask: m.ask, ok: true, changed: taken.length, push: await sealAll(by, push), ...(held ? { held: true as const } : {}) })
  }

  /**
   * 도우미에 저장된 바뀜을 올린다(고친 글 · 완료 · 완료 풀림 · 특정내역 · 상병). 맞춘 표시만 저장한 것은 지문이 같아 올리지 않는다.
   * 아는 서버 줄과 맞춘 표시가 다르면(도우미 파일을 다시 읽어 받은 것이 없어졌거나 아직 이 탭에서 맞추지 않은 날) 다음 맞추기가 합쳐서 올린다
   */
  async function flush() {
    if (timer !== null) clearTimeout(timer)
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
      const row = known.get(visitKey)
      const mark = markOf(visit)
      if ((mark ?? NOTHING) !== (row ? printOf(row.state) : NOTHING)) return []
      const now = printOf(state)
      if ([...sending.values()].some((sent) => sent.visit.key === visitKey && printOf(sent.row.state) === now)) return [] // 맞추기가 올리는 중이다
      return mergeShare(visitKey, state, mark, row?.state).push ? [{ visit, state }] : []
    })
    if (list.length > 0) deps.post({ type: 'sharePush', rows: await sealAll(by, list) })
  }

  return {
    readKey,
    pull,
    /** 올라갔다는 답: 이제 서버 줄이고, 그 지문을 맞춘 표시로 둔다. dropped = 올라가지 못한 줄(다음 맞추기가 다시 합쳐 올린다) */
    pushed(ivs: readonly unknown[], dropped: readonly unknown[]) {
      const marks: SharedMark[] = []
      for (const iv of ivs) {
        const sent = typeof iv === 'string' ? sending.get(iv) : undefined
        if (!sent) continue
        known.set(sent.visit.key, sent.row)
        // 그새 도우미 파일을 다시 읽어 이 PC 것이 옛것으로 돌아갔으면(맞춘 표시도 옛것) 두지 않는다: 다음 맞추기가 서버 것을 다시 받는다
        if (markOf(sent.visit) === sent.mark) marks.push({ visit: sent.visit, print: printOf(sent.row.state) })
      }
      for (const iv of [...ivs, ...dropped]) if (typeof iv === 'string') sending.delete(iv)
      if (marks.length > 0) deps.apply([], marks)
    },
    /** 이 진료들이 도우미에 저장됐다 */
    saved(visitKeys: Iterable<string>) {
      if (!key) return
      for (const visitKey of visitKeys) waiting.add(visitKey)
      if (waiting.size > 0) timer ??= setTimeout(() => void flush(), PUSH_MS)
    },
    /** 새 불러오기가 앞 자료를 버리기 전에 부른다: 올리려고 모으던 것은 지금 내놓는다(새 기간에 그날이 없을 수 있다). 열쇠와 아는 서버 줄은 탭을 닫을 때까지 둔다 */
    reset() {
      void flush()
    },
  }
}

type Known = { iv: string; state: ShareState; past: SharePast }
const EMPTY: ShareCells = { drafts: new Map(), done: new Map() }
/** 아무것도 없는 진료의 지문: 그런 줄은 맞춘 표시를 두지 않는다 */
const NOTHING = printOf({ d: {}, x: {} })

function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
