import { addDays, addMonths, compareYmd, monthOf, todayInKorea } from '@/lib/analytics/dates'
import { putShareItems, putShareWraps, readShareHead, readShareItems, readShareRows, startShare, type HeadRead, type ItemsPut, type ItemsRead } from '@/lib/storage/claimShare'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { ShareHead, SharePush, ShareRow } from '@/types/claimShare'
import type { DateRange } from '@/types/dates'
import type { PrecheckToScreen } from '@/types/precheck'
import type { UseBridge } from '../useBridge'
import type { ClaimChannel, ClaimStream } from '../claimLoad'
import { bitMarkOf } from '../phone/host/hostCheck'

// 컴퓨터끼리 고친 청구메모 · 완료 표시 맞추기의 차례(specs/claim-share design.md 6절, ADR-111). 잠긴 줄을 서버와 Worker 사이에서 나르기만 한다:
// 여기에는 열쇠도 풀린 글도 없다. 한 번에 하나만 돌고, 안 되면 던지지 않고 '못 맞춤'(failed)만 알린다 — 점검 · 입력은 이 PC 것으로 지금처럼 된다

/** 불러오기 · [비트에 입력]이 기다리는 시간. 넘으면 먼저 가고 뒤에서 마저 맞춘다(AC-20605.1) */
const WAIT_MS = 3_000
/** 답이 없는 서버를 실패로 보는 시간 */
const DB_MS = 20_000
/** 겹쳐 읽기를 그치는 시간: 마지막 줄을 본 지 이만큼 지나도 새 줄이 없으면 늦게 끝난 저장도 없다 */
const SETTLE_MS = 10_000
/** 그새 다른 PC가 바꿔 못 올린 줄이 있을 때 다시 합쳐 올리는 횟수 */
const TURNS = 3
/** 서버가 진료일이 이만큼 넘게 지난 줄을 지운다(claim_share_prune). 이만큼 지난 날까지는 있다 */
const KEEP_DAYS = 120
const DAY_MS = 86_400_000
/** 도우미에 물어도 열쇠를 못 얻었으면 저절로 맞추기가 쉬는 시간: 20초마다 물으면 통로를 다른 창(저절로 올리기)에 비켜 주지 못한다 */
const KEY_REST_MS = 5 * 60_000
/** 풀리는 머리를 새로 고쳐 두는 날 수 · 아무도 못 푸는 머리를 새로 시작하는 날 수(서버 claim_share_start와 같다) */
const REFRESH_DAYS = 20
const RESTART_DAYS = 45
/** 열쇠를 얻는 물음의 한도: 달 넷 읽기 · 새로 시작 · 마지막 답 */
const KEY_STEPS = 8

type KeyAnswer = Extract<PrecheckToScreen, { type: 'shareKey' }>
type PullAnswer = Extract<PrecheckToScreen, { type: 'sharePull' }>

export type ShareDeps = {
  db: {
    readHead(): Promise<HeadRead>
    start(head: ShareHead, mark: string): Promise<ShareHead | null>
    putWraps(head: ShareHead): Promise<boolean>
    readItems(range: DateRange, since: string | null, settled: boolean): Promise<ItemsRead>
    /** 번호로 읽기: 비트에서 진료일이 바뀌어 그 기간에 없는 줄 */
    readRows(items: readonly string[]): Promise<{ ok: true; rows: ShareRow[] } | { ok: false }>
    putItems(kid: string, rows: readonly SharePush[]): Promise<ItemsPut>
  }
  stream: ClaimStream
  /** 이 PC 비트의 표시(없으면 null). 로그인한 병원에 묶인 비트인지는 서버가 본다: 다른 병원 PC가 이 병원 열쇠를 만들지 않게(AC-20605.3) */
  mark(): Promise<string | null>
  now(): number
}

/** failed = 마지막 맞추기가 안 됐다. version = 다른 컴퓨터 것을 받아 목록이 바뀐 횟수 */
export type ShareSnapshot = { failed: boolean; version: number }

export type ClaimShare = {
  /** 지금 맞춘다. 다 됐거나 3초가 지나면 끝난다(던지지 않는다) */
  sync(visible: DateRange): Promise<void>
  /** 저절로 맞추기: 앞 것이 도는 중이면 하지 않는다 */
  poll(visible: DateRange): void
  /** 지금 손대고 있는 진료(없으면 null): 그 글은 다른 컴퓨터 것으로 바꾸지 않는다(AC-20604.4). 돌려준 함수로 거둔다 */
  hold(editing: () => string | null): () => void
  subscribe(fn: () => void): () => void
  snapshot(): ShareSnapshot
}

