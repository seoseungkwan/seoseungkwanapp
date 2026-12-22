import { bytesOf } from '@/lib/uispull/blob'
import type { PullEvent, PullNext, UisArgs } from '@/types/uisDoor'
import { codeOf, DoorError, type Door } from './door'

// 도우미의 '불러오기 한 번'(specs/uis-helper design.md 2.2) [환자 자료 구역]. 부탁 하나 → 사건을 끝까지 받기. 겹쳐 부탁하지 않는다

/** 불러오기 전체를 끝내는 번호 */
export class Halt extends Error {
  constructor(readonly code: string) {
    super(code)
    this.name = 'Halt'
  }
}

export const CANCELLED = 'E-AUTO-CANCELLED'
/** 화면의 [멈추기]. pull = 도는 불러오기 번호(아직 안 열렸으면 null) */
export type PullControl = { stopped: boolean; pull: string | null }

/** 이 번호로 시작하면 다음 표도 안 되는 것이라 바로 끝낸다. 그 밖(화면 · 저장 · 읽기 …)은 그 표만 못 받은 것이다 */
const FATAL = [
  CANCELLED, 'E-AUTO-UIS-LOGIN', 'E-AUTO-UIS-BACKUP', 'E-AUTO-UIS-WINDOW', 'E-AUTO-UIS-LEFT', 'E-AUTO-BUSY', 'E-AUTO-LOCKED',
  // SAVE-FILE = 엑셀이 다른 폴더에 저장됐을 수 있음: 다시 누르면 환자 엑셀이 더 쌓인다
  'E-AUTO-UIS-SAVE-FILE', 'E-AUTO-NOT-IDLE', 'E-AUTO-AGENT', 'E-AUTO-PIPE', 'E-BRIDGE', 'E-HELPER', 'E-UIS',
] as const
const isFatal = (code: string) => FATAL.some((head) => code === head || code.startsWith(`${head}-`))

const UNREADABLE = 'E-AUTO-UIS-READ'
/** 같은 표가 이만큼 잇달아 안 되면 끝낸다 */
const MAX_STREAK = 3
/** 부탁이 남았는데 도우미가 쉬는 중이라고 이만큼 답하면(한 번에 3초) 끝난 것이다 */
const MAX_IDLE = 20

export type SheetArgs = Omit<UisArgs['uis.pull.sheet'], 'pull'>
export type PullFile = { code?: string; name?: string; qty: number | null; bytes: Uint8Array }
export type PullMiss = { code?: string; name?: string }
type Hooks = { file: (file: PullFile) => void; miss?: (miss: PullMiss) => void }
/** value null = 못 받음(code = 번호) · 받았는데 못 읽음 · 누를 줄이 없음(code null) */
export type SheetGot<T> = { value: T | null; code: string | null }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isNext = (value: unknown): value is PullNext =>
  isObject(value) && typeof value.state === 'string' && (value.event === null || (isObject(value.event) && typeof value.event.ask === 'number' && typeof value.event.type === 'string'))

export type Session = ReturnType<typeof createSession>

export function createSession({ door, control, onFile }: { door: Door; control: PullControl; onFile: () => void }) {
  const streaks = new Map<string, number>()

  const halted = <T>(promise: Promise<T>): Promise<T> =>
    promise.catch((error: unknown) => {
      throw new Halt(error instanceof DoorError ? error.code : 'E-UIS-PULL')
    })

  async function next(): Promise<PullNext> {
    const reply = await halted(door.read('uis.pull.next', { pull: control.pull }))
    if (!isNext(reply)) throw new Halt('E-BRIDGE-BAD-REPLY')
    return reply
  }

  /** 부탁 하나를 끝까지. 그 표만 안 된 번호를 돌려주고(되면 null), 전체를 끝낼 번호 · 멈춤은 던진다 */
  async function take(cmd: 'uis.pull.sheet' | 'uis.pull.rx', args: Record<string, unknown>, hooks: Hooks): Promise<string | null> {
    if (control.stopped) throw new Halt(CANCELLED)
    const reply = await halted(door.ask(cmd, { pull: control.pull, ...args }))
    if (!isObject(reply) || typeof reply.ask !== 'number') throw new Halt('E-BRIDGE-BAD-REPLY')
    let idle = 0
    for (;;) {
      const { state, event } = await next()
      if (event === null) {
        idle = state === 'idle' ? idle + 1 : 0
        if (state !== 'busy' && control.stopped) throw new Halt(CANCELLED)
        if (state === 'closed' || idle > MAX_IDLE) throw new Halt('E-UIS-PULL')
        continue
      }
      if (event.type === 'fail' && control.stopped) throw new Halt(CANCELLED)
      if (event.ask !== reply.ask) continue // 버린 부탁의 늦은 사건
      const code = handle(event, hooks)
      if (code !== undefined) return code
    }
  }

  /** 사건 하나. 끝났으면 null(됨) · 번호(안 됨), 더 있으면 undefined */
  function handle(event: PullEvent, hooks: Hooks): string | null | undefined {
    switch (event.type) {
      case 'file':
        onFile()
        hooks.file({ code: event.code, name: event.name, qty: event.qty ?? null, bytes: bytesOf(event.data) })
        return undefined
      case 'miss':
        hooks.miss?.({ code: event.code, name: event.name })
        return undefined
      case 'done':
        return null
      case 'fail': {
        const code = codeOf(event.code)
        if (isFatal(code)) throw new Halt(code)
        return code
      }
      default:
        throw new Halt('E-BRIDGE-BAD-REPLY')
    }
  }

  /** 표 한 번 */
  async function once<T>(args: SheetArgs, read: (bytes: Uint8Array) => T | null): Promise<SheetGot<T>> {
    const got: SheetGot<T> = { value: null, code: null }
    got.code = await take('uis.pull.sheet', args, {
      file({ bytes }) {
        try {
          got.value = read(bytes)
        } catch {
          got.value = null // 예외 글에는 칸 글자가 섞일 수 있다
        }
      },
    })
    if (got.code !== null) got.value = null
    return got
  }

  return {
    take,
    once,

    /** 표 하나: 안 되면 한 번 더 받아 본다 */
    async sheet<T>(args: SheetArgs, read: (bytes: Uint8Array) => T | null): Promise<SheetGot<T>> {
      const first = await once(args, read)
      return first.value === null ? once(args, read) : first
    },

    /** 이 종류의 표가 됐나. 잇달아 셋 안 되면 불러오기를 끝낸다(위쪽 기간 표 · 예약처럼 다른 길이 있는 것은 세지 않는다) */
    tally({ report, grid }: SheetArgs, ok: boolean, code: string | null) {
      const streak = ok ? 0 : (streaks.get(`${report}|${grid}`) ?? 0) + 1
      streaks.set(`${report}|${grid}`, streak)
      if (streak >= MAX_STREAK) throw new Halt(code ?? UNREADABLE)
    },

    async open(quiet: boolean): Promise<void> {
      const reply = await halted(door.ask('uis.pull.start', quiet ? { quiet } : {}))
      if (!isObject(reply) || typeof reply.pull !== 'string') throw new Halt('E-BRIDGE-BAD-REPLY')
      control.pull = reply.pull
    },

    async close(): Promise<void> {
      if (control.pull !== null) await door.ask('uis.pull.close', { pull: control.pull }).catch(() => {})
      control.pull = null
    },
  }
}
