import type { BoardAppt, BoardTotals } from '@/lib/analytics/board'
import type { StayCodes } from '@/lib/analytics/board/stays'
import { todayInKorea } from '@/lib/analytics/dates'
import { copyGroupDef } from '@/lib/analytics/groupDef'
import { shownStatus } from '@/lib/calendar/rules'
import { isErrorCode } from '@/lib/errors'
import { MAX_BYTES } from '@/lib/parsers/common'
import type { RxGroupDef } from '@/types/analysis'
import type { CalAppt } from '@/types/calendar'
import type { ErrorCode } from '@/types/errors'
import type { DateRange } from '@/types/dates'
import type { YearAsk } from '@/types/freshYear'
import type { InjWeekView, StatsInjWeekRequest } from '@/types/injWeek'
import type { MonthOnceAsk } from '@/types/monthOnce'
import type {
  BitSectionsView,
  DoctorLine,
  DoctorLines,
  RxSplitView,
  StatsBoardRequest,
  StatsLoaded,
  StatsLoadRequest,
  StatsSectionsRequest,
  StatsSplitRequest,
  StatsSunapGroups,
  StatsWorkerMessage,
} from '@/types/stats'
import type { StatsUisHapbonRequest, StatsUisMergeRequest, StatsUisSettleRequest, StatsUisStoreRequest, UisFileFailure, UisMergeReply } from '@/types/uisMerge'
import { AnalyzeError } from './runAnalysis'
import { UIS_MAX_FILES, UIS_TIMEOUT_MS, UIS_TIMEOUT_PER_FILE_MS } from './runUisarang'

// 화면이 통계 Worker를 부르는 입구. Worker로는 기간·오늘·"오늘 진료 끝" 표시·통로 요청 id와 묶음 열쇠·코드만 간다(묶음 이름은 안 감).
// 조각은 통로 포트로 따로 가고(lib/bridge/workerSink.ts), 화면에는 숫자만 돌아온다.
// runAnalysis와 달리 일이 끝나도 Worker를 끝내지 않는다: 진료 줄이 Worker 메모리에 남고, Worker를 끝내는 것은 화면을 떠날 때다

export const STATS_TIMEOUT_MS = 120_000
/** 의사랑 합본 만들기 시간 한도(uis-merge design.md §9). 합치기는 지금 의사랑 칸과 같은 30초 + 파일마다 3초 */
export const UIS_HAPBON_TIMEOUT_MS = 60_000
/** 이 PC에 둔 달 자료 읽기(uis-helper AC-18109.4): 열두 달을 통로로 읽고 푸는 시간까지 */
export const UIS_STORE_TIMEOUT_MS = 180_000

export type WorkerLike = Pick<Worker, 'postMessage' | 'onmessage' | 'onerror' | 'onmessageerror'>

export function createStatsWorker(): Worker {
  return new Worker(new URL('./stats.worker.ts', import.meta.url), { type: 'module' })
}

type Call = { reply(message: StatsWorkerMessage): void; fail(code: ErrorCode): void }

// 한 Worker를 불러오기와 기간 바꿈이 같이 쓰는데 듣는 자리는 하나다. 도는 일을 번호로 나눠 둬서 겹쳐도 저마다 제 답을 받는다
const callsOf = new WeakMap<WorkerLike, Map<string, Call>>()

// transfer = 옮겨 줄 바이트(의사랑 파일). 없으면 지금처럼 메시지 하나만 보낸다
function ask<T>(
  worker: WorkerLike,
  request:
    | StatsLoadRequest
    | StatsSplitRequest
    | StatsSectionsRequest
    | StatsInjWeekRequest
    | StatsBoardRequest
    | StatsUisMergeRequest
    | StatsUisHapbonRequest
    | StatsUisStoreRequest,
  answerOf: (message: StatsWorkerMessage) => T | undefined,
  timeoutMs: number = STATS_TIMEOUT_MS,
  transfer?: Transferable[],
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const calls = callsOf.get(worker) ?? new Map<string, Call>()
    callsOf.set(worker, calls)

    const timer = setTimeout(() => fail('E-ANALYZE-TIMEOUT'), timeoutMs)
    const finish = () => {
      clearTimeout(timer)
      calls.delete(request.streamId)
      if (calls.size > 0) return
      worker.onmessage = null
      worker.onerror = null
      worker.onmessageerror = null
    }
    const fail = (code: ErrorCode) => {
      finish()
      reject(new AnalyzeError(code))
    }
    calls.set(request.streamId, {
      reply(message) {
        if (message.type === 'failed') {
          fail(isErrorCode(message.code) ? message.code : 'E-ANALYZE-FAILED') // 표에 없는 글자는 옮기지 않는다
          return
        }
        const answer = answerOf(message)
        if (answer === undefined) return
        finish()
        resolve(answer)
      },
      fail,
    })

    const failAll = () => {
      for (const call of [...calls.values()]) call.fail('E-ANALYZE-FAILED')
    }
    // 번호가 없는 답은 시간이 지나 포기한 앞 일의 늦은 답이다
    worker.onmessage = (event: MessageEvent<StatsWorkerMessage>) => calls.get(event.data.streamId)?.reply(event.data)
    // 스크립트를 못 불러왔거나 잡히지 않은 예외. 내용이 콘솔에 찍히지 않게 막는다
    worker.onerror = (event) => {
      event.preventDefault()
      failAll()
    }
    worker.onmessageerror = failAll

    try {
      if (transfer === undefined) worker.postMessage(request)
      else worker.postMessage(request, transfer)
    } catch {
      fail('E-ANALYZE-FAILED')
    }
  })
}

