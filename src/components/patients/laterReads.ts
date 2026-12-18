import { BridgeError } from '@/lib/bridge/protocol'
import type { DayExpect, PatientsRange, PatientsScreenMessage, PatientsWorkerMessage, VisitDoctor } from '@/types/patients'
import type { PatientsBridge } from './usePatientsWorker'

// 명단을 보인 뒤 뒤에서 더 읽는 것(spec plan-count design.md 5 · 7절): 31~92일 전 F/U 조각 둘(AC-14905.1)과 예정 인원이 바라는 달의 조각(AC-14906.5).
// 한 줄로 서서 한 번에 조각 하나만 읽는다. 보려는 달이 먼저이고, 같은 조각은 두 번 읽지 않는다(두 쪽이 같은 조각을 쓴다).
// 못 읽은 조각은 [다시 읽기](retry) 전에는 다시 읽지 않는다. 그 조각이 없어도 되는 달은 마저 센다.
// 흐름(usePatientsWorker의 Flow) 하나에 하나다. 흐름이 바뀌면(alive 거짓) 아무것도 보내거나 알리지 않고 멈춘다.
// 환자 값은 지나가지 않는다: 스트림 id · 기간 · 번호 · 날마다의 수뿐이다

export type LaterState = {
  /** 31~92일 전 조각. failed면 F/U 명단에서 몇 분이 빠질 수 있다(AC-14905.3) */
  past: { state: 'reading' | 'done' } | { state: 'failed'; code: string }
  /** 다 센 달 */
  months: ReadonlyMap<string, readonly DayExpect[]>
  /** 바라는 달을 세려고 읽는 조각(done은 끝난 수) */
  reading: { done: number; total: number } | null
  /** 바라는 달 가운데 다 못 읽은 달과 그 번호 */
  errors: ReadonlyMap<string, string>
  /** 지금까지 읽은 기록에 있는 원장님(spec fu-doctor) */
  doctors?: readonly VisitDoctor[]
}
export const LATER_IDLE: LaterState = { past: { state: 'done' }, months: new Map(), reading: null, errors: new Map() }

export type LaterReads = {
  /** 명단이 나온 뒤 부른다. 두 번 불러도 한 번이다 */
  start(): void
  /** 보려는 달(앞이 먼저). 마지막에 준 것만 기억한다 */
  want(months: readonly string[]): void
  retry(): void
}

type Opened = { id: string } | { code: string }
/** 번호가 있는 오류만 번호로 알린다. 다른 오류의 글은 싣지 않는다 */
export const opened = (stream: Promise<{ id: string }>): Promise<Opened> =>
  stream.then(
    ({ id }) => ({ id }),
    (error: unknown) => ({ code: error instanceof BridgeError ? error.code : 'E-BRIDGE-REJECTED' }),
  )

const BAD_REPLY = 'E-BRIDGE-BAD-REPLY'
const keyOf = ({ from, to }: PatientsRange) => `${from}~${to}`
/** 늦게 오신 분까지 센 달인가(spec fu-late): 모든 날에 late가 있다. 빈 달도 다 센 달이다 */
export const lateKnown = (days: readonly DayExpect[]): boolean => days.every((one) => one.late !== undefined)

