import type { PhoneSide } from '@/types/phoneMemo'
import type { TickSource } from '@/workers/tickClient'
import { linkCodeOf, type PhoneLinkCode } from './errors'
import { MAX_MSGS, type LinkState, type PollReply, type PolledMsg } from './server'

// 짝 묻기 돌이(specs/phone-memo AC-19112.2 · AC-19106.1 · AC-19106.4). 시계(workers/tickClient)가 울릴 때마다 phone_poll(link, side, 마지막 번호)를 부른다.
// 묻기는 겹치지 않는다(묻는 중에 울리면 건너뜀). 받은 글은 번호 차례로 한 번씩만 onMsg로 넘긴다(잠긴 글 그대로 — 푸는 것은 Worker).
// 상태가 off면 그 답의 글은 버리고 멈춘 뒤 onOff(열쇠를 지울 차례, AC-19103.2 · AC-19101.8). 묻기가 실패하면 번호만 onError로 알리고 다음 시계에 다시 묻는다(AC-19114.4)

/** 묻는 간격: PC 4초(그 기기가 연락하는 동안 · 짝짓기 중 1초), 폰은 답을 기다릴 때 · 넣는 중 1초 · 그 밖 5초(AC-19119.1 · .2) */
export const POLL_MS = { pc: 4000, pcNear: 1000, phoneWait: 1000, phone: 5000 } as const
/** 폰 화면(청구메모 · ERP 마감)의 묻는 간격 */
export const phoneEvery = (view: { waiting: string | null; page: { kind: string } }): number => (view.waiting !== null || view.page.kind === 'run' ? POLL_MS.phoneWait : POLL_MS.phone)
/** 상대 연락 때가 바뀐 지 이만큼 안이면 화면을 열어 둔 것이다(폰은 5초마다 묻는다) */
export const NEAR_MS = 15_000
/** 상대 마지막 연락이 이보다 오래면 답이 없는 것(AC-19106.4) */
export const AWAY_MS = 2 * 60_000

/** 상대 마지막 연락이 몇 분 전인가(내림, 음수 없음). 모르면 null */
export function awayMinutes(otherSeen: string | null, now: number): number | null {
  const seen = otherSeen === null ? Number.NaN : Date.parse(otherSeen)
  return Number.isNaN(seen) ? null : Math.max(0, Math.floor((now - seen) / 60_000))
}
/** 상대 마지막 연락이 2분을 넘었나. 아직 연락한 적이 없으면(null) 거짓 — 화면이 따로 본다 */
export function isAway(otherSeen: string | null, now: number): boolean {
  const seen = otherSeen === null ? Number.NaN : Date.parse(otherSeen)
  return !Number.isNaN(seen) && now - seen > AWAY_MS
}

export type PollState = { state: LinkState; otherSeen: string | null; away: number | null }
export type PollerDeps = {
  poll(link: string, side: PhoneSide, after: number): Promise<PollReply>
  ticks: TickSource
  now?: () => number
  /** 받은 잠긴 글 하나(번호 차례, 한 번씩) */
  onMsg(msg: PolledMsg): void
  onState?(state: PollState): void
  onOff?(): void
  onError?(code: PhoneLinkCode): void
}

type Run = { link: string; side: PhoneSide; ms: number; after: number; busy: boolean }

export function createPoller(deps: PollerDeps) {
  const now = deps.now ?? Date.now
  let run: Run | null = null

  function stop(): void {
    run = null
    deps.ticks.stop()
  }
  async function tick(): Promise<void> {
    const current = run
    if (!current || current.busy) return
    current.busy = true
    let full = false
    try {
      const reply = await deps.poll(current.link, current.side, current.after)
      if (run !== current) return // 멈췄거나 다른 짝으로 다시 시작했다
      deps.onState?.({ state: reply.state, otherSeen: reply.otherSeen, away: awayMinutes(reply.otherSeen, now()) })
      // 끝난 짝: 같은 답에 글이 와도 넘기지 않고 off부터 처리한다(AC-19101.8)
      if (reply.state === 'off') {
        if (run === current) {
          stop()
          deps.onOff?.()
        }
        return
      }
      for (const msg of [...reply.msgs].sort((a, b) => a.id - b.id)) {
        if (run !== current) return
        if (msg.id <= current.after) continue
        current.after = msg.id // 받는 쪽이 던져도 다시 넘기지 않는다
        deps.onMsg(msg)
      }
      full = reply.msgs.length >= MAX_MSGS
    } catch (error) {
      if (run === current) deps.onError?.(linkCodeOf(error))
    } finally {
      current.busy = false
    }
    // 한 번에 꽉 차 왔으면 남은 글을 바로 이어 묻는다
    if (full && run === current) void tick()
  }

  return {
    /** 그 짝 묻기를 시작한다(앞 묻기는 멈춤). 바로 한 번 묻고, 그다음은 시계마다. after = 이미 받은 마지막 글 번호 */
    start(link: string, side: PhoneSide, ms: number, after = 0): void {
      stop()
      run = { link, side, ms, after, busy: false }
      deps.ticks.start(ms, () => void tick())
      void tick()
    },
    /** 간격 바꾸기(폰: 답을 기다릴 때 2초 · 그 밖 5초). 같은 간격이면 그대로 */
    setInterval(ms: number): void {
      if (!run || run.ms === ms) return
      run.ms = ms
      deps.ticks.start(ms, () => void tick())
    },
    stop,
    running: () => run !== null,
    /** 이미 받은 마지막 글 번호(다시 시작할 때 after로 넘긴다) */
    lastId: () => run?.after ?? 0,
  }
}
export type Poller = ReturnType<typeof createPoller>
