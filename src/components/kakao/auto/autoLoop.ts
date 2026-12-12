import type { enterBackground, waitBackground, wantBackground } from '@/components/claim/bitLane'
import { todayInKorea } from '@/lib/analytics/dates'
import { compareVersions } from '@/lib/bridge/handshake'
import { KAKAO_HELPER, TALK_HELPER } from '@/lib/bridge/versions'
import type { KakaoClaim } from '@/lib/storage/kakao'
import type { BridgeState, HelloResult } from '@/types/bridge'
import type { KakaoAsk, KakaoReplyOf, KakaoSettings } from '@/types/kakao'
import { sendAsk, type Clinic } from '../panes/settings/model'
import type { KakaoAnswer } from '../useKakaoHelper'

// 카톡알림 저절로 돌기(spec kakao-alimtalk REQ-11311 · REQ-11312 · AC-11326.2, design.md 3-4, TASK-15 · TASK-28). 앱 틀 부품 KakaoAuto가 진짜 것에 이어 부른다.
// 모든 의원의 모든 화면에서 돌므로 할 일이 없으면 가볍게 끝낸다. 무엇이 실패해도 던지지 않고 다음 차례에 다시 본다.
//
// 한 차례(20초 뒤 처음, 그 뒤 1분마다. 앞 차례가 끝나지 않았으면 건너뜀):
//   1. 보는 중이면 끝.
//   2. 5분마다 kakao_tick — 시각이 된 줄 정리('rec'은 기록만으로)는 DB가 한다. 안 켠 의원(설정 없음 · 꺼짐)은 30분에 한 번 이것만 부른다.
//   3. 방식 'me' + 보내는 PC 있음 + 한도로 멈추지 않음 + 도우미에 닿는 브라우저일 때만 아래로 간다. 'rec'은 통로를 열지 않는다.
//   4. 이 PC가 보내는 PC인지는 10분 기억한다(보내는 PC가 바뀌면 바로 다시 묻는다). 보내는 PC면 시각이 된 줄이 있는지 먼저 읽어 보고, 없으면 통로를 건드리지 않는다.
//   5. 통로 차례(bitLane) → 브라우저 잠금(탭 하나만) → 도우미 판 · 열쇠 상태 → 차지 → 도우미 보내기 → 결과 적기를 줄이 없을 때까지 한 줄씩.
//      솔라피 문구와 이은 줄은 카톡(talk), 아니면 문자(send)다(settings/model의 sendAsk). 도우미가 카톡을 모르는 판(0.23.0 미만)이면 이은 문구가 하나라도 있는 동안 쉰다 —
//      어느 줄이 나올지는 차지해 봐야 알고, 차지한 줄은 되돌릴 수 없다.
//
// 화면이 통로를 쥐고 있으면: 보낼 줄이 있을 때(또는 이 PC가 보내는 PC인지 40분 넘게 못 봤을 때 — 1시간이면 '보내는 PC가 연결되지 않았어요'가 뜬다)만
// wantBackground로 쉬는 화면이 비켜 주기를 바란다. 보내는 PC가 아닌 비트 PC에서는 바라지 않는다.
// 비켜 주기: 화면이 통로를 달라고 하거나(stop) 이 부품이 떠나면 새 줄을 차지하지 않는다. 차지한 줄은 보내고 결과를 적은 뒤에야 통로를 놓는다 —
// 바로 잇기에서 보내는 도중 끊으면 도우미가 그 일을 마칠 때까지 새 화면이 E-BRIDGE-BUSY를 받는다.
// 다시 보내지 않기: 도우미 답을 못 받으면(통로 오류 · 3분 넘음) 적지 않고 쉰다. 그 줄은 10분 뒤 DB가 '확인 못 함'으로 하고, 다시 차지되지 않는다

export const START_MS = 20_000
export const TURN_MS = 60_000
export const TICK_MS = 5 * 60_000
export const OFF_MS = 30 * 60_000
/** 이 PC가 보내는 PC인지 기억하는 때 */
export const PROBE_MS = 10 * 60_000
/** 이만큼 못 봤으면 보낼 줄이 없어도 쉬는 화면이 비켜 주기를 바란다 */
export const PUSH_MS = 40 * 60_000
/** 통로 오류 · 다른 탭이 도우미를 쓰는 중이면 쉬는 때 */
export const REST_MS = 3 * 60_000
/** 화면이 떠난 뒤 이만큼 기다린다(다른 화면으로 옮기는 중이면 그 화면이 먼저) */
export const SETTLE_MS = 5_000
export const HELLO_MAX_MS = 30_000
/** 도우미 답은 길면 문자 82초 · 카톡 112초(보내기 전에 문구를 한 번 더 읽음)다. 이만큼 답이 없으면 통로를 놓는다 */
export const SEND_MAX_MS = 3 * 60_000
export const LOCK = 'ssk-kakao'