export function laterReads({
  past,
  stream,
  send,
  replyTo,
  alive,
  nextAsk,
  publish,
}: {
  past: readonly PatientsRange[]
  stream: PatientsBridge['stream']
  send(message: PatientsScreenMessage): void
  /** 그 열쇠의 Worker 답. 보내기 전에 부른다 */
  replyTo(key: string): Promise<PatientsWorkerMessage>
  alive(): boolean
  /** 흐름이 바뀌어도 겹치지 않는 물음 번호(옛 흐름의 늦은 답을 새 물음의 답으로 보지 않는다) */
  nextAsk(): number
  publish(state: LaterState): void
}): LaterReads {
  let state = LATER_IDLE
  let wanted: readonly string[] = []
  let started = false
  let running = false
  // 부른 쪽이 무엇을 바꿨나. 도는 동안 바뀌었으면 한 번 더 돈다
  let turn = 0
  // 이번에 세려고 읽은 조각 수. 다 세면 0으로 돌아간다
  let count = 0
  const done = new Set<string>()
  const failed = new Map<string, string>()
  // 달마다 모자란 조각(오래된 것부터). 다 읽으면 지우고 다시 묻는다
  const needs = new Map<string, readonly PatientsRange[]>()
  // 셀 수 없다고 답한 달
  const refused = new Map<string, string>()

  const set = (patch: Partial<LaterState>) => {
    state = { ...state, ...patch }
    if (alive()) publish(state)
  }

  async function readPiece(range: PatientsRange) {
    const key = keyOf(range)
    const piece = await opened(stream('contact.targets', { kind: 'followup', ...range }))
    if (!alive()) return
    if ('code' in piece) return void failed.set(key, piece.code)
    const answer = replyTo(`past:${piece.id}`)
    send({ type: 'past', id: piece.id, ...range })
    const reply = await answer
    if (reply.type === 'past' && reply.ok) done.add(key)
    else failed.set(key, (reply.type === 'past' && reply.code) || BAD_REPLY)
  }

  async function askMonth(month: string) {
    const ask = nextAsk()
    const answer = replyTo(`expected:${ask}`)
    send({ type: 'expect', ask, months: [month] })
    const reply = await answer
    if (!alive() || reply.type !== 'expected') return
    if (!reply.ok) return void refused.set(month, reply.code)
    const got = reply.months.find((one) => one.month === month)
    // 숫자는 먼저 싣는다. 늦게 오셨는지 모르면(spec fu-late) 그 뒤 조각을 마저 읽고 다시 묻는다
    if (got) set({ months: new Map(state.months).set(month, got.days), ...(reply.doctors ? { doctors: reply.doctors } : {}) })
    if (got && lateKnown(got.days)) return void needs.delete(month)
    const left = reply.need.filter((range) => !done.has(keyOf(range)))
    // 다 읽었는데도 모자라다고 하면 끝없이 묻지 않는다
    if (left.length) needs.set(month, left)
    else refused.set(month, BAD_REPLY)
  }

  const codeOf = (month: string) => refused.get(month) ?? needs.get(month)?.map((range) => failed.get(keyOf(range))).find((code) => code !== undefined)

  /** 바라는 달을 세는 데 다음으로 읽을 조각. 다 왔거나 더 할 수 없으면 null */
  async function nextForMonths(): Promise<PatientsRange | null> {
    // 다 센 달: 늦게 오신 분까지 센 달. 숫자만 온 달은 뒤 조각을 마저 읽는다
    const counted = (month: string) => {
      const days = state.months.get(month)
      return days !== undefined && lateKnown(days)
    }
    for (const month of wanted) {
      if (counted(month) || refused.has(month)) continue
      if (needs.get(month)?.every((range) => done.has(keyOf(range)))) needs.delete(month)
      if (!needs.has(month)) await askMonth(month)
      if (!alive()) return null
    }
    const missing = wanted.filter((month) => !counted(month))
    const pieces = new Map<string, PatientsRange>()
    for (const month of missing) {
      if (codeOf(month) !== undefined) continue
      for (const range of needs.get(month) ?? []) if (!done.has(keyOf(range))) pieces.set(keyOf(range), range)
    }
    if (!pieces.size) count = 0
    const reading = pieces.size ? { done: count, total: count + pieces.size } : null
    const errors = new Map<string, string>()
    for (const month of missing) {
      const code = codeOf(month)
      if (code !== undefined) errors.set(month, code)
    }
    set({ reading, errors })
    return pieces.values().next().value ?? null
  }

  function nextForPast(): PatientsRange | null {
    const code = past.map((range) => failed.get(keyOf(range))).find((one) => one !== undefined)
    const left = past.filter((range) => !done.has(keyOf(range)))
    const next = code === undefined ? (left[0] ?? null) : null
    set({ past: code !== undefined ? { state: 'failed', code } : { state: next ? 'reading' : 'done' } })
    return next
  }

  async function run() {
    if (!started || running) return
    running = true
    for (;;) {
      const seen = turn
      const forMonths = await nextForMonths()
      if (!alive()) break
      const forPast = nextForPast()
      const range = forMonths ?? forPast
      if (range) {
        await readPiece(range)
        if (!alive()) break
        if (forMonths) count += 1
      } else if (seen === turn) break
    }
    running = false
  }
  const wake = () => {
    turn += 1
    void run()
  }

  return {
    start() {
      if (started) return
      started = true
      wake()
    },
    want(months) {
      wanted = [...months]
      wake()
    },
    retry() {
      failed.clear()
      refused.clear()
      wake()
    },
  }
}
