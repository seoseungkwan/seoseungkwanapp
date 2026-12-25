import type { CalAppt } from '@/types/calendar'
import type { GcalDeps } from './deps'
import { pullOnce } from './pull'
import { pushAppt, pushOffDay, pushWaiting, type PushOutcome } from './push'
import { getGcalStatus, refreshGcalStatus, setGcalStatus, type SyncNowResult } from './status'

// 맞춤 돌기(spec google-link REQ-8525·REQ-8526, design.md 10-5): 한 PC에서는 잠금('ssk-gcal', ifAvailable)을 쥔 탭 하나만 돈다.
// 켜자마자 받고, 1분마다 깨어 받아 오는 간격(pullMin)이 지났거나 실패 중이면 받기 + 보내기, 아니면 못 보낸 것만 보낸다.
// 창이 다시 보이면 바로 받는다. 예약 탭에 들어오면 requestPull(이끄는 탭이 아니어도 한 번). 한 탭 안에서는 한 번에 하나씩 차례로
// 이미 구글에 있는 예약을 고친 것은 늘 먼저 받고 보낸다(spec gcal-pull-first REQ-20801). 안 그러면 구글에서 방금 옮긴 시간을 옛 시간으로 덮는다

export const TICK_MS = 60_000
export const GCAL_LOCK = 'ssk-gcal'

export type LockLike = { request(name: string, options: { ifAvailable: true }, callback: (lock: unknown) => unknown): Promise<unknown> }
export type VisibleDoc = {
  visibilityState: string
  addEventListener(type: 'visibilitychange', listener: () => void): void
  removeEventListener(type: 'visibilitychange', listener: () => void): void
}
export type LoopEnv = { locks?: LockLike | null; doc?: VisibleDoc | null }

type Loop = {
  deps: GcalDeps
  run(kind: 'pull' | 'push'): Promise<SyncNowResult>
  /** 그 탭의 차례 줄에 넣는다(받기가 겹치지 않게) */
  enqueue<T>(job: () => Promise<T>): Promise<T>
}

let active: Loop | null = null
const pending = new Set<Promise<unknown>>()

function track<T>(p: Promise<T>): Promise<T> {
  pending.add(p)
  const done = () => {
    pending.delete(p)
  }
  p.then(done, done)
  return p
}

/** 지금 하는 맞춤(받기·보내기·잠금 잡기)이 다 끝날 때까지 기다린다(시험·화면이 결과를 본 뒤 그리게) */
export async function gcalIdle(): Promise<void> {
  while (pending.size) await Promise.allSettled([...pending])
}

function defaultEnv(): LoopEnv {
  const nav = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { locks?: unknown })
  return {
    locks: nav?.locks ? (nav.locks as unknown as LockLike) : null,
    doc: typeof document === 'undefined' ? null : document,
  }
}

/** 받고 보내기 한 번. 받지 못하면 보내지 않는다(보낼 것은 남는다) */
async function pullThenPush(deps: GcalDeps): Promise<SyncNowResult> {
  const pulled = await pullOnce(deps)
  if (!pulled.ok) return { ok: false, code: pulled.code }
  const pushed = await pushWaiting(deps)
  return pushed.ok ? { ok: true, changed: pulled.changed, sent: pushed.sent, at: pulled.at } : { ok: false, code: pushed.code }
}

/** 못 보낸 것 가운데 이미 구글에 있는 예약을 고친 것이 있나. 구글에 적지 않는 병원은 비우기만 하니 거짓 */
async function editsWaiting(deps: GcalDeps): Promise<boolean> {
  const link = await deps.store.loadLink()
  if (!link || !link.calendarId || !link.linkedOn || !link.rules.send) return false
  return (await deps.store.listWaitingAppts(link.linkedOn)).some((a) => a.gWait !== 'new')
}

/** 저장한 예약 하나: 고친 것이면 먼저 받고(새 예약은 받을 것이 없다), 지금 모습을 다시 읽어 보낸다. 받지 못하면 보내지 않고 남긴다 */
async function sendSaved(deps: GcalDeps, appt: CalAppt): Promise<PushOutcome> {
  if (appt.gWait !== 'new') {
    const pulled = await pullOnce(deps)
    if (!pulled.ok) return pulled.off ? { ok: true, did: 'none' } : { ok: false, code: pulled.code }
  }
  try {
    const fresh = appt.gEventId === null ? appt : (await deps.store.findAppts([appt.gEventId]))[0]
    return fresh ? await pushAppt(deps, fresh) : { ok: true, did: 'none' } // 없으면 구글에서 지워 웹앱도 지운 것
  } catch {
    return { ok: false, code: null }
  }
}

