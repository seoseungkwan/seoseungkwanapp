'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useClinicProfile } from '@/components/clinic/useClinicProfile'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { useReadOnly, useViewing, WriteOnly } from '@/components/shell/viewing'
import { ds } from '@/components/ui/classes'
import { UisUpload } from '@/components/uisarang/UisUpload'
import { useUisUpload } from '@/components/uisarang/useUisUpload'
import { addDays, compareYmd, todayInKorea } from '@/lib/analytics/dates'
import { addDoctorLine, readDoctorLines, removeDoctorLine } from '@/lib/storage/doctorLines'
import { readInjGroupChoice } from '@/lib/storage/injGroup'
import { saveInjWeeks } from '@/lib/storage/injWeeks'
import { readRxPicks } from '@/lib/storage/rxPicks'
import type { DateRange } from '@/types/dates'
import type { ErrorCode } from '@/types/errors'
import type { InjWeekCardInput, InjWeekSavedView } from '@/types/injWeek'
import type { PickSet } from '@/types/monthOnce'
import type { DayPayload } from '@/types/payload'
import type { BitSectionsView, DoctorLines, RxSplitView, StatsChecks, StatsLoaded } from '@/types/stats'
import { doneText, partSave, planLoad, progressText, revenueProgressText, stoppedText, type LoadPlan, type LoadSpan } from './loadPlan'
import { LoadControls, LoadHints, WorkingLine } from './LoadControls'
import { lastDayOf, type StatsChoice } from './periodPick'
import { PeriodCard } from './PeriodCard'
import { pickSetOf } from './pickSet'
import { collectInjPages, otherInjGroups, saveInjGroup, saveRowsOf, TAB_SAVE_MONTHS } from './report/injWeekSaved'
import { BitLoadContext, SnapshotBoxContext, type BitLoad } from './sections/BitEmpty'
import { longDate } from './sections/parts'
import type { ReportData } from './sections/ReportSection'
import { InnerPickContext } from './sections/RxSection'
import { StatsSections, StatsWaiting } from './sections/StatsSections'
import { useDoctorLines, type DoctorLineStore } from './sections/useDoctorLines'
import { SnapshotCheckCard } from './snapshot/SnapshotCheckCard'
import { keyOfChoice } from './snapshot/spans'
import { readFiles, type FileFailure, type FileIncomplete, type StatsJob } from './SourcePicker'
import { StatsTabBar } from './tabs/StatsTabBar'
import { bitItem, CARD_IDS, coverOf, savedItem, showDots, snapshotBox, snapshotItem, snapshotItemState, stampOf, tabsFor, type StatsTabId, type TabJump } from './tabs/statsTabs'
import { StatusLine } from './tabs/StatusLine'
import { useStatsCalendar } from './useStatsCalendar'
import { useStatsData, type SavedLatest } from './useStatsData'
import { useStatsGoals } from './useStatsGoals'
import { useStatsRevenue, type RevenueFailure } from './useStatsRevenue'
import { FOR_LOAD_LIMIT_MS, useStatsRxGroups } from './useStatsRxGroups'
import { useStatsSunap } from './useStatsSunap'
import { useInjGroupPick } from './useInjGroupPick'
import { useSavedInjWeek } from './useSavedInjWeek'
import { useSavedSnapshot } from './useSavedSnapshot'
import { UIS_EMPTY_BODY, UIS_EMPTY_TITLE } from './uisarang/texts'
import { errorCodeOf, useStatsWorker } from './useStatsWorker'
import { useWideDays } from './useWideDays'
import { DEFAULT_STATS_PERIOD, rangeOf, type StatsRange } from './view'
import { useViewSums } from './viewSums'

