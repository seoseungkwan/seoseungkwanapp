'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { useClinicProfile } from '@/components/clinic/useClinicProfile'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { ShortNotice, useShortNotice } from '@/components/library/ShortNotice'
import { useDesk } from '@/components/shell/role'
import { useReadOnly, useViewing, WriteOnly } from '@/components/shell/viewing'
import { ds } from '@/components/ui/classes'
import { useUisPull } from '@/components/uispull/PullContext'
import { heldText } from '@/components/uispull/pick'
import { ManualUpload, usePullUi } from '@/components/uispull/usePullUi'
import { CountUp } from '@/components/ui/CountUp'
import { Accent, PageHeadline } from '@/components/ui/PageHeadline'
import { addDays, addMonths, compareYmd, monthOf, todayInKorea } from '@/lib/analytics/dates'
import type { BoardTotals } from '@/lib/analytics/board'
import { NO_STAY_CODES, type StayCodes } from '@/lib/analytics/board/stays'
import { uisCapsOf } from '@/lib/analytics/uisCaps'
import { onSnapshotsSaved } from '@/lib/snapshot/savedSignal'
import { addDoctorLine, readDoctorLines, removeDoctorLine } from '@/lib/storage/doctorLines'
import { readInjGroupChoice } from '@/lib/storage/injGroup'
import { saveInjWeeks } from '@/lib/storage/injWeeks'
import { createRevenueStore } from '@/lib/storage/revenue'
import { readRxPicks } from '@/lib/storage/rxPicks'
import { addStayCode, readStayCodes, removeStayCode } from '@/lib/storage/stayCodes'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { DateRange } from '@/types/dates'
import type { ErrorCode } from '@/types/errors'
import type { InjWeekCardInput, InjWeekSavedView } from '@/types/injWeek'
import type { PickSet } from '@/types/monthOnce'
import type { DayPayload } from '@/types/payload'
import type { BitSectionsView, DoctorLines, RxSplitView, StatsChecks, StatsLoaded } from '@/types/stats'
import type { BoardCtx, BoardViewId, GroupPicks } from '@/types/statsBoard'
import { collectAll, type BoardData, type BoardSources } from './board/collect'
import { DaysContext, type DaysView } from './board/days/context'
import type { SummarySlice } from './board/collect/summary'
import { actualSkip, doctorNames, useDocSkip, withPaperNames } from './board/doctorSkip'
import { setExportSource } from './board/export/download'
import { GroupEditCard } from './board/GroupEditCard'
import { graphGrain } from './board/grain'
import { useGroupPick } from './board/groupPick'
import { cardModel } from './board/models'
import { PeriodHead } from './board/PeriodHead'
import { PeriodLine } from './board/PeriodLine'
import { boardPeriod, periodChoices, savedDaysRange, savedSales, statsChoiceOf, type PeriodPick } from './board/periods'
import { DEEP_BIT_COUNT, DEEP_TAB } from './board/registry'
import { codeNamesOf, makeRenderCard, renderValue } from './board/renderCard'
import { ReportTab, useReport, type ReportControl } from './board/report/ReportTab'
import { spanOf, type OwnSources } from './board/sources'
import { boardItems, StatsBoard } from './board/StatsBoard'
import { StayCodesContext } from './board/stay/context'
import { useStayCodes, type StayCodeStore } from './board/stay/useStayCodes'
import { closedDay, lackOf, tooFar, useBaseAnswers, withBase, workedDays } from './board/useBaseBoard'
import { boardWithAppts, readExportSources, reportSources, useBoardSources, withYtd } from './board/useBoardSources'
import { UisLacksBox } from './board/UisLacksBox'
import { openDays, setMany, START_VIEW, viewNotes, viewPlan, type SpanClock, type ViewPick } from './board/viewPick'
import { yearAgoOf } from './board/yearAgo'
import { AgainPane } from './deep/again/AgainPane'
import { CoursePane } from './deep/course/CoursePane'
import { useCourse } from './deep/course/useCourse'
import { useDeepAgain } from './deep/again/useDeepAgain'
import { DailyPane } from './deep/daily/DailyPane'
import { useDeepDaily } from './deep/daily/useDeepDaily'
import { DeepTab, type DeepSide } from './deep/DeepTab'
import { useFreshYear } from './deep/year/useFreshYear'
import { YearPane } from './deep/year/YearPane'
import { RxPane } from './deep/rx/RxPane'
import { useDeepRx } from './deep/rx/useDeepRx'
import { TreatedPane } from './deep/treated/TreatedPane'
import { useDeepTreated } from './deep/treated/useDeepTreated'
import { useDeepWho } from './deep/who/useDeepWho'
import { WhoPane } from './deep/who/WhoPane'
import { useBitCheck } from './deep/useBitCheck'
import { useDeepDays } from './deep/useDeepDays'
import { doneText, leadRange, mendLead, partSave, planLoad, progressText, revenueProgressText, stoppedText, type LoadPlan, type LoadSpan } from './loadPlan'
import { LoadControls, LoadHints, WorkingLine } from './LoadControls'
import { lastDayOf } from './periodPick'
import { pickSetOf } from './pickSet'
import { InjWeekSection } from './report/InjWeekSection'
import { collectInjPages, otherInjGroups, saveInjGroup, saveRowsOf, TAB_SAVE_MONTHS } from './report/injWeekSaved'
import { pickReport } from './reportPick'
import { BitEmpty } from './sections/BitEmpty'
import { longDate, StatsCard } from './sections/parts'
import { ReportSection, reportTitle, type ReportData } from './sections/ReportSection'
import { useDoctorLines, type DoctorLineStore } from './sections/useDoctorLines'
import { checkText, checkTitle, savedMain, savedRest, snapBoxText, staleRest, type SnapshotNoteKind, type SnapshotWho } from './snapshot/viewTexts'
import { readFiles, type FileFailure, type FileIncomplete, type StatsJob } from './SourcePicker'
import { stampOf, uisMergeItem, uisStoreItem } from './tabs/statsTabs'
import { UisAgeSection } from './uisarang/UisAgeSection'
import { UisRxSection } from './uisarang/UisRxSection'
import { UIS_EMPTY_BODY, UIS_EMPTY_TITLE, UIS_REPORT_DESC } from './uisarang/texts'
import { useUisPeriods, type UisPeriodsView } from './uisarang/useUisPeriods'
import { UisMergeBox } from './uismerge/UisMergeBox'
import { boardCovers, copyText, NO_COVERAGE, uisBoardOf, uisRevenueShown, uisSavedNumbers, useUisMerge, type UisMergeAsk, type UisMergedNumbers } from './uismerge/useUisMerge'
import { UisSpanNote } from './UisSpanNote'
import { useStatsCalendar } from './useStatsCalendar'
import { useStatsData, type SavedLatest, type SaveInput } from './useStatsData'
import { goalDayOf, useStatsGoals } from './useStatsGoals'
import { useUisSpan } from './useUisSpan'
import { useStatsRevenue, type RevenueFailure } from './useStatsRevenue'
import { FOR_LOAD_LIMIT_MS, useStatsRxGroups, type StatsRxGroupsView } from './useStatsRxGroups'
import { useStatsSunap } from './useStatsSunap'
import { useInjGroupPick } from './useInjGroupPick'
import { useSavedInjWeek } from './useSavedInjWeek'
import { useSavedSnapshot, type SavedSnapshotState } from './useSavedSnapshot'
import { errorCodeOf, useStatsWorker } from './useStatsWorker'
import { useWideDays } from './useWideDays'
import { useYearAgoDays, withYearAgo, withYearAgoDays } from './useYearAgoDays'
import { periodVisits, rangeOf, type StatsInput, type StatsRange } from './view'

// 통계 화면 (stats REQ-514 → stats-board REQ-10025, design.md §4, 시안 docs/mockups/stats-board). 숫자·처방 이름은 React 상태와 Worker 메모리에만 둔다(AC-514.9).
// 위에서부터: 제목(오른쪽 칸 PeriodHead: 기간 글 · 비교 글 · 비트 PC면 주 단추 [이 기간 불러오기]) → 거르기 카드 하나(ui-mockb AC-17205.1) = 왼쪽 기간 칸(PeriodLine: 보는 기간 고르기 · 비교 글 · 자료 칩) · 오른쪽 불러오기 칸(LoadControls: 오늘 진료 끝 · [이 기간 불러오기] · [더 불러오기] 판 ·
// 파일, 비트 의원이고 보는 중이 아닐 때만) → 읽는 중 줄 · 상자 · 오류 카드 → 저장본 상자 · 확인 필요 경고 → 새 탭 틀(StatsBoard: 일곱 탭 + 보고).
// 카드는 renderCard(registry 항목 + 모으기 결과 BoardData + MODELS → BoardCard)로 그린다. 화면 자료는 useBoardSources가 지금 훅들(useStatsData ·
// useStatsRevenue · useStatsCalendar · useStatsGoals · useStatsSunap · useWideDays · useSavedSnapshot · useStatsRxGroups · useClinicProfile)과
// 새 표 넷 · Worker board 합계로 모은다. 보고 고르기(useReport)는 여기서 한 번 부른다(탭 줄 '보고 {n}' · 카드 보고에 넣기 · 보고 탭이 같이 쓴다).
// 불러오기 길은 지금 그대로다(stats-load-range 나눠 읽기 · 매출 이어 읽기 · 주사치료 현황 저장 · 처방별/세 칸 묻기). 고른 기간(PeriodPick)은
// 지금 불러오기 기간(StatsChoice, statsChoiceOf)과 저장본 열쇠(wantOf — 올해 누적은 ytd)로 바꿔 쓴다.
// 관리자 보는 중이거나 우리 병원 원장이 비트를 불러올 수 없는 곳(휴대폰·다른 PC)에서 열면(비트 의원, 이 창에서 안 불러옴) 그 병원 비트 PC가 저장한
// 통째 저장본(stats-snapshot · stats-board REQ-10006)을 읽어 같은 카드를 그린다. 상자 글은 누가 보나(관리자 / 내 병원)에 맞춘다(AC-10006.2).
// 의사랑 의원은 비트 칸 카드가 '의사랑 의원은 셀 수 없어요'(모델이 정함)이고, 올리기 칸은 기간 줄 아래 · 의사랑 엑셀 칸은 환자 탭 첫 묶음 앞(lead)이다(AC-10025.3).
// 원장님 체크 칸(stats-board REQ-10044, design.md §28 화면 잇기): 보는 기간 원장님 이름(doctorNames)으로 useDocSkip을 한 번 들고, 탭 틀(StatsBoard docs — 체크 줄 ·
// 카드 ctx) · 주차별 치료 현황 종이(체크 줄이 보일 때 — 이름 둘 이상 — 만 skip)에 같은 뺀 목록을 준다. 보고 탭이면 이름에 종이 원장님을 더하고(REQ-10054),
// 보고 칸(ReportPane — 미리 보기 ctx · 머리 꼬리표 · 인쇄 · [HTML로 받기])에는 뺀 목록 ∩ 보는 기간 이름(actualSkip — 모두면 빈 목록, AC-10054.5)을 준다
// 원장님 탭 묶음 고르기(stats-board REQ-10053, design.md §33 '잇기'): useGroupPick을 한 번 들고 같은 고른 묶음 · 바꾸기를 탭 틀(StatsBoard groupPick — 카드 ctx ·
// 카드 안 `묶음 고르기`)에, 같은 고른 묶음을 보고 칸(ReportPane → ReportTab picks — 미리 보기 ctx · [HTML로 받기])에 준다. 보는 중에도 고른다(이 브라우저 기억뿐)

// 보고 탭 '원장님 보고 문장' 카드 설명(stats-restore AC-17703.1, 시안 ③). 의사랑 의원은 옛 카드 설명(저장된 숫자로 만든 글) 그대로다
const REPORT_DESC = '비트 PC에서 불러온 숫자로 만든 보고 글'
const FILE_NOTE = '파일 자료는 처방이 없는 접수와 같은 날 다시 접수한 건이 빠져 비트 PC 숫자보다 적을 수 있어요.' // 사용자가 승인한 문장(AC-514.7)
const NOT_SAVED = '일부 기록을 확인하지 못해 저장하지 않았어요'
// 첫 30일의 앞뒤(석 달)만 읽는 것은 보통 몇 초다. 이만큼 답이 없으면 기다리지 않고 나머지를 저장한다(stats-deep-again AC-21510.3)
const LEAD_LIMIT_MS = 180_000