// 칸을 골라 새로 만든다(화면이 다른 칸을 넘겨도 Worker로 가지 않는다). 묶음도 copyGroupDef로 { id, codes }와 빼는 처방·조건(있을 때만)을
// 골라 새로 만들고(group-exclude AC-3705.1), 주지 않으면 []를 싣는다: 메시지에는 늘 groups 배열이 있다(treatment-trend AC-1205.4·AC-1213.3).
// keep은 false일 때만 싣는다(Worker 메모리를 바꾸지 않는 조각, stats-load-range AC-3304.2). true·없음이면 지금 메시지 모양 그대로다.
// sunap(수납일지 Block·물리치료 묶음)을 주면 copyGroupDef로 열쇠·코드(빼는 처방·조건)만 새로 만들어 싣는다: Worker가 날 저장 줄마다 그날 Block 전환을 센다
// (admin-view REQ-8018). 없거나 null이면 열쇠를 두지 않는다(지금 메시지 모양 그대로).
// monthOnce('그 달 1회 신환' 셈 요청, rx-month-once AC-4301.4)를 주면 { picks: null } 또는 { picks: { key, codes } }를 새로 만들어 싣는다(화면이 준 다른 열쇠는 안 감).
// 주지 않으면 열쇠를 두지 않는다(지금 메시지 모양 그대로 — 대시보드 비트 읽기는 주지 않는다).
// course(우리 의원 경험에서 시작한 날을 셀 기간, dx-course AC-21803.1)를 주면 from · to만 싣는다. year(신환 1년의 몇 번째 조각인가, fresh-year AC-21902.8)도 같다
export function requestLoad(
  worker: WorkerLike,
  req: {
    streamId: string
    from: string
    to: string
    today: string
    closeToday: boolean
    groups?: readonly RxGroupDef[]
    keep?: boolean
    sunap?: StatsSunapGroups | null
    monthOnce?: MonthOnceAsk
    report?: false
    course?: DateRange
    year?: YearAsk
  },
  opts: { timeoutMs?: number } = {},
): Promise<StatsLoaded> {
  const { streamId, from, to, today, closeToday, groups = [], keep, sunap, monthOnce, report, course, year } = req
  const request: StatsLoadRequest = {
    type: 'load',
    streamId,
    from,
    to,
    today,
    closeToday,
    groups: groups.map(copyGroupDef),
    ...(keep === false ? { keep: false } : {}),
    ...(sunap ? { sunap: { block: copyGroupDef(sunap.block), pt: copyGroupDef(sunap.pt) } } : {}),
    ...(monthOnce ? { monthOnce: copyMonthOnce(monthOnce) } : {}),
    ...(report === false ? { report } : {}),
    ...(course ? { course: { from: course.from, to: course.to } } : {}),
    ...(year ? { year: { from: year.from, to: year.to, part: year.part } } : {}),
  }
  return ask(worker, request, (message) => (message.type === 'loaded' ? message.view : undefined), opts.timeoutMs)
}

let lastSplit = 0

// 기간을 바꿀 때마다 부른다. 기간만 간다. 처방별 결과는 Worker 메모리의 진료 줄로 만들어 수와 이름만 돌아온다
export function requestSplit(worker: WorkerLike, req: { from: string; to: string }, opts: { timeoutMs?: number } = {}): Promise<RxSplitView> {
  const { from, to } = req
  lastSplit += 1
  const request: StatsSplitRequest = { type: 'split', streamId: `split-${lastSplit}`, from, to }
  return ask(worker, request, (message) => (message.type === 'split-result' ? message.view : undefined), opts.timeoutMs)
}

