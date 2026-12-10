import type { BitLane } from '@/components/claim/bitLane'
import { partSave } from '@/components/stats/loadPlan'
import { collectInjPages, otherInjGroups, saveInjGroup, saveRowsOf } from '@/components/stats/report/injWeekSaved'
import { boardRow, keyRows, linesOfSaved, reportRow, snapshotSig, wideRow } from '@/components/stats/snapshot/forSave'
import { snapshotJobs, type SnapshotJob } from '@/components/stats/snapshot/spans'
import { groupDefs } from '@/components/stats/treatmentView'
import type { SaveInput } from '@/components/stats/useStatsData'
import type { BoardAppt } from '@/lib/analytics/board'
import type { StayCodes } from '@/lib/analytics/board/stays'
import { addMonths, compareYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import { marksOfResult, progressOf, revenueSaved, snapKeySaved, uploadPlan, type UploadProgress, type UploadTask } from '@/lib/autoUpload/plan'
import { fillRange } from '@/lib/autoUpload/range'
import { compareVersions } from '@/lib/bridge/handshake'
import { STAY_HELPER } from '@/lib/bridge/versions'
import type { ScreenBridge } from '@/lib/bridge/workerSink'
import { isErrorCode } from '@/lib/errors'
import type { MyUploadPlan, SavedSalesMark, StatsMarks, UploadReport } from '@/lib/storage/autoUpload'
import { lastMonthEnd } from '@/lib/snapshot/keys'
import { splitReads } from '@/lib/snapshot/split'
import { listAppts } from '@/lib/storage/calendar'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { RxGroupDef } from '@/types/analysis'
import type { SavedDoctorLine, SavedStayCode } from '@/types/db'
import type { DateRange } from '@/types/dates'
import type { ErrorCode } from '@/types/errors'
import type { InjGroup, InjWeekMark, InjWeekSaveRow } from '@/types/injWeek'
import type { MonthOnceAsk, PickSet } from '@/types/monthOnce'
import type { RevenueDaysResult } from '@/types/revenue'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { SnapshotMark, SnapshotRow } from '@/types/snapshot'
import type { DoctorLines, StatsLoaded, StatsSunapGroups } from '@/types/stats'
import type { SunapSettings } from '@/types/sunap'
import {
  requestBoard,
  requestInjWeek,
  requestLoad,
  requestSections,
  requestSplit,
  toBoardAppts,
  type BoardApptSource,
  type WorkerLike,
} from '@/workers/statsClient'
import type { SnapMode, SnapMonthMode } from './snapMode'

// 저절로 올리기 — 돌리기 한 번(spec admin-view REQ-8021 AC-8021.2~8021.7·AC-8021.11·AC-8024.7, design.md '저절로 올리기 — 돌리기').
// 훅이 아니다(본보기 components/dashboard/live/readBitDays.ts). 저장소(원장 길·데스크 길 UploadAccess)·통로·Worker·시계·통로 차례·잠금·화면 숨김을
// 인자로 받는다. 환자 자료 구역 밖이다: 비트 조각은 통로 포트로 Worker에 바로 가고, 여기에는 기간·요청 id·Worker가 만든 집계 줄만 온다
// (저장은 통계 탭과 같은 partSave → saveStats, revenue.days → saveRange). 마지막 할 일 주사치료 현황(spec inj-save REQ-8204)은 같은 통로로
// 최근 넉 달을 Worker에 남긴 뒤 처방이 든 묶음마다 할 달 장(원장님 이름·숫자)만 물어 묶음마다 saveInjWeeks로 둔다(spec treat-week AC-1906.5).
// 그 뒤 통계 통째 저장(spec stats-snapshot REQ-4203)은
// 같은 통로로 6달·2년을 Worker에 남긴 뒤 기간 열쇠마다 화면과 같은 칸 답(묶음·원장님 이름·수·금액)만 물어 saveSnapshots로 둔다.
// 2년이 도우미 상한을 넘는 큰 의원은 그 달에 한해 달 열쇠마다 작은 창으로 나눠 읽는다(spec snap-split REQ-10304, 이 브라우저 기억 snapMode).
// 열쇠마다 통계 카드 새 합계(Worker 'board' 일, spec stats-board AC-10007.3)도 물어 board 줄로 따로 둔다 — 예약 탭 예약은 그 일의 읽은 범위만
// 한 번 읽어 Worker에 여섯 칸만 넘기고(서버로 다시 보내지 않음), 달마다 일은 올해(ytd) 열쇠도 한다.
// board 일에는 병원이 고른 볼 · 뺄 처방 코드(환자가 머문 시간 카드, spec new-stay AC-10906.3)를 싣고, 그 코드와 새 도우미 여부를 서명에 넣는다(AC-10906.4).
// 서버로 가는 것은 집계 줄·진행 날짜·오류 번호·비트 표시(해시)뿐이다.
// 확인 창·알림·console은 없고, 어디서 실패해도 던지지 않는다

/** 같은 브라우저 다른 탭과 한 곳만 돌게 하는 잠금 이름 */
export const LOCK_NAME = 'ssk-auto-upload'
/** 첫 도우미 요청에서 이만큼 지나면 새 일을 시작하지 않는다 */
export const RUN_MS = 5 * 60_000
/**
 * 한 번 돈 끝. 'lane-busy' = 비트 화면이 통로를 쓰는 중이라 잡지 못했거나 도는 중 화면에게 비켜 끊었다 —
 * 앱 틀이 통로가 풀리기를 기다렸다 다시 해 본다(AC-8021.8). 'ended' = 그 밖 모두(다 됨·할 일 없음·다른 탭·비트 PC 아님·잡지 못함·숨김·떠남·실패)
 */
// 'more' = 끊기지 않았는데 끝날 때 5분 한도를 넘김 — 남은 일이 있을 수 있어 앱 틀이 같은 날 이어 한다(spec upload-new-day AC-2502.1)
export type RunEnd = 'lane-busy' | 'ended' | 'more'

/** 원장 길(TASK-17 함수 + 지금 읽기·저장)과 데스크 길(deskUpload.ts + desk 저장)이 같은 모양으로 준다 */
export type UploadAccess = {
  readPlan(): Promise<MyUploadPlan | null>
  claim(tab: string, bitMark: string | null): Promise<boolean>
  report(tab: string, report: UploadReport): Promise<void>
  readSalesMarks(from: string, to: string): Promise<SavedSalesMark[]>
  readCoverage(range: DateRange): Promise<DateRange[]>
  readStatsMarks(from: string, to: string): Promise<StatsMarks>
  saveRevenue(range: DateRange, result: RevenueDaysResult): Promise<void>
  saveStats(input: SaveInput): Promise<unknown>
  /** 주사치료 현황 저장 표시(달·묶음 열쇠·끝 날만). 원장 = 표, 데스크 = desk_inj_week_marks */
  readInjMarks(from: string, to: string): Promise<InjWeekMark[]>
  /** 주사치료 현황 장 저장. 원장 = 표 upsert, 데스크 = desk_upsert_inj_weeks */
  saveInjWeeks(rows: readonly InjWeekSaveRow[]): Promise<unknown>
  /** 통째 저장 표시(몸 없음). 원장 = 표, 데스크 = desk_snapshot_marks. 세 칸 가운데 하나라도 없으면(옛 호출) 통째 저장 일이 없다 */
  readSnapshotMarks?(): Promise<SnapshotMark[]>
  /** 원장님 만든 줄(원장·데스크 같은 표 읽기). 서명과 원장님별 진료 요청에 싣는다 */
  readDoctorLines?(): Promise<SavedDoctorLine[]>
  /**
   * 환자가 머문 시간 카드의 고른 처방 코드(원장·데스크 같은 읽기 — 데스크는 읽기 정책, spec new-stay AC-10906.3). 서명과 board 요청에 싣는다.
   * 읽기가 실패하면 이번 열기의 통째 저장 일만 없다. 없으면(옛 호출) 코드 없이 센다
   */
  readStayCodes?(): Promise<SavedStayCode[]>
  /** 통째 저장 줄 저장(열쇠 하나씩). 원장 = 표 upsert, 데스크 = desk_upsert_snapshots */
  saveSnapshots?(rows: readonly SnapshotRow[]): Promise<unknown>
  /**
   * 예약 탭 예약 읽기(통계 카드 board 일에 넘김, spec stats-board AC-10007.3). 없으면 지금 예약 탭 읽기 함수 listAppts를 브라우저 클라이언트로
   * 부른다(원장 = 내 병원 RLS, 데스크 = 데스크 예약 정책). 읽은 줄은 Worker 여섯 칸으로만 바꿔 넘기고 다른 칸은 버린다
   */
  readAppts?(from: string, to: string): Promise<readonly BoardApptSource[]>
}
/**
 * 모든 통계 요청에 싣는 그 의원 묶음 정의(처방 묶음, 수납일지 Block·물리치료 묶음 — 둘 다 고르지 않았으면 null)와
 * 치료 현황을 셀 저장 묶음(처방이 든 묶음이 없으면 null)·그 밖 처방 든 묶음(injOthers, treat-week AC-1906.4 — 없으면 빈 목록과 같음),
 * 고른 처방 묶음(rx-month-once — null = 고른 처방 없음, 열쇠 없음 = 못 읽음)
 */
export type UploadGroups = { rx: readonly RxGroupDef[]; sunap: StatsSunapGroups | null; inj: InjGroup | null; injOthers?: readonly InjGroup[]; picks?: PickSet | null }
export type UploadBridge = Pick<ScreenBridge, 'hello' | 'call' | 'stream' | 'close'>
export type UploadWorker = WorkerLike & Pick<Worker, 'terminate'>
export type RunDeps = {
  access: UploadAccess
  plan: MyUploadPlan
  /** 처방 묶음·수납일지 설정 읽기(다 읽은 뒤에 통계 일을 시작한다) */
  readGroups: () => Promise<UploadGroups>
  /** 통로를 스스로 붙인다(connectScreenBridge + 새 createStatsWorker) */
  open: () => { bridge: UploadBridge; worker: UploadWorker }
  lane: Pick<BitLane, 'enterBackground'>
  /** navigator.locks. 없는 브라우저면 잠금 없이 돈다(다른 PC와는 DB 잡음이 막는다) */
  locks?: Pick<LockManager, 'request'>
  subtle?: Pick<SubtleCrypto, 'digest'>
  now: () => number
  today: string
  tab: string
  page: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>
  signal?: AbortSignal
  /** 같은 날 이어 하기 run이면 참 — uploadPlan에 그대로 넘긴다(spec upload-new-day AC-2502.3) */
  again?: boolean
  /** 신환 따라가기 한 번 채우기(treat-cohort AC-2573.2). due = 아직 안 함, done = inj-week 할 일을 다 마친 뒤 한 번 부름. 없으면 due 거짓 */
  injFill?: { due: boolean; done(): void }
  /**
   * 이 브라우저의 달마다 통째 저장 방식 기억(spec snap-split REQ-10302·AC-10304.1~3). 없으면(옛 호출) 기억 없이 2년을 읽고,
   * 너무 많으면(E-STATS-TOO-BIG) 같은 일 안에서 나눠 읽는다(AC-10304.8)
   */
  snapMode?: SnapMode
}

// 매출·통계 덩어리 하나만 실패로 치는 번호(다음 일을 계속하고 마지막에 알린다). 그 밖 번호는 거기서 멈춘다
const CHUNK_ONLY = new Set<string>(['E-BIT-READ-FAILED', 'E-BRIDGE-BAD-REPLY', 'E-REVENUE-SAVE-FAILED', 'E-STATS-SAVE-FAILED'])
const NO_CODE: ErrorCode = 'E-AUTO-UPLOAD'
const GROUP_READ_FAILED: ErrorCode = 'E-STATS-GROUP-READ-FAILED'
const HELPER_OLD: ErrorCode = 'E-HELPER-OLD'
const HALT = Symbol('halt')
const DATA_UNSURE = 'E-BIT-DATA-UNSURE'
const TOO_BIG: ErrorCode = 'E-STATS-TOO-BIG'

class TaskError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code)
    this.name = 'TaskError'
  }
}

