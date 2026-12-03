import { useMemo, type ReactNode } from 'react'
import { useClinicProfile } from '@/components/clinic/useClinicProfile'
import { Icon } from '@/components/common/Icon'
import { planLoad } from '@/components/stats/loadPlan'
import { pickReportText, type ReportRx } from '@/components/stats/periodPick'
import { InjWeekSection } from '@/components/stats/report/InjWeekSection'
import { rxCatalog } from '@/components/stats/rxPickView'
import { revenueCells, revenueTabs, type RevenueInput } from '@/components/stats/revenueView'
import { CARD_IDS, doctorsTab, showDots, type StatsTabId, type TabJump } from '@/components/stats/tabs/statsTabs'
import { StatsTabPanel } from '@/components/stats/tabs/StatsTabBar'
import { treatmentRows } from '@/components/stats/treatmentView'
import { isSavableLine } from '@/components/stats/useRxCatalog'
import type { StatsRxGroupsView } from '@/components/stats/useStatsRxGroups'
import type { WideDays } from '@/components/stats/useWideDays'
import { sunapSpan, workedDays } from '@/components/stats/sunapView'
import { UIS_REPORT_DESC, UIS_RX_DESC, UIS_WHY } from '@/components/stats/uisarang/texts'
import { UisAgeSection } from '@/components/stats/uisarang/UisAgeSection'
import { UisNote, UisNoteSection } from '@/components/stats/uisarang/UisNote'
import { UisRxSection } from '@/components/stats/uisarang/UisRxSection'
import { useUisPeriods, type UisPeriodsView } from '@/components/stats/uisarang/useUisPeriods'
import { summaryCells, summaryDesc, type StatsInput, type StatsRange } from '@/components/stats/view'
import type { ViewSums } from '@/components/stats/viewSums'
import { addDays } from '@/lib/analytics/dates'
import type { InjWeekCardInput } from '@/types/injWeek'
import type { RevenueCodeTotal, RevenueMonthCode, SavedRevenueDay } from '@/types/revenue'
import type { RxGroup } from '@/types/rxGroups'
import type { DoctorLines, RxSplitView } from '@/types/stats'
import { AlertsSection } from './AlertsSection'
import { BitEmpty } from './BitEmpty'
import { CalendarSection, type StatsCalendarShown } from './CalendarSection'
import { DoctorRxSection } from './DoctorRxSection'
import { DoctorsSection } from './DoctorsSection'
import { DropoffSection } from './DropoffSection'
import { GoalSection, type StatsGoalsShown } from './GoalSection'
import { HolidaySection } from './HolidaySection'
import { bitState, PatientMixSection, type BitSectionsShown } from './PatientMixSection'
import { PatientTrendSection } from './PatientTrendSection'
import { PeriodSummary } from './PeriodSummary'
import { OnceDoctorsSection } from './OnceDoctorsSection'
import { MonthlyReportSection, ReportSection, reportTitle, type PickReport, type ReportData } from './ReportSection'
import { RevenueSection } from './RevenueSection'
import { RevenueSummary } from './RevenueSummary'
import { RevisitSection } from './RevisitSection'
import { RxMonthOnceSection } from './RxMonthOnceSection'
import { RxPickerSection } from './RxPickerSection'
import { RxSection } from './RxSection'
import { RxSplitSection } from './RxSplitSection'
import { SunapDoctors, SunapSection, type StatsSunapShown } from './SunapSection'
import { cardRangeText, SectionAnchor, StatsCard, todayOf } from './parts'
import { TreatmentTrendSection } from './TreatmentTrendSection'
import type { DoctorLinesView } from './useDoctorLines'
import { VisitHoursSection } from './VisitHoursSection'
import { WeekdaySection } from './WeekdaySection'

