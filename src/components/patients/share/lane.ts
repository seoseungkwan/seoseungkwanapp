import { bitMarkOf } from '@/components/claim/phone/host/hostCheck'
import { DB_MS, KEY_REST_MS, openShareKey, within } from '@/components/claim/share/openKey'
import type { UseBridge } from '@/components/claim/useBridge'
import { addDays, compareYmd, todayInKorea } from '@/lib/analytics/dates'
import type { HeadRead, ItemsPut, ItemsRead } from '@/lib/storage/claimShare'
import { putMarkRows, putMarkWraps, readMarkHead, readMarkItems, startMarkShare } from '@/lib/storage/contactShare'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { ShareHead, SharePush } from '@/types/claimShare'
import type { DateRange } from '@/types/dates'
import type { PatientsScreenMessage, PatientsWorkerMessage } from '@/types/patients'
import type { PatientsWorkerHandle } from '../usePatientsWorker'

// 컴퓨터끼리 연락 표시 맞추기의 차례(specs/account-share design.md 5절, ADR-113). 청구 맞추기(components/claim/share/lane.ts)와 같은 꼴이다:
// 잠긴 줄을 서버와 Worker 사이에서 나르기만 하고(열쇠도 풀린 줄도 없다), 한 번에 하나만 돌고, 안 되면 던지지 않고 '못 맞춤'만 알린다.
// 명단 · 표시는 이것을 기다리지 않는다(AC-20901.7)

/** 겹쳐 읽기를 그치는 시간: 마지막 줄을 본 지 이만큼 지나도 새 줄이 없으면 늦게 끝난 저장도 없다 */
const SETTLE_MS = 10_000
/** 그새 다른 PC가 바꿔 못 올린 줄이 있을 때 다시 합쳐 올리는 횟수 */
const TURNS = 3
/** 서버가 표시한 지 이만큼 넘은 줄을 지운다(contact_share_prune) */
const KEEP_DAYS = 120
/** 시계가 앞선 PC가 적은 날까지 읽는다 */
const AHEAD_DAYS = 30
/** Worker가 답하지 않는 것을 실패로 보는 시간. Worker가 도우미 조각을 기다리는 시간(60초)보다 길다 */
const ASK_MS = 90_000

type Said<T extends PatientsWorkerMessage['type']> = Extract<PatientsWorkerMessage, { type: T }>
type Question = Extract<PatientsScreenMessage, { type: 'share-key' | 'share-pull' }>

export type ContactShareDeps = {
  db: {
    readHead(): Promise<HeadRead>
    start(head: ShareHead, mark: string): Promise<ShareHead | null>
    putWraps(head: ShareHead): Promise<boolean>
    readItems(range: DateRange, since: string | null, settled: boolean): Promise<ItemsRead>
    putItems(kid: string, rows: readonly SharePush[]): Promise<ItemsPut>
  }
  /** 그 기간의 claim.memos 묶음 번호(도우미 → Worker로 바로 간다) */
  memos(range: DateRange): Promise<string>
  /** 이 PC 비트의 표시(없으면 null). 로그인한 병원에 묶인 비트인지는 서버가 본다 */
  mark(): Promise<string | null>
  now(): number
}

export type ContactShare = {
  /** 화면이 떠 있는 동안 Worker의 말을 듣는다. 돌려준 함수로 그친다 */
  listen(): () => void
  /** 명단을 (다시) 열었다: 모든 줄을 받아 맞춘다 */
  open(): void
  /** 저절로 맞추기: 새 줄만. 앞 것이 도는 중이면 하지 않는다 */
  poll(): void
  subscribe(fn: () => void): () => void
  /** 마지막 맞추기가 안 됐다 */
  failed(): boolean
}

/** 앱이 쓰는 부품 */
export const contactShareDeps = ({ call, stream }: Pick<UseBridge, 'call' | 'stream'>): ContactShareDeps => ({
  db: {
    readHead: () => readMarkHead(supabaseBrowser()),
    start: (head, mark) => startMarkShare(supabaseBrowser(), head, mark),
    putWraps: (head) => putMarkWraps(supabaseBrowser(), head),
    readItems: (range, since, settled) => readMarkItems(supabaseBrowser(), range, since, settled),
    putItems: (kid, rows) => putMarkRows(supabaseBrowser(), kid, rows),
  },
  memos: async (range) => (await stream('claim.memos', range)).id,
  mark: async () => {
    const bit = await bitMarkOf(call)
    return 'mark' in bit ? bit.mark : null
  },
  now: Date.now,
})

const lanes = new WeakMap<PatientsWorkerHandle, { use(deps: ContactShareDeps): void; share: ContactShare }>()

/** 환자 Worker 하나에 하나. 다시 부르면 새 부품(다시 붙은 비트 통로)으로 바꿔 쓴다 */
export function contactShare(worker: PatientsWorkerHandle, deps: ContactShareDeps): ContactShare {
  const known = lanes.get(worker) ?? createLane(worker)
  lanes.set(worker, known)
  known.use(deps)
  return known.share
}

