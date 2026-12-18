import { takeScreenTurn } from '@/components/revisit/settings/push/lane'
import { BridgeError } from '@/lib/bridge/protocol'
import { openHelper, type HelperLane } from '@/lib/helperLink/connect'
import type { DayCount } from '@/types/bridge'
import type { DateRange } from '@/types/dates'

// 살펴보기가 도우미에 묻는 길(specs/audit-ready AC-15302.4): 차례 잡기 → 잇기 → 달마다 묻기 → 닫기.
// 비트 로그인 기억이 통로마다라 달마다 닫지 않고 하나로 다 읽는다. 조각은 통로에 붙인 Worker로만 가고 화면은 번호만 받는다

/** 한 번 묻고 이만큼 답이 없으면 닫는다(한 달 읽기의 한도) */
const WAIT_MS = 10 * 60_000
/** 이어진 뒤에 오면 '이 PC에 없다'가 아니라 끊긴 것이다(바로 잇기는 열린 뒤 끊겨도 이 번호를 준다) */
const GONE: readonly string[] = ['E-HELPER-MISSING', 'E-EXT-MISSING']

export type AuditLane = {
  /** 날마다 진료 수(400일까지) */
  days(range: DateRange): Promise<DayCount[]>
  /** 한 달을 Worker로 보낸다. 돌려주는 글은 그 답의 번호다 */
  month(range: DateRange): Promise<string>
}

/** job이 끝나거나 signal로 멈추거나 시간이 넘으면 닫고 놓는다. 멈춤 · 시간 넘김은 E-BRIDGE-DISCONNECTED로 거절한다 */
export async function withLane<T>(worker: Worker, signal: AbortSignal, job: (lane: AuditLane) => Promise<T>): Promise<T> {
  const turn = takeScreenTurn()
  let lane: HelperLane | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let drop: (error: BridgeError) => void = () => undefined
  const gone = new Promise<never>((_, reject) => (drop = reject))
  gone.catch(() => undefined)
  let left = false
  let joined = false
  const leave = () => {
    left = true
    clearTimeout(timer)
    lane?.close()
    lane = null
    turn.release()
    drop(new BridgeError('E-BRIDGE-DISCONNECTED'))
  }
  /** 도우미를 기다리는 일 하나. 기다리던 답이 영영 안 와도 멈추면 여기서 끝난다 */
  const wait = async <V>(step: Promise<V>): Promise<V> => {
    timer = setTimeout(leave, WAIT_MS)
    try {
      return await Promise.race([step, gone])
    } finally {
      clearTimeout(timer)
    }
  }
  signal.addEventListener('abort', leave, { once: true })
  try {
    if (signal.aborted) leave()
    await wait(turn.ready)
    // 차례가 오는 순간 멈췄으면 열지 않는다
    if (left) return await gone
    const open = openHelper({ allowPrompt: false, worker })
    lane = open
    // hello는 도우미가 없어도 거절하지 않고 그 상태로 답한다. 이어진 것은 ready뿐이다
    joined = (await wait(open.hello())).state === 'ready'
    const run = job({
      days: async (range) => (await wait(open.call('claim.dates', range))).days,
      month: async (range) => (await wait(open.stream('claim.month', range))).id,
    })
    return await Promise.race([run, gone])
  } catch (error) {
    if (joined && error instanceof BridgeError && GONE.includes(error.code)) throw new BridgeError('E-BRIDGE-DISCONNECTED')
    throw error
  } finally {
    signal.removeEventListener('abort', leave)
    leave()
  }
}