// 오류 번호만 옮긴다(오류 글·환자 자료는 보내지 않는다). 정해 둔 번호가 아니면 번호 없는 오류다
function codeOf(error: unknown): string {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined
  return typeof code === 'string' && isErrorCode(code) ? code : NO_CODE
}

/** 요양기관번호 → SHA-256 16진 64자(번호 글자는 보내지 않는다) */
async function bitMarkOf(subtle: Pick<SubtleCrypto, 'digest'> | undefined, code: string): Promise<string> {
  if (subtle === undefined) throw new Error('해시를 셀 수 없음')
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(code))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** 처방 묶음은 통계 탭과 같은 groupDefs, Block·물리치료는 useStatsSunap과 같은 규칙(둘 다 고른 묶음이 있을 때만),
 * 주사 묶음은 저장 묶음 saveInjGroup(rows, injChosen) — 고른 묶음 id가 없으면(기본 null) 기본 규칙(defaultInjGroup과 같음, inj-group AC-8303.2),
 * injOthers = 저장 묶음 밖 처방 든 묶음 otherInjGroups(rows, injChosen)(treat-week AC-1906.4) */
export function uploadGroupsOf(
  rows: readonly StatsRxGroup[],
  settings: Pick<SunapSettings, 'blockGroup' | 'ptGroup'>,
  injChosen: string | null = null,
): UploadGroups {
  const defOf = (id: string | null): RxGroupDef | null => {
    if (id === null) return null
    const group = rows.find((row) => row.id === id)
    return group === undefined ? null : (groupDefs([group])[0] ?? null)
  }
  const block = defOf(settings.blockGroup)
  const pt = defOf(settings.ptGroup)
  return {
    rx: groupDefs(rows),
    sunap: block !== null && pt !== null ? { block, pt } : null,
    inj: saveInjGroup(rows, injChosen),
    injOthers: otherInjGroups(rows, injChosen),
  }
}

