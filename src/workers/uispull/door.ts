import { createAssembler } from '../patients/assemble'

// Worker 쪽 통로 끝(specs/uis-helper design.md 4절) [환자 자료 구역]. lib/bridge/uisClient가 준 포트로 도우미에 묻는다.
// 조각으로 온 답(환자 자료)은 조각 수 · 바이트 수 · SHA-256이 맞을 때만 푼다(patients/assemble.ts). 실패는 번호뿐이다

/** MessagePort 가운데 쓰는 것만 */
export type DoorPort = { postMessage(message: unknown): void; onmessage: ((event: never) => void) | null }

/** 통로 · 도우미 · 저장이 준 번호 */
export class DoorError extends Error {
  constructor(readonly code: string) {
    super(code)
    this.name = 'DoorError'
  }
}

export type Door = {
  /** 환자 자료가 아닌 명령의 답 */
  ask(cmd: string, args: Record<string, unknown>): Promise<unknown>
  /** 조각으로 오는 답(uis.pull.next · uis.store.load)을 JSON으로 풀어 */
  read(cmd: string, args: Record<string, unknown>): Promise<unknown>
  /** 저장(uis.store.save) */
  send(cmd: string, payload: string): Promise<void>
}

const DISCONNECTED = 'E-BRIDGE-DISCONNECTED'
/** 통로에는 시간 한도가 없다. 이만큼 아무 말도 없으면 끊긴 것으로 본다(도우미는 3초 안에 답한다) */
const LIMIT_MS = 120_000
const CODE = /^E(?:-[A-Z0-9]+){1,8}$/

/** 번호 모양이 아닌 글(예외 글 · 환자 글자가 섞일 수 있음)은 옮기지 않는다 */
export const codeOf = (code: unknown): string => (typeof code === 'string' && code.length <= 60 && CODE.test(code) ? code : 'E-UIS-PULL')

type Wait = { stream: boolean; done(value: unknown): void; fail(code: string): void; alive(): void }
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

export function createDoor(port: DoorPort, limitMs: number = LIMIT_MS): Door {
  const assembler = createAssembler()
  const waits = new Map<number, Wait>()
  let count = 0

  function post(stream: boolean, message: Record<string, unknown>): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const ticket = ++count
      let timer: ReturnType<typeof setTimeout> | undefined
      const finish = () => {
        clearTimeout(timer)
        waits.delete(ticket)
      }
      const wait: Wait = {
        stream,
        done(value) {
          finish()
          resolve(value)
        },
        fail(code) {
          finish()
          reject(new DoorError(codeOf(code)))
        },
        alive() {
          clearTimeout(timer)
          timer = setTimeout(() => wait.fail(DISCONNECTED), limitMs)
        },
      }
      waits.set(ticket, wait)
      wait.alive()
      try {
        port.postMessage({ type: 'ask', ticket, ...message })
      } catch {
        wait.fail(DISCONNECTED)
      }
    })
  }

  port.onmessage = ({ data }: { data: unknown }) => {
    if (!isObject(data) || typeof data.ticket !== 'number') return
    const { type, ticket, seq, count: pieces, bytes, sha256 } = data
    const wait = waits.get(ticket)
    if (wait === undefined) return
    const id = String(ticket)
    if (type === 'error') wait.fail(data.code as string)
    else if (type === 'result' && !wait.stream) wait.done(data.data)
    else if (type === 'chunk' && wait.stream && typeof seq === 'number' && typeof data.data === 'string') {
      wait.alive()
      assembler.chunk(id, seq, data.data)
    } else if (type === 'end' && wait.stream && typeof pieces === 'number' && typeof bytes === 'number' && typeof sha256 === 'string') {
      assembler.end(id, pieces, bytes, sha256)
      void assembler.take(id).then((reply) => (reply.ok ? wait.done(reply.json) : wait.fail(reply.code)))
    } else wait.fail('E-BRIDGE-BAD-REPLY')
  }

  return {
    ask: (cmd, args) => post(false, { cmd, args }),
    read: (cmd, args) => post(true, { cmd, args }),
    send: async (cmd, payload) => void (await post(false, { cmd, payload })),
  }
}
