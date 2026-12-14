import { tellSnapshotsSaved } from '@/lib/snapshot/savedSignal'
import type { SavedWork } from './saved'

// 뒤에서 미리 세기: 저장본과 옛 날 · 달 줄을 Worker가 세어 보내면 여기 모아 둔다. 화면은 그동안 멈추지 않는다.
// 도착한 것 가운데 화면이 먼저 물었던 자리가 있으면 저절로 올리기가 끝났을 때와 같은 신호(savedSignal)를 보내 통계 화면이 조용히 다시 읽게 한다.
// 값은 모두 지어낸 세계에서 센 것이다. Worker는 네트워크 · 저장소를 쓰지 않는다

export type Lane = SavedWork['lane']
export type WarmAsk = { today: string; lanes: Lane[] } | { want: string }
/** 글은 JSON. 조각째 복사하면 받는 쪽 화면이 멈칫한다. failed = 세다가 오류가 나서 그만둔다(Worker 안의 오류는 onerror로 저절로 오지 않는다) */
export type WarmReply = { parts: [slot: string, json: string][] } | { failed: true }
export type WarmWorker = Pick<Worker, 'postMessage' | 'terminate'> & { onmessage: ((event: MessageEvent<WarmReply>) => void) | null; onerror: ((event: never) => void) | null }

export type Warm = {
  /** 그 자리의 값. 아직이면 null(세고 있다), 셀 Worker가 없거나 죽었으면 undefined */
  get(slot: string, lane: Lane): object | null | undefined
  /** 그 자리가 도착할 때까지. 셀 Worker가 없으면 바로 끝난다 */
  when(slot: string, lane: Lane): Promise<void>
  start(lane: Lane): void
}

/** 이 창에서 Worker를 나란히 돌려도 되는 코어 수 */
const CORES_FOR_LANES = 6
/** 잇달아 온 것을 이만큼 모아 한 번 알린다 */
const TELL_SOON = 1_500
/** 아직 올 것이 남았으면 이만큼 더 모은다. 신호마다 통계 화면이 24달 줄을 다시 읽어 잠깐씩 멈칫하기 때문이다 */
const TELL_LATER = 8_000
const ALL: Lane[] = [0, 1, 2]

/** 브라우저의 진짜 Worker인가. 시험 도구의 흉내 Worker는 같은 창에서 돌아 화면을 멈춘다 */
const realWorker = () => typeof Worker === 'function' && Function.prototype.toString.call(Worker).includes('[native code]')
const makeWorker = (): WarmWorker | null =>
  realWorker() ? (new Worker(new URL('./warm.worker.ts', import.meta.url), { type: 'module' }) as WarmWorker) : null

export function createWarm(today: string, make: () => WarmWorker | null = makeWorker, tell: () => void = tellSnapshotsSaved): Warm {
  const got = new Map<string, string>()
  const read = new Map<string, object | null>()
  const missed = new Set<string>()
  const waiting = new Map<string, (() => void)[]>()
  const lanes = new Map<Lane, WarmWorker | null>()
  let told = false
  let timer: ReturnType<typeof setTimeout> | null = null

  const settle = (slot: string) => {
    for (const done of waiting.get(slot) ?? []) done()
    waiting.delete(slot)
  }
  function take(parts: [slot: string, json: string][]): void {
    let asked = false
    for (const [slot, json] of parts) {
      got.set(slot, json)
      asked = missed.delete(slot) || asked
      settle(slot)
    }
    if (!asked) return
    const last = missed.size === 0
    if (timer !== null && !last) return
    if (timer !== null) clearTimeout(timer)
    timer = setTimeout(
      () => {
        timer = null
        told = true
        tell()
      },
      told && !last ? TELL_LATER : TELL_SOON,
    )
  }

  function start(lane: Lane): void {
    if (lanes.has(lane)) return
    const mine = (globalThis.navigator?.hardwareConcurrency ?? 0) >= CORES_FOR_LANES ? [lane] : ALL
    const worker = make()
    for (const each of mine) lanes.set(each, worker)
    if (worker === null) return
    const quit = () => {
      for (const each of mine) lanes.set(each, null)
      for (const slot of [...waiting.keys()]) settle(slot)
      worker.terminate()
    }
    worker.onmessage = ({ data }) => ('failed' in data ? quit() : take(data.parts))
    worker.onerror = quit
    worker.postMessage({ today, lanes: mine } satisfies WarmAsk)
  }

  return {
    start,
    get(slot, lane) {
      const json = got.get(slot)
      if (json !== undefined) {
        if (!read.has(slot)) read.set(slot, JSON.parse(json) as object | null)
        return read.get(slot)
      }
      start(lane)
      const worker = lanes.get(lane) ?? null
      if (worker === null) return undefined
      if (!missed.has(slot)) worker.postMessage({ want: slot } satisfies WarmAsk)
      missed.add(slot)
      return null
    },
    async when(slot, lane) {
      start(lane)
      const worker = lanes.get(lane) ?? null
      if (got.has(slot) || worker === null) return
      worker.postMessage({ want: slot } satisfies WarmAsk)
      await new Promise<void>((done) => waiting.set(slot, [...(waiting.get(slot) ?? []), done]))
    },
  }
}

/** Worker 안: 맡은 줄의 일을 차례로 돌고, 화면이 기다리는 자리가 있으면 그 일을 먼저 한다. 일 사이마다 숨을 돌려 그 말을 듣는다 */
export async function runWarm(works: readonly SavedWork[], wanted: ReadonlySet<string>, send: (reply: WarmReply) => void): Promise<void> {
  const left = [...works]
  while (left.length > 0) {
    await new Promise((next) => setTimeout(next))
    const first = left.findIndex(({ slots }) => slots.some((slot) => wanted.has(slot)))
    const [work] = left.splice(Math.max(0, first), 1)
    try {
      send({ parts: work!.run().map(([slot, value]) => [slot, JSON.stringify(value)]) })
    } catch {
      send({ failed: true })
      return
    }
  }
}