/** 이번에 연 통로(도우미 + 그 답을 푸는 Worker) */
export type KakaoAutoLane = {
  hello(): Promise<HelloResult>
  ask<A extends KakaoAsk>(ask: A): Promise<KakaoAnswer<A>>
  close(): void
}
export type KakaoAutoLocks = { request(name: string, options: { ifAvailable: true }, callback: (lock: unknown) => unknown): Promise<unknown> }
export type KakaoAutoDeps = {
  viewing(): boolean
  /** 크롬 묻는 창 없이 도우미에 닿을 수 있나 */
  canConnect(): boolean
  tick(pc: string | null): Promise<KakaoSettings | null>
  /** 보낼 시각이 된 대기 줄이 있나 */
  hasDue(): Promise<boolean>
  /** 솔라피 문구와 이은 문구가 하나라도 있나. 도우미가 카톡을 모르는 판일 때만 묻는다. 못 읽으면 던진다 */
  hasTalk(): Promise<boolean>
  /** 병원 이름 · 전화. 이름을 모르면 던진다 */
  clinic(): Promise<Clinic>
  claim(pc: string): Promise<KakaoClaim | null>
  report(id: string, pc: string, result: Omit<KakaoReplyOf<'send'>, 'do'>): Promise<boolean>
  open(): KakaoAutoLane
  lane: { enterBackground: typeof enterBackground; waitBackground: typeof waitBackground; wantBackground: typeof wantBackground }
  locks: KakaoAutoLocks | null
  now(): number
}

/** me 보내는 PC · other 다른 PC(도우미는 있음) · none 도우미가 없거나 옛 판 */
type Who = 'me' | 'other' | 'none'

/** 통로를 잠깐 못 쓴 것(다른 탭 · 끊김). 도우미가 없는 것과 가른다 */
const LOST: ReadonlySet<BridgeState> = new Set<BridgeState>(['busy', 'disconnected', 'connecting', 'asking'])

function within<T>(ms: number, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('kakao auto: no answer')), ms)
    work.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}

/** 이 PC가 보내는 PC인가와 그 도우미가 카톡(talk)을 아는가. 모르면(통로를 못 씀) null */
async function probe(lane: KakaoAutoLane, pc: string): Promise<{ who: Who; talk: boolean } | null> {
  const hello = await within(HELLO_MAX_MS, lane.hello())
  if (LOST.has(hello.state)) return null
  if (hello.state !== 'ready' || hello.helperVersion === undefined || compareVersions(hello.helperVersion, KAKAO_HELPER) < 0) return { who: 'none', talk: false }
  const status = await within(HELLO_MAX_MS, lane.ask({ do: 'status' }))
  if (!status.ok) return null
  return { who: status.reply.linked && status.reply.pcTag === pc ? 'me' : 'other', talk: compareVersions(hello.helperVersion, TALK_HELPER) >= 0 }
}