/** 모든 통계 요청(통계 조각·주사치료 현황)에 늘 싣는 1회 신환 셈 요청(spec rx-month-once AC-4304.3). 고른 처방을 못 읽었으면 null — 날 줄에 pickOnce가 없다 */
const monthOnceOf = (groups: UploadGroups): MonthOnceAsk => ({ picks: groups.picks ?? null })

/** uploadPlan의 pickKey(AC-4304.3): 묶음·고른 처방을 못 읽었으면 undefined(고르기 조건을 보지 않음), 고른 처방 없음 null, 아니면 그 열쇠 */
const pickKeyOf = (groups: UploadGroups | null): string | null | undefined =>
  groups === null || groups.picks === undefined ? undefined : (groups.picks?.key ?? null)

/** 원장 계획이 줄을 주면 원장 길, 아니면 데스크 계획 … 차례로. 모두 없으면 null. 읽기 실패는 그대로 던진다 */
export async function pickAccess(accesses: readonly UploadAccess[]): Promise<{ access: UploadAccess; plan: MyUploadPlan } | null> {
  for (const access of accesses) {
    const plan = await access.readPlan()
    if (plan !== null) return { access, plan }
  }
  return null
}

/**
 * 통째 저장 서명·표시·만든 줄·고른 처방 코드(다 읽었을 때만). mode = 이 달(달마다 일 읽은 끝의 달) 기억(readAll 처음에 한 번 읽음),
 * split = 그 기억이 'trying'·'split'(계획이 달 열쇠가 다 저장되면 끝으로 봄, spec snap-split AC-10303.1·AC-10304.3).
 * sig는 도우미 판에 따라 다르다(AC-10906.4) — 판을 모를 때(초안) 하나, hello 뒤 그 판으로 다시 센 하나
 */