// 통계 화면 (stats REQ-514, 시안 docs/mockups/stats/notes.md §2·§3). 숫자·처방 이름·보고 글은 React 상태와 Worker 메모리에만 둔다(AC-514.9).
// 탭 나눠 보기(stats-tabs REQ-9101 ~ 9111, design.md §7, 시안 docs/mockups/stats-tabs): 기간 카드(PeriodCard: 기간 고르기 + 불러오기 칸) → 읽는 중 줄 → 상자·오류 카드 →
// 상태 한 줄(StatusLine) → 첫 안내 → 탭 줄(StatsTabBar) → 고른 탭 패널. 고른 탭·카드 안 탭 고르기(innerPick)는 화면 상태에만 두고 기억하지 않는다(AC-9101.4).
// 비트 전용 빈 자리 단추(BitEmpty)는 BitLoadContext로 기간 카드 [이 기간 불러오기]와 같은 일(loadFromBit(closeToday, 'view'))을 받는다(AC-9104.4)
// 처방별 신환·재진과 보고 문장은 이 화면에서 비트로 불러온 뒤에만 있다(이 화면은 서버에 저장하지 않는다). 다만 관리자 보는 중이거나 우리 병원 원장이
// 이 기기에서 비트를 불러올 수 없는 곳(휴대폰·다른 PC, stats-board REQ-10006)에서 열었으면(비트 의원, 이 창에서 안 불러옴)
// 그 병원 비트 PC의 저절로 올리기가 저장한 통째 저장본(stats-snapshot REQ-4204·REQ-4205, design.md §4)을 읽어 비트 칸 · 처방별 신환·재진 · 원장님별 진료 실은 줄 ·
// 보고 문장을 그 병원 화면과 같이 그리고, 상태 한 줄 '비트 자료' 칸 · 확인 필요 경고 카드 · 빈 자리 상자 글(SnapshotBoxContext)을 그 저장본 상태로 정한다. 읽기만 한다
// 기간은 빠른 단추 넷 또는 기간 골라 보기(stats-period REQ-1703)다. 고른 것은 상태에만 두고(처음은 최근 30일) range = rangeOf(today, choice, todayDone)
// 처방별 추세 묶음 훅은 여기서 한 번 부른다: 불러오기(묶음으로 셈)와 칸(보기·고치기)이 같은 묶음을 쓴다(treatment-trend design.md '잇기')
// 1회 신환 환자(rx-month-once AC-4303.1): 비트 불러오기는 누를 때 고른 처방을 한 번 읽어(picksForLoad) 모든 조각의 Worker 요청에 싣는다. 환자 탭 카드의 읽기와 따로다
// 예약·전환(sunap-ilji REQ-4906): 마감한 날·수납일지 Block·물리치료 묶음은 useStatsSunap이 읽고, 묶음 정의는 세 칸 묻기에 실어 Block 전환 수를 함께 받는다
// 예약(clinic-calendar AC-5907.3): 예약 탭 예약은 useStatsCalendar가 오늘 기준 최근 12달을 읽는다(통계 기간·불러오기와 상관없음)
// 알림·휴일·목표(stats-insights design.md '자료 흐름'): useWideDays가 오늘 앞 12달 저장된 하루 숫자를 기간 고르기와 따로 읽고(저장에 성공하거나 [다시 읽기]를 누르면
// data.revision이 늘어 다시 읽는다), useStatsGoals가 이번 달 목표와 오늘 앞 56일 하루 매출을 읽는다. 하나가 실패해도 그 칸만 오류 카드다.
// 목표 칸·월간 보고서는 data.revision과 비트 매출 읽기(sync)가 끝난 횟수가 늘 때마다 다시 읽는다: 매출은 통계 저장 뒤에 저장되므로 그 뒤 읽어야 새 총액이다(AC-6102.6·AC-6108.5)
// 매출(stats-revenue REQ-4108, design.md '화면 잇기'): 저장된 매출은 열 때 읽어 기간 요약 둘째 줄·매출 칸에 그린다(useStatsRevenue). 비트 매출은 [이 기간 불러오기]가
// 통계 조각을 모두 저장한 뒤에만 같은 일 안에서 통계가 쥔 같은 비트 연결(useStatsWorker.revenueDays)로 읽는다. 열기만 해서는 비트에서 읽지 않는다
// 주사치료 현황 저장본(inj-save design.md §3): keepAt 조각을 저장하면 기다리지 않고 처방 든 묶음 모두(저장 묶음부터 하나씩, tab-save-all)의 가장 새 13달 장을 Worker에 물어 저장한다(서버에는 원장님 이름·숫자만).
// 이 탭에서 비트를 불러오지 않았으면 [보고] 탭을 열 때 저장본을 읽어(보는 중이면 보는 의원 것) 주차별 주사치료 현황 카드를 저장본으로 그린다

const FILE_NOTE = '파일 자료는 처방이 없는 접수와 같은 날 다시 접수한 건이 빠져 비트 PC 숫자보다 적을 수 있어요.' // 사용자가 승인한 문장(AC-514.7). 시안에 없다
const NOT_SAVED = '일부 기록을 확인하지 못해 저장하지 않았어요'

const NO_DAYS: readonly DayPayload[] = []

// 불러오기에 실을 고른 처방 묶음(rx-month-once AC-4303.1, design.md §4). 처방 탭 › 처방 골라 보기에서 고른 것을 서버에서 한 번 읽는다.
// 거절하지 않고 묶음 다시 읽기(forLoad)와 같은 한도(5초) 안에 늘 풀린다: 고른 처방이 없거나 읽기 실패·한도 넘김이면 null(합쳐 본 숫자 없이 센다)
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

// 처방별 표는 불러온 끝(오늘)을 넘겨 묻지 않는다. '12m'의 끝은 달 말일이라 자르지 않으면 그 달 마지막 날 말고는 { kind: 'none' }이다(AC-509.4)
function splitSpan(range: StatsRange): DateRange {
  const { from, to } = range.current
  return { from, to: compareYmd(to, range.load.to) > 0 ? range.load.to : to }
}

// 처방별 답. 어느 불러오기의 어느 기간 답인지 함께 둔다: 앞 기간·앞 불러오기의 숫자를 지금 숫자처럼 쓰지 않으려고.
// 실패도 답이다(view null + 번호). 답이 오기 전까지 화면은 "불러오는 중"이다
type SplitAnswer = DateRange & { loads: number; view: RxSplitView | null; error: ErrorCode | null }
// 비트 전용 세 칸 답(stats-bit-sections). 처방별 답처럼 어느 불러오기·어느 기간·어느 견줄 기간의 답인지 함께 둔다
// 원장님별 진료 만든 줄 저장 함수 셋(room-rx REQ-9904). 섹션 폴더는 저장소를 직접 부르지 않아 화면이 넘긴다(AC-513.9)
const DOCTOR_LINE_STORE: DoctorLineStore = { read: () => readDoctorLines(), add: (line) => addDoctorLine(line), remove: (id) => removeDoctorLine(id) }

// lines = 이 답을 센 만든 줄(원장님별 진료의 줄 번호 → 이름, room-rx AC-9905.7·AC-9905.9)
type BitAnswer = DateRange & { loads: number; prevFrom: string; prevTo: string; lines: DoctorLines; view: BitSectionsView | null; error: ErrorCode | null }

// 저장하지 않은 불러오기의 안내. 비트는 확인 건수와 "처방별·보고는 방금 불러온 숫자", 파일은 건수만이다.
// past = 지난 기간 계획(stats-view-load AC-8902.3): 보고 문장을 바꾸지 않았으므로 "처방별만 방금 불러온 숫자"다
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