/** 이은 병원에서 맞춤을 돌린다(GcalSync가 부름). 돌려준 함수로 멈춘다 — 잠금을 놓고 타이머·듣기를 거둔다 */
export function startGcalLoop(deps: GcalDeps, env: LoopEnv = defaultEnv()): () => void {
  const locks = env.locks ?? null
  const doc = env.doc ?? null
  let stopped = false
  let leader = false
  let acquiring = false
  let release: (() => void) | null = null
  let lastPull = Number.NEGATIVE_INFINITY
  let queue: Promise<unknown> = Promise.resolve()

  const once = async (kind: 'pull' | 'push'): Promise<SyncNowResult> => {
    setGcalStatus({ running: true })
    let result: SyncNowResult
    try {
      if (kind === 'pull' || (await editsWaiting(deps))) {
        result = await pullThenPush(deps)
        lastPull = Date.now()
      } else {
        const pushed = await pushWaiting(deps, { skipEdits: true }) // 고른 뒤 막 저장된 고친 것은 받기 없이 보내지 않는다
        result = pushed.ok ? { ok: true, changed: 0, sent: pushed.sent, at: deps.now().toISOString() } : { ok: false, code: pushed.code }
      }
    } catch {
      result = { ok: false, code: null }
    }
    const status = await refreshGcalStatus(deps).catch(() => getGcalStatus())
    const failing = status.linked && (status.failCode !== null || (!result.ok && result.code !== null))
    setGcalStatus({ running: false, nextTryAt: failing ? new Date(Date.now() + TICK_MS).toISOString() : null })
    return result
  }

  const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
    const next = queue.then(job)
    queue = next.catch(() => undefined)
    return track(next)
  }
  const run = (kind: 'pull' | 'push'): Promise<SyncNowResult> => enqueue(() => once(kind))

  const lead = () => {
    if (stopped || leader || acquiring) return
    if (!locks) {
      leader = true
      void run('pull')
      return
    }
    acquiring = true
    const got = new Promise<boolean>((resolve) => {
      locks
        .request(GCAL_LOCK, { ifAvailable: true }, (lock) => {
          if (!lock || stopped) {
            resolve(false)
            return undefined
          }
          resolve(true)
          return new Promise<void>((done) => {
            release = done // 멈출 때까지 쥔다
          })
        })
        .catch(() => resolve(false))
    })
    void track(
      got.then((ok) => {
        acquiring = false
        if (!ok || stopped) return
        leader = true
        return run('pull')
      }),
    )
  }

  const tick = () => {
    if (stopped) return
    if (!leader) {
      // 다른 탭이 이끄는 동안에도 켜고 끈 것·못 보낸 수를 따라간다(DB만 읽음, gcal-send AC-14302.3)
      void track(refreshGcalStatus(deps).catch(() => getGcalStatus()))
      return lead()
    }
    const status = getGcalStatus()
    const due = Date.now() - lastPull >= status.pullMin * 60_000 || status.failCode !== null
    void run(due ? 'pull' : 'push')
  }

  const onVisible = () => {
    if (!stopped && leader && doc?.visibilityState === 'visible') void run('pull')
  }

  const loop: Loop = { deps, run, enqueue }
  active = loop
  const timer = setInterval(tick, TICK_MS)
  doc?.addEventListener('visibilitychange', onVisible)
  void track(refreshGcalStatus(deps).catch(() => getGcalStatus()))
  lead()

  return () => {
    if (stopped) return
    stopped = true
    clearInterval(timer)
    doc?.removeEventListener('visibilitychange', onVisible)
    release?.()
    release = null
    if (active === loop) active = null
  }
}

/** 돌고 있는 맞춤의 deps(없으면 null) */
export function activeGcalDeps(): GcalDeps | null {
  return active?.deps ?? null
}

/** 예약 탭에 들어옴: 바로 한 번 받는다(이끄는 탭이 아니어도) */
export function requestPull(): void {
  if (active) void active.run('pull')
}

/** [지금 맞추기]·[다시 시도]: 바로 받고 보내 바뀐 수·시각(또는 번호). 돌고 있지 않으면 { ok: false, code: null } */
export async function syncNow(): Promise<SyncNowResult> {
  return active ? active.run('pull') : { ok: false, code: null }
}

/** 지금 받고 보내기(설정에서 색을 바꾼 뒤). 이 탭에서 맞춤이 돌면 그 차례 줄에서, 아니면 받은 deps로 한 번 */
export async function matchNow(deps: GcalDeps): Promise<SyncNowResult> {
  return active ? active.run('pull') : pullThenPush(deps)
}

/** 저장한 예약 하나를 바로 보낸다(고친 것은 먼저 받고 + 상태 다시 읽기). 맞춤이 돌고 있지 않으면 보내지 않는다 */
export async function sendAppt(appt: CalAppt): Promise<PushOutcome> {
  const loop = active
  if (!loop) return { ok: false, code: null }
  const out = await loop.enqueue(() => sendSaved(loop.deps, appt))
  await track(refreshGcalStatus(loop.deps).catch(() => getGcalStatus()))
  return out
}

/** 그날 off 줄을 바로 보낸다(직원 탭 휴가 저장 뒤 날마다, 못 보내면 조용히 다음 맞춤) */
export async function sendOffDay(day: string): Promise<PushOutcome> {
  const loop = active
  if (!loop) return { ok: false, code: null }
  const out = await track(pushOffDay(loop.deps, day))
  await track(refreshGcalStatus(loop.deps).catch(() => getGcalStatus()))
  return out
}