// 통계 틀 (first90 REQ-4411 AC-4411.3, design.md 5-5 · stats-tabs REQ-9101 · REQ-9102, design.md §7, 시안 docs/mockups/stats-tabs/index.html).
// 큰 카드들을 탭 아홉의 패널(StatsTabPanel)에 나눠 담는다. 모든 패널을 그려 두고 고른 탭(tab, 통계 화면 상태)만 보인다(hidden) —
// 탭을 오가도 칸 안 상태(열어 둔 [자세히] · 카드 안 탭 · 처방 줄)가 남는다. 패널 안은 카드를 한 줄씩 쌓는다(사이 16px, 탭 줄 아래 첫 카드 위 24px).
// 카드 id는 탭 첫 카드 자리(CARD_IDS): 요약 칸 · 알림 줄 · 예약·전환 안내 · [묶음 고치기]가 onJump로 탭을 바꾸면 화면이 이 카드 제목에 초점을 옮긴다.
//   요약: '평소와 다른 것'(wide를 받으면 늘 첫 카드, stats-tabs AC-9109.1) · 환자 요약 · 매출 요약(revenue를 받을 때만) · 이번 달 목표(wide·goals를 받을 때만).
//     환자 요약 칸 넷 · 매출 요약 칸 둘 · 알림 줄은 누르면 그 탭으로 간다(onJump, AC-9107.1 ~ 9107.3). 이번 달 목표는 누르지 않는다(AC-9107.4)
//   환자: 환자 수 추이 · 신환 재방문율 · 환자 구성(비트) 카드 + 그 바로 아래 '1회 신환 환자' 카드(rx-month-once AC-4307.1). 1회 카드는 환자 탭이 다시 열릴 때
//     고른 처방을 다시 읽는다(active). 의사랑 의원은 같은 제목 카드에 셀 수 없음 안내 하나다. 보는 중도 같다(쓰는 것이 없다)
//   매출: 매출 칸(탭 넷 + bit를 받으면 '신환 1명당'). revenue를 받을 때만(통계 화면은 늘 준다)
//   예약·전환: 초진·90일 예약률 · Block 전환 칸 셋 + 원장님별 탭으로 가는 안내 줄(AC-9102.3). sunap을 받을 때만(통계 화면은 늘 준다)
//   예약: 예약 탭 예약의 최근 12달(통계 기간과 상관없음). calendar를 받을 때만(통계 화면은 늘 준다)
//   처방: 처방 칸 + 탭 셋(+ bit를 받으면 '몇 번까지 받나'). 이 기기에서 불러올 수 있고 비트 답이 없으면 비트 탭 둘에 점(AC-9108.3)
//   진료 운영: 요일별 · 시간대별(비트)은 1200px 이상 한 줄 30% · 70% · 그 아래 '휴일에 따라'(wide를 받으면 늘, AC-9109.2). 원장님 칸은 원장님별 탭으로 옮겼다(AC-9102.2)
//   원장님별: 카드 하나에 원장님별 환자·매출 → 원장님별 예약·전환 → 원장님별 진료(AC-9103.1). 비트 답이 없으면 빈 자리 하나, 기다리면 비움, 원장님 한 분이면 한 줄
//     (doctorsTab, AC-9103.5·9103.6). 의사랑 의원은 셀 수 없음 안내(AC-9103.8). bit를 받거나 의사랑 의원일 때만.
//     칸 셋이면 그 카드 다음에 '원장님별 1회 신환 환자' 카드(rx-once-doctor AC-2306.1). 원장님별 탭이 열릴 때 고른 처방을 읽는다(active)
//   원장님 차례(rx-once-doctor AC-2304.5): 비트 칸 원장님별 환자·매출 표 줄 차례를 1회 신환 두 카드에 준다(표가 없거나 한 분이면 [])
//   보고: 원장님 보고 문장 · 월간 보고서(wide를 받으면 늘, AC-9109.3). 인쇄([인쇄])에는 그 보고서 종이만 나온다
//     그 아래 주차별 주사치료 현황(inj-week AC-8402.1): injWeek를 받고 의사랑 의원이 아닐 때만. [묶음 고치기]는 처방 탭 묶음별 추세로 옮긴다.
//     injWeek.saved가 있으면 저장본 카드다(inj-save AC-8205.1). 살아 있는 카드와 저장본 카드가 바뀌면 카드 상태를 새로 시작한다(key)
// 매출·예약·전환·예약 카드를 주지 않으면(시험에서만) 그 패널도 없다(AC-9101.9). 탭 줄(StatsTabBar)은 통계 화면이 그린다.
// 비트 전용 빈 자리 상자(BitEmpty)의 [이 기간 불러오기]는 통계 화면이 BitLoadContext로 준다(이 틀은 모른다).
// 고른 기간(stats-period)이면 보고 칸에 [고른 기간 보고](저장된 숫자로 만든 글)를 넣고, 처방별 신환·재진 설명 끝에 기간 이름을 붙인다.
// 매출(stats-revenue): revenue를 받으면 매출 요약 카드(칸 둘, bit-total AC-6904.1)도 넣는다. 숫자는 revenueView(순수)가 통계 기간·처방 칸 묶음으로 센다.
// 매출 요약·매출 카드에 스위치가 없다(bit-total AC-6905.1): 두 카드 모두 그날 매출(dayRevenue) 셈 하나다
// 병원 정보(clinic-profile REQ-6606, design.md 8절): 여기서 useClinicProfile을 한 번 불러 칸마다 값으로 넘긴다 — 호칭은 보고 카드·보고 칸 제목과
// 매출 칸 [어떻게 세나요?] 글(AC-6606.3), 저장된 진료시간은 시간대별 접수(AC-6606.1), 휴진일은 휴일에 따라(AC-6606.2).
// 읽는 중·실패·줄 없음이면 호칭은 기본값 '원장님'이고 진료시간은 넘기지 않아(null) 지금처럼 그린다
// 의사랑 의원(uisarang-upload REQ-8812, design.md §10-3): 병원 정보를 읽었고 emr가 uisarang이면 uis다(읽는 중·실패는 비트 그대로).
//   비트 칸(bit)은 그리지 않고, 셀 수 없는 칸은 자리를 둔 채 셀 수 없음 안내(UisNoteSection)다. 환자 구성은 UisAgeSection, 처방 카드는 UisRxSection,
//   처방·나이대 줄은 useUisPeriods(지금 기간, revision)로 한 번 읽어 두 칸에 넘긴다. 진료 운영 윗줄은 요일별 · 시간대별 두 칸 한 줄

