import type { RevenueInput } from '@/components/stats/revenueView'
import type { StatsCalendarShown } from '@/components/stats/sections/CalendarSection'
import type { StatsGoalsShown } from '@/components/stats/sections/GoalSection'
import type { StatsSunapShown } from '@/components/stats/sections/SunapSection'
import { groupKey } from '@/components/stats/treatmentView'
import type { BoardTotals } from '@/lib/analytics/board'
import type { LaborCost } from '@/lib/staff/pay'
import type { DayHours } from '@/types/clinicProfile'
import type { InvItem } from '@/types/inventory'
import type { DayPayload } from '@/types/payload'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { SavedReport, SnapshotBitBody, SnapshotWideBody } from '@/types/snapshot'
import type { DayChange, Leave, PayMonth, StaffMember, WeekPlan } from '@/types/staff'
import type { DoctorLines, DoctorRxView, RxSplit } from '@/types/stats'
import type { AdCost, BoardCtx, BoardPeriod, CardModel, DoctorGoal, GroupGoal, ItemId, PeerMedian } from '@/types/statsBoard'
import type { UisCaps } from '@/types/uisMerge'
import { collectOps, type OpsSlice } from './ops'
import { collectPatients, type PatientsSlice } from './patients'
import { collectPeople, type PeopleSlice } from './people'
import { collectRetention, type RetentionSlice } from './retention'
import { collectRevenue, type RevenueSlice } from './revenue'
import { collectRx, type RxSlice } from './rx'
import { collectSummary, type SummarySlice } from './summary'

// 모으기 묶음(spec stats-board design.md §2): 화면이 가진 여러 자료(BoardSources) → 탭 모으기 일곱 → 카드 모델이 읽는 BoardData 하나.
// BoardData는 받는 HTML이 그대로 담으므로 합계만이다(탭 slice도 같다). 이 묶음 파일은 TASK-1만 고친다 — 탭 모으기는 collect/<탭>.ts에

// ── 지금 훅·저장소가 주는 모양을 그대로 가리키는 이름(새 모양을 만들지 않는다) ──
/** 날마다 저장된 내원·신환·매출(useWideDays · lib/storage/stats readDays) */
export type SavedDays = readonly DayPayload[]
/** 병원 정보 진료시간 일곱 칸(월~일, null = 휴진) — ClinicProfile.hours */
export type ClinicHours = readonly DayHours[]
/** 직원 탭 그달 급여: 저장된 달 줄(listPayMonths) + 그달 인건비 셈(lib/staff/pay laborCost: pay = 급여 합, cost = pay + 병원 부담분) */
export type StaffMonth = PayMonth & LaborCost
/** 근무표: 직원(직종 포함) · 기본 근무 · 바뀐 날 · 휴가(useStaffBase · useScheduleRange). lib/staff/schedule workingCount · shiftOn에 그대로 넘긴다 */
export type WorkSchedule = {
  members: readonly StaffMember[]
  plans: readonly WeekPlan[]
  changes: readonly DayChange[]
  leaves: readonly Leave[]
}
/** 재고 탭 물품(단가 unitPrice · 비트 코드 bitCode로 쓴 양을 잇는다) */
export type InventoryCost = InvItem