let lastSections = 0

// 기간을 바꿀 때마다 부른다(stats-bit-sections AC-2702.3). 고른 기간과 견줄 기간의 from·to만 간다(견줄 기간 이름 등은 안 감, 없으면 null).
// 세 칸 보기는 Worker 메모리의 접수 줄로 만들어 묶음 이름과 수만 돌아온다. split과 따로 둔다: split 답 모양을 바꾸지 않으려고.
// sunap(수납일지 Block·물리치료 묶음, spec sunap-ilji AC-4906.3)을 주면 copyGroupDef로 열쇠·코드(빼는 처방·조건)만 새로 만들어 싣고, 없거나 null이면 열쇠를 두지 않는다.
// lines(병원이 만든 줄, spec room-rx AC-9903.2)를 주면 줄마다 이름·코드만 새로 만들어 싣고(저장 id·종류 등은 안 감), 없거나 null이면 열쇠를 두지 않는다(Worker가 빈 줄로 센다)
export function requestSections(
  worker: WorkerLike,
  req: { from: string; to: string; previous?: DateRange | null; sunap?: StatsSunapGroups | null; lines?: DoctorLines | null },
  opts: { timeoutMs?: number } = {},
): Promise<BitSectionsView> {
  const { from, to, previous, sunap, lines } = req
  lastSections += 1
  const request: StatsSectionsRequest = {
    type: 'sections',
    streamId: `sections-${lastSections}`,
    from,
    to,
    previous: previous ? { from: previous.from, to: previous.to } : null,
    ...(sunap ? { sunap: { block: copyGroupDef(sunap.block), pt: copyGroupDef(sunap.pt) } } : {}),
    ...(lines ? { lines: { fresh: lines.fresh.map(copyLine), dose: lines.dose.map(copyLine) } } : {}),
  }
  return ask(worker, request, (message) => (message.type === 'sections-result' ? message.view : undefined), opts.timeoutMs)
}

let lastInjWeek = 0

// 주차별 주사치료 현황(inj-week AC-8401.1). [보고] 탭 카드가 달·묶음을 바꿀 때 부른다. 달 글자(YYYY-MM, 비면 Worker가 기본 달로 센다)와
// 묶음 열쇠만 간다(묶음 이름·코드 등 다른 칸은 안 감). 답은 Worker 메모리로 센 원장님 이름·달·숫자뿐이다
export function requestInjWeek(
  worker: WorkerLike,
  req: { months: readonly string[]; group: string },
  opts: { timeoutMs?: number } = {},
): Promise<InjWeekView> {
  const { months, group } = req
  lastInjWeek += 1
  const request: StatsInjWeekRequest = { type: 'inj-week', streamId: `inj-week-${lastInjWeek}`, months: [...months], group }
  return ask(worker, request, (message) => (message.type === 'inj-week-result' ? message.view : undefined), opts.timeoutMs)
}

let lastBoard = 0

// 통계 카드 새 합계(spec stats-board AC-10007.1, design.md §4). 기간·견줄 기간(from·to만, 없으면 null)·오늘과 예약 여섯 칸(차트·날·시행자·종류·
// 상태·만든 날)만 새로 만들어 Worker로 간다(화면이 다른 칸을 넘겨도 안 감, 예약이 없으면 []). 예약은 Worker 안에서만 쓴다.
// 고른 처방 코드(환자가 머문 시간 카드, new-stay)는 볼 · 뺄 두 목록의 글자만 새로 만들어 간다(없으면 빈 목록).
// 답은 검사를 지난 합계뿐이다(Worker가 세지 못하면 null)
export function requestBoard(
  worker: WorkerLike,
  req: { from: string; to: string; previous?: DateRange | null; today: string; appts?: readonly BoardAppt[]; stay?: StayCodes },
  opts: { timeoutMs?: number } = {},
): Promise<BoardTotals | null> {
  const { from, to, previous, today, appts = [], stay } = req
  lastBoard += 1
  const request: StatsBoardRequest = {
    type: 'board',
    streamId: `board-${lastBoard}`,
    from,
    to,
    previous: previous ? { from: previous.from, to: previous.to } : null,
    today,
    appts: appts.map(copyAppt),
    stay: { view: copyCodes(stay?.view), skip: copyCodes(stay?.skip) },
  }
  return ask(worker, request, (message) => (message.type === 'board-result' ? message.totals : undefined), opts.timeoutMs)
}

let lastUisMerge = 0