const REPORT_RX = 2
// 탭 줄 바로 아래 첫 카드의 위 여백 24px(휴대폰 20px). 패널마다 쌓는 줄에 둔다(stats-pc-ux 기본값 14, stats-tabs design.md §2)
const FIRST_GAP = '[&>:first-child]:mt-6 max-md:[&>:first-child]:mt-5'
// 카드들의 h2·옆 글(AC-4411.3). 환자 카드 옆 글은 기간에 따라 cardRangeText가 만든다. 매출 카드 옆 글은 매출 칸 설명 글이다(같은 제목 칸 규칙)
const SUMMARY = '환자 요약'
const REVENUE_SUMMARY = '매출 요약'
const REVENUE_SUMMARY_DESC = '총진료비 · 수납한 날 기준'
const PATIENTS = '환자'
const MONTH_ONCE = '1회 신환 환자' // RxMonthOnceSection 카드 제목과 같다(의사랑 자리)
const REVENUE = '매출'
const SUNAP = '예약·전환'
const CALENDAR = '예약' // 옆 글은 CalendarSection이 같은 제목 칸 규칙으로 카드 머리에 놓는다
const RX = '처방'
const RX_DESC = '만들어 둔 묶음마다 건수와 총환자 대비 · 같은 날 같은 환자는 1건'
const OPS = '진료 운영'
const OPS_DESC = '언제 붐비는지'
// 원장님별 탭 카드(stats-tabs AC-9103.1·9103.5)
const DOCTORS = '원장님별'
const DOCTORS_DESC = '원장님이 두 분 이상일 때 나눠 봐요 · 원장님은 접수할 때 정한 진료의'
const DOCTORS_SINGLE = '이 기간은 원장님이 한 분이라 나누어 볼 것이 없어요.'
// [묶음 고치기]가 고르는 처방 카드 안 탭(AC-9103.7)
const GROUP_TREND = '묶음별 추세'
// 요약 자리 카드 둘(stats-insights). 칸(AlertsSection·GoalSection) 제목과 같아 칸 머리 없이 카드 h2 하나다(parts.tsx 같은 제목 칸 규칙)
const ALERTS = '평소와 다른 것'
const GOAL = '이번 달 목표'
const REPORT_DESC = '비트 PC에서 불러온 숫자로 만든 보고 글 · 환자 이름은 쓰지 않아요'
const STACK = `flex flex-col gap-4 ${FIRST_GAP}`
// 이유 한 줄(시안 .why1: 위 12px · 15px/24px · 통계 진회색). 휴일에 따라 · 월간 보고서 · 평소와 다른 것과 같은 모양이다
const WHY = 'mt-3 text-st-15 leading-6 text-st-ink-2'
// 진료 운영 카드 윗줄(요일별 30% · 시간대별 70%, 시안 .s-row-ops). 칸은 min-w-0이라 줄어든다
const OPS_ROW = 'flex min-w-0 flex-col gap-6 min-[1200px]:flex-row min-[1200px]:gap-8'
// 의사랑 진료 운영 윗줄: 두 칸이 늘 한 줄로 같은 폭(PC 화면만)
const UIS_OPS_ROW = 'flex min-w-0 gap-8'
const UIS_OPS_CELL = 'flex-1'
const UIS_READING: UisPeriodsView = { state: 'reading' }
const NO_ORDER: readonly string[] = []