/** 앱이 쓰는 부품 */
export const shareDeps = (call: UseBridge['call'], stream: ClaimStream): ShareDeps => ({
  db: {
    readHead: () => readShareHead(supabaseBrowser()),
    start: (head, mark) => startShare(supabaseBrowser(), head, mark),
    putWraps: (head) => putShareWraps(supabaseBrowser(), head),
    readItems: (range, since, settled) => readShareItems(supabaseBrowser(), range, since, settled),
    readRows: (items) => readShareRows(supabaseBrowser(), items),
    putItems: (kid, rows) => putShareItems(supabaseBrowser(), kid, rows),
  },
  stream,
  mark: async () => {
    const bit = await bitMarkOf(call)
    return 'mark' in bit ? bit.mark : null
  },
  now: Date.now,
})

/** 답 또는 시간 넘음(null) */
async function within<A>(answer: Promise<A>, waitMs: number): Promise<A | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), waitMs)
  })
  try {
    return await Promise.race([answer, late])
  } finally {
    clearTimeout(timer)
  }
}

const lanes = new WeakMap<ClaimChannel, { use(deps: ShareDeps): void; share: ClaimShare }>()

/** Worker(통로) 하나에 하나: 다른 탭에 다녀와도 열쇠와 어디까지 읽었는지가 남는다. 다시 부르면 새 부품(다시 붙은 비트 통로)으로 바꿔 쓴다 */
export function claimShare(channel: ClaimChannel, deps: ShareDeps): ClaimShare {
  const known = lanes.get(channel) ?? createLane(channel)
  lanes.set(channel, known)
  known.use(deps)
  return known.share
}