type SnapInput = { sig: string; marks: SnapshotMark[]; lines: DoctorLines; stay: StayCodes; mode: SnapMonthMode | null; split: boolean }

type Ready = {
  fill: DateRange
  sales: SavedSalesMark[]
  coverage: DateRange[]
  marks: StatsMarks
  groups: UploadGroups | null
  /** 그 도우미 판의 통째 저장 입력(서명을 그 판으로 센다). 읽지 못했으면 null */
  snapWith: (helperVersion: string | null) => SnapInput | null
  planWith: (helperVersion: string | null) => UploadTask[]
}

/** 한 번 돈다. 무엇이 실패해도 던지지 않는다 */
export async function runUpload(deps: RunDeps): Promise<RunEnd> {
  try {
    const ready = await readAll(deps)
    if (ready === null) return 'ended'
    const run = async (): Promise<RunEnd> => {
      if (ready.draft.length > 0) return session(deps, ready)
      await claimOnly(deps, ready)
      return 'ended'
    }
    if (deps.locks === undefined) return await run()
    const end: RunEnd = await deps.locks.request(LOCK_NAME, { ifAvailable: true }, (lock) => (lock !== null ? run() : 'ended'))
    return end
  } catch {
    // 알리지 않는다(다음 열기에 다시)
    return 'ended'
  }
}

// 읽기 다섯(채울 기간 안 저장 표시 셋 + 묶음 정의 + 최근 세 달 주사치료 현황 표시) → 판을 모르는 초안.
// 묶음·주사 표시 읽기 실패는 그 일만 뺀다(AC-8204.2). 빈 초안 + 그날 두 번째 열기면 여기서 끝(서버 읽기만)
async function readAll(deps: RunDeps): Promise<(Ready & { draft: UploadTask[] }) | null> {
  const { access, plan, today } = deps
  const fill = fillRange(today, plan.months)
  const remembered = deps.snapMode?.read(monthOf(lastMonthEnd(today))) ?? null
  let sales: SavedSalesMark[]
  let coverage: DateRange[]
  let marks: StatsMarks
  let groups: UploadGroups | null
  let injMarks: InjWeekMark[] | null
  let snapRead: SnapRead | null
  try {
    ;[sales, coverage, marks, groups, injMarks, snapRead] = await Promise.all([
      access.readSalesMarks(fill.from, fill.to),
      access.readCoverage(fill),
      access.readStatsMarks(fill.from, fill.to),
      deps.readGroups().catch(() => null),
      access.readInjMarks(monthRange(addMonths(monthOf(fill.to), -2)).from, fill.to).catch(() => null),
      readSnapInputs(access),
    ])
  } catch {
    return null
  }
  const flags = groups === null ? null : { rx: groups.rx.length > 0, sunap: groups.sunap !== null }
  // all = 신환 따라가기 한 번 채우기가 아직이면 세 달 × 묶음 모두(treat-cohort AC-2573.2)
  const inj =
    groups?.inj && injMarks !== null
      ? { key: groups.inj.key, others: (groups.injOthers ?? []).map((group) => group.key), marks: injMarks, all: deps.injFill?.due === true }
      : null
  const snapWith = (helperVersion: string | null) => snapOf(groups, snapRead, remembered, helperVersion)
  const planWith = (helperVersion: string | null) =>
    uploadPlan({
      today,
      months: plan.months,
      throughDay: plan.throughDay,
      sales,
      coverage,
      marks,
      groups: flags,
      helperVersion,
      inj,
      snap: snapWith(helperVersion),
      pickKey: pickKeyOf(groups),
      again: deps.again,
    })
  const draft = planWith(null)
  const firstToday = plan.throughDay === null || compareYmd(plan.throughDay, fill.to) < 0
  if (draft.length === 0 && !firstToday) return null
  return { fill, sales, coverage, marks, groups, snapWith, planWith, draft }
}

type SnapRead = { marks: SnapshotMark[]; saved: SavedDoctorLine[]; stay: StayCodes }

// 통째 저장 표시 → 만든 줄 → 고른 처방 코드(spec stats-snapshot AC-4203.6, new-stay AC-10906.3). 세 칸 가운데 하나라도 없는 옛 호출이거나
// 읽기가 하나라도 실패하면 null(통째 저장 일만 빠진다). 고른 코드 읽기 칸이 없는 옛 호출이면 코드 없음이다.
// 만든 줄 · 코드는 표시를 읽은 뒤에만 읽는다 — 표가 아직 없는 의원(SQL 전)에 쓸데없는 읽기를 하지 않는다. 다른 읽기 다섯과는 함께 돈다
async function readSnapInputs(access: UploadAccess): Promise<SnapRead | null> {
  if (!access.readSnapshotMarks || !access.readDoctorLines || !access.saveSnapshots) return null
  const marks = await access.readSnapshotMarks().catch(() => null)
  if (marks === null) return null
  const saved = await access.readDoctorLines().catch(() => null)
  if (saved === null) return null
  const codes = access.readStayCodes ? await access.readStayCodes().catch(() => null) : []
  return codes === null ? null : { marks, saved, stay: stayCodesOf(codes) }
}

/** 고른 코드 줄(만든 차례)을 볼 · 뺄 코드 글자로 나눈다 */
const stayCodesOf = (codes: readonly SavedStayCode[]): StayCodes => ({
  view: codes.filter((code) => code.kind === 'view').map((code) => code.code),
  skip: codes.filter((code) => code.kind === 'skip').map((code) => code.code),
})