/** 매출 칸에 넘기는 값: 통계 매출 훅(useStatsRevenue)의 읽은 숫자·상태 + 마지막 끝난 날 + [다시 읽기](저장된 매출만) */
export type StatsRevenueShown = {
  state: 'reading' | 'ready' | 'read-failed'
  days: readonly SavedRevenueDay[]
  codes: readonly RevenueCodeTotal[]
  monthCodes: readonly RevenueMonthCode[]
  noDayCodes: boolean // 이 화면에서 읽은 답에 날 단위 처방 금액이 없었음(도우미 예전 판)
  lastDay: string // 마지막 끝난 날(어제, 오늘 진료 끝이면 오늘)
  onReread(): void
}

// 처방별 추세의 준비된 줄 건수 1·2위(묶음 이름·건수만)
function topRx(input: StatsInput, groups: readonly RxGroup[]): ReportRx[] {
  return treatmentRows(input, groups)
    .flatMap((row) => (row.kind === 'ready' ? [{ name: row.group.name, count: row.row.count }] : []))
    .sort((a, b) => b.count - a.count)
    .slice(0, REPORT_RX)
}

// 고른 기간 보고(AC-1707.1). 빠른 단추는 null(보고 칸이 지금과 같다)
function pickReport(input: StatsInput, groups: readonly RxGroup[]): PickReport | null {
  const { range } = input
  if (range.period !== null) return null
  return { label: range.label, text: pickReportText(range, summaryCells(input), topRx(input, groups)) }
}

type Props = {
  input: StatsInput
  saved: boolean // 저장된 숫자가 하나라도 있음
  split: RxSplitView | null // null = 비트 PC에서 불러온 자료가 없음
  report: ReportData | null
  hospitalName: string
  groups: StatsRxGroupsView // 처방별 추세 묶음 훅 값(통계 화면이 한 번 부른다)
  // 고른 탭(stats-tabs AC-9101.2). 이 탭의 패널만 보이고 나머지는 hidden이다
  tab: StatsTabId
  // 요약 칸 · 알림 줄 · 예약·전환 안내 · [묶음 고치기]가 부르는 탭 옮기기(AC-9107.2 · 9102.3 · 9103.7). 탭 고르기·제목 초점은 화면이 한다
  onJump(jump: TabJump): void
  // 이 기기에서 비트를 불러올 수 있음(연결 ready · 보는 중 아님 · 의사랑 아님). 처방 카드 안 탭 점(AC-9108.3)·보고 문장 지난 기간 글(AC-9104.2 (마))에 쓴다
  loadable: boolean
  revision?: number // 저장에 성공하거나 [다시 읽기]를 누를 때마다 는다. 처방 찾기 목록이 넓은 범위를 다시 읽는 때를 안다
  bit?: BitSectionsShown // 비트 전용 세 칸 보기. null = 이 기기에서 불러오지 않음, 'waiting' = 이 기간 답을 기다림. 주지 않으면 비트 칸·원장님별 탭이 없다
  revenue?: StatsRevenueShown // 매출 카드·매출 요약 카드. 주지 않으면 둘 다 없다
  sunap?: StatsSunapShown // 예약·전환 카드(마감한 날·수납일지 묶음 상태). 주지 않으면 없다. Block 전환 수는 bit 답에 있다
  calendar?: StatsCalendarShown // 예약 카드(최근 12달 예약 줄·설정, useStatsCalendar). 주지 않으면 없다
  wide?: WideDays // 넓은 하루 읽기(오늘 앞 12달, useWideDays). 주지 않으면 '평소와 다른 것'·'휴일에 따라'·'이번 달 목표'·'월간 보고서'가 없다
  goals?: StatsGoalsShown // 이번 달 목표·하루 매출(useStatsGoals). 내원·신환 하루 숫자는 wide에서 온다. 주지 않으면 '이번 달 목표'가 없다
  salesRevision?: number // revision + 비트 매출 읽기가 끝난 횟수. 월간 보고서가 고른 달 매출·목표를 다시 읽는 때다(AC-6108.5). 주지 않으면 revision
  // 다른 의원을 보는 중 저장 합계(admin-view AC-8025.1, viewSums). Block 전환·몇 번까지 받나는 값이 있으면 bit 대신 이것으로 그린다
  // (처방별 신환·재진은 통계 화면이 split으로 넘긴다). null 칸·주지 않음이면 지금과 같다
  sums?: ViewSums
  // 원장님별 진료 만든 줄(room-rx REQ-9905): lines = useDoctorLines 값, asked = 지금 보기를 센 줄(줄 번호 → 이름, 답이 없으면 null).
  // 주지 않으면 '원장님별 진료' 칸이 없다
  doctorLines?: { lines: DoctorLinesView; asked: DoctorLines | null }
  // 주차별 주사치료 현황(inj-week design.md §6): ask = useStatsWorker.injWeek, loads = 비트에서 불러온 횟수, loadedOn = 마지막 불러오기가 끝난 한국 날짜.
  // 통계 화면은 이 기기에서 비트로 불러온 뒤에 주고, 불러오기 전에는 저장본(saved, inj-save REQ-8205)을 준다. 주지 않으면 그 칸이 없다
  injWeek?: InjWeekCardInput
}