function createLane(channel: ClaimChannel) {
  let deps!: ShareDeps
  /** Worker가 쥔 병원 열쇠 번호. null이면 다음 맞추기가 머리부터 본다 */
  let kid: string | null = null
  /** kid · since를 얻은 불러오기 */
  let load: number | null = null
  /** 여기까지 읽었다(서버 시각). null이면 기간의 모든 줄을 읽는다. sinceAt = 그 시각을 처음 본 때(이 PC 시각) · settled = 겹쳐 읽기까지 끝났다 */
  let since: string | null = null
  let sinceAt = 0
  let settled = false
  /** 마지막으로 맞춘 기간 */
  let last: DateRange | null = null
  /** 못 올린 줄의 번호: 그새 다른 PC가 바꿨다 */
  let missed: string[] = []
  /** 이때까지 저절로 맞추기는 열쇠를 다시 묻지 않는다 */
  let restUntil = 0
  let editing: () => string | null = () => null
  let queue: Promise<void> = Promise.resolve()
  let waiting = 0
  let state: ShareSnapshot = { failed: false, version: 0 }
  const listeners = new Set<() => void>()

  function settle(failed: boolean, changed = false) {
    if (state.failed === failed && !changed) return
    state = { failed, version: state.version + (changed ? 1 : 0) }
    for (const fn of [...listeners]) fn()
  }
  function enqueue(job: () => Promise<void>): Promise<void> {
    waiting++
    queue = queue
      .then(job)
      .catch(() => settle(true))
      .finally(() => void waiting--)
    return queue
  }

  /** 병원 열쇠 얻기(REQ-20601): 머리 → Worker가 달라는 달의 청구메모 → 새로 만들기 · 자리 더하기. off = 맞출 수 없는 병원(지난 메모가 거의 없음) */
  async function getKey(): Promise<'ok' | 'off' | 'failed'> {
    const read = await within(deps.db.readHead(), DB_MS)
    if (!read?.ok) return 'failed'
    let { head, at } = read
    const target = addMonths(monthOf(todayInKorea(new Date(deps.now()))), -2)
    let id: string | null = null
    let month: string | null = null
    for (let step = 0; step < KEY_STEPS; step++) {
      const answer: KeyAnswer = await channel.ask<KeyAnswer>({ type: 'shareKey', ask: channel.nextAsk(), head, target, id, month })
      id = null
      if (answer.ok) {
        const old = at !== null && at < deps.now() - REFRESH_DAYS * DAY_MS
        const next = answer.add ?? (old ? head : null)
        if (next) await within(deps.db.putWraps(next), DB_MS)
        kid = answer.kid ?? null
        restUntil = 0
        return kid === null ? 'failed' : 'ok'
      }
      if (answer.need) {
        month = answer.need
        restUntil = deps.now() + KEY_REST_MS
        ;({ id } = await deps.stream('claim.memos', { from: `${month}-01`, to: `${month}-28` }))
      } else if (answer.start) {
        restUntil = deps.now() + KEY_REST_MS
        const mark = await deps.mark()
        if (mark === null) return 'failed'
        head = await within(deps.db.start(answer.start, mark), DB_MS)
        at = deps.now()
        if (!head) return 'failed'
      } else if (answer.why === 'key' && at !== null && at < deps.now() - RESTART_DAYS * DAY_MS) {
        head = null
        at = null
      } else return answer.why === 'few' ? 'off' : 'failed'
    }
    return 'failed'
  }

  const oldestDay = () => addDays(todayInKorea(new Date(deps.now())), -KEEP_DAYS)

  /** 올리기. stale = 그새 다른 PC가 바꾼 줄이 있어 못 올렸다(다시 받아 합쳐야 한다), failed = 서버가 안 된다. 어느 쪽이든 Worker에 줄마다 알린다 */
  async function upload(rows: readonly SharePush[]): Promise<'ok' | 'stale' | 'failed'> {
    if (rows.length === 0) return 'ok'
    const oldest = oldestDay()
    // 서버가 바로 지울 지난 날은 이 PC에만 둔다(AC-20605.4). 열쇠가 없으면 다음 맞추기가 올린다
    const list = kid === null ? [] : rows.filter((row) => compareYmd(row.date, oldest) >= 0)
    const put: ItemsPut = kid === null || list.length === 0 ? { ok: true, items: [] } : ((await within(deps.db.putItems(kid, list), DB_MS)) ?? { ok: false, items: [] })
    const sent = new Set(put.items)
    channel.tell({ type: 'sharePushed', ivs: list.filter((row) => sent.has(row.item)).map((row) => row.iv), dropped: rows.filter((row) => !list.includes(row) || !sent.has(row.item)).map((row) => row.iv) })
    if (put.ok) {
      missed = list.filter((row) => !sent.has(row.item)).map((row) => row.item)
      return missed.length === 0 ? 'ok' : 'stale'
    }
    kid = null // 다른 PC가 새 열쇠로 다시 시작했을 수 있다: 다음에 머리부터 본다. 못 올린 것은 Worker가 다시 내놓는다(AC-20605.2)
    return 'failed'
  }

  async function run(visible: DateRange, auto = false) {
    const now = channel.lastLoad()
    if (now === null) return
    if (load !== now) {
      kid = null
      restUntil = 0
    }
    load = now
    const oldest = oldestDay()
    if (compareYmd(visible.to, oldest) < 0) return settle(false)
    const range = compareYmd(visible.from, oldest) < 0 ? { from: oldest, to: visible.to } : visible
    if (last?.from !== range.from || last.to !== range.to) since = null
    last = range
    if (kid === null) {
      if (auto && deps.now() < restUntil) return
      since = null
      const got = await getKey()
      if (got !== 'ok') return settle(got === 'failed')
    }
    let changed = false
    for (let turn = 0; turn < TURNS; turn++) {
      const items = await within(deps.db.readItems(range, since, since !== null && settled), DB_MS)
      if (!items?.ok) return settle(true, changed)
      const there = new Set(items.rows.map((row) => row.item))
      const far = missed.filter((item) => !there.has(item))
      const moved = far.length === 0 ? { ok: true as const, rows: [] } : await within(deps.db.readRows(far), DB_MS)
      if (!moved?.ok) return settle(true, changed)
      missed = []
      const held = editing()
      const answer = await channel.ask<PullAnswer>({ type: 'sharePull', ask: channel.nextAsk(), load: now, range, rows: [...items.rows, ...moved.rows], all: since === null, ...(held === null ? {} : { hold: held }) })
      // 그새 새로 불러왔거나 넣는 중이거나 저장이 막혔다: 다음에 같은 자리부터 다시 맞춘다
      if (!answer.ok) return changed ? settle(state.failed, true) : undefined
      changed ||= answer.changed > 0
      if (!answer.held) {
        const same = since !== null && items.last === since
        settled = same && deps.now() - sinceAt >= SETTLE_MS
        if (!same) sinceAt = deps.now()
        since = items.last
      }
      const did = await upload(answer.push)
      if (did !== 'stale') return settle(did === 'failed', changed)
      since = null
    }
    settle(true, changed)
  }

  // Worker가 저장한 바뀜(고친 글 · 완료)을 스스로 내놓는다
  channel.onShare((rows) => {
    void enqueue(async () => {
      const did = await upload(rows)
      if (did === 'failed') return settle(true)
      if (did === 'ok' || !last) return
      since = null
      await run(last)
    })
  })

  const share: ClaimShare = {
    async sync(visible) {
      await within(enqueue(() => run(visible)), WAIT_MS)
    },
    poll(visible) {
      if (waiting === 0) void enqueue(() => run(visible, true))
    },
    hold(next) {
      editing = next
      return () => {
        if (editing === next) editing = () => null
      }
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    snapshot: () => state,
  }
  return { use: (next: ShareDeps) => void (deps = next), share }
}