/** 머문 시간 줄을 보내는 도우미인지(STAY_HELPER 이상). 판을 모르면(초안) 거짓 */
const stayOn = (helperVersion: string | null) => helperVersion !== null && compareVersions(helperVersion, STAY_HELPER) >= 0

// 셋(표시·만든 줄·묶음) 다 있을 때만 서명 = snapshotSig(처방 묶음, Block·물리치료 묶음, 만든 줄, 고른 코드 + 새 도우미 여부).
// 코드가 없고 옛 도우미(또는 판 모름)면 지금 서명과 같다(AC-10906.4)
function snapOf(groups: UploadGroups | null, read: SnapRead | null, mode: SnapMonthMode | null, helperVersion: string | null): SnapInput | null {
  if (groups === null || read === null) return null
  const lines = linesOfSaved(read.saved)
  const sig = snapshotSig(groups.rx, groups.sunap, lines, { ...read.stay, on: stayOn(helperVersion) })
  return { sig, marks: read.marks, lines, stay: read.stay, mode, split: mode !== null }
}

const groupErrorOf = (ready: Ready) => (ready.groups === null ? GROUP_READ_FAILED : null)

// 할 일은 없지만 그날 처음 열기: 표시 없이 잡고 상태만 알린다(도우미에 붙지 않는다)
async function claimOnly(deps: RunDeps, ready: Ready): Promise<void> {
  if (!(await deps.access.claim(deps.tab, null))) return
  const progress = progressOf(ready.fill, revenueSaved(ready.sales, null), ready.coverage)
  await deps.access.report(deps.tab, { ...progress, error: groupErrorOf(ready), done: true })
}