// 마지막 끝난 날: 통계 화면은 매출 값에 오늘 진료 끝을 반영한 날을 준다. 매출을 주지 않으면 어제다
const lastDayOf = (range: StatsRange, revenue: StatsRevenueShown | undefined) => revenue?.lastDay ?? addDays(todayOf(range), -1)

// 탭 패널 하나: 패널은 여백이 없고 안의 쌓는 줄이 탭 줄 아래 24px · 카드 사이 16px을 맡는다
function Panel({ id, tab, children }: { id: StatsTabId; tab: StatsTabId; children: ReactNode }) {
  return (
    <StatsTabPanel id={id} current={tab}>
      <div className={STACK}>{children}</div>
    </StatsTabPanel>
  )
}

type DoctorsProps = {
  bit: BitSectionsShown
  range: StatsRange
  hospitalName: string
  sunap: StatsSunapShown | undefined
  groups: readonly RxGroup[]
  catalog: ReturnType<typeof rxCatalog>
  doctorLines: Props['doctorLines']
  onEditGroups(): void
}

// 원장님별 카드 안(AC-9103.1·9103.5·9103.6): 기다림 = 비움 · 비트 답 없음 = 빈 자리 하나(칸마다 셋을 그리지 않는다) · 한 분 = 한 줄 · 아니면 칸 셋
function DoctorsBody({ bit, range, hospitalName, sunap, groups, catalog, doctorLines, onEditGroups }: DoctorsProps) {
  const state = doctorsTab(bit)
  if (state.kind === 'waiting') return null
  if (state.kind === 'note') return <BitEmpty title={state.note.title} text={state.note.text} load={state.note.load} />
  if (state.kind === 'single') return <p className={WHY}>{DOCTORS_SINGLE}</p>
  return (
    <>
      <DoctorsSection view={bit} range={range} hospitalName={hospitalName} />
      {sunap !== undefined && <SunapDoctors groups={sunap.groups} bit={bit} />}
      {doctorLines !== undefined && (
        <DoctorRxSection view={bit} groups={groups} catalog={catalog} lines={doctorLines.lines} asked={doctorLines.asked} rxId={CARD_IDS.rx} onEditGroups={onEditGroups} />
      )}
    </>
  )
}

