import { takeScreenTurn } from '@/components/revisit/settings/push/lane'
import { compareVersions } from '@/lib/bridge/handshake'
import { BridgeError } from '@/lib/bridge/protocol'
import { SAM_HELPER } from '@/lib/bridge/versions'
import { openHelper, type HelperLane } from '@/lib/helperLink/connect'

// SAM점검이 도우미에 묻는 길(specs/sam-check REQ-13007): 차례 잡기 → 잇기 → 판 보기 → 일 하나 → 바로 닫기.
// 확장은 웹 연결을 하나만 받아서 쥐고 있지 않는다. 조각은 통로에 붙인 점검 Worker로만 가고 화면은 답의 번호만 받는다

/** 도우미에 못 묻는 까닭: 닿지 않음 · 옛 판 · 다른 창이 쓰는 중 */
export type LaneWhy = 'none' | 'old' | 'busy'
export class LaneMiss extends Error {
  constructor(readonly why: LaneWhy) {
    super(why)
    this.name = 'LaneMiss'
  }
}

const WHY = new Map<string, LaneWhy>([
  ['E-HELPER-MISSING', 'none'],
  ['E-EXT-MISSING', 'none'],
  ['E-BRIDGE-DISCONNECTED', 'none'],
  ['E-BRIDGE-BUSY', 'busy'],
  ['E-HELPER-OLD', 'old'],
  ['E-EXT-OLD', 'old'],
])

/** 도우미가 이만큼 답이 없으면 닫는다(화면이 '점검하는 중'에 갇히지 않게) */
const WAIT_MS = 60_000

/** pick이 없으면 목록, 있으면 그 번호의 파일. 돌려주는 글은 그 답의 번호다 */
export type AskSam = (pick?: string) => Promise<string>

/** job이 끝나면(Worker가 답을 다 읽은 뒤) 닫는다. signal로 멈추면 그 자리에서 닫는다 */
export async function askHelper<T>(worker: Worker, signal: AbortSignal, job: (ask: AskSam) => Promise<T>): Promise<T> {
  const turn = takeScreenTurn()
  let lane: HelperLane | null = null
  const leave = () => {
    lane?.close()
    lane = null
    turn.release()
  }
  signal.addEventListener('abort', leave, { once: true })
  const timer = setTimeout(leave, WAIT_MS)
  try {
    await turn.ready
    if (signal.aborted) throw new LaneMiss('none')
    const open = openHelper({ allowPrompt: false, worker })
    lane = open
    const { helperVersion } = await open.hello()
    if (helperVersion && compareVersions(helperVersion, SAM_HELPER) < 0) throw new LaneMiss('old')
    // 도우미에 닿지 못했으면 여기서 그 번호로 거절된다
    return await job(async (pick) => (await open.stream('sam.latest', pick ? { pick } : {})).id)
  } catch (error) {
    const why = error instanceof BridgeError ? WHY.get(error.code) : undefined
    throw why ? new LaneMiss(why) : error
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', leave)
    leave()
  }
}