// 통로 차례 → 통로 붙이기 → 잡기 → 일을 하나씩 → 알리기 → 닫기
async function session(deps: RunDeps, ready: Ready): Promise<RunEnd> {
  const { access, page, signal, tab, today } = deps
  let halted = false
  // 비트 화면이 통로를 쓰는 중이라 못 잡았거나 화면에게 비켜 끊었으면 참(통로가 풀리면 다시 해 볼 일)
  let byScreen = false
  let opened: { bridge: UploadBridge; worker: UploadWorker } | null = null
  let freeLane: (() => void) | null = null
  let haltNow = () => {}
  const halt = new Promise<typeof HALT>((resolve) => {
    haltNow = () => resolve(HALT)
  })
  const shutdown = () => {
    const was = opened
    opened = null
    was?.bridge.close()
    was?.worker.terminate()
  }
  const releaseLane = () => {
    const free = freeLane
    freeLane = null
    free?.()
  }
  // 탭이 숨거나 비트 화면이 붙으려 하거나 앱 틀을 떠나면: 그 자리에서 통로·Worker를 닫아 하던 요청을 끊는다(그 일은 저장 안 함).
  // 차례는 enterScreen이 돌아간 뒤에 놓는다(기다리던 화면의 onFree가 그다음에 불린다)
  const interrupt = () => {
    if (halted) return
    halted = true
    shutdown()
    haltNow()
    void Promise.resolve().then(releaseLane)
  }
  const onVisibility = () => {
    if (page.visibilityState !== 'visible') interrupt()
  }
  // 통로·Worker 요청은 끊기와 겨룬다. 저장은 겨루지 않는다(끊긴 뒤에는 시작하지 않는다)
  const guard = async <T>(work: Promise<T>): Promise<T> => {
    const result = await Promise.race([work, halt])
    if (result === HALT || halted) throw HALT
    return result as T
  }

  freeLane = deps.lane.enterBackground(() => {
    if (!halted) byScreen = true
    interrupt()
  })
  if (freeLane === null) return 'lane-busy'
  page.addEventListener('visibilitychange', onVisibility)
  signal?.addEventListener('abort', interrupt)
  let final: UploadReport | null = null
  try {
    if (page.visibilityState !== 'visible' || signal?.aborted) return 'ended'
    opened = deps.open()
    const { bridge, worker } = opened
    const startedAt = deps.now()

    // 비트 PC인지 보고 잡는다. 여기까지의 실패(통로 없음·등록 안 됨·잡기 실패·끊김)는 알리지 않는다
    let helperVersion: string | null = null
    try {
      const hello = await guard(bridge.hello())
      helperVersion = hello.helperVersion ?? null
      // 잡기가 false면(다른 PC·다른 의원 비트·묶인 의원을 표시 없이) 아무것도 알리지 않는다
      if (hello.state === 'update-helper') {
        if (await access.claim(tab, null)) {
          final = { ...progressOf(ready.fill, revenueSaved(ready.sales, helperVersion), ready.coverage), error: HELPER_OLD, done: true }
        }
        return byScreen ? 'lane-busy' : 'ended'
      }
      if (hello.state !== 'ready') return byScreen ? 'lane-busy' : 'ended'
      const check = await guard(bridge.call('bit.check', {}))
      if (!check.registered || !check.steps.every((step) => step.ok)) return 'ended'
      const code = check.institutionCode
      const mark = typeof code === 'string' && code !== '' ? await bitMarkOf(deps.subtle, code) : null
      if (halted || !(await access.claim(tab, mark))) return byScreen ? 'lane-busy' : 'ended'
    } catch {
      return byScreen ? 'lane-busy' : 'ended'
    }

    // 할 일과 통째 저장 서명은 hello로 안 도우미 판으로 다시 센다(AC-10906.4)
    const tasks = ready.planWith(helperVersion)
    const snap = ready.snapWith(helperVersion)
    const salesNow = new Map(ready.sales.map((row) => [row.date, row]))
    const coverageNow = [...ready.coverage]
    const progress = (): UploadProgress => progressOf(ready.fill, revenueSaved([...salesNow.values()], helperVersion), coverageNow)
    const groupError = groupErrorOf(ready)
    let chunkCode: string | null = null
    let stopCode: string | null = null
    // only = 앞 일이 확인 필요로 멈춰 통째 저장 일만 함, off = 'old-helper'라 남은 통째 저장 일을 건너뜀(spec stats-snapshot AC-4203.4·4203.5)
    const snapState = { only: false, off: false }
    final = { ...progress(), error: groupError, done: true }

    for (const task of tasks) {
      if (halted || deps.now() - startedAt >= RUN_MS) break
      if (isSnap(task) ? snapState.off : snapState.only) continue
      try {
        if (task.kind === 'revenue') {
          const result = await guard(bridge.call('revenue.days', task.range))
          await access.saveRevenue(task.range, result)
          for (const row of marksOfResult(result)) salesNow.set(row.date, row)
        } else if (isSnap(task)) {
          await snapTask(task, {
            access,
            bridge,
            worker,
            guard,
            ready,
            snap: snap!,
            today,
            state: snapState,
            over: () => halted || deps.now() - startedAt >= RUN_MS,
            mode: deps.snapMode ?? null,
          })
        } else if (task.kind === 'inj-week') {
          // 통계 조각과 같은 읽기·Worker 계산(남김) 한 번 → jobs 차례로 묶음마다 할 달만 한 달씩 물어 ready 장만 그 묶음으로 저장
          // (통계 줄·덮은 기간은 저장하지 않는다). 묶음 사이마다 끊김·5분 한도를 보고 넘었으면 남은 묶음은 다음 날(AC-1906.5).
          // 묶음을 끊김 없이 다 마쳤으면(던지지 않음) 신환 따라가기 한 번 채우기 끝(treat-cohort AC-2573.2)
          const groups = ready.groups!
          const named = [groups.inj!, ...(groups.injOthers ?? [])]
          const { id } = await guard(bridge.stream('stats.rows', task.read))
          const view = await guard(
            requestLoad(worker, { streamId: id, from: task.read.from, to: task.read.to, today, closeToday: false, keep: true, groups: groups.rx, sunap: groups.sunap, monthOnce: monthOnceOf(groups) }),
          )
          if (view.quality !== 'valid') throw new TaskError('E-BIT-DATA-UNSURE')
          let cut = false
          for (const job of task.jobs) {
            if (halted || deps.now() - startedAt >= RUN_MS) {
              cut = true
              break
            }
            const group = named.find((item) => item.key === job.key)
            if (group === undefined) continue
            const pages = await collectInjPages((request) => guard(requestInjWeek(worker, request)), job.key, { months: job.months })
            if (pages.length > 0) await access.saveInjWeeks(saveRowsOf(pages, group))
          }
          if (!cut && deps.injFill?.due) deps.injFill.done()
        } else {
          const groups = ready.groups!
          const { part } = task
          const { id } = await guard(bridge.stream('stats.rows', part.read))
          const view = await guard(
            requestLoad(worker, { streamId: id, from: part.read.from, to: part.read.to, today, closeToday: false, keep: true, groups: groups.rx, sunap: groups.sunap, monthOnce: monthOnceOf(groups) }),
          )
          if (view.quality !== 'valid' || view.months === null || view.days === null) throw new TaskError('E-BIT-DATA-UNSURE')
          const input = partSave(view, part)
          await access.saveStats(input)
          if (input.covered !== null) coverageNow.push(input.covered)
        }
      } catch (error) {
        if (error === HALT || halted) break
        const code = codeOf(error)
        if (!CHUNK_ONLY.has(code)) {
          // 확인 필요로 멈춘 뒤에는 통째 저장 일이 다른 번호로 멈춰도 마지막 오류는 확인 필요 그대로다(AC-4203.5)
          if (stopCode !== DATA_UNSURE) stopCode = code
          if (code === DATA_UNSURE) {
            snapState.only = true
            continue
          }
          break
        }
        chunkCode = code
      }
      if (halted) break
      try {
        await access.report(tab, { ...progress(), error: stopCode ?? chunkCode ?? groupError, done: false })
      } catch {
        break
      }
    }
    final = { ...progress(), error: stopCode ?? chunkCode ?? groupError, done: true }
    if (byScreen) return 'lane-busy'
    return !halted && deps.now() - startedAt >= RUN_MS ? 'more' : 'ended'
  } finally {
    page.removeEventListener('visibilitychange', onVisibility)
    signal?.removeEventListener('abort', interrupt)
    if (final !== null) await access.report(tab, final).catch(() => undefined)
    shutdown()
    releaseLane()
  }
}

// ── 통계 통째 저장(spec stats-snapshot REQ-4203 AC-4203.3·4203.4, design.md §3 '일') ──

