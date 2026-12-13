import type { ErrorCode } from '@/types/errors'
import type { NoticePick, SamAnswers, SamAsk, SamOptions, SamReply } from '@/types/sam'

// 화면이 SAM점검 Worker를 부르는 유일한 입구(specs/sam-check design.md 2절). 파일은 바이트만 옮겨 준다(이름은 보내지 않는다).
// Worker는 처음 부를 때 만들고, 멈추거나 비우면(reset) 끝내 다음에 새로 만든다. 화면을 떠나 닫으면(close) 늦게 온 일이 있어도 다시 만들지 않는다

const TIMEOUT_MS = 60_000
export const MAX_FILES = 12
const MAX_BYTES = 32 * 1024 * 1024

export class SamError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code)
    this.name = 'SamError'
  }
}

const createSamWorker = () => new Worker(new URL('./sam.worker.ts', import.meta.url), { type: 'module' })
type Waiting = { done(value: SamAnswers[keyof SamAnswers]): void; fail(code: ErrorCode): void }

export type SamClient = ReturnType<typeof createSamClient>

export function createSamClient(create: () => Worker = createSamWorker) {
  let worker: Worker | null = null
  let closed = false
  let count = 0
  const waiting = new Map<number, Waiting>()

  const stop = () => {
    worker?.terminate()
    worker = null
    for (const call of [...waiting.values()]) call.fail('E-SAM-FAILED')
  }
  function open(): Worker {
    if (closed) throw new SamError('E-SAM-FAILED')
    if (worker) return worker
    worker = create()
    worker.onmessage = (event: MessageEvent<SamReply>) => {
      const call = waiting.get(event.data.id)
      if (event.data.ok) call?.done(event.data.value)
      else call?.fail(event.data.code)
    }
    worker.onerror = stop
    worker.onmessageerror = stop
    return worker
  }
  function ask<K extends SamAsk['kind']>(request: Extract<SamAsk, { kind: K }>, moved: Transferable[] = []): Promise<SamAnswers[K]> {
    return new Promise((resolve, reject) => {
      const id = ++count
      const timer = setTimeout(stop, TIMEOUT_MS)
      const finish = () => {
        clearTimeout(timer)
        waiting.delete(id)
      }
      waiting.set(id, {
        done(value) {
          finish()
          resolve(value as SamAnswers[K])
        },
        fail(code) {
          finish()
          reject(new SamError(code))
        },
      })
      try {
        open().postMessage({ ...request, id }, moved)
      } catch {
        stop()
      }
    })
  }
  async function bytesOf(files: readonly File[]): Promise<ArrayBuffer[]> {
    if (files.length > MAX_FILES || files.some((file) => file.size > MAX_BYTES)) throw new SamError('E-SAM-TOO-BIG')
    try {
      return await Promise.all(files.map((file) => file.arrayBuffer()))
    } catch {
      throw new SamError('E-SAM-FAILED') // 다른 프로그램이 쓰는 중이거나 지워진 파일
    }
  }

  return {
    async check(files: readonly File[], options: SamOptions) {
      const bytes = await bytesOf(files)
      return ask<'check'>({ kind: 'check', files: bytes, options }, bytes)
    },
    /** 통로에 붙일 Worker(도우미 조각은 화면을 거치지 않고 여기로 간다). 일을 시키는 Worker와 같다 */
    handle: open,
    folder: (stream: string) => ask<'folder'>({ kind: 'folder', stream }),
    checkFound: (streams: string[], options: SamOptions) => ask<'found'>({ kind: 'found', streams, options }),
    recheck: (options: SamOptions) => ask<'recheck'>({ kind: 'recheck', options }),
    needs: (query: string) => ask<'needs'>({ kind: 'needs', query }),
    async notice(file: File | null, pick: NoticePick | null) {
      const bytes = file ? await bytesOf([file]) : []
      return ask<'notice'>({ kind: 'notice', file: bytes[0] ?? null, pick }, bytes)
    },
    excel: () => ask<'excel'>({ kind: 'excel' }),
    clear: () => ask<'clear'>({ kind: 'clear' }),
    reset: stop,
    close() {
      closed = true
      stop()
    },
  }
}
