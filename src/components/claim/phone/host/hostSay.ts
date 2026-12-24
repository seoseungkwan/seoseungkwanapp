import { BridgeError } from '@/lib/bridge/protocol'
import type { HostOrder, HostSay } from '@/types/bridge'
import type { RelayView } from '../pc/usePhoneRelay'

// 이어 주는 쪽(/phone-host)과 도우미가 주고받는 글(specs/phone-always design.md 3절 · 5절).
// 알리는 것은 기기 이름 · 이은 때 · 마지막 연락 · 날짜와 수 · 오류 번호뿐이다(AC-19704.3). 도우미는 모양이 조금이라도 다른 글을 버리므로 여기서 맞춘다

/** 도우미가 받는 한도(lib/bridge/protocol.ts isHostSay) */
const MAX_DEVICES = 20
const MAX_LABEL = 20
/** 소식 사이: 카드에서 시킨 일이 5초 안에 닿게(AC-19704.2) */
export const HOST_SAY_MS = 2000

export const EMPTY_SAY: HostSay = { v: 1, devices: [], wait: false, adding: false, run: null, erp: null, working: false, code: null }

/** 서버가 준 때(+00:00 · 마이크로초)를 도우미가 받는 모양(밀리초 · Z)으로. 못 읽으면 null */
function isoOf(at: string | null): string | null {
  const ms = at === null ? NaN : Date.parse(at)
  return Number.isNaN(ms) ? null : new Date(ms).toISOString()
}
/** 이름 1~20자, 제어 글자 없이 */
const labelOf = (label: string) => label.replace(/\p{C}/gu, '').trim().slice(0, MAX_LABEL) || '폰'

/** 이어 주기의 모습 → 도우미에 알리는 글 */
export function toHostSay(view: RelayView, { working }: { working: boolean }): HostSay {
  switch (view.k) {
    case 'none':
      return { ...EMPTY_SAY, working }
    case 'off':
      return { ...EMPTY_SAY, working, code: view.code }
    case 'wait':
      return { ...EMPTY_SAY, working, wait: true }
    case 'on':
      return {
        v: 1,
        devices: view.devices.slice(0, MAX_DEVICES).map(({ link, label, pairedAt, seen }) => ({ link, label: labelOf(label), pairedAt: isoOf(pairedAt) ?? new Date(0).toISOString(), seen: isoOf(seen) })),
        wait: false,
        adding: view.adding,
        run: view.run ? { day: view.run.day, total: view.run.total, stopping: view.run.stopping } : null,
        erp: view.erp ? { from: view.erp.from, to: view.erp.to } : null,
        working,
        code: view.code,
      }
  }
}

/** 도우미가 전한 글 → 카드가 그리는 모습(청구 탭의 지금 카드와 같은 그림). 넣은 수는 알리지 않아 0이다 */
export function fromHostSay(say: HostSay): RelayView {
  if (say.devices.length === 0) return say.wait ? { k: 'wait' } : { k: 'off', code: say.code }
  return {
    k: 'on',
    devices: say.devices,
    adding: say.adding,
    run: say.run ? { ...say.run, done: 0 } : null,
    ...(say.erp ? { erp: say.erp } : {}),
    code: say.code,
  }
}

export type HostNews = { login: 'ok' | 'needed'; say: HostSay }
export type HostReply = { window: boolean; do: HostOrder[] }

/**
 * 도우미에 알리기: 2초마다, 그리고 바뀌면 바로. 한 번에 하나만 보낸다(도우미는 명령을 차례로 해서 비트에 넣는 동안은 답이 늦다).
 * 그사이 바뀐 것은 답이 온 바로 뒤에 알린다. 답에 든 시킨 일은 도우미가 한 번만 주므로, 멈춘 뒤 온 답 말고는 모두 넘긴다
 */
export function createHostTalk({ send, read, onReply, onFail }: { send(news: HostNews): Promise<HostReply>; read(): HostNews; onReply(reply: HostReply): void; onFail(code: string): void }) {
  let timer: ReturnType<typeof setInterval> | null = null
  let busy = false
  let last = ''
  async function tell(onlyChanged: boolean) {
    if (timer === null || busy) return
    const news = read()
    const text = JSON.stringify(news)
    if (onlyChanged && text === last) return
    busy = true
    last = text
    const mine = timer
    try {
      const reply = await send(news)
      if (timer === mine) onReply(reply)
    } catch (error) {
      last = '' // 닿지 않았다: 다음 때 다시 알린다
      if (timer === mine) onFail(error instanceof BridgeError ? error.code : 'E-BRIDGE-REJECTED')
      return
    } finally {
      busy = false
    }
    void tell(true)
  }
  return {
    start() {
      if (timer !== null) return
      timer = setInterval(() => void tell(false), HOST_SAY_MS)
      void tell(false)
    },
    /** 알릴 것이 바뀌었을 수 있다: 다르면 바로 알린다 */
    changed: () => void tell(true),
    stop() {
      if (timer !== null) clearInterval(timer)
      timer = null
    },
  }
}
export type HostTalk = ReturnType<typeof createHostTalk>

export type HostHands = { [K in Exclude<HostOrder['k'], 'unpair'>]: () => void | Promise<unknown> } & { unpair(link: string): void | Promise<unknown> }

/** 끝나지 않는 일 하나가 끊기 · 끄기를 막지 않게 기다리는 끝 */
const ORDER_MS = 10_000

/** 시킨 일을 온 차례대로, 앞일이 끝난 뒤 한다(로그아웃 뒤 닫기). 하나가 실패해도 나머지를 한다 */
export async function runOrders(orders: readonly HostOrder[], hands: HostHands): Promise<void> {
  for (const order of orders) {
    const job = (async () => order.k === 'unpair' ? hands.unpair(order.link) : hands[order.k]())()
    // 실패는 이어 주기가 제 번호로 카드에 알린다. 여기서는 다음 일을 잇는다
    await within(job, ORDER_MS)
  }
}

/** 그 일이 끝나거나(실패도 끝) ms가 지날 때까지 기다린다 */
export function within(job: Promise<unknown>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    const done = () => {
      clearTimeout(timer)
      resolve()
    }
    job.then(done, done)
  })
}