// 파일 하나의 바이트. 50MB 넘으면 꺼내지 않고, 못 꺼내면 예외 대신 그 번호(예외 내용·파일 이름은 옮기지 않는다 — 지금 의사랑 칸과 같은 규칙)
async function fileSlot(file: File): Promise<ArrayBuffer | UisFileFailure> {
  if (file.size > MAX_BYTES) return 'E-UIS-TOO-BIG'
  try {
    return await file.arrayBuffer()
  } catch {
    return 'E-UIS-UNREADABLE' // 보안 프로그램이 잠갔거나 넣은 뒤 지워진 파일
  }
}

// 의사랑 엑셀 합치기(uis-merge AC-11109.1). 100개 넘으면 읽지 않고 E-UIS-TOO-MANY(AC-11109.6). 파일마다 바이트만 꺼내 transfer로 옮기고
// 파일 이름은 Worker로 가지 않는다(결과[i]는 넣은 files[i]와 짝 — 이름은 화면이 붙인다). 오늘·오늘 진료 끝과 묶음·수납일지 묶음·고른 처방은
// requestLoad와 같은 규칙으로 열쇠·코드만 새로 만들어 싣는다. 시간 한도는 30초 + 파일마다 3초(AC-11109.5). 답은 숫자뿐인 UisMergeReply다.
export async function requestUisMerge(
  worker: WorkerLike,
  req: {
    files: readonly File[]
    today: string
    closeToday: boolean
    groups?: readonly RxGroupDef[]
    sunap?: StatsSunapGroups | null
    monthOnce?: MonthOnceAsk
  },
  opts: { timeoutMs?: number } = {},
): Promise<UisMergeReply> {
  const { files } = req
  if (files.length > UIS_MAX_FILES) throw new AnalyzeError('E-UIS-TOO-MANY')
  const slots = await Promise.all(files.map(fileSlot))
  lastUisMerge += 1
  const request: StatsUisMergeRequest = {
    type: 'uis-merge',
    streamId: `uis-merge-${lastUisMerge}`,
    files: slots,
    ...copyMergeOpts(req),
  }
  const transfer = [...new Set(slots.filter((slot): slot is ArrayBuffer => typeof slot !== 'string'))]
  return askMerged(worker, request, opts.timeoutMs ?? UIS_TIMEOUT_MS + UIS_TIMEOUT_PER_FILE_MS * files.length, transfer)
}

/** 합치기 · 달 자료 넣기에 같이 싣는 칸(열쇠 · 코드만 새로 만든다) */
type MergeOpts = { today: string; closeToday: boolean; groups?: readonly RxGroupDef[]; sunap?: StatsSunapGroups | null; monthOnce?: MonthOnceAsk }
const copyMergeOpts = ({ today, closeToday, groups = [], sunap, monthOnce }: MergeOpts) => ({
  today,
  closeToday,
  groups: groups.map(copyGroupDef),
  ...(sunap ? { sunap: { block: copyGroupDef(sunap.block), pt: copyGroupDef(sunap.pt) } } : {}),
  ...(monthOnce ? { monthOnce: copyMonthOnce(monthOnce) } : {}),
})

// 끝나면 답을 받았는지 uis-settle로 Worker에 알린다(AC-11109.5): 시간 한도를 넘겨 포기해도 Worker는 일을 끝내 메모리를 바꾸므로,
// 받지 못했으면(took false) Worker가 그 앞 상태로 되돌려 화면과 Worker가 같은 '합친 것'을 본다. 알림은 다음 요청보다 먼저 가고 답이 없다
async function askMerged(worker: WorkerLike, request: StatsUisMergeRequest | StatsUisStoreRequest, timeoutMs: number, transfer?: Transferable[]): Promise<UisMergeReply> {
  const settle = (took: boolean) => {
    const message: StatsUisSettleRequest = { type: 'uis-settle', streamId: request.streamId, took }
    try {
      worker.postMessage(message)
    } catch {
      // 보내지 못하면 Worker가 없거나 망가진 것 — 되돌릴 메모리도 없다
    }
  }
  let reply: UisMergeReply
  try {
    reply = await ask(worker, request, (message) => (message.type === 'uis-merged' ? message.reply : undefined), timeoutMs, transfer)
  } catch (error) {
    settle(false)
    throw error
  }
  settle(true)
  return reply
}

let lastUisStore = 0

/**
 * 이 PC에 둔 달 자료(자료 불러오기)를 통계 Worker에 넣기(uis-helper AC-18109.4). 앞서 의사랑 도우미 통로의 attach(worker)로 포트를 줬어야 한다.
 * span = 볼 기간(null이면 가진 달 모두). 답 · 되돌리기는 requestUisMerge와 같다. 못 읽으면 E-UIS-STORE, 통로가 없으면 E-BRIDGE-DISCONNECTED로 던진다
 */