type SnapTask = Extract<UploadTask, { kind: 'snap-day' | 'snap-month' }>
type SnapRun = {
  access: UploadAccess
  bridge: UploadBridge
  worker: UploadWorker
  /** 통로·Worker 요청을 끊기와 겨루게 한다(session의 guard) */
  guard: <T>(work: Promise<T>) => Promise<T>
  ready: Ready
  /** 이 열기 도우미 판으로 센 통째 저장 입력(서명 · 표시 · 만든 줄 · 고른 코드 · 기억) */
  snap: SnapInput
  today: string
  /** old-helper면 off를 참으로 둔다(이 열기의 남은 통째 저장 일을 건너뜀) */
  state: { only: boolean; off: boolean }
  /** 끊겼거나 5분 한도를 넘었는지(열쇠 사이마다 본다) */
  over: () => boolean
  /** 이 브라우저의 달마다 일 방식 기억(없으면 null — 쓰지 않음, spec snap-split AC-10304.8) */
  mode: SnapMode | null
}

const isSnap = (task: UploadTask): task is SnapTask => task.kind === 'snap-day' || task.kind === 'snap-month'
const listOf = (row: SnapshotRow | null): SnapshotRow[] => (row === null ? [] : [row])

// 그 일의 읽은 범위 예약 → Worker 여섯 칸. 읽기·바꾸기가 실패하면 빈 목록(board는 예약 없이 세어 저장한다 — 예약 카드만 빈 값, spec stats-board AC-10027.10)
async function apptsOf(access: UploadAccess, read: DateRange): Promise<BoardAppt[]> {
  try {
    const rows = await (access.readAppts ? access.readAppts(read.from, read.to) : listAppts(supabaseBrowser(), read.from, read.to))
    return toBoardAppts(rows)
  } catch {
    return []
  }
}

// 열쇠 차례: 달 열쇠(옛 달부터) → 빠른 단추(첫날이 이른 것 = 긴 기간부터). 표시 열쇠(q7d·q12m)는 빼서 맨 끝에 따로 한다
function orderedJobs(jobs: readonly SnapshotJob[], mark: 'q7d' | 'q12m'): { rest: SnapshotJob[]; last: SnapshotJob | undefined } {
  const rank = (job: SnapshotJob) => (job.key.startsWith('m') ? 0 : 1)
  const rest = jobs.filter((job) => job.key !== mark).sort((a, b) => rank(a) - rank(b) || compareYmd(a.span.from, b.span.from))
  return { rest, last: jobs.find((job) => job.key === mark) }
}