export function StatsSections({ input, saved, split, report, hospitalName, groups, tab, onJump, loadable, revision = 0, bit, revenue, sunap, calendar, wide, goals, salesRevision = revision, sums, doctorLines, injWeek }: Props) {
  const pick = useMemo(() => pickReport(input, groups.groups), [input, groups.groups])
  const clinic = useClinicProfile()
  const honorific = clinic.profile.honorific
  const clinicHours = clinic.saved ? clinic.profile.hours : null
  const closedDates = clinic.profile.closedDates
  const uis = clinic.state === 'ready' && clinic.profile.emr === 'uisarang'
  // 비트 전용 칸 값: 의사랑 의원이면 주지 않은 것과 같다(칸·탭이 없다)
  const bitShown = uis ? undefined : bit
  // 원장님별 진료의 처방 이름·찾기 목록(room-rx AC-9905.14): 지금 화면 일 숫자의 처방 목록. 칸이 없으면 세지 않는다
  const rxShown = bitShown !== undefined && doctorLines !== undefined
  const catalog = useMemo(() => (rxShown ? rxCatalog(input.days, [], isSavableLine) : []), [rxShown, input.days])
  const periods = useUisPeriods(uis ? input.range.current : null, revision) ?? UIS_READING
  // 예약·전환의 '진료한 날': 마감한 날을 읽는 기간과 같은 기간의 저장된 날 숫자에서 센다
  const worked = useMemo(() => workedDays(input.days, sunapSpan(input.range)), [input.days, input.range])
  const name = input.range.period === null ? input.range.name : null
  // 매출 셈 입력: 매출이 읽는 중·읽기 실패면 그 상태, 아니면 통계 기간 + 처방 칸 묶음(묶음이 읽는 중·실패면 그 상태, design.md '화면 잇기')
  const revenueState = revenue?.state
  const revenueDays = revenue?.days
  const revenueCodes = revenue?.codes
  const revenueMonthCodes = revenue?.monthCodes
  const noDayCodes = revenue?.noDayCodes ?? false
  const lastDay = revenue?.lastDay
  const revenueIn = useMemo((): RevenueInput | 'reading' | 'read-failed' | null => {
    if (revenueState === undefined || revenueDays === undefined || revenueCodes === undefined || revenueMonthCodes === undefined || lastDay === undefined) return null
    if (revenueState !== 'ready') return revenueState
    return {
      range: input.range,
      lastDay,
      days: revenueDays,
      codes: revenueCodes,
      monthCodes: revenueMonthCodes,
      groups: groups.state === 'ready' ? groups.groups : groups.state,
      noDayCodes,
    }
  }, [input.range, revenueState, revenueDays, revenueCodes, revenueMonthCodes, lastDay, noDayCodes, groups.state, groups.groups])
  const summaryRevenue = useMemo(() => (revenueIn === null ? undefined : revenueCells(revenueIn)), [revenueIn])
  const tabs = useMemo(() => (revenueIn === null || typeof revenueIn === 'string' ? revenueIn : revenueTabs(revenueIn, honorific)), [revenueIn, honorific])
  // 알림·휴일·목표(stats-insights)는 오늘 기준이다. 예약 알림은 예약 칸이 읽은 수 세기 줄(읽는 중·실패면 없이 센다)
  const today = todayOf(input.range)
  const calRows = calendar?.rows
  const cal = calRows === undefined || typeof calRows === 'string' ? null : calRows
  // 처방 카드 안 비트 탭 점(AC-9108.3): 탭 줄 점과 같은 규칙. 비트 칸이 없으면(의사랑 · 주지 않음) 없다
  const dots = bitShown !== undefined && showDots(bitShown, loadable)
  // 보고 문장 빈 자리의 지난 기간 글(AC-9104.2 (마)): 이 기기에서 불러올 수 있고 지금 보는 기간을 불러오면 지난 기간 계획일 때
  const pastView = useMemo(() => loadable && planLoad(today, input.range, 'view').past, [loadable, today, input.range])
  const doctorsShown = uis || bitShown !== undefined
  // 원장님별 1회 신환(rx-once-doctor): 원장님 칸 차례 · 원장님별 탭 새 카드는 칸 셋일 때만
  const doctorOrder = useMemo(() => {
    if (bitShown === undefined) return NO_ORDER
    const state = bitState(bitShown)
    return state.kind === 'ready' && state.doctors.kind === 'table' ? state.doctors.rows.map((row) => row.label) : NO_ORDER
  }, [bitShown])
  const onceDoctors = !uis && bitShown !== undefined && doctorsTab(bitShown).kind === 'ready'
  const summary = <PeriodSummary input={input} saved={saved} uis={uis} onJump={onJump} />
  return (
    <div>
      <Panel id="summary" tab={tab}>
        {wide !== undefined && (
          <StatsCard id={CARD_IDS.summary} title={ALERTS}>
            <AlertsSection today={today} wide={wide} groups={groups.groups} cal={cal} onJump={onJump} />
          </StatsCard>
        )}
        {/* '평소와 다른 것'을 주지 않으면(시험에서만) 환자 요약이 탭 첫 카드 자리다 */}
        {wide === undefined ? <SectionAnchor id={CARD_IDS.summary}>{summary}</SectionAnchor> : summary}
        {summaryRevenue && <RevenueSummary cells={summaryRevenue} onJump={onJump} />}
        {wide !== undefined && goals !== undefined && (
          <StatsCard title={GOAL}>
            <GoalSection
              {...goals}
              days={wide.state === 'ready' ? wide.days : wide.state}
              onReread={() => {
                goals.onReread()
                wide.retry()
              }}
            />
          </StatsCard>
        )}
      </Panel>
      <Panel id="patients" tab={tab}>
        <StatsCard id={CARD_IDS.patients} title={PATIENTS} desc={cardRangeText(input.range, lastDayOf(input.range, revenue))}>
          <PatientTrendSection input={input} saved={saved} uis={uis} />
          {uis ? <UisNoteSection title="신환 재방문율" why={UIS_WHY.revisit} /> : <RevisitSection input={input} saved={saved} />}
          {uis ? (
            <UisAgeSection periods={periods} input={input} />
          ) : (
            bitShown !== undefined && <PatientMixSection view={bitShown} range={input.range} hospitalName={hospitalName} />
          )}
        </StatsCard>
        {uis ? (
          <StatsCard title={MONTH_ONCE}>
            <UisNote>{UIS_WHY.block}</UisNote>
          </StatsCard>
        ) : (
          <RxMonthOnceSection input={input} active={tab === 'patients'} order={doctorOrder} />
        )}
      </Panel>
      {revenue !== undefined && tabs !== null && (
        <Panel id="revenue" tab={tab}>
          <StatsCard id={CARD_IDS.revenue} title={REVENUE}>
            <RevenueSection
              tabs={tabs}
              noDayCodes={noDayCodes}
              onReread={revenue.onReread}
              bit={bitShown === undefined ? undefined : { view: bitShown, range: input.range }}
              groups={groups.groups}
              uis={uis}
            />
          </StatsCard>
        </Panel>
      )}
      {sunap !== undefined && (
        <Panel id="sunap" tab={tab}>
          <StatsCard id={CARD_IDS.sunap} title={SUNAP}>
            <SunapSection
              closed={sunap.closed}
              groups={sunap.groups}
              onReread={sunap.onReread}
              bit={bitShown ?? null}
              worked={worked}
              saved={sums?.sunap ?? undefined}
              uis={uis}
              onDoctors={doctorsShown ? () => onJump({ tab: 'doctors' }) : undefined}
            />
          </StatsCard>
        </Panel>
      )}
      {calendar !== undefined && (
        <Panel id="calendar" tab={tab}>
          <StatsCard id={CARD_IDS.calendar} title={CALENDAR}>
            <CalendarSection {...calendar} />
          </StatsCard>
        </Panel>
      )}
      <Panel id="rx" tab={tab}>
        <StatsCard id={CARD_IDS.rx} title={RX} desc={uis ? UIS_RX_DESC : RX_DESC}>
          {uis ? (
            <UisRxSection periods={periods} input={input} groups={groups} />
          ) : (
            <RxSection
              tabs={[
                { name: GROUP_TREND, panel: <TreatmentTrendSection input={input} saved={saved} groups={groups} revision={revision} /> },
                { name: '처방별 신환·재진', dot: dots, panel: <RxSplitSection view={split} hospitalName={hospitalName} saved={saved} name={name} /> },
                { name: '처방 골라 보기', panel: <RxPickerSection input={input} saved={saved} hospitalName={hospitalName} revision={revision} /> },
                ...(bitShown === undefined
                  ? []
                  : [{ name: '몇 번까지 받나', dot: dots, panel: <DropoffSection view={bitShown} groups={groups.groups} saved={sums?.dropoff ?? undefined} /> }]),
              ]}
            />
          )}
        </StatsCard>
      </Panel>
      <Panel id="ops" tab={tab}>
        <StatsCard id={CARD_IDS.ops} title={OPS} desc={OPS_DESC}>
          {uis ? (
            <div className={UIS_OPS_ROW}>
              <WeekdaySection days={input.days} range={input.range} saved={saved} className={UIS_OPS_CELL} />
              <UisNoteSection title="시간대별 접수" why={UIS_WHY.hours} className={UIS_OPS_CELL} />
            </div>
          ) : bitShown === undefined ? (
            <WeekdaySection days={input.days} range={input.range} saved={saved} />
          ) : (
            <div className={OPS_ROW}>
              <WeekdaySection days={input.days} range={input.range} saved={saved} className="min-[1200px]:basis-3/10" />
              <VisitHoursSection view={bitShown} range={input.range} className="min-[1200px]:basis-7/10" hours={clinicHours} />
            </div>
          )}
          {wide !== undefined && <HolidaySection today={today} wide={wide} closedDates={closedDates} />}
        </StatsCard>
      </Panel>
      {doctorsShown && (
        <Panel id="doctors" tab={tab}>
          {/* 의사랑 의원은 셀 수 없음 안내 하나(AC-9103.8, 옆 글 없음) */}
          <StatsCard id={CARD_IDS.doctors} title={DOCTORS} desc={uis ? undefined : DOCTORS_DESC}>
            {bitShown === undefined ? (
              <UisNoteSection title={DOCTORS} why={UIS_WHY.doctors} />
            ) : (
              <DoctorsBody
                bit={bitShown}
                range={input.range}
                hospitalName={hospitalName}
                sunap={sunap}
                groups={groups.groups}
                catalog={catalog}
                doctorLines={doctorLines}
                onEditGroups={() => onJump({ tab: 'rx', inner: GROUP_TREND })}
              />
            )}
          </StatsCard>
          {onceDoctors && <OnceDoctorsSection input={input} order={doctorOrder} active={tab === 'doctors'} />}
        </Panel>
      )}
      <Panel id="report" tab={tab}>
        {/* 고르기에 들어오고 나갈 때 다시 그린다: [고른 기간 보고]가 처음 눌리고, 나가면 [오늘 일일보고]다 */}
        <StatsCard id={CARD_IDS.report} title={reportTitle(honorific)} desc={uis ? UIS_REPORT_DESC : REPORT_DESC}>
          <ReportSection
            key={pick === null ? 'quick' : 'pick'}
            report={report}
            hospitalName={hospitalName}
            today={today}
            saved={saved}
            pick={pick}
            honorific={honorific}
            uis={uis}
            pastView={pastView}
          />
          {wide !== undefined && (
            <MonthlyReportSection
              today={today}
              hospitalName={hospitalName}
              wide={wide}
              groups={groups.groups}
              calendar={calendar}
              bit={bitShown}
              goal={goals?.goal}
              revision={salesRevision}
              uis={uis}
            />
          )}
          {!uis && injWeek !== undefined && (
            <InjWeekSection
              key={injWeek.saved === undefined ? 'live' : 'saved'}
              ask={injWeek.ask}
              loads={injWeek.loads}
              loadedOn={injWeek.loadedOn}
              hospitalName={hospitalName}
              groups={groups.groups}
              onEditGroups={() => onJump({ tab: 'rx', inner: GROUP_TREND })}
              saved={injWeek.saved}
            />
          )}
        </StatsCard>
      </Panel>
    </div>
  )
}