export type BoardSources = {
  period: BoardPeriod
  totals: BoardTotals | null // 이 기기 Worker 'board' 답 또는 저장본 board 줄(고른 열쇠)
  months: Partial<Record<string, BoardTotals>> // 'YYYY-MM' → 저장본 m 열쇠 board(12달 그림용), 이 기기면 비어도 됨
  bit: SnapshotBitBody | null // 지금 비트 칸(섹션 답 ready 또는 저장본 bit)
  split: RxSplit | null
  doctorRx: DoctorRxView | null
  lines: DoctorLines | null
  wide: SnapshotWideBody | null
  report: SavedReport | null
  days: SavedDays | null // 날마다 저장된 내원·신환·매출
  revenue: RevenueInput | null // 지금 revenueView 입력
  calendar: StatsCalendarShown | null
  goals: StatsGoalsShown | null
  /** 오늘이 든 달 목표 — goals가 끝난 달 것일 때만 있다(보고 · 받기의 이번 달 · 최근 n일 기간이 쓴다, goal-done-month AC-17801.4) */
  goalsNow?: StatsGoalsShown | null
  sunap: StatsSunapShown | null
  rxGroups: readonly StatsRxGroup[] // 통계 처방별 추세 묶음(빼는 처방 · 조건 칸이 있으면 열쇠가 통계 탭과 같아진다)
  doctors: readonly { code: string; name: string }[]
  /** closedDates = 병원 정보 휴진일(YYYY-MM-DD, stats-restore AC-17711.1 — 71이 공휴일과 함께 쉬는 날로 침). 칸이 없으면 [](공휴일만) */
  clinic: { name: string; emr: 'bit' | 'uisarang' | 'other'; hours: ClinicHours | null; closedDates?: readonly string[] }
  staff: StaffMonth[] | null
  schedule: WorkSchedule | null
  inventory: InventoryCost[] | null
  server: { adCosts: AdCost[]; doctorGoals: DoctorGoal[]; groupGoals: GroupGoal[]; peers: PeerMedian[] | null }
  helper: { version: string | null; board: boolean } // board = 0.18.0 이상
  /**
   * 합친 의사랑 자료(specs/uis-merge design.md §5-2): 화면이 Worker가 이 기간 보드를 답했을 때만(합친 범위가 보는 기간을 덮음) 그 기간 caps를 준다.
   * 없거나 null이면 합친 자료 없음 — 의사랑 의원은 지금 의사랑 글 그대로(AC-11110.7). 칸이 없는 시험 자료 · 저장본 길도 그대로 쓰게 선택 칸이다
   */
  uis?: { caps: UisCaps } | null
}

export type BoardSlices = {
  summary: SummarySlice
  revenue: RevenueSlice
  patients: PatientsSlice
  retention: RetentionSlice
  rx: RxSlice
  people: PeopleSlice
  ops: OpsSlice
}
/** 처방 묶음 하나: key = 통계 탭 묶음 열쇠(groupKey, 't' + 16자리), 처방별 ○ 값 byRx의 열쇠와 같다 */
export type BoardRxGroup = { key: string; name: string; codes: string[] }
export type BoardData = {
  period: BoardPeriod
  clinic: { name: string; doctors: { code: string; name: string }[]; groups: BoardRxGroup[] }
  slices: BoardSlices
  /**
   * uisarang = 의사랑 의원인데 합친 의사랑 자료가 없음(모델이 '의사랑 의원은 셀 수 없어요'). uisCaps = 합친 의사랑 자료의 caps(있을 때만 칸이 있다 —
   * 카드 모델 묶음이 덮개 표를 먼저 본다, design.md §5-2)
   */
  notes: { helperOld: boolean; uisarang: boolean; uisCaps?: UisCaps | null }
  /** 비교할 쪽(spec stats-compare design.md §3): 통계 탭 화면이 하루 · 한 주 · 한 달일 때만 붙인다. 모으기(collectAll)는 만들지 않는다 */
  base?: BoardBase
}
/**
 * 비교할 쪽 값이 없는 까닭: 읽는 중 · 쉰 날 · 불러오면 됨(비트 PC) · 비트 컴퓨터에서만 · 엑셀을 더 합치면(의사랑) · 2년 넘게 멂
 */
export type BaseLack = 'reading' | 'closed' | 'load' | 'away' | 'merge' | 'far'
/** data = 비교할 쪽을 보는 쪽으로 골랐을 때와 같은 자료. name · nowName = 비교할 쪽 · 보는 쪽 이름 */
export type BoardBase = { data: BoardData | null; name: string; nowName: string; lack: BaseLack | null }

export type ModelFn = (data: BoardData, ctx: BoardCtx) => CardModel
export type ModelMap = Partial<Record<ItemId, ModelFn>>

