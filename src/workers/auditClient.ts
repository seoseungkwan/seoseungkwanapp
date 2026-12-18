import type { AuditAnswers, AuditAsk, AuditClient, AuditReply } from '@/types/audit'
import type { ErrorCode } from '@/types/errors'

// 화면이 실사 대비 Worker를 부르는 유일한 입구(specs/audit-ready design.md 3절). 달 자료는 스트림 번호로만 건넨다.
// Worker가 죽으면 쌓아 둔 달도 사라지므로 화면에 알리고(onLost) 다음에 새로 만든다. 화면을 떠나 닫으면(close) 늦게 온 일이 있어도 다시 만들지 않는다

const TIMEOUT_MS = 180_000
const MAX_BYTES = 32 * 1024 * 1024

export class AuditError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code)
    this.name = 'AuditError'
  }
}

type Waiting = { done(value: AuditAnswers[keyof AuditAnswers]): void; fail(code: ErrorCode): void }

export function createAuditClient(onLost: () => void): AuditClient {
  let worker: Worker | null = null
  let closed = false
  let count = 0
  const waiting = new Map<number, Waiting>()

  const stop = () => {
    worker?.terminate()
    worker = null
    for (const call of [...waiting.values()]) call.fail('E-AUDIT-FAILED')
  }
  const lose = () => {
    if (!worker) return
    stop()
    onLost()
  }
  function open(): Worker {
    if (closed) throw new AuditError('E-AUDIT-FAILED')
    if (worker) return worker
    const made = new Worker(new URL('./audit.worker.ts', import.meta.url), { type: 'module' })
    const lost = () => {
      if (worker === made) lose()
    }
    made.onmessage = (event: MessageEvent<AuditReply>) => {
      const call = waiting.get(event.data.id)
      if (event.data.ok) call?.done(event.data.value)
      else call?.fail(event.data.code)
    }
    made.onerror = lost
    made.onmessageerror = lost
    worker = made
    return made
  }
  function ask<K extends AuditAsk['kind']>(request: Extract<AuditAsk, { kind: K }>, moved: Transferable[] = []): Promise<AuditAnswers[K]> {
    return new Promise((resolve, reject) => {
      const id = ++count
      const timer = setTimeout(lose, TIMEOUT_MS)
      const finish = () => {
        clearTimeout(timer)
        waiting.delete(id)
      }
      waiting.set(id, {
        done(value) {
          finish()
          resolve(value as AuditAnswers[K])
        },
        fail(code) {
          finish()
          reject(new AuditError(code))
        },
      })
      try {
        open().postMessage({ ...request, id }, moved)
      } catch {
        waiting.get(id)?.fail('E-AUDIT-FAILED')
      }
    })
  }

  return {
    worker: open,
    month: (month, visible, stream, options) => ask<'month'>({ kind: 'month', month, visible, stream, options }),
    mark: (month, state) => ask<'mark'>({ kind: 'mark', month, state }),
    gone: (month, keys) => ask<'gone'>({ kind: 'gone', month, keys }),
    view: (months, own) => ask<'view'>({ kind: 'view', months, own }),
    names: () => ask<'names'>({ kind: 'names' }),
    async purchase(file, pick) {
      // 못 읽는 파일: 너무 크거나, 다른 프로그램이 쓰는 중이거나, 지워졌다
      const bytes = file.size > MAX_BYTES ? null : await file.arrayBuffer().catch(() => null)
      if (!bytes) throw new AuditError('E-AUDIT-FILE')
      return ask<'purchase'>({ kind: 'purchase', name: file.name, bytes, pick }, [bytes])
    },
    clearPurchase: () => ask<'purchaseClear'>({ kind: 'purchaseClear' }),
    clear: () => ask<'clear'>({ kind: 'clear' }),
    excel: (request) => ask<'excel'>({ kind: 'excel', ...request }),
    close() {
      closed = true
      stop()
    },
  }
}
