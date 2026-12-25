import { addDays, compareYmd, isYmd, todayInKorea } from '@/lib/analytics/dates'
import { isRecord } from '@/lib/bridge/protocol'
import { createKeyring } from '@/lib/precheck/share/keyring'
import { isSealedText, lock, unlock, type ShareKey } from '@/lib/precheck/share/keys'
import type { SharePush } from '@/types/claimShare'
import type { ContactStoreData, MarkChange, PatientsScreenMessage, PatientsWorkerMessage } from '@/types/patients'
import type { AssembleResult } from './assemble'

// 컴퓨터끼리 연락 표시 맞추기의 Worker 쪽(specs/account-share design.md 2~4절, ADR-113) [환자 자료 구역].
// 줄 열쇠에는 차트번호가 들어 있다. 병원 열쇠와 푼 줄은 이 메모리에만 있고 화면으로는 잠긴 줄 · 번호 · 수만 나간다. 네트워크는 화면(components/patients/share)이 한다

const HEAD = 'ssk-contact-share-v1'
/** 저장된 뒤 이만큼 모아 한 번에 올린다 */
const PUSH_MS = 1000
/** 서버는 표시한 지 120일 넘은 줄을 지운다(contact_share_prune). 하루 남기고 올리지 않는다: 올리자마자 지워지는 줄을 되풀이하지 않게 */
const KEEP_DAYS = 119
const MARK_KEY = /^[frslv]\|/

/** 받아서 바꿀 표시. on이 null이면 푼다 */
export type MarkTake = MarkChange & { key: string }

const rowAad = (item: string, date: string) => `${HEAD}|row|${item}|${date}`
/** 줄의 날: 표시한 날, 푼 것은 푼 날 */
const dayOf = ({ on, at }: MarkChange) => on ?? todayInKorea(new Date(at))

export const isAt = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0
export const isMarkChange = (x: unknown): x is MarkChange => isRecord(x) && (x.on === null || (typeof x.on === 'string' && isYmd(x.on))) && isAt(x.at)

async function sealMark(by: ShareKey, key: string, change: MarkChange, prev: string | null): Promise<SharePush> {
  const item = await by.itemOf(key)
  const date = dayOf(change)
  return { item, date, ...(await lock(by.text, rowAad(item, date), new TextEncoder().encode(JSON.stringify({ v: 1, k: key, on: change.on, at: change.at })))), prev }
}

/** 받은 줄을 연다. 다른 열쇠 · 바꿔 끼운 줄 · 모양이 틀린 글이면 null이다 */
async function openMark(by: ShareKey, row: unknown): Promise<(MarkTake & { iv: string }) | null> {
  if (!isRecord(row) || typeof row.item !== 'string' || typeof row.date !== 'string' || !isSealedText(row)) return null
  const bytes = await unlock(by.text, rowAad(row.item, row.date), row)
  if (!bytes) return null
  try {
    const raw: unknown = JSON.parse(new TextDecoder().decode(bytes))
    const key = isRecord(raw) && raw.v === 1 ? raw.k : null
    if (typeof key !== 'string' || !MARK_KEY.test(key) || !isMarkChange(raw)) return null
    return { key, on: raw.on, at: raw.at, iv: row.iv }
  } catch {
    return null
  }
}

type Ask<T extends PatientsScreenMessage['type']> = Extract<PatientsScreenMessage, { type: T }>

export type ContactShareDeps = {
  post(message: PatientsWorkerMessage): void
  /** 도우미가 준 claim.memos */
  take(id: string): Promise<AssembleResult>
  /** 불러온 저장. 못 읽었거나 다시 읽는 중이면 null */
  store(): ContactStoreData | null
  /** 이 화면의 오늘 */
  today(): string
  /** 받은 것을 저장 줄에 넣는다. 저장됐거나 바꿀 것이 없으면 참 */
  merge(takes: readonly MarkTake[]): Promise<boolean>
}