/** 자료가 하나도 없는 BoardSources(탭 시험 자료 · 화면 첫 그림의 바탕) */
export function blankSources(period: BoardPeriod): BoardSources {
  return {
    period,
    totals: null,
    months: {},
    bit: null,
    split: null,
    doctorRx: null,
    lines: null,
    wide: null,
    report: null,
    days: null,
    revenue: null,
    calendar: null,
    goals: null,
    sunap: null,
    rxGroups: [],
    doctors: [],
    clinic: { name: '', emr: 'bit', hours: null, closedDates: [] },
    staff: null,
    schedule: null,
    inventory: null,
    server: { adCosts: [], doctorGoals: [], groupGoals: [], peers: null },
    helper: { version: null, board: false },
    uis: null,
  }
}

/** 처방 든 묶음만, sortOrder 차례, 같은 열쇠는 처음 것 하나(통계 탭 groupDefs와 같은 규칙 · 같은 열쇠) */
function boardGroups(groups: readonly StatsRxGroup[]): BoardRxGroup[] {
  const seen = new Set<string>()
  return [...groups]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .flatMap((group) => {
      if (group.codes.length === 0) return []
      const key = groupKey(group.codes, group)
      if (seen.has(key)) return []
      seen.add(key)
      return [{ key, name: group.name, codes: [...group.codes] }]
    })
}

/** 탭 모으기 하나가 빠진 자료 칸 때문에 던져도 다른 탭은 그대로 — 던진 탭만 빈 자료(병원 이름 · 원장님 · 묶음 · 도우미 판 · 합친 의사랑 자료는 그대로)로
 *  다시 모아 그 탭 카드는 까닭 한 줄이 된다(AC-10026.3). 빈 자료에서도 던지면 그대로 던진다(모으기 잘못) */
function safely<T>(collect: (src: BoardSources) => T, src: BoardSources): T {
  try {
    return collect(src)
  } catch {
    return collect({ ...blankSources(src.period), clinic: src.clinic, doctors: src.doctors, rxGroups: src.rxGroups, helper: src.helper, uis: src.uis ?? null })
  }
}

/** 의사랑 의원 알림 · 합친 의사랑 자료 caps(design.md §5-2). 합친 자료가 없으면 지금 모양 그대로(uisCaps 칸 없음, AC-11110.7) */
function notesOf(src: BoardSources): BoardData['notes'] {
  const helperOld = src.helper.version !== null && !src.helper.board
  const caps = src.uis?.caps ?? null
  if (caps === null) return { helperOld, uisarang: src.clinic.emr === 'uisarang' }
  return { helperOld, uisarang: false, uisCaps: caps }
}

/** 의사랑 예약으로 셀 때는 웹앱 예약 탭 줄을 보지 않는다(specs/uis-helper AC-18119.2 — 둘을 더하지 않음) */
const uisBooks = (src: BoardSources) => (src.uis?.caps.rsvGap ?? src.totals?.ops?.uisRsv) !== undefined

export function collectAll(given: BoardSources): BoardData {
  const src = uisBooks(given) ? { ...given, calendar: null } : given
  return {
    period: src.period,
    clinic: {
      name: src.clinic.name,
      doctors: src.doctors.map(({ code, name }) => ({ code, name })),
      groups: boardGroups(src.rxGroups),
    },
    slices: {
      summary: safely(collectSummary, src),
      revenue: safely(collectRevenue, src),
      patients: safely(collectPatients, src),
      retention: safely(collectRetention, src),
      rx: safely(collectRx, src),
      people: safely(collectPeople, src),
      ops: safely(collectOps, src),
    },
    // 옛 도우미 = 이 기기 도우미 판을 알고 0.18.0 아래. 이 기기에 도우미가 없으면(저장본으로 봄) 옛 도우미라 하지 않는다.
    // 의사랑 의원 = 의사랑인데 합친 의사랑 자료가 없음(있으면 비트 길로 그리고 uisCaps 덮개만)
    notes: notesOf(src),
  }
}