export function requestUisStore(worker: WorkerLike, req: MergeOpts & { span: DateRange | null }, opts: { timeoutMs?: number } = {}): Promise<UisMergeReply> {
  lastUisStore += 1
  const span = req.span === null ? null : { from: req.span.from, to: req.span.to }
  const request: StatsUisStoreRequest = { type: 'uis-store', streamId: `uis-store-${lastUisStore}`, span, ...copyMergeOpts(req) }
  return askMerged(worker, request, opts.timeoutMs ?? UIS_STORE_TIMEOUT_MS)
}

let lastUisHapbon = 0

// 의사랑 합본 받기(uis-merge AC-11113.2). 오늘·지금 시각(HH:MM, 합본 정보 '만든 때')만 간다. 답은 Worker 창 메모리 전체로 만든 xlsx 바이트(transfer)와
// 이름(의사랑합본_{시작}-{끝}.xlsx)이다 — 환자 줄이 든 파일이라 화면은 받자마자 saveFile에만 넘긴다. 시간 한도 60초
export function requestUisHapbon(
  worker: WorkerLike,
  req: { today: string; nowHm: string },
  opts: { timeoutMs?: number } = {},
): Promise<{ bytes: ArrayBuffer; fileName: string }> {
  const { today, nowHm } = req
  lastUisHapbon += 1
  const request: StatsUisHapbonRequest = { type: 'uis-hapbon', streamId: `uis-hapbon-${lastUisHapbon}`, today, nowHm }
  return ask(
    worker,
    request,
    (message) => (message.type === 'uis-hapbon-result' ? { bytes: message.bytes, fileName: message.fileName } : undefined),
    opts.timeoutMs ?? UIS_HAPBON_TIMEOUT_MS,
  )
}

const copyAppt = ({ chart, day, staff, kind, state, made }: BoardAppt): BoardAppt => ({ chart, day, staff, kind, state, made })
const copyCodes = (codes: unknown): string[] => (Array.isArray(codes) ? codes.filter((code): code is string => typeof code === 'string') : [])

/** 예약 탭 예약 한 건에서 Worker 예약 여섯 칸을 만드는 데 쓰는 칸(이름·메모·전화는 없어도 되고 있어도 버린다) */
export type BoardApptSource = Pick<CalAppt, 'chart' | 'day' | 'staffId' | 'kindId' | 'status' | 'auto' | 'origDay' | 'gMoved' | 'createdAt'>

// 상태 하나로: 취소 → cancel, 안 옴(직접 또는 비트 도착 표시) → noshow, 처음 자리가 있거나 구글 변경 색(옮긴 예약) → change,
// 그 밖(왔음 · 아직 표시 없음) → came. 통계 예약 수 세기(lib/calendar/counts.ts)의 취소·안 옴·변경과 같은 판단이고 겹치면 이 차례가 앞선다
function stateOf(appt: BoardApptSource): BoardAppt['state'] {
  if (appt.status === 'cancel') return 'cancel'
  if (shownStatus(appt) === 'noshow') return 'noshow'
  if (appt.gMoved || Boolean(appt.origDay)) return 'change'
  return 'came'
}

// 만든 시각(DB created_at) → 한국 날짜. 읽을 수 없으면 null
function madeOf(createdAt: string): string | null {
  const time = Date.parse(createdAt)
  return Number.isNaN(time) ? null : todayInKorea(new Date(time))
}

/** 예약 탭 예약 → Worker 예약 여섯 칸(spec stats-board AC-10007.3). 차트번호 없는 예약은 빈 글, 다른 칸은 버린다 */
export function toBoardAppts(rows: readonly BoardApptSource[]): BoardAppt[] {
  return rows.map((appt) => ({ chart: appt.chart ?? '', day: appt.day, staff: appt.staffId, kind: appt.kindId, state: stateOf(appt), made: madeOf(appt.createdAt) }))
}

// 고른 처방 묶음은 열쇠·코드만 골라 새로 만든다(화면의 이름·차례 등 다른 칸은 Worker로 가지 않는다)
const copyMonthOnce = ({ picks }: MonthOnceAsk): MonthOnceAsk => ({ picks: picks === null ? null : { key: picks.key, codes: [...picks.codes] } })

// 만든 줄 하나를 이름·코드만 골라 새로 만든다(화면의 저장 줄 { id, kind, … }을 넘겨도 다른 칸은 Worker로 가지 않는다)
const copyLine = ({ name, codes }: DoctorLine): DoctorLine => ({ name, codes: [...codes] })
