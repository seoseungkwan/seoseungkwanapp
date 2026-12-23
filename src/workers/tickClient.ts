// 화면이 시계 Worker(tick.worker.ts)를 부르는 입구(specs/phone-memo AC-19112.2). 간격만 맡기고 tick만 받는다 — 자료는 오가지 않는다.
// 가려진 탭에서는 화면 시계(setInterval)가 크게 늦어지므로 Worker 안 시계를 쓴다. Worker를 못 만들거나 멈추면 화면 시계로 이어 간다

export type TickAsk = { type: 'start'; ms: number } | { type: 'stop' }
export type TickSay = { type: 'tick' }
/** 시계 하나: start는 앞 간격을 바꿔 다시 맡기고, stop은 끈다 */
export type TickSource = { start(ms: number, onTick: () => void): void; stop(): void }

export const MIN_TICK_MS = 250
export const MAX_TICK_MS = 10 * 60_000
const DEFAULT_TICK_MS = 4000

/** 간격을 0.25초 ~ 10분 안으로(숫자가 아니면 4초) */
export const tickMs = (ms: number) => (Number.isFinite(ms) ? Math.min(Math.max(Math.round(ms), MIN_TICK_MS), MAX_TICK_MS) : DEFAULT_TICK_MS)

const createTickWorker = () => new Worker(new URL('./tick.worker.ts', import.meta.url), { type: 'module' })

export function createTicker(make: (() => Worker) | null = typeof Worker === 'undefined' ? null : createTickWorker): TickSource {
  let worker: Worker | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  let onTick: (() => void) | null = null
  let ms = DEFAULT_TICK_MS
  // Worker가 한 번 안 되면 이 시계는 화면 시계만 쓴다
  let plain = make === null

  const ring = () => onTick?.()
  const clear = () => {
    if (timer !== null) clearInterval(timer)
    timer = null
  }
  const end = () => {
    worker?.terminate()
    worker = null
  }
  const fallBack = () => {
    plain = true
    end()
    clear()
    if (onTick) timer = setInterval(ring, ms)
  }
  function open(): Worker {
    if (worker) return worker
    const made = (make as () => Worker)()
    made.onmessage = (event: MessageEvent<TickSay>) => {
      if (worker === made && event.data?.type === 'tick') ring()
    }
    made.onerror = () => {
      if (worker === made) fallBack()
    }
    worker = made
    return made
  }

  return {
    start(next, cb) {
      onTick = cb
      ms = tickMs(next)
      if (plain) {
        clear()
        timer = setInterval(ring, ms)
        return
      }
      try {
        open().postMessage({ type: 'start', ms } satisfies TickAsk)
      } catch {
        fallBack()
      }
    },
    stop() {
      onTick = null
      clear()
      end()
    },
  }
}