// 끝난·멈춘 나눠 읽기(stats-load-range AC-3303.5·AC-3303.6). done = 저장한 조각 수, savedTo = 처음 누를 때의 저장한 끝날,
// closeToday = 처음 누를 때의 '오늘 진료 끝'([이어서 불러오기] 뒤 매출을 이 값으로 읽는다, stats-revenue design.md '화면 잇기'),
// stop = 멈춘 까닭 글('(오류 번호 …)' 또는 확인 건수 글), null이면 다 끝남. 화면 상태에만 두고 기억하지 않는다
type LoadRun = { plan: LoadPlan; done: number; savedTo: string; closeToday: boolean; stop: string | null }

// 띠 아래 상자(시안 docs/mockups/stats-load-range #result). 조각이 둘 이상일 때만 그린다. 멈춤은 [이어서 불러오기]가 남은 조각을 읽는다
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

// 매출만 실패 상자(stats-revenue AC-4108.5·기본값 13, 시안 docs/mockups/stats-revenue ?s=rev-failed): 통계 조각은 모두 저장했는데 매출 덩어리가 실패·멈춤일 때
// 띠 바로 아래(나눠 읽기 상자 다음). 오류 번호는 처음 난 것, savedTo = 전에 저장한 매출의 끝날(없으면 null).
// [매출만 다시 읽기]는 같은 불러올 기간·같은 '오늘 진료 끝'으로 매출만 다시 읽는다. 화면 상태에만 두고 기억하지 않는다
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

// 의사랑 의원(uisarang-upload AC-8812.1, design.md §10-3)의 올리기 칸 모양: 저장된 숫자가 있으면 접은 모양, 없으면 펼친 모양
type UisUploadLook = 'open' | 'folded'
type UisUploadSlot = (look: UisUploadLook) => ReactNode

