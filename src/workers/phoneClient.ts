import type { PcSay, PhoneAsk, PhoneSealed, PhoneSpan } from '@/types/phoneMemo'
import type { ApproveItem, PhoneJob, PhoneJobReply, PhoneWorkerCode } from './phone/jobs'

// 폰 화면이 폰 Worker(phone.worker.ts)를 부르는 유일한 입구(specs/phone-memo design.md 5-3). 잠긴 글과 열쇠 손잡이(CryptoKey, structured clone)만 건넨다.
// 부탁마다 번호(ask)를 붙여 제 답을 받는다. Worker는 처음 부를 때 만들고, 멈추거나 30초 안에 답이 없으면 끝내 다음에 새로 만든다.
// 화면을 떠나 닫으면(close) 다시 만들지 않는다. 오류는 번호만이다(AC-19114.4)

const TIMEOUT_MS = 30_000

export class PhoneWorkerError extends Error {
  constructor(readonly code: PhoneWorkerCode) {
    super(code)
    this.name = 'PhoneWorkerError'
  }
}

export type ApproveInput = { key: CryptoKey; sign: CryptoKey; link: string; institution: string; items: ApproveItem[] } & PhoneSpan
export type ApproveErpInput = { key: CryptoKey; sign: CryptoKey; link: string; institution: string; job: string }

const createPhoneWorker = () => new Worker(new URL('./phone.worker.ts', import.meta.url), { type: 'module' })
type Waiting = { done(reply: PhoneJobReply): void; fail(code: PhoneWorkerCode): void }
// 부탁 모양에서 번호를 뺀 것(번호는 입구가 붙인다). 종류마다 따로 뺀다
type JobBody<J = PhoneJob> = J extends PhoneJob ? Omit<J, 'ask'> : never

export function createPhoneClient(create: () => Worker = createPhoneWorker) {
  let worker: Worker | null = null
  let closed = false
  let count = 0
  const waiting = new Map<number, Waiting>()

  const stop = () => {
    worker?.terminate()
    worker = null
    for (const call of [...waiting.values()]) call.fail('E-PHONE-LINK')
  }
  function open(): Worker {
    if (closed) throw new PhoneWorkerError('E-PHONE-LINK')
    if (worker) return worker
    const made = create()
    const lost = () => {
      if (worker === made) stop()
    }
    made.onmessage = (event: MessageEvent<PhoneJobReply>) => {
      const reply = event.data
      const call = typeof reply?.ask === 'number' ? waiting.get(reply.ask) : undefined
      if (!call) return
      if (reply.ok) call.done(reply)
      else call.fail(reply.code === 'E-PHONE-LINK' ? 'E-PHONE-LINK' : 'E-PHONE-BAD')
    }
    made.onerror = lost
    made.onmessageerror = lost
    worker = made
    return made
  }
  function ask(job: JobBody): Promise<PhoneJobReply> {
    return new Promise((resolve, reject) => {
      const id = ++count
      const timer = setTimeout(stop, TIMEOUT_MS)
      const finish = () => {
        clearTimeout(timer)
        waiting.delete(id)
      }
      waiting.set(id, {
        done(reply) {
          finish()
          resolve(reply)
        },
        fail(code) {
          finish()
          reject(new PhoneWorkerError(code))
        },
      })
      try {
        const request: PhoneJob = { ...job, ask: id }
        open().postMessage(request)
      } catch {
        waiting.get(id)?.fail('E-PHONE-LINK')
      }
    })
  }
  async function sealed(run: Promise<PhoneJobReply>): Promise<PhoneSealed> {
    const reply = await run
    if (!reply.ok || !('sealed' in reply)) throw new PhoneWorkerError('E-PHONE-BAD')
    return reply.sealed
  }

  return {
    /** PC가 잠근 글(poll로 받은 iv · body)을 풀어 모양 검사한 값 */
    async open(key: CryptoKey, link: string, msg: PhoneSealed): Promise<PcSay> {
      const reply = await ask({ type: 'open', key, link, iv: msg.iv, body: msg.body })
      if (!reply.ok || !('say' in reply)) throw new PhoneWorkerError('E-PHONE-BAD')
      return reply.say
    },
    /** 폰 글(물음 · 목록 달라 · 고친 것 · 멈추기)을 잠근다 */
    seal: (key: CryptoKey, link: string, msg: PhoneAsk) => sealed(ask({ type: 'seal', key, link, msg })),
    /** 확인 창 [넣기](AC-19109.2): 켠 사람 목록을 서명해 input 글로 잠근다 */
    approve: (input: ApproveInput) => sealed(ask({ type: 'approve', ...input })),
    /** ERP [채우고 저장](specs/phone-erp AC-19403.2): 폰이 본 쪽지 글에 서명해 erpFill 글로 잠근다 */
    approveErp: (input: ApproveErpInput) => sealed(ask({ type: 'erpApprove', ...input })),
    close() {
      closed = true
      stop()
    },
  }
}
export type PhoneClient = ReturnType<typeof createPhoneClient>