const NO_DAYS: readonly DayPayload[] = []
const NO_MONTHS: Partial<Record<string, BoardTotals>> = {}
const NO_PAPER_DOCS: readonly string[] = []
// 주차별 치료 현황 1장 맨 위 돈 세 칸 = 매출 탭(stats-board AC-10056.5): 매출 탭과 같은 저장소 읽기(다른 의원을 보는 중이면 보기 열쇠로 그 의원 줄)
const loadInjSales = (span: DateRange) => createRevenueStore(supabaseBrowser()).loadDays(span)
const UIS_READING: UisPeriodsView = { state: 'reading' }

// 불러오기에 실을 고른 처방 묶음(rx-month-once AC-4303.1). 거절하지 않고 묶음 다시 읽기(forLoad)와 같은 한도(5초) 안에 늘 풀린다
const sameDays = (a: DateRange, b: DateRange) => a.from === b.from && a.to === b.to
// 같은 고르기로 읽은 날들인지(보는 쪽 · 비교 쪽 · 작년). 새 기간을 읽는 동안 날 숫자는 앞 고르기 그대로라 다르다
const sameRead = (a: StatsRange, b: StatsRange) =>
  sameDays(a.current, b.current) && sameDays(a.previous, b.previous) && (a.lastYear === null ? b.lastYear === null : b.lastYear !== null && sameDays(a.lastYear, b.lastYear))

function picksForLoad(): Promise<PickSet | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), FOR_LOAD_LIMIT_MS)
    void (async () => {
      let set: PickSet | null = null
      try {
        set = pickSetOf(await readRxPicks())
      } catch {
        // 읽기 실패는 null이다. 내용은 옮기지 않는다
      }
      clearTimeout(timer)
      resolve(set)
    })()
  })
}

const CLOCK = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const clockOf = (date: Date) => CLOCK.format(date)

// 안내 줄이 세는 '이 탭 카드 가운데 빈 카드'(stats-compare AC-12604.3)를 볼 때 거르기: 모든 원장님 · 모든 처방
const ALL_CARDS: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }

// 처방별 표는 불러온 끝(오늘)을 넘겨 묻지 않는다(AC-509.4)
function splitSpan(range: StatsRange): DateRange {
  const { from, to } = range.current
  return { from, to: compareYmd(to, range.load.to) > 0 ? range.load.to : to }
}

// 처방별 답 · 비트 세 칸 답. 어느 불러오기의 어느 기간 답인지 함께 둔다(앞 기간 숫자를 지금 숫자처럼 쓰지 않으려고)
type SplitAnswer = DateRange & { loads: number; view: RxSplitView | null; error: ErrorCode | null }
const DOCTOR_LINE_STORE: DoctorLineStore = { read: () => readDoctorLines(), add: (line) => addDoctorLine(line), remove: (id) => removeDoctorLine(id) }
const STAY_STORE: StayCodeStore = { read: () => readStayCodes(), add: (kind, code) => addStayCode(kind, code), remove: (code) => removeStayCode(code) }
type BitAnswer = DateRange & { loads: number; prevFrom: string; prevTo: string; lines: DoctorLines; view: BitSectionsView | null; error: ErrorCode | null }

// 의사랑 자료를 통계 Worker에 넣을 때 기본으로 넣는 달 수(최근 12달과 이번 달). 더 옛 기간을 보면 그만큼 넓혀 다시 넣는다
const STORE_MONTHS = 13

// 저장하지 않은 불러오기의 안내(비트는 확인 건수, 파일은 건수)
type Incomplete = { kind: 'bit'; checks: StatsChecks; past: boolean } | ({ kind: 'file' } & FileIncomplete)

function incompleteLine(note: Incomplete): string {
  if (note.kind === 'bit') {
    const { noChart, duplicate, noFirst } = note.checks
    const items = [
      noChart > 0 && `차트번호 없는 내원 ${noChart}건`,
      duplicate > 0 && `중복 내원 ${duplicate}건`,
      noFirst > 0 && `첫 내원을 못 찾은 환자 ${noFirst}명`,
    ].filter(Boolean)
    return `${items.join(' · ')}이 있어요. 비트에서 이 기록을 고친 뒤 다시 불러와 주세요.`
  }
  const items = [note.failedFiles > 0 && `읽지 못한 파일 ${note.failedFiles}건`, note.skippedRows > 0 && `확인하지 못한 줄 ${note.skippedRows}건`].filter(Boolean)
  return `${items.join(' · ')}이 있어요. 파일을 확인한 뒤 다시 넣어 주세요.`
}

function IncompleteCard({ note, latest }: { note: Incomplete; latest: SavedLatest }) {
  const fresh = note.kind === 'bit' && (note.past ? '처방별 신환·재진은 방금 불러온 숫자예요.' : '처방별 신환·재진과 보고 문장은 방금 불러온 숫자예요.')
  const parts = [latest && `아래 그래프는 전에 저장한 숫자(${stampOf(latest.at)} 저장)예요.`, fresh].filter(Boolean)
  return (
    <div role="status" className="mt-4 flex items-start gap-2 rounded-control bg-warning-soft px-4 py-3">
      <Icon name="stop" className="mt-0.5 shrink-0 text-warning" />
      <div className="min-w-0">
        <p className="text-body font-semibold text-warning">{NOT_SAVED}</p>
        <p className="mt-0.5 text-body text-ink-2">{incompleteLine(note)}</p>
        {parts.length > 0 && <p className="mt-1 text-body text-ink-2">{parts.join(' ')}</p>}
      </div>
    </div>
  )
}

// 끝난·멈춘 나눠 읽기(stats-load-range AC-3303.5·AC-3303.6). 화면 상태에만 두고 기억하지 않는다
// 거르기 카드(시안 B .filters, ui-mockb AC-17205.1): 테두리 카드 · 안쪽 16px 22px
const FILTER_CARD = 'mt-1 rounded-card border border-line bg-surface px-5.5 py-4'
// 거르기 카드 두 칸(시안 .filters minmax(540px,1.3fr) / minmax(390px,1fr), 사이 24px)은 카드 폭 540 + 390 + 24 + 안쪽 22·22 + 테두리 1·1 = 1000px이 들어야 한다.
// 본문 폭은 창(세로 막대 17px을 뺀 폭)의 89%(앱 틀 min(89%, 1540px)) → 창 1141px부터 두 칸이 든다. 경계는 통계 화면 경계 넷(classes.test AC-4412.4) 가운데 그보다 넓은 것 중 가장 좁은 1200px — 그보다 좁은 PC 창은 한 칸으로 쌓고 불러오기 칸은 왼쪽 선 대신 위 선이다
// (body overflow-x: clip이라 넘친 오른쪽 칸은 잘려 누를 수 없게 된다). 폰 모양이 아니라 이 카드가 드는 폭 하나로 정한 경계다
const FILTER_GRID = 'grid grid-cols-1 gap-4 min-[1200px]:grid-cols-[minmax(540px,1.3fr)_minmax(390px,1fr)] min-[1200px]:gap-6'
const LOAD_COLUMN =
  'grid min-w-0 content-start gap-1.75 border-t border-line pt-4 min-[1200px]:border-t-0 min-[1200px]:border-l min-[1200px]:pt-0 min-[1200px]:pl-6'

type LoadRun = { plan: LoadPlan; done: number; savedTo: string; closeToday: boolean; stop: string | null }

function LoadRunBox({ run, busy, onResume }: { run: LoadRun; busy: boolean; onResume(): void }) {
  const [title, line] = run.stop === null ? doneText(run.plan, run.savedTo) : stoppedText(run.plan, run.done, run.stop)
  return (
    <div role="status" className="mt-3 text-body">
      <p className="font-semibold text-ink">{title}</p>
      <p className="mt-0.5 text-small text-ink-2">{line}</p>
      {run.stop !== null && (
        <button type="button" aria-disabled={busy || undefined} className={`mt-2 ${ds.button.secondary}`} onClick={busy ? undefined : onResume}>
          이어서 불러오기
        </button>
      )}
    </div>
  )
}

// 매출만 실패 상자(stats-revenue AC-4108.5)
const REVENUE_FAILED = '매출은 읽지 못했어요'
const REVENUE_RETRY = '매출만 다시 읽기'

function revenueFailLine({ code, savedTo }: RevenueFailure): string {
  const before = savedTo === null ? '매출은 아직 저장된 숫자가 없어요.' : `매출 칸은 전에 저장한 숫자(${longDate(savedTo)}까지)예요.`
  return `환자·처방은 방금 저장했어요. ${before} (오류 번호 ${code})`
}

function RevenueFailBox({ failure, busy, onRetry }: { failure: RevenueFailure; busy: boolean; onRetry(): void }) {
  return (
    <div role="status" className="mt-4 flex items-start gap-2 rounded-control bg-warning-soft px-4 py-3">
      <Icon name="stop" className="mt-0.5 shrink-0 text-warning" />
      <div className="min-w-0">
        <p className="text-body font-semibold text-warning">{REVENUE_FAILED}</p>
        <p className="mt-0.5 text-body text-ink-2">{revenueFailLine(failure)}</p>
        <button type="button" aria-disabled={busy || undefined} className={`mt-2 ${ds.button.secondary}`} onClick={busy ? undefined : onRetry}>
          {REVENUE_RETRY}
        </button>
      </div>
    </div>
  )
}

// 오류 카드 + 카드 밖 단추(ErrorCard 규칙). 저장 실패·읽기 실패가 같이 쓴다
function ErrorWithAction({ code, action, note }: { code: ErrorCode; action: ReactNode; note?: string }) {
  return (
    <div className="mt-4">
      <ErrorCard code={code} />
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        {action}
        {note && <span className="text-small text-ink-2">{note}</span>}
      </div>
    </div>
  )
}

// 저장본 상자 갈래(AC-10006.2): 저장본이 켜졌고 다 읽었는데 고른 열쇠 줄이 없거나(없음 · 직접 · 옛 달) 읽기 실패면 그 갈래. 꺼짐 · 읽는 중 · 있음이면 null
function snapNoteOf(snap: SavedSnapshotState): SnapshotNoteKind | null {
  if (snap.kind === 'fail') return 'fail'
  if (snap.kind !== 'done') return null
  return snap.key.kind === 'ready' ? null : snap.key.kind
}

// 확인 필요 경고(AC-4204.5 · AC-10006.2): 저장본에 확인할 기록이 있으면 탭 틀 위
function SnapshotChecks({ who, checks }: { who: SnapshotWho; checks: StatsChecks }) {
  const text = checkText(who, checks)
  if (text === null) return null
  return (
    <div role="status" className="mt-4 flex items-start gap-2 rounded-control bg-warning-soft px-4 py-3">
      <Icon name="stop" className="mt-0.5 shrink-0 text-warning" />
      <div className="min-w-0">
        <p className="text-body font-semibold text-warning">{checkTitle(who)}</p>
        <p className="mt-0.5 text-body text-ink-2">{text}</p>
      </div>
    </div>
  )
}

// 의사랑 엑셀 칸(uisarang-upload REQ-8812 · stats-board AC-10025.3): 나이대 · 묶음별 처방량을 환자 탭 첫 묶음 앞에 그대로 둔다
function UisLead({ periods, input, groups }: { periods: UisPeriodsView; input: NonNullable<ReturnType<typeof useStatsData>['input']>; groups: StatsRxGroupsView }) {
  return (
    <section aria-label="의사랑 엑셀" className="rounded-st bg-surface px-6 py-5 shadow-st-card">
      <UisAgeSection periods={periods} input={input} />
      <UisRxSection periods={periods} input={input} groups={groups} />
    </section>
  )
}

