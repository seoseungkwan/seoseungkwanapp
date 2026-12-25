import { addDays, addMonths, compareYmd, monthOf, todayInKorea } from '@/lib/analytics/dates'
import { putShareItems, putShareWraps, readShareHead, readShareItems, startShare, type HeadRead, type ItemsRead } from '@/lib/storage/claimShare'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { ShareHead, ShareRow } from '@/types/claimShare'
import type { DateRange } from '@/types/dates'
import type { PrecheckToScreen } from '@/types/precheck'
import type { UseBridge } from '../useBridge'
import type { ClaimChannel, ClaimStream } from '../claimLoad'
import { checkHost } from '../phone/host/hostCheck'

// 컴퓨터끼리 고친 청구메모 · 완료 표시 맞추기의 차례(specs/claim-share design.md 6절, ADR-111). 잠긴 줄을 서버와 Worker 사이에서 나르기만 한다:
// 여기에는 열쇠도 풀린 글도 없다. 한 번에 하나만 돌고, 안 되면 던지지 않고 '못 맞춤'(failed)만 알린다 — 점검 · 입력은 이 PC 것으로 지금처럼 된다

/** 불러오기 · [비트에 입력]이 기다리는 시간. 넘으면 먼저 가고 뒤에서 마저 맞춘다(AC-20605.1) */
const WAIT_MS = 3_000
/** 답이 없는 서버를 실패로 보는 시간 */
const DB_MS = 20_000
/** 서버가 진료일이 이만큼 넘게 지난 줄을 지운다(claim_share_prune) */
const KEEP_DAYS = 120
const DAY_MS = 86_400_000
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
    start(head: ShareHead): Promise<ShareHead | null>
    putWraps(head: ShareHead): Promise<boolean>
    readItems(range: DateRange, since: string | null): Promise<ItemsRead>
    putItems(kid: string, rows: readonly ShareRow[]): Promise<string[]>
  }
  stream: ClaimStream
  /** 이 PC 비트가 로그인한 병원 것인가: 다른 병원 PC가 이 병원 열쇠를 만들지 않게 */
  mine(): Promise<boolean>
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
    start: (head) => startShare(supabaseBrowser(), head),
    putWraps: (head) => putShareWraps(supabaseBrowser(), head),
    readItems: (range, since) => readShareItems(supabaseBrowser(), range, since),
    putItems: (kid, rows) => putShareItems(supabaseBrowser(), kid, rows),
  },
  stream,
  mine: async () => (await checkHost(call)) === null,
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
  /** 여기까지 읽었다(서버 시각). null이면 기간의 모든 줄을 읽는다 */
  let since: string | null = null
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
        return kid === null ? 'failed' : 'ok'
      }
      if (answer.need) {
        month = answer.need
        ;({ id } = await deps.stream('claim.memos', { from: `${month}-01`, to: `${month}-28` }))
      } else if (answer.start) {
        if (!(await deps.mine())) return 'failed'
        head = await within(deps.db.start(answer.start), DB_MS)
        at = deps.now()
        if (!head) return 'failed'
      } else if (answer.why === 'key' && at !== null && at < deps.now() - RESTART_DAYS * DAY_MS) {
        head = null
        at = null
      } else return answer.why === 'few' ? 'off' : 'failed'
    }
    return 'failed'
  }

  async function upload(rows: readonly ShareRow[]): Promise<boolean> {
    if (rows.length === 0) return true
    if (kid === null) return false
    const sent = new Set(await within(deps.db.putItems(kid, rows), DB_MS))
    const ivs = rows.filter((row) => sent.has(row.item)).map((row) => row.iv)
    if (ivs.length > 0) channel.tell({ type: 'sharePushed', ivs })
    if (ivs.length === rows.length) return true
    kid = null // 다른 PC가 새 열쇠로 다시 시작했을 수 있다: 다음에 머리부터 본다. 못 올린 것은 Worker가 다시 내놓는다(AC-20605.2)
    return false
  }

  async function run(visible: DateRange) {
    const now = channel.lastLoad()
    if (now === null) return
    const oldest = addDays(todayInKorea(new Date(deps.now())), 1 - KEEP_DAYS)
    if (compareYmd(visible.to, oldest) < 0) return settle(false)
    const range = compareYmd(visible.from, oldest) < 0 ? { from: oldest, to: visible.to } : visible
    if (load !== now) kid = null
    load = now
    if (kid === null) {
      since = null
      const got = await getKey()
      if (got !== 'ok') return settle(got === 'failed')
    }
    const items = await within(deps.db.readItems(range, since), DB_MS)
    if (!items?.ok) return settle(true)
    const held = editing()
    const answer = await channel.ask<PullAnswer>({ type: 'sharePull', ask: channel.nextAsk(), load: now, range, rows: items.rows, all: since === null, ...(held === null ? {} : { hold: held }) })
    // 그새 새로 불러왔거나 넣는 중이거나 저장이 막혔다: 다음에 같은 자리부터 다시 맞춘다
    if (!answer.ok) return
    if (!answer.held) since = items.last
    settle(!(await upload(answer.push)), answer.changed > 0)
  }

  // Worker가 저장한 바뀜(고친 글 · 완료)을 스스로 내놓는다. 열쇠가 없으면 다음 맞추기가 올린다
  channel.onShare((rows) => {
    if (kid !== null) void enqueue(async () => void ((await upload(rows)) || settle(true)))
  })

  const share: ClaimShare = {
    async sync(visible) {
      await within(enqueue(() => run(visible)), WAIT_MS)
    },
    poll(visible) {
      if (waiting === 0) void enqueue(() => run(visible))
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