export function StatsScreen({ hospitalName: myName, today }: { hospitalName: string; today: string }) {
  // 다른 의원을 보는 중(admin-view AC-8008.1)이면 칸 복사 글·보고 문장의 이름은 보는 의원 이름이다
  const viewing = useViewing()
  const hospitalName = viewing?.name ?? myName
  // 의사랑 의원(병원 정보를 읽었고 emr가 uisarang)이면 비트·파일 고르기 칸 대신 올리기 칸 자리이고 빈 글이 의사랑 글이다. 읽는 중·실패는 비트 그대로
  const clinic = useClinicProfile()
  const uis = clinic.state === 'ready' && clinic.profile.emr === 'uisarang'
  const [choice, setChoice] = useState<StatsChoice>(DEFAULT_STATS_PERIOD)
  const data = useStatsData(choice, today)
  const { todayDone } = data
  const range = useMemo(() => rangeOf(today, choice, todayDone), [today, choice, todayDone])
  const lastDay = lastDayOf(today, todayDone)
  const { state, helloError, retry, load, split, sections, injWeek, revenueDays, helperVersion } = useStatsWorker()
  const groups = useStatsRxGroups(data.input?.days ?? NO_DAYS)
  const sunap = useStatsSunap(range, groups)
  const sunapDefs = sunap.defs
  // 원장님별 진료 만든 줄(room-rx REQ-9905): 한 번 부르고, 이름·코드만 세 칸 묻기에 싣는다. 줄 내용이 같으면 같은 값이라 다시 묻지 않는다
  const doctorLines = useDoctorLines(DOCTOR_LINE_STORE)
  const linesAsked = doctorLines.asked
  const calendar = useStatsCalendar(today)
  const wide = useWideDays(today, data.revision)
  const [revenueSyncs, setRevenueSyncs] = useState(0) // 비트 매출 읽기(sync)가 끝난 횟수(AC-6102.6)
  const salesRevision = data.revision + revenueSyncs // 목표 칸·월간 보고서가 하루 매출을 다시 읽는 때(AC-6102.6·AC-6108.5)
  const goals = useStatsGoals(today, salesRevision)
  // 비트 PC가 아니면(확장 없음·휴대폰·연결 전) call이 없어 저장된 매출만 읽는다(AC-4108.7)
  const revenue = useStatsRevenue({ range, today, lastDay, call: state === 'ready' ? revenueDays : null, helperVersion })
  // 올리기 칸(uisarang-upload AC-8810.9): 저장되면 날 숫자(처방·나이대는 data.revision으로 함께)와 매출을 다시 읽는다
  const upload = useUisUpload({
    onSaved: () => {
      data.reread()
      revenue.reread()
    },
  })
  const uisUploadSlot: UisUploadSlot = (look) => (
    <div className="mt-4">
      <UisUpload look={look} upload={upload} place="stats" />
    </div>
  )
  // 다른 의원을 보는 중(admin-view AC-8025.1)이면 Block 전환·몇 번까지 받나·처방별 신환·재진을 그 의원 저장 합계로 그린다(viewSums).
  // 보는 중이 아니면 undefined라 지금과 같다. 'waiting' = 고른 달 줄을 읽는 중(처방별 답을 기다릴 때처럼 칸 전체가 기다린다)
  const sums = useViewSums(data.input, lastDay, data.revision)
  const shownSums = sums === 'waiting' ? undefined : sums

  const [job, setJob] = useState<StatsJob | null>(null)
  const [actionError, setActionError] = useState<ErrorCode | null>(null)
  const [fileFailures, setFileFailures] = useState<FileFailure[]>([])
  const [incomplete, setIncomplete] = useState<Incomplete | null>(null)
  const [report, setReport] = useState<ReportData | null>(null)
  const [splitAnswer, setSplitAnswer] = useState<SplitAnswer | null>(null)
  const [bitAnswer, setBitAnswer] = useState<BitAnswer | null>(null)
  const [loads, setLoads] = useState(0) // 비트에서 불러온 횟수. 0이면 Worker 메모리에 진료 줄이 없다
  const [savedUnread, setSavedUnread] = useState(false) // 방금 저장에 성공했고 그 뒤 아직 읽기에 성공하지 못했다(AC-514.11)
  const [partAt, setPartAt] = useState<{ plan: LoadPlan; at: number } | null>(null) // 나눠 읽는 중인 조각(읽는 중 줄, AC-3303.4)
  const [run, setRun] = useState<LoadRun | null>(null) // 끝난·멈춘 나눠 읽기(상자·이어서, AC-3303.5 ~ AC-3303.9)
  // 마지막 매출 읽기의 불러올 기간·'오늘 진료 끝'([매출만 다시 읽기]가 같은 값으로 읽는다)과 지운 매출만 실패 상자(새 불러오기를 시작하면 그때의 실패를 감춘다, 기본값 13)
  const [revenueRun, setRevenueRun] = useState<{ whole: DateRange; closeToday: boolean } | null>(null)
  const [revenueHidden, setRevenueHidden] = useState<RevenueFailure | null>(null)
  const working = useRef(false)
  // 주사치료 현황 모으기 차례(inj-save AC-8203.3): keepAt 조각을 Worker에 보내기 전에 올린다. 앞 모으기는 번호가 바뀌면 더 묻지 않고 저장하지 않는다
  const injTurn = useRef(0)
  // 화면이 내려가면(다른 탭) 앞 모으기를 멈춘다 — 남은 묶음이 끈 Worker를 다시 만들지 않게(tab-save-all AC-2701.3)
  useEffect(() => {
    const turn = injTurn
    return () => {
      turn.current += 1
    }
  }, [])
  // 기간 카드 '오늘 진료 끝'(처음 꺼짐). 빈 자리 단추도 같은 값으로 불러온다(AC-9104.4·9105.3)
  const [closeToday, setCloseToday] = useState(false)
  // 이 창에서 마지막으로 비트를 불러온 시각(진료 줄을 Worker에 남긴 조각이 온 때, 상태 한 줄 '비트 자료' 칸 AC-9106.4 (가))
  const [loadedAt, setLoadedAt] = useState<string | null>(null)
  // 같은 때의 한국 날짜(주차별 주사치료 현황 종이 머리 'YYYY-MM-DD 불러옴', inj-week AC-8403.1). 불러오기 수(loads)와 함께 넘긴다
  const [loadedOn, setLoadedOn] = useState<string | null>(null)
  // 고른 탭(처음 요약, AC-9101.4) · 카드 안 탭 고르기(seq가 늘면 그 이름 탭을 고른다) · 제목 초점을 옮길 탭(jump마다 새 값)
  const [tab, setTab] = useState<StatsTabId>('summary')
  const [innerPick, setInnerPick] = useState<{ name: string; seq: number } | null>(null)
  const [focusTo, setFocusTo] = useState<{ tab: StatsTabId } | null>(null)
  const readOnly = useReadOnly()
  // 이 기기에서 비트를 불러올 수 있음(AC-9104.5·9108.1): 연결 ready · 보는 중 아님 · 의사랑 아님
  const loadable = state === 'ready' && !readOnly && !uis
  // 이 기기에서 비트를 불러올 수 없음이 정해짐(stats-board AC-10006.1): 보는 중이거나, 연결을 확인한 답이 ready가 아님(확장 없음 · 도우미 없음 · 판 낡음 ·
  // 다른 창 · 끊김). 확인하는 중(connecting)은 아직 모르므로 넣지 않는다 — 비트 PC가 저장본을 잠깐 읽었다 끄지 않게
  const unloadable = readOnly || (state !== 'ready' && state !== 'connecting')
  // 통째 저장본(stats-snapshot AC-4204.1 · stats-board AC-10006.1): (보는 중 또는 이 기기에서 불러올 수 없음) · 비트 의원(병원 정보를 다 읽음) ·
  // 이 창에서 안 불러옴일 때만 고른 기간의 열쇠와 'all'을 읽는다. 우리 병원 원장이 휴대폰·다른 PC에서 열어도 같은 길이다(RLS가 내 병원 줄만 준다).
  // 그 밖(비트 PC · 연결 확인 중 · 의사랑 · 불러옴)은 'off'라 아래 넣기가 모두 지금 그대로다(AC-4204.6 · AC-10006.4)
  const snapOn = unloadable && !uis && loads === 0 && clinic.state === 'ready'
  const want = useMemo(() => keyOfChoice(choice, today), [choice, today])
  const snap = useSavedSnapshot(snapOn, want, today)
  const snapReady = snap.kind === 'done' && snap.key.kind === 'ready' ? snap.key : null
  // 주차별 주사치료 현황 저장본(inj-save AC-8205.1): 이 탭에서 불러온 비트 자료가 없고 병원 정보를 다 읽었고 의사랑이 아니며 [보고] 탭일 때 읽는다
  // (병원 정보를 읽는 중이면 의사랑인지 몰라 읽지 않는다). 탭을 다시 열 때마다 한 번 읽는다
  const savedInj = useSavedInjWeek(loads === 0 && clinic.state === 'ready' && !uis && tab === 'report')
  const injWho = viewing !== null ? 'admin' : 'clinic'
  // 저장본 카드의 처음 묶음(treat-week AC-1908.1·AC-1908.2): 저장본 길이면 관리자·그 병원 모두 고른 묶음을 읽는다(scope = 보는 의원 id, 아니면 빈 글).
  // 고르기 저장은 없다 — 카드 고르기는 보기만 바꾼다
  const injPick = useInjGroupPick(savedInj !== null, viewing?.hospitalId ?? '')
  const groupsState = groups.state
  const rereadGroups = groups.reread
  // [보고] 탭 카드 입력: 이 탭에서 불러왔으면 살아 있는 숫자(inj-week 그대로), 아니면 다 읽은 저장본, 둘 다 아니면 카드 없음.
  // 저장본은 고른 묶음과 그 병원 처방 묶음을 다 읽을 때까지 카드 없음, 다 되면 chosen을 함께 넘긴다(관리자·그 병원 같음).
  // 처방 묶음 읽기가 실패했으면 묶음 없음 상자 대신 그 오류 + 처방 묶음 다시 읽기(treat-week AC-1908.4). 저장본 읽기 실패가 이긴다(다시 읽기 없음)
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
  // 세 칸(환자 구성·시간대별 접수·원장님별)도 처방별과 같은 때(불러오기 횟수·기간·견줄 기간이 바뀔 때) 묻는다. 끝은 처방별처럼 불러온 끝에서 자른다.
  // 견줄 기간은 range.previous 그대로다(Worker가 범위 안일 때만 센다). 처방별 묻기보다 먼저 둔다: 같은 때 묻는 처방별이 마지막 요청으로 남는다.
  // 수납일지 묶음 정의가 있으면 함께 실어 같은 기간 Block 전환 수(sunap)를 받는다. 설정·묶음이 나중에 오거나 바뀌면 다시 묻는다(sunap-ilji AC-4906.3).
  // 만든 줄(이름·코드)도 싣는다: 줄을 더하거나 빼면 다시 묻고, 답이 올 때까지는 앞 답을 그대로 그린다(room-rx AC-9903.2·AC-9905.10)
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
  // 이 기기에서 불러오지 않았으면 null, 이 기간 답을 기다리는 동안은 'waiting'(세 칸만 제목·설명. 다른 칸은 기다리지 않는다).
  // 보는 중 통째 저장본(AC-4204.2): 다 읽었고 그 열쇠가 있으면 저장본 섹션 값, 읽는 중이면 'waiting'
  const bit = loads > 0 ? (bitAnswered === null ? 'waiting' : bitAnswered.view) : snapReady !== null ? snapReady.bit : snap.kind === 'reading' ? 'waiting' : null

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
  // 보고 칸 값: 보는 중 통째 저장본의 보고 숫자가 있으면 그것(AC-4205.1, 저장한 날 = 자료 끝 날 + 1일), 아니면 이 창에서 불러온 보고
  const shownReport: ReportData | null =
    snap.kind === 'done' && snap.report !== null
      ? {
          numbers: snap.report.numbers,
          loadedAt: clockOf(new Date(snap.report.updatedAt)),
          closedToday: false,
          saved: { stamp: stampOf(snap.report.updatedAt), day: addDays(snap.report.asOf, 1), asOf: snap.report.asOf },
        }
      : report

  // 일은 한 번에 하나다: 불러오기·파일·[다시 저장]이 겹치면 늦게 끝난 저장이 더 새 숫자를 덮을 수 있다.
  // 불러오기·파일은 앞 일의 안내를 지우고 시작한다. [다시 저장]은 하던 저장을 잇는 것이라 안내를 그대로 둔다.
  // [매출만 다시 읽기](keep)는 비트 일이지만 다른 안내를 지우지 않는다(stats-revenue design.md '화면 잇기')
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

  // 비트 불러오기는 불러올 기간의 계획(planLoad) 조각을 새것부터 하나씩 읽고 저장한다(stats-load-range REQ-3303). 조각이 하나면 지금 그대로다.
  // 처음 누를 때(start 0)와 [이어서 불러오기](멈춘 조각부터)가 같이 쓴다. closeToday는 처음 누를 때의 값이고 첫 조각(i 0)에만 가므로
  // [이어서 불러오기](start 1 이상)의 비트 요청은 늘 closeToday false다. 일은 처음부터 끝까지 'bit' 하나다.
  // 묶음은 누를 때 한 번 서버에서 다시 읽어 모든 조각이 같이 쓴다(AC-1205.7). 비트 요청은 그것을 기다리지 않는다.
  // forLoad는 거절하지 않고 5초 안에 늘 풀린다(실패·한도 넘김이면 화면의 묶음).
  // 첫 조각의 읽기 실패(runJob의 오류 카드)·확인 필요·저장 실패는 지금과 같고, 둘째부터는 다음 조각을 읽지 않고 멈춤 상자다.
  // 지난 기간 계획(stats-view-load REQ-8902)은 보고 문장을 바꾸지 않고(읽은 끝날의 숫자라 오늘 보고가 아니다) 다 끝나도 끝난 상자가 없다(멈춤 상자는 그대로).
  // 모든 조각을 저장했을 때만 참이다(그때만 매출을 읽는다, stats-revenue AC-4108.4)
  async function readParts(plan: LoadPlan, start: number, closeToday: boolean, savedTo: string): Promise<boolean> {
    const groupDefs = groups.forLoad()
    // 고른 처방 묶음도 누를 때 한 번 읽어 모든 조각이 같은 값을 쓴다(rx-month-once AC-4303.1). 비트 요청은 그것을 기다리지 않는다
    const picks = picksForLoad()
    // 수납일지 Block·물리치료 묶음 정의(누를 때 값, 없으면 null)도 실어 Worker가 날 저장 줄마다 그날 Block 전환을 센다(admin-view REQ-8018). 화면 글은 그대로다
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
        // keepAt 조각은 Worker 메모리를 바꾸므로 보내기 전에 모으기 차례를 올린다: 앞 모으기가 새 메모리의 장을 옛 장과 섞지 않는다(inj-save AC-8203.3)
        let turn: number | null = null
        if (i === plan.keepAt) {
          injTurn.current += 1
          turn = injTurn.current
        }
        try {
          // keep은 keepAt 조각만 참이라 메시지에 칸이 없다: 그 조각의 진료 줄이 Worker 메모리에 남아 처방별·세 칸이 그것으로 답한다
          view = await load({ range: part.read, today, closeToday: i === 0 && closeToday, keep: i === plan.keepAt, groups: groupDefs, sunap: sunapAtLoad, picks })
        } catch (error) {
          if (i === 0) throw error
          return stop(i, `(오류 번호 ${errorCodeOf(error)})`)
        }
        // 보고 문장은 오늘에 끝나는 첫 조각의 숫자다(지난 기간 계획은 바꾸지 않는다). 처방별·세 칸은 keepAt 조각을 읽은 뒤 한 번 묻는다
        if (i === 0 && !plan.past) setReport({ numbers: view.report, loadedAt: clockOf(new Date()), closedToday: closeToday })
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
        // 이 조각이 저장할 달·날·세 칸 합계·덮은 기간만(partSave). 조각이 하나면 Worker 값 그대로다(세 칸 합계 검사·크기는 saveStats, AC-2902.2)
        const saved = await data.save(partSave(view, part))
        setSavedUnread(saved)
        if (!saved) return i === 0 ? false : stop(i, '(오류 번호 E-STATS-SAVE-FAILED)')
        // 확인 통과 · 저장 성공한 keepAt 조각이면 기다리지 않고 주사치료 현황 장을 모아 저장한다. 실패는 조용히 버린다(inj-save AC-8203.1·AC-8203.2)
        if (turn !== null) void saveTabInjWeeks(turn).catch(() => undefined)
      }
      if (!plan.past) setRun({ plan, done: plan.parts.length, savedTo, closeToday, stop: null })
      return true
    } finally {
      setPartAt(null)
    }
  }

  // 통계 탭 비트 불러오기 때 저절로 저장(inj-save REQ-8203, design.md §3 '모으기'): Worker에 가장 새 13달 장을 한 달씩 물어 모아 저장한다.
  // 저장 묶음(inj-group AC-8303.1) = 맨 앞에서 한 번 읽은 고른 묶음 → 없으면 기본 규칙. 고른 묶음 읽기가 실패하면 던져 이번 저장은 없다(부르는 곳이 조용히 버림).
  // 처방 든 묶음 모두(tab-save-all REQ-2701): 저장 묶음 → otherInjGroups(목록 차례)를 하나씩 모아 묶음마다 저장한다. 한 묶음의 묻기·저장 실패는 그 묶음만 건너뛴다(조용히).
  // 저장 묶음이 없거나 Worker 답이 ready가 아니면 저장하지 않는다. 새 keepAt 조각이 Worker에 가면(차례가 바뀌면) 남은 묶음은 묻지도 저장하지도 않는다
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
        // 이 묶음만 건너뛴다(tab-save-all AC-2701.2) — 오류 카드·번호 없음
      }
    }
  }

  // 통계 조각을 모두 저장한 뒤 같은 일 안에서 불러올 기간 전체의 매출 빈 날을 읽고 저장한다(stats-revenue AC-4108.2). sync는 거절하지 않고 끝나면 다시 읽는다.
  // 이 불러올 기간·'오늘 진료 끝'은 [매출만 다시 읽기]가 같은 값으로 쓴다
  async function syncRevenue(whole: DateRange, closeToday: boolean) {
    setRevenueRun({ whole, closeToday })
    await syncAndCount({ whole, closeToday })
  }

  // 매출 읽기가 끝나면 이번 달 목표 칸·월간 보고서가 하루 매출을 다시 읽는다(AC-6102.6·AC-6108.5)
  async function syncAndCount(args: { whole: DateRange; closeToday: boolean }) {
    await revenue.sync(args)
    setRevenueSyncs((n) => n + 1)
  }

  const loadFromBit = (closeToday: boolean, span: LoadSpan) => {
    const plan = planLoad(today, range, span)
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

  // [매출만 다시 읽기](AC-4108.5): 통계 조각은 다시 읽지 않고 다른 안내도 지우지 않는다. 그동안 일은 'bit'라 다른 불러오기 단추가 막힌다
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

  // 요약 칸 · 알림 줄 · 예약·전환 안내 · [묶음 고치기](AC-9107.2·9102.3·9103.7): 그 탭을 고르고, 카드 안 탭 이름이 있으면 그 탭도 고른 뒤 첫 카드 제목에 초점
  const jump = useCallback((to: TabJump) => {
    setTab(to.tab)
    const inner = to.inner
    if (inner !== undefined) setInnerPick((pick) => ({ name: inner, seq: (pick?.seq ?? 0) + 1 }))
    setFocusTo({ tab: to.tab })
  }, [])
  // 그린 뒤(새 탭 패널이 보인 뒤) 제목에 초점을 옮기고 카드를 탭 줄 바로 아래로 올린다(카드 scroll-margin = TOC_SCROLL). 초점으로는 움직이지 않는다
  useEffect(() => {
    if (focusTo === null) return
    const card = document.getElementById(CARD_IDS[focusTo.tab])
    card?.querySelector('h2')?.focus({ preventScroll: true })
    card?.scrollIntoView?.({ block: 'start' })
  }, [focusTo])

  const { reading, readFailed, input, saved, unsaved, saving } = data
  // 읽기에 성공하면(어느 기간이든) "저장했어요"는 할 일을 다했다. 뒤의 읽기 실패에 돌아오지 않는다(AC-514.11)
  if (savedUnread && !reading && !readFailed) setSavedUnread(false)
  // 읽기에 실패하면 섹션을 그리지 않는다. 다만 화면이 "그대로 있어요"·"방금 불러온 숫자예요"라고 말한 숫자는 그린다(AC-514.6)
  const freshSplit = incomplete?.kind === 'bit'
  const canDraw = !readFailed || unsaved !== null || freshSplit
  const waiting = reading || (canDraw && ((loads > 0 && answered === null) || sums === 'waiting'))
  const showSections = canDraw && !waiting
  const drawn = readFailed && unsaved === null && freshSplit ? { days: [], covered: [], range } : input
  // 못 읽은 기간을 "이 기간 자료가 없어요"라고 하지 않는다. 저장하지 못한 숫자에 그 기간이 없을 때는 맞는 말이다
  const drawnSaved = readFailed ? unsaved !== null : saved
  // 불러오기 상자는 저장된 숫자를 한 번 읽어 하나도 없을 때만 펼친 채 시작한다('아직 저장된 통계가 없어요', stats-pc-ux AC-4001.4).
  // 읽는 중을 showSections로 보지 않고 input으로 본다: 처음 읽기 전(input null)은 접힘, 그 뒤 기간을 바꿔 다시 읽는 동안은 앞 답 그대로라 접혔다 펼쳐지지 않는다
  const canFold = readFailed || saved || input === null
  // 읽는 중 줄: 매출을 읽는 동안은 매출 글(AC-4108.3·기본값 12), 나눠 읽는 동안은 조각 글, 아니면 SourcePicker의 지금 글
  const revenueLine = revenue.progress === null ? null : revenueProgressText(revenue.progress.done, revenue.progress.total)
  const partLine = partAt === null ? null : progressText(partAt.plan, partAt.at)
  const revenueFailure = revenue.failure !== null && revenue.failure !== revenueHidden ? revenue.failure : null
  // 상태 한 줄(AC-9106.1): 칸을 그리고 그릴 숫자가 있을 때만(지금 띠 왼쪽 자료 글이 보이던 때). 의사랑은 '저장된 숫자' 칸만(AC-9106.5),
  // 보는 중 · 저장본을 읽는 우리 병원 화면은 그 뒤에 통째 저장본 '비트 자료' 칸(stats-snapshot AC-4204.3 · stats-board AC-10006.2)
  const statusShown = showSections && (!readFailed || unsaved !== null)
  const snapItem = snapshotItemState(snap)
  const snapshotItems = snapItem === null ? [] : [snapshotItem(snapItem)]
  const statusItems =
    !statusShown || input === null
      ? []
      : [
          savedItem({
            cover: coverOf(range, input.covered, lastDay, saved),
            latest: data.latest,
            justSaved: data.justSaved,
            unsaved: unsaved !== null,
            notSaved: incomplete !== null,
            canLoad: loadable,
          }),
          // 보는 중 · 저장본 읽기가 켜진 우리 병원 화면은 통째 저장본 '비트 자료' 칸(AC-4204.3 · AC-10006.2, 읽는 중·꺼짐이면 없음)
          ...(uis ? [] : readOnly || snapOn ? snapshotItems : [bitItem({ bit, loading: job === 'bit', bridge: state, loadedAt })]),
        ]
  // 빈 자리 단추(AC-9104.4): 이 기기에서 불러올 수 있을 때만. 기간 카드 [이 기간 불러오기]와 같은 일이고 일이 있는 동안 막힌다
  const bitLoad: BitLoad = loadable ? { onLoad: () => loadFromBit(closeToday, 'view'), busy: job !== null, loading: job === 'bit' } : null
  // 저장본 빈 자리 상자 글(AC-4204.4 · AC-10006.2): 저장본 상태와 고른 탭([보고]는 report 줄 기준)으로. 저장본이 꺼짐(비트 PC · 불러옴 등)이면 null(지금 그대로)
  const snapBox = snapshotBox(snap, tab)
  // 탭 줄(AC-9101.1·9108.1): 통계 화면은 매출·예약·전환·예약 카드를 늘 주므로 아홉 탭. 점은 이 기기에서 불러올 수 있고 이 기간 비트 답이 없을 때
  const dots = showDots(bit, loadable)
  const tabs = tabsFor({ revenue: true, sunap: true, calendar: true }).map((item) => ({ id: item.id, name: item.name, dot: item.bitDot && dots }))

  // 통계 바탕(first90 AC-4411.1, design.md 5-5 '화면 바탕'): 맨 바깥 표시 하나만 둔다. 회색은 globals.css의 #main:has(이 표시)가
  // 앱 본문 전체(넓은 화면 양옆까지)에 칠하고 인쇄는 흰 바탕이다. 음수 여백으로 덮지 않고 앱 틀(AppShell)은 고치지 않는다
  return (
    <div data-st-canvas="">
      <h1 className="text-title font-semibold text-ink">통계</h1>
      {/* 기간 카드(AC-9105.1): 불러오기 칸·끌어다 놓기는 비트 의원이고 보는 중이 아닐 때만(AC-9111.1·9111.3). 안내 줄은 연결이 ready일 때만(AC-9105.4·9105.7) */}
      <PeriodCard
        choice={choice}
        onChoose={setChoice}
        range={range}
        lastDay={lastDay}
        todayDone={todayDone}
        load={
          uis || readOnly ? undefined : (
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
          )
        }
        hints={uis || readOnly || state !== 'ready' ? undefined : <LoadHints today={today} range={range} closeToday={closeToday} />}
        onFiles={uis || readOnly ? undefined : takeFiles}
      />
      {/* 다른 의원을 보는 중(admin-view AC-8008.1)이면 올리기 칸·[이어서 불러오기]·[매출만 다시 읽기]·[다시 저장]이 없다(읽기만) */}
      <WriteOnly>
        {/* 의사랑 의원: 기간 카드 바로 아래 올리기 칸(저장된 숫자가 있으면 접음, AC-9111.1) */}
        {uis && uisUploadSlot(canFold ? 'folded' : 'open')}
        <WorkingLine job={job} progress={job === 'bit' ? (revenueLine ?? partLine) : null} />
        {/* [이어서 불러오기]는 일이 없고 비트 PC 연결이 'ready'일 때만 누를 수 있다(AC-3303.9·AC-3303.10) */}
        {run !== null && run.plan.parts.length > 1 && <LoadRunBox run={run} busy={job !== null || state !== 'ready'} onResume={resumeLoad} />}
        {/* 매출만 실패 상자(stats-revenue AC-4108.5): 나눠 읽기 상자 다음. [매출만 다시 읽기]도 일이 없고 비트 PC 연결이 'ready'일 때만 누를 수 있다 */}
        {revenueFailure !== null && revenueRun !== null && <RevenueFailBox failure={revenueFailure} busy={job !== null || state !== 'ready'} onRetry={rereadRevenue} />}
      </WriteOnly>

      {/* 세 칸 답의 오류는 처방별 답과 번호가 다를 때만 더한다(같은 번호 카드가 둘이지 않게) */}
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
              <button type="button" aria-disabled={job !== null || undefined} className={`${ds.button.secondarySmall} max-md:w-full`} onClick={retrySave}>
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
            <button type="button" className={`${ds.button.secondarySmall} max-md:w-full`} onClick={data.reread}>
              다시 읽기
            </button>
          }
        />
      )}
      {/* 저장하지 못한 숫자를 얹어 그리는 동안 아래 그래프는 "전에 저장한 숫자"가 아니다 */}
      {incomplete !== null && <IncompleteCard note={incomplete} latest={unsaved === null ? data.latest : null} />}
      <StatusLine items={statusItems} fileNote={statusShown && data.fromFile ? FILE_NOTE : null} />
      {/* 보는 중 통째 저장본에 확인 필요 건수가 있으면 상태 한 줄 아래 · 탭 줄 위 경고 카드(AC-4204.5) */}
      {snapReady !== null && <SnapshotCheckCard checks={snapReady.checks} />}
      {showSections && !readFailed && !saved && (
        <div className="mt-6">
          <p className="text-title font-semibold text-ink">{uis ? UIS_EMPTY_TITLE : '아직 저장된 통계가 없어요'}</p>
          <p className="mt-1 max-w-160 text-body text-ink-2">
            {uis ? UIS_EMPTY_BODY : '비트 PC에서 [이 기간 불러오기]를 누르거나, 비트에서 내보낸 파일을 넣으면 숫자가 채워져요. 한 번 저장하면 휴대폰에서도 볼 수 있어요.'}
          </p>
        </div>
      )}

      {/* 탭 줄(AC-9101.1·9101.8): 칸을 그리거나 기다리는 동안. 이 바깥 div의 바로 아래 자식이어야 끝까지 붙는다(작은 div 안이면 그 div가 끝날 때 떨어진다) */}
      {(showSections || waiting) && <StatsTabBar tabs={tabs} current={tab} onSelect={(id) => setTab(id as StatsTabId)} />}
      {waiting && <StatsWaiting tab={tab} range={range} lastDay={lastDay} />}
      {/* 읽는 동안에도 내려놓지 않는다: 기간을 바꿔도 열어 둔 [자세히]·처방 줄이 열린 채 새 숫자로 그려진다(시안 §5) */}
      {drawn !== null && (
        <div hidden={!showSections}>
          <BitLoadContext.Provider value={bitLoad}>
            <SnapshotBoxContext.Provider value={snapBox}>
              <InnerPickContext.Provider value={innerPick}>
                <StatsSections
                  input={drawn}
                  saved={drawnSaved}
                  // 보는 중 통째 저장본이 있으면 그 처방별 신환·재진(없으면 지금처럼 저장된 숫자 합, AC-4204.2)
                  split={snapReady?.split ?? shownSums?.split ?? answered?.view ?? null}
                  report={shownReport}
                  hospitalName={hospitalName}
                  groups={groups}
                  revision={data.revision}
                  bit={bit}
                  doctorLines={{ lines: doctorLines, asked: loads === 0 && snapReady !== null ? snapReady.lines : (bitAnswered?.lines ?? null) }}
                  revenue={{
                    state: revenue.state,
                    days: revenue.days,
                    codes: revenue.codes,
                    monthCodes: revenue.monthCodes,
                    noDayCodes: revenue.noDayCodes,
                    lastDay,
                    onReread: revenue.reread,
                  }}
                  sunap={{ closed: sunap.closed, groups: sunap.groups, onReread: sunap.reread }}
                  calendar={calendar}
                  wide={wide}
                  goals={goals}
                  salesRevision={salesRevision}
                  // 통째 저장본으로 그릴 때는 저장된 숫자 합을 넘기지 않는다(AC-4204.2)
                  sums={snapReady !== null ? undefined : shownSums}
                  tab={tab}
                  onJump={jump}
                  loadable={loadable}
                  // 주차별 주사치료 현황(inj-week design.md §6 · inj-save AC-8205.1): 이 기기에서 비트로 불러왔으면 살아 있는 숫자, 아니면 저장본
                  injWeek={injCard}
                />
              </InnerPickContext.Provider>
            </SnapshotBoxContext.Provider>
          </BitLoadContext.Provider>
        </div>
      )}
    </div>
  )
}