// 보고 탭(AC-10021.6 · AC-10028.3): 보고 기간(이번 달 · 지난달 · 직접 · 다른 달)의 자료로 미리 보기 카드를 그린다. 보는 기간과 같으면 화면 자료 그대로,
// 다르면 합계는 이 기기 Worker(불러왔으면, 그 기간 + 견줄 기간 예약을 함께 실음 — AC-10027.9) 또는 저장본 m 열쇠 board, 매출은 그 기간 저장된 매출이다.
// 불러왔어도 Worker 답이 null이면(불러온 범위 밖) 저장본 m 열쇠 board로 돌아간다(AC-10027.3). 보는 기간에만 맞는 비트 칸은 비운다(reportSources).
// 그린 보고 기간 자료는 onSources로 화면에 알린다(받는 HTML 기간, AC-10027.2)
type ReportPaneProps = {
  report: ReportControl
  main: BoardSources
  ytd: SummarySlice['ytd']
  savedAt: string | null
  months: Partial<Record<string, BoardTotals>>
  loads: number
  board: ReturnType<typeof useStatsWorker>['board'] | null
  helperVersion: string | null
  groups: StatsRxGroupsView
  clinicName: string
  customOk: boolean
  readOnly: boolean
  onToast: (text: string) => void
  onSources?: (sources: BoardSources | null) => void
  /** 원장님 체크 칸에서 뺀 원장님 가운데 보는 기간 이름(미리 보기 · 꼬리표 · 인쇄 · [HTML로 받기], AC-10044.6 · AC-10044.7 · AC-10054.5) */
  skip: readonly string[]
  /** 원장님 탭 묶음 고르기에서 고른 묶음(미리 보기 · [HTML로 받기], AC-10053.13 · AC-10053.14) */
  picks: GroupPicks
  /** 이 창 의사랑 합친 숫자(의사랑 의원이 합쳤을 때만, 아니면 null — uis-merge AC-11110.9) */
  uisNumbers: UisMergedNumbers | null
}

function ReportPane({ report, main, ytd, savedAt, months, loads, board, helperVersion, groups, clinicName, customOk, readOnly, onToast, onSources, skip, picks, uisNumbers }: ReportPaneProps) {
  const today = main.period.today
  const { per, custom, month: pickedMonth } = report.state
  // 다른 달(AC-10028.2)은 저장본 달 열쇠 m{YYYY-MM}(boardPeriod · statsChoiceOf가 그 달 일별로 안다)
  const pickKey =
    per === 'custom' && custom !== null
      ? `custom|${custom.from}|${custom.to}`
      : per === 'month' && pickedMonth !== null
        ? `month|${pickedMonth}`
        : per === 'last'
          ? 'last'
          : 'this'
  const pick = useMemo((): PeriodPick => {
    const [key, from, to] = pickKey.split('|')
    if (key === 'custom') return { key: 'custom', from: from!, to: to! }
    if (key === 'month') return { key: `m${from!}` as const }
    return { key: key === 'last' ? 'last' : 'this' }
  }, [pickKey])
  // 다른 달 고르기에서 고를 수 있는 달 = 저장본 board가 있는 달(AC-10028.1)
  const savedMonths = useMemo(() => Object.keys(months).filter((key) => months[key] !== undefined), [months])
  const period = useMemo(() => boardPeriod(pick, { today, savedAt }), [pick, today, savedAt])
  const range = useMemo(() => rangeOf(today, statsChoiceOf(pick, today), false), [pick, today])
  const lastDay = addDays(today, -1)
  const revenue = useStatsRevenue({ range, today, lastDay, call: null, helperVersion })
  // 보고 기간이 보는 기간과 다른 달이면 그 달의 작년 같은 날들 저장된 숫자도 읽어 보고 자료에 더한다(rx-pick-yoy AC-17603.4 — 미리 보기 · 인쇄 · [HTML로 받기])
  const ownYear = sameDays(main.period.range, period.range) ? null : yearAgoOf(period)
  const yearAgo = useYearAgoDays(ownYear, loads)
  // 보고 기간 목표(goal-done-month AC-17801.4): 판 목표 · 오늘 목표 어느 날과도 다를 때만(판은 이번 달 · 보고는 지난달) 따로 읽는다
  const goalDay = goalDayOf(period.range, today)
  const goalKnown = main.goals === null || main.goals.today === goalDay || main.goalsNow?.today === goalDay
  const ownGoals = useStatsGoals(goalKnown ? null : goalDay, loads)
  const month = period.range.from.slice(0, 7)
  const ask = `${loads}|${period.range.from}|${period.range.to}|${period.prev?.from ?? ''}|${period.prev?.to ?? ''}`
  const [asked, setAsked] = useState<{ ask: string; totals: BoardTotals | null } | null>(null)
  useEffect(() => {
    if (loads === 0 || board === null) return
    let alive = true
    boardWithAppts(board, { from: period.range.from, to: period.range.to, previous: period.prev, today }).then(
      (totals) => alive && setAsked({ ask, totals }),
      () => alive && setAsked({ ask, totals: null }),
    )
    return () => {
      alive = false
    }
  }, [ask, loads, board, period, today])
  const savedMonth = pick.key === 'custom' ? null : (months[month] ?? null)
  const totals = loads > 0 ? (asked?.ask === ask ? (asked.totals ?? savedMonth) : null) : savedMonth
  // 합친 의사랑 자료(uis-merge AC-11110.9 · design.md §5-2): 이 보고 기간을 Worker가 따로 답했고(합친 범위가 그 기간을 덮음) 합친 숫자가 있을 때만
  // 위 탭과 같은 caps · 처방 금액 입력(uisRevenueShown — c4 두 번 더하기 막기)을 쓴다. 아니면 null — 지금 의사랑 글 그대로(AC-11110.7)
  const workerAnswered = loads > 0 && asked?.ask === ask && asked.totals !== null
  const uisOwn = useMemo(
    () => (workerAnswered ? uisBoardOf(uisNumbers, { loads, period, lastDay }) : null),
    [workerAnswered, uisNumbers, loads, period, lastDay],
  )
  const { state: revenueState, days: revenueDays, codes, monthCodes, noDayCodes } = revenue
  // 보고 기간 자료는 바뀐 값이 있을 때만 다시 모은다(같은 기간이면 화면 자료 그대로)
  const sources = useMemo(() => {
    const saved = { state: revenueState, days: revenueDays, codes, monthCodes, noDayCodes }
    const shown = uisOwn === null || uisNumbers === null ? saved : uisRevenueShown(saved, uisNumbers, { view: period.range, lastDay })
    const revenueIn =
      revenueState === 'ready'
        ? { range, lastDay, days: shown.days, codes: shown.codes, monthCodes: shown.monthCodes, groups: groups.state === 'ready' ? groups.groups : groups.state, noDayCodes: shown.noDayCodes }
        : null
    // 불러오기 전(AC-10040.1): 보고 바탕에 받은 12달 board 줄 · 그 달 합계를 넣는다. 보고 기간이 보는 기간과 같으면 reportSources가 바탕을 그대로 돌려준다
    const plain = loads === 0 ? { ...main, months, totals: main.totals ?? savedMonth } : main
    const base = yearAgo.length === 0 ? plain : { ...plain, days: withYearAgoDays(plain.days, yearAgo) }
    return reportSources(base, period, { totals, revenue: revenueIn, uis: uisOwn, ...(ownGoals === null ? {} : { goals: ownGoals }) })
  }, [main, loads, months, savedMonth, period, totals, revenueState, range, lastDay, revenueDays, codes, monthCodes, groups, noDayCodes, uisOwn, uisNumbers, yearAgo, ownGoals])
  const data = useMemo(() => withYtd(collectAll(sources), ytd), [sources, ytd])
  useEffect(() => {
    onSources?.(sources)
  }, [onSources, sources])
  useEffect(() => () => onSources?.(null), [onSources])
  const renderCard = useMemo(() => makeRenderCard({ data, items: report.state.items, readOnly: true, onToast }), [data, report.state.items, onToast])
  return <ReportTab report={report} clinicName={clinicName} period={period} renderCard={renderCard} customOk={customOk} readOnly={readOnly} savedMonths={savedMonths} skip={skip} picks={picks} />
}