// 탭마다 기다리는 카드(AC-9101.8): 그 탭이 다 그려졌을 때의 카드 제목 · 옆 글. 요약은 넷을 늘 그린다
type WaitingCard = { title: string; desc?: string }
function waitingCards(tab: StatsTabId, range: StatsRange, lastDay: string): WaitingCard[] {
  switch (tab) {
    case 'summary':
      return [{ title: ALERTS }, { title: SUMMARY, desc: summaryDesc(range) }, { title: REVENUE_SUMMARY, desc: REVENUE_SUMMARY_DESC }, { title: GOAL }]
    case 'patients':
      // 환자 카드 바로 아래 1회 신환 환자 카드(rx-month-once AC-4307.1). 그 카드는 옆 글이 없다(설명은 고른 것에 따라 본문 첫 줄)
      return [{ title: PATIENTS, desc: cardRangeText(range, lastDay) }, { title: MONTH_ONCE }]
    case 'revenue':
      return [{ title: REVENUE }]
    case 'sunap':
      return [{ title: SUNAP }]
    case 'calendar':
      return [{ title: CALENDAR }]
    case 'rx':
      return [{ title: RX, desc: RX_DESC }]
    case 'ops':
      return [{ title: OPS, desc: OPS_DESC }]
    case 'doctors':
      return [{ title: DOCTORS, desc: DOCTORS_DESC }]
    case 'report':
      // 기다리는 자리는 병원 정보를 읽지 않는다(기본 호칭). 숫자가 오면 StatsSections가 호칭 제목으로 그린다
      return [{ title: reportTitle(), desc: REPORT_DESC }]
  }
}

// 읽는 동안 · 처방별 답을 기다리는 동안의 기다리는 자리(stats AC-514.1 → stats-tabs AC-9101.8): 탭 줄 바로 아래 고른 탭의 카드만, 카드마다 "불러오는 중" 한 줄.
// 탭 패널이 아니고(진짜 패널은 숨은 채 있다) 카드 id도 없다. 카드 안 작은 칸 이름은 그리지 않는다
export function StatsWaiting({ tab, range, lastDay }: { tab: StatsTabId; range: StatsRange; lastDay: string }) {
  return (
    <div className={STACK}>
      {waitingCards(tab, range, lastDay).map((card) => (
        <StatsCard key={card.title} title={card.title} desc={card.desc}>
          <WaitingLine />
        </StatsCard>
      ))}
    </div>
  )
}

function WaitingLine() {
  return (
    <p className="mt-3 flex items-center gap-1.5 text-body text-muted">
      <Icon name="clock" size={14} className="shrink-0" />
      불러오는 중
    </p>
  )
}