/** 돌기 시작한다. 돌려준 함수로 멈춘다(보내던 줄이 있으면 그 줄만 마친다) */
export function startKakaoAuto(deps: KakaoAutoDeps): () => void {
  let stopped = false
  let running = false
  let settings: KakaoSettings | null = null
  let nextTick = 0
  let restUntil = 0
  let known: { who: Who; pc: string; at: number } | null = null
  const sent = new Set<string>()
  let dropWant: (() => void) | null = null
  let cancelWait: (() => void) | null = null
  let settling: ReturnType<typeof setTimeout> | undefined

  /** 쉬는 화면이 비켜 주기를 바라고, 통로가 풀리면 다시 돈다 */
  const queueUp = () => {
    dropWant ??= deps.lane.wantBackground()
    cancelWait ??= deps.lane.waitBackground(() => {
      cancelWait = null
      clearTimeout(settling)
      settling = setTimeout(wake, SETTLE_MS)
    })
  }
  const giveUp = () => {
    clearTimeout(settling)
    cancelWait?.()
    cancelWait = null
    dropWant?.()
    dropWant = null
  }

  async function readSettings(): Promise<void> {
    const at = deps.now()
    nextTick = at + TICK_MS
    const mine = known?.who === 'me' && at - known.at < PROBE_MS
    const next = await deps.tick(mine ? known!.pc : null)
    settings = next?.enabled ? next : null
    if (settings === null) nextTick = at + OFF_MS
  }

  /** 지금 보낼 수 있는 보내는 PC 꼬리표 */
  function sendingPc(): string | null {
    if (settings === null || settings.mode !== 'me') return null
    const today = todayInKorea(new Date(deps.now()))
    return settings.pausedDay === today && settings.resumedDay !== today ? null : settings.pcTag
  }

  /** 시각이 된 줄을 한 줄씩. 차지한 줄은 멈추라는 신호가 와도 결과까지 적는다 */
  async function drain(lane: KakaoAutoLane, pc: string, leaving: () => boolean): Promise<void> {
    const clinic = await deps.clinic()
    let first = true
    while (!leaving()) {
      const taken = await deps.claim(pc)
      if (taken === null || sent.has(taken.msg.id)) {
        // 줄이 있다는데 하나도 못 받았다(한도 · 지운 문구). 1분마다 통로를 열지 않는다
        if (first) restUntil = deps.now() + TICK_MS
        return
      }
      first = false
      sent.add(taken.msg.id)
      const answer = await within(SEND_MAX_MS, lane.ask(sendAsk(taken, clinic)))
      if (answer.ok) {
        const { sent: out, arrived, type, code } = answer.reply
        await deps.report(taken.msg.id, pc, { sent: out, arrived, type, code }).catch(() => false)
      }
      if (!answer.ok || answer.reply.code === 'E-KAKAO-NET') {
        restUntil = deps.now() + REST_MS
        return
      }
    }
  }

  async function workLane(pc: string, due: boolean, leaving: () => boolean): Promise<void> {
    if (leaving()) return
    const lane = deps.open()
    try {
      const found = await probe(lane, pc)
      if (found === null) {
        restUntil = deps.now() + REST_MS
        return
      }
      known = { who: found.who, pc, at: deps.now() }
      if (found.who !== 'me' || !due) return
      // 도우미 판도 보내는 PC처럼 10분 기억한다. 그동안 새 판으로 바뀌면 다음에 물을 때 이어서 보낸다
      if (!found.talk && (await deps.hasTalk())) restUntil = deps.now() + PROBE_MS
      else await drain(lane, pc, leaving)
    } finally {
      lane.close()
    }
  }

  async function turn(): Promise<void> {
    if (deps.viewing()) return giveUp()
    if (deps.now() >= nextTick) await readSettings()
    const pc = sendingPc()
    if (stopped || pc === null || deps.now() < restUntil || !deps.canConnect()) return giveUp()
    if (known?.pc !== pc) known = null
    const age = known === null ? Infinity : deps.now() - known.at
    if (age < PROBE_MS && known?.who !== 'me') return giveUp()
    const due = await deps.hasDue()
    if (stopped || (age < PROBE_MS && !due)) return giveUp()

    let asked = false
    const free = deps.lane.enterBackground(() => {
      asked = true
    })
    if (free === null) return known?.who !== 'other' && (due || age >= PUSH_MS) ? queueUp() : giveUp()
    try {
      const work = () => workLane(pc, due, () => stopped || asked)
      if (deps.locks === null) await work()
      else await deps.locks.request(LOCK, { ifAvailable: true }, (lock) => (lock ? work() : undefined))
    } finally {
      free()
      if (asked && !stopped) queueUp()
      else giveUp()
    }
    // 보내는 PC로 새로 알았으면 소식을 바로 알린다(AC-11303.3 '접수 PC를 켜고 웹앱을 열면 바로 맞춰져요')
    if (!stopped && age >= PROBE_MS && known?.who === 'me') await readSettings()
  }

  function wake(): void {
    if (running || stopped) return
    running = true
    turn()
      .catch(() => {
        restUntil = deps.now() + REST_MS
      })
      .finally(() => {
        running = false
      })
  }

  let interval: ReturnType<typeof setInterval> | undefined
  const first = setTimeout(() => {
    wake()
    interval = setInterval(wake, TURN_MS)
  }, START_MS)
  return () => {
    stopped = true
    clearTimeout(first)
    clearInterval(interval)
    giveUp()
  }
}