// 통째 저장 일 하나. 통계 조각과 같은 읽기(남김) 뒤 quality는 보지 않고(checks를 bit 줄에 실음) 열쇠마다 sections·split을 물어 열쇠 하나씩 저장한다.
// 그 뒤 열쇠마다 board 일(그 열쇠 기간 + 견줄 기간의 예약만 실음)을 물어 board 줄을 따로 저장한다(board 저장만 실패해도 열쇠 줄은 남는다).
// board 답이 null·board 일 실패면 그 board만 건너뛴다(오류 번호 없음). 예약 읽기 실패는 건너뛰지 않고 예약 없이(appts: []) 센다(AC-10027.10).
// 차례: snap-day = 이번 달 m → q90d → q30d → all report → q7d, snap-month = 지난 11달 m(옛 달부터) → ytd → all wide(q12m 섹션 답) → q12m.
// 섹션 답이 ready가 아님·줄이 검사에 걸림(빈 줄)·저장 조각 실패인 열쇠는 건너뛰고 이어 한다(표시 열쇠도 그래도 해 본다).
// 열쇠 사이마다 끊김·5분 한도를 보고 넘었으면 남은 열쇠를 둔다. 'old-helper'면 이 일을 끝내고 남은 통째 저장 일도 건너뛰게 한다.
// 건너뛴 저장 실패는 다 한 뒤 첫 오류를 던져 조각 오류 번호로 남긴다.
// 큰 의원(spec snap-split REQ-10304): snap-month는 이 달 기억이 'trying'·'split'이면 2년을 읽지 않고 나눠 읽는다(splitRun).
// 기억이 없으면 'trying'을 쓰고 2년을 읽어, 다 읽으면 기억을 지우고 지금 흐름, E-STATS-TOO-BIG이면 'split'을 쓰고 나눠 읽는다.
// 그 밖 오류·끊김은 지금처럼 던지고 기억은 'trying'으로 남는다(다음 run이 나눠 읽음). snap-day는 기억을 보지 않는다
async function snapTask(task: SnapTask, run: SnapRun): Promise<void> {
  const { access, bridge, worker, guard, ready, snap, today, state, mode } = run
  const groups = ready.groups!
  const { sig, lines, marks, stay } = snap
  const { read } = task
  const day = task.kind === 'snap-day'
  const failures: unknown[] = []
  let appts: BoardAppt[] = []
  const loadOf = async (range: DateRange): Promise<StatsLoaded> => {
    const { id } = await guard(bridge.stream('stats.rows', range))
    return guard(requestLoad(worker, { streamId: id, from: range.from, to: range.to, today, closeToday: false, keep: true, groups: groups.rx, sunap: groups.sunap }))
  }
  const save = async (rows: readonly SnapshotRow[]) => {
    if (rows.length === 0) return
    try {
      await access.saveSnapshots!(rows)
    } catch (error) {
      if (!CHUNK_ONLY.has(codeOf(error))) throw error
      failures.push(error)
    }
  }
  // 통계 카드 새 합계. 끊김(HALT)은 그대로 던지고, 그 밖 실패(옛 Worker·시간 초과 등)는 null — 그 열쇠 board만 건너뛴다.
  // 예약은 그 열쇠 기간과 견줄 기간(첫날 ~ 끝 날)의 것만, 고른 처방 코드(볼 · 뺄 글자만)는 늘 싣는다(new-stay AC-10906.3)
  const boardOf = async (span: SnapshotJob['span'], previous: DateRange | null) => {
    const first = span.prevFrom ?? span.from
    const inSpan = appts.filter((appt) => compareYmd(appt.day, first) >= 0 && compareYmd(appt.day, span.to) <= 0)
    try {
      return await guard(requestBoard(worker, { from: span.from, to: span.to, previous, today, appts: inSpan, stay }))
    } catch (error) {
      if (error === HALT) throw error
      return null
    }
  }
  // 열쇠 하나: 참 = 다음 열쇠로, 거짓 = 이 일을 끝냄(old-helper). checks = 그 열쇠를 센 load 답의 확인 건수
  const keyStep = async (job: SnapshotJob, withWide: boolean, checks: StatsLoaded['checks']): Promise<boolean> => {
    const { span } = job
    const previous = span.prevFrom === null || span.prevTo === null ? null : { from: span.prevFrom, to: span.prevTo }
    const sections = await guard(requestSections(worker, { from: span.from, to: span.to, previous, sunap: groups.sunap, lines }))
    if (sections.kind === 'old-helper') {
      state.off = true
      return false
    }
    if (sections.kind !== 'ready') return true
    const split = await guard(requestSplit(worker, { from: span.from, to: span.to }))
    if (withWide) await save(listOf(wideRow({ read, sig, sections })))
    const rows = keyRows({ job, asOf: read.to, sig, sections, split, checks, lines })
    await save(rows)
    if (rows.length > 0) await save(listOf(boardRow({ job, asOf: read.to, sig, totals: await boardOf(span, previous) })))
    return true
  }
  // 이어 하기(spec stats-board AC-10036.1): 할 일을 정할 때 읽은 표시에 이번 읽기 끝까지 bit · board가 다 저장된 열쇠는
  // 섹션 · split · board를 묻지 않고 건너뛴다(표시 열쇠도 같은 규칙). 건너뛴 열쇠는 단계에 넣지 않아 5분 한도 셈에도 들지 않는다
  const todo = (job: SnapshotJob) => !snapKeySaved(marks, job.key, sig, read.to)
  const tooBig = (error: unknown) => error !== HALT && codeOf(error) === TOO_BIG

  // 나눠 읽기(AC-10304.4~7): 예약은 2년 범위로 한 번, 지난 11달 달 열쇠 가운데 아직인 것만 새 달부터 열쇠마다 넓은 창 → (너무 많으면) 좁은 창으로
  // 읽어 Worker에 남기고 그 열쇠 한 걸음. 두 창 다 너무 많으면 그 달은 건너뛰고 끝에 E-STATS-TOO-BIG. ytd · q12m · wide는 하지 않는다
  const splitRun = async (): Promise<void> => {
    appts = await guard(apptsOf(access, read))
    const jobs = snapshotJobs(today, 'month')
      .filter((job) => job.key.startsWith('m') && todo(job))
      .sort((a, b) => compareYmd(b.span.from, a.span.from))
    let skipped = false
    for (const [index, job] of jobs.entries()) {
      if (index > 0 && run.over()) break
      let view: StatsLoaded | null = null
      for (const window of splitReads(monthOf(job.span.from), read.to)) {
        try {
          view = await loadOf(window)
          break
        } catch (error) {
          if (!tooBig(error)) throw error
        }
      }
      if (view === null) {
        skipped = true
        continue
      }
      if (!(await keyStep(job, false, view.checks))) break
    }
    if (skipped) throw new TaskError(TOO_BIG)
    if (failures.length > 0) throw failures[0]
  }

  let view: StatsLoaded
  if (day) {
    view = await loadOf(read)
  } else {
    const month = monthOf(read.to)
    const remembered = snap.mode
    if (remembered !== null) {
      if (remembered === 'trying') mode?.write(month, 'split')
      return splitRun()
    }
    mode?.write(month, 'trying')
    try {
      view = await loadOf(read)
    } catch (error) {
      if (!tooBig(error)) throw error
      mode?.write(month, 'split')
      return splitRun()
    }
    mode?.write(month, null)
  }
  appts = await guard(apptsOf(access, read))
  const { rest, last } = orderedJobs(snapshotJobs(today, day ? 'day' : 'month'), day ? 'q7d' : 'q12m')
  const checks = view.checks
  const steps = rest.filter(todo).map((job) => () => keyStep(job, false, checks))
  if (day) {
    steps.push(async () => {
      await save(listOf(reportRow({ read, sig, report: view.report })))
      return true
    })
  }
  if (last !== undefined && todo(last)) steps.push(() => keyStep(last, !day, checks))
  for (const [index, step] of steps.entries()) {
    if (index > 0 && run.over()) break
    if (!(await step())) break
  }
  if (failures.length > 0) throw failures[0]
}