export function StatsScreen({ hospitalName: myName, today }: { hospitalName: string; today: string }) {
  // 다른 의원을 보는 중(admin-view AC-8008.1)이면 이름은 보는 의원 이름이다
  const viewing = useViewing()
  const hospitalName = viewing?.name ?? myName
  const who: SnapshotWho = viewing !== null ? 'admin' : 'clinic'
  // 의사랑 의원(병원 정보를 읽었고 emr가 uisarang)이면 비트·파일 불러오기 대신 올리기 칸이다. 읽는 중·실패는 비트 그대로
  const clinic = useClinicProfile()
  const uis = clinic.state === 'ready' && clinic.profile.emr === 'uisarang'
  const readOnly = useReadOnly()
  const desk = useDesk()
  // 의사랑 자료 불러오기(spec uis-helper REQ-18112 · REQ-18113): 의사랑 병원 원장이거나 관리자가 그 의원을 보는 중이면 서버에 올린 저장본도 읽는다
  const pull = useUisPull()
  const uisShare = uis && !desk && (pull.on || viewing !== null)
  // 얼마씩 볼지 · 보는 쪽 · 비교할 쪽(spec stats-compare, 처음은 여러 날 · 최근 30일 · 바로 앞). 저장하지 않는다(AC-12612.1).
  // 쉰 날은 12달 날 숫자와 병원 진료시간으로 안다. 날 숫자를 새로 저장하면(data.revision) 12달도 다시 읽는다
  const [picked, setPicked] = useState<ViewPick>(START_VIEW)
  // 불러오기가 끝나면 고른 기간을 바로 보인다(AC-18112.8). 대시보드에서 불러온 뒤 이 탭을 열어도 그 기간이다
  const [seenPick, setSeenPick] = useState(0)
  if (uis && pull.pickedAt !== seenPick) {
    setSeenPick(pull.pickedAt)
    if (pull.picked !== null) setPicked(setMany(picked, { key: 'custom', from: pull.picked.from, to: pull.picked.to }))
  }
  const [wideRevision, setWideRevision] = useState(0)
  const wide = useWideDays(today, wideRevision)
  const hours = clinic.state === 'ready' ? clinic.profile.hours : null
  const open = useMemo(() => openDays(wide.days, hours), [wide.days, hours])
  // 오늘 진료 끝(오늘이 덮임)이면 한 해 보기의 끝난 날은 오늘이다(stats-restore AC-17704.1). 날 숫자를 읽어야 알아 그 다음 그림부터 쓴다
  const [doneToday, setDoneToday] = useState(false)
  const clock = useMemo<SpanClock>(() => ({ today, open, done: doneToday }), [today, open, doneToday])
  // 지금 불러오기 기간 · 저장 숫자 읽기는 같은 날을 가리키는 고르기(choice)로 바꿔 쓴다
  const { choice, want, period: askedPeriod } = useMemo(() => viewPlan(picked, clock, null), [picked, clock])
  const data = useStatsData(choice, today)
  if (data.revision !== wideRevision) setWideRevision(data.revision)
  const { todayDone } = data
  if (todayDone !== doneToday) setDoneToday(todayDone)
  const range = useMemo(() => rangeOf(today, choice, todayDone), [today, choice, todayDone])
  const lastDay = lastDayOf(today, todayDone)
  const { state, helloError, retry, load, split, sections, injWeek, board, uisMerge, uisStore, uisHapbon, revenueDays, helperVersion } = useStatsWorker()
  // 102 환자가 머문 시간 고른 코드(new-stay design.md '화면'): 한 번 읽어 문맥으로 카드에 주고, Worker board 묻기(탭 · 보고 기간)에 얹는다.
  // 읽기 전 · 실패면 빈 코드로 묻는다. 코드가 바뀌면 손잡이도 바뀌어 두 곳이 그 자리에서 다시 묻는다
  const stayCodes = useStayCodes(STAY_STORE)
  const stayReady = stayCodes.state === 'ready'
  const stayAsk = useMemo<StayCodes>(() => (stayReady ? { view: [...stayCodes.view], skip: [...stayCodes.skip] } : NO_STAY_CODES), [stayReady, stayCodes.view, stayCodes.skip])
  const boardAsk = useMemo<typeof board>(() => (ask) => board({ ...ask, stay: stayAsk }), [board, stayAsk])
  const groups = useStatsRxGroups(data.input?.days ?? NO_DAYS)
  const sunap = useStatsSunap(range, groups)
  const sunapDefs = sunap.defs
  // 원장님별 진료 만든 줄(room-rx REQ-9905): 이름·코드만 세 칸 묻기에 싣는다
  const doctorLines = useDoctorLines(DOCTOR_LINE_STORE)
  const linesAsked = doctorLines.asked
  const calendar = useStatsCalendar(today)
  const [revenueSyncs, setRevenueSyncs] = useState(0) // 비트 매출 읽기(sync)가 끝난 횟수(AC-6102.6)
  const uisPeriods = useUisPeriods(uis ? range.current : null, data.revision) ?? UIS_READING
  const report = useReport()
  const { notice, say } = useShortNotice()
  const [view, setView] = useState<BoardViewId>('summary')
  // 보고 탭 종이 [묶음 고치기]에서 진료·처방 탭으로 옴(AC-10045.5): 탭마다 새로 그리는 처방 묶음 카드가 처음 그린 뒤 제목에 초점을 두고 끄는 한 번 쓰는 표시
  const [rxFocus, setRxFocus] = useState(false)
  const rxFocused = useCallback(() => setRxFocus(false), [])

  const [job, setJob] = useState<StatsJob | null>(null)
  const [actionError, setActionError] = useState<ErrorCode | null>(null)
  const [fileFailures, setFileFailures] = useState<FileFailure[]>([])
  const [incomplete, setIncomplete] = useState<Incomplete | null>(null)
  // 이 창에서 불러온 보고 숫자(stats-restore AC-17703.2): 오늘에 끝나는 첫 조각 답의 보고 숫자 · 불러온 시각 · 오늘 진료 끝(지난 기간 계획은 바꾸지 않는다)
  const [loadedReport, setLoadedReport] = useState<ReportData | null>(null)
  const [splitAnswer, setSplitAnswer] = useState<SplitAnswer | null>(null)
  const [bitAnswer, setBitAnswer] = useState<BitAnswer | null>(null)
  const [loads, setLoads] = useState(0) // 비트에서 불러온 횟수. 0이면 Worker 메모리에 진료 줄이 없다
  const [savedUnread, setSavedUnread] = useState(false) // 방금 저장에 성공했고 그 뒤 아직 읽기에 성공하지 못했다(AC-514.11)
  const [partAt, setPartAt] = useState<{ plan: LoadPlan; at: number } | null>(null)
  const [run, setRun] = useState<LoadRun | null>(null)
  const [revenueRun, setRevenueRun] = useState<{ whole: DateRange; closeToday: boolean } | null>(null)
  const [revenueHidden, setRevenueHidden] = useState<RevenueFailure | null>(null)
  const working = useRef(false)
  // 주사치료 현황 모으기 차례(inj-save AC-8203.3). 화면이 내려가면 앞 모으기를 멈춘다(tab-save-all AC-2701.3)
  const injTurn = useRef(0)
  useEffect(() => {
    const turn = injTurn
    return () => {
      turn.current += 1
    }
  }, [])
  const [closeToday, setCloseToday] = useState(false)
  // 이 창에서 마지막으로 비트를 불러온 시각(기간 줄 칩 '이 창에 불러왔어요 · 오늘 {HH:MM}', AC-10003.3)
  const [loadedAt, setLoadedAt] = useState<string | null>(null)
  // 같은 때의 한국 날짜(주차별 치료 현황 종이 머리 'YYYY-MM-DD 불러옴', inj-week AC-8403.1 · stats-board AC-10043.2). 불러오기 수(loads)와 함께 넘긴다
  const [loadedOn, setLoadedOn] = useState<string | null>(null)
  // 이 기기에서 비트를 불러올 수 있음: 연결 ready · 보는 중 아님 · 의사랑 아님
  const loadable = state === 'ready' && !readOnly && !uis
  // 이 기기에서 비트를 불러올 수 없음이 정해짐(AC-10006.1). 연결 확인 중(connecting)은 아직 모른다
  const unloadable = readOnly || (state !== 'ready' && state !== 'connecting')
  // 통째 저장본(AC-4204.1 · AC-10006.1 · saved-first AC-12701.1): 비트 의원(병원 정보를 다 읽음) · 이 창에서 안 불러옴일 때 고른 열쇠와 'all'을 읽는다.
  // 비트 PC(loadable)도 [이 기간 불러오기]를 누르기 전에는 이것으로 그린다. 연결 확인 중이면 아직 모르니 읽지 않는다.
  // 비트 PC도 이 창에서 불러온 뒤에는 읽는다(AC-10027.3): 12달 board 줄(작은 그림 · '저장본에 있는 달') · Worker 답이 null인 기간의 저장본 합계에만 쓴다
  // 의사랑 의원은 이 창 합친 자료가 없을 때 의사랑 PC가 올린 저장본을 읽는다(spec uis-helper AC-18113.1)
  const snapOn = (uis ? uisShare : unloadable || loadable) && loads === 0 && clinic.state === 'ready'
  const snapBit = loads > 0 && !readOnly && (!uis || uisShare)
  // 비트 PC에서 불러오면 snapBit가 이어받아 켜짐이 그대로라 다시 읽지 않는다(AC-10040.3)
  const snap = useSavedSnapshot(snapOn || snapBit, want, today)
  // 의사랑 병원이 고른 기간(직접 · 옛 달 · 하루 · 한 주)은 기간 그대로 저장한 것을 찾는다(AC-18113.1)
  const askedRange = askedPeriod.range
  const uisSpan = useUisSpan({ on: snapOn && uis, span: want.kind === 'key' ? null : askedRange, hospitalId: viewing?.hospitalId, today, turn: pull.published })
  const snapKey = snap.kind === 'done' && snap.key.kind === 'ready' ? snap.key : uisSpan.ready
  // 저장본으로 그리는 칸(비트 칸 · 처방별 · 확인 필요 · 상자)은 불러오지 않았을 때만
  const snapReady = snapOn ? snapKey : null
  const snapMonths = snap.kind === 'done' ? (snap.months ?? NO_MONTHS) : NO_MONTHS
  // 기간 줄 칩: 저장본으로 그리면 저장 시각(AC-10003.3)
  const savedAt = loads === 0 && snapReady !== null ? snapReady.updatedAt : null
  const plan = useMemo(() => viewPlan(picked, clock, savedAt), [picked, clock, savedAt])
  const { period, base } = plan
  // 목표: 오늘이 든 달 목표는 늘 읽고, 끝난 달을 보면 그 달 목표도 읽어 판에 쓴다(goal-done-month AC-17801.2).
  // 그때 오늘 것은 goalsNow로 실어 보고 · 받기의 이번 달 · 최근 n일 기간이 쓴다(AC-17801.4)
  const goalDay = goalDayOf(period.range, today)
  const goalsToday = useStatsGoals(today, data.revision + revenueSyncs)
  const goalsDone = useStatsGoals(goalDay === today ? null : goalDay, data.revision + revenueSyncs)
  const goals = goalsDone ?? goalsToday
  const goalsNow = goalsDone === null ? undefined : goalsToday
  // 한 달 보기로 바로 앞과 견주면 처방 골라 보기 표가 작년 같은 날들과도 견준다 — 그 날들 저장된 숫자를 한 번 읽어 카드 날 숫자에 더한다(rx-pick-yoy AC-17603.1).
  // 여러 날에서 달 하나를 고르면 날 숫자 읽기(useStatsData)가 이미 작년 같은 날들을 읽는다
  const yearAgo = useYearAgoDays(period.span === 'month' ? yearAgoOf(period) : null, wideRevision)
  const boardWide = useMemo(() => withYearAgo(wide, yearAgo), [wide, yearAgo])
  // 매출도 기간 글과 같은 날까지만 센다(saved-first AC-12701.5): 저장본 최근 12달 · 올해 누적은 지난달 말일에 끝난다
  // 비교할 쪽을 골랐으면 두 쪽 다 끝난 날이라 고른 범위 그대로다
  const sales = useMemo(() => (savedAt === null || base !== null ? { range, lastDay } : savedSales(picked.pick, period)), [savedAt, base, range, lastDay, picked.pick, period])
  // 비트 PC가 아니면(확장 없음·휴대폰·연결 전) call이 없어 저장된 매출만 읽는다(AC-4108.7)
  const revenue = useStatsRevenue({ range: sales.range, today, lastDay: sales.lastDay, call: state === 'ready' ? revenueDays : null, helperVersion })
  // 비교할 쪽(하루 · 한 주 · 한 달) 매출: 그 기간을 보는 쪽으로 골랐을 때와 같은 읽기(stats-compare AC-12607.1)
  const pair = base?.pair === true
  const baseChoice = base?.choice ?? choice
  const baseRange = useMemo(() => rangeOf(today, baseChoice, false), [today, baseChoice])
  const baseSales = useStatsRevenue({ range: baseRange, today, lastDay, call: null, helperVersion, enabled: pair })
  // 저절로 올리기가 새로 저장하면 저장본(useSavedSnapshot)과 함께 날 숫자 · 매출도 앞 숫자를 보인 채 다시 읽어 같은 날까지 보인다(saved-first AC-12702.3)
  const rereadDays = data.reread
  const refreshSales = revenue.refresh
  const refreshBase = baseSales.refresh
  useEffect(() => {
    if (!snapOn) return
    return onSnapshotsSaved(() => {
      rereadDays()
      refreshSales()
      refreshBase()
    })
  }, [snapOn, rereadDays, refreshSales, refreshBase])
  // 깊이 보기 탭(spec stats-deep): 탭을 처음 열 때 25달치 날 줄을 읽고, 새로 저장된 것이 있을 때만(불러오기 · 저절로 올리기 · 맞춰 보기) 다시 읽는다.
  // 의사랑이면 통계 날 숫자도 함께 읽어야 해서 병원 정보를 읽을 때까지 기다린다
  const [autoSaves, setAutoSaves] = useState(0)
  useEffect(() => onSnapshotsSaved(() => setAutoSaves((n) => n + 1)), [])
  // 새로 저장했거나(날 숫자 · 의사랑 합치기) 비트 매출 읽기가 끝나면 비교할 쪽 매출도 앞 숫자를 보인 채 다시 읽는다
  const salesTurn = data.revision + revenueSyncs
  useEffect(() => {
    if (salesTurn > 0) refreshBase()
  }, [salesTurn, refreshBase])
  const deep = useDeepDays({ on: view === 'deep' && clinic.state !== 'loading', lastDay, revision: salesTurn + autoSaves, uis })
  // 깊이 보기 [처방](spec stats-deep-rx) · [하루 치료량](spec stats-deep-daily) · [치료받은 분](spec stats-deep-people) · [재방문](spec stats-deep-again) · [환자](spec stats-deep-who), 비트 병원만: 눌러야 읽는다. 어느 쪽을 보는지는 탭을 옮겨도 남는다
  const [deepSide, setDeepSide] = useState<DeepSide>('base')
  const sideOn = view === 'deep' && !uis && deep.state === 'ready'
  const savedGroups = groups.state === 'ready' && !groups.suggested ? groups.groups : null
  const deepRx = useDeepRx({ on: sideOn && deepSide === 'rx', sales: deep.sales, lastDay })
  const deepDaily = useDeepDaily({ on: sideOn && deepSide === 'daily', sales: deep.sales, lastDay })
  // 이 셋은 다 끝난 달만 보인다. 오늘 진료를 끝냈어도 오늘이 든 달은 아직이다(그 달 숫자는 달이 바뀐 뒤 저장한 것만 쓴다)
  const yesterday = addDays(today, -1)
  const deepTreated = useDeepTreated({ on: sideOn && deepSide === 'treated', sales: deep.sales, lastDay: yesterday })
  const deepAgain = useDeepAgain({ on: sideOn && deepSide === 'again', sales: deep.sales, lastDay: yesterday })
  const deepWho = useDeepWho({ on: sideOn && deepSide === 'who', sales: deep.sales, lastDay: yesterday })
  // 깊이 보기 [병마다 경과](spec dx-course): 저장된 합계 한 줄. 비트 PC에서 세면 이 화면의 비트 연결로 한 번 읽고, 화면이 들고 있던 날 · 메모리는 그대로 둔다(keep: false)
  const course = useCourse({
    on: sideOn && deepSide === 'course',
    today,
    groups: groups.state === 'ready' ? groups.groups : null,
    load: ({ range, course: span, groups: defs }) => load({ range, today, closeToday: false, keep: false, groups: Promise.resolve(defs), course: span }),
  })
  // 깊이 보기 [신환 1년](spec fresh-year): 위와 같되 스물네 달을 여섯 달씩 네 번 읽는다(이어 세는 것은 통계 Worker 안에서만)
  const freshYear = useFreshYear({
    on: sideOn && deepSide === 'year',
    today,
    groups: groups.state === 'ready' ? groups.groups : null,
    load: ({ range, year, groups: defs }) => load({ range, today, closeToday: false, keep: false, groups: Promise.resolve(defs), year }),
  })
  // 비트와 맞춰 보기가 다른 날을 고쳤으면 보는 기간 매출 · 목표도 함께 다시 읽는다
  const bitFixed = useCallback(() => {
    setRevenueSyncs((n) => n + 1)
    refreshSales()
  }, [refreshSales])
  const bitCheck = useBitCheck({ call: revenueDays, helperVersion, onSaved: bitFixed })
  // 병원 정보를 못 읽으면 의사랑 의원인지 몰라 맞춰 보지 않는다(AC-20908.1)
  const canCheck = !loadable || desk ? 'no' : clinic.state === 'ready' ? 'yes' : 'wait'
  // 의사랑 합치기 칸(uis-merge design.md §6-4): 같은 통계 Worker에 넣은 파일을 합쳐 달라고 묻는다(묶음 · 수납일지 묶음 · 고른 처방은 비트 불러오기와 같은 약속).
  // 덮은 날이 있게 합쳐지면 비트 불러오기 뒤와 같은 문(loads · 불러온 시각 · 날)을 올려 보드 · 세 칸 · 처방별 · 주사치료 현황이 같은 길로 묻는다(AC-11109.3 · AC-11116.1).
  // 저장되면 날 숫자(처방·나이대는 data.revision으로 함께)와 매출을 다시 읽는다. 합본 바이트는 useUisMerge가 받자마자 saveFile에만 넘긴다(AC-11113.2)
  const uisAsk: UisMergeAsk = {
    merge: (files) => uisMerge({ files, today, closeToday, groups: groups.forLoad(), sunap: sunapDefs, picks: picksForLoad() }),
    hapbon: uisHapbon,
  }
  const uisMerged = useUisMerge({
    ask: uisAsk,
    today,
    onMerged: ({ nowHm, on }) => {
      setLoads((n) => n + 1)
      setLoadedAt(nowHm)
      setLoadedOn(on)
    },
    onSaved: () => {
      data.reread()
      revenue.reread()
    },
  })
  const uisNumbers = uisMerged.numbers
  // 이 PC에 둔 의사랑 자료(AC-18113.5): 탭을 열거나 새로 불러오면 통계 Worker에 넣어 아무 기간이나 그린다. 의사랑은 누르지 않는다.
  // 보통은 지난 13달이고, 더 옛 기간을 보거나 견주면 그 달부터 다시 넣는다
  const storeOn = uis && pull.on && pull.epoch > 0 && groups.state !== 'reading'
  const [storeMonth, setStoreMonth] = useState(() => addMonths(monthOf(today), -STORE_MONTHS))
  const needDays = [period.range.from, period.prev?.from, base?.period.range.from].filter((day) => day !== undefined)
  const needMonth = monthOf(needDays.reduce((a, b) => (compareYmd(a, b) <= 0 ? a : b)))
  if (storeOn && needMonth < storeMonth) setStoreMonth(needMonth)
  const groupsMark = useMemo(() => JSON.stringify(groups.groups), [groups.groups])
  const { takeStore } = uisMerged
  const attachPull = pull.attach
  const storeAsk = useRef(() => uisStore({ attach: attachPull, span: { from: `${storeMonth}-01`, to: today }, today, groups: groups.forLoad(), sunap: sunapDefs, picks: picksForLoad() }))
  useEffect(() => {
    storeAsk.current = () => uisStore({ attach: attachPull, span: { from: `${storeMonth}-01`, to: today }, today, groups: groups.forLoad(), sunap: sunapDefs, picks: picksForLoad() })
  })
  const { epoch } = pull
  useEffect(() => {
    if (!storeOn) return
    let alive = true
    storeAsk.current().then(
      (reply) => {
        if (alive) takeStore(reply)
      },
      (error: unknown) => {
        // 도우미가 막 끊긴 것이면 올린 저장본으로 계속 본다
        if (alive && errorCodeOf(error) !== 'E-BRIDGE-DISCONNECTED') setActionError(errorCodeOf(error))
      },
    )
    return () => {
      alive = false
    }
  }, [storeOn, epoch, storeMonth, today, groupsMark, takeStore])
  // 불러온 숫자를 서버에 올렸으면 저장된 날 숫자 · 매출을 다시 읽는다
  const [firstPublished] = useState(pull.published)
  const rereadSales = revenue.reread
  useEffect(() => {
    if (pull.published === firstPublished) return
    rereadDays()
    rereadSales()
  }, [pull.published, firstPublished, rereadDays, rereadSales])
  // 합친 자료가 보는 범위를 얼마나 덮나(uis-merge design.md §5-1): 칸 표 · 접기(state ok) · 기간 줄 상태. 합친 적이 없으면 빈 덮개로 센다
  const uisCaps = useMemo(
    () => uisCapsOf({ coverage: uisNumbers?.coverage ?? NO_COVERAGE, range: period.range, lastDay, periodName: period.name }),
    [uisNumbers, period.range, period.name, lastDay],
  )
  // Worker 보드가 이 기간을 답할 때만 카드 덮개(caps)를 준다 — 아니면 지금 의사랑 글 그대로(AC-11109.4 · AC-11110.7)
  // 저장본으로 그리면 그때 함께 저장한 caps로 까닭 글을 고른다(spec uis-helper AC-18113.4)
  const savedCaps = uis ? (snapReady?.uis?.caps ?? null) : null
  const uisBoard = useMemo(
    () => (!uis ? null : savedCaps !== null ? { caps: savedCaps } : uisBoardOf(uisNumbers, { loads, period, lastDay })),
    [uis, savedCaps, uisNumbers, loads, period, lastDay],
  )
  const uisSaleNumbers = useMemo(
    () => (savedCaps === null ? uisNumbers : uisPeriods.state === 'ready' ? uisSavedNumbers(uisPeriods.rx, data.input?.days ?? NO_DAYS) : null),
    [savedCaps, uisNumbers, uisPeriods, data.input?.days],
  )
  // 주사치료 현황 종이 문(AC-11116.1): 의사랑이면 이 창 합친 범위가 보는 기간을 덮을 때만
  const uisPaper = uis && boardCovers(uisNumbers?.range ?? null, period.range, uisNumbers?.coverage.known)
  const choices = useMemo(() => periodChoices({ today, savedMonths: Object.keys(snapMonths), canCustom: loadable || uisShare }), [today, snapMonths, loadable, uisShare])
  // 주차별 치료 현황 종이(stats-board REQ-10043, 개편 전 fafdaa36^ 그대로). 저장본(inj-save AC-8205.1)은 이 창에서 불러온 비트 자료가 없고 병원 정보를 다 읽었고
  // 의사랑이 아니며 보고 탭일 때 읽는다(병원 정보를 읽는 중이면 의사랑인지 몰라 읽지 않는다). 탭을 다시 열 때마다 한 번 읽는다
  const savedInj = useSavedInjWeek(loads === 0 && clinic.state === 'ready' && !uis && view === 'report')
  const injWho = viewing !== null ? 'admin' : 'clinic'
  // 저장본 종이의 처음 묶음(treat-week AC-1908.1·AC-1908.2): 관리자·그 병원 모두 고른 묶음을 읽는다(scope = 보는 의원 id, 아니면 빈 글). 고르기 저장은 없다
  const injPick = useInjGroupPick(savedInj !== null, viewing?.hospitalId ?? '')
  const groupsState = groups.state
  const rereadGroups = groups.reread
  // 종이 입력: 이 창에서 불러왔으면 살아 있는 묻기, 아니면 다 읽은 저장본, 둘 다 아니면 없음. 저장본은 고른 묶음과 처방 묶음을 다 읽을 때까지 없음.
  // 처방 묶음 읽기가 실패했으면 그 오류 + 처방 묶음 다시 읽기(treat-week AC-1908.4). 저장본 읽기 실패가 이긴다(다시 읽기 없음)
  const injCard = useMemo((): InjWeekCardInput | undefined => {
    if (loads > 0 && loadedOn !== null) return { ask: injWeek, loads, loadedOn }
    if (savedInj === null || injPick === 'off' || injPick === 'reading' || groupsState === 'reading') return undefined
    const saved: InjWeekSavedView =
      groupsState === 'read-failed' && savedInj.kind !== 'failed'
        ? { who: injWho, state: { kind: 'failed', code: 'E-STATS-GROUP-READ-FAILED' }, chosen: injPick.chosen, retry: rereadGroups }
        : { who: injWho, state: savedInj, chosen: injPick.chosen }
    return { ask: injWeek, loads: 0, loadedOn: '', saved }
  }, [injWeek, loads, loadedOn, savedInj, injWho, injPick, groupsState, rereadGroups])

  const { from: splitFrom, to: splitTo } = splitSpan(range)
  const { from: prevFrom, to: prevTo } = range.previous
  // 세 칸(환자 구성·시간대별 접수·원장님별 + Block 전환 · 만든 줄)은 불러오기 횟수·기간·견줄 기간·묶음 정의·만든 줄이 바뀔 때 묻는다
  useEffect(() => {
    if (loads === 0) return
    let current = true
    const asked = { loads, from: splitFrom, to: splitTo, prevFrom, prevTo, lines: linesAsked }
    sections({ from: splitFrom, to: splitTo, previous: { from: prevFrom, to: prevTo }, sunap: sunapDefs, lines: linesAsked }).then(
      (view) => {
        if (current) setBitAnswer({ ...asked, view, error: null })
      },
      (error: unknown) => {
        if (current) setBitAnswer({ ...asked, view: null, error: errorCodeOf(error) })
      },
    )
    return () => {
      current = false
    }
  }, [loads, sections, splitFrom, splitTo, prevFrom, prevTo, sunapDefs, linesAsked])
  const bitAnswered =
    bitAnswer !== null && bitAnswer.loads === loads && bitAnswer.from === splitFrom && bitAnswer.to === splitTo && bitAnswer.prevFrom === prevFrom && bitAnswer.prevTo === prevTo
      ? bitAnswer
      : null

  useEffect(() => {
    if (loads === 0) return
    let current = true
    const asked = { loads, from: splitFrom, to: splitTo }
    split({ from: splitFrom, to: splitTo }).then(
      (view) => {
        if (current) setSplitAnswer({ ...asked, view, error: null })
      },
      (error: unknown) => {
        if (current) setSplitAnswer({ ...asked, view: null, error: errorCodeOf(error) })
      },
    )
    return () => {
      current = false
    }
  }, [loads, split, splitFrom, splitTo])
  const answered = splitAnswer !== null && splitAnswer.loads === loads && splitAnswer.from === splitFrom && splitAnswer.to === splitTo ? splitAnswer : null

  // 비트 칸 값: 이 창에서 불러왔으면 이 기간 세 칸 답(ready), 아니면 다 읽은 저장본
  const loadedBit = bitAnswered?.view?.kind === 'ready' ? bitAnswered.view : null
  const bit = loads > 0 ? loadedBit : (snapReady?.bit ?? null)
  // 보고 문장 칸 값(stats-restore AC-17703.2, 옛 shownReport): 저장본으로 그리고(snapOn) 저장본에 보고 숫자가 있으면 그것(저장한 날 = 자료 끝 날 + 1일),
  // 아니면 이 창에서 불러온 보고(없으면 null — 비트 PC에서 불러오면 보여요)
  const savedReport = snapOn && snap.kind === 'done' ? snap.report : null
  const shownReport: ReportData | null =
    savedReport === null
      ? loadedReport
      : {
          numbers: savedReport.numbers,
          loadedAt: clockOf(new Date(savedReport.updatedAt)),
          closedToday: false,
          saved: { stamp: stampOf(savedReport.updatedAt), day: addDays(savedReport.asOf, 1), asOf: savedReport.asOf },
        }
  // 날 줄 문맥 · 보고 문장이 세는 날 줄(stats-restore AC-17702.2 · AC-17703.2): 기간은 카드 기간과 같다(저장본 최근 12달 · 올해 누적은 지난달 말일까지)
  const cardInput = useMemo<StatsInput | null>(() => {
    if (data.input === null) return null
    const shown = savedDaysRange(data.input.range, period)
    return shown === data.input.range ? data.input : { ...data.input, range: shown }
  }, [data.input, period])
  // 고른 기간 보고(AC-17703.3): 빠른 기간이 아니면 저장된 날 숫자 · 처방 묶음 1 · 2위로 만든 글(옛 StatsSections pickReport).
  // 새 기간을 읽는 중이거나 읽기 실패 뒤에는 앞 기간 날 줄이라 만들지 않는다(AC-17703.2, 머리말 headlineInput과 같은 규칙). 같은 기간을 다시 읽는 동안(저장 뒤)은 그대로다
  const stale = data.input === null || (data.readFailed && data.unsaved === null) || !sameRead(data.input.range, range)
  const reportInput = stale ? null : cardInput
  const groupRows = groups.groups
  const pick = useMemo(() => (reportInput === null ? null : pickReport(reportInput, groupRows)), [reportInput, groupRows])
  // 비트 보고 자리의 지난 기간 글(AC-17703.2): 이 기기에서 불러올 수 있고 지금 보는 기간을 불러오면 지난 기간 계획일 때(불러오기와 같은 계획)
  const pastView = useMemo(() => loadable && planLoad(today, range, 'view', spanOf(period)).past, [loadable, today, range, period])
  // 합친 때(보드 덮개가 있을 때)만 처방 금액 입력을 합친 처방량으로 바꿔 넣는다(AC-11110.6 — 의사랑 날 줄 때문에 c4가 두 번 더해지지 않게)
  const revenueShown = useMemo(() => {
    const saved = { state: revenue.state, days: revenue.days, codes: revenue.codes, monthCodes: revenue.monthCodes, noDayCodes: revenue.noDayCodes }
    return uisBoard === null || uisSaleNumbers === null ? saved : uisRevenueShown(saved, uisSaleNumbers, { view: period.range, lastDay })
  }, [revenue.state, revenue.days, revenue.codes, revenue.monthCodes, revenue.noDayCodes, uisBoard, uisSaleNumbers, period.range, lastDay])
  const sunapShown = useMemo(() => ({ closed: sunap.closed, groups: sunap.groups, onReread: sunap.reread }), [sunap.closed, sunap.groups, sunap.reread])
  // 비교할 쪽 합계 · 비트 칸(stats-compare REQ-12607): 이 창 자료면 같은 Worker에 그 기간으로 한 번 더 묻고, 아니면 그 달 저장본
  const baseAnswers = useBaseAnswers({ base, today, loads, board: boardAsk, sections, split, sunapDefs, lines: linesAsked, snapOn, months: snapMonths })
  const { totals: baseTotals, saved: baseSaved } = baseAnswers
  const against = useMemo(
    () => (base === null ? undefined : { askPrev: plan.askPrev, savedPrev: plan.savedPrev, totals: baseTotals, saved: baseSaved }),
    [base, plan.askPrev, plan.savedPrev, baseTotals, baseSaved],
  )
  const { sources, data: mainData, fromSaved, has, settled: mainSettled } = useBoardSources({
    period,
    hospitalName,
    profile: clinic,
    days: data.input?.days ?? null,
    wide: boardWide,
    revenue: revenueShown,
    range: sales.range,
    lastDay: sales.lastDay,
    groups,
    sunap: sunapShown,
    calendar,
    goals,
    goalsNow,
    bit,
    checks: loads > 0 ? null : (snapReady?.checks ?? null),
    split: loads > 0 ? (answered?.view ?? null) : (snapReady?.split ?? null),
    lines: loads > 0 ? (bitAnswered?.lines ?? null) : (snapReady?.lines ?? null),
    report: snapOn && snap.kind === 'done' ? snap.report : null,
    months: snapMonths,
    helperVersion,
    snapTotals: snapKey?.board ?? null,
    loads,
    board: boardAsk,
    own: !readOnly,
    peerKey: want.kind === 'key' ? want.key : null,
    uis: uisBoard,
    against,
  })
  // 비교할 쪽을 붙인 화면 자료(stats-compare design.md §5 · §7). 보고 탭 · 받는 HTML에는 붙이지 않은 mainData · sources만 준다(AC-12611.1 · AC-12611.2)
  const source = uis ? 'merge' : loadable ? 'load' : 'away'
  const known = clinic.state !== 'loading' && (uis || loadable || unloadable) // 이 기기에서 불러올 수 있는지 정해짐
  const baseDay = plan.unit === 'day' ? (plan.sides?.b.value ?? null) : null
  const dayInput = data.reading ? null : data.input
  const closed = baseDay !== null && closedDay(baseDay, dayInput, clock.open)
  const far = useMemo(() => tooFar(today, range, plan), [today, range, plan])
  const baseReady = known && !data.reading && baseAnswers.settled
  const lack = lackOf({ closed, settled: baseReady && baseSales.state !== 'reading', has: baseTotals !== null, far, source })
  const baseUis = useMemo(() => (uis && base !== null ? uisBoardOf(uisNumbers, { loads, period: base.period, lastDay }) : null), [uis, base, uisNumbers, loads, lastDay])
  const { state: baseSalesState, days: baseDays, codes: baseCodes, monthCodes: baseMonthCodes, noDayCodes: baseNoDayCodes } = baseSales
  const boardData = useMemo(() => {
    if (!pair || base === null) return mainData
    const read = { state: baseSalesState, days: baseDays, codes: baseCodes, monthCodes: baseMonthCodes, noDayCodes: baseNoDayCodes }
    const shown = baseUis === null || uisNumbers === null ? read : uisRevenueShown(read, uisNumbers, { view: base.period.range, lastDay })
    const own: OwnSources = {
      totals: baseTotals,
      revenue:
        baseSalesState === 'ready'
          ? { range: baseRange, lastDay, days: shown.days, codes: shown.codes, monthCodes: shown.monthCodes, groups: groups.state === 'ready' ? groups.groups : groups.state, noDayCodes: shown.noDayCodes }
          : null,
      uis: baseUis,
      bit: baseAnswers.bit,
      checks: baseAnswers.checks,
      split: baseAnswers.split,
      lines: baseAnswers.lines,
    }
    return withBase(mainData, sources, plan, own, lack)
  }, [pair, base, mainData, sources, plan, lack, baseSalesState, baseDays, baseCodes, baseMonthCodes, baseNoDayCodes, baseUis, uisNumbers, baseTotals, baseRange, lastDay, groups, baseAnswers])
  // 안내 줄(stats-compare REQ-12604)과 파란 [이 기간 불러오기](AC-12603.4)
  const reach = { settled: baseReady && (loads > 0 ? mainSettled : !snapOn || snap.kind === 'done' || snap.kind === 'fail'), now: has, cmp: baseTotals !== null }
  const cards = useMemo(() => {
    if (!pair || has || source !== 'away' || view === 'report' || view === 'deep') return { all: 0, empty: 0 }
    const items = boardItems(view, boardData)
    return { all: items.length, empty: items.filter((item) => cardModel(item, boardData, ALL_CARDS).kind === 'empty').length }
  }, [pair, has, source, view, boardData])
  const worked = plan.sides === null ? { a: 0, b: 0 } : { a: workedDays(sources.days, plan.sides.a.range), b: workedDays(sources.days, plan.sides.b.range) }
  const notes = viewNotes({ plan, reach, source, far, closed, worked, cards })
  const renderCard = useMemo(
    () => makeRenderCard({ data: boardData, items: report.state.items, onReport: readOnly ? undefined : report.toggle, readOnly, onToast: say }),
    [boardData, report.state.items, report.toggle, readOnly, say],
  )
  // 날 줄 문맥(stats-restore design.md §0): 통계 판 카드 부품 · 덧칸이 보는 기간 날 줄로 바로 센다(43 그래프 · 같은 처방 재방문 · [표 복사] …).
  // 그래프 칸은 보는 기간의 graphGrain. 보고 칸(보고 미리 보기 · 보고 문장 · 주차별 종이)은 null로 감싼다(AC-17702.8)
  const shownPeriod = boardData.period
  const daysView = useMemo<DaysView | null>(
    () => (cardInput === null ? null : { input: cardInput, hospitalName, revision: data.revision, grain: graphGrain(shownPeriod) }),
    [cardInput, hospitalName, data.revision, shownPeriod],
  )
  // 원장님 체크 칸(AC-10044.1 · AC-10044.8): 보는 기간 원장님 이름 · 뺀 목록. 체크 줄은 이름이 둘 이상일 때만 보이고 그때만 종이에 skip을 준다
  // 보고 탭이면 주차별 치료 현황 종이가 알린 원장님(onDoctors)을 기간 이름 뒤에 더한다(AC-10054.3, design.md §34). 다른 탭은 그 첫 그림부터 기간 이름만
  const [paperDocs, setPaperDocs] = useState<readonly string[]>(NO_PAPER_DOCS)
  const periodNames = useMemo(() => doctorNames(boardData), [boardData])
  const shownPaperDocs = view === 'report' ? paperDocs : NO_PAPER_DOCS
  const docNames = useMemo(() => withPaperNames(periodNames, shownPaperDocs), [periodNames, shownPaperDocs])
  const docSkip = useDocSkip(docNames)
  const docs = useMemo(() => ({ names: docSkip.names, skip: docSkip.skip, onToggle: docSkip.toggle }), [docSkip.names, docSkip.skip, docSkip.toggle])
  const docRow = docSkip.names.length > 1
  // 보고 칸(미리 보기 · PDF · [HTML로 받기])에는 뺀 목록 ∩ 보는 기간 이름(그것이 기간 이름 모두면 []) — 종이 원장님만 남겨도 빈 미리 보기가 없게(AC-10054.5)
  const reportSkip = useMemo(() => actualSkip(docSkip.skip, periodNames), [docSkip.skip, periodNames])
  // 원장님 탭 묶음 고르기(AC-10053.13): 통계 탭 카드 · 보고 칸이 같은 기억을 쓴다
  const groupPick = useGroupPick()
  // 기간 줄 칩: 불러왔어도 Worker 답이 null이라 저장본 합계로 그리면 저장본 칩(AC-10027.3). 기간 범위는 그대로 둔다
  const linePeriod = useMemo(() => (fromSaved && snapKey !== null ? { ...period, savedAt: snapKey.updatedAt } : period), [fromSaved, snapKey, period])
  // 자료를 바꿔 읽는 동안 또는 읽기 실패 뒤에는 앞 기간의 합을 새 기간 이름과 함께 보이지 않는다.
  const headlineInput = data.readFailed && data.unsaved === null ? null : dayInput
  const visits = useMemo(() => {
    if (headlineInput === null) return null
    // 저장본 최근 12달·올해 누적은 읽어 둔 이번 달도 기간 줄에서 빠진다.
    const { range } = headlineInput
    return periodVisits({ ...headlineInput, range: { ...range, current: { ...range.current, ...linePeriod.range } } })
  }, [headlineInput, linePeriod.range])
  const periodLabel = plan.sides?.a.long ?? choices.find((option) => option.key === linePeriod.key)?.name ?? linePeriod.name

  // 받는 HTML 기간(AC-10027.2): [HTML로 받기]를 누를 때 보는 기간 자료 · 보고 기간 자료 · 저장본 기간(최근 30일 · 달마다 · 올해 누적)과 코드 이름을 준다.
  // 화면이 내려가면 푼다. 합계 · 숫자만 담는다(환자 줄 없음)
  const exportRef = useRef<{ main: BoardSources; data: BoardData; report: BoardSources | null }>({ main: sources, data: mainData, report: null })
  useEffect(() => {
    exportRef.current.main = sources
    exportRef.current.data = mainData
  }, [sources, mainData])
  const takeReportSources = useCallback((next: BoardSources | null) => {
    exportRef.current.report = next
  }, [])
  useEffect(() => {
    const held = exportRef
    setExportSource(async () => {
      const { main, data, report: shown } = held.current
      const periods = await readExportSources(main, shown === null ? [] : [shown])
      return { periods, codeNames: codeNamesOf(data) }
    })
    return () => setExportSource(null)
  }, [])

  // 일은 한 번에 하나다: 불러오기·파일·[다시 저장]이 겹치면 늦게 끝난 저장이 더 새 숫자를 덮을 수 있다
  async function runJob(kind: StatsJob, work: () => Promise<unknown>, { keep = false }: { keep?: boolean } = {}) {
    if (working.current) return
    working.current = true
    setJob(kind)
    if (kind !== 'save' && !keep) {
      setActionError(null)
      setFileFailures([])
      setIncomplete(null)
      setSavedUnread(false)
      setRun(null)
      setRevenueHidden(revenue.failure)
    }
    try {
      await work()
    } catch (error) {
      setActionError(errorCodeOf(error))
    } finally {
      working.current = false
      setJob(null)
    }
  }

  // 비트 불러오기는 불러올 기간의 계획(planLoad) 조각을 새것부터 하나씩 읽고 저장한다(stats-load-range REQ-3303). 모든 조각을 저장했을 때만 참이다
  async function readParts(plan: LoadPlan, start: number, closeToday: boolean, savedTo: string): Promise<boolean> {
    const groupDefs = groups.forLoad()
    const picks = picksForLoad()
    const sunapAtLoad = sunapDefs
    const stop = (done: number, reason: string) => {
      setRun({ plan, done, savedTo, closeToday, stop: reason })
      return false
    }
    try {
      for (let i = start; i < plan.parts.length; i++) {
        const part = plan.parts[i]!
        if (plan.parts.length > 1) setPartAt({ plan, at: i })
        let view: StatsLoaded
        let turn: number | null = null
        if (i === plan.keepAt) {
          injTurn.current += 1
          turn = injTurn.current
        }
        try {
          view = await load({ range: part.read, today, closeToday: i === 0 && closeToday, keep: i === plan.keepAt, groups: groupDefs, sunap: sunapAtLoad, picks })
        } catch (error) {
          if (i === 0) throw error
          return stop(i, `(오류 번호 ${errorCodeOf(error)})`)
        }
        // 보고 문장은 오늘에 끝나는 첫 조각의 숫자다(지난 기간 계획은 바꾸지 않는다, 옛 fafdaa36^ StatsScreen 그대로)
        if (i === 0 && !plan.past) setLoadedReport({ numbers: view.report, loadedAt: clockOf(new Date()), closedToday: closeToday })
        if (i === plan.keepAt) {
          setLoads((n) => n + 1)
          setLoadedAt(clockOf(new Date()))
          setLoadedOn(todayInKorea())
        }
        if (view.quality !== 'valid' || view.months === null || view.days === null) {
          const note: Incomplete = { kind: 'bit', checks: view.checks, past: plan.past }
          if (i > 0) return stop(i, incompleteLine(note))
          setIncomplete(note)
          return false
        }
        const save = partSave(view, part)
        const saved = await data.save(i === plan.parts.length - 1 ? await withLead(save, part.save.from, closeToday) : save)
        setSavedUnread(saved)
        if (!saved) return i === 0 ? false : stop(i, '(오류 번호 E-STATS-SAVE-FAILED)')
        if (turn !== null) void saveTabInjWeeks(turn).catch(() => undefined)
      }
      if (!plan.past) setRun({ plan, done: plan.parts.length, savedTo, closeToday, stop: null })
      return true
    } finally {
      setPartAt(null)
    }
  }

  // 가장 옛 조각은 저장하기 전에 첫 30일의 앞뒤만 한 번 더 읽어 '시작한 분'을 바로잡는다(stats-deep-again AC-21510.1). Worker 메모리는 그대로다(keep false)
  async function withLead(save: SaveInput, from: string, closeToday: boolean): Promise<SaveInput> {
    const range = leadRange(save, from, today)
    if (range === null) return save
    const view = await load({ range, today, closeToday: closeToday && range.to === today, keep: false, limitMs: LEAD_LIMIT_MS }).catch(() => null)
    return mendLead(save, from, view?.quality === 'valid' ? view.days : null)
  }

  // 통계 탭 비트 불러오기 때 저절로 저장(inj-save REQ-8203 · tab-save-all REQ-2701): 저장 묶음 → 나머지 묶음 차례로 가장 새 13달 장을 모아 저장한다
  async function saveTabInjWeeks(turn: number) {
    const chosen = await readInjGroupChoice()
    const first = saveInjGroup(groups.groups, chosen)
    if (first === null) return
    const alive = () => injTurn.current === turn
    for (const group of [first, ...otherInjGroups(groups.groups, chosen)]) {
      if (!alive()) return
      try {
        const pages = await collectInjPages(injWeek, group.key, { newest: TAB_SAVE_MONTHS }, alive)
        if (!alive()) return
        if (pages.length > 0) await saveInjWeeks(saveRowsOf(pages, group))
      } catch {
        // 이 묶음만 건너뛴다(tab-save-all AC-2701.2)
      }
    }
  }

  // 통계 조각을 모두 저장한 뒤 같은 일 안에서 불러올 기간 전체의 매출 빈 날을 읽고 저장한다(stats-revenue AC-4108.2)
  async function syncRevenue(whole: DateRange, closeToday: boolean) {
    setRevenueRun({ whole, closeToday })
    await syncAndCount({ whole, closeToday })
  }

  async function syncAndCount(args: { whole: DateRange; closeToday: boolean }) {
    await revenue.sync(args)
    setRevenueSyncs((n) => n + 1)
  }

  // 지금 보는 기간('view')은 고른 board 기간 + 비교 기간도 덮는다(AC-10027.7)
  const loadFromBit = (closeToday: boolean, span: LoadSpan) => {
    const plan = planLoad(today, range, span, spanOf(period))
    void runJob('bit', async () => {
      if (await readParts(plan, 0, closeToday, lastDayOf(today, closeToday))) await syncRevenue(plan.whole, closeToday)
    })
  }

  const resumeLoad = () => {
    if (run === null || run.stop === null) return
    const { plan, done, savedTo, closeToday } = run
    void runJob('bit', async () => {
      if (await readParts(plan, done, closeToday, savedTo)) await syncRevenue(plan.whole, closeToday)
    })
  }

  const rereadRevenue = () => {
    if (revenueRun === null) return
    void runJob('bit', () => syncAndCount(revenueRun), { keep: true })
  }

  const takeFiles = (files: File[]) =>
    void runJob('file', async () => {
      const outcome = await readFiles(files, today, await groups.forLoad())
      setFileFailures(outcome.failures)
      if (outcome.incomplete !== null) setIncomplete({ kind: 'file', ...outcome.incomplete })
      if (outcome.save !== null) setSavedUnread(await data.save(outcome.save))
    })

  const retrySave = () =>
    void runJob('save', async () => {
      setSavedUnread(await data.retrySave())
    })

  const { reading, readFailed, input, saved, unsaved, saving } = data
  // 읽기에 성공하면 "저장했어요"는 할 일을 다했다(AC-514.11)
  if (savedUnread && !reading && !readFailed) setSavedUnread(false)
  const revenueLine = revenue.progress === null ? null : revenueProgressText(revenue.progress.done, revenue.progress.total)
  const partLine = partAt === null ? null : progressText(partAt.plan, partAt.at)
  const revenueFailure = revenue.failure !== null && revenue.failure !== revenueHidden ? revenue.failure : null
  // 불러올 수 있는 비트 PC는 저장본 상자 대신 카드마다 있는 [이 기간 불러오기] 글이 맡는다(saved-first AC-12701.2)
  // 하루 · 한 주 · 한 달이면 저장본에 없는 기간은 안내 줄이 말하므로 읽기 실패만 상자로 보인다(stats-compare REQ-12604)
  // 의사랑 병원은 의사랑 글이 맡는다: 읽기 실패는 E-UIS-SPAN, 안 올린 기간은 '이 기간은 아직 안 불러왔어요'(uis-helper AC-18113.1 · .2)
  const snapKind = snapOn && unloadable && !uis ? snapNoteOf(snap) : null
  const snapNote = pair && snapKind !== 'fail' ? null : snapKind
  // 의사랑이 이 창에서 합쳐 통계 메모리에 줄이 있으면(loads > 0) 빈 글은 없다
  const showEmpty = input !== null && !reading && !readFailed && !saved && snapReady === null && !(uis && loads > 0)
  const loadRow = !uis && !readOnly
  // 의사랑 [자료 불러오기] 단추 · 상자 · 창(spec uis-helper REQ-18112). 의사랑 병원이 아니면 모두 비어 지금 화면 그대로다
  const pullUi = usePullUi({ view: period.range, savedAt })
  const held = heldText(pull.index, today)
  const pickSpan = (span: DateRange) => setPicked(setMany(picked, { key: 'custom', from: span.from, to: span.to }))
  // 올린 적 없는 기간(AC-18113.2): 저장본에도 이 PC 자료에도 없으면 0으로 보이지 않게 알린다
  const uncovered =
    uisShare &&
    (loads > 0
      ? uisMerged.fromStore && !boardCovers(uisNumbers?.range ?? null, period.range, uisNumbers?.coverage.known)
      : snapOn && uisSpan.state === 'done' && snapReady === null && (want.kind !== 'key' || (snap.kind === 'done' && uisSpan.spans.length > 0)))
  // 불러오기 줄에 파일을 끌어다 놓으면 파일 불러오기(일 하나 규칙은 runJob이 맡는다)
  const dropping = loadRow
    ? {
        onDragOver: (event: DragEvent) => event.preventDefault(),
        onDrop: (event: DragEvent) => {
          event.preventDefault()
          const files = Array.from(event.dataTransfer?.files ?? [])
          if (files.length > 0) takeFiles(files)
        },
      }
    : {}

  // 기간 · 비교 칸(PeriodLine): 불러오기 칸이 없으면 이 칸이 곧 거르기 카드(이름 · 카드 모양)다
  const periodLine = (
    <PeriodLine
      view={picked}
      onView={setPicked}
      clock={clock}
      period={linePeriod}
      choices={choices}
      loadedAt={!uis && loads > 0 ? loadedAt : null}
      notes={notes}
      savedBy={uis ? '의사랑 PC' : '비트 PC'}
      status={
        !uis || (uisShare && savedAt !== null)
          ? null
          : uisShare && (loads === 0 || uisMerged.fromStore)
            ? uisStoreItem({ state: uisCaps.state, missing: uisCaps.missing, covers: uisPaper })
            : uisMergeItem({ state: uisCaps.state, missing: uisCaps.missing, mergedAt: uisMerged.mergedAt })
      }
      {...(loadRow || pullUi.small !== null ? {} : { card: { label: '거르기', className: FILTER_CARD } })}
    />
  )
  const mergeBox = (
    <UisMergeBox
      look={uisCaps.state === 'ok' ? 'folded' : 'open'}
      periodName={period.name}
      rows={uisCaps.rows}
      merge={uisMerged}
      onCopy={copyText}
      onNotice={say}
    />
  )
  const emptyFirst = pullUi.first(mergeBox)
  // 통계 바탕(first90 AC-4411.1): 맨 바깥 표시 하나만 둔다(회색은 globals.css의 #main:has(이 표시)가 칠한다)
  const screen = (
    <div data-st-canvas="">
      {/* 머리말 오른쪽 세로 칸(ui-mockb AC-17205.1): 기간 글 · 비교 글 · 비트 PC(도우미 준비 · 보는 중 아님 · 의사랑 아님)면 주 단추 [이 기간 불러오기]
          = 지금 기간 줄 단추와 같은 일(AC-10027.7, 지금 보는 기간 · 오늘 진료 끝 값) */}
      <PageHeadline
        size="hero"
        className="max-md:flex-col max-md:items-stretch max-md:[&>:last-child]:items-stretch"
        eyebrow={visits === null ? undefined : `통계　·　${periodLabel}`}
        aside={<PeriodHead period={linePeriod} canLoad={loadable} loading={job === 'bit'} onLoad={() => loadFromBit(closeToday, 'view')} action={pullUi.button} />}
      >
        {visits === null ? (
          '통계'
        ) : (
          <>
            내원은 총 <Accent><CountUp value={visits} />건</Accent>이에요.
          </>
        )}
      </PageHeadline>
      {/* 거르기 카드 하나(시안 B .filters, AC-17205.1): 왼쪽 기간 · 비교 칸(PeriodLine) / 오른쪽 왼쪽 선 불러오기 칸(오늘 진료 끝 · [이 기간 불러오기] · [더 불러오기] · 설명).
          두 칸이 다 들지 않는 좁은 PC 창(1200px 미만)은 위아래로 쌓는다(FILTER_GRID).
          불러오기 칸은 비트 의원이고 보는 중이 아닐 때만(지금 불러오기 줄과 같은 조건)이고, 파일을 끌어다 놓는 자리도 그대로 그 칸이다.
          불러오기 칸이 없으면(의사랑 · 보는 중 · 데스크) 기간 칸 하나가 곧 거르기 카드다 — 합치기 칸은 지금처럼 기간 칸 바로 아래 */}
      {loadRow ? (
        <section aria-label="거르기" className={`${FILTER_CARD} ${FILTER_GRID}`}>
          {periodLine}
          <section aria-label="불러오기" className={LOAD_COLUMN} {...dropping}>
            <LoadControls
              state={state}
              helloError={helloError}
              today={today}
              range={range}
              job={job}
              closeToday={closeToday}
              onCloseToday={setCloseToday}
              onLoad={(span) => loadFromBit(closeToday, span)}
              onFiles={takeFiles}
              onRetry={() => {
                setActionError((c) => (c === 'E-BRIDGE-DISCONNECTED' ? null : c))
                retry()
              }}
            />
            {state === 'ready' && <LoadHints today={today} range={range} closeToday={closeToday} cover={spanOf(period)} />}
          </section>
        </section>
      ) : pullUi.small !== null ? (
        <section aria-label="거르기" className={`${FILTER_CARD} ${FILTER_GRID}`}>
          {periodLine}
          <section aria-label="불러오기" className={LOAD_COLUMN}>
            <div>{pullUi.small}</div>
            <p className="text-small text-ink-2">{`원하는 기간을 골라서 불러와요. 이미 불러온 날은 빼고 받아요.${held === null ? '' : ` 불러온 날: ${held}`}`}</p>
          </section>
        </section>
      ) : (
        periodLine
      )}
      {pullUi.panel}
      {uncovered && <UisSpanNote spans={uisSpan.spans} today={today} canPull={pullUi.shown && pullUi.away === null} onPick={pickSpan} />}
      {(uisSpan.state === 'fail' || (uis && snapOn && snap.kind === 'fail')) && (
        <div className="mt-4">
          <ErrorCard code="E-UIS-SPAN" />
        </div>
      )}
      {/* 다른 의원을 보는 중(admin-view AC-8008.1 · uis-merge AC-11101.8)이면 합치기 칸·[이어서 불러오기]·[매출만 다시 읽기]·[다시 저장]이 없다(읽기만).
          합치기 칸은 데스크 계정에도 없다(지금 의사랑 칸과 같음). 보는 범위를 합친 자료가 다 덮을 때만 접는다(AC-11102.6) */}
      <WriteOnly>
        {/* [자료 불러오기]가 있는 곳에서는 엑셀 직접 올리기를 접어 둔다(spec uis-helper AC-18112.1). 빈 화면이면 큰 안내 아래에 놓는다 */}
        {uis && !desk && !(showEmpty && emptyFirst !== null) && (pullUi.shown ? pullUi.away === null && <ManualUpload>{mergeBox}</ManualUpload> : <div className="mt-4">{mergeBox}</div>)}
        <WorkingLine job={job} progress={job === 'bit' ? (revenueLine ?? partLine) : null} />
        {run !== null && run.plan.parts.length > 1 && <LoadRunBox run={run} busy={job !== null || state !== 'ready'} onResume={resumeLoad} />}
        {revenueFailure !== null && revenueRun !== null && <RevenueFailBox failure={revenueFailure} busy={job !== null || state !== 'ready'} onRetry={rereadRevenue} />}
      </WriteOnly>
      {data.fromFile && <p className="mt-3 text-small text-ink-2">{FILE_NOTE}</p>}

      {/* 세 칸 답의 오류는 처방별 답과 번호가 다를 때만 더한다 */}
      {[actionError, answered?.error ?? null, bitAnswered?.error != null && bitAnswered.error !== answered?.error ? bitAnswered.error : null].map(
        (code, i) =>
          code !== null && (
            <div key={i} className="mt-4">
              <ErrorCard code={code} />
            </div>
          ),
      )}
      {fileFailures.map((failure, i) => (
        <div key={i} className="mt-4">
          <p className="mb-1 break-all text-small font-medium text-ink">{failure.name}</p>
          <ErrorCard code={failure.code} />
        </div>
      ))}
      {unsaved !== null && (
        <WriteOnly>
          <ErrorWithAction
            code="E-STATS-SAVE-FAILED"
            note="방금 불러온 숫자는 화면에 그대로 있어요."
            action={
              <button type="button" aria-disabled={job !== null || undefined} className={ds.button.secondarySmall} onClick={retrySave}>
                {saving ? '저장하는 중' : '다시 저장'}
              </button>
            }
          />
        </WriteOnly>
      )}
      {readFailed && (
        <ErrorWithAction
          code="E-STATS-READ-FAILED"
          note={savedUnread ? '방금 불러온 숫자는 저장했어요.' : undefined}
          action={
            <button type="button" className={ds.button.secondarySmall} onClick={data.reread}>
              다시 읽기
            </button>
          }
        />
      )}
      {incomplete !== null && <IncompleteCard note={incomplete} latest={unsaved === null ? data.latest : null} />}
      {/* 저장본 상자(AC-10006.2): 고른 열쇠 줄이 없거나 읽기 실패면 지금 BitEmpty 상자(단추 없음), 글은 누가 보나에 맞춘다 */}
      {snapNote !== null && <BitEmpty {...snapBoxText(who, snapNote)} load={false} />}
      {snapReady !== null && snapReady.stale && (
        <p role="status" className="mt-3 text-small text-ink-2">
          {savedMain(stampOf(snapReady.updatedAt))}
          {savedRest(longDate(snapReady.asOf))}
          {loadable || uis ? null : staleRest(who)}
        </p>
      )}
      {/* 확인할 기록 상자는 비트 자료 이야기다: 의사랑은 자료보다 앞부터 다닌 분의 첫 내원을 모르는 것이 늘 있는 일이라 알리지 않는다 */}
      {snapReady !== null && !uis && <SnapshotChecks who={who} checks={snapReady.checks} />}
      {showEmpty && emptyFirst}
      {showEmpty && emptyFirst === null && !uncovered && (
        <div className="mt-6">
          <p className="text-title font-semibold text-ink">{uis ? UIS_EMPTY_TITLE : '아직 저장된 통계가 없어요'}</p>
          <p className="mt-1 max-w-160 text-body text-ink-2">
            {uis ? UIS_EMPTY_BODY : '비트 PC에서 [이 기간 불러오기]를 누르거나, 비트에서 내보낸 파일을 넣으면 숫자가 채워져요. 한 번 저장하면 휴대폰에서도 볼 수 있어요.'}
          </p>
        </div>
      )}

      <StatsBoard
        view={view}
        onView={setView}
        data={boardData}
        items={report.state.items}
        renderCard={renderCard}
        renderValue={renderValue}
        onNotice={say}
        lead={{
          ...(uis && input !== null ? { patients: <UisLead periods={uisPeriods} input={input} groups={groups} /> } : {}),
          // 처방 묶음 카드(AC-10045.1): 진료·처방 탭 첫 묶음 앞, 의사랑 아님(의사랑 처방 칸에 고치기가 이미 있음)
          ...(uis
            ? {}
            : { rx: <GroupEditCard groups={groups} input={input} today={today} revision={data.revision} focusOnMount={rxFocus} onFocused={rxFocused} /> }),
        }}
        docs={docs}
        groupPick={groupPick}
        deepCount={uis ? DEEP_TAB.count : DEEP_BIT_COUNT}
        deep={
          <DeepTab
            state={!uis && deep.state === 'ready' && deep.sales.length === 0 ? wide.state : deep.state}
            sales={deep.sales}
            wide={uis ? deep.stats : wide.days}
            lastDay={lastDay}
            uis={uis}
            hospitalName={hospitalName}
            check={{ view: bitCheck.view, check: (span) => runJob('bit', () => bitCheck.check(span), { keep: true }) }}
            can={canCheck}
            busy={job !== null}
            onRetry={() => {
              deep.retry()
              wide.retry()
            }}
            onToast={say}
            side={deepSide}
            onSide={setDeepSide}
            rx={uis ? undefined : <RxPane rx={deepRx} groups={savedGroups} hospitalName={hospitalName} onToast={say} />}
            daily={uis ? undefined : <DailyPane daily={deepDaily} groups={savedGroups} hospitalName={hospitalName} onToast={say} />}
            treated={uis ? undefined : <TreatedPane treated={deepTreated} groups={savedGroups} hospitalName={hospitalName} onToast={say} />}
            again={uis ? undefined : <AgainPane again={deepAgain} groups={savedGroups} hospitalName={hospitalName} onToast={say} />}
            who={uis ? undefined : <WhoPane who={deepWho} hospitalName={hospitalName} onToast={say} />}
            course={uis ? undefined : <CoursePane course={course} can={canCheck} busy={job !== null} onCount={() => void runJob('bit', course.count, { keep: true })} onToast={say} />}
            year={uis ? undefined : <YearPane fresh={freshYear} can={canCheck} busy={job !== null} hospitalName={hospitalName} onCount={() => void runJob('bit', freshYear.count, { keep: true })} onToast={say} />}
          />
        }
        report={
          <DaysContext.Provider value={null}>
            <ReportPane
              report={report}
              main={sources}
              ytd={mainData.slices.summary.ytd}
              savedAt={savedAt}
              months={snapMonths}
              loads={loads}
              board={loads > 0 ? boardAsk : null}
              helperVersion={helperVersion}
              groups={groups}
              clinicName={hospitalName}
              customOk={loadable || uisShare}
              readOnly={readOnly}
              onToast={say}
              onSources={takeReportSources}
              skip={reportSkip}
              picks={groupPick.picks}
              uisNumbers={uis ? uisNumbers : null}
            />
            {/* 원장님 보고 문장(stats-restore AC-17703.1, 시안 ③): 보고 칸 아래 · 주차별 치료 현황 위. 칸 모양 · 단추 · 글은 옛 ReportSection 그대로이고
                빠른 기간 ↔ 고른 기간으로 바뀌면 다시 그려 처음 눌린 단추를 다시 정한다(key, AC-17703.3) */}
            <div className="mt-6">
              <StatsCard title={reportTitle(clinic.profile.honorific)} desc={uis ? UIS_REPORT_DESC : REPORT_DESC}>
                <ReportSection
                  key={pick === null ? 'quick' : 'pick'}
                  report={shownReport}
                  hospitalName={hospitalName}
                  today={today}
                  saved={data.saved}
                  pick={pick}
                  honorific={clinic.profile.honorific}
                  uis={uis}
                  pastView={pastView}
                />
              </StatsCard>
            </div>
            {/* 주차별 치료 현황 종이(AC-10043.1): 보고 칸 아래 전체 폭, 의사랑은 이 창 합친 자료가 보는 기간을 덮을 때만(uis-merge AC-11116.1). 살아 있는 종이와 저장본 종이가 바뀌면 상태를 새로 시작한다(key).
                [묶음 고치기]는 진료·처방 탭으로 옮기고 그 탭 처방 묶음 카드 제목에 초점을 둔다(AC-10043.3 · AC-10045.5) */}
            {(!uis || uisPaper) && injCard !== undefined && (
              <InjWeekSection
                key={injCard.saved === undefined ? 'live' : 'saved'}
                ask={injCard.ask}
                loads={injCard.loads}
                loadedOn={injCard.loadedOn}
                hospitalName={hospitalName}
                groups={groups.groups}
                onEditGroups={() => {
                  setRxFocus(true)
                  setView('rx')
                }}
                saved={injCard.saved}
                skip={docRow ? docSkip.skip : undefined}
                onDoctors={setPaperDocs}
                loadSales={loadInjSales}
                salesRevision={revenueSyncs}
              />
            )}
          </DaysContext.Provider>
        }
      />
      {/* 의사랑 자료로 못 센 카드 모아 보기(승인 시안 noDataBox): 카드를 그린 자료의 할 수 있는 것 표로 센다 */}
      {pullUi.shown && uisBoard !== null && <UisLacksBox caps={uisBoard.caps} />}
      <ShortNotice notice={notice} />
    </div>
  )
  // 102 카드 부품이 고른 코드를 읽고 쓰는 문맥(new-stay) — 탭 · 보고 미리 보기 카드가 함께 쓴다. 날 줄 문맥은 통계 판 카드만(보고 칸은 위에서 null)
  return (
    <StayCodesContext.Provider value={stayCodes}>
      <DaysContext.Provider value={daysView}>{screen}</DaysContext.Provider>
    </StayCodesContext.Provider>
  )
}