export function createContactShare(deps: ContactShareDeps) {
  let on = false
  /** 서버에 있다고 아는 줄(줄 열쇠 → 연 것) */
  const known = new Map<string, MarkChange & { iv: string }>()
  /** 올리는 줄(IV → 그 표시). 올라갔다는 답이 오면 서버 줄이다 */
  const sending = new Map<string, MarkTake>()
  /** 이 탭에서 그 줄에 마지막으로 준 때 */
  const given = new Map<string, number>()
  const waiting = new Set<string>()
  /** 이 PC가 본 가장 나중 때 */
  const latest = () => [...known.values()].reduce((top, { at }) => Math.max(top, at), deps.store()?.seen ?? 0)
  /** 본 때가 이 PC의 시계보다 앞이고 아직 적어 두지 않았다: 탭을 닫으면 잊어, 다음에 누른 것이 본 것보다 앞이 된다 */
  const slow = () => latest() > Math.max(Date.now(), deps.store()?.seen ?? 0)
  let timer: ReturnType<typeof setTimeout> | null = null
  const ring = createKeyring({
    read: async (id) => {
      const taken = await deps.take(id)
      return taken.ok ? taken.json : null
    },
    changed: () => {
      known.clear()
      sending.clear()
    },
  })

  const keeps = (change: MarkChange) => compareYmd(dayOf(change), addDays(deps.today(), -KEEP_DAYS)) >= 0
  function seal(by: ShareKey, list: readonly MarkTake[]): Promise<SharePush[]> {
    return Promise.all(
      list.map(async ({ key, on: day, at }) => {
        const row = await sealMark(by, key, { on: day, at }, known.get(key)?.iv ?? null)
        sending.set(row.iv, { key, on: day, at })
        return row
      }),
    )
  }
  /** 아직 서버에 없는 이 PC의 바꿈. 서버에 줄이 없는데 푼 것은 올릴 것이 없다 */
  function owed(store: ContactStoreData, key: string): MarkTake | null {
    const change = store.pend && Object.hasOwn(store.pend, key) ? store.pend[key] : undefined
    const row = known.get(key)
    if (!change || !keeps(change) || (row ? change.at <= row.at : change.on === null)) return null
    return { key, ...change }
  }

  async function flush() {
    timer = null
    const by = ring.key()
    const store = deps.store()
    const keys = [...waiting]
    waiting.clear()
    if (!by || !store) return // 남긴 칸(pend)에 있으니 다음 맞추기가 올린다
    const list = keys.flatMap((key) => {
      const change = owed(store, key)
      // 맞추기가 이미 올리는 중이면 두 번 올리지 않는다
      return change && ![...sending.values()].some((sent) => sent.key === key && sent.at === change.at) ? [change] : []
    })
    if (list.length > 0) deps.post({ type: 'share-push', rows: await seal(by, list) })
  }
  function saved(keys: Iterable<string>) {
    if (!on || !ring.key()) return
    for (const key of keys) waiting.add(key)
    if (waiting.size > 0) timer ??= setTimeout(() => void flush(), PUSH_MS)
  }

  return {
    start() {
      on = true
    },
    /** 누른 것의 때. 아는 서버 줄과 앞서 누른 것보다 늘 뒤다: 시계가 느린 PC라도 보고 바꾼 것은 나중 것이다. 맞추기를 켜지 않았으면 적지 않는다 */
    stamp(keys: readonly string[]): number | undefined {
      if (!on) return undefined
      const pend = deps.store()?.pend
      let at = Math.max(Date.now(), latest() + 1)
      for (const key of keys) at = Math.max(at, (given.get(key) ?? -1) + 1, (pend && Object.hasOwn(pend, key) ? pend[key].at : -1) + 1)
      for (const key of keys) given.set(key, at)
      return at
    },
    /** 저장할 때 함께 적을 본 때. 맞추기를 켜지 않았으면 적지 않는다 */
    seen: (): Pick<ContactStoreData, 'seen'> => (on && latest() > 0 ? { seen: latest() } : {}),
    slow,
    /** 이 바꿈은 더 남겨 둘 까닭이 없다: 서버에 있거나 더 나중 것이 있거나 너무 오래됐다 */
    landed: (key: string, change: MarkChange) => (known.get(key)?.at ?? -1) >= change.at || !keeps(change),
    async readKey({ ask, head, target, id, month }: Ask<'share-key'>) {
      deps.post({ type: 'share-key', ask, ...(await ring.answer({ head, target, id, month })) })
    },
    async pull({ ask, rows, all }: Ask<'share-pull'>) {
      const fail = (why: 'store' | 'save') => deps.post({ type: 'share-pull', ask, ok: false, why })
      const by = ring.key()
      if (!deps.store()) return fail('store')
      if (!by) return fail('save')
      // 아는 줄은 다시 풀지 않는다
      const seen = new Set([...known.values()].map((row) => row.iv))
      const ivOf = (row: unknown) => (isRecord(row) && typeof row.iv === 'string' ? row.iv : '')
      const opened = await Promise.all(rows.filter((row) => !seen.has(ivOf(row))).map((row) => openMark(by, row)))
      const store = deps.store()
      if (!store) return fail('store')
      if (by !== ring.key()) return fail('save')
      if (all) {
        const there = new Set(rows.map(ivOf))
        for (const [key, row] of known) if (!there.has(row.iv)) known.delete(key)
      }
      for (const row of opened) if (row) known.set(row.key, { iv: row.iv, on: row.on, at: row.at })
      // 새 줄만 보지 않고 아는 줄을 모두 견준다: 명단을 다시 읽어 이제야 둘 수 있게 된 표시도 받는다
      const takes: MarkTake[] = []
      const push: MarkTake[] = []
      for (const [key, row] of known) {
        const change = owed(store, key)
        if (change) push.push(change)
        else if (row.on !== (Object.hasOwn(store.marks, key) ? store.marks[key] : null)) takes.push({ key, on: row.on, at: row.at })
      }
      for (const key of new Set([...Object.keys(store.marks), ...Object.keys(store.pend ?? {})])) {
        if (known.has(key) || !MARK_KEY.test(key)) continue
        // 때를 모르는 옛 표시는 0이다: 처음 맞출 때 합쳐지기만 하고, 다른 PC가 그 뒤 바꾼 것을 덮지 않는다
        const change = store.pend && Object.hasOwn(store.pend, key) ? owed(store, key) : { key, on: store.marks[key], at: 0 }
        if (change && keeps(change)) push.push(change)
      }
      const before = store.marks
      if ((takes.length > 0 || slow()) && !(await deps.merge(takes))) return fail('save')
      deps.post({ type: 'share-pull', ask, ok: true, changed: deps.store()?.marks === before ? 0 : takes.length, push: await seal(by, push) })
    },
    /** 올라갔다는 답. dropped = 올라가지 못한 줄(다음 맞추기가 다시 합쳐 올린다) */
    pushed({ ivs, dropped }: Ask<'share-pushed'>) {
      const store = deps.store()
      for (const iv of ivs) {
        const sent = sending.get(iv)
        if (!sent) continue
        known.set(sent.key, { iv, on: sent.on, at: sent.at })
        // 올리는 사이 또 바꿨다
        if (store && owed(store, sent.key)) saved([sent.key])
      }
      for (const iv of [...ivs, ...dropped]) sending.delete(iv)
    },
    /** 이 표시들이 도우미에 저장됐다 */
    saved,
  }
}
