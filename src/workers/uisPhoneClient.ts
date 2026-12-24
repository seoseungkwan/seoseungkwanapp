import type { UisPhoneJob, UisPhoneReply } from './uisPhone/jobs'

// 의사랑 이어 주는 쪽이 제 Worker(uisPhone.worker.ts)를 부르는 유일한 입구(specs/phone-erp-uis design.md 5절). 잠긴 글과 열쇠 손잡이만 건넨다.
// Worker는 처음 부를 때 만들고, 멈추거나 30초 안에 답이 없으면 끝내 다음에 새로 만든다. 던지지 않는다: 실패도 번호 답이다

const TIMEOUT_MS = 30_000
const createUisPhoneWorker = () => new Worker(new URL('./uisPhone.worker.ts', import.meta.url), { type: 'module' })

export function createUisPhoneClient(create: () => Worker = createUisPhoneWorker) {
  let worker: Worker | null = null
  let count = 0
  /** 기다리는 부탁: 번호 → 답 받기 */
  const waiting = new Map<number, (reply: UisPhoneReply | null) => void>()

  /** Worker를 끝낸다. 기다리던 부탁은 모두 실패로 답하고 다음 부탁에 새로 만든다 */
  function close() {
    worker?.terminate()
    worker = null
    for (const done of [...waiting.values()]) done(null)
  }
  function open(): Worker {
    if (worker) return worker
    const made = create()
    const lost = () => {
      if (worker === made) close()
    }
    made.onmessage = ({ data }: MessageEvent<UisPhoneReply>) => waiting.get(data?.ask)?.(data)
    made.onerror = lost
    made.onmessageerror = lost
    worker = made
    return made
  }

  return {
    nextAsk: () => ++count,
    ask(job: UisPhoneJob): Promise<UisPhoneReply> {
      return new Promise((resolve) => {
        const timer = setTimeout(close, TIMEOUT_MS)
        waiting.set(job.ask, (reply) => {
          clearTimeout(timer)
          waiting.delete(job.ask)
          resolve(reply ?? { type: job.type, ask: job.ask, ok: false, code: 'E-PHONE-LINK' })
        })
        try {
          open().postMessage(job)
        } catch {
          waiting.get(job.ask)?.(null)
        }
      })
    },
    close,
  }
}
export type UisPhoneClient = ReturnType<typeof createUisPhoneClient>