function createLane(worker: PatientsWorkerHandle) {
  let deps!: ContactShareDeps
  /** Worker가 쥔 병원 열쇠 번호. null이면 다음 맞추기가 머리부터 본다 */
  let kid: string | null = null
  /** 여기까지 읽었다(서버 시각). null이면 모든 줄을 읽는다. sinceAt = 그 시각을 처음 본 때 · settled = 겹쳐 읽기까지 끝났다 */
  let since: string | null = null
  let sinceAt = 0
  let settled = false
  /** 이때까지 저절로 맞추기는 열쇠를 다시 묻지 않는다 */
  let restUntil = 0
  let queue: Promise<void> = Promise.resolve()
  let waiting = 0
  let failed = false
  let asks = 0
  let listening = false
  const answers = new Map<number, (message: PatientsWorkerMessage | null) => void>()
  const listeners = new Set<() => void>()
  const tell = (message: PatientsScreenMessage) => worker.postMessage(message, [])

  function settle(next: boolean) {
    if (!listening || failed === next) return
    failed = next
    for (const fn of [...listeners]) fn()
  }
  function enqueue(job: () => Promise<void>) {
    waiting++
    queue = queue
      .then(() => (listening ? job() : undefined))
      .catch(() => settle(true))
      .finally(() => void waiting--)
  }
  function ask<T extends Question['type']>(question: Omit<Extract<Question, { type: T }>, 'ask'>): Promise<Said<T> | null> {
    if (!listening) return Promise.resolve(null) // 그친 뒤에는 답을 못 듣는다
    const number = ++asks
    const answer = new Promise<PatientsWorkerMessage | null>((resolve) => answers.set(number, resolve))
    tell({ ...question, ask: number } as unknown as Question)
    return within(answer as Promise<Said<T> | null>, ASK_MS).finally(() => void answers.delete(number))
  }

  /** 올리기. stale = 그새 다른 PC가 바꾼 줄이 있다(다시 받아 합쳐야 한다). 어느 쪽이든 Worker에 줄마다 알린다 */
  async function upload(rows: readonly SharePush[]): Promise<'ok' | 'stale' | 'failed'> {
    if (rows.length === 0) return 'ok'
    // 서버가 바로 지울 지난 날은 이 PC에만 둔다. 열쇠가 없으면 다음 맞추기가 올린다
    const oldest = addDays(todayInKorea(new Date(deps.now())), -KEEP_DAYS)
    // 그친 뒤에는 올리지 않는다(관리자 보기로 바뀌었을 수 있다). 못 올린 것은 도우미 파일에 남아 있다
    const list = kid === null || !listening ? [] : rows.filter((row) => compareYmd(row.date, oldest) >= 0)
    const put: ItemsPut = kid === null || list.length === 0 ? { ok: true, items: [] } : ((await within(deps.db.putItems(kid, list), DB_MS)) ?? { ok: false, items: [] })
    const sent = new Set(put.items)
    const isIn = (row: SharePush) => list.includes(row) && sent.has(row.item)
    tell({ type: 'share-pushed', ivs: rows.filter(isIn).map((row) => row.iv), dropped: rows.filter((row) => !isIn(row)).map((row) => row.iv) })
    if (put.ok) return list.every(isIn) ? 'ok' : 'stale'
    kid = null // 다른 PC가 새 열쇠로 다시 시작했을 수 있다: 다음에 머리부터 본다. 못 올린 것은 도우미 파일에 남아 있다
    return 'failed'
  }

  async function run() {
    if (kid === null) {
      if (deps.now() < restUntil) return
      since = null
      const got = await openShareKey({
        readHead: () => deps.db.readHead(),
        start: (head, mark) => deps.db.start(head, mark),
        putWraps: (head) => deps.db.putWraps(head),
        ask: async (m) => (await ask<'share-key'>({ type: 'share-key', ...m })) ?? { ok: false, why: 'bad' },
        memos: (range) => deps.memos(range),
        mark: () => deps.mark(),
        now: () => deps.now(),
        rest: () => (restUntil = deps.now() + KEY_REST_MS),
      })
      if (typeof got === 'string') return settle(got === 'failed')
      kid = got.kid
      restUntil = 0
    }
    for (let turn = 0; turn < TURNS; turn++) {
      const today = todayInKorea(new Date(deps.now()))
      const items = await within(deps.db.readItems({ from: addDays(today, -KEEP_DAYS), to: addDays(today, AHEAD_DAYS) }, since, since !== null && settled), DB_MS)
      if (!items?.ok) return settle(true)
      const answer = await ask<'share-pull'>({ type: 'share-pull', rows: items.rows, all: since === null })
      // 다음에 같은 자리부터 다시 맞춘다. 저장을 못 읽은 것은 명단이 이미 알린다. 받은 것을 저장하지 못했거나 답이 없는 것은 여기서만 안다
      if (!answer?.ok) return settle(answer?.why !== 'store')
      const same = since !== null && items.last === since
      settled = same && deps.now() - sinceAt >= SETTLE_MS
      if (!same) sinceAt = deps.now()
      since = items.last
      const did = await upload(answer.push)
      if (did !== 'stale') return settle(did === 'failed')
      since = null
    }
    settle(true)
  }

  function onMessage(event: Event) {
    const message = (event as MessageEvent<PatientsWorkerMessage>).data
    if (message.type === 'share-key' || message.type === 'share-pull') return answers.get(message.ask)?.(message)
    // Worker가 저장한 바꿈을 스스로 내놓는다
    if (message.type !== 'share-push') return
    enqueue(async () => {
      const did = await upload(message.rows)
      if (did === 'failed') return settle(true)
      if (did === 'ok') return
      since = null
      await run()
    })
  }

  const share: ContactShare = {
    listen() {
      listening = true
      worker.addEventListener('message', onMessage)
      // 이때부터 Worker가 누른 바꿈을 도우미 파일에 '아직 못 올린 것'으로도 적는다
      tell({ type: 'share-on' })
      return () => {
        listening = false
        worker.removeEventListener('message', onMessage)
        // 듣지 못한 답을 기다리지 않는다. 못 올린 것은 도우미 파일에 남아 있다
        for (const resolve of answers.values()) resolve(null)
      }
    },
    open() {
      enqueue(() => {
        since = null
        restUntil = 0
        return run()
      })
    },
    poll() {
      if (waiting === 0) enqueue(run)
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    failed: () => failed,
  }
  return { use: (next: ContactShareDeps) => void (deps = next), share }
}
