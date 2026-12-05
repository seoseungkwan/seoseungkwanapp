// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider, type Viewing } from '@/components/shell/viewing'
import { addDays, compareYmd, eachDay, weekdayOf } from '@/lib/analytics/dates'
import { MIN_HELPER } from '@/lib/bridge/versions'
import { listCalendarCounts, loadCalendarSettings } from '@/lib/storage/calendar'
import { defaultProfile } from '@/lib/storage/clinicProfile'
import { loadGoal, saveGoal } from '@/lib/storage/goals'
import { readDoctorLines } from '@/lib/storage/doctorLines'
import { readInjGroupChoice, saveInjGroupChoice } from '@/lib/storage/injGroup'
import { readInjWeeks, saveInjWeeks } from '@/lib/storage/injWeeks'
import { readRxPicks } from '@/lib/storage/rxPicks'
import { readSnapshotMarks, readSnapshots, saveSnapshots } from '@/lib/storage/snapshots'
import { readCoverage, readDays, readMonths, saveStats } from '@/lib/storage/stats'
import { listStatsRxGroups, saveStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { listSunapDays, loadSunapSettings, type SunapDay } from '@/lib/storage/sunap'
import { readUisHave, readUisPeriods, saveUisPlan } from '@/lib/storage/uisarang'
import { toDayPayloads } from '@/lib/payload/toDayPayloads'
import { toMonthPayload } from '@/lib/payload/toMonthPayload'
import { nestedBoxes } from '@/testing/boxes'
import type { AnalysisResult, FileReport } from '@/types/analyze'
import type { ChromeRuntimeLike, PortLike } from '@/types/bridge'
import { DEFAULT_CAL_SETTINGS, type CalCountRow } from '@/types/calendar'
import type { ClinicReportNumbers } from '@/types/clinicReport'
import type { DateRange } from '@/types/dates'
import type { DayPayload, MonthSections } from '@/types/payload'
import type { InjCell, InjWeekAskFn, InjWeekCardInput, InjWeekMonth, InjWeekPage, InjWeekSaved, InjWeekView, StatsInjWeekRequest } from '@/types/injWeek'
import type { RevenueDayRow, RevenueDaysResult, SavedRevenueDay } from '@/types/revenue'
import type { RxGroup } from '@/types/rxGroups'
import type { SavedSnapshotRow } from '@/types/snapshot'
import type { BitSectionsView, PatientMix, RxSplitView, StatsLoaded, StatsLoadRequest, StatsSectionsRequest, StatsWorkerMessage, StatsWorkerRequest } from '@/types/stats'
import { DEFAULT_RSV_KINDS, SUNAP_TOTAL_KEYS, type SunapRates, type SunapTotals } from '@/types/sunap'
import type { UisFileResult } from '@/types/uisarang'
import { runAnalysis } from '@/workers/runAnalysis'
import { runUisarang } from '@/workers/runUisarang'
import { createStatsWorker } from '@/workers/statsClient'
import { planLoad, revenueProgressText } from './loadPlan'
import { InjWeekSection } from './report/InjWeekSection'
import { collectInjPages } from './report/injWeekSaved'
import { StatsScreen } from './StatsScreen'
import { CALENDAR_DESC } from './sections/CalendarSection'
import { StatsSections } from './sections/StatsSections'
import { composeSnapshot } from './snapshot/compose'
import { useStatsRevenue } from './useStatsRevenue'
import { pickKeyOf } from './pickSet'
import { groupKey } from './treatmentView'
import type { StatsRxGroupsView } from './useStatsRxGroups'
import { readSpan, statsRange } from './view'

// 통계 화면 (stats REQ-514, 시안 docs/mockups/stats/notes.md §2·§3). 가짜 Worker·가짜 chrome.runtime·가짜 저장으로 시험한다.
// 숫자·이름은 모두 가짜이고 이 파일 안에서만 만든다

vi.mock('@/lib/storage/stats', () => ({
  readDays: vi.fn(),
  readMonths: vi.fn(),
  readCoverage: vi.fn(),
  saveStats: vi.fn(),
}))
vi.mock('@/lib/storage/rxPicks', () => ({
  readRxPicks: vi.fn(),
  addRxPick: vi.fn(),
  removeRxPick: vi.fn(),
  clearRxPicks: vi.fn(),
}))
// 처방별 추세 묶음 저장 코드(treatment-trend). 기본은 저장된 묶음 하나다(beforeEach)
vi.mock('@/lib/storage/statsRxGroups', () => ({
  listStatsRxGroups: vi.fn(),
  saveStatsRxGroups: vi.fn(),
  StatsRxGroupStoreError: class extends Error {},
}))
vi.mock('@/workers/statsClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/workers/statsClient')>()),
  createStatsWorker: vi.fn(),
}))
vi.mock('@/workers/runAnalysis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/workers/runAnalysis')>()),
  runAnalysis: vi.fn(),
}))
// 파일 길의 묶음 0줄 채우기(fillGroupCounts)가 이 파일의 compareText를 쓰므로 나머지는 진짜다
vi.mock('@/lib/payload/toMonthPayload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/payload/toMonthPayload')>()),
  toMonthPayload: vi.fn(),
}))
vi.mock('@/lib/payload/toDayPayloads', () => ({ toDayPayloads: vi.fn() }))
// 매출 저장소 가짜(stats-revenue TASK-7). 기본 동작은 beforeEach: 어제까지 쉬는 날 줄이 저장돼 있고(금액 0 · 날 단위 처방 금액 있음), 저장하면 그 날 줄이 바뀐다
const revenueStore = vi.hoisted(() => ({ saveRange: vi.fn(), loadDays: vi.fn(), codeTotals: vi.fn(), monthCodes: vi.fn() }))
vi.mock('@/lib/storage/revenue', () => ({ createRevenueStore: vi.fn(() => revenueStore) }))
// 진짜 useStatsRevenue를 그대로 돌리고 받은 인자만 본다(first90 AC-4407.1: 도우미 판을 넘긴다)
vi.mock('./useStatsRevenue', async (importOriginal) => {
  const real = await importOriginal<typeof import('./useStatsRevenue')>()
  return { ...real, useStatsRevenue: vi.fn(real.useStatsRevenue) }
})
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn(() => ({})) }))
// 수납일지 서버 저장 가짜(sunap-ilji TASK-6). 기본은 묶음 안 고름 · 마감한 날 없음(beforeEach)
vi.mock('@/lib/storage/sunap', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/sunap')>()),
  loadSunapSettings: vi.fn(),
  listSunapDays: vi.fn(),
}))
// 예약 탭 서버 저장 가짜(clinic-calendar TASK-9). 기본은 최근 12달 예약 없음 · 기본 설정(beforeEach)
vi.mock('@/lib/storage/calendar', () => ({
  listCalendarCounts: vi.fn(),
  loadCalendarSettings: vi.fn(),
  listCalendarSlots: vi.fn(async () => []),
  listAllDay: vi.fn(async () => []),
}))
// 이번 달 목표 서버 저장 가짜(stats-insights TASK-7). 기본은 목표 없음 · 저장 성공(beforeEach)
vi.mock('@/lib/storage/goals', () => ({ loadGoal: vi.fn(), saveGoal: vi.fn() }))
// 의사랑 올리기 칸(uisarang-upload TASK-7): 병원 정보 훅은 진짜를 그대로 돌리고(지금 시험은 그대로 비트), 시험이 clinicOverride.view를 주면 그 값을 돌려준다.
// 엑셀 읽기·의사랑 저장·읽기는 잡아 두고 답을 시험이 정한다. 진짜 Worker·Supabase에 붙지 않는다
const clinicOverride = vi.hoisted(() => ({ view: null as unknown }))
vi.mock('@/components/clinic/useClinicProfile', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/components/clinic/useClinicProfile')>()
  return {
    ...real,
    useClinicProfile: (options?: { logo?: boolean }) => {
      const view = real.useClinicProfile(options)
      return clinicOverride.view === null ? view : (clinicOverride.view as typeof view)
    },
  }
})
vi.mock('@/lib/storage/uisarang', () => ({ saveUisPlan: vi.fn(), readUisHave: vi.fn(), readUisPeriods: vi.fn() }))
// 원장님별 진료 만든 줄 저장 가짜(room-rx TASK-5). 기본은 만든 줄 없음(beforeEach). 오류 꼴(DoctorLineStoreError)은 진짜다
vi.mock('@/lib/storage/doctorLines', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/doctorLines')>()),
  readDoctorLines: vi.fn(),
  addDoctorLine: vi.fn(),
  removeDoctorLine: vi.fn(),
}))
// 세 칸 묻기에 화면이 실은 값을 본다(room-rx AC-9903.2). 진짜 useStatsWorker를 그대로 돌리고 sections만 받은 인자를 적어 넘긴다.
// 감싼 함수는 진짜 sections 하나에 하나라(WeakMap) 그리기마다 새 함수가 되지 않는다(묻기 effect가 되풀이되지 않는다)
const sectionsAsked = vi.hoisted(() => ({ calls: [] as unknown[] }))
vi.mock('./useStatsWorker', async (importOriginal) => {
  const real = await importOriginal<typeof import('./useStatsWorker')>()
  type Sections = ReturnType<typeof real.useStatsWorker>['sections']
  const wrapped = new WeakMap<Sections, Sections>()
  return {
    ...real,
    useStatsWorker: () => {
      const view = real.useStatsWorker()
      let sections = wrapped.get(view.sections)
      if (sections === undefined) {
        const inner = view.sections
        sections = (request) => {
          sectionsAsked.calls.push(request)
          return inner(request)
        }
        wrapped.set(inner, sections)
      }
      return { ...view, sections }
    },
  }
})
vi.mock('@/workers/runUisarang', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/workers/runUisarang')>()), runUisarang: vi.fn() }))
// 주차별 주사치료 현황 카드(inj-week TASK-5): 진짜를 그대로 돌리고 통계 틀이 넘긴 값(불러오기 수 · 불러온 날)만 본다
vi.mock('./report/InjWeekSection', async (importOriginal) => {
  const real = await importOriginal<typeof import('./report/InjWeekSection')>()
  return { ...real, InjWeekSection: vi.fn(real.InjWeekSection) }
})
// 주사치료 현황 저장본(inj-save TASK-4): 저장·읽기 저장소는 가짜다(기본은 저장 성공 · 저장본 없음, beforeEach).
// 모으기(collectInjPages)는 기본으로 묻지 않고 바로 빈 목록이라 지금 시험의 Worker 메시지는 그대로다. 모으기 시험만 진짜를 돌린다
vi.mock('@/lib/storage/injWeeks', () => ({ saveInjWeeks: vi.fn(), readInjWeeks: vi.fn(), readInjWeekMarks: vi.fn() }))
// 고른 저장 묶음(inj-group TASK-4): 저장소는 가짜다(기본은 고른 묶음 없음 = 기본 규칙, beforeEach)
vi.mock('@/lib/storage/injGroup', () => ({ readInjGroupChoice: vi.fn(), saveInjGroupChoice: vi.fn() }))
// 통계 통째 저장본(stats-snapshot · stats-board TASK-4): 저장본 읽기가 켜지면(보는 중 · 이 기기에서 불러올 수 없는 우리 병원 화면) 저장소는 가짜다
// (기본은 저장본 없음 [], beforeEach). 진짜 Supabase에 붙지 않는다
vi.mock('@/lib/storage/snapshots', () => ({ readSnapshots: vi.fn(), saveSnapshots: vi.fn(), readSnapshotMarks: vi.fn(), SnapshotStoreError: class extends Error {} }))
vi.mock('./report/injWeekSaved', async (importOriginal) => {
  const real = await importOriginal<typeof import('./report/injWeekSaved')>()
  return { ...real, collectInjPages: vi.fn(real.collectInjPages) }
})
// 통계 화면이 [보고] 탭 카드에 넘긴 입력(injWeek)을 보려고 진짜 StatsSections를 그대로 감싼다(하는 일은 바뀌지 않는다)
vi.mock('./sections/StatsSections', async (importOriginal) => {
  const real = await importOriginal<typeof import('./sections/StatsSections')>()
  return { ...real, StatsSections: vi.fn(real.StatsSections) }
})

const TODAY = '2026-11-13' // 금요일
const HOSPITAL = '가짜정형외과의원'
const R30 = statsRange(TODAY, '30d')
const R12 = statsRange(TODAY, '12m')
const SHA = '0'.repeat(64)
const HELLO = { helperVersion: MIN_HELPER, protocol: 1, extensionVersion: '0.1.0', extensionProtocol: 1 }
const LOAD = '이 기간 불러오기' // 기간 카드 주 단추(stats-tabs AC-9105.3, 옛 [비트에서 불러오기])
const MORE = '더 불러오기' // 기간 카드 [더 불러오기] 판(AC-9105.5)
const FILE_NOTE = '파일 자료는 처방이 없는 접수와 같은 날 다시 접수한 건이 빠져 비트 PC 숫자보다 적을 수 있어요.'
const PRIVACY_LINE = '환자 개인정보는 의원 PC 밖으로 나가지 않아요. 서버에는 숫자만 저장해요.'
const BIT_AT = { at: '2026-11-13T09:42:00Z', source: 'bit' as const } // 18:42
const FILE_AT = { at: '2026-11-12T09:30:00Z', source: 'file' as const } // 11월 12일 18:30
// 처방 카드의 탭(stats-pc-ux AC-4003.1). 넷째 '몇 번까지 받나'는 비트 칸이다(stats-insights AC-6103.2, 통계 화면은 늘 bit를 준다)
const RX_TABS = ['묶음별 추세', '처방별 신환·재진', '처방 골라 보기', '몇 번까지 받나'] as const
// 탭마다 첫 카드(stats-tabs AC-9102.1, 옛 first90 AC-4411.1 큰 카드 차례): [카드 id, 카드 h2]. 카드 안 작은 칸(h3)의 이름·글은 각 칸 시험이 본다
const CARDS = [
  ['stats-patients', '환자'],
  ['stats-revenue', '매출'],
  ['stats-sunap', '예약·전환'],
  ['stats-calendar', '예약'],
  ['stats-rx', '처방'],
  ['stats-ops', '진료 운영'],
  ['stats-doctors', '원장님별'],
  ['stats-report', '원장님 보고 문장'],
] as const
// 그린 화면의 카드 자리 차례(탭 차례): 요약 자리는 늘 '평소와 다른 것' 카드다(AC-9109.1) → 탭마다 첫 카드. 환자 요약·매출 요약·이번 달 목표 카드는 요약 탭 안이라 id가 없다
const PLACES = [['stats-summary', '평소와 다른 것'], ...CARDS]
// 읽는 동안의 기다리는 자리: 고른 탭(처음 요약)의 카드 넷이고(AC-9101.8) 자리마다 "불러오는 중" 한 줄, 카드 id는 없다
const WAITING_TITLES = ['평소와 다른 것', '환자 요약', '매출 요약', '이번 달 목표']
// 이 기기에서 불러오기 전 "비트 PC에서 불러오면 보여요" 빈 자리(stats-tabs AC-9104.3): 환자 구성 · 시간대별 접수 · 원장님별 탭 하나 ·
// 처방별 신환·재진 · 몇 번까지 받나 · 보고 문장 = 여섯(옛 원장님별 · 원장님별 진료 둘이 원장님별 탭 하나가 되고 몇 번까지 받나가 더해짐).
// 신환 1명당은 저장된 매출이 있어 매출 탭이 있을 때만, Block 전환은 수납일지 묶음을 고른 때만 더해진다
const BIT_ONLY_COUNT = 6
// 서버에 저장된 처방별 추세 묶음 하나(지어낸 이름·코드)와 Worker로 가는 그 정의(열쇠·코드만)
const SAVED_GROUP: RxGroup = { id: 'g0', name: '가짜 묶음', codes: ['A100'], sortOrder: 0 }
const defsOf = (group: RxGroup) => [{ id: groupKey(group.codes), codes: group.codes }]

function day(ymd: string, patients = 10): DayPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial: false,
    totals: { patients, newPatients: 2, returning: patients - 2, unknown: 0 },
    rx: [],
    groups: [],
    revisit: { cohort: 2, within7: 1, within14: 1 },
  }
}

function numbers(period: string): ClinicReportNumbers {
  return {
    ok: true,
    period,
    totalVisits: 120,
    newPatients: 20,
    returnPatients: 100,
    totalAmount: 1000000,
    insurerAmount: 700000,
    noncoveredAmount: 300000,
    cashAmount: 100000,
    cardAmount: 200000,
    transferAmount: 0,
    treatments: { manual: 10, eswt: 5, carm: 3, sono: 2, cryo: 1 },
    laCodes: [],
    financeUnconfirmed: false,
    notes: [],
  }
}

// ── 매출(stats-revenue TASK-7) 가짜 자료. 금액·건수는 모두 지어낸 값이다 ──
const YESTERDAY = '2026-11-12'
const REVENUE_ZERO: Omit<RevenueDayRow, 'date'> = {
  visits: 0,
  newPatients: 0,
  returnVisits: 0,
  total: 0,
  insurer: 0,
  noncovered: 0,
  copay: 0,
  otherTotal: 0,
  cash: 0,
  card: 0,
  transfer: 0,
  receivableIn: 0,
  unconfirmed: false,
  splitUnconfirmed: false,
}
// 쉬는 날(접수 0건 · 금액 모두 0) 줄
const closedDay = (date: string): RevenueDayRow => ({ date, ...REVENUE_ZERO })
// 진료한 날 줄: 접수 70건 · 매출 300만 원(공단부담 150만 + 본인부담 45만 + 비급여 90만 + 기타 15만)
const workDay = (date: string): RevenueDayRow => ({
  ...closedDay(date),
  visits: 70,
  newPatients: 5,
  returnVisits: 65,
  total: 3_000_000,
  insurer: 1_500_000,
  noncovered: 900_000,
  copay: 450_000,
  otherTotal: 150_000,
  cash: 200_000,
  card: 1_100_000,
  transfer: 50_000,
})
/** 도우미 revenue.days 답: 범위의 날마다 줄 하나. withDayCodes가 거짓이면 옛 도우미(dayCodes 열쇠 없음) */
function revenueAnswer(range: DateRange, row: (date: string) => RevenueDayRow = closedDay, withDayCodes = true): RevenueDaysResult {
  const days = eachDay(range).map(row)
  return withDayCodes ? { days, codes: [], dayCodes: [] } : { days, codes: [] }
}
// 가짜 서버의 매출: 저장한 날 줄 + revenueSavedTo까지는 쉬는 날 줄(날 단위 처방 금액 있음). null이면 저장된 매출이 없다
let revenueDb = new Map<string, SavedRevenueDay>()
let revenueSavedTo: string | null = YESTERDAY
const savedRevenue = (range: DateRange): SavedRevenueDay[] =>
  eachDay(range).flatMap((date) => {
    const row = revenueDb.get(date)
    if (row !== undefined) return [row]
    return revenueSavedTo !== null && compareYmd(date, revenueSavedTo) <= 0 ? [{ ...closedDay(date), dayCodes: true }] : []
  })

const FRESH_ROW = day('2026-11-05', 77)
const LOADED: StatsLoaded = {
  range: R30.load,
  covered: { from: R30.load.from, to: '2026-11-12' },
  quality: 'valid',
  checks: { noChart: 0, duplicate: 0, noFirst: 0 },
  months: [],
  days: [FRESH_ROW],
  report: { daily: [numbers(TODAY)], monthly: [numbers('2026-11')] },
}
const INCOMPLETE: StatsLoaded = { ...LOADED, quality: 'incomplete', checks: { noChart: 3, duplicate: 1, noFirst: 2 }, months: null, days: null }
const SPLIT: RxSplitView = {
  kind: 'split',
  split: {
    from: R30.current.from,
    to: R30.current.to,
    visits: 3,
    patients: 2,
    newPatients: 1,
    returning: 1,
    lines: [{ code: 'R01', label: '가짜처방', newPatients: 1, returning: 1, total: 2 }],
    invalidCodes: 0,
  },
  days: [],
  text: '',
  headline: '가짜 머리 글',
}

// 매출 빈 날 읽기(revenue.days)의 답(stats-revenue TASK-7). 통계 조각을 모두 저장하면 화면이 같은 통로로 묻는다.
// null이면 답을 들고 있다(시험이 port.reply로 직접 답한다). 기본은 쉬는 날 줄로 바로 답한다
type RevenueReply = (range: DateRange) => { type: 'result'; data: unknown } | { type: 'error'; code: string } | null

class FakePort implements PortLike {
  sent: Record<string, unknown>[] = []
  revenueReply: RevenueReply = (range) => ({ type: 'result', data: revenueAnswer(range) })
  private messageFns: ((m: unknown) => void)[] = []
  private disconnectFns: (() => void)[] = []
  onMessage = { addListener: (fn: (m: unknown) => void) => void this.messageFns.push(fn) }
  onDisconnect = { addListener: (fn: () => void) => void this.disconnectFns.push(fn) }
  postMessage(m: unknown) {
    this.sent.push(m as Record<string, unknown>)
    const { id, cmd, args } = m as { id?: unknown; cmd?: unknown; args?: unknown }
    if (cmd !== 'revenue.days') return
    const answer = this.revenueReply(args as DateRange)
    if (answer !== null) queueMicrotask(() => this.reply({ v: 1, id, ...answer }))
  }
  disconnect() {}
  reply(m: unknown) {
    for (const fn of this.messageFns) fn(m)
  }
  last() {
    return this.sent[this.sent.length - 1]!
  }
  fireDisconnect() {
    for (const fn of this.disconnectFns) fn()
  }
}

function fakeChrome() {
  const port = new FakePort()
  const runtime: ChromeRuntimeLike = { connect: () => port }
  vi.stubGlobal('chrome', { runtime })
  return port
}

// 답을 바로 주는 가짜 Worker
function fakeWorker(view: StatsLoaded = LOADED, split: RxSplitView = SPLIT) {
  const sent: StatsWorkerRequest[] = []
  const worker = {
    onmessage: null as ((event: MessageEvent<StatsWorkerMessage>) => void) | null,
    onerror: null,
    onmessageerror: null,
    terminate: vi.fn(),
    postMessage: vi.fn((message: StatsWorkerRequest) => {
      sent.push(message)
      const reply = (data: StatsWorkerMessage) => queueMicrotask(() => worker.onmessage?.({ data } as MessageEvent<StatsWorkerMessage>))
      if (message.type === 'load') reply({ type: 'loaded', streamId: message.streamId, view })
      if (message.type === 'split') reply({ type: 'split-result', streamId: message.streamId, view: split })
    }),
  }
  vi.mocked(createStatsWorker).mockReturnValue(worker as unknown as Worker)
  return { worker, sent }
}

type Read = Awaited<ReturnType<typeof readDays>>
const read = (rows: DayPayload[] = [], over: Partial<Read> = {}): Read => ({ rows, dropped: 0, latest: null, fromFile: false, ...over })
const answers = (byFrom: Record<string, Read>) => vi.mocked(readDays).mockImplementation(async (range) => byFrom[range.from] ?? read())
const SAVED_NOW = { [R30.current.from]: read([day('2026-11-01', 10), day('2026-11-02', 10)], { latest: BIT_AT }) }

const draw = () => render(<StatsScreen hospitalName={HOSPITAL} today={TODAY} />)
const pageText = () => document.body.textContent ?? ''
// 카드 제목(h2) → 그 카드가 든 탭(stats-tabs AC-9102.1). 탭 줄이 있으면 그 탭을 먼저 고른다(고르지 않은 탭 패널은 hidden이라 role로 찾지 못한다)
const TAB_OF_TITLE: Record<string, string> = {
  '평소와 다른 것': '요약',
  '환자 요약': '요약',
  '매출 요약': '요약',
  '이번 달 목표': '요약',
  환자: '환자',
  매출: '매출',
  '예약·전환': '예약·전환',
  예약: '예약',
  처방: '처방',
  '진료 운영': '진료 운영',
  원장님별: '원장님별',
  '원장님 보고 문장': '보고',
}
function heading(name: string) {
  const tab = TAB_OF_TITLE[name]
  if (tab !== undefined && tabBar() !== null) showTab(tab)
  return screen.queryByRole('heading', { name, level: 2 })
}
const sectionOf = (name: string) => heading(name)!.closest('section')!
// ── 통계 탭(stats-tabs TASK-12). 고르지 않은 탭 패널은 hidden이라 role로 찾지 못한다: 카드 안을 role로 보기 전에 그 탭을 고른다 ──
const TABS_NAME = '통계 나눠 보기'
const DOT_SR = ', 비트에서 불러오면 보이는 칸이 있어요' // 점 있는 탭 이름 뒤 숨은 글(AC-9108.2)
const TAB_NAMES = ['요약', '환자', '매출', '예약·전환', '예약', '처방', '진료 운영', '원장님별', '보고'] as const
// 카드 id(탭 첫 카드, statsTabs CARD_IDS) → 그 카드가 든 탭 이름
const TAB_OF: Record<string, (typeof TAB_NAMES)[number]> = {
  'stats-summary': '요약',
  'stats-patients': '환자',
  'stats-revenue': '매출',
  'stats-sunap': '예약·전환',
  'stats-calendar': '예약',
  'stats-rx': '처방',
  'stats-ops': '진료 운영',
  'stats-doctors': '원장님별',
  'stats-report': '보고',
}
// 탭 이름(점이 있으면 숨은 글이 붙는다)
const named = (name: string) => (accessible: string) => accessible === name || accessible === `${name}${DOT_SR}`
const tabBar = () => screen.queryByRole('tablist', { name: TABS_NAME })
const topTab = (name: string) => within(tabBar()!).getByRole('tab', { name: named(name) })
const tabText = (tab: Element) => (tab.textContent ?? '').replace(DOT_SR, '')
const topTabNames = () => within(tabBar()!).getAllByRole('tab').map(tabText)
const selectedTab = () => {
  const on = within(tabBar()!).getAllByRole('tab').find((tab) => tab.getAttribute('aria-selected') === 'true')
  return on === undefined ? null : tabText(on)
}
// 점 있는 탭 이름(AC-9108.1·9108.3). 점은 aria-hidden이고 이름 뒤 숨은 글이 붙는다
const dottedIn = (list: Element) => within(list as HTMLElement).queryAllByRole('tab').filter((tab) => (tab.textContent ?? '').endsWith(DOT_SR)).map(tabText)
const dottedTabs = () => dottedIn(tabBar()!)
function showTab(name: string) {
  const tab = topTab(name)
  if (tab.getAttribute('aria-selected') !== 'true') fireEvent.click(tab)
}
// 탭 패널(그린 화면만, 숨어도 DOM에 있다)
const panelOf = (id: string) => document.getElementById(`stats-panel-${id}`)!
const h2sIn = (el: Element) => [...el.querySelectorAll('h2')].map((node) => node.textContent)
const h3sIn = (el: Element) => [...el.querySelectorAll('h3')].map((node) => node.textContent)
// 바로가기 자리(카드 section). 그린 화면에만 id가 있다(기다리는 자리에는 없다). 탭 줄이 있으면 그 카드가 든 탭을 먼저 고른다
const card = (id: string) => {
  const tab = TAB_OF[id]
  if (tab !== undefined && tabBar() !== null) showTab(tab)
  return document.getElementById(id)!
}
// 기간 카드(AC-9105.1)와 그 안의 [이 기간 불러오기]. 빈 자리 상자 단추도 이름이 같아 기간 카드 안에서 찾는다
const periodCard = () => screen.getByRole('region', { name: '보는 기간과 불러오기' })
const loadButton = () => within(periodCard()).getByRole('button', { name: LOAD })
const queryLoadButton = () => within(periodCard()).queryByRole('button', { name: LOAD })
// 상태 한 줄 칸(AC-9106.1): 굵은 이름 + 글 + 흐린 뒷글
const statusItem = (name: string) => screen.queryByText(name, { selector: 'b' })?.parentElement?.textContent ?? null
// 자리 제목 = section의 aria-labelledby가 가리키는 h2
const titleOf = (el: Element) => document.getElementById(el.getAttribute('aria-labelledby') ?? '')?.textContent ?? null
// 카드 머리 줄(h2 + 옆 글 + 오른쪽 자리)
const cardHead = (id: string) => document.getElementById(card(id).getAttribute('aria-labelledby')!)!.parentElement!
// 그린 카드 자리 차례 [id, 제목](탭 패널을 가로질러 탭 차례). 숨은 탭 패널 안은 세고, 기다리는 동안 숨은 칸 묶음(hidden, 탭 패널 아님) 안은 세지 않는다
const placesShown = () =>
  [...document.querySelectorAll('section[id^="stats-"]')].filter((el) => el.closest('[hidden]:not([role="tabpanel"])') === null).map((el) => [el.id, titleOf(el)])
// 기다리는 자리(id 없음)는 h2로 찾는다
const waitingCard = (title: string) => heading(title)!.closest('section')!
// 처방 카드의 탭을 고르고(이미 골랐으면 그대로) 보이는 패널을 돌려준다. 고르지 않은 패널은 hidden이라 role로 찾지 못한다(stats-pc-ux AC-4003.2)
// 처방 탭을 먼저 고른다(stats-tabs). 카드 안 탭 이름 뒤에도 점 숨은 글이 붙을 수 있다(AC-9108.3)
function rxPanel(name: (typeof RX_TABS)[number]) {
  const tab = within(card('stats-rx')).getByRole('tab', { name: named(name) })
  if (tab.getAttribute('aria-selected') !== 'true') fireEvent.click(tab)
  return within(card('stats-rx')).getByRole('tabpanel')
}
// 그린 화면(숨은 칸 묶음이 아닌 탭 패널)이 보이고 기다리는 자리 "불러오는 중"이 없어질 때까지 본다.
// 상태 한 줄 '비트 자료' 칸의 '불러오는 중'(굵은 이름 옆 글, AC-9106.4)은 기다리는 자리가 아니다
const waitingTexts = () => screen.queryAllByText('불러오는 중').filter((el) => el.querySelector(':scope > b') === null)
const sectionsShown = () =>
  waitFor(() => {
    expect(screen.queryAllByRole('tabpanel').some((el) => el.id.startsWith('stats-panel-'))).toBe(true)
    expect(waitingTexts()).toEqual([])
  })
const periodButtons = () => within(screen.getByRole('group', { name: '기간' })).getAllByRole('button')
const pressPeriod = (name: string) => fireEvent.click(within(screen.getByRole('group', { name: '기간' })).getByRole('button', { name }))

function sayHello(port: FakePort) {
  act(() => port.reply({ v: 1, id: port.last().id, type: 'result', data: HELLO }))
}

// 통로에 온 stats.rows 요청을 끝낸다(조각은 Worker 포트로만 간다)
function finishStream(port: FakePort, chunks: string[] = []) {
  const request = port.last()
  expect(request.cmd).toBe('stats.rows')
  act(() => {
    chunks.forEach((data, seq) => port.reply({ v: 1, id: request.id, type: 'chunk', seq, data }))
    port.reply({ v: 1, id: request.id, type: 'end', count: chunks.length, bytes: 0, sha256: SHA })
  })
  return request
}

async function drawReady() {
  const port = fakeChrome()
  const fake = fakeWorker()
  draw()
  sayHello(port)
  await sectionsShown()
  return { port, fake }
}

function pressLoad(port: FakePort, chunks?: string[]) {
  fireEvent.click(loadButton())
  return finishStream(port, chunks)
}

const fileInput = () => document.querySelector('input[type="file"]') as HTMLInputElement
// [더 불러오기] 판(AC-9105.5): 넓은 불러오기 셋 · [파일 고르기]는 판 안이다. 판 안 단추를 role로 찾기 전에 연다(이미 열었으면 그대로)
const moreButton = () => within(periodCard()).getByRole('button', { name: MORE })
function openMore() {
  const toggle = moreButton()
  if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle)
}
const fakeFile = (name = '가짜환자이름.xlsx') => new File(['가짜'], name)
const OK_REPORT: FileReport = {
  index: 0,
  ok: true,
  period: { from: '2026-11-01', to: '2026-11-10' },
  range: { from: '2026-11-01', to: '2026-11-10' },
  rowCount: 3,
  skippedSummaryRows: 0,
  invalidRows: 0,
  unknownVisitRows: 0,
  staleDays: null,
}

const splitNamed = (label: string): RxSplitView =>
  SPLIT.kind === 'split' ? { ...SPLIT, split: { ...SPLIT.split, lines: [{ code: 'R01', label, newPatients: 1, returning: 1, total: 2 }] } } : SPLIT

// 처방별 답을 시험이 손으로 주는 가짜 Worker(앞뒤가 바뀌어 오는 답을 본다). 불러오기 답도 바꿀 수 있다
function handWorker(first: StatsLoaded = LOADED) {
  let view = first
  const { worker } = fakeWorker()
  const splits: string[] = []
  const send = (data: StatsWorkerMessage) => worker.onmessage?.({ data } as MessageEvent<StatsWorkerMessage>)
  worker.postMessage.mockImplementation((message: StatsWorkerRequest) => {
    if (message.type === 'load') queueMicrotask(() => send({ type: 'loaded', streamId: message.streamId, view }))
    if (message.type === 'split') splits.push(message.streamId)
  })
  return {
    splits,
    nextLoad: (next: StatsLoaded) => {
      view = next
    },
    answerSplit: (at: number, label: string) =>
      act(async () => {
        send({ type: 'split-result', streamId: splits[at]!, view: splitNamed(label) })
      }),
    failSplit: (at: number) =>
      act(async () => {
        send({ type: 'failed', streamId: splits[at]!, code: 'E-ANALYZE-FAILED' })
      }),
  }
}

const loadIsFree = () => waitFor(() => expect(loadButton().getAttribute('aria-disabled')).toBeNull())
const findLoadButton = () => within(periodCard()).findByRole('button', { name: LOAD })
// 보고 탭의 보고 고르기 묶음(stats-tabs AC-9102.1: 보고 카드는 보고 탭). 탭 줄이 있으면 보고 탭을 먼저 고른다
function reportGroup() {
  if (tabBar() !== null) showTab('보고')
  return screen.getByRole('group', { name: '보고 고르기' })
}
function queryReportGroup() {
  if (tabBar() !== null) showTab('보고')
  return screen.queryByRole('group', { name: '보고 고르기' })
}
// 불러올 기간 하나로 불러오기를 누른다(stats-tabs AC-9105.3·9105.6): 지금 보는 기간 = 기간 카드 [이 기간 불러오기],
// 최근 1년·최근 2년·전체 기간 = [더 불러오기] 판 항목(누르자마자 그 기간을 불러온다)
const VIEW_SPAN = '지금 보는 기간'
function pressSpan(name: string) {
  if (name === VIEW_SPAN) {
    fireEvent.click(loadButton())
    return
  }
  openMore()
  fireEvent.click(within(periodCard()).getByRole('button', { name: `${name} 불러오기` }))
}
// 판 항목 셋(AC-9105.5)
const SPAN_ITEMS = ['최근 1년 불러오기', '최근 2년 불러오기', '전체 기간 불러오기']
const flush = () => act(async () => {})

// 불러와 첫 처방별 답까지 받은 상태
async function loadedWithSplit() {
  const port = fakeChrome()
  const hand = handWorker()
  draw()
  sayHello(port)
  await sectionsShown()
  pressLoad(port)
  await waitFor(() => expect(hand.splits).toHaveLength(1))
  await hand.answerSplit(0, '가짜처방하나')
  await screen.findByText('가짜처방하나')
  await sectionsShown()
  await loadIsFree()
  return { port, hand }
}

// 첫 저장이 실패해 [다시 저장]이 보이는 상태(저장된 10·10명 + 방금 만든 77명 = 하루 평균 32명)
async function saveFailedOnce() {
  const { port, fake } = await drawReady()
  vi.mocked(saveStats).mockRejectedValueOnce(new Error('가짜 실패'))
  pressLoad(port)
  await screen.findByRole('button', { name: '다시 저장' })
  await loadIsFree()
  return { port, fake }
}

function fileGoesWell() {
  vi.mocked(runAnalysis).mockResolvedValue({ files: [OK_REPORT], result: { quality: 'valid', skippedInvalidRows: 0 } as AnalysisResult })
  vi.mocked(toMonthPayload).mockReturnValue([])
  vi.mocked(toDayPayloads).mockReturnValue([FRESH_ROW])
}

beforeEach(() => {
  for (const fn of [readDays, readMonths, readCoverage, saveStats, createStatsWorker, runAnalysis, toMonthPayload, toDayPayloads, readRxPicks, listStatsRxGroups, saveStatsRxGroups])
    vi.mocked(fn).mockReset()
  vi.mocked(listStatsRxGroups).mockResolvedValue([SAVED_GROUP])
  vi.mocked(saveStatsRxGroups).mockImplementation(async (after) => after.map((group, i) => ({ ...group, id: group.id ?? `saved${i}` })))
  answers(SAVED_NOW)
  vi.mocked(readRxPicks).mockResolvedValue([])
  vi.mocked(readDoctorLines).mockReset()
  vi.mocked(readDoctorLines).mockResolvedValue([])
  sectionsAsked.calls.length = 0
  vi.mocked(loadSunapSettings).mockReset()
  vi.mocked(listSunapDays).mockReset()
  vi.mocked(loadSunapSettings).mockResolvedValue({ blockGroup: null, ptGroup: null, kinds: DEFAULT_RSV_KINDS })
  vi.mocked(listSunapDays).mockResolvedValue([])
  vi.mocked(listCalendarCounts).mockReset()
  vi.mocked(loadCalendarSettings).mockReset()
  vi.mocked(listCalendarCounts).mockResolvedValue([])
  vi.mocked(loadCalendarSettings).mockResolvedValue(DEFAULT_CAL_SETTINGS)
  vi.mocked(loadGoal).mockReset()
  vi.mocked(saveGoal).mockReset()
  vi.mocked(loadGoal).mockResolvedValue({ visits: null, newPatients: null, revenue: null })
  vi.mocked(saveGoal).mockResolvedValue(undefined)
  vi.mocked(readCoverage).mockResolvedValue([{ from: '2026-09-01', to: '2026-11-12' }])
  vi.mocked(saveStats).mockResolvedValue({ saved: 1 })
  for (const fn of Object.values(revenueStore)) fn.mockReset()
  revenueDb = new Map()
  revenueSavedTo = YESTERDAY
  revenueStore.loadDays.mockImplementation(async (range: DateRange) => savedRevenue(range))
  revenueStore.codeTotals.mockResolvedValue([])
  revenueStore.monthCodes.mockResolvedValue([])
  revenueStore.saveRange.mockImplementation(async (_range: DateRange, result: RevenueDaysResult) => {
    for (const row of result.days) revenueDb.set(row.date, { ...row, dayCodes: result.dayCodes !== undefined })
  })
  vi.mocked(saveInjWeeks).mockReset()
  vi.mocked(saveInjWeeks).mockResolvedValue({ saved: 0 })
  vi.mocked(readInjWeeks).mockReset()
  vi.mocked(readInjWeeks).mockResolvedValue([])
  vi.mocked(collectInjPages).mockReset()
  vi.mocked(collectInjPages).mockResolvedValue([])
  vi.mocked(readInjGroupChoice).mockReset()
  vi.mocked(readInjGroupChoice).mockResolvedValue(null)
  for (const fn of [readSnapshots, saveSnapshots, readSnapshotMarks]) vi.mocked(fn).mockReset()
  vi.mocked(readSnapshots).mockResolvedValue([])
  vi.mocked(StatsSections).mockClear()
  fakeWorker()
})

afterEach(() => {
  vi.useRealTimers()
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('AC-514.1 첫 그림', () => {
  it('AC-514.1·AC-801.2·AC-1201.2·AC-4003.1·AC-4411.1·AC-4408.2 읽는 동안 기다리는 자리는 요약 + 카드 다섯 모두 "불러오는 중"이고 머리·기간은 먼저 보인다', () => {
    vi.mocked(readDays).mockImplementation(() => new Promise(() => undefined))
    draw()
    expect(screen.getByRole('heading', { name: '통계', level: 1 })).toBeTruthy()
    expect(screen.getByRole('group', { name: '기간' })).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 2 }).map((node) => node.textContent)).toEqual(WAITING_TITLES)
    expect(screen.getAllByText('불러오는 중')).toHaveLength(WAITING_TITLES.length)
    expect(pageText()).not.toContain('아직 저장된 통계가 없어요')
  })

  it('AC-514.1·AC-513.1·AC-801.1·AC-1201.1·AC-4003.1·AC-4411.1·AC-4403.1 읽으면 요약 → 카드 다섯을 승인본 차례대로 그리고 readMonths를 쓰지 않는다', async () => {
    draw()
    await sectionsShown()
    expect(screen.queryByText('불러오는 중')).toBeNull()
    expect(placesShown()).toEqual(PLACES)
    expect(heading('처방 추세')).toBeNull()
    expect(pageText()).toContain('하루 평균 내원')
    expect(readMonths).not.toHaveBeenCalled()
  })

  it('AC-514.1 저장된 숫자가 하나도 없으면 맨 위 안내와 빈 섹션이고, 처방별·보고는 비트 PC 안내다', async () => {
    answers({})
    vi.mocked(readCoverage).mockResolvedValue([]) // 저장된 숫자가 없으면 덮은 기간도 없다
    draw()
    expect(await screen.findByText('아직 저장된 통계가 없어요')).toBeTruthy()
    expect(screen.getByText('비트 PC에서 [이 기간 불러오기]를 누르거나, 비트에서 내보낸 파일을 넣으면 숫자가 채워져요. 한 번 저장하면 휴대폰에서도 볼 수 있어요.')).toBeTruthy()
    expect(pageText()).toContain('숫자를 불러오면 이 기간의 평균 환자 수와 신환·재진이 보여요.')
    expect(screen.getAllByText('비트 PC에서 불러오면 보여요')).toHaveLength(BIT_ONLY_COUNT)
    // 상태 한 줄 저장된 숫자 칸(stats-tabs AC-9106.2, 옛 '자료: 아직 저장된 숫자가 없어요'). 이 기기는 불러올 수 없어 뒷글이 없다(AC-9106.3)
    expect(statusItem('저장된 숫자')).toBe('저장된 숫자아직 없어요')
  })

  it('AC-513.4 저장된 숫자는 있는데 고른 기간에 자료가 없으면 맨 위 안내 없이 notes §4 글이다', async () => {
    answers({ [R12.previous.from]: read([day('2025-01-05')]) })
    draw()
    await sectionsShown()
    await waitFor(() => expect(pageText()).toContain('불러온 숫자에 이 기간 자료가 없어요.'))
    expect(pageText()).not.toContain('아직 저장된 통계가 없어요')
    expect(pageText()).not.toContain('숫자를 불러오면 이 기간의')
  })

  it('AC-514.1·AC-4403.1 읽기 실패는 오류 카드 + [다시 읽기]이고 섹션을 그리지 않으며, 누르면 다시 읽어 그린다', async () => {
    vi.mocked(readDays).mockRejectedValueOnce(new Error('가짜 실패'))
    draw()
    const card = await screen.findByRole('alert')
    expect(card.textContent).toContain('오류 번호 E-STATS-READ-FAILED')
    expect(card.textContent).toContain('저장된 통계를 읽지 못했어요')
    expect(heading('환자 요약')).toBeNull()
    expect(screen.queryByRole('group', { name: '기간' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }))
    await sectionsShown()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('AC-514.2 기간 단추', () => {
  it('AC-514.2 네 단추 가운데 처음 30일만 눌림이다', async () => {
    draw()
    await sectionsShown()
    expect(periodButtons().map((button) => button.textContent)).toEqual(['최근 7일', '최근 30일', '최근 90일', '최근 12개월'])
    expect(periodButtons().map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false', 'false'])
    expect(pageText()).toContain('10월 14일 – 11월 12일 (어제까지)')
    expect(pageText()).toContain('비교: 9월 14일 – 10월 13일 (지난 30일)')
  })

  it('AC-514.2 다른 단추를 누르면 그 단추만 눌림이 되고 기간 글자와 읽는 기간이 바뀐다', async () => {
    draw()
    await sectionsShown()
    pressPeriod('최근 12개월')
    expect(periodButtons().map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false', 'true'])
    expect(pageText()).toContain('2025년 12월 – 2026년 11월 (11월은 13일까지)')
    expect(pageText()).toContain('비교: 2024년 12월 – 2025년 11월 (작년 같은 12달)')
    await sectionsShown()
    expect(readDays).toHaveBeenCalledWith({ from: R12.current.from, to: R12.current.to })
    expect(readDays).toHaveBeenCalledWith({ from: R12.previous.from, to: R12.previous.to })
  })

  it('AC-514.2 불러온 적이 없으면 Worker에 다시 계산시키지 않는다', async () => {
    const { fake } = await drawReady()
    pressPeriod('최근 90일')
    await sectionsShown()
    expect(fake.sent.some((message) => message.type === 'split')).toBe(false)
  })

  it('AC-514.2 불러온 뒤 기간을 바꾸면 Worker에 다시 계산시키고 다시 불러오지 않는다. to는 불러온 끝을 넘지 않는다', async () => {
    const { port, fake } = await drawReady()
    pressLoad(port)
    await screen.findByText('가짜처방')
    const streams = () => port.sent.filter((message) => message.cmd === 'stats.rows').length
    expect(streams()).toBe(1)
    expect(fake.sent.at(-1)).toMatchObject({ type: 'split', from: R30.current.from, to: R30.current.to })

    pressPeriod('최근 12개월')
    await waitFor(() => expect(fake.sent.at(-1)).toMatchObject({ type: 'split', from: R12.current.from, to: TODAY }))
    expect(streams()).toBe(1)
  })

  it('AC-514.2·AC-4003.1·AC-4111.1·AC-4408.2·AC-4307.1 기간을 바꿔도 열어 둔 [자세히]는 열린 채다(notes §5)', async () => {
    const R90 = statsRange(TODAY, '90d')
    answers({ ...SAVED_NOW, [R90.current.from]: read([day('2026-11-01', 10), day('2026-11-02', 10)], { latest: BIT_AT }) })
    draw()
    await sectionsShown()
    showTab('환자') // [자세히]는 환자 탭 카드 안이다(stats-tabs AC-9102.1)
    const opened = () => screen.getAllByRole('button', { name: '접기' })
    fireEvent.click(screen.getAllByRole('button', { name: '자세히' })[0]!)
    expect(opened()).toHaveLength(1)

    pressPeriod('최근 90일')
    // 보이는 기다리는 칸은 고른 탭(환자)의 카드 둘(환자 · 1회 신환 환자, rx-month-once AC-4307.1)이고 "불러오는 중"이다(stats-tabs AC-9101.8).
    // 숨은 칸 묶음 안의 매출 읽는 중 글은 세지 않는다(stats-revenue AC-4111.1)
    expect(selectedTab()).toBe('환자')
    expect(screen.getAllByText('불러오는 중').filter((node) => node.closest('[hidden]') === null)).toHaveLength(2)
    await sectionsShown()
    expect(screen.queryByText('불러오는 중')).toBeNull()
    expect(opened()).toHaveLength(1)
  })
})

describe('AC-514.3 비트에서 불러오기', () => {
  it('AC-514.3·AC-3305.2·AC-4303.1 불러올 범위로 통로 → Worker → 저장 → 표에서 다시 읽기, 그동안 단추는 막힌다', async () => {
    const { port, fake } = await drawReady()
    const reads = vi.mocked(readDays).mock.calls.length

    fireEvent.click(loadButton())
    const busy = screen.getByRole('button', { name: '불러오는 중' })
    expect(busy.getAttribute('aria-disabled')).toBe('true')
    expect(pageText()).toContain('비트 PC에서 읽는 중이에요.')
    fireEvent.click(busy)
    expect(port.sent.filter((message) => message.cmd === 'stats.rows')).toHaveLength(1)

    const request = finishStream(port)
    expect(request.args).toEqual({ from: R30.load.from, to: R30.load.to })

    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    expect(fake.sent.find((message) => message.type === 'load')).toEqual({
      type: 'load',
      streamId: request.id,
      from: R30.load.from,
      to: R30.load.to,
      today: TODAY,
      closeToday: false,
      groups: defsOf(SAVED_GROUP),
      monthOnce: { picks: null }, // 고른 처방이 없다(rx-month-once AC-4303.1)
    })
    expect(saveStats).toHaveBeenCalledWith({ months: LOADED.months, days: LOADED.days, covered: LOADED.covered, source: 'bit' })
    await waitFor(() => expect(vi.mocked(readDays).mock.calls.length).toBeGreaterThan(reads))
    await waitFor(() => expect(loadButton().getAttribute('aria-disabled')).toBeNull())
  })

  it('AC-514.3 끝나면 처방별 신환·재진과 보고 문장이 생긴다', async () => {
    const { port } = await drawReady()
    expect(screen.getAllByText('비트 PC에서 불러오면 보여요')).toHaveLength(BIT_ONLY_COUNT)
    pressLoad(port)
    expect(await screen.findByText('가짜처방')).toBeTruthy()
    await sectionsShown()
    expect(screen.queryByText('비트 PC에서 불러오면 보여요')).toBeNull()
    expect(reportGroup()).toBeTruthy()
    expect(pageText()).toContain(HOSPITAL)
    expect(pageText()).toMatch(/\d\d:\d\d까지 불러온 숫자예요\(오늘은 진료 중\)/)
  })

  it('AC-514.3 화면과 서버로 가는 값에 조각의 가짜 차트번호 글자가 없다', async () => {
    const { port } = await drawReady()
    pressLoad(port, ['가짜차트번호-0001'])
    await waitFor(() => expect(saveStats).toHaveBeenCalled())
    await screen.findByText('가짜처방')
    expect(pageText()).not.toContain('가짜차트번호')
    expect(JSON.stringify(vi.mocked(saveStats).mock.calls)).not.toContain('가짜차트번호')
  })

  it('AC-514.3 안내가 보이던 기간에서 비트 저장 성공 → 다시 읽은 fromFile false → 안내가 사라진다', async () => {
    answers({ [R30.current.from]: read([day('2026-11-01')], { latest: FILE_AT, fromFile: true }) })
    const port = fakeChrome()
    draw()
    sayHello(port)
    expect(await screen.findByText(FILE_NOTE)).toBeTruthy()

    answers({ [R30.current.from]: read([day('2026-11-01')], { latest: BIT_AT, fromFile: false }) })
    pressLoad(port)
    // 다시 읽는 동안에는 상태 한 줄이 통째로 없으니 다시 읽은 저장된 숫자 칸을 먼저 기다린다(stats-tabs AC-9106.3)
    await waitFor(() => expect(statusItem('저장된 숫자')).toContain('마지막 저장 11월 13일 18:42 · 비트 PC · 방금'))
    expect(screen.queryByText(FILE_NOTE)).toBeNull()
  })

  it('AC-514.3 통로가 번호로 실패하면 오류 카드이고 저장하지 않으며 단추가 풀린다', async () => {
    const { port } = await drawReady()
    fireEvent.click(loadButton())
    act(() => port.reply({ v: 1, id: port.last().id, type: 'error', code: 'E-STATS-TOO-BIG' }))
    const card = await screen.findByRole('alert')
    expect(card.textContent).toContain('오류 번호 E-STATS-TOO-BIG')
    expect(saveStats).not.toHaveBeenCalled()
    expect(loadButton().getAttribute('aria-disabled')).toBeNull()
  })

  it('AC-514.3 처방별 계산이 실패하면 오류 카드이고 내용을 옮기지 않는다', async () => {
    const port = fakeChrome()
    const fake = fakeWorker()
    fake.worker.postMessage.mockImplementation((message: StatsWorkerRequest) => {
      const reply = (data: StatsWorkerMessage) => queueMicrotask(() => fake.worker.onmessage?.({ data } as MessageEvent<StatsWorkerMessage>))
      if (message.type === 'load') reply({ type: 'loaded', streamId: message.streamId, view: LOADED })
      if (message.type === 'split') reply({ type: 'failed', streamId: message.streamId, code: '가짜 내용' })
    })
    draw()
    sayHello(port)
    await sectionsShown()
    pressLoad(port)
    const card = await screen.findByRole('alert')
    expect(card.textContent).toContain('오류 번호 E-ANALYZE-FAILED')
    expect(pageText()).not.toContain('가짜 내용')
  })

  it('AC-514.2 기간을 바꾼 계산이 실패하면 앞 기간 처방 숫자를 남기지 않고, 다음 기간이 성공하면 오류 카드가 사라진다', async () => {
    const port = fakeChrome()
    const fake = fakeWorker()
    let splitFails = false
    fake.worker.postMessage.mockImplementation((message: StatsWorkerRequest) => {
      const reply = (data: StatsWorkerMessage) => queueMicrotask(() => fake.worker.onmessage?.({ data } as MessageEvent<StatsWorkerMessage>))
      if (message.type === 'load') reply({ type: 'loaded', streamId: message.streamId, view: LOADED })
      if (message.type === 'split') reply(splitFails ? { type: 'failed', streamId: message.streamId, code: 'E-ANALYZE-FAILED' } : { type: 'split-result', streamId: message.streamId, view: SPLIT })
    })
    draw()
    sayHello(port)
    await sectionsShown()
    pressLoad(port)
    await screen.findByText('가짜처방')

    splitFails = true
    pressPeriod('최근 7일')
    await waitFor(() => expect(screen.queryByRole('alert')?.textContent).toContain('오류 번호 E-ANALYZE-FAILED'))
    await sectionsShown()
    expect(screen.queryByText('가짜처방')).toBeNull()

    splitFails = false
    pressPeriod('최근 90일')
    await sectionsShown()
    expect(await screen.findByText('가짜처방')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-514.6 확인 필요 안내가 있으면 앞서 저장한 "방금" 표시를 같이 쓰지 않는다', async () => {
    const port = fakeChrome()
    const fake = fakeWorker()
    let view: StatsLoaded = LOADED
    fake.worker.postMessage.mockImplementation((message: StatsWorkerRequest) => {
      const reply = (data: StatsWorkerMessage) => queueMicrotask(() => fake.worker.onmessage?.({ data } as MessageEvent<StatsWorkerMessage>))
      if (message.type === 'load') reply({ type: 'loaded', streamId: message.streamId, view })
      if (message.type === 'split') reply({ type: 'split-result', streamId: message.streamId, view: SPLIT })
    })
    draw()
    sayHello(port)
    await sectionsShown()
    pressLoad(port)
    await waitFor(() => expect(pageText()).toContain('18:42 · 비트 PC · 방금'))
    await waitFor(() => expect(loadButton().getAttribute('aria-disabled')).toBeNull())

    view = INCOMPLETE
    pressLoad(port)
    await screen.findByText('일부 기록을 확인하지 못해 저장하지 않았어요')
    await sectionsShown() // 출처 줄은 처방별 답까지 받은 뒤 보인다
    expect(pageText()).toContain('18:42 · 비트 PC · 방금 불러온 숫자는 저장하지 않았어요')
    expect(pageText()).not.toContain('비트 PC · 방금 · 방금')
  })
})

describe('AC-514.4 파일 길', () => {
  it('AC-514.4 파일을 넣으면 저장 후 readDays를 다시 불러 그 답으로 그린다(파일 숫자를 합치지 않는다)', async () => {
    fileGoesWell()
    answers({})
    draw()
    await screen.findByText('아직 저장된 통계가 없어요')

    answers({ [R30.current.from]: read([day('2026-11-05', 33)], { latest: FILE_AT, fromFile: true }) })
    fireEvent.change(fileInput(), { target: { files: [fakeFile()] } })

    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    expect(saveStats).toHaveBeenCalledWith({ months: [], days: [{ ...FRESH_ROW, groups: [{ id: groupKey(SAVED_GROUP.codes), patients: 0, newPatients: 0, returning: 0 }] }], covered: { from: '2026-11-01', to: '2026-11-10' }, source: 'file' })
    await waitFor(() => expect(pageText()).toContain('33명'))
    expect(pageText()).not.toContain('77명')
    expect(pageText()).not.toContain('아직 저장된 통계가 없어요')
    expect(readMonths).not.toHaveBeenCalled()
  })

  it('AC-514.4 파일마다 실패는 파일 이름과 오류 카드(번호)로 보이고, 이름은 저장에도 가지 않는다', async () => {
    vi.mocked(runAnalysis).mockResolvedValue({
      files: [OK_REPORT, { index: 1, ok: false, code: 'E-PARSE-EMPTY' }],
      result: { quality: 'incomplete', skippedInvalidRows: 0 } as AnalysisResult,
    })
    vi.mocked(toMonthPayload).mockReturnValue(null)
    vi.mocked(toDayPayloads).mockReturnValue(null)
    draw()
    await sectionsShown()

    fireEvent.change(fileInput(), { target: { files: [fakeFile('가짜좋은파일.xlsx'), fakeFile('가짜나쁜파일.xlsx')] } })

    expect(await screen.findByText('가짜나쁜파일.xlsx')).toBeTruthy()
    expect(pageText()).toContain('오류 번호 E-PARSE-EMPTY')
    expect(pageText()).not.toContain('가짜좋은파일.xlsx')
    expect(saveStats).not.toHaveBeenCalled()
    expect(pageText()).toContain('일부 기록을 확인하지 못해 저장하지 않았어요')
    expect(pageText()).toContain('읽지 못한 파일 1건')
  })

  it('AC-514.4 분석 자체가 실패하면 번호만 보인다', async () => {
    const { AnalyzeError } = await vi.importActual<typeof import('@/workers/runAnalysis')>('@/workers/runAnalysis')
    vi.mocked(runAnalysis).mockRejectedValue(new AnalyzeError('E-ANALYZE-TIMEOUT'))
    draw()
    await sectionsShown()
    fireEvent.change(fileInput(), { target: { files: [fakeFile()] } })
    const card = await screen.findByRole('alert')
    expect(card.textContent).toContain('오류 번호 E-ANALYZE-TIMEOUT')
  })

  it('AC-514.4·AC-9105.8 파일을 읽는 동안 불러오기·파일 고르기가 막히고, 끝나면 풀린다([더 불러오기]를 펼쳐 본다)', async () => {
    let finish: (answer: Awaited<ReturnType<typeof runAnalysis>>) => void = () => {}
    vi.mocked(runAnalysis).mockImplementation(() => new Promise((resolve) => (finish = resolve)))
    vi.mocked(toMonthPayload).mockReturnValue([])
    vi.mocked(toDayPayloads).mockReturnValue([])
    draw()
    await sectionsShown()
    openMore()
    fireEvent.change(fileInput(), { target: { files: [fakeFile()] } })
    const button = screen.getByRole('button', { name: '파일 고르기' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    await waitFor(() => expect(runAnalysis).toHaveBeenCalledTimes(1))

    await act(async () => finish({ files: [OK_REPORT], result: { quality: 'valid', skippedInvalidRows: 0 } as AnalysisResult }))
    await waitFor(() => expect(screen.getByRole('button', { name: '파일 고르기' }).getAttribute('aria-disabled')).toBeNull())
  })
})

describe('AC-514.5 연결 상태', () => {
  it('AC-514.5·AC-9105.7·AC-4403.1 확장이 없는 곳은 기간 카드에 안내가 있고 [더 불러오기]를 펼치면 파일 길이며, 저장된 숫자만 보인다', async () => {
    draw()
    await sectionsShown()
    expect(screen.getByText('비트 PC의 크롬에서 불러올 수 있어요')).toBeTruthy()
    expect(queryLoadButton()).toBeNull()
    openMore()
    expect(screen.getByRole('button', { name: '파일 고르기' })).toBeTruthy()
    expect(pageText()).toContain('하루 평균 내원')
    expect(screen.getAllByText('비트 PC에서 불러오면 보여요')).toHaveLength(BIT_ONLY_COUNT)
  })

  it('AC-514.5 도우미가 없으면 안내와 /claim/setup 링크다', async () => {
    const port = fakeChrome()
    draw()
    act(() => port.reply({ v: 1, id: port.last().id, type: 'error', code: 'E-HELPER-MISSING' }))
    await sectionsShown()
    expect(screen.getByText('이 PC에서는 아직 비트에서 불러올 수 없어요')).toBeTruthy()
    expect(screen.getByRole('link', { name: '비트 PC 연결' }).getAttribute('href')).toBe('/claim/setup')
  })

  it('AC-514.5·AC-9105.5 안심 줄은 하나이고 [더 불러오기] 판 안에 늘 있다', async () => {
    draw()
    await sectionsShown()
    expect(screen.getAllByText(PRIVACY_LINE)).toHaveLength(1)
    const panel = document.getElementById(moreButton().getAttribute('aria-controls') ?? '')
    expect(panel?.contains(screen.getByText(PRIVACY_LINE))).toBe(true)
  })
})

describe('AC-514.6 저장 실패·확인 필요', () => {
  it('AC-514.6·AC-4403.1 저장 실패 → 새 숫자를 그대로 두고 오류 카드 + [다시 저장], 누르면 같은 값을 보내고 카드가 사라진다', async () => {
    const { port } = await drawReady()
    vi.mocked(saveStats).mockRejectedValueOnce(new Error('가짜 실패'))
    const reads = vi.mocked(readDays).mock.calls.length
    pressLoad(port)

    const card = await screen.findByRole('alert')
    expect(card.textContent).toContain('통계 숫자를 저장하지 못했어요')
    expect(card.textContent).toContain('오류 번호 E-STATS-SAVE-FAILED')
    expect(pageText()).toContain('방금 불러온 숫자는 화면에 그대로 있어요.')
    await sectionsShown() // 출처 줄은 처방별 답까지 받은 뒤 보인다
    expect(statusItem('저장된 숫자')).toMatch(/ · 방금 불러온 숫자는 아직 저장하지 못했어요$/)
    // 저장된 10·10명에 방금 만든 77명을 합친 하루 평균
    await waitFor(() => expect(pageText()).toContain('32건'))
    expect(vi.mocked(readDays).mock.calls.length).toBe(reads)

    fireEvent.click(screen.getByRole('button', { name: '다시 저장' }))
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(2))
    const [first, second] = vi.mocked(saveStats).mock.calls
    expect(second?.[0]).toBe(first?.[0])
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    await waitFor(() => expect(vi.mocked(readDays).mock.calls.length).toBeGreaterThan(reads))
  })

  it('AC-514.6 품질 incomplete면 저장하지 않고 안내와 확인 건수를 보이며, 처방별·보고는 생긴다', async () => {
    const port = fakeChrome()
    fakeWorker(INCOMPLETE)
    answers({ [R30.current.from]: read([day('2026-11-01')], { latest: { at: FILE_AT.at, source: 'bit' } }) })
    draw()
    sayHello(port)
    await sectionsShown()
    pressLoad(port)

    expect(await screen.findByText('일부 기록을 확인하지 못해 저장하지 않았어요')).toBeTruthy()
    await sectionsShown() // 출처 줄은 처방별 답까지 받은 뒤 보인다
    expect(saveStats).not.toHaveBeenCalled()
    expect(pageText()).toContain('차트번호 없는 내원 3건 · 중복 내원 1건 · 첫 내원을 못 찾은 환자 2명이 있어요. 비트에서 이 기록을 고친 뒤 다시 불러와 주세요.')
    expect(pageText()).toContain('아래 그래프는 전에 저장한 숫자(11월 12일 18:30 저장)예요. 처방별 신환·재진과 보고 문장은 방금 불러온 숫자예요.')
    expect(statusItem('저장된 숫자')).toContain('마지막 저장 11월 12일 18:30 · 비트 PC · 방금 불러온 숫자는 저장하지 않았어요')
    expect(await screen.findByText('가짜처방')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '다시 저장' })).toBeNull()
  })

  it('AC-514.6 확인 건수는 0인 항목을 빼고 보인다', async () => {
    const port = fakeChrome()
    fakeWorker({ ...INCOMPLETE, checks: { noChart: 0, duplicate: 4, noFirst: 0 } })
    draw()
    sayHello(port)
    await sectionsShown()
    pressLoad(port)
    await screen.findByText('일부 기록을 확인하지 못해 저장하지 않았어요')
    expect(pageText()).toContain('중복 내원 4건이 있어요.')
    expect(pageText()).not.toContain('차트번호 없는 내원 0건')
  })

  it('AC-514.6 저장된 숫자가 없을 때의 확인 필요는 "전에 저장한 숫자"라고 하지 않는다', async () => {
    const port = fakeChrome()
    fakeWorker(INCOMPLETE)
    answers({})
    draw()
    sayHello(port)
    await screen.findByText('아직 저장된 통계가 없어요')
    pressLoad(port)
    await screen.findByText('일부 기록을 확인하지 못해 저장하지 않았어요')
    expect(pageText()).not.toContain('전에 저장한 숫자')
    expect(pageText()).toContain('처방별 신환·재진과 보고 문장은 방금 불러온 숫자예요.')
  })

  it('AC-514.6 파일 품질 incomplete도 저장하지 않고 건수를 보인다', async () => {
    vi.mocked(runAnalysis).mockResolvedValue({ files: [OK_REPORT], result: { quality: 'incomplete', skippedInvalidRows: 5 } as AnalysisResult })
    vi.mocked(toMonthPayload).mockReturnValue(null)
    vi.mocked(toDayPayloads).mockReturnValue(null)
    draw()
    await sectionsShown()
    fireEvent.change(fileInput(), { target: { files: [fakeFile()] } })
    await screen.findByText('일부 기록을 확인하지 못해 저장하지 않았어요')
    expect(saveStats).not.toHaveBeenCalled()
    expect(pageText()).toContain('확인하지 못한 줄 5건이 있어요.')
    expect(pageText()).not.toContain('처방별 신환·재진과 보고 문장은 방금 불러온 숫자예요.')
  })
})

describe('AC-514.6 읽기가 실패해도 방금 불러온 숫자는 보인다', () => {
  it('AC-514.6·AC-4403.1 읽기와 저장이 모두 실패하면 새 숫자로 섹션을 그리고 두 카드를 보인다', async () => {
    vi.mocked(readDays).mockRejectedValue(new Error('가짜 실패'))
    vi.mocked(saveStats).mockRejectedValue(new Error('가짜 실패'))
    const port = fakeChrome()
    fakeWorker()
    draw()
    sayHello(port)
    await findLoadButton()
    await screen.findByRole('alert')
    expect(heading('환자 요약')).toBeNull()

    pressLoad(port)
    await waitFor(() => expect(pageText()).toContain('오류 번호 E-STATS-SAVE-FAILED'))
    await sectionsShown()

    const cards = screen.getAllByRole('alert').map((card) => card.textContent ?? '')
    expect(cards.some((text) => text.includes('오류 번호 E-STATS-READ-FAILED'))).toBe(true)
    expect(cards.some((text) => text.includes('오류 번호 E-STATS-SAVE-FAILED'))).toBe(true)
    expect(pageText()).toContain('77명')
    expect(statusItem('저장된 숫자')).toMatch(/ · 방금 불러온 숫자는 아직 저장하지 못했어요$/)
    expect(await screen.findByText('가짜처방')).toBeTruthy()
    expect(reportGroup()).toBeTruthy()
    expect(pageText()).not.toContain('아직 저장된 통계가 없어요')
  })

  it('AC-514.6 기간을 바꾼 읽기가 실패해도 저장하지 못한 숫자를 앞 기간이 아니라 지금 기간으로 그린다', async () => {
    const port = fakeChrome()
    fakeWorker({ ...LOADED, days: [day('2026-09-01', 55)] }) // 최근 30일과 그 비교 기간 밖, 최근 90일 안
    vi.mocked(saveStats).mockRejectedValue(new Error('가짜 실패'))
    answers({})
    draw()
    sayHello(port)
    await screen.findByText('아직 저장된 통계가 없어요')
    pressLoad(port)
    await waitFor(() => expect(pageText()).toContain('오류 번호 E-STATS-SAVE-FAILED'))
    await sectionsShown()
    expect(pageText()).not.toContain('55명')

    vi.mocked(readDays).mockRejectedValue(new Error('가짜 실패'))
    pressPeriod('최근 90일')
    await waitFor(() => expect(pageText()).toContain('오류 번호 E-STATS-READ-FAILED'))
    await sectionsShown()
    expect(pageText()).toContain('55명')
    expect(pageText()).toContain('오류 번호 E-STATS-SAVE-FAILED')
  })

  it('AC-514.6 확인 필요 불러오기는 읽기가 실패해도 처방별·보고를 그리고, "전에 저장한 숫자"나 "자료가 없어요"라고 하지 않는다', async () => {
    vi.mocked(readDays).mockRejectedValue(new Error('가짜 실패'))
    const port = fakeChrome()
    fakeWorker(INCOMPLETE)
    draw()
    sayHello(port)
    await findLoadButton()
    await screen.findByRole('alert')

    pressLoad(port)
    await screen.findByText('일부 기록을 확인하지 못해 저장하지 않았어요')
    await sectionsShown()
    expect(await screen.findByText('가짜처방')).toBeTruthy()
    expect(reportGroup()).toBeTruthy()
    expect(pageText()).toContain('오류 번호 E-STATS-READ-FAILED')
    expect(pageText()).toContain('처방별 신환·재진과 보고 문장은 방금 불러온 숫자예요.')
    expect(pageText()).not.toContain('전에 저장한 숫자')
    expect(pageText()).not.toContain('아직 저장된 통계가 없어요')
    expect(pageText()).not.toContain('불러온 숫자에 이 기간 자료가 없어요.') // 못 읽었을 뿐 없다고 하지 않는다
    expect(statusItem('저장된 숫자')).toBeNull()
  })

  it('AC-514.6·AC-4403.1 확인 필요 뒤 기간을 바꾼 읽기가 실패하면 앞 기간 숫자 없이 처방별·보고만 지금 기간으로 그린다', async () => {
    const port = fakeChrome()
    fakeWorker(INCOMPLETE)
    draw()
    sayHello(port)
    await sectionsShown()
    expect(pageText()).toContain('하루 평균 내원')
    pressLoad(port)
    await screen.findByText('일부 기록을 확인하지 못해 저장하지 않았어요')
    await sectionsShown()

    vi.mocked(readDays).mockRejectedValue(new Error('가짜 실패'))
    pressPeriod('최근 90일')
    await waitFor(() => expect(pageText()).toContain('오류 번호 E-STATS-READ-FAILED'))
    await sectionsShown()
    expect(pageText()).not.toMatch(/진료한 날 \d+일/) // 앞 기간 숫자의 기간 요약이 없다(휴일에 따라 까닭 글 '저장된 진료한 날이 없어서'와 다르다)
    expect(pageText()).not.toContain('기간 합계')
    expect(pageText()).not.toContain('전에 저장한 숫자')
    expect(statusItem('저장된 숫자')).toBeNull() // 앞 기간의 출처를 지금 기간 출처처럼 보이지 않는다(상태 한 줄 없음, AC-9106.1)
    expect(pageText()).not.toContain('불러온 숫자에 이 기간 자료가 없어요.')
    expect(screen.getByText('가짜처방')).toBeTruthy()
    expect(reportGroup()).toBeTruthy()
  })

  it('AC-514.1·AC-4001.4·AC-4403.1 파일 확인 필요는 방금 불러온 처방별·보고가 없어 읽기가 실패하면 섹션을 그리지 않는다(읽기 실패는 접힌 채라 펼쳐 본다)', async () => {
    vi.mocked(readDays).mockRejectedValue(new Error('가짜 실패'))
    vi.mocked(runAnalysis).mockResolvedValue({ files: [OK_REPORT], result: { quality: 'incomplete', skippedInvalidRows: 5 } as AnalysisResult })
    vi.mocked(toMonthPayload).mockReturnValue(null)
    vi.mocked(toDayPayloads).mockReturnValue(null)
    draw()
    await screen.findByRole('alert')
    fireEvent.change(fileInput(), { target: { files: [fakeFile()] } })
    await screen.findByText('일부 기록을 확인하지 못해 저장하지 않았어요')
    openMore()
    await waitFor(() => expect(screen.getByRole('button', { name: '파일 고르기' }).getAttribute('aria-disabled')).toBeNull())
    expect(heading('환자 요약')).toBeNull()
  })

  it('AC-514.1·AC-514.3·AC-4403.1 저장에 성공했는데 다시 읽기가 실패하면 카드뿐이고, [다시 읽기]로 처방별·보고가 돌아온다', async () => {
    const port = fakeChrome()
    const hand = handWorker()
    draw()
    sayHello(port)
    await sectionsShown()
    vi.mocked(readDays).mockRejectedValue(new Error('가짜 실패'))
    pressLoad(port)
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(pageText()).toContain('오류 번호 E-STATS-READ-FAILED'))
    await loadIsFree()
    expect(screen.queryByText('불러오는 중')).toBeNull()
    await hand.answerSplit(0, '가짜처방하나')
    expect(heading('환자 요약')).toBeNull()
    expect(queryReportGroup()).toBeNull()

    answers(SAVED_NOW)
    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }))
    await sectionsShown()
    expect(screen.getByText('가짜처방하나')).toBeTruthy()
    expect(reportGroup()).toBeTruthy()
    expect(hand.splits).toHaveLength(1)
  })

  it('AC-514.1·AC-4403.1 Worker를 못 만드는 브라우저에서도 저장된 숫자는 보인다', async () => {
    vi.mocked(createStatsWorker).mockImplementation(() => {
      throw new Error('가짜 실패')
    })
    draw()
    await sectionsShown()
    expect(pageText()).toContain('하루 평균 내원')
  })
})

describe('AC-514.1 기간을 바꾼 읽기 실패', () => {
  it('AC-514.1·AC-4403.1 앞 기간 숫자를 보이지 않고 오류 카드 + [다시 읽기]이며, 누르면 다시 그린다', async () => {
    draw()
    await sectionsShown()
    vi.mocked(readDays).mockRejectedValueOnce(new Error('가짜 실패'))
    pressPeriod('최근 90일')

    const card = await screen.findByRole('alert')
    expect(card.textContent).toContain('오류 번호 E-STATS-READ-FAILED')
    expect(heading('환자 요약')).toBeNull()
    expect(screen.queryByText('불러오는 중')).toBeNull()
    expect(pageText()).not.toContain('자료:')
    expect(pageText()).not.toContain('아직 저장된 통계가 없어요')
    expect(periodButtons().map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true', 'false'])

    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }))
    await sectionsShown()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('AC-514.2 처방별 답은 그 기간·그 불러오기의 것만 쓴다', () => {
  it('AC-514.2·AC-4003.1·AC-4408.2 기간을 바꾸면 그 기간 답이 올 때까지 앞 기간 처방 숫자를 보이지 않고 기다린다', async () => {
    const { hand } = await loadedWithSplit()
    pressPeriod('최근 7일')
    await waitFor(() => expect(hand.splits).toHaveLength(2))
    await flush() // 저장된 숫자 읽기는 끝났고 처방별 답만 남았다

    expect(screen.getAllByText('불러오는 중')).toHaveLength(WAITING_TITLES.length)
    expect(screen.queryByText('가짜처방하나')).toBeNull()

    await hand.answerSplit(1, '가짜처방둘')
    await sectionsShown()
    expect(screen.getByText('가짜처방둘')).toBeTruthy()
  })

  it('AC-514.3·AC-4003.1·AC-4408.2 다시 불러오면 기간이 같아도 앞 불러오기의 처방 답을 쓰지 않고 새 답을 기다린다', async () => {
    const { port, hand } = await loadedWithSplit()
    pressLoad(port)
    await waitFor(() => expect(hand.splits).toHaveLength(2))
    await flush()

    expect(screen.queryByText('가짜처방하나')).toBeNull()
    expect(screen.getAllByText('불러오는 중').length).toBeGreaterThanOrEqual(WAITING_TITLES.length)

    await hand.answerSplit(1, '가짜처방둘')
    await loadIsFree()
    await sectionsShown()
    expect(screen.getByText('가짜처방둘')).toBeTruthy()
  })

  it('AC-514.2 앞 기간의 늦은 처방 답은 버린다', async () => {
    const { hand } = await loadedWithSplit()
    pressPeriod('최근 7일')
    await waitFor(() => expect(hand.splits).toHaveLength(2))
    pressPeriod('최근 90일')
    await waitFor(() => expect(hand.splits).toHaveLength(3))

    await hand.answerSplit(2, '가짜처방셋')
    await sectionsShown()
    expect(screen.getByText('가짜처방셋')).toBeTruthy()

    await hand.answerSplit(1, '가짜처방늦음')
    await sectionsShown()
    expect(screen.getByText('가짜처방셋')).toBeTruthy()
    expect(screen.queryByText('가짜처방늦음')).toBeNull()
  })

  it('AC-514.2 앞 기간의 늦은 실패는 버린다', async () => {
    const { hand } = await loadedWithSplit()
    pressPeriod('최근 7일')
    await waitFor(() => expect(hand.splits).toHaveLength(2))
    pressPeriod('최근 90일')
    await waitFor(() => expect(hand.splits).toHaveLength(3))

    await hand.answerSplit(2, '가짜처방셋')
    await sectionsShown()

    await hand.failSplit(1)
    await sectionsShown()
    expect(screen.getByText('가짜처방셋')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('AC-514.6 일은 한 번에 하나', () => {
  it('AC-514.6 불러오는 동안 [다시 저장]은 막히고 눌러도 보내지 않는다', async () => {
    const { port } = await saveFailedOnce()
    fireEvent.click(loadButton())

    const retry = screen.getByRole('button', { name: '다시 저장' })
    expect(retry.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(retry)
    expect(saveStats).toHaveBeenCalledTimes(1)

    finishStream(port)
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(2))
    await loadIsFree()
  })

  it('AC-514.6·AC-4001.2 다시 저장하는 동안 불러오기·파일은 막혀 새 숫자가 옛 숫자에 덮이지 않는다', async () => {
    const { port } = await saveFailedOnce()
    fileGoesWell()
    let finish: (answer: { saved: number }) => void = () => {}
    vi.mocked(saveStats).mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
    fireEvent.click(screen.getByRole('button', { name: '다시 저장' }))

    const load = loadButton()
    expect(load.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(load)
    expect(port.sent.filter((message) => message.cmd === 'stats.rows')).toHaveLength(1)

    openMore()
    expect(screen.getByRole('button', { name: '파일 고르기' }).getAttribute('aria-disabled')).toBe('true')
    fireEvent.change(fileInput(), { target: { files: [fakeFile()] } })
    expect(runAnalysis).not.toHaveBeenCalled()
    expect(pageText()).not.toContain('비트 PC에서 읽는 중이에요.')
    expect(pageText()).not.toContain('파일을 이 PC 안에서 읽는 중이에요.')

    await act(async () => finish({ saved: 1 }))
    await loadIsFree()
    expect(screen.queryByRole('button', { name: '다시 저장' })).toBeNull()
  })

  it('AC-514.6·AC-4403.1 다시 저장하는 동안 "저장하는 중"이고 다시 눌러도 한 번만 보내며 새 숫자는 그대로 보인다', async () => {
    await saveFailedOnce()
    await waitFor(() => expect(pageText()).toContain('32건'))
    let finish: (answer: { saved: number }) => void = () => {}
    vi.mocked(saveStats).mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
    fireEvent.click(screen.getByRole('button', { name: '다시 저장' }))

    const busy = screen.getByRole('button', { name: '저장하는 중' })
    expect(busy.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(busy)
    expect(saveStats).toHaveBeenCalledTimes(2)
    expect(pageText()).toContain('32건')
    expect(heading('환자 요약')).toBeTruthy()

    await act(async () => finish({ saved: 1 }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it('AC-514.6·AC-4403.1 다시 저장이 또 실패하면 카드와 새 숫자가 그대로이고 다시 누를 수 있다', async () => {
    await saveFailedOnce()
    vi.mocked(saveStats).mockRejectedValueOnce(new Error('가짜 실패'))
    fireEvent.click(screen.getByRole('button', { name: '다시 저장' }))
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(2))
    await loadIsFree()
    const retry = await screen.findByRole('button', { name: '다시 저장' })
    expect(retry.getAttribute('aria-disabled')).toBeNull()
    expect(pageText()).toContain('32건')
  })

  it('AC-514.6 저장하지 못한 숫자가 남아 있는 동안의 확인 필요는 "전에 저장한 숫자"라고 하지 않는다', async () => {
    const port = fakeChrome()
    const hand = handWorker()
    draw()
    sayHello(port)
    await sectionsShown()
    vi.mocked(saveStats).mockRejectedValueOnce(new Error('가짜 실패'))
    pressLoad(port)
    await screen.findByRole('button', { name: '다시 저장' })
    await loadIsFree()

    hand.nextLoad(INCOMPLETE)
    pressLoad(port)
    await screen.findByText('일부 기록을 확인하지 못해 저장하지 않았어요')
    expect(pageText()).not.toContain('아래 그래프는 전에 저장한 숫자')
    expect(pageText()).toContain('처방별 신환·재진과 보고 문장은 방금 불러온 숫자예요.')
    expect(saveStats).toHaveBeenCalledTimes(1)
  })

  it('AC-514.6 [다시 저장]은 확인 필요 카드를 지우지 않는다', async () => {
    const port = fakeChrome()
    const hand = handWorker()
    draw()
    sayHello(port)
    await sectionsShown()
    vi.mocked(saveStats).mockRejectedValueOnce(new Error('가짜 실패'))
    pressLoad(port)
    await screen.findByRole('button', { name: '다시 저장' })
    await loadIsFree()
    hand.nextLoad(INCOMPLETE)
    pressLoad(port)
    await screen.findByText('일부 기록을 확인하지 못해 저장하지 않았어요')
    await loadIsFree()
    vi.mocked(saveStats).mockRejectedValueOnce(new Error('가짜 실패'))
    fireEvent.click(screen.getByRole('button', { name: '다시 저장' }))
    expect(screen.queryByText('일부 기록을 확인하지 못해 저장하지 않았어요')).toBeTruthy()
    await loadIsFree()
    expect(screen.queryByText('일부 기록을 확인하지 못해 저장하지 않았어요')).toBeTruthy()
  })

  it('AC-514.3 새로 불러오면 앞 일의 오류·파일 실패·확인 필요 카드를 지운다', async () => {
    const { port } = await drawReady()
    vi.mocked(runAnalysis).mockResolvedValue({
      files: [{ index: 0, ok: false, code: 'E-PARSE-EMPTY' }, { ...OK_REPORT, index: 1 }],
      result: { quality: 'incomplete', skippedInvalidRows: 0 } as AnalysisResult,
    })
    vi.mocked(toMonthPayload).mockReturnValue(null)
    vi.mocked(toDayPayloads).mockReturnValue(null)
    fireEvent.change(fileInput(), { target: { files: [fakeFile('가짜나쁜파일.xlsx'), fakeFile('가짜좋은파일.xlsx')] } })
    await screen.findByText('가짜나쁜파일.xlsx')
    await screen.findByText('일부 기록을 확인하지 못해 저장하지 않았어요')
    await loadIsFree()

    // 불러오기를 시작하면 파일 실패·확인 필요가 바로 사라진다
    fireEvent.click(loadButton())
    expect(screen.queryByText('가짜나쁜파일.xlsx')).toBeNull()
    expect(screen.queryByText('일부 기록을 확인하지 못해 저장하지 않았어요')).toBeNull()
    expect(pageText()).not.toContain('오류 번호 E-PARSE-EMPTY')

    // 실패한 불러오기의 오류 카드는 다음 불러오기에서 사라진다
    act(() => port.reply({ v: 1, id: port.last().id, type: 'error', code: 'E-STATS-TOO-BIG' }))
    await waitFor(() => expect(pageText()).toContain('오류 번호 E-STATS-TOO-BIG'))
    await loadIsFree()
    fireEvent.click(loadButton())
    expect(pageText()).not.toContain('오류 번호 E-STATS-TOO-BIG')
  })
})

describe('AC-514.7 출처 줄과 파일 안내', () => {
  it('AC-514.7·AC-9106.2·AC-9106.3 비트 출처: 저장된 숫자 칸에 덮은 정도 · 가장 최근 시각(한국 시간) · 출처', async () => {
    draw()
    await sectionsShown()
    expect(statusItem('저장된 숫자')).toBe('저장된 숫자이 기간 모두 있어요 · 마지막 저장 11월 13일 18:42 · 비트 PC')
    expect(pageText()).not.toContain('끝난 날로 저장했어요')
  })

  it('AC-514.7·AC-9106.2·AC-9106.3 파일 출처(덮은 끝이 기간 끝 앞이면 일부만)', async () => {
    answers({ [R30.current.from]: read([day('2026-11-01')], { latest: FILE_AT, fromFile: true }) })
    vi.mocked(readCoverage).mockResolvedValue([{ from: '2026-09-01', to: '2026-11-05' }])
    draw()
    await sectionsShown()
    expect(statusItem('저장된 숫자')).toBe('저장된 숫자이 기간 일부만 있어요(30일 가운데 23일) · 마지막 저장 11월 12일 18:30 · 파일')
    expect(pageText()).not.toContain('끝난 날로 저장했어요')
  })

  it('AC-514.8·AC-9106.2 오늘까지 덮었으면(오늘 진료 끝으로 저장) 이 기간 모두 있다', async () => {
    vi.mocked(readCoverage).mockResolvedValue([{ from: '2026-09-01', to: TODAY }])
    draw()
    await sectionsShown()
    expect(statusItem('저장된 숫자')).toBe('저장된 숫자이 기간 모두 있어요 · 마지막 저장 11월 13일 18:42 · 비트 PC')
    expect(pageText()).not.toContain('끝난 날로 저장했어요')
  })

  it('AC-514.7 latest.source가 bit이어도 fromFile이 true이면 문장이 글자 그대로 보인다', async () => {
    answers({ [R30.current.from]: read([day('2026-11-01')], { latest: BIT_AT, fromFile: true }) })
    draw()
    expect(await screen.findByText(FILE_NOTE)).toBeTruthy()
    expect(statusItem('저장된 숫자')).toContain(' · 비트 PC')
  })

  it('AC-514.7 읽은 줄이 모두 비트이면(fromFile false) 보이지 않는다', async () => {
    draw()
    await sectionsShown()
    expect(screen.queryByText(FILE_NOTE)).toBeNull()
  })

  it('AC-514.7 비교 기간 읽기만 fromFile true여도 보인다', async () => {
    answers({
      [R30.current.from]: read([day('2026-11-01')], { latest: BIT_AT, fromFile: false }),
      [R30.previous.from]: read([day('2026-10-01')], { latest: FILE_AT, fromFile: true }),
    })
    draw()
    expect(await screen.findByText(FILE_NOTE)).toBeTruthy()
  })

  it('AC-514.7 파일 저장 실패로 방금 만든 숫자를 보이는 동안 보인다', async () => {
    fileGoesWell()
    vi.mocked(saveStats).mockRejectedValueOnce(new Error('가짜 실패'))
    draw()
    await sectionsShown()
    expect(screen.queryByText(FILE_NOTE)).toBeNull()
    fireEvent.change(fileInput(), { target: { files: [fakeFile()] } })
    expect(await screen.findByText(FILE_NOTE)).toBeTruthy()
    expect(statusItem('저장된 숫자')).toMatch(/ · 방금 불러온 숫자는 아직 저장하지 못했어요$/)
  })

  it('AC-514.7·AC-9106.3 latest가 null이면 마지막 저장 글만 없고, fromFile이 참이면 문장은 보인다', async () => {
    answers({ [R30.current.from]: read([day('2026-11-01')], { latest: null, fromFile: true }) })
    draw()
    expect(await screen.findByText(FILE_NOTE)).toBeTruthy()
    await sectionsShown()
    expect(statusItem('저장된 숫자')).not.toContain('마지막 저장')
    expect(pageText()).not.toContain('아직 저장된 통계가 없어요')
  })
})

describe('AC-514.8 오늘 진료 끝', () => {
  it('AC-514.8·AC-4001.3 켜고 불러오면 closeToday true로 가고 보고 날짜 줄에 진료 중이 없다', async () => {
    const { port, fake } = await drawReady()
    fireEvent.click(screen.getByRole('checkbox', { name: '오늘 진료 끝' }))
    pressLoad(port)
    await waitFor(() => expect(fake.sent.find((message) => message.type === 'load')).toMatchObject({ closeToday: true }))
    await screen.findByText('가짜처방')
    expect(pageText()).toMatch(/\d\d:\d\d까지 불러온 숫자예요/)
    expect(pageText()).not.toContain('(오늘은 진료 중)')
  })
})

describe('AC-514.9 화면 상태는 메모리에만', () => {
  it('AC-514.9 불러오고 저장해도 저장소·주소·history.state에 아무것도 넣지 않는다', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const pushState = vi.spyOn(window.history, 'pushState')
    const replaceState = vi.spyOn(window.history, 'replaceState')
    const search = window.location.search
    const pathname = window.location.pathname
    const state = window.history.state

    const { port } = await drawReady()
    pressPeriod('최근 90일')
    await sectionsShown()
    pressLoad(port)
    await screen.findByText('가짜처방')

    expect(setItem).not.toHaveBeenCalled()
    expect(pushState).not.toHaveBeenCalled()
    expect(replaceState).not.toHaveBeenCalled()
    expect(window.location.search).toBe(search)
    expect(window.location.pathname).toBe(pathname)
    expect(window.history.state).toBe(state)
  })

  it('AC-514.9 화면 조립 파일은 브라우저 저장소·주소를 쓰지 않고 lib/bridge/client를 부르지 않는다', () => {
    const ROOT = process.cwd()
    for (const name of ['StatsScreen.tsx', 'SourcePicker.tsx', 'useStatsData.ts', 'useStatsWorker.ts']) {
      const text = readFileSync(join(ROOT, 'src/components/stats', name), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|\s)\/\/.*$/gm, '$1')
      for (const word of ['localStorage', 'sessionStorage', 'indexedDB', 'history.', 'location.', 'useSearchParams', 'lib/bridge/client', 'fetch(']) {
        expect(text, `${name}: ${word}`).not.toContain(word)
      }
    }
  })
})

describe('AC-514.10 폭별 배치', () => {
  it('AC-514.10·AC-9105.1 768px 미만에서 기간 단추는 44px·같은 폭이다(기간 카드 첫 줄은 PC 화면 그대로 · 넘치면 다음 줄)', async () => {
    draw()
    await sectionsShown()
    const group = screen.getByRole('group', { name: '기간' })
    expect(group.className).toContain('max-md:grid-cols-4')
    expect(group.className).toContain('max-md:w-full')
    for (const button of periodButtons()) expect(button.className).toContain('max-md:h-11')
    expect(group.parentElement?.className).toContain('flex-wrap')
  })

  it('AC-514.10·AC-801.2·AC-4411.1·AC-4408.2 기다리는 자리는 그린 화면과 같은 차례의 요약 + 카드 다섯이고, 카드는 나란히 놓지 않고 한 줄씩 쌓는다', () => {
    vi.mocked(readDays).mockImplementation(() => new Promise(() => undefined))
    draw()
    const places = WAITING_TITLES.map(waitingCard)
    places.forEach((place, i) => {
      expect(place.textContent, WAITING_TITLES[i]).toContain('불러오는 중')
      expect(place.className, WAITING_TITLES[i]).not.toMatch(/col-span-/)
    })
    // 카드 다섯은 그린 카드와 같은 모양이다
    for (const place of places.slice(1)) expect(place.className.split(' ')).toEqual(expect.arrayContaining(['rounded-st', 'bg-surface', 'shadow-st-card']))
    expect(new Set(places.slice(1).map((place) => place.parentElement)).size).toBe(1)
  })

  it('AC-514.10 상자 안 상자가 없다', async () => {
    const { port } = await drawReady()
    pressLoad(port)
    await screen.findByText('가짜처방')
    expect(nestedBoxes(document.body)).toEqual([])
  })
})

describe('AC-514.11 저장했는데 읽지 못했을 때의 안내', () => {
  const SAVED_NOTE = '방금 불러온 숫자는 저장했어요.'
  const KEPT_NOTE = '방금 불러온 숫자는 화면에 그대로 있어요.'
  const READ_FAILED = '오류 번호 E-STATS-READ-FAILED'
  const readFails = () => vi.mocked(readDays).mockRejectedValue(new Error('가짜 실패'))
  const readFailedShown = () => waitFor(() => expect(pageText()).toContain(READ_FAILED))
  const noteShown = () => expect(screen.getByText(SAVED_NOTE)).toBeTruthy()
  const noNote = () => expect(screen.queryByText(SAVED_NOTE)).toBeNull()
  const rereadButton = () => screen.getByRole('button', { name: '다시 읽기' })

  // 비트 저장에 성공했는데 다시 읽기가 실패한 상태
  async function savedButReadFailed() {
    const { port } = await drawReady()
    readFails()
    pressLoad(port)
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    await readFailedShown()
    await loadIsFree()
    return { port }
  }

  it('AC-514.11 비트 저장 성공 뒤 읽기 실패 → 카드·[다시 읽기]·이 글', async () => {
    await savedButReadFailed()
    const card = screen.getByRole('alert')
    expect(card.textContent).toContain(READ_FAILED)
    const note = screen.getByText(SAVED_NOTE)
    expect(note.parentElement).toBe(rereadButton().parentElement)
    expect(pageText()).not.toContain(KEPT_NOTE)
  })

  it('AC-514.11 파일 저장 성공 뒤 읽기 실패 → 이 글', async () => {
    fileGoesWell()
    draw()
    await sectionsShown()
    readFails()
    fireEvent.change(fileInput(), { target: { files: [fakeFile()] } })
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    await readFailedShown()
    noteShown()
  })

  it('AC-514.11 [다시 저장] 성공 뒤 읽기 실패 → 이 글이고, 저장 실패 때의 안내와 같은 자리·같은 모양이다', async () => {
    await saveFailedOnce()
    const kept = screen.getByText(KEPT_NOTE)
    const keptTag = kept.tagName
    const keptClass = kept.className
    expect(kept.parentElement).toBe(screen.getByRole('button', { name: '다시 저장' }).parentElement)

    readFails()
    fireEvent.click(screen.getByRole('button', { name: '다시 저장' }))
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(2))
    await readFailedShown()

    const note = await screen.findByText(SAVED_NOTE)
    expect(note.tagName).toBe(keptTag)
    expect(note.className).toBe(keptClass)
    expect(note.parentElement).toBe(rereadButton().parentElement)
    expect(screen.queryByText(KEPT_NOTE)).toBeNull()
  })

  it('AC-514.11 저장 없이 처음 열 때 읽기 실패 → 이 글이 없다', async () => {
    readFails()
    draw()
    await readFailedShown()
    expect(rereadButton()).toBeTruthy()
    noNote()
  })

  it('AC-514.11 저장 실패와 읽기 실패가 함께 → "화면에 그대로 있어요"만 있고 이 글이 없다', async () => {
    readFails()
    vi.mocked(saveStats).mockRejectedValue(new Error('가짜 실패'))
    const port = fakeChrome()
    fakeWorker()
    draw()
    sayHello(port)
    await readFailedShown()
    pressLoad(port)
    expect(await screen.findByText(KEPT_NOTE)).toBeTruthy()
    await loadIsFree()
    expect(pageText()).toContain(READ_FAILED)
    noNote()
  })

  it('AC-514.11 [다시 읽기] 성공 → 없어지고, 그 뒤 다른 기간 읽기가 실패해도 없다', async () => {
    await savedButReadFailed()
    noteShown()

    answers(SAVED_NOW)
    fireEvent.click(rereadButton())
    await sectionsShown()
    noNote()

    readFails()
    pressPeriod('최근 90일')
    await readFailedShown()
    noNote()
  })

  it('AC-514.11 다른 기간 읽기에 성공해도 없어지고, 뒤의 읽기 실패에 돌아오지 않는다', async () => {
    await savedButReadFailed()
    noteShown()

    answers(SAVED_NOW)
    pressPeriod('최근 90일')
    await sectionsShown()
    noNote()

    readFails()
    pressPeriod('최근 30일')
    await readFailedShown()
    noNote()
  })

  it('AC-514.11 [다시 읽기]도 실패 → 읽는 동안은 카드와 함께 없고, 실패하면 카드와 함께 그대로 있다', async () => {
    await savedButReadFailed()
    noteShown()

    const rejects: ((error: Error) => void)[] = []
    vi.mocked(readDays).mockImplementation(
      () =>
        new Promise((_, reject) => {
          rejects.push(reject)
        }),
    )
    fireEvent.click(rereadButton())
    expect(pageText()).not.toContain(READ_FAILED)
    noNote()

    await act(async () => rejects.forEach((reject) => reject(new Error('가짜 실패'))))
    await readFailedShown()
    noteShown()
  })

  it('AC-514.11 기간을 바꿔 읽기가 실패 → 그대로 있다', async () => {
    await savedButReadFailed()
    noteShown()

    pressPeriod('최근 90일')
    await waitFor(() => expect(vi.mocked(readDays).mock.calls.some(([range]) => range.from === statsRange(TODAY, '90d').current.from)).toBe(true))
    await flush()
    await readFailedShown()
    expect(periodButtons()[2]?.getAttribute('aria-pressed')).toBe('true')
    noteShown()
  })

  it('AC-514.11 다음 [비트에서 불러오기]를 시작 → 없어지고, 그 불러오기가 실패해도 없다', async () => {
    const { port } = await savedButReadFailed()
    noteShown()

    fireEvent.click(loadButton())
    noNote()

    act(() => port.reply({ v: 1, id: port.last().id, type: 'error', code: 'E-STATS-TOO-BIG' }))
    await waitFor(() => expect(pageText()).toContain('오류 번호 E-STATS-TOO-BIG'))
    await loadIsFree()
    expect(pageText()).toContain(READ_FAILED)
    noNote()
  })

  it('AC-514.11 다음 불러오기의 저장이 실패해도 돌아오지 않고 "화면에 그대로 있어요"만 있다', async () => {
    const { port } = await savedButReadFailed()
    noteShown()

    vi.mocked(saveStats).mockRejectedValueOnce(new Error('가짜 실패'))
    pressLoad(port)
    expect(await screen.findByText(KEPT_NOTE)).toBeTruthy()
    await loadIsFree()
    expect(pageText()).toContain(READ_FAILED)
    noNote()
  })

  it('AC-514.11 파일 넣기를 시작 → 없어지고, 그 일이 실패해도 없다', async () => {
    await savedButReadFailed()
    noteShown()

    const { AnalyzeError } = await vi.importActual<typeof import('@/workers/runAnalysis')>('@/workers/runAnalysis')
    vi.mocked(runAnalysis).mockRejectedValue(new AnalyzeError('E-ANALYZE-TIMEOUT'))
    fireEvent.change(fileInput(), { target: { files: [fakeFile()] } })
    noNote()

    await waitFor(() => expect(pageText()).toContain('오류 번호 E-ANALYZE-TIMEOUT'))
    await loadIsFree()
    expect(pageText()).toContain(READ_FAILED)
    noNote()
  })
})

describe('AC-514.12 답 없이 멈춘 불러오기', () => {
  const LIMIT_MS = 1_200_000
  const CARD = '오류 번호 E-BRIDGE-DISCONNECTED'
  const cards = () => screen.queryAllByRole('alert').map((card) => card.textContent ?? '')
  const hasCard = () => cards().some((text) => text.includes(CARD))
  const pressRetry = () => fireEvent.click(screen.getByRole('button', { name: '다시 확인' }))

  // 불러오기를 눌러 답 없이 20분을 보낸다. 이 동안만 시계가 가짜다(findBy·waitFor는 진짜 시계로 돈다)
  async function stallLoad() {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    fireEvent.click(loadButton())
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LIMIT_MS)
    })
    vi.useRealTimers()
  }

  it('AC-514.12 멈춘 뒤 카드에 "오류 번호 E-BRIDGE-DISCONNECTED"가 있고 [다시 확인]이 보이며 [파일 고르기]에 aria-disabled가 없다', async () => {
    await drawReady()
    await stallLoad()

    expect(hasCard()).toBe(true)
    expect(screen.getByRole('button', { name: '다시 확인' })).toBeTruthy()
    openMore()
    expect(screen.getByRole('button', { name: '파일 고르기' }).getAttribute('aria-disabled')).toBeNull()
    expect(queryLoadButton()).toBeNull()
    expect(saveStats).not.toHaveBeenCalled()
  })

  it('AC-514.12 멈춘 뒤 [다시 확인]을 누르면 그 오류 카드가 없고, ready가 되면 [비트에서 불러오기]가 보인다', async () => {
    const { port } = await drawReady()
    await stallLoad()
    expect(hasCard()).toBe(true)

    pressRetry()
    expect(hasCard()).toBe(false)
    expect(pageText()).not.toContain(CARD)
    expect(queryLoadButton()).toBeNull()

    sayHello(port)
    expect(await findLoadButton()).toBeTruthy()
    expect(hasCard()).toBe(false)
  })

  it('AC-514.12 [다시 확인]으로 붙은 뒤 다시 끊겨도 앞 일의 오류 카드가 돌아오지 않고 비트 칸 안내만 있다', async () => {
    const { port } = await drawReady()
    await stallLoad()
    expect(hasCard()).toBe(true)
    pressRetry()
    sayHello(port)
    await findLoadButton()

    act(() => port.fireDisconnect())

    expect(await screen.findByRole('button', { name: '다시 확인' })).toBeTruthy()
    expect(pageText()).toContain(CARD)
    expect(hasCard()).toBe(false)
  })

  it('AC-514.12 다시 붙은 뒤 다음 불러오기도 멈추면 그 일의 오류 카드가 보인다', async () => {
    const { port } = await drawReady()
    await stallLoad()
    expect(hasCard()).toBe(true)
    pressRetry()
    sayHello(port) // 가짜 크롬은 다시 붙어도 같은 포트를 준다
    await findLoadButton()
    expect(hasCard()).toBe(false) // 지금부터 보이는 카드는 앞 일의 것이 아니다

    await stallLoad()

    expect(port.sent.filter((message) => message.cmd === 'stats.rows')).toHaveLength(2)
    expect(hasCard()).toBe(true)
    expect(screen.getByRole('button', { name: '다시 확인' })).toBeTruthy()
  })

  it('AC-514.12 멈춘 뒤 늦은 조각·end가 와도 load 일을 시키지 않고 저장하지 않으며 오류 카드가 그대로다', async () => {
    const { port, fake } = await drawReady()
    await stallLoad()
    expect(hasCard()).toBe(true)
    expect(fake.sent.some((message) => message.type === 'bridge-port')).toBe(true) // 이 Worker가 화면이 쓰는 그 Worker다

    finishStream(port, ['가짜'])
    await flush()

    expect(fake.sent.some((message) => message.type === 'load')).toBe(false)
    expect(saveStats).not.toHaveBeenCalled()
    expect(hasCard()).toBe(true)
  })

  it('AC-514.12 [다시 확인]은 Worker를 그대로 두어 앞 불러오기의 처방별 표가 그대로다', async () => {
    const { port, hand } = await loadedWithSplit()
    await stallLoad()
    expect(hasCard()).toBe(true)

    pressRetry()
    sayHello(port)
    await findLoadButton()

    expect(screen.getByText('가짜처방하나')).toBeTruthy()
    expect(hand.splits).toHaveLength(1)
    expect(createStatsWorker).toHaveBeenCalledTimes(1)
  })
})

describe('AC-514.13 저장하지 않은 불러오기의 안내 줄', () => {
  function fileIncomplete(failedFile: boolean, skippedInvalidRows: number) {
    vi.mocked(runAnalysis).mockResolvedValue({
      files: failedFile ? [OK_REPORT, { index: 1, ok: false, code: 'E-PARSE-EMPTY' }] : [OK_REPORT],
      result: { quality: 'incomplete', skippedInvalidRows } as AnalysisResult,
    })
    vi.mocked(toMonthPayload).mockReturnValue(null)
    vi.mocked(toDayPayloads).mockReturnValue(null)
  }

  async function dropFiles(...files: File[]) {
    draw()
    await sectionsShown()
    fireEvent.change(fileInput(), { target: { files } })
    await screen.findByText('일부 기록을 확인하지 못해 저장하지 않았어요')
  }

  it('AC-514.13 파일 1건·줄 3건 → "읽지 못한 파일 1건 · 확인하지 못한 줄 3건이 있어요. 파일을 확인한 뒤 다시 넣어 주세요."', async () => {
    fileIncomplete(true, 3)
    await dropFiles(fakeFile('가짜좋은파일.xlsx'), fakeFile('가짜나쁜파일.xlsx'))
    expect(screen.getByText('읽지 못한 파일 1건 · 확인하지 못한 줄 3건이 있어요. 파일을 확인한 뒤 다시 넣어 주세요.')).toBeTruthy()
  })

  it('AC-514.13 줄 5건만 → "확인하지 못한 줄 5건이 있어요. 파일을 확인한 뒤 다시 넣어 주세요."', async () => {
    fileIncomplete(false, 5)
    await dropFiles(fakeFile())
    expect(screen.getByText('확인하지 못한 줄 5건이 있어요. 파일을 확인한 뒤 다시 넣어 주세요.')).toBeTruthy()
  })

  it('AC-514.13 파일 쪽 줄에 "비트에서 이 기록을 고친 뒤"가 없고 비트 쪽 줄은 그대로다', async () => {
    fileIncomplete(false, 5)
    await dropFiles(fakeFile())
    expect(pageText()).toContain('파일을 확인한 뒤 다시 넣어 주세요.')
    expect(pageText()).not.toContain('비트에서 이 기록을 고친 뒤')
    cleanup()

    const port = fakeChrome()
    fakeWorker(INCOMPLETE)
    draw()
    sayHello(port)
    await sectionsShown()
    pressLoad(port)
    await screen.findByText('일부 기록을 확인하지 못해 저장하지 않았어요')
    expect(screen.getByText('차트번호 없는 내원 3건 · 중복 내원 1건 · 첫 내원을 못 찾은 환자 2명이 있어요. 비트에서 이 기록을 고친 뒤 다시 불러와 주세요.')).toBeTruthy()
    expect(pageText()).not.toContain('파일을 확인한 뒤')
  })
})

describe('처방 골라 보기를 통계 탭에 넣기 (rx-picker)', () => {
  const R7 = statsRange(TODAY, '7d')
  const R90 = statsRange(TODAY, '90d')
  const NAME = '가짜 고른 처방'
  const PICK = { code: 'A100', name: NAME }
  const withRx = (ymd: string): DayPayload => ({ ...day(ymd, 10), rx: [{ code: PICK.code, name: NAME, type: '', patients: 5, newPatients: 1, returning: 4 }] })
  const RX_DAYS = {
    [R30.current.from]: read([withRx('2026-11-10')], { latest: BIT_AT }),
    [R7.current.from]: read([withRx('2026-11-10')], { latest: BIT_AT }),
    [R90.current.from]: read([withRx('2026-11-10')], { latest: BIT_AT }),
  }
  // 처방 골라 보기는 처방 칸 셋째 탭이다(stats-pc-ux AC-4003.2): 탭을 고르고 그 패널 안에서 찾는다. 칸 설명은 처방 칸 머리 줄에 있다(AC-4003.4)
  const picker = () => within(rxPanel('처방 골라 보기'))
  const rowIn = (section: HTMLElement, expanded: boolean) => within(section).getByRole('button', { name: new RegExp(NAME), expanded })
  const WIDEST = { from: R12.previous.from, to: R12.current.to }
  const wideReads = () => vi.mocked(readDays).mock.calls.filter(([range]) => range.from === WIDEST.from && range.to === WIDEST.to).length

  it('AC-801.1·AC-1201.1·AC-4003.1·AC-4411.1 처방 골라 보기는 처방 카드의 셋째 탭이고, 카드 차례는 그대로다', async () => {
    draw()
    await sectionsShown()
    expect(placesShown()).toEqual(PLACES)
    expect(within(card('stats-rx')).getAllByRole('tab').map((tab) => tab.textContent)).toEqual(RX_TABS)
    expect(picker().getByRole('combobox', { name: '처방 찾기' })).toBeTruthy()
  })

  it('AC-801.2·AC-4003.1·AC-4411.1·AC-4408.2 기다리는 자리의 차례가 그린 자리와 같다(환자 요약 · 매출 요약 · 카드 다섯)', async () => {
    vi.mocked(readDays).mockImplementation(() => new Promise(() => undefined))
    draw()
    expect(screen.getAllByRole('heading', { level: 2 }).map((node) => node.textContent)).toEqual(WAITING_TITLES)
    expect(waitingCard('처방').textContent).toContain('불러오는 중')
  })

  it('AC-801.3·AC-4003.5 저장된 숫자가 없으면 새 칸(셋째 탭)은 한 줄뿐이다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue([PICK])
    answers({})
    draw()
    await sectionsShown()
    expect(rxPanel('처방 골라 보기').textContent).toContain('자료 없음 · 불러오면 처방을 골라 볼 수 있어요.')
    expect(picker().queryByRole('combobox')).toBeNull()
    expect(picker().queryByRole('button')).toBeNull()
  })

  it('AC-806.5·AC-1201.1·AC-4003.5 기간을 바꿔도 열린 줄과 그래프 모양이 그대로이고 새 칸(일→주)으로 그린다. 묶음별 추세 탭 줄 열림과 서로 상관없고 탭을 옮겨도 그대로다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue([PICK])
    // 고른 처방 줄과 같은 날에 저장된 묶음의 열쇠 줄도 있다(처방별 추세 줄이 열 수 있는 줄이 된다)
    const counted = (ymd: string): DayPayload => ({ ...withRx(ymd), groups: [{ id: groupKey(SAVED_GROUP.codes), patients: 5, newPatients: 1, returning: 4 }] })
    answers({
      [R30.current.from]: read([counted('2026-11-10')], { latest: BIT_AT }),
      [R90.current.from]: read([counted('2026-11-10')], { latest: BIT_AT }),
    })
    const treatment = (expanded: boolean) => within(rxPanel('묶음별 추세')).getByRole('button', { name: new RegExp(SAVED_GROUP.name), expanded })
    draw()
    await sectionsShown()
    const row = await picker().findByRole('button', { name: new RegExp(NAME), expanded: false })
    fireEvent.click(row)
    fireEvent.click(picker().getByRole('button', { name: '신환·재진 나눠 보기' }))
    expect(picker().getByText(`${NAME} · 일별 건수`)).toBeTruthy()

    pressPeriod('최근 90일')
    await sectionsShown()
    await waitFor(() => expect(picker().getByText(`${NAME} · 주별 건수`)).toBeTruthy())
    expect(rowIn(rxPanel('처방 골라 보기'), true)).toBeTruthy()
    expect(picker().getByRole('button', { name: '신환·재진 나눠 보기' }).getAttribute('aria-pressed')).toBe('true')
    expect(picker().getByRole('button', { name: '건수만' }).getAttribute('aria-pressed')).toBe('false')
    // 처방별 추세 줄은 닫혀 있고, 열어도 새 칸이 그대로다
    expect(await waitFor(() => treatment(false))).toBeTruthy()
    fireEvent.click(treatment(false))
    expect(treatment(true)).toBeTruthy()
    expect(rowIn(rxPanel('처방 골라 보기'), true)).toBeTruthy()
    fireEvent.click(rowIn(rxPanel('처방 골라 보기'), true))
    expect(rowIn(rxPanel('처방 골라 보기'), false)).toBeTruthy()
    expect(treatment(true)).toBeTruthy()
  })

  it('AC-806.5·AC-4003.5·AC-4303.1·AC-4307.5 기간을 읽지 못했다가 [다시 읽기]로 돌아와도 열린 줄과 그래프 모양이 그대로다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue([PICK])
    answers(RX_DAYS)
    draw()
    await sectionsShown()
    fireEvent.click(await picker().findByRole('button', { name: new RegExp(NAME), expanded: false }))
    fireEvent.click(picker().getByRole('button', { name: '신환·재진 나눠 보기' }))

    vi.mocked(readDays).mockRejectedValue(new Error('가짜 실패'))
    pressPeriod('최근 7일')
    const again = await screen.findByRole('button', { name: '다시 읽기' })
    answers(RX_DAYS)
    fireEvent.click(again)
    await sectionsShown()
    await waitFor(() => expect(rowIn(rxPanel('처방 골라 보기'), true)).toBeTruthy())
    expect(picker().getByRole('button', { name: '신환·재진 나눠 보기' }).getAttribute('aria-pressed')).toBe('true')
    // 고른 처방은 처방 골라 보기 칸과 환자 탭 '1회 신환 환자' 카드(rx-month-once AC-4307.5)가 처음 그릴 때 한 번씩 읽고, [다시 읽기]로는 다시 읽지 않는다.
    // 비트에서 불러오지 않았으므로 불러오기 읽기(AC-4303.1)는 없다
    expect(readRxPicks).toHaveBeenCalledTimes(2)
  })

  it('AC-802.5 찾기 칸을 열기 전에는 넓은 범위를 읽지 않는다', async () => {
    draw()
    await sectionsShown()
    await waitFor(() => expect(picker().getByRole('combobox').getAttribute('aria-disabled')).toBeNull())
    expect(wideReads()).toBe(0)
    fireEvent.click(picker().getByRole('combobox'))
    await waitFor(() => expect(wideReads()).toBe(1))
  })

  it('AC-802.7 새 숫자를 저장하면 열려 있는 찾기 목록이 넓은 범위를 바로 다시 읽는다', async () => {
    const { port } = await drawReady()
    await waitFor(() => expect(picker().getByRole('combobox').getAttribute('aria-disabled')).toBeNull())
    fireEvent.click(picker().getByRole('combobox'))
    await waitFor(() => expect(wideReads()).toBe(1))
    pressLoad(port)
    await waitFor(() => expect(wideReads()).toBe(2))
  })

  it('AC-812.3·AC-4003.1·AC-4403.1 고른 처방을 읽지 못하면 오류 카드는 이 칸(셋째 탭)에만 있고 다른 칸·기간 단추·다른 오류 카드는 그대로다', async () => {
    vi.mocked(readRxPicks).mockRejectedValue(new Error('가짜 실패'))
    draw()
    await sectionsShown()
    const card = await picker().findByRole('alert')
    expect(card.textContent).toContain('오류 번호 E-STATS-PICK-READ-FAILED')
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    const again = screen.getAllByRole('button', { name: '다시 읽기' })
    expect(again).toHaveLength(1)
    expect(rxPanel('처방 골라 보기').contains(again[0]!)).toBe(true)
    expect(placesShown()).toEqual(PLACES)
    expect(pageText()).toContain('하루 평균 내원')
    expect(pageText()).not.toContain('아직 고른 처방이 없어요')
    pressPeriod('최근 7일')
    await sectionsShown()
    expect(periodButtons().find((button) => button.textContent === '최근 7일')?.getAttribute('aria-pressed')).toBe('true')
  })

  it('AC-812.6 고른 처방은 주소·브라우저 저장소에 남지 않는다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue([PICK])
    answers(RX_DAYS)
    const { search, pathname } = window.location
    const state = window.history.state
    draw()
    await sectionsShown()
    fireEvent.click(await picker().findByRole('button', { name: new RegExp(NAME), expanded: false }))
    expect(window.location.search).toBe(search)
    expect(window.location.pathname).toBe(pathname)
    expect(window.history.state).toBe(state)
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })

  // fu-rate REQ-1308: 같은 처방 재방문 묶음. 고른 날 수는 RxPickerSection의 React 상태에만 있다
  const winIn = (w: 7 | 14 | 30, pressed?: boolean) => picker().getByRole('button', { name: `${w}일 안`, ...(pressed === undefined ? {} : { pressed }) })
  const EXTRA7 = { from: '2026-10-07', to: '2026-10-29' } // 오늘 11-13의 최근 7일 + 30일 창으로 옮긴 첫날 ~ 비교 기간 첫날 − 1
  const extraReads = () => vi.mocked(readDays).mock.calls.filter(([range]) => range.from === EXTRA7.from && range.to === EXTRA7.to).length

  it('AC-1308.1·AC-4411.1 셋째 탭을 골라도 카드 차례는 그대로다(셋째 탭 설명 글은 RxPickerSection 시험이 본다)', async () => {
    draw()
    await sectionsShown()
    picker()
    expect(placesShown()).toEqual(PLACES)
    expect(within(card('stats-rx')).getByRole('tab', { name: '처방 골라 보기' }).getAttribute('aria-selected')).toBe('true')
  })

  it('AC-1308.3 고른 날 수는 기간을 바꿔도 남고 다른 탭에 갔다 오면 `7일 안`이다. 누를 때 읽기·저장·저장소·주소를 부르지 않는다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue([PICK])
    answers(RX_DAYS)
    const first = draw()
    await sectionsShown()
    expect(await picker().findByRole('button', { name: '7일 안', pressed: true })).toBeTruthy()

    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const pushState = vi.spyOn(window.history, 'pushState')
    const fakes = [readDays, readCoverage, saveStats, readRxPicks] as const
    const before = fakes.map((fn) => vi.mocked(fn).mock.calls.length)
    fireEvent.click(winIn(14))
    fireEvent.click(winIn(30))
    await flush()
    expect(winIn(30, true)).toBeTruthy()
    expect(fakes.map((fn) => vi.mocked(fn).mock.calls.length)).toEqual(before)

    pressPeriod('최근 90일')
    await sectionsShown()
    await waitFor(() => expect(winIn(30, true)).toBeTruthy())
    expect(winIn(7, false)).toBeTruthy()
    expect(setItem).not.toHaveBeenCalled()
    expect(pushState).not.toHaveBeenCalled()

    first.unmount()
    draw()
    await sectionsShown()
    expect(await picker().findByRole('button', { name: '7일 안', pressed: true })).toBeTruthy()
  })

  it('AC-1308.4 최근 7일에서 30일을 누를 때만 넓은 날 줄을 한 번 더 읽고, 페이지 읽기와 찾기 목록 읽기 셈은 그대로다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue([PICK])
    answers(RX_DAYS)
    draw()
    await sectionsShown()
    await picker().findByRole('button', { name: '7일 안', pressed: true })
    pressPeriod('최근 7일')
    await sectionsShown()
    await waitFor(() => expect(winIn(7, true)).toBeTruthy())
    await flush()
    expect(extraReads()).toBe(0) // 최근 7일 + 7일은 페이지 읽기 그대로다
    const before = vi.mocked(readDays).mock.calls.length

    fireEvent.click(winIn(30))
    await waitFor(() => expect(extraReads()).toBe(1))
    expect(vi.mocked(readCoverage).mock.calls.filter(([range]) => range.from === EXTRA7.from && range.to === EXTRA7.to)).toHaveLength(1)
    fireEvent.click(winIn(14))
    await flush()
    expect(vi.mocked(readDays).mock.calls.length).toBe(before + 1)
    expect(wideReads()).toBe(0)
  })
})

describe('AC-1205.7 불러올 때 묶음을 서버에서 다시 읽어 센다 (treatment-trend)', () => {
  // 다른 기기에서 고친 묶음(지어낸 이름·코드)
  const OTHER: RxGroup = { id: 'g1', name: '가짜 다른 기기 묶음', codes: ['B200', 'B201'], sortOrder: 0 }
  const loadMessage = (sent: StatsWorkerRequest[]) => sent.find((message) => message.type === 'load')
  // 처음 읽기가 상태에 들어가 칸에 저장된 묶음이 보일 때까지
  // 묶음별 추세는 처방 칸 첫 탭이다(stats-pc-ux AC-4003.2)
  const groupsShown = () => waitFor(() => expect(within(rxPanel('묶음별 추세')).getByText(SAVED_GROUP.name)).toBeTruthy())

  it('AC-1205.7·AC-4303.1 [비트에서 불러오기]는 묶음 다시 읽기를 비트 요청과 함께 시작하고 비트 요청을 늦추지 않으며, 다시 읽은 묶음을 Worker에 넘긴다', async () => {
    const { port, fake } = await drawReady()
    await groupsShown()
    expect(listStatsRxGroups).toHaveBeenCalledTimes(1)
    let answer: (rows: RxGroup[]) => void = () => undefined
    vi.mocked(listStatsRxGroups).mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))

    fireEvent.click(loadButton())
    expect(listStatsRxGroups).toHaveBeenCalledTimes(2)
    const request = finishStream(port) // 다시 읽기 답을 기다리지 않고 stats.rows가 이미 나갔다
    await flush()
    expect(loadMessage(fake.sent)).toBeUndefined()

    await act(async () => answer([OTHER]))
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    expect(loadMessage(fake.sent)).toEqual({
      type: 'load',
      streamId: request.id,
      from: R30.load.from,
      to: R30.load.to,
      today: TODAY,
      closeToday: false,
      groups: defsOf(OTHER),
      monthOnce: { picks: null },
    })
  })

  it('AC-1205.7 비트 길: 다시 읽기가 실패하면 화면에 있는 묶음으로 세고 불러오기를 막지 않는다', async () => {
    const { port, fake } = await drawReady()
    await groupsShown()
    vi.mocked(listStatsRxGroups).mockRejectedValueOnce(new Error('가짜 실패'))
    const request = pressLoad(port)
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    expect(listStatsRxGroups).toHaveBeenCalledTimes(2)
    expect(loadMessage(fake.sent)).toMatchObject({ type: 'load', streamId: request.id, groups: defsOf(SAVED_GROUP) })
    await loadIsFree()
  })

  it('AC-1205.7 파일을 넣으면 묶음을 서버에서 다시 읽어 그 묶음을 readFiles 셋째 인자로 넘긴다(Worker에는 열쇠·코드만)', async () => {
    fileGoesWell()
    draw()
    await sectionsShown()
    await groupsShown()
    vi.mocked(listStatsRxGroups).mockResolvedValueOnce([OTHER])
    fireEvent.change(fileInput(), { target: { files: [fakeFile()] } })
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    expect(listStatsRxGroups).toHaveBeenCalledTimes(2)
    expect(runAnalysis).toHaveBeenCalledTimes(1)
    expect(vi.mocked(runAnalysis).mock.calls[0]![1]).toEqual({ today: TODAY, groups: defsOf(OTHER) })
    // 저장하는 일 줄에는 그 묶음 열쇠 줄이 있다(그날 없으면 0줄, AC-1205.3)
    expect(vi.mocked(saveStats).mock.calls[0]![0].days).toEqual([{ ...FRESH_ROW, groups: [{ id: groupKey(OTHER.codes), patients: 0, newPatients: 0, returning: 0 }] }])
  })

  it('AC-1205.7·AC-4001.2 파일 길: 다시 읽기가 실패하면 화면에 있는 묶음으로 세고 파일 넣기를 막지 않는다', async () => {
    fileGoesWell()
    draw()
    await sectionsShown()
    await groupsShown()
    vi.mocked(listStatsRxGroups).mockRejectedValueOnce(new Error('가짜 실패'))
    fireEvent.change(fileInput(), { target: { files: [fakeFile()] } })
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    expect(vi.mocked(runAnalysis).mock.calls[0]![1]).toEqual({ today: TODAY, groups: defsOf(SAVED_GROUP) })
    openMore()
    await waitFor(() => expect(screen.getByRole('button', { name: '파일 고르기' }).getAttribute('aria-disabled')).toBeNull())
  })
})

// ── 1회 신환 환자(rx-month-once AC-4303.1): [이 기간 불러오기]는 누를 때 고른 처방을 한 번 읽어(카드 읽기와 따로) load의 monthOnce로 싣는다.
// 비트 요청은 그것을 기다리지 않고, 읽기 실패·5초 넘음이면 picks null로 불러오기는 그대로 간다. 처방 코드·이름은 지어낸 것이다 ──
describe('AC-4303.1 불러올 때 고른 처방을 싣는다 (rx-month-once)', () => {
  const PICKS = [
    { code: 'b200', name: '가짜 고른 처방 둘' },
    { code: 'A100', name: '가짜 고른 처방 하나' },
  ]
  // Worker로 가는 묶음: 코드는 대문자·글자 차례, 열쇠는 그 코드의 판 2 열쇠 pickKeyOf(이름 없음, rx-once-doctor AC-2303.2)
  const SET = { key: pickKeyOf(['A100', 'B200']), codes: ['A100', 'B200'] }
  const loadMessage = (sent: StatsWorkerRequest[]) => sent.find((message) => message.type === 'load')
  // 그린 뒤 처방 골라 보기 칸과 1회 신환 환자 카드가 고른 처방을 한 번씩 읽는다(불러오기 읽기와 따로)
  const cardReads = () => waitFor(() => expect(readRxPicks).toHaveBeenCalledTimes(2))

  it('AC-4303.1·AC-2303.2 [이 기간 불러오기]는 고른 처방을 한 번 더 읽되 비트 요청을 늦추지 않고, 풀린 묶음(열쇠·코드만)을 load의 monthOnce로 넘긴다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue(PICKS)
    const { port, fake } = await drawReady()
    await cardReads()
    let answer: (picks: typeof PICKS) => void = () => undefined
    vi.mocked(readRxPicks).mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))

    fireEvent.click(loadButton())
    expect(readRxPicks).toHaveBeenCalledTimes(3)
    const request = finishStream(port) // 고른 처방 읽기 답을 기다리지 않고 stats.rows가 이미 나갔다
    expect(request.args).toEqual({ from: R30.load.from, to: R30.load.to }) // 도우미 요청에는 기간만 간다(AC-4303.2)
    await flush()
    expect(loadMessage(fake.sent)).toBeUndefined()

    await act(async () => answer(PICKS))
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    expect(loadMessage(fake.sent)).toEqual({
      type: 'load',
      streamId: request.id,
      from: R30.load.from,
      to: R30.load.to,
      today: TODAY,
      closeToday: false,
      groups: defsOf(SAVED_GROUP),
      monthOnce: { picks: SET },
    })
    expect(JSON.stringify(loadMessage(fake.sent))).not.toContain('가짜 고른 처방')
    await loadIsFree()
    expect(readRxPicks).toHaveBeenCalledTimes(3)
  })

  it('AC-4303.1 고른 처방 읽기가 실패하면 picks null로 세고 불러오기를 막지 않는다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue(PICKS)
    const { port, fake } = await drawReady()
    await cardReads()
    vi.mocked(readRxPicks).mockRejectedValueOnce(new Error('가짜 실패'))
    const request = pressLoad(port)
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    expect(loadMessage(fake.sent)).toMatchObject({ type: 'load', streamId: request.id, groups: defsOf(SAVED_GROUP), monthOnce: { picks: null } })
    expect(JSON.stringify(fake.sent)).not.toContain('가짜 실패')
    await loadIsFree()
  })

  it('AC-4303.1 고른 처방 읽기 답이 5초 안에 오지 않으면 4,999ms까지는 Worker load를 보내지 않고 5초에 picks null로 불러온다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue(PICKS)
    const { port, fake } = await drawReady()
    await cardReads()
    vi.mocked(readRxPicks).mockImplementationOnce(() => new Promise(() => undefined))
    // 이 동안만 시계가 가짜다(waitFor는 진짜 시계로 돈다)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const request = pressLoad(port)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_999)
    })
    expect(loadMessage(fake.sent)).toBeUndefined()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    vi.useRealTimers()
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    expect(loadMessage(fake.sent)).toMatchObject({ type: 'load', streamId: request.id, groups: defsOf(SAVED_GROUP), monthOnce: { picks: null } })
    await loadIsFree()
  })
})

describe('통계 화면에 기간 고르기 잇기 (stats-period TASK-8)', () => {
  const unitGroup = () => screen.getAllByRole('group', { name: '보는 단위' })[0]!
  const pressUnit = (name: '일별' | '주별' | '월별') => fireEvent.click(within(unitGroup()).getByRole('button', { name }))
  const unitPressed = () => within(unitGroup()).getAllByRole('button').map((button) => button.getAttribute('aria-pressed'))
  const customButton = () => within(screen.getByRole('group', { name: '보는 기간' })).getByRole('button', { name: /^직접 날짜/ })
  const reportButtons = () => within(reportGroup()).getAllByRole('button')
  const KEY = groupKey(SAVED_GROUP.codes)
  const withGroup = (row: DayPayload, patients: number): DayPayload => ({ ...row, groups: [{ id: KEY, patients, newPatients: 1, returning: patients - 1 }] })
  // 10월: 하루 평균 42명(40·44명)·신환 4명·재진 80명, 9월: 39명, 작년 10월: 덮지 않음(자료 없음). 묶음 31건씩
  const OCTOBER = {
    '2026-10-01': read([withGroup(day('2026-10-05', 40), 31), withGroup(day('2026-10-06', 44), 31)], { latest: BIT_AT }),
    '2026-09-01': read([withGroup(day('2026-09-10', 39), 20)], { latest: BIT_AT }),
  }

  it('AC-1703.1·AC-1708.1·AC-9105.1 처음 열면 [최근 30일]만 눌려 있고 [일별][주별][월별]·[직접 날짜]는 안 눌려 있으며 글은 지금과 같다', async () => {
    draw()
    await sectionsShown()
    // 기간 카드 첫 줄(stats-tabs AC-9105.1): 이름 '보는 기간' 묶음 안에 빠른 단추와 기간 골라 보기. '빠르게 보기' 글 · '기간 골라 보기' 이름은 없다
    expect(screen.getByRole('group', { name: '보는 기간' })).toBeTruthy()
    expect(screen.queryByText('빠르게 보기')).toBeNull()
    expect(screen.queryByRole('group', { name: '기간 골라 보기' })).toBeNull()
    expect(periodButtons().map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false', 'false'])
    expect(unitPressed()).toEqual(['false', 'false', 'false'])
    expect(customButton().getAttribute('aria-pressed')).toBe('false')
    expect(pageText()).toContain('10월 14일 – 11월 12일 (어제까지)')
    expect(pageText()).toContain('비교: 9월 14일 – 10월 13일 (지난 30일)')
    expect(readDays).toHaveBeenCalledWith({ from: R30.current.from, to: R30.current.to })
    expect(readDays).toHaveBeenCalledWith({ from: R30.previous.from, to: R30.previous.to })
  })

  it('AC-1703.1 고른 것은 브라우저 저장소·주소·서버에 쓰지 않는다', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const pushState = vi.spyOn(window.history, 'pushState')
    const replaceState = vi.spyOn(window.history, 'replaceState')
    draw()
    await sectionsShown()
    pressUnit('일별')
    await sectionsShown()
    pressUnit('월별')
    await sectionsShown()
    fireEvent.click(screen.getByRole('button', { name: '이전 해' }))
    await sectionsShown()
    expect(setItem).not.toHaveBeenCalled()
    expect(pushState).not.toHaveBeenCalled()
    expect(replaceState).not.toHaveBeenCalled()
    expect(saveStats).not.toHaveBeenCalled()
    expect(saveStatsRxGroups).not.toHaveBeenCalled()
  })

  it('AC-1703.1·AC-1708.1 고르기에서 [최근 30일]로 돌아오면 고르기가 모두 풀리고 글이 지금과 같다', async () => {
    draw()
    await sectionsShown()
    pressUnit('주별')
    await sectionsShown()
    expect(periodButtons().map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false', 'false'])
    expect(unitPressed()).toEqual(['false', 'true', 'false'])
    pressPeriod('최근 30일')
    await sectionsShown()
    expect(periodButtons().map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false', 'false'])
    expect(unitPressed()).toEqual(['false', 'false', 'false'])
    expect(pageText()).toContain('10월 14일 – 11월 12일 (어제까지)')
    expect(pageText()).toContain('비교: 9월 14일 – 10월 13일 (지난 30일)')
    expect(pageText()).not.toContain('(바로 전 달)')
  })

  it('AC-1703.4 2026년 10월 일별은 기간 글 하나와 비교 둘이다', async () => {
    draw()
    await sectionsShown()
    pressUnit('일별')
    expect(pageText()).toContain('2026년 10월 1일 – 31일 · 일별')
    expect(pageText()).toContain('비교: 9월 1일 – 30일 (바로 전 달) · 2025년 10월 1일 – 31일 (작년 같은 달)')
    expect(pageText()).not.toContain('(지난 30일)')
    await sectionsShown()
    pressUnit('주별')
    expect(pageText()).toContain('2026년 10월 1일 – 31일 · 주별')
  })

  it('AC-1703.4 끝나지 않은 달은 뒤에 (어제까지)이고 비교도 같은 날까지다', async () => {
    draw()
    await sectionsShown()
    pressUnit('일별')
    await sectionsShown()
    fireEvent.click(screen.getByRole('button', { name: '다음 달' }))
    expect(pageText()).toContain('2026년 11월 1일 – 12일 · 일별 (어제까지)')
    expect(pageText()).toContain('비교: 10월 1일 – 12일 (바로 전 달 같은 날까지) · 2025년 11월 1일 – 12일 (작년 같은 날까지)')
  })

  it('AC-1703.4 해는 비교 하나이고, 끝나지 않은 해는 (어제까지)다', async () => {
    draw()
    await sectionsShown()
    pressUnit('월별')
    expect(pageText()).toContain('2026년 1월 1일 – 11월 12일 · 월별 (어제까지)')
    expect(pageText()).toContain('비교: 2025년 1월 1일 – 11월 12일 (작년 같은 날까지)')
    expect(pageText()).not.toContain('(작년 같은 날까지) ·')
    await sectionsShown()
    fireEvent.click(screen.getByRole('button', { name: '이전 해' }))
    expect(pageText()).toContain('2025년 1월 1일 – 12월 31일 · 월별')
    expect(pageText()).not.toContain('12월 31일 · 월별 (어제까지)')
    expect(pageText()).toContain('비교: 2024년 1월 1일 – 12월 31일 (작년)')
  })

  it('AC-1703.4 오늘 진료 끝으로 저장했으면(덮은 기간에 오늘이 듦) 끝나지 않은 기간은 (오늘까지)다', async () => {
    vi.mocked(readCoverage).mockResolvedValue([{ from: '2024-01-01', to: TODAY }])
    draw()
    await sectionsShown()
    pressUnit('월별')
    await sectionsShown()
    expect(pageText()).toContain('2026년 1월 1일 – 11월 13일 · 월별 (오늘까지)')
    expect(pageText()).toContain('비교: 2025년 1월 1일 – 11월 13일 (작년 같은 날까지)')
  })

  it('AC-1703.4 직접 날짜는 고른 날짜 그대로이고 비교 둘이다', async () => {
    draw()
    await sectionsShown()
    fireEvent.click(customButton())
    const panel = screen.getByRole('dialog', { name: '직접 날짜 고르기' })
    fireEvent.change(within(panel).getByLabelText('시작 날짜'), { target: { value: '2026-10-03' } })
    fireEvent.change(within(panel).getByLabelText('끝 날짜'), { target: { value: '2026-11-01' } })
    fireEvent.click(within(panel).getByRole('button', { name: '주별' }))
    fireEvent.click(within(panel).getByRole('button', { name: '이 기간 보기' }))
    expect(customButton().getAttribute('aria-pressed')).toBe('true')
    expect(pageText()).toContain('2026년 10월 3일 – 11월 1일 · 주별')
    expect(pageText()).toContain('비교: 9월 3일 – 10월 2일 (바로 전 30일) · 2025년 10월 3일 – 11월 1일 (작년 같은 날짜)')
    expect(pageText()).not.toContain('11월 1일 · 주별 (어제까지)')
  })

  it('AC-1703.6·AC-4003.4 고른 기간에서 [비트에서 불러오기]는 range.load 범위이고 처방별 신환·재진은 고른 기간(current)으로 묻는다', async () => {
    const { port, fake } = await drawReady()
    pressUnit('일별')
    await sectionsShown()
    const request = pressLoad(port)
    expect(request.args).toEqual({ from: '2025-10-01', to: TODAY })
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    expect(fake.sent.find((message) => message.type === 'load')).toMatchObject({ type: 'load', from: '2025-10-01', to: TODAY, today: TODAY })
    await waitFor(() => expect(fake.sent.at(-1)).toMatchObject({ type: 'split', from: '2026-10-01', to: '2026-10-31' }))
    await screen.findByText('가짜처방')
    await sectionsShown()
    // 답은 처방 카드 둘째 탭에 있다(설명 글 끝 기간 이름은 RxSplitSection 시험이 본다)
    expect(within(rxPanel('처방별 신환·재진')).getAllByText('가짜처방').length).toBeGreaterThan(0)
  })

  it('AC-1706.5·AC-9106.2 고른 기간의 저장된 숫자 칸은 고른 기간을 덮은 정도이고 자른 덮은 끝 글이 없다', async () => {
    vi.mocked(readCoverage).mockResolvedValue([{ from: '2025-01-01', to: '2026-11-12' }])
    answers({ ...SAVED_NOW, ...OCTOBER })
    draw()
    await sectionsShown()
    pressUnit('일별')
    await sectionsShown()
    expect(pageText()).toContain('2026년 10월 1일 – 31일 · 일별')
    // 고른 기간(10월)을 저장된 덮은 기간으로 센다(stats-tabs AC-9106.2). 덮은 끝을 기간 끝으로 자른 글은 없다
    expect(statusItem('저장된 숫자')).toBe('저장된 숫자이 기간 모두 있어요 · 마지막 저장 11월 13일 18:42 · 비트 PC')
    expect(pageText()).not.toContain('10월 31일까지')
  })

  it('AC-1707.1 고르기에 들어오면 [고른 기간 보고]가 맨 앞에 눌리고 저장된 숫자로 만든 글이며, 빠른 단추로 돌아오면 지금과 같다', async () => {
    answers({ ...SAVED_NOW, ...OCTOBER })
    draw()
    await sectionsShown()
    expect(queryReportGroup()).toBeNull()
    pressUnit('일별')
    await sectionsShown()
    await waitFor(() => expect(reportButtons().map((button) => button.textContent)).toEqual(['고른 기간 보고', '오늘 일일보고', '어제 일일보고', '이번 달 월말보고', '지난달 월말보고']))
    expect(reportButtons().map((button) => button.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false', 'false'])
    const report = heading('원장님 보고 문장')!.closest('section')!
    await waitFor(() =>
      expect(report.textContent).toContain(
        '2026년 10월 1일 – 31일 환자는 하루 평균 42명, 신환 4명·재진 80명입니다. 하루 평균은 9월보다 3명(7.6%) 늘었습니다. 작년 10월은 자료가 없어 비교하지 않았습니다. 처방은 가짜 묶음 62건이 가장 많았습니다.',
      ),
    )

    pressPeriod('최근 30일')
    await sectionsShown()
    expect(queryReportGroup()).toBeNull()
    expect(screen.getAllByText('비트 PC에서 불러오면 보여요')).toHaveLength(BIT_ONLY_COUNT)
  })

  it('AC-1707.1 보고 칸은 고르기에 들어오고 나갈 때 다시 그린다: 옛 넷에서 고른 것이 남지 않는다', async () => {
    const { port } = await drawReady()
    pressLoad(port)
    await screen.findByText('가짜처방')
    expect(reportButtons().map((button) => button.textContent)).toEqual(['오늘 일일보고', '어제 일일보고', '이번 달 월말보고', '지난달 월말보고'])
    fireEvent.click(within(reportGroup()).getByRole('button', { name: '어제 일일보고' }))

    pressUnit('일별')
    await sectionsShown()
    await waitFor(() => expect(reportButtons()[0]!.textContent).toBe('고른 기간 보고'))
    expect(reportButtons().map((button) => button.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false', 'false'])

    fireEvent.click(within(reportGroup()).getByRole('button', { name: '지난달 월말보고' }))
    pressPeriod('최근 7일')
    await sectionsShown()
    await waitFor(() => expect(reportButtons()).toHaveLength(4))
    expect(reportButtons().map((button) => button.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false'])
  })

  it('AC-1708.1·AC-4411.3 고른 기간이면 환자 카드 옆 글이 그 기간 이름 · 날짜이고, 빠른 단추로 돌아오면 빠른 기간이다(칸 설명 끝 이름은 각 칸 시험이 본다)', async () => {
    answers({ ...SAVED_NOW, ...OCTOBER })
    draw()
    await sectionsShown()
    pressUnit('주별')
    await sectionsShown()
    expect(within(cardHead('stats-patients')).getByText('2026년 10월 · 10월 1일 – 10월 31일')).toBeTruthy()
    pressPeriod('최근 30일')
    await sectionsShown()
    expect(within(cardHead('stats-patients')).getByText('최근 30일 · 10월 14일 – 11월 12일')).toBeTruthy()
  })

  it('AC-1706.4 고른 기간으로 읽고 불러와도 서버로 가는 것은 지금의 저장 모양뿐이고, 기간 고르기 파일은 서버·네트워크를 부르지 않는다', async () => {
    const { port } = await drawReady()
    pressUnit('일별')
    await sectionsShown()
    pressLoad(port)
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    const sent = vi.mocked(saveStats).mock.calls[0]![0]
    expect(Object.keys(sent).sort()).toEqual(['covered', 'days', 'months', 'source'])
    expect(sent).toEqual({ months: LOADED.months, days: LOADED.days, covered: LOADED.covered, source: 'bit' })
    expect(readMonths).not.toHaveBeenCalled()
    for (const [range] of vi.mocked(readDays).mock.calls) expect(Object.keys(range).sort()).toEqual(['from', 'to'])
    for (const [range] of vi.mocked(readCoverage).mock.calls) expect(Object.keys(range).sort()).toEqual(['from', 'to'])

    const ROOT = process.cwd()
    for (const name of ['StatsScreen.tsx', 'PeriodPicker.tsx', 'periodPick.ts', 'useStatsData.ts', 'view.ts', 'sections/StatsSections.tsx']) {
      const text = readFileSync(join(ROOT, 'src/components/stats', name), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|\s)\/\/.*$/gm, '$1')
      for (const word of ['supabase', 'fetch(', '.rpc(', '/api/', 'localStorage', 'sessionStorage']) expect(text, `${name}: ${word}`).not.toContain(word)
    }
  })
})

// ── stats-bit-sections: 비트 전용 세 칸(환자 구성·시간대별 접수·원장님별)을 묻고 넘긴다. 이름·숫자는 지어낸 것이다 ──
const BIT_ROW = { label: '30대', people: 2, visits: 3, share: 1, kind: 'row' as const, previous: 1 }
const BIT_MIX: PatientMix = {
  total: { people: 2, visits: 3 },
  compared: true,
  age: [BIT_ROW],
  insurance: [{ ...BIT_ROW, label: '가짜보험' }],
  city: [{ ...BIT_ROW, label: '가짜구' }],
  town: [{ ...BIT_ROW, label: '가짜동' }],
}
const BIT_HOURS = {
  hours: Array.from({ length: 13 }, (_, i) => 8 + i),
  rows: Array.from({ length: 7 }, (_, i) => ({ weekday: i + 1, openDays: i === 0 ? 1 : 0, cells: Array.from({ length: 13 }, (_, h) => (i === 0 && h === 1 ? 3 : 0)) })),
  unknown: 0,
  peak: { weekday: 1, hour: 9, average: 3 },
}
const BIT_DOCTOR = { label: '가짜원장', patients: 1, newPatients: 1, visits: 2, amount: 30000, perVisit: 15000, share: 0.6 }
const BIT_READY: BitSectionsView = {
  kind: 'ready',
  mix: { all: BIT_MIX, new: BIT_MIX },
  hours: BIT_HOURS,
  doctors: {
    kind: 'table',
    rows: [BIT_DOCTOR, { ...BIT_DOCTOR, label: '나가짜원장', newPatients: 0, visits: 1, amount: 20000, perVisit: 20000, share: 0.4 }],
    total: { ...BIT_DOCTOR, label: '합계', patients: 2, visits: 3, amount: 50000, perVisit: 16666, share: 1 },
  },
}

// fakeWorker에 세 칸 답을 더한다. answer가 null이면 답하지 않는다(기다리는 중)
function bitWorker(answer: (message: StatsSectionsRequest) => StatsWorkerMessage | null) {
  const fake = fakeWorker()
  const base = fake.worker.postMessage.getMockImplementation()!
  fake.worker.postMessage.mockImplementation((message: StatsWorkerRequest) => {
    base(message)
    if (message.type !== 'sections') return
    const data = answer(message)
    if (data !== null) queueMicrotask(() => fake.worker.onmessage?.({ data } as MessageEvent<StatsWorkerMessage>))
  })
  return fake
}
const sectionsSent = (sent: StatsWorkerRequest[]) => sent.filter((message) => message.type === 'sections')

async function loadedWithBit(answer: (message: StatsSectionsRequest) => StatsWorkerMessage | null) {
  const port = fakeChrome()
  const fake = bitWorker(answer)
  draw()
  sayHello(port)
  await sectionsShown()
  pressLoad(port)
  await screen.findByText('가짜처방')
  await sectionsShown()
  return { port, fake }
}

describe('AC-2706.1 stats-bit-sections: 통계 화면이 세 칸을 묻고 넘긴다', () => {
  // 환자 구성은 환자 카드, 시간대별 접수는 진료 운영 카드 안 작은 칸, 원장님별은 원장님별 탭 카드다(stats-tabs AC-9102.2·9103.1). 작은 칸 이름·글은 각 칸 시험이 본다
  const BIT_NOTE = '비트 PC에서 불러오면 보여요'
  const countIn = (id: string, text: string) => (card(id).textContent ?? '').split(text).length - 1

  it('AC-2706.1·AC-2706.5·AC-4411.1·AC-9103.6 비트 전용 칸은 환자 카드·진료 운영 카드·원장님별 카드 안에 있고, 이 기기에서 불러오기 전에는 Worker에 묻지 않고 비트 PC 안내다', async () => {
    const { fake } = await drawReady()
    expect(countIn('stats-patients', BIT_NOTE)).toBe(1)
    // 진료 운영은 시간대별 접수 하나, 원장님별 탭은 칸 셋 대신 빈 자리 하나(stats-tabs AC-9103.6)
    expect(countIn('stats-ops', BIT_NOTE)).toBe(1)
    expect(countIn('stats-doctors', BIT_NOTE)).toBe(1)
    pressPeriod('최근 90일')
    await sectionsShown()
    expect(sectionsSent(fake.sent)).toEqual([])
  })

  it('AC-2706.1·AC-4411.1 읽는 동안 기다리는 환자·진료 운영 카드는 "불러오는 중"이다', () => {
    vi.mocked(readDays).mockImplementation(() => new Promise(() => undefined))
    draw()
    for (const title of ['환자', '진료 운영']) expect(waitingCard(title).textContent, title).toContain('불러오는 중')
  })

  it('AC-2706.1 불러오면 고른 기간과 견줄 기간(range.previous)으로 묻고 답을 세 칸에 넘긴다', async () => {
    const { fake } = await loadedWithBit((message) => ({ type: 'sections-result', streamId: message.streamId, view: BIT_READY }))
    expect(sectionsSent(fake.sent)).toEqual([
      { type: 'sections', streamId: expect.any(String), from: R30.current.from, to: R30.current.to, previous: { from: R30.previous.from, to: R30.previous.to }, lines: { fresh: [], dose: [] } },
    ])
    await waitFor(() => expect(card('stats-doctors').textContent).toContain('나가짜원장'))
    expect(card('stats-patients').textContent).toContain('30대')
    expect(countIn('stats-patients', BIT_NOTE)).toBe(0)
    expect(countIn('stats-ops', BIT_NOTE)).toBe(0)
    expect(countIn('stats-doctors', BIT_NOTE)).toBe(0)
  })

  it('AC-2706.1 기간을 바꾸면 다시 묻고 다시 불러오지 않는다. 12개월의 끝은 불러온 끝(오늘)에서 자른다', async () => {
    const { port, fake } = await loadedWithBit((message) => ({ type: 'sections-result', streamId: message.streamId, view: BIT_READY }))
    pressPeriod('최근 12개월')
    await waitFor(() =>
      expect(sectionsSent(fake.sent).at(-1)).toMatchObject({ from: R12.current.from, to: TODAY, previous: { from: R12.previous.from, to: R12.previous.to } }),
    )
    expect(sectionsSent(fake.sent)).toHaveLength(2)
    expect(port.sent.filter((message) => message.cmd === 'stats.rows')).toHaveLength(1)
    await waitFor(() => expect(within(cardHead('stats-patients')).getByText(/^최근 12개월 · /)).toBeTruthy())
    await waitFor(() => expect(card('stats-doctors').textContent).toContain('나가짜원장'))
  })

  it.each<[string, BitSectionsView, string]>([
    ['none', { kind: 'none' }, '이 기간은 아직 불러오지 않았어요'],
    ['old-helper', { kind: 'old-helper' }, '도우미를 업데이트하면 보여요'],
  ])('AC-2706.5·AC-9103.6 Worker가 %s로 답하면 세 칸 모두 그 안내다(원장님별 탭은 빈 자리 하나)', async (_name, view, title) => {
    await loadedWithBit((message) => ({ type: 'sections-result', streamId: message.streamId, view }))
    await waitFor(() => expect(countIn('stats-patients', title)).toBe(1))
    expect(countIn('stats-ops', title)).toBe(1)
    expect(countIn('stats-doctors', title)).toBe(1)
  })

  it('AC-2706.1 세 칸 답을 기다리는 동안 다른 칸은 그대로 그리고 세 칸은 숫자·안내 없이 제목·설명만이다', async () => {
    await loadedWithBit(() => null)
    expect(screen.getByText('가짜처방')).toBeTruthy()
    expect(card('stats-patients').textContent).not.toContain('30대')
    expect(card('stats-doctors').textContent).not.toContain('나가짜원장')
    expect(countIn('stats-patients', BIT_NOTE)).toBe(0)
    expect(countIn('stats-ops', BIT_NOTE)).toBe(0)
    expect(countIn('stats-doctors', BIT_NOTE)).toBe(0)
  })

  it('AC-2706.1 세 칸 답이 실패하면 오류 카드 하나(번호만)이고 세 칸은 숫자 없이 비트 PC 안내다', async () => {
    await loadedWithBit((message) => ({ type: 'failed', streamId: message.streamId, code: 'E-ANALYZE-FAILED' }))
    await waitFor(() => expect(screen.getAllByRole('alert').filter((card) => card.textContent?.includes('오류 번호 E-ANALYZE-FAILED'))).toHaveLength(1))
    expect(countIn('stats-patients', BIT_NOTE)).toBe(1)
    expect(countIn('stats-ops', BIT_NOTE)).toBe(1)
    expect(countIn('stats-doctors', BIT_NOTE)).toBe(1)
  })

  it('AC-9905.1·AC-9903.2·AC-9103.1 만든 줄은 이름·코드만 세 칸 묻기에 싣고, 줄을 다 읽어 줄이 바뀌면 다시 묻는다. 새 칸은 원장님별 탭 카드의 끝(환자·매출 → 예약·전환 다음)이다', async () => {
    const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
    let give: (lines: Awaited<ReturnType<typeof readDoctorLines>>) => void = () => undefined
    vi.mocked(readDoctorLines).mockImplementation(() => new Promise((resolve) => (give = resolve)))
    await loadedWithBit((message) => ({ type: 'sections-result', streamId: message.streamId, view: BIT_READY }))
    await waitFor(() => expect(sectionsAsked.calls).toHaveLength(1))
    expect(sectionsAsked.calls[0]).toMatchObject({ from: R30.current.from, to: R30.current.to, lines: { fresh: [], dose: [] } })
    await act(async () =>
      give([
        { id: id(1), kind: 'fresh', name: '가짜 주사', codes: ['INJA', 'INJB'] },
        { id: id(2), kind: 'dose', name: 'INJA', codes: ['INJA'] },
      ]),
    )
    await waitFor(() => expect(sectionsAsked.calls).toHaveLength(2))
    expect((sectionsAsked.calls[1] as { lines: unknown }).lines).toEqual({
      fresh: [{ name: '가짜 주사', codes: ['INJA', 'INJB'] }],
      dose: [{ name: 'INJA', codes: ['INJA'] }],
    })
    expect(h3sIn(card('stats-doctors'))).toEqual(['원장님별 환자·매출', '원장님별 예약·전환', '원장님별 진료'])
    const doctors = within(card('stats-doctors')).getByRole('heading', { name: '원장님별 예약·전환', level: 3 }).closest('section')!
    expect(doctors.nextElementSibling).toBe(within(card('stats-doctors')).getByRole('heading', { name: '원장님별 진료', level: 3 }).closest('section'))
  })
})

// ── 비트 저장에 세 칸 합계(sections)를 싣기 (spec stats-bit-ai AC-2902.2) ──
describe('AC-2902.2 통계 화면 비트 저장', () => {
  const SECTIONS: MonthSections[] = [
    {
      v: 1,
      month: '2026-11',
      partial: true,
      mix: { people: 0, age: [], insurance: [], town: [] },
      hours: { openDays: [0, 0, 0, 0, 0, 0, 0], weekdays: [0, 0, 0, 0, 0, 0, 0], hours: Array(13).fill(0), unknown: 0 },
      doctors: [{ name: '김가상', patients: 0, newPatients: 0, amount: 0 }],
    },
  ]

  it('AC-2902.2 비트에서 불러오면 Worker가 준 sections를 달·일 숫자와 함께 저장에 그대로 넘긴다(화면 모양은 그대로)', async () => {
    const port = fakeChrome()
    fakeWorker({ ...LOADED, sections: SECTIONS })
    draw()
    sayHello(port)
    await sectionsShown()
    pressLoad(port)
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    expect(vi.mocked(saveStats).mock.calls[0][0]).toStrictEqual({
      months: LOADED.months,
      days: LOADED.days,
      covered: LOADED.covered,
      source: 'bit',
      sections: SECTIONS,
    })
  })
})

// ── 불러올 기간을 나눠 차례로 읽고 저장·멈춤·이어서 (stats-load-range TASK-5, REQ-3303) ──
// 오늘은 이 파일의 TODAY(2026-11-13)이고 '최근 30일'을 보는 중이다. 전체 기간은 2년씩 넷(keepAt 0)이다(loadPlan.ts planLoad)
describe('REQ-3303 stats-load-range: 차례대로 읽고 저장·멈춤·이어서', () => {
  const YESTERDAY = '2026-11-12'
  const ALL = '전체 기간'
  const RESUME = '이어서 불러오기'
  const OTHER_VISITS = 4321 // 첫 불러오기 말고 다른 답의 보고 숫자(보고 문장은 첫 조각 답으로만 정한다)
  // 넷의 read(새것부터, 이웃 조각 쪽으로 31일씩 더 읽는다)
  const ALL_READS: DateRange[] = [
    { from: '2024-10-31', to: TODAY },
    { from: '2022-10-31', to: '2024-12-31' },
    { from: '2020-10-31', to: '2022-12-31' },
    { from: '2020-01-01', to: '2020-12-31' },
  ]
  // 넷이 저장할 것(partSave): 아래 답의 날 줄(read 첫날·40일 뒤·끝날) 가운데 save 안의 날, 덮은 기간은 save와 겹친 곳.
  // 둘째 ~ 넷째(가장 새 조각이 아님)는 날 줄의 after30이 null이다(AC-3302.7)
  const ALL_SAVES = [
    { days: ['2024-12-10', TODAY], covered: { from: '2024-12-01', to: YESTERDAY } },
    { days: ['2022-12-10'], covered: { from: '2022-12-01', to: '2024-11-30' } },
    { days: ['2020-12-10'], covered: { from: '2020-12-01', to: '2022-11-30' } },
    { days: ['2020-01-01', '2020-02-10'], covered: { from: '2020-01-01', to: '2020-11-30' } },
  ]
  const ALL_MONTHS = ['2024년 12월 – 2026년 11월', '2022년 12월 – 2024년 11월', '2020년 12월 – 2022년 11월', '2020년 1월 – 2020년 11월']
  const progress = (k: number, n: number, months: string) => `비트 PC에서 읽는 중이에요 (${k}/${n} · ${months}). 다 끝날 때까지 이 창을 닫지 마세요.`
  const DONE = ['2020년 1월 1일 – 2026년 11월 12일을 저장했어요.', '이제 위쪽 기간 고르기에서 2020년부터 어느 달·해든 볼 수 있어요.']
  const PRIVACY = '환자 개인정보는 의원 PC 밖으로 나가지 않아요. 서버에는 숫자만 저장해요.'

  type Answer = (nth: number, message: StatsLoadRequest) => StatsWorkerMessage | null

  const todayReport = (visits: number): ClinicReportNumbers => {
    const base = numbers(TODAY)
    return base.ok ? { ...base, totalVisits: visits } : base
  }

  // 읽은 범위로 만든 답: 날 줄은 read 첫날·40일 뒤·끝날, 덮은 기간은 끝난 마지막 날(어제)까지. 보고 숫자는 첫 불러오기만 120명
  function viewOf({ from, to }: DateRange, nth: number): StatsLoaded {
    return {
      range: { from, to },
      covered: { from, to: compareYmd(to, YESTERDAY) > 0 ? YESTERDAY : to },
      quality: 'valid',
      checks: { noChart: 0, duplicate: 0, noFirst: 0 },
      months: [],
      days: [day(from), day(addDays(from, 40)), day(to)],
      report: { daily: [todayReport(nth === 0 ? 120 : OTHER_VISITS)], monthly: [numbers('2026-11')] },
    }
  }
  const incompleteOf = (message: StatsLoadRequest, nth: number): StatsWorkerMessage => ({
    type: 'loaded',
    streamId: message.streamId,
    view: { ...viewOf(message, nth), quality: 'incomplete', checks: { noChart: 2, duplicate: 0, noFirst: 0 }, months: null, days: null },
  })

  // 불러오기 답을 몇 번째 불러오기(nth, 0부터)인지로 고르는 가짜 Worker. answer가 null이면 읽은 범위의 기본 답이다
  function partsWorker(answer: Answer = () => null) {
    const fake = fakeWorker()
    let nth = 0
    fake.worker.postMessage.mockImplementation((message: StatsWorkerRequest) => {
      fake.sent.push(message)
      const reply = (data: StatsWorkerMessage) => queueMicrotask(() => fake.worker.onmessage?.({ data } as MessageEvent<StatsWorkerMessage>))
      if (message.type === 'load') {
        const at = nth++
        reply(answer(at, message) ?? { type: 'loaded', streamId: message.streamId, view: viewOf(message, at) })
      }
      if (message.type === 'split') reply({ type: 'split-result', streamId: message.streamId, view: SPLIT })
    })
    return fake
  }

  async function readyWith(answer?: Answer) {
    const port = fakeChrome()
    const fake = partsWorker(answer)
    draw()
    sayHello(port)
    await sectionsShown()
    return { port, fake }
  }

  const rowsSent = (port: FakePort) => port.sent.filter((message) => message.cmd === 'stats.rows')
  const loadsSent = (sent: StatsWorkerRequest[]) => sent.filter((message): message is StatsLoadRequest => message.type === 'load')
  const splitsSent = (sent: StatsWorkerRequest[]) => sent.filter((message) => message.type === 'split')
  // 불러올 기간(stats-tabs AC-9105.3·9105.6): 옛 '불러올 기간' 고르기 + [비트에서 불러오기]를 pickSpan(고른 이름을 둠) + pressStart(그 기간 단추를 누름)로 쓴다.
  // 지금 보는 기간 = 기간 카드 [이 기간 불러오기], 넓은 기간 = [더 불러오기] 판 항목. 오늘 진료 끝은 기간 카드 둘째 줄 체크다
  let span = VIEW_SPAN
  beforeEach(() => {
    span = VIEW_SPAN
  })
  const pickSpan = (name: string) => {
    span = name
  }
  const pressStart = () => pressSpan(span)
  const closeToday = () => {
    fireEvent.click(screen.getByRole('checkbox', { name: '오늘 진료 끝' }))
  }
  const reportText = () => heading('원장님 보고 문장')!.closest('section')!.textContent ?? ''
  const boxOf = (text: string) => screen.getByText(text).closest('[role="status"]') as HTMLElement
  const failRows = (port: FakePort, code = 'E-STATS-TOO-BIG') => act(() => port.reply({ v: 1, id: port.last().id, type: 'error', code }))
  const cardsWith = (code: string) => screen.queryAllByRole('alert').filter((card) => card.textContent?.includes(code))

  // k번째(1부터) 요청이 나오기를 기다려 끝낸다. 요청은 앞 조각 저장이 끝난 뒤에 나온다
  async function finishPart(port: FakePort, k: number) {
    await waitFor(() => expect(rowsSent(port)).toHaveLength(k))
    return finishStream(port)
  }

  async function finishAll(port: FakePort, from = 1, to = ALL_READS.length) {
    for (let k = from; k <= to; k++) await finishPart(port, k)
  }

  // 2024년(월별)을 고른다: 월별(올해) → 이전 해 두 번
  async function pickYear2024() {
    fireEvent.click(within(screen.getAllByRole('group', { name: '보는 단위' })[0]!).getByRole('button', { name: '월별' }))
    await sectionsShown()
    for (let i = 0; i < 2; i++) {
      fireEvent.click(screen.getByRole('button', { name: '이전 해' }))
      await sectionsShown()
    }
    expect(pageText()).toContain('2024년 1월 1일 – 12월 31일 · 월별')
  }

  it('AC-3303.1·AC-4303.1 지금 보는 기간(처음 값)은 지금과 같다: 요청 하나 · keep 칸 없음 · 누른 closeToday · Worker 값 그대로 저장 · 끝난 상자 없음', async () => {
    const { port, fake } = await drawReady()
    closeToday()
    pressStart()
    expect(pageText()).toContain('비트 PC에서 읽는 중이에요. 기간이 길면 1분쯤 걸려요.')
    const request = finishStream(port)
    expect(request.args).toEqual({ from: R30.load.from, to: TODAY })
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    const loads = loadsSent(fake.sent)
    expect(loads).toEqual([
      { type: 'load', streamId: request.id, from: R30.load.from, to: TODAY, today: TODAY, closeToday: true, groups: defsOf(SAVED_GROUP), monthOnce: { picks: null } },
    ])
    expect('keep' in loads[0]!).toBe(false)
    expect(vi.mocked(saveStats).mock.calls[0]![0]).toStrictEqual({ months: LOADED.months, days: LOADED.days, covered: LOADED.covered, source: 'bit' })
    await loadIsFree()
    await sectionsShown()
    await waitFor(() => expect(pageText()).toContain('18:42 · 비트 PC · 방금'))
    expect(rowsSent(port)).toHaveLength(1)
    expect(pageText()).not.toContain('을 저장했어요.')
    expect(screen.queryByRole('button', { name: RESUME })).toBeNull()
  })

  it.each([
    ['최근 1년', '2025-12-01'],
    ['최근 2년', '2024-12-01'],
  ])('AC-3303.1 %s도 한 번에 읽는 길이면 요청 하나 · keep 칸 없음 · 끝난 상자 없음', async (name, from) => {
    const { port, fake } = await drawReady()
    pickSpan(name)
    pressStart()
    const request = finishStream(port)
    expect(request.args).toEqual({ from, to: TODAY })
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    await loadIsFree()
    const loads = loadsSent(fake.sent)
    expect(loads).toHaveLength(1)
    expect('keep' in loads[0]!).toBe(false)
    expect(loads[0]).toMatchObject({ from, to: TODAY, closeToday: false })
    expect(rowsSent(port)).toHaveLength(1)
    expect(pageText()).not.toContain('을 저장했어요.')
  })

  it('AC-3303.2 전체 기간은 넷을 새것부터 읽고, 다음 요청은 앞 조각의 저장이 끝난 뒤에야 보낸다', async () => {
    const { port } = await readyWith()
    const saves: (() => void)[] = []
    vi.mocked(saveStats).mockImplementation(() => new Promise((resolve) => void saves.push(() => resolve({ saved: 1 }))))
    pickSpan(ALL)
    pressStart()
    for (const [k, read] of ALL_READS.entries()) {
      await waitFor(() => expect(rowsSent(port)).toHaveLength(k + 1))
      expect(finishStream(port).args).toEqual(read)
      await waitFor(() => expect(saves).toHaveLength(k + 1))
      await flush()
      expect(rowsSent(port)).toHaveLength(k + 1) // 이 조각의 저장이 끝나기 전에는 다음 조각을 묻지 않는다
      await act(async () => saves[k]!())
    }
    await loadIsFree()
    expect(rowsSent(port)).toHaveLength(ALL_READS.length)
  })

  it('AC-3303.2·AC-4303.1 closeToday는 첫 조각만 누른 값, keep은 keepAt(첫) 조각만 칸이 없고 나머지는 false, 조각마다 partSave 값으로 한 번씩 저장하고 묶음은 누를 때 한 번 읽는다', async () => {
    const { port, fake } = await readyWith()
    await waitFor(() => expect(listStatsRxGroups).toHaveBeenCalledTimes(1))
    closeToday()
    pickSpan(ALL)
    pressStart()
    const ids: unknown[] = []
    for (let k = 1; k <= ALL_READS.length; k++) ids.push((await finishPart(port, k)).id)
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(ALL_READS.length))
    await loadIsFree()

    const loads = loadsSent(fake.sent)
    expect(loads).toEqual(
      ALL_READS.map((read, k) => ({
        type: 'load',
        streamId: ids[k],
        ...read,
        today: TODAY,
        closeToday: k === 0,
        groups: defsOf(SAVED_GROUP),
        ...(k === 0 ? {} : { keep: false }),
        monthOnce: { picks: null },
      })),
    )
    expect('keep' in loads[0]!).toBe(false)
    expect(vi.mocked(saveStats).mock.calls.map(([input]) => input)).toStrictEqual(
      ALL_SAVES.map(({ days, covered }, k) => ({
        months: [],
        days: days.map((ymd) => (k === 0 ? day(ymd) : { ...day(ymd), revisit: { ...day(ymd).revisit, after30: null } })),
        covered,
        source: 'bit',
      })),
    )
    expect(listStatsRxGroups).toHaveBeenCalledTimes(2)
    // 오늘 진료 끝으로 눌렀으니 저장한 끝날은 오늘이다(AC-3303.5)
    expect(await screen.findByText('2020년 1월 1일 – 2026년 11월 13일을 저장했어요.')).toBeTruthy()
  })

  it('AC-4303.1·AC-2303.2 나눠 읽기는 누를 때 고른 처방을 한 번만 읽고 모든 조각의 load가 같은 monthOnce를 싣는다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue([{ code: 'a100', name: '가짜 고른 처방' }])
    const { port, fake } = await readyWith()
    await waitFor(() => expect(readRxPicks).toHaveBeenCalledTimes(2)) // 처방 골라 보기 칸 · 1회 신환 환자 카드
    pickSpan(ALL)
    pressStart()
    await finishAll(port)
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(ALL_READS.length))
    await loadIsFree()
    const loads = loadsSent(fake.sent)
    expect(loads).toHaveLength(ALL_READS.length)
    for (const load of loads) expect(load.monthOnce).toEqual({ picks: { key: pickKeyOf(['A100']), codes: ['A100'] } })
    expect(readRxPicks).toHaveBeenCalledTimes(3)
  })

  it('AC-3303.3 최근 30일 + 전체 기간: 보고 문장은 첫 조각 답이고, 처방별 신환·재진과 세 칸은 첫 조각(keepAt) 뒤 한 번만 최근 30일로 묻는다', async () => {
    const { port, fake } = await readyWith()
    pickSpan(ALL)
    pressStart()
    await finishAll(port)
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(ALL_READS.length))
    await loadIsFree()
    await sectionsShown()
    expect(await screen.findByText('가짜처방')).toBeTruthy()

    const splits = splitsSent(fake.sent)
    expect(splits).toHaveLength(1)
    expect(splits[0]).toMatchObject({ from: R30.current.from, to: R30.current.to })
    expect(sectionsSent(fake.sent)).toHaveLength(1)
    expect(sectionsSent(fake.sent)[0]).toMatchObject({ from: R30.current.from, to: R30.current.to })
    expect(fake.sent.indexOf(splits[0]!)).toBeGreaterThan(fake.sent.indexOf(loadsSent(fake.sent)[0]!))
    expect(reportText()).toContain('120명')
    expect(reportText()).not.toContain('4,321')
  })

  it('AC-3303.3 2024년(월별) + 지금 보는 기간: 조각 둘이고 keep은 둘째만 칸이 없으며, 처방별·세 칸은 둘째 조각을 읽은 뒤 2024년으로 묻는다', async () => {
    const { port, fake } = await readyWith()
    await pickYear2024()
    pressStart()
    expect((await finishPart(port, 1)).args).toEqual({ from: '2024-10-31', to: TODAY })
    await waitFor(() => expect(rowsSent(port)).toHaveLength(2))
    expect(splitsSent(fake.sent)).toEqual([]) // 첫 조각(keep: false)을 읽은 뒤에는 묻지 않는다
    expect(sectionsSent(fake.sent)).toEqual([])
    expect(finishStream(port).args).toEqual({ from: '2023-01-01', to: '2024-12-31' })
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(2))
    await loadIsFree()

    const loads = loadsSent(fake.sent)
    expect(loads.map((message) => ('keep' in message ? message.keep : '칸 없음'))).toEqual([false, '칸 없음'])
    await waitFor(() => expect(splitsSent(fake.sent)).toHaveLength(1))
    const split = splitsSent(fake.sent)[0]!
    expect(split).toMatchObject({ from: '2024-01-01', to: '2024-12-31' })
    expect(sectionsSent(fake.sent)[0]).toMatchObject({ from: '2024-01-01', to: '2024-12-31' })
    expect(fake.sent.indexOf(split)).toBeGreaterThan(fake.sent.indexOf(loads[1]!))
    expect(await screen.findByText('가짜처방')).toBeTruthy()
    await sectionsShown()
    // 고른 기간이면 보고 칸은 [고른 기간 보고]가 먼저다(AC-1707.1). 불러온 보고 문장은 [오늘 일일보고]에 있다
    fireEvent.click(within(reportGroup()).getByRole('button', { name: '오늘 일일보고' }))
    expect(reportText()).toContain('120명')
    expect(reportText()).not.toContain('4,321')
    expect(boxOf('2023년 1월 1일 – 2026년 11월 12일을 저장했어요.').textContent).toContain('이제 위쪽 기간 고르기에서 2023년부터 어느 달·해든 볼 수 있어요.')
  })

  it('AC-3303.4·AC-9105.8 나눠 읽는 동안 읽는 중 줄은 (k/N · 그 조각의 달)이고, 다 끝날 때까지 불러오기·파일·판 항목 단추가 막힌다', async () => {
    const { port } = await readyWith()
    pickSpan(ALL)
    pressStart()
    for (const [k, months] of ALL_MONTHS.entries()) {
      await waitFor(() => expect(rowsSent(port)).toHaveLength(k + 1))
      expect(pageText()).toContain(progress(k + 1, 4, months))
      expect(pageText()).not.toContain('기간이 길면 1분쯤 걸려요.')
      expect(within(periodCard()).getByRole('button', { name: '불러오는 중' }).getAttribute('aria-disabled')).toBe('true')
      openMore()
      expect(screen.getByRole('button', { name: '파일 고르기' }).getAttribute('aria-disabled')).toBe('true')
      for (const name of SPAN_ITEMS) expect(within(periodCard()).getByRole('button', { name }).getAttribute('aria-disabled'), name).toBe('true')
      finishStream(port)
    }
    await loadIsFree()
    expect(pageText()).not.toContain('비트 PC에서 읽는 중이에요')
  })

  it('AC-3303.5·AC-9105.10 넷을 다 저장하면 기간 카드(개인정보 안내 줄이 든 [더 불러오기] 판 포함) 아래 상자(role=status)에 저장한 날짜(해를 넘으면 양 끝에 해)와 볼 수 있는 해가 있다', async () => {
    const { port } = await readyWith()
    pickSpan(ALL)
    pressStart()
    await finishAll(port)
    const first = await screen.findByText(DONE[0]!)
    const box = boxOf(DONE[0]!)
    expect(box.textContent).toBe(DONE.join(''))
    expect(first.className).toContain('font-semibold')
    expect(screen.getByText(DONE[1]!).className).toContain('text-small')
    expect(periodCard().compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(periodCard().contains(box)).toBe(false)
    expect(screen.getByText(PRIVACY).compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByRole('button', { name: RESUME })).toBeNull()
    await loadIsFree()
  })

  it('AC-3303.6·AC-4001.7 셋째 조각에서 통로가 끊기면 앞 둘은 저장된 채 멈추고, 불러오기 상자 아래 상자에 번호와 [이어서 불러오기]가 있으며 오류 카드·넷째 요청은 없다', async () => {
    const { port } = await readyWith()
    pickSpan(ALL)
    pressStart()
    await finishAll(port, 1, 2)
    await waitFor(() => expect(rowsSent(port)).toHaveLength(3))
    act(() => port.fireDisconnect())

    const box = await waitFor(() => boxOf('4번 가운데 2번째까지 저장하고 멈췄어요.'))
    expect(box.textContent).toContain('2022년 12월 – 2026년 11월은 저장됐어요. 남은 2020년 1월 – 2022년 11월은 [이어서 불러오기]로 읽어요. (오류 번호 E-BRIDGE-DISCONNECTED)')
    expect(within(box).getByRole('button', { name: RESUME })).toBeTruthy()
    expect(screen.getByText('4번 가운데 2번째까지 저장하고 멈췄어요.').className).toContain('font-semibold')
    expect(screen.getByText(PRIVACY).compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await flush()
    expect(saveStats).toHaveBeenCalledTimes(2)
    expect(rowsSent(port)).toHaveLength(3)
    expect(cardsWith('E-BRIDGE-DISCONNECTED')).toEqual([])
    expect(pageText()).not.toContain('을 저장했어요.')
  })

  it.each<[string, string, Answer, (port: FakePort) => unknown]>([
    ['통로', 'E-STATS-TOO-BIG', () => null, (port) => failRows(port)],
    ['Worker', 'E-ANALYZE-FAILED', (nth, message) => (nth === 2 ? { type: 'failed', streamId: message.streamId, code: 'E-ANALYZE-FAILED' } : null), (port) => finishStream(port)],
  ])('AC-3303.6 셋째 조각의 %s 오류 번호(%s)는 멈춤 상자에만 있고 오류 카드가 없으며 넷째를 읽지 않는다', async (_name, code, answer, failThird) => {
    const { port } = await readyWith(answer)
    pickSpan(ALL)
    pressStart()
    await finishAll(port, 1, 2)
    await waitFor(() => expect(rowsSent(port)).toHaveLength(3))
    failThird(port)

    const box = await waitFor(() => boxOf('4번 가운데 2번째까지 저장하고 멈췄어요.'))
    expect(box.textContent).toContain(`남은 2020년 1월 – 2022년 11월은 [이어서 불러오기]로 읽어요. (오류 번호 ${code})`)
    await loadIsFree()
    await flush()
    expect(saveStats).toHaveBeenCalledTimes(2)
    expect(rowsSent(port)).toHaveLength(3)
    expect(cardsWith(code)).toEqual([])
  })

  it('AC-3303.6 둘째 조각 저장이 실패하면 멈춤 상자(E-STATS-SAVE-FAILED)와 [다시 저장] 카드가 함께 있고 셋째를 읽지 않는다', async () => {
    vi.mocked(saveStats).mockResolvedValueOnce({ saved: 1 }).mockRejectedValueOnce(new Error('가짜 실패'))
    const { port } = await readyWith()
    pickSpan(ALL)
    pressStart()
    await finishAll(port, 1, 2)

    const box = await waitFor(() => boxOf('4번 가운데 1번째까지 저장하고 멈췄어요.'))
    expect(box.textContent).toContain('2024년 12월 – 2026년 11월은 저장됐어요. 남은 2020년 1월 – 2024년 11월은 [이어서 불러오기]로 읽어요. (오류 번호 E-STATS-SAVE-FAILED)')
    expect(within(box).getByRole('button', { name: RESUME })).toBeTruthy()
    expect(await screen.findByRole('button', { name: '다시 저장' })).toBeTruthy()
    expect(cardsWith('E-STATS-SAVE-FAILED')).toHaveLength(1)
    await loadIsFree()
    await flush()
    expect(saveStats).toHaveBeenCalledTimes(2)
    expect(rowsSent(port)).toHaveLength(2)
  })

  it('AC-3303.7 둘째 조각이 확인 필요면 저장하지 않고 멈추며, 상자에 확인 건수 글이 있고 확인 카드·"저장하지 않았어요" 출처 줄은 없다', async () => {
    const { port } = await readyWith((nth, message) => (nth === 1 ? incompleteOf(message, nth) : null))
    pickSpan(ALL)
    pressStart()
    await finishAll(port, 1, 2)

    const box = await waitFor(() => boxOf('4번 가운데 1번째까지 저장하고 멈췄어요.'))
    expect(box.textContent).toContain(
      '2024년 12월 – 2026년 11월은 저장됐어요. 남은 2020년 1월 – 2024년 11월은 [이어서 불러오기]로 읽어요. 차트번호 없는 내원 2건이 있어요. 비트에서 이 기록을 고친 뒤 다시 불러와 주세요.',
    )
    expect(box.textContent).not.toContain('오류 번호')
    await loadIsFree()
    await sectionsShown()
    expect(pageText()).not.toContain('일부 기록을 확인하지 못해 저장하지 않았어요')
    expect(pageText()).not.toContain('방금 불러온 숫자는 저장하지 않았어요')
    expect(saveStats).toHaveBeenCalledTimes(1)
    expect(rowsSent(port)).toHaveLength(2)
  })

  it.each<[string, { answer?: Answer; before?: () => void; fail?: (port: FakePort) => unknown; shown: () => Promise<unknown> }]>([
    ['읽기 실패', { fail: (port) => failRows(port), shown: async () => expect(cardsWith('오류 번호 E-STATS-TOO-BIG')).toHaveLength(1) }],
    [
      '확인 필요',
      {
        answer: (nth, message) => (nth === 0 ? incompleteOf(message, nth) : null),
        shown: async () => {
          await screen.findByText('일부 기록을 확인하지 못해 저장하지 않았어요')
          expect(pageText()).toContain('처방별 신환·재진과 보고 문장은 방금 불러온 숫자예요.')
          expect(pageText()).toContain('차트번호 없는 내원 2건이 있어요. 비트에서 이 기록을 고친 뒤 다시 불러와 주세요.')
        },
      },
    ],
    ['저장 실패', { before: () => vi.mocked(saveStats).mockRejectedValueOnce(new Error('가짜 실패')), shown: () => screen.findByRole('button', { name: '다시 저장' }) }],
  ])('AC-3303.8 첫 조각의 %s는 지금과 같은 카드이고 다음 조각을 읽지 않으며 멈춘 상자·[이어서 불러오기]가 없다', async (_name, { answer, before, fail, shown }) => {
    before?.()
    const { port } = await readyWith(answer)
    pickSpan(ALL)
    pressStart()
    await waitFor(() => expect(rowsSent(port)).toHaveLength(1))
    if (fail) fail(port)
    else finishStream(port)
    await waitFor(shown)
    await loadIsFree()
    await flush()
    expect(rowsSent(port)).toHaveLength(1)
    expect(pageText()).not.toContain('저장하고 멈췄어요')
    expect(screen.queryByRole('button', { name: RESUME })).toBeNull()
  })

  it('AC-3303.9 [이어서 불러오기]는 남은 조각(셋째부터)만 같은 차례·keep false·closeToday false로 읽고, 보고 문장은 그대로이며 끝나면 처음 누를 때의 끝날로 다 끝난 상자다', async () => {
    const { port, fake } = await readyWith()
    closeToday()
    pickSpan(ALL)
    pressStart()
    await finishAll(port, 1, 2)
    await waitFor(() => expect(rowsSent(port)).toHaveLength(3))
    failRows(port)
    await waitFor(() => boxOf('4번 가운데 2번째까지 저장하고 멈췄어요.'))
    await loadIsFree()
    await sectionsShown()
    expect(reportText()).toContain('120명')
    const splits = splitsSent(fake.sent).length
    const loadsBefore = loadsSent(fake.sent).length

    fireEvent.click(screen.getByRole('button', { name: RESUME }))
    await waitFor(() => expect(rowsSent(port)).toHaveLength(4))
    expect(pageText()).toContain(progress(3, 4, ALL_MONTHS[2]!))
    expect(screen.queryByRole('button', { name: RESUME })).toBeNull()
    expect(screen.getByRole('button', { name: '불러오는 중' }).getAttribute('aria-disabled')).toBe('true')
    expect(finishStream(port).args).toEqual(ALL_READS[2])
    expect((await finishPart(port, 5)).args).toEqual(ALL_READS[3])

    expect(await screen.findByText('2020년 1월 1일 – 2026년 11월 13일을 저장했어요.')).toBeTruthy()
    await loadIsFree()
    const resumed = loadsSent(fake.sent).slice(loadsBefore)
    expect(resumed.map(({ from, to, closeToday: close, keep }) => ({ from, to, closeToday: close, keep }))).toEqual([
      { ...ALL_READS[2], closeToday: false, keep: false },
      { ...ALL_READS[3], closeToday: false, keep: false },
    ])
    expect(vi.mocked(saveStats).mock.calls.map(([input]) => input.covered)).toEqual(ALL_SAVES.map(({ covered }) => covered))
    expect(rowsSent(port)).toHaveLength(5)
    await sectionsShown()
    expect(reportText()).toContain('120명')
    expect(reportText()).not.toContain('4,321')
    expect(splitsSent(fake.sent)).toHaveLength(splits)
    expect(screen.queryByRole('button', { name: RESUME })).toBeNull()
  })

  it('AC-3303.9 이어서 읽다 또 멈추면 새 수로 멈춤 상자이고, 다시 [이어서 불러오기]로 남은 하나만 읽는다', async () => {
    const { port } = await readyWith()
    pickSpan(ALL)
    pressStart()
    await finishAll(port, 1, 2)
    await waitFor(() => expect(rowsSent(port)).toHaveLength(3))
    failRows(port)
    await waitFor(() => boxOf('4번 가운데 2번째까지 저장하고 멈췄어요.'))
    await loadIsFree()

    fireEvent.click(screen.getByRole('button', { name: RESUME }))
    await finishPart(port, 4)
    await waitFor(() => expect(rowsSent(port)).toHaveLength(5))
    failRows(port, 'E-BIT-READ-FAILED')
    const box = await waitFor(() => boxOf('4번 가운데 3번째까지 저장하고 멈췄어요.'))
    expect(box.textContent).toContain('2020년 12월 – 2026년 11월은 저장됐어요. 남은 2020년 1월 – 2020년 11월은 [이어서 불러오기]로 읽어요. (오류 번호 E-BIT-READ-FAILED)')
    expect(pageText()).not.toContain('2번째까지 저장하고 멈췄어요')
    await loadIsFree()

    fireEvent.click(screen.getByRole('button', { name: RESUME }))
    expect((await finishPart(port, 6)).args).toEqual(ALL_READS[3])
    expect(await screen.findByText(DONE[0]!)).toBeTruthy()
    await loadIsFree()
    expect(saveStats).toHaveBeenCalledTimes(4)
    expect(rowsSent(port)).toHaveLength(6)
  })

  it('AC-3303.9 다른 일([다시 저장])을 하는 동안 [이어서 불러오기]는 aria-disabled이고 눌러도 읽지 않으며, 끝나면 다시 누를 수 있다', async () => {
    vi.mocked(saveStats).mockResolvedValueOnce({ saved: 1 }).mockRejectedValueOnce(new Error('가짜 실패'))
    const { port } = await readyWith()
    pickSpan(ALL)
    pressStart()
    await finishAll(port, 1, 2)
    await waitFor(() => boxOf('4번 가운데 1번째까지 저장하고 멈췄어요.'))
    await loadIsFree()

    let finishSave: () => void = () => undefined
    vi.mocked(saveStats).mockImplementationOnce(() => new Promise((resolve) => (finishSave = () => resolve({ saved: 1 }))))
    fireEvent.click(await screen.findByRole('button', { name: '다시 저장' }))
    const resume = screen.getByRole('button', { name: RESUME })
    expect(resume.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(resume)
    await flush()
    expect(rowsSent(port)).toHaveLength(2)

    await act(async () => finishSave())
    await waitFor(() => expect(screen.getByRole('button', { name: RESUME }).getAttribute('aria-disabled')).toBeNull())
    expect(boxOf('4번 가운데 1번째까지 저장하고 멈췄어요.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: RESUME }))
    expect((await finishPart(port, 3)).args).toEqual(ALL_READS[1])
  })

  it('AC-3303.10 셋째 조각에서 끊겨 멈춘 뒤 연결이 ready가 아니면 [이어서 불러오기]는 aria-disabled이고 눌러도 읽지 않으며, [다시 확인]으로 ready가 되면 남은 셋째부터 읽는다', async () => {
    const { port, fake } = await readyWith()
    pickSpan(ALL)
    pressStart()
    await finishAll(port, 1, 2)
    await waitFor(() => expect(rowsSent(port)).toHaveLength(3))
    act(() => port.fireDisconnect())
    const STOPPED = '4번 가운데 2번째까지 저장하고 멈췄어요.'
    await waitFor(() => boxOf(STOPPED))
    openMore() // [파일 고르기]는 [더 불러오기] 판 안이다(stats-tabs AC-9105.5)
    await waitFor(() => expect(screen.getByRole('button', { name: '파일 고르기' }).getAttribute('aria-disabled')).toBeNull())
    const loadsBefore = loadsSent(fake.sent).length
    const boxText = boxOf(STOPPED).textContent

    // 끊김('disconnected'): 막혀 있고 눌러도 요청·일이 없으며 상자 글은 그대로다
    const resume = screen.getByRole('button', { name: RESUME })
    expect(resume.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(resume)
    await flush()
    expect(rowsSent(port)).toHaveLength(3)
    expect(loadsSent(fake.sent)).toHaveLength(loadsBefore)
    expect(screen.getByRole('button', { name: '파일 고르기' }).getAttribute('aria-disabled')).toBeNull()
    expect(boxOf(STOPPED).textContent).toBe(boxText)

    // 연결 확인 중('connecting')도 막혀 있다
    fireEvent.click(screen.getByRole('button', { name: '다시 확인' }))
    expect(screen.getByRole('button', { name: RESUME }).getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: RESUME }))
    await flush()
    expect(rowsSent(port)).toHaveLength(3)

    // 'ready'가 되면 풀리고, 누르면 넷째 요청이 셋째 조각의 read다
    sayHello(port)
    await findLoadButton()
    await waitFor(() => expect(screen.getByRole('button', { name: RESUME }).getAttribute('aria-disabled')).toBeNull())
    expect(boxOf(STOPPED).textContent).toBe(boxText)
    fireEvent.click(screen.getByRole('button', { name: RESUME }))
    expect((await finishPart(port, 4)).args).toEqual(ALL_READS[2])
  })

  it('AC-3303.9 끝난 상자는 다음 [비트에서 불러오기]를 시작할 때 사라진다', async () => {
    const { port } = await readyWith()
    pickSpan(ALL)
    pressStart()
    await finishAll(port)
    await screen.findByText(DONE[0]!)
    await loadIsFree()

    pickSpan('지금 보는 기간')
    pressStart()
    expect(screen.queryByText(DONE[0]!)).toBeNull()
    finishStream(port)
    await loadIsFree()
    expect(screen.queryByText(DONE[0]!)).toBeNull()
  })

  it('AC-3303.9 멈춘 상자는 파일 읽기를 시작할 때 사라진다', async () => {
    fileGoesWell()
    const { port } = await readyWith()
    pickSpan(ALL)
    pressStart()
    await finishAll(port, 1, 2)
    await waitFor(() => expect(rowsSent(port)).toHaveLength(3))
    failRows(port)
    await waitFor(() => boxOf('4번 가운데 2번째까지 저장하고 멈췄어요.'))
    await loadIsFree()

    fireEvent.change(fileInput(), { target: { files: [fakeFile()] } })
    expect(screen.queryByText('4번 가운데 2번째까지 저장하고 멈췄어요.')).toBeNull()
    expect(screen.queryByRole('button', { name: RESUME })).toBeNull()
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(3))
    await loadIsFree()
    expect(screen.queryByText('4번 가운데 2번째까지 저장하고 멈췄어요.')).toBeNull()
  })

  it('AC-3303.9·AC-4001.8 화면을 다시 열면 멈춘 상자는 없다(기억하지 않는다)', async () => {
    const { port } = await readyWith()
    pickSpan(ALL)
    pressStart()
    await finishAll(port, 1, 2)
    await waitFor(() => expect(rowsSent(port)).toHaveLength(3))
    failRows(port)
    await waitFor(() => boxOf('4번 가운데 2번째까지 저장하고 멈췄어요.'))
    await loadIsFree()
    cleanup()

    const again = fakeChrome()
    partsWorker()
    draw()
    sayHello(again)
    await sectionsShown()
    expect(pageText()).not.toContain('저장하고 멈췄어요')
    expect(screen.queryByRole('button', { name: RESUME })).toBeNull()
    // [더 불러오기] 판은 닫힌 채이고 주 단추는 지금 보는 기간 [이 기간 불러오기]다(stats-tabs AC-9105.3·9105.5)
    expect(moreButton().getAttribute('aria-expanded')).toBe('false')
    expect(loadButton()).toBeTruthy()
  })

  // ── 지난 기간을 읽을 때의 화면 (stats-view-load TASK-2, REQ-8902) ──
  // 오늘 2026-11-13 · 2023년(월별) + 지금 보는 기간 = 지난 기간 계획 조각 둘(stats-view-load AC-8901.3, loadPlan.ts pastPlan):
  // save [2022-04-01 ~ 2023-12-31] [2022-01-01 ~ 2022-03-31] · read [2022-03-01 ~ 2024-03-31] [2022-01-01 ~ 2022-06-30] · keepAt 0 · whole 2022-01-01 ~ 2023-12-31
  describe('REQ-8902 stats-view-load: 지난 기간을 읽을 때의 화면', () => {
    const PAST_READS: DateRange[] = [
      { from: '2022-03-01', to: '2024-03-31' },
      { from: '2022-01-01', to: '2022-06-30' },
    ]
    const PAST_WHOLE: DateRange = { from: '2022-01-01', to: '2023-12-31' }
    const STOPPED = '2번 가운데 1번째까지 저장하고 멈췄어요.'
    const BIT_ONLY = '비트 PC에서 불러오면 보여요' // 보고 문장이 없을 때 [오늘 일일보고] 자리
    const PAST_NOTE = '처방별 신환·재진은 방금 불러온 숫자예요.'
    const NOW_NOTE = '처방별 신환·재진과 보고 문장은 방금 불러온 숫자예요.'
    // 가장 새 조각이 아닌 조각(지난 기간 조각은 모두)의 날 줄은 after30이 null이다(AC-8901.5)
    const unsure = (ymd: string) => ({ ...day(ymd), revisit: { ...day(ymd).revisit, after30: null } })
    const revenueSent = (port: FakePort) => port.sent.filter((message) => message.cmd === 'revenue.days')
    // 고른 기간이면 보고 칸은 [고른 기간 보고]가 먼저다(AC-1707.1). 비트에서 불러온 보고 문장 자리는 [오늘 일일보고]다
    const dailyReportText = () => {
      fireEvent.click(within(reportGroup()).getByRole('button', { name: '오늘 일일보고' }))
      return reportText()
    }

    // 2023년(월별)을 고른다: 월별(올해) → 이전 해 세 번
    async function pickYear2023() {
      fireEvent.click(within(screen.getAllByRole('group', { name: '보는 단위' })[0]!).getByRole('button', { name: '월별' }))
      await sectionsShown()
      for (let i = 0; i < 3; i++) {
        fireEvent.click(screen.getByRole('button', { name: '이전 해' }))
        await sectionsShown()
      }
      expect(pageText()).toContain('2023년 1월 1일 – 12월 31일 · 월별')
    }

    it('AC-8902.1·AC-8902.2·AC-8902.4·AC-4303.1 2023년(월별)을 누르면 stats.rows 둘은 조각의 read, 저장 둘은 partSave(after30 null), keep은 첫 조각만, 매출은 좁힌 whole 안의 빈 날만 읽고, 보고 문장 칸은 그대로이며 다 끝나도 끝난 상자가 없다', async () => {
      revenueSavedTo = null // 저장된 매출이 없어 좁힌 whole의 모든 날이 빈 날이다
      const { port, fake } = await readyWith()
      await pickYear2023()
      expect(dailyReportText()).toContain(BIT_ONLY)
      closeToday()
      pressStart()
      await waitFor(() => expect(rowsSent(port)).toHaveLength(1))
      expect(pageText()).toContain(progress(1, 2, '2022년 4월 – 2023년 12월'))
      const first = finishStream(port)
      expect(first.args).toEqual(PAST_READS[0])
      const second = await finishPart(port, 2)
      expect(second.args).toEqual(PAST_READS[1])
      await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(2))
      await loadIsFree()

      expect(rowsSent(port)).toHaveLength(2)
      const ids = [first.id, second.id]
      expect(loadsSent(fake.sent)).toEqual(
        PAST_READS.map((read, k) => ({
          type: 'load',
          streamId: ids[k],
          ...read,
          today: TODAY,
          closeToday: k === 0,
          groups: defsOf(SAVED_GROUP),
          ...(k === 0 ? {} : { keep: false }),
          monthOnce: { picks: null },
        })),
      )
      expect(vi.mocked(saveStats).mock.calls.map(([input]) => input)).toStrictEqual([
        { months: [], days: [unsure('2022-04-10')], covered: { from: '2022-04-01', to: '2023-12-31' }, source: 'bit' },
        { months: [], days: [unsure('2022-01-01'), unsure('2022-02-10')], covered: { from: '2022-01-01', to: '2022-03-31' }, source: 'bit' },
      ])
      // 처방별 신환·재진은 keepAt(첫) 조각을 읽은 뒤 2023년으로 묻는다
      await waitFor(() => expect(splitsSent(fake.sent)).toHaveLength(1))
      expect(splitsSent(fake.sent)[0]).toMatchObject({ from: '2023-01-01', to: '2023-12-31' })
      // 매출은 좁힌 whole(2022-01-01 ~ 2023-12-31)의 빈 날만, 새것부터 읽는다(오늘 앞 날은 묻지 않는다)
      const asked = revenueSent(port).map((message) => message.args as DateRange)
      expect(asked.length).toBeGreaterThan(0)
      expect(asked[0]!.to).toBe(PAST_WHOLE.to)
      expect(asked.at(-1)!.from).toBe(PAST_WHOLE.from)
      expect(asked.every(({ from, to }) => compareYmd(from, PAST_WHOLE.from) >= 0 && compareYmd(to, PAST_WHOLE.to) <= 0)).toBe(true)
      expect(asked.reduce((sum, range) => sum + eachDay(range).length, 0)).toBe(eachDay(PAST_WHOLE).length)
      // 보고 문장 칸은 누르기 전 그대로다(지난 기간 첫 조각의 보고 숫자 120명을 쓰지 않는다)
      await sectionsShown()
      expect(dailyReportText()).toContain(BIT_ONLY)
      expect(reportText()).not.toContain('120명')
      // 끝난 상자·[이어서 불러오기]가 없다
      expect(pageText()).not.toContain('을 저장했어요.')
      expect(screen.queryByRole('button', { name: RESUME })).toBeNull()
    })

    it('AC-8902.4 둘째 조각에서 멈추면 지금처럼 멈춘 상자와 [이어서 불러오기]가 있고, 이어서 다 읽어도 끝난 상자는 없다', async () => {
      const { port } = await readyWith()
      await pickYear2023()
      pressStart()
      await finishPart(port, 1)
      await waitFor(() => expect(rowsSent(port)).toHaveLength(2))
      failRows(port)

      const box = await waitFor(() => boxOf(STOPPED))
      expect(box.textContent).toContain('2022년 4월 – 2023년 12월은 저장됐어요. 남은 2022년 1월 – 2022년 3월은 [이어서 불러오기]로 읽어요. (오류 번호 E-STATS-TOO-BIG)')
      expect(within(box).getByRole('button', { name: RESUME })).toBeTruthy()
      await loadIsFree()
      expect(saveStats).toHaveBeenCalledTimes(1)
      expect(cardsWith('E-STATS-TOO-BIG')).toEqual([])

      fireEvent.click(screen.getByRole('button', { name: RESUME }))
      expect((await finishPart(port, 3)).args).toEqual(PAST_READS[1])
      await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(2))
      await loadIsFree()
      await flush()
      expect(pageText()).not.toContain('저장하고 멈췄어요')
      expect(pageText()).not.toContain('을 저장했어요.')
      expect(screen.queryByRole('button', { name: RESUME })).toBeNull()
    })

    it('AC-8902.3·AC-8902.2 첫 조각이 확인 필요면 확인 필요 상자의 둘째 글은 줄인 글이고, 보고 문장 칸은 그대로이며 둘째 조각을 읽지 않는다', async () => {
      const { port } = await readyWith((nth, message) => (nth === 0 ? incompleteOf(message, nth) : null))
      await pickYear2023()
      pressStart()
      await finishPart(port, 1)
      await screen.findByText('일부 기록을 확인하지 못해 저장하지 않았어요')
      expect(pageText()).toContain(PAST_NOTE)
      expect(pageText()).not.toContain(NOW_NOTE)
      expect(pageText()).toContain('차트번호 없는 내원 2건이 있어요. 비트에서 이 기록을 고친 뒤 다시 불러와 주세요.')
      await loadIsFree()
      await flush()
      expect(rowsSent(port)).toHaveLength(1)
      expect(saveStats).not.toHaveBeenCalled()
      expect(pageText()).not.toContain('저장하고 멈췄어요')
      await sectionsShown()
      expect(dailyReportText()).toContain(BIT_ONLY)
      expect(reportText()).not.toContain('120명')
    })

    it('AC-8902.3·AC-8902.2 지금 계획(최근 30일)의 첫 조각이 확인 필요면 둘째 글은 지금 글 그대로이고 보고 문장은 방금 불러온 숫자다', async () => {
      const { port } = await readyWith((nth, message) => (nth === 0 ? incompleteOf(message, nth) : null))
      pressStart()
      await finishPart(port, 1)
      await screen.findByText('일부 기록을 확인하지 못해 저장하지 않았어요')
      expect(pageText()).toContain(NOW_NOTE)
      expect(pageText()).not.toContain(PAST_NOTE)
      await loadIsFree()
      await sectionsShown()
      expect(reportText()).toContain('120명')
    })
  })
})

// ── 불러오기 띠 · 자료 글 · 접힘 (stats-pc-ux REQ-4001) → 기간 카드 · 상태 한 줄 · [더 불러오기] 판 (stats-tabs REQ-9105·REQ-9106, TASK-12) ──
// 한 줄 띠·[불러오기 설정] 접힘·띠 왼쪽 '자료: …' 글은 없어졌다(AC-9105.10). 같은 자리의 뜻(자료 글 · 펼친 칸 · 고른 기간으로 읽기 · 기억하지 않음)을 새 모양으로 본다
describe('REQ-4001 → REQ-9105·REQ-9106: 기간 카드 · 상태 한 줄 · [더 불러오기] 판', () => {
  const statusLine = () => screen.getByText('저장된 숫자', { selector: 'b' }).closest('p')!.parentElement!.parentElement!
  const panel = () => document.getElementById(moreButton().getAttribute('aria-controls') ?? '') as HTMLElement
  const expanded = () => moreButton().getAttribute('aria-expanded')

  it('AC-4001.6·AC-9106.1·AC-9106.3: 상태 한 줄 저장된 숫자 칸은 굵은 이름 + 글 + 흐린 뒷글(마지막 저장 · 출처)이고 기간 카드 바로 아래이며 `끝난 날로 저장했어요`가 없다', async () => {
    draw()
    await sectionsShown()
    expect(statusItem('저장된 숫자')).toBe('저장된 숫자이 기간 모두 있어요 · 마지막 저장 11월 13일 18:42 · 비트 PC')
    const name = screen.getByText('저장된 숫자', { selector: 'b' })
    const rest = name.parentElement!.querySelector('span')
    expect(rest?.textContent).toBe(' · 마지막 저장 11월 13일 18:42 · 비트 PC')
    expect(rest?.className).toContain('text-st-muted')
    expect(periodCard().nextElementSibling).toBe(statusLine())
    expect(pageText()).not.toContain('끝난 날로 저장했어요')
    expect(pageText()).not.toContain('자료: ')
  })

  it('AC-4001.6·AC-9106.2: 오늘까지 덮었으면 이 기간 모두, 기간 끝보다 앞에서 끝나면 일부만(날 수)이다', async () => {
    vi.mocked(readCoverage).mockResolvedValue([{ from: '2026-09-01', to: TODAY }])
    const first = draw()
    await sectionsShown()
    expect(statusItem('저장된 숫자')).toBe('저장된 숫자이 기간 모두 있어요 · 마지막 저장 11월 13일 18:42 · 비트 PC')
    first.unmount()

    vi.mocked(readCoverage).mockResolvedValue([{ from: '2026-09-01', to: '2026-11-05' }])
    draw()
    await sectionsShown()
    expect(statusItem('저장된 숫자')).toBe('저장된 숫자이 기간 일부만 있어요(30일 가운데 23일) · 마지막 저장 11월 13일 18:42 · 비트 PC')
  })

  it('AC-4001.6·AC-9106.3: 방금 불러와 저장하면 저장된 숫자 칸 끝에 ` · 방금`이 붙는다', async () => {
    const { port } = await drawReady()
    pressLoad(port)
    await waitFor(() => expect(statusItem('저장된 숫자')).toBe('저장된 숫자이 기간 모두 있어요 · 마지막 저장 11월 13일 18:42 · 비트 PC · 방금'))
    await sectionsShown()
    expect(periodCard().nextElementSibling).toBe(statusLine())
  })

  it('AC-4001.6·AC-9106.5: 파일 자료 안내 글은 상태 한 줄 바로 아래 줄이고, 기간 카드 뒤에 자료 글이 따로 없다', async () => {
    answers({ [R30.current.from]: read([day('2026-11-01')], { latest: FILE_AT, fromFile: true }) })
    draw()
    const note = await screen.findByText(FILE_NOTE)
    await sectionsShown()
    expect(statusLine().contains(note)).toBe(true)
    expect(note.previousElementSibling?.contains(screen.getByText('저장된 숫자', { selector: 'b' }))).toBe(true)
    expect(periodCard().compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('AC-4001.4·AC-9106.3: 저장된 숫자가 없으면 저장된 숫자 칸은 `아직 없어요 · [이 기간 불러오기]를 누르면 채워져요`이고 기간 카드에 [이 기간 불러오기]가 있으며 판은 닫힌 채다', async () => {
    answers({})
    vi.mocked(readCoverage).mockResolvedValue([]) // 저장된 숫자가 없으면 덮은 기간도 없다
    const port = fakeChrome()
    draw()
    sayHello(port)
    await screen.findByText('아직 저장된 통계가 없어요')
    await sectionsShown()
    expect(statusItem('저장된 숫자')).toBe('저장된 숫자아직 없어요 · [이 기간 불러오기]를 누르면 채워져요')
    expect(loadButton()).toBeTruthy()
    expect(expanded()).toBe('false')
    expect(panel().hidden).toBe(true)
  })

  it('AC-4001.4·AC-9105.3: 저장된 숫자가 있으면 기간 카드 둘째 줄에 오늘 진료 끝 · [이 기간 불러오기] · [더 불러오기]가 차례로 있고 [파일 고르기]는 판 안이다', async () => {
    await drawReady()
    const check = screen.getByRole('checkbox', { name: '오늘 진료 끝' })
    expect(periodCard().contains(check)).toBe(true)
    expect(check.compareDocumentPosition(loadButton()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(loadButton().compareDocumentPosition(moreButton()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(expanded()).toBe('false')
    expect(screen.queryByRole('button', { name: '파일 고르기' })).toBeNull()
    openMore()
    expect(panel().contains(screen.getByRole('button', { name: '파일 고르기' }))).toBe(true)
  })

  it('AC-4001.4·AC-9106.1: 저장된 숫자를 읽는 동안은 상태 한 줄이 없고 기간 카드는 있다', () => {
    vi.mocked(readDays).mockImplementation(() => new Promise(() => undefined))
    draw()
    expect(periodCard()).toBeTruthy()
    expect(statusItem('저장된 숫자')).toBeNull()
    expect(pageText()).not.toContain('자료:')
  })

  it('AC-4001.4·AC-9106.1: 읽기 실패에는 상태 한 줄이 없고 판은 닫힌 채다', async () => {
    vi.mocked(readDays).mockRejectedValueOnce(new Error('가짜 실패'))
    draw()
    await screen.findByRole('alert')
    expect(statusItem('저장된 숫자')).toBeNull()
    expect(expanded()).toBe('false')
    expect(panel().hidden).toBe(true)
  })

  it('AC-4001.4·AC-9110.1: 저장된 숫자가 없는 화면에서 불러와 저장된 숫자가 생기면 첫 안내가 없어지고 저장된 숫자 칸이 ` · 방금`이다', async () => {
    answers({})
    const port = fakeChrome()
    draw()
    sayHello(port)
    await screen.findByText('아직 저장된 통계가 없어요')

    answers(SAVED_NOW)
    pressLoad(port)
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(pageText()).toContain('18:42 · 비트 PC · 방금'))
    expect(pageText()).not.toContain('아직 저장된 통계가 없어요')
  })

  it('AC-4001.4·AC-9105.5: [더 불러오기]를 눌러 펼쳐 둔 판은 불러와 저장된 뒤에도 펼친 채다(다시 누르거나 밖을 누르거나 Esc로만 닫힌다)', async () => {
    answers({})
    const port = fakeChrome()
    draw()
    sayHello(port)
    await screen.findByText('아직 저장된 통계가 없어요')
    fireEvent.click(moreButton())
    fireEvent.click(moreButton())
    fireEvent.click(moreButton())
    expect(expanded()).toBe('true')

    answers(SAVED_NOW)
    fireEvent.click(loadButton())
    finishStream(port)
    await waitFor(() => expect(pageText()).toContain('18:42 · 비트 PC · 방금'))
    expect(expanded()).toBe('true')
  })

  it('AC-4001.4·AC-9105.1: 저장된 숫자가 없는 화면은 기간을 바꿔 다시 읽는 동안에도 기간 카드가 그대로다(깜박이지 않는다)', async () => {
    answers({})
    draw()
    await screen.findByText('아직 저장된 통계가 없어요')
    const before = periodCard()
    vi.mocked(readDays).mockImplementation(() => new Promise(() => undefined))
    pressPeriod('최근 90일')
    expect(screen.getAllByText('불러오는 중').length).toBeGreaterThan(0)
    expect(periodCard()).toBe(before)
  })

  it('AC-4001.5·AC-9105.7: 저장된 숫자가 있어도 도우미가 없으면 기간 카드 [이 기간 불러오기] 자리에 안내와 [비트 PC 연결]이 있다', async () => {
    const port = fakeChrome()
    draw()
    act(() => port.reply({ v: 1, id: port.last().id, type: 'error', code: 'E-HELPER-MISSING' }))
    await sectionsShown()
    expect(within(periodCard()).getByRole('link', { name: '비트 PC 연결' })).toBeTruthy()
    expect(queryLoadButton()).toBeNull()
    expect(screen.queryByRole('checkbox', { name: '오늘 진료 끝' })).toBeNull()
  })

  it('AC-4001.3·AC-9105.6: [더 불러오기] 판의 항목은 누르자마자 그 기간으로 읽고 판이 닫힌다', async () => {
    const { port } = await drawReady()
    openMore()
    fireEvent.click(within(periodCard()).getByRole('button', { name: '최근 1년 불러오기' }))
    expect(expanded()).toBe('false')
    expect(panel().hidden).toBe(true)
    const request = finishStream(port)
    expect(request.args).toEqual(planLoad(TODAY, R30, '1y').parts[0]!.read)
    await loadIsFree()
  })

  it('AC-4001.8·AC-9105.5: 펼쳐 둔 화면을 다시 열면 판이 닫힌 채이고 브라우저 저장소에 쓰지 않는다', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const first = draw()
    await sectionsShown()
    fireEvent.click(moreButton())
    expect(expanded()).toBe('true')
    first.unmount()

    draw()
    await sectionsShown()
    expect(expanded()).toBe('false')
    expect(setItem).not.toHaveBeenCalled()
  })
})

// ── 화면 잇기: 목차 띠 · 처방 탭 · 칸 차례 (stats-pc-ux REQ-4002·REQ-4003 TASK-6, 시안 docs/mockups/stats-pc-ux notes.md §3·§4, design.md 'StatsScreen.tsx 바뀜'·'StatsSections.tsx 바뀜') ──
describe('REQ-4002·REQ-4003·REQ-4411 → REQ-9101: 탭 줄 · 처방 탭', () => {
  // 바로가기 띠(stats-pc-ux REQ-4002)는 탭 줄(stats-tabs REQ-9101)이 되었다. 같은 자리·모양이고 링크 대신 탭이다
  const toc = () => screen.queryByRole('navigation', { name: TABS_NAME })
  const tabsOf = () => within(card('stats-rx')).getAllByRole('tab')
  const selectedTab = () => tabsOf().find((tab) => tab.getAttribute('aria-selected') === 'true')?.textContent
  const editButton = () => screen.queryByRole('button', { name: '묶음 고치기' })

  it('AC-4411.1·AC-4003.1: 요약 → 카드 다섯 차례이고 처방 카드에 탭 셋이다. 탭 이름(처방별 추세 · 처방별 신환·재진 · 처방 골라 보기)은 제목이 아니다', async () => {
    draw()
    await sectionsShown()
    expect(placesShown()).toEqual(PLACES)
    expect(tabsOf().map((tab) => tab.textContent)).toEqual(RX_TABS)
    // 숨은 패널 안에도 탭 이름 제목이 없다
    const titles = within(card('stats-rx'))
      .queryAllByRole('heading', { hidden: true })
      .map((node) => node.textContent)
    for (const name of ['처방별 추세', ...RX_TABS]) expect(titles, name).not.toContain(name)
  })

  it('AC-4411.1·AC-4003.1·AC-4408.2: 불러오는 중 자리도 같은 차례의 제목이고 자리마다 "불러오는 중" 한 줄이다', () => {
    vi.mocked(readDays).mockImplementation(() => new Promise(() => undefined))
    draw()
    expect(screen.getAllByRole('heading', { level: 2 }).map((node) => node.textContent)).toEqual(WAITING_TITLES)
    expect(screen.getAllByText('불러오는 중')).toHaveLength(WAITING_TITLES.length)
  })

  it('AC-4411.2·AC-4002.6·AC-9101.1·AC-9105.10: 탭 줄은 기간 카드·상태 한 줄 다음이고 화면 바깥 div의 바로 아래 자식이며, 탭 아홉이 차례로 그 패널을 가리키고 패널 첫 카드가 그 자리 section이다', async () => {
    draw()
    await sectionsShown()
    const nav = toc()!
    expect(nav).toBeTruthy()
    // 붙는 띠는 화면 바깥 div의 자식이어야 끝까지 붙는다(design.md 'StatsScreen.tsx 바뀜')
    const outer = screen.getByRole('heading', { name: '통계', level: 1 }).parentElement!
    expect(nav.parentElement).toBe(outer)
    expect(periodCard().parentElement).toBe(outer)
    expect(periodCard().compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('저장된 숫자', { selector: 'b' }).compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(nav.compareDocumentPosition(sectionOf('환자 요약')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const tabs = within(nav).getAllByRole('tab')
    expect(tabs.map(tabText)).toEqual([...TAB_NAMES])
    expect(within(nav).queryAllByRole('link')).toEqual([])
    tabs.forEach((tab, i) => {
      const [id, title] = PLACES[i]!
      const panel = document.getElementById(tab.getAttribute('aria-controls') ?? '')!
      const target = document.getElementById(id)
      expect(target?.tagName, id).toBe('SECTION')
      expect(panel.contains(target), id).toBe(true)
      expect(titleOf(target!), id).toBe(title)
      expect(target!.className, id).toContain('scroll-mt-41') // 탭 줄에 가리지 않는 scroll-margin(AC-9102.4)
    })
    // 겹친 id가 없다: 칸 안쪽(탭 안 칸 포함)에는 카드 id가 없다(탭 · 패널 id는 따로 센다)
    const ids = [...document.querySelectorAll('[id^="stats-"]')].map((el) => el.id)
    expect(ids.filter((id) => !id.startsWith('stats-tab-') && !id.startsWith('stats-panel-'))).toHaveLength(PLACES.length)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('AC-4411.2·AC-9101.2: 탭을 누르면 그 탭 첫 카드 section이 보인다(다른 탭 카드는 숨는다)', async () => {
    draw()
    await sectionsShown()
    const hidden = (id: string) => document.getElementById(id)!.closest('[hidden]') !== null
    fireEvent.click(topTab('처방'))
    expect(hidden('stats-rx')).toBe(false)
    expect(hidden('stats-ops')).toBe(true)
    fireEvent.click(topTab('진료 운영'))
    expect(hidden('stats-ops')).toBe(false)
    expect(hidden('stats-rx')).toBe(true)
    expect(window.location.hash).toBe('')
  })

  it('AC-4002.6·AC-4408.2·AC-9101.8: 읽는 동안에도 탭 줄은 있고 불러오는 중 칸에는 id가 없으며, 읽기 실패에는 탭 줄이 없다', async () => {
    vi.mocked(readDays).mockImplementation(() => new Promise(() => undefined))
    const first = draw()
    expect(toc()).toBeTruthy()
    for (const title of WAITING_TITLES) expect(waitingCard(title).id, title).toBe('')
    first.unmount()

    // 그린 뒤 기간을 바꿔 다시 읽는 동안: 보이는 칸은 불러오는 중 칸이고 id가 없다(숨은 칸 묶음만 id를 가진다)
    answers(SAVED_NOW)
    const second = draw()
    await sectionsShown()
    expect(toc()).toBeTruthy()
    vi.mocked(readDays).mockImplementation(() => new Promise(() => undefined))
    pressPeriod('최근 90일')
    expect(screen.getAllByText('불러오는 중').length).toBeGreaterThan(0)
    expect(toc()).toBeTruthy()
    for (const title of WAITING_TITLES) expect(waitingCard(title).id, title).toBe('')
    second.unmount()

    vi.mocked(readDays).mockRejectedValueOnce(new Error('가짜 실패'))
    draw()
    await screen.findByRole('alert')
    expect(toc()).toBeNull()
  })

  it('AC-4002.1·AC-9101.1: 저장된 숫자가 없는 화면도 칸을 그리므로 탭 줄이 있다', async () => {
    answers({})
    draw()
    await screen.findByText('아직 저장된 통계가 없어요')
    expect(within(toc()!).getAllByRole('tab')).toHaveLength(TAB_NAMES.length)
  })

  it('AC-4002.1(기본값 14)·AC-4403.1: 탭 줄 아래 첫 칸(요약 탭은 평소와 다른 것)의 위 여백만 줄인다(24px · 휴대폰 20px)', async () => {
    draw()
    await sectionsShown()
    const grid = sectionOf('환자 요약').parentElement!
    expect(grid.firstElementChild).toBe(sectionOf('평소와 다른 것'))
    expect(grid.className.split(' ')).toEqual(expect.arrayContaining(['[&>:first-child]:mt-6', 'max-md:[&>:first-child]:mt-5']))
  })

  it('AC-4003.2: 탭 셋에 세 칸이 들고 [묶음 고치기]는 처방 카드 안에 있다(탭 칸 설명 글은 각 칸 시험이 본다)', async () => {
    draw()
    await sectionsShown()
    expect(within(card('stats-rx')).getByRole('tablist', { name: '처방 보기' })).toBeTruthy()
    expect(tabsOf().map((tab) => tab.textContent)).toEqual(RX_TABS)
    expect(selectedTab()).toBe('묶음별 추세')
    expect(within(card('stats-rx')).getAllByRole('tabpanel', { hidden: true })).toHaveLength(RX_TABS.length)

    // 첫 탭: 묶음별 추세 칸(저장된 묶음 줄) + [묶음 고치기]
    await waitFor(() => expect(within(rxPanel('묶음별 추세')).getByText(SAVED_GROUP.name)).toBeTruthy())
    expect(card('stats-rx').contains(editButton())).toBe(true)

    // 둘째 탭: 처방별 신환·재진 칸(이 기기에서 불러오기 전 안내)
    expect(within(rxPanel('처방별 신환·재진')).getByText('비트 PC에서 불러오면 보여요')).toBeTruthy()

    // 셋째 탭: 처방 골라 보기 칸(처방 찾기)
    expect(within(rxPanel('처방 골라 보기')).getByRole('combobox', { name: '처방 찾기' })).toBeTruthy()
  })

  it('AC-6103.5·AC-9104.3: 넷째 탭 몇 번까지 받나는 이 기기에서 불러오기 전이면 빈 자리 `비트 PC에서 불러오면 보여요`뿐이고 숫자가 없다', async () => {
    draw()
    await sectionsShown()
    const panel = rxPanel('몇 번까지 받나')
    expect(within(panel).getByText('비트 PC에서 불러오면 보여요')).toBeTruthy()
    expect(panel.textContent).not.toMatch(/\d/)
  })

  it('AC-4003.5: 저장된 숫자가 없으면 탭마다 지금 칸의 빈 상태다', async () => {
    answers({})
    draw()
    await screen.findByText('아직 저장된 통계가 없어요')
    for (const name of RX_TABS) expect(rxPanel(name).textContent, name).toMatch(/자료 없음|비트 PC에서 불러오면 보여요|비트에서 불러오면 볼 수 있어요/)
  })

  it('AC-4003.5: 묶음별 추세 줄을 연 채 둘째 탭에 갔다 오면 열린 채이고, 처방 골라 보기의 고른 날 수도 그대로다', async () => {
    const PICK = { code: 'A100', name: '가짜 고른 처방' }
    vi.mocked(readRxPicks).mockResolvedValue([PICK])
    const counted: DayPayload = {
      ...day('2026-11-10', 10),
      rx: [{ code: PICK.code, name: PICK.name, type: '', patients: 5, newPatients: 1, returning: 4 }],
      groups: [{ id: groupKey(SAVED_GROUP.codes), patients: 5, newPatients: 1, returning: 4 }],
    }
    answers({ [R30.current.from]: read([counted], { latest: BIT_AT }) })
    const treatment = (expanded: boolean) => within(rxPanel('묶음별 추세')).getByRole('button', { name: new RegExp(SAVED_GROUP.name), expanded })
    const win = (w: 7 | 14, pressed: boolean) => within(rxPanel('처방 골라 보기')).getByRole('button', { name: `${w}일 안`, pressed })
    draw()
    await sectionsShown()
    fireEvent.click(await waitFor(() => treatment(false)))
    expect(treatment(true)).toBeTruthy()

    rxPanel('처방별 신환·재진')
    expect(selectedTab()).toBe('처방별 신환·재진')
    expect(treatment(true)).toBeTruthy()

    fireEvent.click(await waitFor(() => win(14, false)))
    expect(win(14, true)).toBeTruthy()
    rxPanel('묶음별 추세')
    rxPanel('처방별 신환·재진')
    expect(win(14, true)).toBeTruthy()
    expect(win(7, false)).toBeTruthy()
    expect(treatment(true)).toBeTruthy()
  })

  it('AC-4003.6: [묶음 고치기]를 누르면 첫 탭 맨 위 h3 `묶음별 추세 · 묶음 고치기`에 초점이 가고 [묶음 고치기]가 없으며, [그만두기]면 [묶음 고치기]로 초점이 돌아온다', async () => {
    draw()
    await sectionsShown()
    showTab('처방') // [묶음 고치기]는 처방 탭 카드 안이다(stats-tabs AC-9102.1)
    await waitFor(() => expect(editButton()?.getAttribute('aria-disabled')).toBeNull())
    fireEvent.click(editButton()!)
    const title = await screen.findByRole('heading', { name: '묶음별 추세 · 묶음 고치기', level: 3 })
    await waitFor(() => expect(document.activeElement).toBe(title))
    expect(rxPanel('묶음별 추세').firstElementChild).toBe(title)
    expect(tabsOf().map((tab) => tab.textContent)).toEqual(RX_TABS) // 탭 줄은 그대로다(기본값 7)
    expect(editButton()).toBeNull()
    expect(heading('처방별 추세 · 묶음 고치기')).toBeNull()

    fireEvent.click(within(rxPanel('묶음별 추세')).getByRole('button', { name: '그만두기' }))
    await waitFor(() => expect(document.activeElement).toBe(editButton()))
    expect(screen.queryByRole('heading', { name: '묶음별 추세 · 묶음 고치기' })).toBeNull()
  })

  it('AC-4003.7: 둘째·셋째 탭을 고른 화면을 다시 그리면 첫 탭이고, 고른 탭을 브라우저 저장소·주소·서버에 쓰지 않는다', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const pushState = vi.spyOn(window.history, 'pushState')
    const replaceState = vi.spyOn(window.history, 'replaceState')
    const { hash, search } = window.location
    const first = draw()
    await sectionsShown()
    rxPanel('처방별 신환·재진')
    rxPanel('처방 골라 보기')
    expect(selectedTab()).toBe('처방 골라 보기')
    first.unmount()

    draw()
    await sectionsShown()
    expect(selectedTab()).toBe('묶음별 추세')
    expect(tabsOf().map((tab) => tab.tabIndex)).toEqual([0, -1, -1, -1])
    expect(setItem).not.toHaveBeenCalled()
    expect(pushState).not.toHaveBeenCalled()
    expect(replaceState).not.toHaveBeenCalled()
    expect(window.location.hash).toBe(hash)
    expect(window.location.search).toBe(search)
    expect(saveStats).not.toHaveBeenCalled()
    expect(saveStatsRxGroups).not.toHaveBeenCalled()
  })
})

// ── 매출을 통계에 잇기 (stats-revenue REQ-4107·REQ-4108·REQ-4109 TASK-7, 시안 docs/mockups/stats-revenue, design.md '화면 잇기') ──
// 매출 저장소는 가짜(revenueStore), 비트 매출 읽기는 통계와 같은 가짜 통로(FakePort.revenueReply)다. 금액·건수는 모두 지어낸 값이다.
// 오늘 11월 13일 · 오늘 진료 끝 꺼짐 → 마지막 끝난 날 11월 12일. 기본 가짜 서버는 11월 12일까지 쉬는 날 줄이 저장돼 있어 매출 읽기 계획은 어제 하루다
describe('stats-revenue: 매출 카드 · 바로가기 여섯 · 불러오기 뒤 매출 · 매출만 실패 상자', () => {
  const ALL = '전체 기간'
  const RESUME = '이어서 불러오기'
  const RETRY = '매출만 다시 읽기'
  const FAIL_TITLE = '매출은 읽지 못했어요'
  const READING_LINE = '비트 PC에서 읽는 중이에요 (환자·처방 저장 끝 · 매출 읽는 중). 다 끝날 때까지 이 창을 닫지 마세요.'
  const OLD_HELPER = '도우미가 예전 판이라 치료별 매출은 읽지 못했어요.'
  const EMPTY_LINE = '자료 없음 · 불러오면 이 기간의 매출이 하루씩 막대로 그려져요.'
  // 매출 요약 칸 둘(bit-total AC-6904.1, 옛 first90 AC-4408.2의 칸 셋에서 '확인 필요한 날' 칸이 빠짐)
  const WORK_CELLS = ['총매출300만원비교할 자료가 없어요진료한 날 1일 · 하루 평균 300만 원', '건당 진료비매출 ÷ 접수 70건42,857원비교할 자료가 없어요']
  const BLANK_CELLS = ['총매출–자료 없음', '건당 진료비–자료 없음']
  const DONE_TODAY = '2020년 1월 1일 – 2026년 11월 13일을 저장했어요.'
  const WHOLE_ALL: DateRange = { from: '2020-01-01', to: TODAY }

  const revenueSent = (port: FakePort) => port.sent.filter((message) => message.cmd === 'revenue.days')
  const rowsSent = (port: FakePort) => port.sent.filter((message) => message.cmd === 'stats.rows')
  // 매출 요약 칸 = 매출 요약 카드 안 격자(first90 AC-4408.2, bit-total AC-6904.1)
  const revenueRow = () => (heading('매출 요약')?.closest('section')?.querySelector('.grid') ?? undefined) as HTMLElement | undefined
  // 칸마다 덮는 단추의 갈 곳 글 '매출 탭에서 보기' · '›'(stats-tabs AC-9107.1, 모양은 SummaryCell 시험이 본다)는 빼고 본다
  const revenueCellsText = () => [...(revenueRow()?.children ?? [])].map((cell) => (cell.textContent ?? '').replace('매출 탭에서 보기›', ''))
  const failBox = () => (screen.queryByText(FAIL_TITLE)?.closest('[role="status"]') ?? null) as HTMLElement | null
  const wholeReads = (whole: DateRange) => revenueStore.loadDays.mock.calls.filter(([range]) => range.from === whole.from && range.to === whole.to).length
  // 불러올 기간(stats-tabs AC-9105.3·9105.6): pickSpan은 고른 이름을 두고 pressStart가 그 기간 단추(기간 카드 · [더 불러오기] 판 항목)를 누른다
  let span = VIEW_SPAN
  beforeEach(() => {
    span = VIEW_SPAN
  })
  const pickSpan = (name: string) => {
    span = name
  }
  const closeToday = () => {
    fireEvent.click(screen.getByRole('checkbox', { name: '오늘 진료 끝' }))
  }
  const pressStart = () => pressSpan(span)
  const failRowsReply = (port: FakePort) => act(() => port.reply({ v: 1, id: port.last().id, type: 'error', code: 'E-STATS-TOO-BIG' }))
  async function finishPart(port: FakePort, k: number) {
    await waitFor(() => expect(rowsSent(port)).toHaveLength(k))
    return finishStream(port)
  }

  // 확장 연결 수를 세는 가짜 chrome.runtime(두 번째 연결이 없는지 본다)
  function countedChrome() {
    const port = new FakePort()
    const connect = vi.fn(() => port)
    vi.stubGlobal('chrome', { runtime: { connect } })
    return { port, connect }
  }

  async function ready() {
    const { port, connect } = countedChrome()
    draw()
    sayHello(port)
    await sectionsShown()
    return { port, connect }
  }

  it('AC-4109.1·AC-4107.1·AC-4411.1·AC-4408.2·AC-4906.1: 매출 카드는 환자 카드 다음 · 예약·전환 카드 앞이다. 불러오는 중 자리도 같은 차례다', async () => {
    vi.mocked(readDays).mockImplementation(() => new Promise(() => undefined))
    const first = draw()
    expect(screen.getAllByRole('heading', { level: 2 }).map((node) => node.textContent)).toEqual(WAITING_TITLES)
    expect(screen.getAllByText('불러오는 중')).toHaveLength(WAITING_TITLES.length)
    // 매출 탭을 고르면 그 탭의 기다리는 카드다(stats-tabs AC-9101.8). 탭 줄 차례는 환자 → 매출 → 예약·전환
    expect(topTabNames().slice(1, 4)).toEqual(['환자', '매출', '예약·전환'])
    expect(waitingCard('매출').id).toBe('')
    first.unmount()

    answers(SAVED_NOW)
    draw()
    await sectionsShown()
    expect(placesShown()).toEqual(PLACES)
    expect(placesShown().slice(1, 6).map(([id]) => id)).toEqual(['stats-patients', 'stats-revenue', 'stats-sunap', 'stats-calendar', 'stats-rx'])
  })

  it('AC-4109.1·AC-4411.2·AC-4906.1·AC-5907.3·AC-9101.1: 탭은 아홉이고 `매출` 탭의 패널에 매출 카드 section(#stats-revenue)이 있다', async () => {
    draw()
    await sectionsShown()
    expect(topTabNames()).toEqual(['요약', '환자', '매출', '예약·전환', '예약', '처방', '진료 운영', '원장님별', '보고'])
    const revenueTab = topTab('매출')
    expect(document.getElementById(revenueTab.getAttribute('aria-controls')!)!.contains(document.getElementById('stats-revenue'))).toBe(true)
    expect(card('stats-revenue').tagName).toBe('SECTION')
    expect(titleOf(card('stats-revenue'))).toBe('매출')
  })

  it('AC-4108.2·AC-4106.1·AC-4408.2: 열면 저장된 매출로 기간 요약 둘째 줄과 매출 칸을 그리고, 열기만 해서는 비트에서 매출을 읽지 않는다', async () => {
    revenueDb.set('2026-11-02', { ...workDay('2026-11-02'), dayCodes: true })
    const { port } = await ready()
    await waitFor(() => expect(revenueCellsText()).toEqual(WORK_CELLS))
    expect(revenueStore.loadDays).toHaveBeenCalledWith(readSpan(R30))
    expect(within(card('stats-revenue')).getByRole('tablist', { name: '매출 보기' })).toBeTruthy()
    await flush()
    expect(revenueSent(port)).toEqual([])
    expect(revenueStore.saveRange).not.toHaveBeenCalled()
  })

  it('AC-4106.3·AC-4408.2: 저장된 매출이 없는 기간은 둘째 줄 네 칸이 `–` · `자료 없음`이고 매출 칸은 한 줄이다', async () => {
    await ready()
    expect(revenueCellsText()).toEqual(BLANK_CELLS)
    expect(card('stats-revenue').textContent).toBe(`매출${EMPTY_LINE}`)
  })

  it('AC-4108.7·AC-4408.2: 비트 PC가 아닌 기기(확장 없음)는 저장된 매출만 보이고 비트 매출 읽기·저장이 없다', async () => {
    revenueDb.set('2026-11-02', { ...workDay('2026-11-02'), dayCodes: true })
    draw()
    await sectionsShown()
    await waitFor(() => expect(revenueCellsText()).toEqual(WORK_CELLS))
    await flush()
    expect(revenueStore.saveRange).not.toHaveBeenCalled()
    // 이번 달 목표 칸의 하루 매출 읽기(오늘 앞 56일 ~ 어제, stats-insights AC-6102.4)는 같은 저장된 매출 읽기라 빼고 본다
    const goalSpan = { from: addDays(TODAY, -56), to: YESTERDAY }
    const spans = revenueStore.loadDays.mock.calls.map(([range]) => range).filter((range) => range.from !== goalSpan.from || range.to !== goalSpan.to)
    expect(spans.length).toBeGreaterThan(0)
    expect(spans).toEqual(spans.map(() => readSpan(R30)))
  })

  it('AC-4108.2·AC-4108.6·AC-4408.2: [비트에서 불러오기]는 통계 조각 저장이 끝난 뒤에만 같은 통로로 revenue.days를 묻고(두 번째 연결 없음), 저장한 뒤 다시 읽은 숫자로 둘째 줄과 매출 칸을 그린다', async () => {
    const { port, connect } = await ready()
    port.revenueReply = (range) => ({ type: 'result', data: revenueAnswer(range, workDay) })
    expect(revenueCellsText()).toEqual(BLANK_CELLS)
    let finishSave: () => void = () => undefined
    vi.mocked(saveStats).mockImplementationOnce(() => new Promise((resolve) => (finishSave = () => resolve({ saved: 1 }))))

    pressLoad(port)
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    await flush()
    expect(revenueSent(port)).toEqual([]) // 통계 조각 저장이 끝나기 전에는 묻지 않는다
    await act(async () => finishSave())

    await waitFor(() => expect(revenueSent(port)).toHaveLength(1))
    expect(revenueSent(port)[0]!.args).toEqual({ from: YESTERDAY, to: YESTERDAY })
    expect(wholeReads(R30.load)).toBe(1) // 불러올 기간 전체의 저장 표시로 계획한다
    await waitFor(() => expect(revenueStore.saveRange).toHaveBeenCalledTimes(1))
    expect(revenueStore.saveRange.mock.calls[0]![0]).toEqual({ from: YESTERDAY, to: YESTERDAY })
    await loadIsFree()
    await waitFor(() => expect(revenueCellsText()).toEqual(WORK_CELLS))
    expect(within(card('stats-revenue')).getByRole('tablist', { name: '매출 보기' })).toBeTruthy()
    expect(within(card('stats-revenue')).queryByRole('note')).toBeNull() // 새 도우미 답이라 예전 판 줄이 없다
    expect(connect).toHaveBeenCalledTimes(1)
    expect(rowsSent(port)).toHaveLength(1)
  })

  it('AC-4108.3: 매출을 읽는 동안 불러오는 중 줄은 시안 글이고 불러오기·파일 고르기가 막히며, 끝나면 풀린다', async () => {
    const { port } = await ready()
    port.revenueReply = () => null
    pressLoad(port)
    await waitFor(() => expect(revenueSent(port)).toHaveLength(1))
    expect(pageText()).toContain(READING_LINE)
    expect(revenueProgressText(1, 1)).toBe(READING_LINE)
    expect(within(periodCard()).getByRole('button', { name: '불러오는 중' }).getAttribute('aria-disabled')).toBe('true')
    openMore()
    expect(screen.getByRole('button', { name: '파일 고르기' }).getAttribute('aria-disabled')).toBe('true')

    act(() => port.reply({ v: 1, id: revenueSent(port)[0]!.id, type: 'result', data: revenueAnswer({ from: YESTERDAY, to: YESTERDAY }) }))
    await loadIsFree()
    expect(pageText()).not.toContain('매출 읽는 중')
  })

  it('AC-4108.3: 매출 덩어리가 둘 이상이면 불러오는 중 줄에 차례(k/n)가 붙고 덩어리를 새것부터 하나씩 읽는다', async () => {
    revenueSavedTo = null
    const { port } = await ready()
    port.revenueReply = () => null
    pressLoad(port)
    const CHUNKS: DateRange[] = [
      { from: '2026-10-13', to: YESTERDAY },
      { from: '2026-09-12', to: '2026-10-12' },
      { from: '2026-09-01', to: '2026-09-11' },
    ]
    for (const [i, range] of CHUNKS.entries()) {
      await waitFor(() => expect(revenueSent(port)).toHaveLength(i + 1))
      const request = revenueSent(port)[i]!
      expect(request.args).toEqual(range)
      expect(pageText()).toContain(`비트 PC에서 읽는 중이에요 (환자·처방 저장 끝 · 매출 읽는 중 ${i + 1}/3). 다 끝날 때까지 이 창을 닫지 마세요.`)
      act(() => port.reply({ v: 1, id: request.id, type: 'result', data: revenueAnswer(range) }))
    }
    await loadIsFree()
    expect(revenueSent(port)).toHaveLength(3)
    expect(revenueStore.saveRange.mock.calls.map(([range]) => range)).toEqual(CHUNKS)
  })

  it.each<[string, () => void, (port: FakePort) => unknown, () => Promise<unknown>]>([
    [
      '첫 조각 읽기 실패',
      () => undefined,
      (port) => failRowsReply(port),
      () => waitFor(() => expect(screen.getAllByRole('alert').some((card) => card.textContent?.includes('E-STATS-TOO-BIG'))).toBe(true)),
    ],
    ['확인이 필요한 기록', () => void fakeWorker(INCOMPLETE), (port) => finishStream(port), () => screen.findByText('일부 기록을 확인하지 못해 저장하지 않았어요')],
    ['저장 실패', () => void vi.mocked(saveStats).mockRejectedValueOnce(new Error('가짜 실패')), (port) => finishStream(port), () => screen.findByRole('button', { name: '다시 저장' })],
  ])('AC-4108.4: 통계 %s면 매출은 읽지 않는다', async (_name, before, finish, shown) => {
    before()
    const { port } = await ready()
    pressStart()
    finish(port)
    await shown()
    await loadIsFree()
    await flush()
    expect(revenueSent(port)).toEqual([])
    expect(wholeReads(R30.load)).toBe(0)
    expect(revenueStore.saveRange).not.toHaveBeenCalled()
  })

  it('AC-4108.4: 나눠 읽기가 멈추면 매출을 읽지 않고, [이어서 불러오기]로 남은 조각이 모두 저장되면 처음 누를 때의 오늘 진료 끝으로 불러올 기간 전체의 매출을 읽는다', async () => {
    const { port } = await ready()
    closeToday()
    pickSpan(ALL)
    pressStart()
    await finishPart(port, 1)
    await finishPart(port, 2)
    await waitFor(() => expect(rowsSent(port)).toHaveLength(3))
    failRowsReply(port)
    await screen.findByText('4번 가운데 2번째까지 저장하고 멈췄어요.')
    await loadIsFree()
    await flush()
    expect(revenueSent(port)).toEqual([])
    expect(wholeReads(WHOLE_ALL)).toBe(0)

    fireEvent.click(screen.getByRole('button', { name: RESUME }))
    await finishPart(port, 4)
    await finishPart(port, 5)
    await waitFor(() => expect(revenueSent(port)).toHaveLength(1))
    expect(wholeReads(WHOLE_ALL)).toBe(1)
    // 처음 누를 때 오늘 진료 끝이었다 → 어제와 오늘을 읽는다
    expect(revenueSent(port)[0]!.args).toEqual({ from: YESTERDAY, to: TODAY })
    await loadIsFree()
    expect(await screen.findByText(DONE_TODAY)).toBeTruthy()
  })

  it('AC-4108.5·AC-9105.10: 매출 덩어리가 실패하면 기간 카드 아래 상자에 시안 글과 [매출만 다시 읽기]가 있고 오류 카드는 없다(통계는 저장됐다)', async () => {
    const { port } = await ready()
    port.revenueReply = () => ({ type: 'error', code: 'E-BIT-READ-FAILED' })
    pressLoad(port)
    await waitFor(() => expect(failBox()).not.toBeNull())
    const box = failBox()!
    expect(box.textContent).toBe(`${FAIL_TITLE}환자·처방은 방금 저장했어요. 매출 칸은 전에 저장한 숫자(11월 12일까지)예요. (오류 번호 E-BIT-READ-FAILED)${RETRY}`)
    expect(screen.getByText(FAIL_TITLE).className.split(' ')).toEqual(expect.arrayContaining(['font-semibold', 'text-warning']))
    expect(box.className.split(' ')).toEqual(expect.arrayContaining(['bg-warning-soft', 'rounded-control']))
    expect(within(box).getByRole('button', { name: RETRY })).toBeTruthy()
    // 기간 카드 아래(stats-tabs AC-9105.10): 기간 카드(개인정보 줄이 든 판 포함) 다음, 탭 줄 앞
    expect(periodCard().compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText(PRIVACY_LINE).compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(box.compareDocumentPosition(screen.getByRole('navigation', { name: TABS_NAME })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryAllByRole('alert').filter((card) => card.textContent?.includes('E-BIT-READ-FAILED'))).toEqual([])
    await loadIsFree()
    expect(saveStats).toHaveBeenCalledTimes(1)
    expect(revenueStore.saveRange).not.toHaveBeenCalled()
  })

  it('AC-4108.5: [매출만 다시 읽기]는 같은 불러올 기간·같은 오늘 진료 끝으로 매출만 다시 읽고 다른 안내를 지우지 않으며, 그동안 불러오기가 막히고, 성공하면 상자가 없어진다', async () => {
    const { port } = await ready()
    closeToday()
    pickSpan(ALL)
    port.revenueReply = () => ({ type: 'error', code: 'E-BIT-READ-FAILED' })
    pressStart()
    for (let k = 1; k <= 4; k++) await finishPart(port, k)
    await waitFor(() => expect(failBox()).not.toBeNull())
    await loadIsFree()
    expect(screen.getByText(DONE_TODAY)).toBeTruthy()
    expect(revenueSent(port)).toHaveLength(1)
    expect(revenueSent(port)[0]!.args).toEqual({ from: YESTERDAY, to: TODAY })
    const loads = vi.mocked(readDays).mock.calls.length

    port.revenueReply = () => null
    fireEvent.click(within(failBox()!).getByRole('button', { name: RETRY }))
    await waitFor(() => expect(revenueSent(port)).toHaveLength(2))
    expect(revenueSent(port)[1]!.args).toEqual({ from: YESTERDAY, to: TODAY })
    expect(wholeReads(WHOLE_ALL)).toBe(2)
    expect(rowsSent(port)).toHaveLength(4)
    expect(screen.getByText(DONE_TODAY)).toBeTruthy()
    expect(pageText()).toContain(READING_LINE)
    expect(screen.getByRole('button', { name: '불러오는 중' }).getAttribute('aria-disabled')).toBe('true')
    expect(within(failBox()!).getByRole('button', { name: RETRY }).getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(within(failBox()!).getByRole('button', { name: RETRY }))
    await flush()
    expect(revenueSent(port)).toHaveLength(2)

    act(() => port.reply({ v: 1, id: revenueSent(port)[1]!.id, type: 'result', data: revenueAnswer({ from: YESTERDAY, to: TODAY }) }))
    await loadIsFree()
    await waitFor(() => expect(failBox()).toBeNull())
    expect(screen.getByText(DONE_TODAY)).toBeTruthy()
    expect(rowsSent(port)).toHaveLength(4)
    expect(vi.mocked(saveStats)).toHaveBeenCalledTimes(4)
    expect(revenueStore.saveRange).toHaveBeenCalledTimes(1)
    expect(vi.mocked(readDays).mock.calls.length).toBeGreaterThanOrEqual(loads)
  })

  it('AC-4108.5: 전에 저장한 매출이 없으면 둘째 문장이 `매출은 아직 저장된 숫자가 없어요.`이고, [비트에서 불러오기]를 다시 누르면 상자가 없어진다', async () => {
    revenueSavedTo = null
    const { port } = await ready()
    port.revenueReply = () => ({ type: 'error', code: 'E-BIT-READ-FAILED' })
    pressLoad(port)
    await waitFor(() => expect(failBox()).not.toBeNull())
    expect(failBox()!.textContent).toBe(`${FAIL_TITLE}환자·처방은 방금 저장했어요. 매출은 아직 저장된 숫자가 없어요. (오류 번호 E-BIT-READ-FAILED)${RETRY}`)
    await loadIsFree()

    port.revenueReply = () => null
    pressLoad(port)
    expect(failBox()).toBeNull()
  })

  it('AC-4108.6: 답에 날 단위 처방 금액(dayCodes)이 없으면 매출 칸 제목과 탭 사이에 도우미 예전 판 줄이 켜진다', async () => {
    const { port } = await ready()
    port.revenueReply = (range) => ({ type: 'result', data: revenueAnswer(range, workDay, false) })
    pressLoad(port)
    await loadIsFree()
    await waitFor(() => expect(within(card('stats-revenue')).getByRole('note').textContent).toContain(OLD_HELPER))
    const note = within(card('stats-revenue')).getByRole('note')
    expect(within(note).getByRole('link', { name: '설정에서 새 도우미 받기' }).getAttribute('href')).toBe('/settings')
    expect(note.compareDocumentPosition(within(card('stats-revenue')).getByRole('tablist', { name: '매출 보기' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('AC-4107.1·AC-4107.9·AC-4408.2: 매출 칸의 [다시 읽기]는 저장된 매출만 다시 읽는다(통계 숫자는 다시 읽지 않는다)', async () => {
    revenueStore.loadDays.mockRejectedValueOnce(new Error('가짜 실패'))
    draw()
    await sectionsShown()
    await waitFor(() => expect(within(card('stats-revenue')).getByRole('alert').textContent).toContain('E-STATS-READ-FAILED'))
    expect(revenueCellsText()).toEqual(BLANK_CELLS)
    const reads = vi.mocked(readDays).mock.calls.length
    fireEvent.click(within(card('stats-revenue')).getByRole('button', { name: '다시 읽기' }))
    await waitFor(() => expect(card('stats-revenue').textContent).toBe(`매출${EMPTY_LINE}`))
    expect(within(card('stats-revenue')).queryByRole('alert')).toBeNull()
    expect(vi.mocked(readDays).mock.calls.length).toBe(reads)
  })

  it('AC-4111.1: 매출 답은 Worker로 가지 않고 통계 저장 줄 모양은 그대로다', async () => {
    const { port } = countedChrome()
    const fake = fakeWorker()
    draw()
    sayHello(port)
    await sectionsShown()
    port.revenueReply = (range) => ({ type: 'result', data: revenueAnswer(range, workDay) })
    pressLoad(port)
    await waitFor(() => expect(revenueStore.saveRange).toHaveBeenCalledTimes(1))
    await loadIsFree()
    expect(fake.sent.some((message) => JSON.stringify(message).includes('revenue'))).toBe(false)
    expect(Object.keys(vi.mocked(saveStats).mock.calls[0]![0]).sort()).toEqual(['covered', 'days', 'months', 'source'])
  })

  it('AC-6106.4·AC-6106.5·AC-9104.3: 매출 카드의 다섯째 탭 `신환 1명당`은 이 기기에서 불러오기 전이면 빈 자리 상자(제목 · 설명)뿐이고 금액이 없다', async () => {
    revenueDb.set('2026-11-02', { ...workDay('2026-11-02'), dayCodes: true })
    draw()
    await sectionsShown()
    await waitFor(() => expect(within(card('stats-revenue')).getByRole('tablist', { name: '매출 보기' })).toBeTruthy())
    const revenueTabs = within(card('stats-revenue')).getAllByRole('tab')
    expect(revenueTabs.map((tab) => tab.textContent)).toEqual(['매출 추이', '급여·비급여·기타', '치료별 매출', '건당 진료비', '신환 1명당'])
    fireEvent.click(within(card('stats-revenue')).getByRole('tab', { name: '신환 1명당' }))
    const panel = within(card('stats-revenue')).getByRole('tabpanel')
    // 이 기기는 비트 PC 연결이 없어(불러올 수 없음) 상자에 단추가 없다(AC-9104.5)
    expect(panel.textContent).toBe('비트 PC에서 불러오면 보여요진료 줄은 서버에 저장하지 않아서, 비트 PC에서 불러온 화면에서만 볼 수 있어요.')
    expect(within(panel).queryByRole('button')).toBeNull()
  })
})

describe('first90 AC-4407.1: 연결된 도우미 판을 매출 훅에 넘긴다', () => {
  it('AC-4407.1 연결 전에는 helperVersion이 null이고, hello 뒤에는 hello의 도우미 판을 useStatsRevenue에 넘긴다', async () => {
    vi.mocked(useStatsRevenue).mockClear()
    await drawReady()
    const calls = vi.mocked(useStatsRevenue).mock.calls
    expect(calls[0]![0].helperVersion).toBeNull()
    expect(calls.at(-1)![0].helperVersion).toBe(MIN_HELPER)
  })
})

// ── 통계 틀: 큰 카드 · 바탕 (first90 REQ-4411 TASK-6, design.md 5-5, 시안 docs/mockups/first90/redesign.html) ──
// 이 파일은 카드 h2 · 옆 글 · 차례 · 바로가기만 본다. 카드 안 작은 칸(h3)의 이름 · 글은 각 칸 시험이 본다
describe('REQ-4411 first90: 큰 카드 · 바탕', () => {
  const tokens = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
  // 오늘 11월 13일 · 오늘 진료 끝 꺼짐 → 최근 30일은 10월 14일 – 11월 12일
  const CARD_DESCS = [
    ['stats-patients', '최근 30일 · 10월 14일 – 11월 12일'],
    ['stats-rx', '만들어 둔 묶음마다 건수와 총환자 대비 · 같은 날 같은 환자는 1건'],
    ['stats-ops', '언제 붐비는지'],
    ['stats-doctors', '원장님이 두 분 이상일 때 나눠 봐요 · 원장님은 접수할 때 정한 진료의'],
    ['stats-report', '비트 PC에서 불러온 숫자로 만든 보고 글 · 환자 이름은 쓰지 않아요'],
  ] as const
  const GROUPS_VIEW: StatsRxGroupsView = {
    state: 'ready',
    groups: [],
    suggested: false,
    saving: false,
    saveFailed: false,
    reread: () => undefined,
    save: async () => true,
    forLoad: async () => [],
  }

  it('AC-4411.3: 카드마다 section(rounded-st bg-surface shadow-st-card, bg-white 없음) + h2이고 옆 글은 h2 옆 머리 줄에 있다', async () => {
    draw()
    await sectionsShown()
    for (const [id, title] of CARDS) {
      expect(titleOf(card(id)), id).toBe(title)
      expect(tokens(card(id)), id).toEqual(expect.arrayContaining(['rounded-st', 'bg-surface', 'shadow-st-card', 'scroll-mt-41']))
      expect(tokens(card(id)), id).not.toContain('bg-white')
    }
    // 처방 카드 옆 글은 첫 탭 칸 설명과 글이 같다 — 탭 칸이 카드 머리 자리를 써도 이 시험은 그대로다
    for (const [id, desc] of CARD_DESCS) expect(within(cardHead(id)).getAllByText(desc).length, id).toBeGreaterThan(0)
  })

  it('AC-4411.3: 최근 12개월이면 환자 카드 옆 글은 양 끝에 해를 붙이고 끝은 마지막 끝난 날이다', async () => {
    draw()
    await sectionsShown()
    pressPeriod('최근 12개월')
    await sectionsShown()
    await waitFor(() => expect(within(cardHead('stats-patients')).getByText('최근 12개월 · 2025년 12월 1일 – 2026년 11월 12일')).toBeTruthy())
  })

  it('AC-4411.3: 카드 안 작은 칸은 h3다 — 환자 · 진료 운영 카드 안 h2는 카드 제목 하나뿐이다', async () => {
    draw()
    await sectionsShown()
    for (const id of ['stats-patients', 'stats-ops']) {
      expect(within(card(id)).getAllByRole('heading', { level: 2 }).map((node) => node.textContent), id).toEqual([titleOf(card(id))])
      expect(within(card(id)).getAllByRole('heading', { level: 3 }).length, id).toBeGreaterThan(1)
    }
  })

  it('AC-4411.3·AC-9109.3: 칸 하나 · 같은 제목인 카드(매출 · 보고)는 제목이 한 번이다. 보고 카드는 월간 보고서 칸(h3)이 늘 함께 있다', async () => {
    draw()
    await sectionsShown()
    expect(within(card('stats-revenue')).getAllByRole('heading').map((node) => node.textContent)).toEqual([titleOf(card('stats-revenue'))])
    expect(within(card('stats-report')).getAllByRole('heading').map((node) => node.textContent)).toEqual([titleOf(card('stats-report')), '월간 보고서'])
  })

  // 원장님별 칸은 원장님별 탭으로 옮겼다(stats-tabs AC-9102.2): 진료 운영 카드는 요일별 · 시간대별 줄 → 휴일에 따라(늘, AC-9109.2)이고 그 아래 칸이 없다
  it('AC-4411.1·AC-9102.2·AC-9109.2: 진료 운영 카드는 요일별 · 시간대별이 1200px 이상 한 줄(30% · 70%)이고 좁으면 쌓이며, 그 아래 휴일에 따라가 전체 폭이다(원장님별 칸 없음)', async () => {
    draw()
    await sectionsShown()
    const row = [...card('stats-ops').querySelectorAll('*')].find((el) => tokens(el).includes('min-[1200px]:flex-row'))!
    expect(tokens(row)).toEqual(expect.arrayContaining(['flex', 'flex-col', 'min-[1200px]:flex-row']))
    expect(row.children).toHaveLength(2)
    expect(tokens(row.children[0]!)).toContain('min-[1200px]:basis-3/10')
    expect(tokens(row.children[1]!)).toContain('min-[1200px]:basis-7/10')
    const below = row.nextElementSibling as HTMLElement
    expect(below.parentElement).toBe(row.parentElement)
    expect(within(below).getByRole('heading', { level: 3 }).textContent).toBe('휴일에 따라')
    expect(tokens(below).filter((t) => t.includes('basis-'))).toEqual([])
    expect(below.nextElementSibling ?? null).toBeNull()
    expect(within(card('stats-ops')).queryByRole('heading', { name: '원장님별', level: 3 })).toBeNull()
    expect(within(card('stats-ops')).queryByRole('heading', { name: '원장님별 진료', level: 3 })).toBeNull()
  })

  it('AC-4411.1: 화면 바깥 div 하나에 data-st-canvas 표시가 있고(바탕은 globals.css #main:has([data-st-canvas])가 칠한다) 음수 여백·바탕 클래스로 덮지 않는다', async () => {
    draw()
    await sectionsShown()
    const outer = screen.getByRole('heading', { name: '통계', level: 1 }).parentElement!
    expect(outer.hasAttribute('data-st-canvas')).toBe(true)
    expect(document.querySelectorAll('[data-st-canvas]')).toHaveLength(1)
    expect(tokens(outer).filter((t) => /^(?:[\w-]+:)*-m[xytblr]?-/.test(t) || /(?:^|:)bg-/.test(t))).toEqual([])
    // 카드는 흰 바탕이다(바탕 회색은 카드 뒤에만)
    for (const [id] of CARDS) expect(tokens(card(id)), id).toContain('bg-surface')
  })

  it('AC-4411.4·AC-9104.1: [자세히]·비트 PC 빈 자리 글은 카드(제목 h2가 이름인 section) 안에 그대로 있다', async () => {
    draw()
    await sectionsShown()
    const details = screen.getAllByRole('button', { name: '자세히', hidden: true }) // 고르지 않은 탭 패널 안 것까지
    expect(details.length).toBeGreaterThan(0)
    const notes = screen.getAllByText('비트 PC에서 불러오면 보여요')
    expect(notes).toHaveLength(BIT_ONLY_COUNT)
    const cardOf = (node: Element) => {
      let at = node.closest('section[aria-labelledby]')
      while (at !== null && document.getElementById(at.getAttribute('aria-labelledby')!)?.tagName !== 'H2') at = at.parentElement?.closest('section[aria-labelledby]') ?? null
      return at
    }
    for (const node of [...details, ...notes]) expect(cardOf(node), node.textContent!).not.toBeNull()
  })

  it('AC-4411.1·AC-4411.2·AC-9101.9: 매출을 주지 않으면 매출 카드·매출 탭 패널이 없고 나머지 차례는 그대로다', () => {
    render(
      <StatsSections
        tab="summary"
        onJump={() => undefined}
        loadable={false}
        input={{ days: [], covered: [], range: R30 }}
        saved={false}
        split={null}
        report={null}
        hospitalName={HOSPITAL}
        groups={GROUPS_VIEW}
        bit={null}
        sunap={{ closed: [], groups: 'none', onReread: () => undefined }}
        calendar={{ rows: [], today: TODAY, onReread: () => undefined }}
      />,
    )
    // '평소와 다른 것'을 주지 않은(wide 없음) 틀이라 요약 자리는 환자 요약 카드다
    expect(placesShown()).toEqual([['stats-summary', '환자 요약'], ...CARDS.filter(([id]) => id !== 'stats-revenue')])
    expect(document.getElementById('stats-revenue')).toBeNull()
    expect(document.getElementById('stats-panel-revenue')).toBeNull()
    expect(document.getElementById('stats-panel-sunap')).not.toBeNull()
  })
})

// ── 통계 '예약·전환' 칸 (spec sunap-ilji REQ-4906 TASK-6, 시안 docs/mockups/sunap-ilji ?s=stats). 숫자·묶음 이름은 지어낸 것이다 ──
describe('REQ-4906 sunap-ilji: 예약·전환 카드', () => {
  const SUNAP_CARD = 'stats-sunap'
  const NO_CLOSED = '수납일지를 마감한 날이 없어요'
  const NO_GROUPS = '수납일지 설정에서 Block·물리치료 묶음을 고르면 보여요'
  const PT_GROUP: RxGroup = { id: 'g1', name: '가짜 물리치료', codes: ['B200'], sortOrder: 1 }
  const ZERO = Object.fromEntries(SUNAP_TOTAL_KEYS.map((key) => [key, 0])) as SunapTotals
  const closed = (day: string, over: Partial<SunapTotals>, late = false): SunapDay => ({ day, closedAt: `${day}T09:50:00Z`, late, totals: { ...ZERO, ...over } })
  // 기간 전체를 비트에서 센 수(Worker가 세 칸 답에 싣는다)
  const RATES: SunapRates = { visits: 20, first_n: 4, d90_n: 2, ret_n: 14, block_n: 5, pt_n: 12, first_block: 1, d90_block: 1, ret_block: 3 }
  const sunapText = () => card(SUNAP_CARD).textContent ?? ''
  const rowsIn = (title: string) =>
    [...within(card(SUNAP_CARD)).getByRole('heading', { level: 3, name: title }).closest('section')!.querySelectorAll('dl > div')].map((row) =>
      [...row.children].map((el) => el.textContent),
    )
  const chooseGroups = (blockGroup: string, ptGroup: string) => {
    vi.mocked(listStatsRxGroups).mockResolvedValue([SAVED_GROUP, PT_GROUP])
    vi.mocked(loadSunapSettings).mockResolvedValue({ blockGroup, ptGroup, kinds: DEFAULT_RSV_KINDS })
  }
  const answerWithRates = (message: StatsSectionsRequest): StatsWorkerMessage => ({
    type: 'sections-result',
    streamId: message.streamId,
    view: message.sunap === undefined ? BIT_READY : { ...BIT_READY, sunap: RATES },
  })

  it('AC-4906.1·AC-9101.1 탭 줄의 "매출" 다음이 "예약·전환"이고 그 패널의 카드(#stats-sunap)는 h2 "예약·전환"이다. 비트 PC가 아니어도 카드가 있다', async () => {
    draw()
    await sectionsShown()
    const names = topTabNames()
    expect(names[names.indexOf('매출') + 1]).toBe('예약·전환')
    expect(panelOf('sunap').contains(card(SUNAP_CARD))).toBe(true)
    expect(titleOf(card(SUNAP_CARD))).toBe('예약·전환')
    expect(panelOf('sunap').previousElementSibling).toBe(panelOf('revenue'))
    expect(panelOf('sunap').nextElementSibling).toBe(panelOf('calendar'))
  })

  it('AC-4906.2 열면 고른 기간(첫날 ~ 기간 끝과 오늘 가운데 이른 날)의 마감한 날을 읽어 합으로 예약률을 그리고, 기간을 바꾸면 다시 읽는다', async () => {
    vi.mocked(listSunapDays).mockResolvedValue([
      closed('2026-11-01', { first_n: 4, rsv_first: 3, d90_n: 2, rsv_d90: 1 }),
      closed('2026-11-02', { first_n: 6, rsv_first: 2, d90_n: 3, rsv_d90: 3 }, true),
    ])
    draw()
    await sectionsShown()
    await waitFor(() => expect(sunapText()).toContain('50.0%'))
    expect(listSunapDays).toHaveBeenLastCalledWith(expect.anything(), R30.current.from, R30.current.to)
    expect(rowsIn('신환 예약률')).toEqual([
      ['신환', '', '10명'],
      ['예약률 ○ 종류 예약', '', '5명'],
      ['마감한 날', '진료한 날 2일 중', '2일'],
      ['늦은 마감 섞임', '', '1일'],
    ])
    expect(sunapText()).toContain('80.0%')
    expect(rowsIn('90일 예약률')).toEqual([
      ['90일초진', '', '5명'],
      ['예약률 ○ 종류 예약', '', '4명'],
    ])

    pressPeriod('최근 12개월')
    await sectionsShown()
    await waitFor(() => expect(listSunapDays).toHaveBeenLastCalledWith(expect.anything(), R12.current.from, TODAY))
  })

  it('AC-4906.2 마감한 날이 없으면 두 예약률 칸 모두 "수납일지를 마감한 날이 없어요"다', async () => {
    draw()
    await sectionsShown()
    await waitFor(() => expect(within(card(SUNAP_CARD)).getAllByText(NO_CLOSED)).toHaveLength(2))
  })

  it('AC-4906.2 마감한 날을 읽지 못하면 카드 안 오류 카드와 [다시 읽기]이고, 누르면 다시 읽는다', async () => {
    vi.mocked(listSunapDays).mockRejectedValueOnce(new Error('가짜 실패'))
    draw()
    await sectionsShown()
    const alert = await within(card(SUNAP_CARD)).findByRole('alert')
    expect(alert.textContent).toContain('오류 번호 E-STATS-READ-FAILED')
    fireEvent.click(within(card(SUNAP_CARD)).getByRole('button', { name: '다시 읽기' }))
    await waitFor(() => expect(within(card(SUNAP_CARD)).getAllByText(NO_CLOSED)).toHaveLength(2))
    expect(within(card(SUNAP_CARD)).queryByRole('alert')).toBeNull()
  })

  it('AC-4906.3 수납일지 설정의 묶음 id로 통계 묶음 정의(열쇠·코드만)를 찾아 세 칸 묻기에 싣고, 답의 sunapRates로 Block 전환 비율을 그린다', async () => {
    chooseGroups('g0', 'g1')
    const { fake } = await loadedWithBit(answerWithRates)
    await waitFor(() => expect(rowsIn('Block 전환')).toHaveLength(5))
    const asked = sectionsSent(fake.sent)
    expect(asked.at(-1)).toEqual({
      type: 'sections',
      streamId: expect.any(String),
      from: R30.current.from,
      to: R30.current.to,
      previous: { from: R30.previous.from, to: R30.previous.to },
      sunap: { block: defsOf(SAVED_GROUP)[0], pt: defsOf(PT_GROUP)[0] },
      lines: { fresh: [], dose: [] }, // room-rx AC-9903.2: 만든 줄(이름·코드)도 함께 간다
    })
    expect(JSON.stringify(asked)).not.toContain('가짜 물리치료')
    expect(rowsIn('Block 전환')).toEqual([
      ['신환+Block', '1/4', '25.0%'],
      ['90일+Block', '1/2', '50.0%'],
      ['재진+Block (Block 중)', '3/5', '60.0%'],
      ['Block', '5/20', '25.0%'],
      ['물리치료', '12/20', '60.0%'],
    ])
    expect(sunapText()).not.toContain(NO_GROUPS)
  })

  it('AC-4906.3 묶음을 안 골랐거나 고른 묶음이 지워졌으면 세 칸 묻기에 싣지 않고 "수납일지 설정에서 Block·물리치료 묶음을 고르면 보여요"다', async () => {
    chooseGroups('g0', 'g9-지워짐')
    const { fake } = await loadedWithBit(answerWithRates)
    await waitFor(() => expect(sunapText()).toContain(NO_GROUPS))
    expect(sectionsSent(fake.sent).every((message) => !('sunap' in message))).toBe(true)
    expect(rowsIn('Block 전환')).toEqual([])
  })
})

// ── 통계 '예약' 칸 (spec clinic-calendar REQ-5907 TASK-9, 시안 docs/mockups/clinic-calendar ?s=stats). 예약 줄·시행자 이름은 지어낸 것이다 ──
describe('REQ-5907 clinic-calendar: 예약 카드', () => {
  const CAL_CARD = 'stats-calendar'
  const EMPTY = '예약 탭에 적은 예약이 없어요'
  const calRow = (day: string, over: Partial<CalCountRow> = {}): CalCountRow => ({
    day,
    staffId: 'ga',
    staffName: '가짜○○',
    kindId: 'dosu',
    kindName: '도수',
    status: 'auto',
    auto: null,
    origDay: null,
    gMoved: false,
    ...over,
  })
  // 10월: 4줄(취소 1 · 변경 1 · 안 옴 1). 설정의 시행자 'ga'는 표시 '(가)'
  const OCTOBER = [calRow('2026-10-02', { status: 'cancel' }), calRow('2026-10-06', { origDay: '2026-10-01' }), calRow('2026-10-07', { auto: 'noshow' }), calRow('2026-10-08')]
  const WITH_STAFF = { ...DEFAULT_CAL_SETTINGS, staff: [{ id: 'ga', name: '가짜○○', mark: '가', color: 'blueberry' as const }] }
  const calCard = () => within(card(CAL_CARD))
  const cellsOf = (tr: HTMLElement) => [...tr.querySelectorAll('th, td')].map((cell) => (cell.querySelector('[data-n]') ?? cell).textContent?.trim())
  const monthRow = (label: string) => {
    const table = calCard().getByRole('heading', { name: '월별 숫자' }).closest('section')!.querySelector('table')!
    return within(table)
      .getAllByRole('row')
      .map(cellsOf)
      .find((cells) => cells[0] === label)
  }
  const staffRows = () => {
    const part = calCard().getByRole('heading', { name: '2026년 10월 나눠 보기' }).closest('section')!
    return within(within(part).getAllByRole('table')[0]!)
      .getAllByRole('row')
      .map((tr) => cellsOf(tr).slice(0, 2))
  }

  it('AC-5907.3·AC-9101.1 탭 줄의 "예약·전환" 다음이 "예약"이고 그 패널의 카드(#stats-calendar)는 h2 "예약"이다(예약·전환 탭과 처방 탭 사이). 비트 PC가 아니어도 카드가 있다', async () => {
    draw()
    await sectionsShown()
    const names = topTabNames()
    expect(names[names.indexOf('예약·전환') + 1]).toBe('예약')
    expect(panelOf('calendar').contains(card(CAL_CARD))).toBe(true)
    expect(titleOf(card(CAL_CARD))).toBe('예약')
    expect(panelOf('calendar').previousElementSibling).toBe(panelOf('sunap'))
    expect(panelOf('calendar').nextElementSibling).toBe(panelOf('rx'))
    await waitFor(() => expect(within(cardHead(CAL_CARD)).getByText(CALENDAR_DESC)).toBeTruthy())
  })

  it('AC-5907.3 열면 이번 달을 넣은 최근 12달(지난해 12월 1일 ~ 오늘)의 예약을 한 번 읽어 달마다 예약 수·세 비율과 고른 달 나눠 보기(설정 차례·표시 이름)를 그리고, 통계 기간을 바꿔도 다시 읽지 않는다', async () => {
    vi.mocked(listCalendarCounts).mockResolvedValue(OCTOBER)
    vi.mocked(loadCalendarSettings).mockResolvedValue(WITH_STAFF)
    draw()
    await sectionsShown()
    await waitFor(() => expect(monthRow('2026년 10월')).toEqual(['2026년 10월', '4', '1', '25.0%', '1', '25.0%', '1', '25.0%']))
    expect(listCalendarCounts).toHaveBeenCalledTimes(1)
    expect(listCalendarCounts).toHaveBeenCalledWith(expect.anything(), '2025-12-01', TODAY)
    expect(monthRow('2025년 12월')).toEqual(['2025년 12월', '0', '0', '–', '0', '–', '0', '–'])
    expect(staffRows()).toEqual([
      ['시행자', '예약'],
      ['(가) 가짜○○', '4'],
      ['합계', '4'],
    ])

    pressPeriod('최근 12개월')
    await sectionsShown()
    pressPeriod('최근 7일')
    await sectionsShown()
    expect(listCalendarCounts).toHaveBeenCalledTimes(1)
    expect(monthRow('2026년 10월')?.[1]).toBe('4')
  })

  it("AC-5907.3 최근 12달에 예약이 없으면 '예약 탭에 적은 예약이 없어요'다", async () => {
    draw()
    await sectionsShown()
    await waitFor(() => expect(calCard().getByText(EMPTY)).toBeTruthy())
    expect(calCard().queryByRole('table')).toBeNull()
  })

  it('AC-5907.3 설정을 읽지 못해도 예약 수는 그리고, 나눠 보기는 예약에 적힌 이름이다', async () => {
    vi.mocked(listCalendarCounts).mockResolvedValue(OCTOBER)
    vi.mocked(loadCalendarSettings).mockRejectedValue(new Error('가짜 실패'))
    draw()
    await sectionsShown()
    await waitFor(() => expect(monthRow('2026년 10월')?.[1]).toBe('4'))
    expect(staffRows()[1]).toEqual(['가짜○○', '4'])
    expect(calCard().queryByRole('alert')).toBeNull()
  })

  it('AC-5907.3 예약을 읽지 못하면 카드 안 오류 카드와 [다시 읽기]이고, 누르면 다시 읽는다', async () => {
    vi.mocked(listCalendarCounts).mockRejectedValueOnce(new Error('가짜 실패'))
    draw()
    await sectionsShown()
    const alert = await calCard().findByRole('alert')
    expect(alert.textContent).toContain('오류 번호 E-STATS-READ-FAILED')
    vi.mocked(listCalendarCounts).mockResolvedValueOnce(OCTOBER)
    fireEvent.click(calCard().getByRole('button', { name: '다시 읽기' }))
    await waitFor(() => expect(monthRow('2026년 10월')?.[1]).toBe('4'))
    expect(calCard().queryByRole('alert')).toBeNull()
    expect(listCalendarCounts).toHaveBeenCalledTimes(2)
    expect(listCalendarCounts).toHaveBeenLastCalledWith(expect.anything(), '2025-12-01', TODAY)
  })

  it('AC-5907.3 화면은 예약 줄을 useStatsCalendar(통계 기간과 따로, 오늘 기준)로만 읽는다 — 이름·차트번호를 읽는 listAppts는 쓰지 않는다', () => {
    const ROOT = process.cwd()
    for (const name of ['StatsScreen.tsx', 'sections/StatsSections.tsx', 'useStatsCalendar.ts']) {
      const text = readFileSync(join(ROOT, 'src/components/stats', name), 'utf8')
      expect(text, name).not.toContain('listAppts')
    }
    expect(readFileSync(join(ROOT, 'src/components/stats/StatsScreen.tsx'), 'utf8')).toContain('useStatsCalendar(today)')
  })
})

// ── 통계 더 보기(stats-insights TASK-7): 요약 자리의 '평소와 다른 것'·'이번 달 목표' 카드와 진료 운영 카드의 '휴일에 따라'. 숫자는 모두 지어낸 것이다 ──
describe('stats-insights TASK-7: 요약 자리 알림·목표 · 진료 운영 휴일', () => {
  const WIDE = { from: '2025-11-13', to: YESTERDAY } // 넓은 하루 읽기 = 오늘 12달 전 같은 날 ~ 어제(기간 고르기와 상관없음)
  const ALERTS = '평소와 다른 것'
  const GOAL = '이번 달 목표'
  const HOLIDAY = '휴일에 따라'
  const ALERT_NOTE = '이번 주(월~어제)를 지난 4주의 같은 요일과 견줘요. 15% 넘게 달라지고 평소 수가 10 이상일 때만 보여요.'
  const HOLIDAY_NOTE = '최근 12달, 같은 요일끼리 견줘요. 공휴일은 2025~2027년 것이 들어 있어요.'
  const NO_GOAL_LINE = '이번 달 목표를 적어 두면 달성률을 보여 줘요'
  // 9월 1일 ~ 어제 월~토(추석·개천절·대체공휴일·한글날은 쉼) 내원 100명, 이번 주(11월 9일 월 ~ 12일 목)만 50명
  const CLOSED = new Set(['2026-09-24', '2026-09-25', '2026-09-26', '2026-10-03', '2026-10-05', '2026-10-09'])
  const OPEN_ROWS = eachDay({ from: '2026-09-01', to: YESTERDAY })
    .filter((ymd) => weekdayOf(ymd) !== 7 && !CLOSED.has(ymd))
    .map((ymd) => day(ymd, compareYmd(ymd, '2026-11-09') >= 0 ? 50 : 100))
  // 오늘 앞 56일 ~ 어제 날마다 내원 10명(요일마다 하루 평균 10명)
  const TENS = eachDay({ from: addDays(TODAY, -56), to: YESTERDAY }).map((ymd) => day(ymd, 10))

  const wideCalls = () => vi.mocked(readDays).mock.calls.filter(([range]) => range.from === WIDE.from && range.to === WIDE.to).length
  const shownTitles = () => screen.getAllByRole('heading', { level: 2 }).map((node) => node.textContent)
  // 줄마다 [표시, 글, 기간]. 줄을 덮는 단추(stats-tabs AC-9107.3, 이름·모양은 AlertsSection 시험이 본다)는 빼고 본다
  const alertRows = () =>
    within(card('stats-summary'))
      .getAllByRole('listitem')
      .map((li) => [...li.children].filter((el) => el.tagName !== 'BUTTON').map((el) => el.textContent))
  const goalCard = () => sectionOf(GOAL)
  const linesOf = (group: HTMLElement) => [...group.querySelectorAll('p')].map((p) => p.textContent)
  // 넓은 하루 읽기의 답(나머지 읽기는 SAVED_NOW). state.fails가 참이면 넓은 하루만 거절한다
  function wideAnswers(rows: DayPayload[], state = { fails: false }) {
    vi.mocked(readDays).mockImplementation(async (range) => {
      if (range.from === WIDE.from && range.to === WIDE.to) {
        if (state.fails) throw new Error('가짜 실패')
        return read(rows)
      }
      return SAVED_NOW[range.from] ?? read()
    })
    return state
  }

  it('AC-6101.5·AC-9109.1: 요약 탭 맨 위가 "평소와 다른 것" 카드(요약 자리)이고, 넓은 하루로 센 알림 줄과 안내 글이 보인다. 차례는 평소와 다른 것 → 환자 요약 → 매출 요약 → 이번 달 목표 → 탭마다 카드', async () => {
    wideAnswers(OPEN_ROWS)
    draw()
    await sectionsShown()
    await waitFor(() => expect(titleOf(card('stats-summary'))).toBe(ALERTS))
    expect(alertRows()).toEqual([['▼', '내원 · 이번 주 200명, 지난 4주 평균 400명보다 50% 적어요', '11/9~11/12']])
    expect(within(card('stats-summary')).getByText(ALERT_NOTE)).toBeTruthy()
    // 카드 제목이 칸 제목이라 h2 하나뿐이다(h3 '평소와 다른 것' 없음)
    expect(within(card('stats-summary')).getAllByRole('heading').map((node) => node.textContent)).toEqual([ALERTS])
    expect(placesShown()).toEqual([['stats-summary', ALERTS], ...CARDS])
    expect(shownTitles()).toEqual([ALERTS, '환자 요약', '매출 요약', GOAL])
    expect(sectionOf('환자 요약').id).toBe('')
  })

  it('AC-6101.5: 알림은 기간 고르기와 상관없이 오늘 기준이다 — 기간을 바꿔도 넓은 하루를 다시 읽지 않고 같은 줄이다', async () => {
    wideAnswers(OPEN_ROWS)
    draw()
    await sectionsShown()
    await waitFor(() => expect(alertRows()).toHaveLength(1))
    const rows = alertRows()
    pressPeriod('최근 7일')
    await sectionsShown()
    pressPeriod('최근 12개월')
    await sectionsShown()
    expect(alertRows()).toEqual(rows)
    expect(wideCalls()).toBe(1)
  })

  it('AC-6101.5·AC-6107.3·AC-9109.1·AC-9109.2: 넓은 하루에 저장된 날이 없어도 "평소와 다른 것" 카드와 "휴일에 따라" 칸은 자리를 지키고 그 까닭 한 줄이다', async () => {
    draw()
    await sectionsShown()
    await waitFor(() => expect(wideCalls()).toBe(1))
    await flush()
    expect(within(sectionOf(ALERTS)).getByText('이번 주는 아직 견줄 수 있는 날이 없어요.')).toBeTruthy()
    expect(within(card('stats-ops')).getByRole('heading', { name: HOLIDAY })).toBeTruthy()
    expect(card('stats-ops').textContent).toContain('최근 12달에 저장된 진료한 날이 없어서 견줄 수 없어요.')
    expect(placesShown()).toEqual(PLACES)
    showTab('요약')
    expect(shownTitles()).toEqual([ALERTS, '환자 요약', '매출 요약', GOAL])
  })

  it('AC-6101.5: 넓은 하루를 읽지 못하면 맨 위 카드에 오류 카드와 [다시 읽기]이고, 누르면 넓은 하루만 다시 읽어 알림 줄을 그린다. 저장에 성공하면 넓은 하루를 다시 읽는다', async () => {
    const state = wideAnswers(OPEN_ROWS, { fails: true })
    const port = fakeChrome()
    fakeWorker()
    draw()
    sayHello(port)
    await sectionsShown()
    await waitFor(() => expect(titleOf(card('stats-summary'))).toBe(ALERTS))
    expect(within(card('stats-summary')).getByRole('alert').textContent).toContain('오류 번호 E-STATS-READ-FAILED')
    state.fails = false
    const reads = vi.mocked(readDays).mock.calls.length
    fireEvent.click(within(card('stats-summary')).getByRole('button', { name: '다시 읽기' }))
    await waitFor(() => expect(alertRows()).toHaveLength(1))
    expect(within(card('stats-summary')).queryByRole('alert')).toBeNull()
    expect(vi.mocked(readDays).mock.calls.length).toBe(reads + 1)
    expect(wideCalls()).toBe(2)

    pressLoad(port)
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(wideCalls()).toBe(3))
    await loadIsFree()
  })

  it('AC-6102.5·AC-6102.4: 목표가 없으면 매출 요약 바로 뒤 "이번 달 목표" 카드에 안내와 [목표 적기]이고, 내원 400명을 저장하면 이번 달(2026-11)로 보내고 넓은 하루 숫자로 센 줄과 [목표 고치기]가 보인다', async () => {
    wideAnswers(TENS)
    draw()
    await sectionsShown()
    await waitFor(() => expect(within(goalCard()).getByText(NO_GOAL_LINE)).toBeTruthy())
    expect(goalCard().previousElementSibling).toBe(sectionOf('매출 요약'))
    expect(goalCard().nextElementSibling).toBeNull() // 요약 탭의 마지막 카드(stats-tabs AC-9102.1)
    expect(within(goalCard()).getAllByRole('heading').map((node) => node.textContent)).toEqual([GOAL])
    expect(loadGoal).toHaveBeenCalledWith(expect.anything(), '2026-11')

    fireEvent.click(within(goalCard()).getByRole('button', { name: '목표 적기' }))
    fireEvent.change(within(goalCard()).getByLabelText('내원 (명)'), { target: { value: '400' } })
    fireEvent.click(within(goalCard()).getByRole('button', { name: '저장' }))
    await waitFor(() => expect(saveGoal).toHaveBeenCalledWith(expect.anything(), '2026-11', { visits: 400, newPatients: null, revenue: null }))
    // 지금까지 = 11월 1일 ~ 어제 12일 × 10명, 월말 예상 = 120명 + 오늘 ~ 30일 18일 × 10명
    const visits = await within(goalCard()).findByRole('group', { name: '내원' })
    expect(linesOf(visits)).toEqual(['내원120명 / 목표 400명 · 30%', '이 속도면 월말 300명 · 목표의 75% 100명 모자라요'])
    expect(within(goalCard()).getByRole('button', { name: '목표 고치기' })).toBeTruthy()
    // 견줄 날은 있는데 달라진 것이 없으면 맨 위 카드는 '평소와 비슷해요'
    expect(within(card('stats-summary')).getByText('평소와 비슷해요')).toBeTruthy()
  })

  it('AC-6102.4: 매출 목표 줄은 저장된 하루 매출(오늘 앞 56일 ~ 어제, 총액)로 센다', async () => {
    vi.mocked(loadGoal).mockResolvedValue({ visits: null, newPatients: null, revenue: 10_000_000 })
    revenueDb.set('2026-11-02', { ...workDay('2026-11-02'), dayCodes: true })
    revenueDb.set('2026-11-03', { ...workDay('2026-11-03'), dayCodes: true })
    draw()
    await sectionsShown()
    const sales = await within(goalCard()).findByRole('group', { name: '매출' })
    // 지금까지 300만 원 × 2일, 월말 예상 = 600만 원 + 남은 월요일 셋·화요일 둘 × (300만 원 ÷ 8주) = 787만 5,000원 → 78%
    const [top, pace] = linesOf(sales)
    expect(top).toBe('매출600만 원 / 목표 1,000만 원 · 60%')
    expect(pace).toContain('· 목표의 78%')
    expect(revenueStore.loadDays).toHaveBeenCalledWith({ from: addDays(TODAY, -56), to: YESTERDAY })
  })

  it('AC-6102.6: [비트에서 불러오기]가 통계 저장·매출 읽기를 마치면 이번 달 목표와 하루 매출을 다시 읽어 매출 줄이 새 총액이다', async () => {
    vi.mocked(loadGoal).mockResolvedValue({ visits: null, newPatients: null, revenue: 10_000_000 })
    revenueDb.set('2026-11-02', { ...workDay('2026-11-02'), dayCodes: true })
    const port = fakeChrome()
    fakeWorker()
    draw()
    sayHello(port)
    await sectionsShown()
    const sales = () => linesOf(within(goalCard()).getByRole('group', { name: '매출' }))[0]
    await within(goalCard()).findByRole('group', { name: '매출' })
    expect(sales()).toBe('매출300만 원 / 목표 1,000만 원 · 30%')
    // 이번 달 목표 읽기·이번 달 칸의 하루 매출 읽기만 센다(보고 카드 '월간 보고서'는 지난달을 따로 읽는다, AC-6108.2)
    const goalSpan = { from: addDays(TODAY, -56), to: YESTERDAY }
    const goalReads = () => vi.mocked(loadGoal).mock.calls.filter(([, month]) => month === '2026-11').length
    const salesReads = () => revenueStore.loadDays.mock.calls.filter(([range]) => range.from === goalSpan.from && range.to === goalSpan.to).length
    const before = { goal: goalReads(), sales: salesReads() }

    // 비트 매출 읽기가 어제(11월 12일) 하루를 진료한 날 300만 원으로 저장한다
    port.revenueReply = (range) => ({ type: 'result', data: revenueAnswer(range, workDay) })
    pressLoad(port)
    await waitFor(() => expect(revenueStore.saveRange).toHaveBeenCalledTimes(1))
    await loadIsFree()
    await waitFor(() => expect(sales()).toBe('매출600만 원 / 목표 1,000만 원 · 60%'))
    expect(goalReads()).toBeGreaterThan(before.goal)
    expect(salesReads()).toBeGreaterThan(before.sales)
    // 매출을 저장한 뒤의 읽기가 마지막이다(통계 저장 직후 읽기만으로는 새 매출을 못 본다)
    const lastSales = revenueStore.loadDays.mock.calls.map(([range]) => range).findLastIndex((range) => range.from === goalSpan.from && range.to === goalSpan.to)
    expect(revenueStore.loadDays.mock.invocationCallOrder[lastSales]!).toBeGreaterThan(revenueStore.saveRange.mock.invocationCallOrder[0]!)
  })

  it('AC-6102.4: 목표가 있는데 넓은 하루를 읽지 못하면 목표 카드도 오류 카드와 [다시 읽기]이고, 누르면 목표와 넓은 하루를 함께 다시 읽는다', async () => {
    vi.mocked(loadGoal).mockResolvedValue({ visits: 400, newPatients: null, revenue: null })
    const state = wideAnswers(TENS, { fails: true })
    draw()
    await sectionsShown()
    await waitFor(() => expect(within(goalCard()).getByRole('alert').textContent).toContain('오류 번호 E-STATS-READ-FAILED'))
    state.fails = false
    fireEvent.click(within(goalCard()).getByRole('button', { name: '다시 읽기' }))
    const visits = await within(goalCard()).findByRole('group', { name: '내원' })
    expect(linesOf(visits)[0]).toBe('내원120명 / 목표 400명 · 30%')
    // 이번 달 목표 읽기만 센다(넓은 하루를 읽은 뒤 보고 카드 '월간 보고서'가 지난달 목표를 따로 읽는다, AC-6108.2)
    expect(vi.mocked(loadGoal).mock.calls.filter(([, month]) => month === '2026-11')).toHaveLength(2)
    expect(wideCalls()).toBe(2)
  })

  // 원장님별 칸은 원장님별 탭으로 옮겼다(stats-tabs AC-9102.2): 요일별 · 시간대별 줄 → 휴일에 따라
  it('AC-6107.3·AC-9102.2: 진료 운영 카드 맨 끝(요일별 · 시간대별 줄 다음)에 h3 "휴일에 따라" 표(평소 · 연휴 전날 · 연휴 다음 날)와 안내 글이 보인다', async () => {
    wideAnswers(OPEN_ROWS)
    draw()
    await sectionsShown()
    const ops = within(card('stats-ops'))
    const part = (await ops.findByRole('heading', { name: HOLIDAY, level: 3 })).closest('section')!
    expect(part.parentElement!.lastElementChild).toBe(part)
    const row = part.previousElementSibling!
    expect(row.contains(ops.getByRole('heading', { name: '요일별 내원', level: 3 }))).toBe(true)
    expect(row.contains(ops.getByRole('heading', { name: '시간대별 접수', level: 3 }))).toBe(true)
    expect(row.previousElementSibling ?? null).toBeNull()
    const rows = within(part)
      .getAllByRole('row')
      .map((tr) => [...tr.children].map((cell) => cell.textContent))
    expect(rows[0]).toEqual(['날', '날 수', '하루 평균 내원', '평소보다'])
    expect(rows.slice(1).map((cells) => cells[0])).toEqual(['평소', '연휴 전날', '연휴 다음 날'])
    expect(rows[1]![3]).toBe('—')
    // 연휴 전날 = 9월 23일 · 10월 2일 · 10월 8일, 다음 날 = 9월 28일 · 10월 6일 · 10월 10일(5일보다 적다)
    expect(rows[2]!.slice(1)).toEqual(['3일', '100명', '아직 적어요'])
    expect(rows[3]!.slice(1)).toEqual(['3일', '100명', '아직 적어요'])
    expect(within(part).getByText(HOLIDAY_NOTE)).toBeTruthy()
    expect(ops.getAllByRole('heading', { level: 2 }).map((node) => node.textContent)).toEqual(['진료 운영'])
  })
})

// ── 월간 보고서 인쇄(stats-insights TASK-8): 보고 카드 안 '원장님 보고 문장' 다음 '월간 보고서'. 숫자는 모두 지어낸 것이다 ──
describe('stats-insights TASK-8: 보고 카드 월간 보고서', () => {
  const WIDE = { from: '2025-11-13', to: YESTERDAY }
  const MONTHLY = '월간 보고서'
  // 넓은 하루 읽기의 답: 9월 7일 · 10월 5일 · 11월 2일 내원 10명씩(나머지 읽기는 SAVED_NOW)
  function wideRows(rows: DayPayload[]) {
    vi.mocked(readDays).mockImplementation(async (range) => (range.from === WIDE.from && range.to === WIDE.to ? read(rows) : (SAVED_NOW[range.from] ?? read())))
  }
  const ROWS = [day('2026-09-07'), day('2026-10-05'), day('2026-11-02')]
  const monthly = () => within(card('stats-report')).queryByRole('heading', { level: 3, name: MONTHLY })

  it("AC-6108.1: 보고 카드에서 '원장님 보고 문장' 다음 h3 '월간 보고서' 칸에 달 고르기(저장된 달, 처음은 지난달)·[인쇄]·10월 보고서가 있다", async () => {
    wideRows(ROWS)
    draw()
    await sectionsShown()
    const part = (await waitFor(() => monthly()!)).closest('section')!
    // 바로 앞은 원장님 보고 문장 칸(이 기기에서 불러오지 않아 안내 한 줄)
    expect(part.previousElementSibling?.textContent).toContain('비트 PC에서 불러오면 보여요')
    expect(part.parentElement!.lastElementChild).toBe(part)
    expect(within(within(part).getByRole('group', { name: '달' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['2026년 11월', '10월', '9월'])
    expect(within(part).getByRole('heading', { level: 4 }).textContent).toBe('2026년 10월 통계 보고')
    expect(within(part).getByText(`${HOSPITAL} · 11월 13일 뽑음`)).toBeTruthy()
    await waitFor(() => expect(loadGoal).toHaveBeenCalledWith(expect.anything(), '2026-10'))
    expect(revenueStore.loadDays).toHaveBeenCalledWith({ from: '2026-09-01', to: '2026-10-31' })
    expect(within(card('stats-report')).getAllByRole('heading', { level: 2 }).map((node) => node.textContent)).toEqual(['원장님 보고 문장'])
  })

  it('AC-6108.1: [인쇄]는 window.print()를 부르고, 인쇄 표시(data-print-report)는 그 보고서 종이 하나뿐이며 탭 줄·다른 카드·단추는 종이 밖이다', async () => {
    const print = vi.fn()
    window.print = print
    wideRows(ROWS)
    draw()
    await sectionsShown()
    await waitFor(() => expect(monthly()).toBeTruthy())
    fireEvent.click(within(card('stats-report')).getByRole('button', { name: '인쇄' }))
    expect(print).toHaveBeenCalledTimes(1)
    const papers = document.querySelectorAll('[data-print-report]')
    expect(papers).toHaveLength(1)
    const paper = papers[0]!
    expect(card('stats-report').contains(paper)).toBe(true)
    for (const id of ['stats-summary', 'stats-patients', 'stats-rx', 'stats-ops']) expect(paper.contains(card(id))).toBe(false)
    expect(paper.contains(screen.getByRole('navigation', { name: TABS_NAME }))).toBe(false)
    expect(paper.querySelectorAll('button')).toHaveLength(0)
  })

  it('AC-6108.1·AC-9109.3: 최근 12달에 저장된 날이 없으면 월간 보고서 칸은 그 까닭 한 줄이고 달 고르기·[인쇄]·종이가 없다', async () => {
    wideRows([])
    draw()
    await sectionsShown()
    await waitFor(() => expect(wideCallsOf(WIDE)).toBeGreaterThan(0))
    await waitFor(() => expect(monthly()).toBeTruthy())
    const part = monthly()!.closest('section')!
    await waitFor(() => expect(part.textContent).toContain('최근 12달에 저장된 달이 없어서 만들 보고서가 없어요.'))
    expect(within(part).queryByRole('group', { name: '달' })).toBeNull()
    expect(within(part).queryByRole('button', { name: '인쇄' })).toBeNull()
    expect(document.querySelector('[data-print-report]')).toBeNull()
  })

  it('AC-6108.3: 보고서 종이에는 차트번호·환자 이름 칸이 없다(비트에서 불러오지 않은 기기는 몇 번까지 받나·1명당 매출 칸도 없다)', async () => {
    wideRows(ROWS)
    draw()
    await sectionsShown()
    await waitFor(() => expect(monthly()).toBeTruthy())
    const titles = [...document.querySelectorAll('[data-print-report] h5')].map((h) => h.textContent)
    expect(titles).not.toContain('몇 번까지 받나')
    expect(titles).not.toContain('신환 1명당 매출')
    expect(titles.slice(0, 2)).toEqual(['한 달 요약', '달라진 것'])
  })

  // 보고서 종이 '한 달 요약'의 매출 칸 값(원 단위, bit-total AC-6902.1)
  const paperSales = () => {
    const name = [...document.querySelectorAll('[data-print-report] dt')].find((dt) => dt.textContent === '매출')
    return name?.nextElementSibling?.textContent ?? null
  }

  it('AC-6108.5·AC-6108.4·AC-6902.1: 이번 달 보고서의 매출(어제까지)은 [비트에서 불러오기]가 매출을 저장한 뒤 다시 읽어 새 총액이다', async () => {
    wideRows(ROWS)
    revenueDb.set('2026-11-02', { ...workDay('2026-11-02'), dayCodes: true })
    const port = fakeChrome()
    fakeWorker()
    draw()
    sayHello(port)
    await sectionsShown()
    const part = (await waitFor(() => monthly()!)).closest('section')!
    fireEvent.click(within(within(part).getByRole('group', { name: '달' })).getByRole('button', { name: '2026년 11월' }))
    await waitFor(() => expect(paperSales()).toBe('3,000,000원'))
    expect(revenueStore.loadDays).toHaveBeenCalledWith({ from: '2026-10-01', to: YESTERDAY })

    // 비트 매출 읽기가 어제(11월 12일) 하루를 진료한 날 300만 원으로 저장한다
    port.revenueReply = (range) => ({ type: 'result', data: revenueAnswer(range, workDay) })
    pressLoad(port)
    await waitFor(() => expect(revenueStore.saveRange).toHaveBeenCalledTimes(1))
    await loadIsFree()
    await waitFor(() => expect(paperSales()).toBe('6,000,000원'))
    expect(revenueStore.loadDays).not.toHaveBeenCalledWith({ from: '2026-10-01', to: '2026-11-30' })
  })

  it('AC-6108.5·AC-6902.1: 통계는 저장되고 매출만 실패한 뒤 [매출만 다시 읽기]가 매출을 저장하면 이번 달 보고서도 매출을 다시 읽어 새 총액이고, 그동안 매출 칸은 앞 값 그대로다', async () => {
    wideRows(ROWS)
    revenueDb.set('2026-11-02', { ...workDay('2026-11-02'), dayCodes: true })
    const port = fakeChrome()
    fakeWorker()
    draw()
    sayHello(port)
    await sectionsShown()
    const part = (await waitFor(() => monthly()!)).closest('section')!
    fireEvent.click(within(within(part).getByRole('group', { name: '달' })).getByRole('button', { name: '2026년 11월' }))
    await waitFor(() => expect(paperSales()).toBe('3,000,000원'))

    // 통계 조각은 저장되고 매출 읽기만 실패한다 → 매출은 그대로 300만 원
    port.revenueReply = () => ({ type: 'error', code: 'E-BIT-READ-FAILED' })
    pressLoad(port)
    const failBox = () => (screen.queryByText('매출은 읽지 못했어요')?.closest('[role="status"]') ?? null) as HTMLElement | null
    await waitFor(() => expect(failBox()).not.toBeNull())
    await loadIsFree()
    expect(revenueStore.saveRange).not.toHaveBeenCalled()
    await waitFor(() => expect(paperSales()).toBe('3,000,000원'))

    // [매출만 다시 읽기]: 통계는 다시 저장하지 않고(data.revision 그대로) 매출만 어제(11월 12일) 진료한 날 300만 원으로 저장한다
    const saves = vi.mocked(saveStats).mock.calls.length
    port.revenueReply = (range) => ({ type: 'result', data: revenueAnswer(range, workDay) })
    fireEvent.click(within(failBox()!).getByRole('button', { name: '매출만 다시 읽기' }))
    // 화면이 바뀔 때마다 매출 칸 값을 적어 둔다 — 다시 읽는 동안 칸이 사라지면 null이 남는다
    const seen: (string | null)[] = []
    await waitFor(() => {
      seen.push(paperSales())
      expect(paperSales()).toBe('6,000,000원')
    })
    await loadIsFree()
    expect(revenueStore.saveRange).toHaveBeenCalledTimes(1)
    expect(seen.every((value) => value === '3,000,000원' || value === '6,000,000원')).toBe(true)
    expect(vi.mocked(saveStats).mock.calls.length).toBe(saves)
  })

  const wideCallsOf = (span: DateRange) => vi.mocked(readDays).mock.calls.filter(([range]) => range.from === span.from && range.to === span.to).length
})

// ── 통계 합계 저장(admin-view REQ-8018 AC-8018.4): 비트에서 불러올 때 수납일지 Block·물리치료 묶음 정의(열쇠·코드만)를 load에도 실어
// Worker가 날 줄마다 sunap을 센다. 화면 글은 바뀌지 않는다. 묶음 이름은 지어낸 것이다 ──
describe('AC-8018.4 비트 불러오기에 Block·물리치료 묶음 정의를 싣는다', () => {
  const PT: RxGroup = { id: 'g1', name: '가짜 물리치료', codes: ['B200'], sortOrder: 1 }
  const BIT_NOTE = '비트 PC에서 불러오면 보여요'
  const loadSent = (sent: StatsWorkerRequest[]) => sent.find((message) => message.type === 'load') as StatsLoadRequest | undefined
  // 수납일지 설정을 다 읽어 Block 전환 칸이 '불러오면 보여요'가 될 때까지 기다린다(묶음 정의가 준비된 때)
  const sunapReady = () => waitFor(() => expect(within(card('stats-sunap')).queryAllByText(BIT_NOTE).length).toBeGreaterThan(0))

  it('AC-8018.4: 수납일지 설정에서 두 묶음을 골랐으면 load 메시지의 sunap에 그 정의(열쇠·코드만)가 가고, 저장은 Worker 답 그대로다', async () => {
    vi.mocked(listStatsRxGroups).mockResolvedValue([SAVED_GROUP, PT])
    vi.mocked(loadSunapSettings).mockResolvedValue({ blockGroup: 'g0', ptGroup: 'g1', kinds: DEFAULT_RSV_KINDS })
    const { port, fake } = await drawReady()
    await sunapReady()
    pressLoad(port)
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    const load = loadSent(fake.sent)
    expect(load?.sunap).toEqual({ block: defsOf(SAVED_GROUP)[0], pt: defsOf(PT)[0] })
    expect(JSON.stringify(load)).not.toContain('가짜 물리치료')
    expect(saveStats).toHaveBeenCalledWith({ months: LOADED.months, days: LOADED.days, covered: LOADED.covered, source: 'bit' })
  })

  it('AC-8018.4: 묶음을 안 골랐거나 고른 묶음이 지워졌으면 load 메시지에 sunap 칸이 없다(지금 모양 그대로)', async () => {
    vi.mocked(listStatsRxGroups).mockResolvedValue([SAVED_GROUP, PT])
    vi.mocked(loadSunapSettings).mockResolvedValue({ blockGroup: 'g0', ptGroup: 'g9-지워짐', kinds: DEFAULT_RSV_KINDS })
    const { port, fake } = await drawReady()
    await waitFor(() => expect(within(card('stats-sunap')).queryAllByText('수납일지 설정에서 Block·물리치료 묶음을 고르면 보여요').length).toBe(1))
    pressLoad(port)
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    expect('sunap' in loadSent(fake.sent)!).toBe(false)
  })
})

// ── 의사랑 올리기 칸(uisarang-upload TASK-7, design.md §10-1·§10-3): 통계 탭은 StatsScreen이 상태를 든다 ──
describe('의사랑 의원 · 올리기 칸 저장 뒤 다시 읽기 (AC-8810.9)', () => {
  const BOX = '의사랑 엑셀 올리기'
  const UIS_VIEW = {
    state: 'ready' as const,
    profile: { ...defaultProfile(), emr: 'uisarang' as const },
    saved: true,
    signupName: '',
    signupPhone: null,
    name: '',
    logoDataUrl: null,
    reload: () => undefined,
  }
  const visitsFile: UisFileResult = {
    status: 'read',
    read: { kind: 'visits', span: { from: '2026-11-12', to: '2026-11-12', unit: 'day' }, days: [{ day: '2026-11-12', patients: 10, newPatients: 2 }] },
  }
  const periodReads = (kind: 'rx' | 'age') => vi.mocked(readUisPeriods).mock.calls.filter(([k]) => k === kind).length
  const counts = () => ({ days: vi.mocked(readDays).mock.calls.length, revenue: revenueStore.loadDays.mock.calls.length, rx: periodReads('rx'), age: periodReads('age') })

  beforeEach(() => {
    clinicOverride.view = UIS_VIEW
    vi.mocked(readUisPeriods).mockReset()
    vi.mocked(readUisPeriods).mockResolvedValue([])
    vi.mocked(runUisarang).mockReset()
    vi.mocked(saveUisPlan).mockReset()
    vi.mocked(saveUisPlan).mockResolvedValue({ failed: [] })
    vi.mocked(readUisHave).mockReset()
    vi.mocked(readUisHave).mockResolvedValue({ covered: [{ from: '2026-11-12', to: '2026-11-12' }], worked: ['2026-11-12'], income: [], rx: [], age: [] })
  })

  afterEach(() => {
    clinicOverride.view = null
  })

  it('AC-8810.9: 올리기 칸에서 저장하면 날 숫자(readDays)·매출(loadDays)·처방·나이대(readUisPeriods rx·age)를 모두 다시 읽는다 — 그대로 두면 다시 읽지 않는다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-13T09:00:00Z')) // 한국 11월 13일 18시
    draw()
    await waitFor(() => {
      expect(heading('환자 요약')).toBeTruthy()
      expect(screen.queryByText('불러오는 중')).toBeNull()
      expect(periodReads('rx')).toBeGreaterThan(0)
      expect(periodReads('age')).toBeGreaterThan(0)
      expect(revenueStore.loadDays).toHaveBeenCalled()
    })
    const box = screen.getByRole('region', { name: BOX })
    expect(queryLoadButton()).toBeNull()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    const before = counts()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    expect(counts()).toEqual(before)

    vi.mocked(runUisarang).mockResolvedValueOnce([visitsFile])
    await act(async () => {
      fireEvent.drop(box, { dataTransfer: { types: ['Files'], files: [new File(['가짜 바이트'], '내원일별_위_1112.xls')] } })
    })
    await waitFor(() => expect(within(screen.getByRole('region', { name: BOX })).getByRole('list', { name: '방금 넣은 파일 1개' })).toBeTruthy())
    await waitFor(() => {
      const after = counts()
      expect(after.days).toBeGreaterThan(before.days)
      expect(after.revenue).toBeGreaterThan(before.revenue)
      expect(after.rx).toBeGreaterThan(before.rx)
      expect(after.age).toBeGreaterThan(before.age)
    })
    expect(saveUisPlan).toHaveBeenCalledTimes(1)
    expect(runUisarang).toHaveBeenCalledTimes(1)
  })
})

// ── 통계 탭 나눠 보기 화면 잇기 (stats-tabs TASK-12, design.md §7, 시안 docs/mockups/stats-tabs). 숫자·이름은 지어낸 것이다 ──
describe('stats-tabs TASK-12: 탭 · 기간 카드 · 상태 한 줄 · 원장님별 카드', () => {
  // [패널 id, 탭 이름, 카드 h2 차례](AC-9102.1)
  const PANELS: [string, string, string[]][] = [
    ['summary', '요약', ['평소와 다른 것', '환자 요약', '매출 요약', '이번 달 목표']],
    ['patients', '환자', ['환자', '1회 신환 환자']], // 환자 카드 바로 아래 1회 신환 환자 카드(rx-month-once AC-4307.1)
    ['revenue', '매출', ['매출']],
    ['sunap', '예약·전환', ['예약·전환']],
    ['calendar', '예약', ['예약']],
    ['rx', '처방', ['처방']],
    ['ops', '진료 운영', ['진료 운영']],
    ['doctors', '원장님별', ['원장님별']],
    ['report', '보고', ['원장님 보고 문장']],
  ]
  const DOCTORS_DESC = '원장님이 두 분 이상일 때 나눠 봐요 · 원장님은 접수할 때 정한 진료의'
  const BIT_NOTE = '비트 PC에서 불러오면 보여요'
  const NOT_HERE_TEXT = '진료 줄은 서버에 저장하지 않아서, 비트 PC에서 불러온 화면에서만 볼 수 있어요.'
  const SINGLE = '이 기간은 원장님이 한 분이라 나누어 볼 것이 없어요.'
  const UNLOCK = '원장님별·시간대별 접수·환자 구성·몇 번까지 받나 등은'
  const DOTS = ['환자', '처방', '진료 운영', '원장님별']
  const MONEY = '금액은 서버에 저장하지 않아서, 비트 PC에서 불러온 화면에서만 볼 수 있어요.'
  const PAST_REASON = '지난 기간을 볼 때는 불러와도 보고 문장이 바뀌지 않아요. 최근 기간을 골라 불러오면 보여요.'
  const shownH2s = () => screen.getAllByRole('heading', { level: 2 }).map((node) => node.textContent)
  const boxesIn = (el: Element) => [...el.querySelectorAll('[data-bit-empty]')] as HTMLElement[]
  const answerWith =
    (view: BitSectionsView) =>
    (message: StatsSectionsRequest): StatsWorkerMessage => ({ type: 'sections-result', streamId: message.streamId, view })
  // 코드로 옮기는 스크롤(카드 scrollIntoView)을 본다. jsdom에는 없어서 시험마다 붙이고 뗀다
  let scroll = vi.fn()
  beforeEach(() => {
    scroll = vi.fn()
    Object.defineProperty(Element.prototype, 'scrollIntoView', { value: scroll, configurable: true, writable: true })
  })
  afterEach(() => {
    delete (Element.prototype as Partial<Element>).scrollIntoView
  })

  it('AC-9101.1·AC-9101.4·AC-9102.1·AC-9102.2·AC-9109.1·AC-9105.10·AC-4307.1 탭 줄(nav·tablist 「통계 나눠 보기」) 아홉이 차례로 있고 처음은 요약이며, 탭마다 패널(aria-controls ↔ aria-labelledby)에 카드가 나뉘어 있다', async () => {
    draw()
    await sectionsShown()
    const nav = screen.getByRole('navigation', { name: TABS_NAME })
    expect(within(nav).getByRole('tablist', { name: TABS_NAME })).toBe(tabBar())
    expect(topTabNames()).toEqual([...TAB_NAMES])
    expect(selectedTab()).toBe('요약')
    for (const [id, name, cards] of PANELS) {
      const tab = topTab(name)
      const panel = document.getElementById(tab.getAttribute('aria-controls') ?? '')
      expect(panel, name).toBe(panelOf(id))
      expect(panel!.getAttribute('role')).toBe('tabpanel')
      expect(panel!.getAttribute('aria-labelledby')).toBe(tab.id)
      expect(panel!.hidden, name).toBe(name !== '요약')
      expect(h2sIn(panel!), name).toEqual(cards)
    }
    // 요약 첫 카드는 늘 '평소와 다른 것'(AC-9109.1) · 진료 운영은 옆 글 '언제 붐비는지'이고 원장님 칸이 없다(AC-9102.2) · 보고는 월간 보고서가 늘 있다
    expect(shownH2s()[0]).toBe('평소와 다른 것')
    expect(within(panelOf('ops')).getByText('언제 붐비는지')).toBeTruthy()
    expect(h3sIn(panelOf('ops'))).toEqual(['요일별 내원', '시간대별 접수', '휴일에 따라'])
    expect(h3sIn(panelOf('report'))).toContain('월간 보고서')
    expect(panelOf('doctors').textContent).toContain(DOCTORS_DESC)
    // 바로가기 띠 · [불러오기 설정] · 불러올 기간 묶음 · 자료 줄이 없다
    expect(screen.queryByRole('navigation', { name: '통계 바로가기' })).toBeNull()
    expect(screen.queryByRole('button', { name: '불러오기 설정' })).toBeNull()
    expect(screen.queryByRole('group', { name: '불러올 기간' })).toBeNull()
    expect(pageText()).not.toContain('자료: ')
    // 고른 탭은 주소·브라우저 저장소에 두지 않는다
    expect(window.location.hash).toBe('')
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0)
  })

  it('AC-9101.2·AC-9101.7 탭을 누르면 그 탭만 골라지고(aria-selected·tabindex) 그 패널만 보이며, 탭을 오가거나 기간을 바꿔도 고른 탭·카드 안 탭이 그대로다', async () => {
    draw()
    await sectionsShown()
    fireEvent.click(topTab('처방'))
    for (const tab of within(tabBar()!).getAllByRole('tab')) {
      const on = tabText(tab) === '처방'
      expect(tab.getAttribute('aria-selected'), tabText(tab)).toBe(String(on))
      expect(tab.getAttribute('tabindex'), tabText(tab)).toBe(on ? '0' : '-1')
    }
    for (const [id] of PANELS) expect(panelOf(id).hidden, id).toBe(id !== 'rx')
    expect(shownH2s()).toEqual(['처방'])
    const picker = () => within(panelOf('rx')).getByRole('tab', { name: named('처방 골라 보기') })
    fireEvent.click(picker())
    showTab('요약')
    expect(panelOf('rx').hidden).toBe(true)
    showTab('처방')
    expect(picker().getAttribute('aria-selected')).toBe('true')
    pressPeriod('최근 90일')
    await sectionsShown()
    expect(selectedTab()).toBe('처방')
    expect(picker().getAttribute('aria-selected')).toBe('true')
    expect(window.location.hash).toBe('')
  })

  it('AC-9101.8·AC-4307.1 저장된 숫자를 읽는 동안 탭 줄은 있고 바로 아래 고른 탭의 기다리는 카드만(tabpanel 아님) 있으며, 다른 탭을 고르면 그 탭의 기다리는 카드다', () => {
    vi.mocked(readDays).mockImplementation(() => new Promise(() => undefined))
    draw()
    expect(selectedTab()).toBe('요약')
    expect(shownH2s()).toEqual(['평소와 다른 것', '환자 요약', '매출 요약', '이번 달 목표'])
    expect(waitingTexts()).toHaveLength(4)
    expect(screen.queryAllByRole('tabpanel')).toEqual([])
    expect(statusItem('저장된 숫자')).toBeNull()
    // [탭 이름, 기다리는 카드 제목들(다 그린 탭의 카드 차례), 첫 카드 옆 글]. 환자 탭은 환자 카드 바로 아래 1회 신환 환자 카드가 있다(rx-month-once AC-4307.1)
    const waits: [string, string[], string | null][] = [
      ['환자', ['환자', '1회 신환 환자'], null],
      ['매출', ['매출'], null],
      ['예약·전환', ['예약·전환'], null],
      ['예약', ['예약'], null],
      ['처방', ['처방'], '만들어 둔 묶음마다 건수와 총환자 대비 · 같은 날 같은 환자는 1건'],
      ['진료 운영', ['진료 운영'], '언제 붐비는지'],
      ['원장님별', ['원장님별'], DOCTORS_DESC],
      ['보고', ['원장님 보고 문장'], '비트 PC에서 불러온 숫자로 만든 보고 글 · 환자 이름은 쓰지 않아요'],
    ]
    for (const [name, titles, desc] of waits) {
      fireEvent.click(topTab(name))
      expect(shownH2s(), name).toEqual(titles)
      expect(waitingTexts(), name).toHaveLength(titles.length)
      if (desc !== null) expect(waitingCard(titles[0]!).textContent, name).toContain(desc)
      // 탭 줄 바로 아래다
      for (const title of titles) expect(screen.getByRole('navigation', { name: TABS_NAME }).nextElementSibling?.contains(waitingCard(title)), name).toBe(true)
    }
    expect(screen.queryAllByRole('tabpanel')).toEqual([])
  })

  it('AC-9101.8·AC-9106.1 칸을 그릴 수 없는 읽기 실패에는 탭 줄도 상태 한 줄도 없고 기간 카드는 있다', async () => {
    vi.mocked(readDays).mockRejectedValueOnce(new Error('가짜 실패'))
    draw()
    await screen.findByRole('alert')
    expect(tabBar()).toBeNull()
    expect(statusItem('저장된 숫자')).toBeNull()
    expect(periodCard()).toBeTruthy()
  })

  it('AC-9105.10·AC-9110.1·AC-9106.2 차례는 기간 카드 → 상태 한 줄 → 첫 안내(새 글) → 탭 줄 → 패널이다', async () => {
    answers({})
    vi.mocked(readCoverage).mockResolvedValue([])
    draw()
    const notice = await screen.findByText('아직 저장된 통계가 없어요')
    await sectionsShown()
    const body = screen.getByText('비트 PC에서 [이 기간 불러오기]를 누르거나, 비트에서 내보낸 파일을 넣으면 숫자가 채워져요. 한 번 저장하면 휴대폰에서도 볼 수 있어요.')
    const order = [periodCard(), screen.getByText('저장된 숫자', { selector: 'b' }), notice, body, screen.getByRole('navigation', { name: TABS_NAME }), panelOf('summary')]
    for (let i = 1; i < order.length; i++) expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING, String(i)).toBeTruthy()
    expect(statusItem('저장된 숫자')).toBe('저장된 숫자아직 없어요')
    expect(pageText()).not.toContain('[비트에서 불러오기]')
  })

  it('AC-9106.1·AC-9106.3·AC-9106.4 상태 한 줄은 저장된 숫자(덮은 기간 · 마지막 저장 · 출처) · 비트 자료(이 창에서 안 불러옴 → 불러온 시각) 두 칸이다', async () => {
    const port = fakeChrome()
    bitWorker(answerWith(BIT_READY))
    draw()
    sayHello(port)
    await sectionsShown()
    expect(statusItem('저장된 숫자')).toBe('저장된 숫자이 기간 모두 있어요 · 마지막 저장 11월 13일 18:42 · 비트 PC')
    expect(statusItem('비트 자료')).toBe(`비트 자료이 창에서 아직 불러오지 않았어요 · ${UNLOCK} 불러오면 보여요`)
    pressLoad(port)
    await screen.findByText('가짜처방')
    await sectionsShown()
    await waitFor(() => expect(statusItem('비트 자료')).toMatch(/^비트 자료이 창에 불러왔어요 · 오늘 \d{2}:\d{2}$/))
    expect(statusItem('저장된 숫자')).toBe('저장된 숫자이 기간 모두 있어요 · 마지막 저장 11월 13일 18:42 · 비트 PC · 방금')
  })

  it('AC-9106.4·AC-9108.4·AC-9104.5 확장이 없는 기기는 비트 자료 칸이 「이 기기에서는 불러올 수 없어요」이고 점·빈 자리 단추·보고 문장 단추가 없다', async () => {
    draw()
    await sectionsShown()
    expect(statusItem('비트 자료')).toBe(`비트 자료이 기기에서는 불러올 수 없어요 · ${UNLOCK} 비트 PC에서 볼 수 있어요`)
    expect(dottedTabs()).toEqual([])
    expect(screen.queryByText('비트에서 불러오면 보이는 칸')).toBeNull()
    expect(queryLoadButton()).toBeNull()
    showTab('환자')
    expect(boxesIn(panelOf('patients'))).toHaveLength(1)
    expect(within(panelOf('patients')).getByText(BIT_NOTE)).toBeTruthy()
    expect(within(panelOf('patients')).queryByRole('button', { name: LOAD })).toBeNull()
    showTab('보고')
    const [box] = boxesIn(panelOf('report'))
    expect(box!.textContent).toContain(MONEY)
    expect(within(box!).queryByRole('button')).toBeNull()
  })

  it('AC-9108.1·AC-9108.2·AC-9108.3 이 기기에서 불러올 수 있고 비트 답이 없으면 환자·처방·진료 운영·원장님별 탭과 처방 카드 안 두 탭에만 점이 있다', async () => {
    revenueDb.set('2026-11-02', { ...workDay('2026-11-02'), dayCodes: true })
    await drawReady()
    expect(dottedTabs()).toEqual(DOTS)
    expect(topTab('환자').getAttribute('title')).toBe('비트에서 불러오면 보이는 칸이 있어요')
    expect(topTab('매출').getAttribute('title')).toBeNull()
    expect(screen.getByText('비트에서 불러오면 보이는 칸')).toBeTruthy()
    showTab('처방')
    expect(dottedIn(panelOf('rx'))).toEqual(['처방별 신환·재진', '몇 번까지 받나'])
    showTab('매출')
    expect(within(panelOf('revenue')).getAllByRole('tab').map(tabText)).toContain('신환 1명당')
    expect(dottedIn(panelOf('revenue'))).toEqual([])
  })

  it('AC-9108.4 이 기간 답이 오면 점·풀이가 없고, 기간을 바꿔 이 기간 답이 없으면(none) 다시 생긴다', async () => {
    await loadedWithBit((message) => answerWith(message.from === R30.current.from ? BIT_READY : { kind: 'none' })(message))
    await waitFor(() => expect(dottedTabs()).toEqual([]))
    expect(screen.queryByText('비트에서 불러오면 보이는 칸')).toBeNull()
    pressPeriod('최근 7일')
    await sectionsShown()
    await waitFor(() => expect(dottedTabs()).toEqual(DOTS))
    expect(statusItem('비트 자료')).toBe(`비트 자료이 기간은 아직 불러오지 않았어요 · ${UNLOCK} 이 기간을 불러오면 보여요`)
  })

  it('AC-9104.4·AC-9105.3·AC-9105.6·AC-9105.8 빈 자리 단추는 기간 카드 [이 기간 불러오기]와 같은 일(지금 보는 기간 · 오늘 진료 끝 체크 값)이고 일 중에는 모두 막히며 끝나도 고른 탭이 그대로다. 판 항목은 누르자마자 그 기간이다', async () => {
    const { port, fake } = await drawReady()
    fireEvent.click(screen.getByRole('checkbox', { name: '오늘 진료 끝' }))
    showTab('환자')
    fireEvent.click(within(panelOf('patients')).getByRole('button', { name: LOAD }))
    const busy = within(panelOf('patients')).getByRole('button', { name: '불러오는 중' })
    expect(busy.getAttribute('aria-disabled')).toBe('true')
    expect(within(periodCard()).getByRole('button', { name: '불러오는 중' }).getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(busy)
    expect(port.sent.filter((message) => message.cmd === 'stats.rows')).toHaveLength(1)
    const request = finishStream(port)
    expect(request.args).toEqual(planLoad(TODAY, R30, 'view').parts[0]!.read)
    await waitFor(() => expect(fake.sent.find((message) => message.type === 'load')).toMatchObject({ closeToday: true }))
    await loadIsFree()
    expect(selectedTab()).toBe('환자')
    expect(within(panelOf('patients')).queryByRole('button', { name: '불러오는 중' })).toBeNull()

    openMore()
    fireEvent.click(within(periodCard()).getByRole('button', { name: '최근 1년 불러오기' }))
    expect(moreButton().getAttribute('aria-expanded')).toBe('false')
    const wide = finishStream(port)
    expect(wide.args).toEqual(planLoad(TODAY, R30, '1y').parts[0]!.read)
    await loadIsFree()
    expect(selectedTab()).toBe('환자')
  })

  it('AC-9107.2 요약 칸을 누르면 그 탭이 골라지고 첫 카드 제목에 초점이 가며 카드가 탭 줄 아래로 오고, 매출 칸은 카드 안 탭(매출 추이 · 건당 진료비)도 고른다', async () => {
    revenueDb.set('2026-11-02', { ...workDay('2026-11-02'), dayCodes: true })
    draw()
    await sectionsShown()
    fireEvent.click(screen.getByRole('button', { name: /^하루 평균 내원 .*, 환자 탭에서 보기$/ }))
    expect(selectedTab()).toBe('환자')
    const patients = document.getElementById('stats-patients')!
    expect(document.activeElement).toBe(patients.querySelector('h2'))
    expect(scroll.mock.contexts.at(-1)).toBe(patients)
    expect(scroll).toHaveBeenLastCalledWith({ block: 'start' })

    const revenue = document.getElementById('stats-revenue')!
    const innerTab = (name: string) => within(revenue).getByRole('tab', { name })
    showTab('요약')
    fireEvent.click(screen.getByRole('button', { name: /^총매출 .*, 매출 탭에서 보기$/ }))
    expect(selectedTab()).toBe('매출')
    expect(document.activeElement).toBe(revenue.querySelector('h2'))
    expect(scroll.mock.contexts.at(-1)).toBe(revenue)
    expect(innerTab('매출 추이').getAttribute('aria-selected')).toBe('true')
    showTab('요약')
    fireEvent.click(screen.getByRole('button', { name: /^건당 진료비 .*, 매출 탭에서 보기$/ }))
    expect(innerTab('건당 진료비').getAttribute('aria-selected')).toBe('true')
    showTab('요약')
    fireEvent.click(screen.getByRole('button', { name: /^총매출 .*, 매출 탭에서 보기$/ }))
    expect(innerTab('매출 추이').getAttribute('aria-selected')).toBe('true')
    expect(window.location.hash).toBe('')
  })

  it('AC-9102.3·AC-9103.1·AC-9103.4·AC-9103.7 예약·전환 안내 줄은 원장님별 탭으로, 원장님별 카드는 환자·매출 → 예약·전환 → 진료 차례이고 [묶음 고치기]는 처방 탭 묶음별 추세로 간다', async () => {
    await loadedWithBit(answerWith(BIT_READY))
    showTab('예약·전환')
    const sunap = panelOf('sunap')
    expect(sunap.textContent).toContain('원장님마다 나눈 표는 원장님별 탭에 있어요.')
    expect(h3sIn(sunap)).not.toContain('원장님별')
    fireEvent.click(within(sunap).getByRole('button', { name: '원장님별 탭에서 보기' }))
    expect(selectedTab()).toBe('원장님별')
    const doctors = document.getElementById('stats-doctors')!
    expect(document.activeElement).toBe(doctors.querySelector('h2'))
    expect(scroll.mock.contexts.at(-1)).toBe(doctors)
    await waitFor(() => expect(h3sIn(doctors)).toEqual(['원장님별 환자·매출', '원장님별 예약·전환', '원장님별 진료']))
    expect(doctors.textContent).toContain(DOCTORS_DESC)
    expect(doctors.textContent).toContain('수납일지 설정에서 Block·물리치료 묶음을 고르면 보여요')
    expect(doctors.textContent).toContain('나가짜원장')

    showTab('처방')
    fireEvent.click(within(panelOf('rx')).getByRole('tab', { name: named('처방 골라 보기') }))
    showTab('원장님별')
    fireEvent.click(within(doctors).getByRole('button', { name: '묶음 고치기' }))
    expect(selectedTab()).toBe('처방')
    expect(within(panelOf('rx')).getByRole('tab', { name: named('묶음별 추세') }).getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(document.getElementById('stats-rx')!.querySelector('h2'))
    expect(window.location.hash).toBe('')
  })

  it('AC-9103.6·AC-9104.3 이 기기에서 안 불러왔으면 원장님별 카드 안에 빈 자리 하나(단추 있음)뿐이다', async () => {
    await drawReady()
    const doctors = card('stats-doctors')
    expect(h2sIn(doctors)).toEqual(['원장님별'])
    expect(h3sIn(doctors)).toEqual([])
    const boxes = boxesIn(doctors)
    expect(boxes).toHaveLength(1)
    expect(boxes[0]!.textContent).toContain(BIT_NOTE)
    expect(boxes[0]!.textContent).toContain(NOT_HERE_TEXT)
    expect(within(boxes[0]!).getByRole('button', { name: LOAD })).toBeTruthy()
  })

  it('AC-9103.6 답을 기다리는 동안 원장님별 카드는 제목·옆 글만이다', async () => {
    await loadedWithBit(() => null)
    expect(card('stats-doctors').textContent).toBe(`원장님별${DOCTORS_DESC}`)
  })

  it('AC-9103.5 원장님이 한 분이면 칸 셋 대신 한 줄이다', async () => {
    await loadedWithBit(answerWith({ ...(BIT_READY as Extract<BitSectionsView, { kind: 'ready' }>), doctors: { kind: 'single' } }))
    const doctors = card('stats-doctors')
    await waitFor(() => expect(doctors.textContent).toContain(SINGLE))
    expect(h3sIn(doctors)).toEqual([])
    expect(boxesIn(doctors)).toEqual([])
  })

  it.each<[string, BitSectionsView, string, boolean]>([
    ['none', { kind: 'none' }, '이 기간은 아직 불러오지 않았어요', true],
    ['old-helper', { kind: 'old-helper' }, '도우미를 업데이트하면 보여요', false],
  ])('AC-9103.6·AC-9104.2 답이 %s면 원장님별 카드 안에 그 글 빈 자리 하나다(단추는 이 기간 없음만)', async (_name, view, title, button) => {
    await loadedWithBit(answerWith(view))
    const doctors = card('stats-doctors')
    await waitFor(() => expect(boxesIn(doctors)).toHaveLength(1))
    expect(boxesIn(doctors)[0]!.textContent).toContain(title)
    expect(within(boxesIn(doctors)[0]!).queryByRole('button', { name: LOAD }) !== null).toBe(button)
    expect(h3sIn(doctors)).toEqual([])
  })

  it('AC-9104.2 (마) 보고 문장 상자: 최근 기간은 금액 글 + 단추, 지난 기간 계획이면 같은 제목에 이유 글이고 단추가 없다', async () => {
    await drawReady()
    showTab('보고')
    const box = () => boxesIn(panelOf('report'))[0]!
    expect(box().textContent).toContain(BIT_NOTE)
    expect(box().textContent).toContain(MONEY)
    expect(within(box()).getByRole('button', { name: LOAD })).toBeTruthy()
    // 2023년(월별) = 지난 기간 계획(stats-view-load AC-8901.3)
    fireEvent.click(within(screen.getAllByRole('group', { name: '보는 단위' })[0]!).getByRole('button', { name: '월별' }))
    await sectionsShown()
    for (let i = 0; i < 3; i++) {
      fireEvent.click(screen.getByRole('button', { name: '이전 해' }))
      await sectionsShown()
    }
    expect(pageText()).toContain('2023년 1월 1일 – 12월 31일 · 월별')
    fireEvent.click(within(reportGroup()).getByRole('button', { name: '오늘 일일보고' }))
    expect(box().textContent).toContain(BIT_NOTE)
    expect(box().textContent).toContain(PAST_REASON)
    expect(within(box()).queryByRole('button')).toBeNull()
  })
})

// ── 주차별 주사치료 현황(inj-week TASK-5, design.md §6): 보고 카드 맨 아래 칸 · 묻기 잇기. 숫자·이름은 지어낸 것이다 ──
describe('inj-week TASK-5: 보고 카드 주차별 주사치료 현황 잇기', () => {
  const INJ = '주차별 치료 현황'
  const injCell = (n: number): InjCell => ({ days: n, fresh: 10 * n, freshInj: 5 * n, again: 40 * n, againInj: 20 * n, amount: 900_000 * n })
  // 2026년 10월: 1일이 목요일 → 주차 10/1~3 · 4~10 · 11~17 · 18~24 · 25~31
  const OCT_WEEKS = [
    ['2026-10-01', '2026-10-03'],
    ['2026-10-04', '2026-10-10'],
    ['2026-10-11', '2026-10-17'],
    ['2026-10-18', '2026-10-24'],
    ['2026-10-25', '2026-10-31'],
  ].map(([from, to]) => ({ from: from!, to: to!, loaded: true }))
  const OCT: InjWeekMonth = {
    month: '2026-10',
    from: '2026-10-01',
    to: '2026-10-31',
    last: '2026-10-31',
    weeks: OCT_WEEKS,
    doctors: [{ name: '가짜원장', weeks: OCT_WEEKS.map(() => injCell(1)), total: injCell(5) }],
    total: injCell(5),
  }
  // 2판 칸(신환 행방·주사한 날 진료비)은 비워 둔다 — 종이 글자는 InjWeekPaper 시험이 본다
  const MORE = { fates: [], fees: null }
  const PAGE: InjWeekPage = { month: OCT, previous: null, ...MORE }
  const READY: InjWeekView = { kind: 'ready', range: { from: '2026-09-01', to: TODAY }, available: ['2026-09', '2026-10', '2026-11'], pages: [PAGE] }

  // fakeWorker에 주차별 주사치료 현황 답을 더한다
  function injWorker(view: InjWeekView) {
    const fake = fakeWorker()
    const base = fake.worker.postMessage.getMockImplementation()!
    fake.worker.postMessage.mockImplementation((message: StatsWorkerRequest) => {
      base(message)
      if (message.type !== 'inj-week') return
      const data: StatsWorkerMessage = { type: 'inj-week-result', streamId: message.streamId, view }
      queueMicrotask(() => fake.worker.onmessage?.({ data } as MessageEvent<StatsWorkerMessage>))
    })
    return fake
  }
  const injSent = (sent: StatsWorkerRequest[]) => sent.filter((message): message is StatsInjWeekRequest => message.type === 'inj-week')
  const injPart = () => within(card('stats-report')).queryByRole('heading', { level: 3, name: INJ })?.closest('section') ?? null
  const lastProps = () => vi.mocked(InjWeekSection).mock.calls.at(-1)![0]

  beforeEach(() => {
    vi.mocked(InjWeekSection).mockClear()
  })

  it('AC-8402.1: 이 기기에서 비트로 불러오기 전에는 카드가 없고 통계 틀이 넘기는 값도 없으며 Worker에 묻지 않는다', async () => {
    const port = fakeChrome()
    const fake = injWorker(READY)
    draw()
    sayHello(port)
    await sectionsShown()
    showTab('보고')
    expect(injPart()).toBeNull()
    expect(InjWeekSection).not.toHaveBeenCalled()
    expect(injSent(fake.sent)).toEqual([])
  })

  it('AC-8402.1·AC-8402.7: 불러오면 보고 카드 월간 보고서 다음에 카드가 있고, 불러오기 수 · 그 불러오기가 끝난 한국 날짜를 넘기며, 다시 불러오면 같은 달·묶음으로 다시 묻는다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-13T16:00:00Z')) // 한국 11월 14일 01시 — 화면 오늘(11월 13일)과 다른 날
    const port = fakeChrome()
    const fake = injWorker(READY)
    draw()
    sayHello(port)
    await sectionsShown()
    pressLoad(port)
    await screen.findByText('가짜처방')
    await sectionsShown()
    showTab('보고')
    await waitFor(() => expect(injPart()).not.toBeNull())
    expect(within(card('stats-report')).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['월간 보고서', INJ])
    expect(injSent(fake.sent)).toEqual([{ type: 'inj-week', streamId: expect.any(String), months: [], group: groupKey(SAVED_GROUP.codes) }])
    expect(lastProps()).toMatchObject({ loads: 1, loadedOn: '2026-11-14', hospitalName: HOSPITAL })
    // 달마다 주차별 현황 · 원장님 비교 · 원장님별 치료율(treat-rate AC-2565.2) — 묶음이 하나라 함께 볼 묶음 묻기는 없다
    await waitFor(() => expect(injPart()!.querySelectorAll('[data-print-inj]')).toHaveLength(3))

    vi.setSystemTime(new Date('2026-11-14T16:00:00Z')) // 한국 11월 15일 01시
    await loadIsFree()
    pressLoad(port)
    await waitFor(() => expect(injSent(fake.sent)).toHaveLength(2))
    expect(injSent(fake.sent)[1]).toEqual({ type: 'inj-week', streamId: expect.any(String), months: ['2026-10'], group: groupKey(SAVED_GROUP.codes) })
    expect(lastProps()).toMatchObject({ loads: 2, loadedOn: '2026-11-15' })
  })

  describe('통계 틀(StatsSections)', () => {
    const GROUPS: StatsRxGroupsView = {
      state: 'ready',
      groups: [],
      suggested: false,
      saving: false,
      saveFailed: false,
      reread: () => undefined,
      save: async () => true,
      forLoad: async () => [],
    }
    const UIS_VIEW = {
      state: 'ready' as const,
      profile: { ...defaultProfile(), emr: 'uisarang' as const },
      saved: true,
      signupName: '',
      signupPhone: null,
      name: '',
      logoDataUrl: null,
      reload: () => undefined,
    }
    const drawFrame = (onJump: (jump: unknown) => void = () => undefined) =>
      render(
        <StatsSections
          tab="report"
          onJump={onJump}
          loadable={false}
          input={{ days: [], covered: [], range: R30 }}
          saved={false}
          split={null}
          report={null}
          hospitalName={HOSPITAL}
          groups={GROUPS}
          bit={null}
          injWeek={{ ask: async () => READY, loads: 1, loadedOn: '2026-11-13' }}
        />,
      )

    afterEach(() => {
      clinicOverride.view = null
    })

    it('AC-8402.1·AC-8402.5: 넘긴 묻기가 있으면 보고 카드 안 h3 칸이고, 묶음이 없으면 [묶음 고치기]가 처방 탭 묶음별 추세로 옮긴다', async () => {
      const onJump = vi.fn()
      drawFrame(onJump)
      const part = (await screen.findByRole('heading', { level: 3, name: INJ })).closest('section')!
      expect(document.getElementById('stats-report')!.contains(part)).toBe(true)
      fireEvent.click(within(part).getByRole('button', { name: '묶음 고치기' }))
      expect(onJump).toHaveBeenCalledWith({ tab: 'rx', inner: '묶음별 추세' })
    })

    it('AC-8402.1: 의사랑 의원이면 넘긴 묻기가 있어도 카드를 그리지 않는다', async () => {
      clinicOverride.view = UIS_VIEW
      vi.mocked(readUisPeriods).mockResolvedValue([])
      drawFrame()
      await act(async () => undefined)
      expect(screen.queryByRole('heading', { name: INJ })).toBeNull()
      expect(InjWeekSection).not.toHaveBeenCalled()
    })
  })
})

// ── 주사치료 현황 저장본(inj-save TASK-4, design.md §3): 불러올 때 저절로 저장 · 비트 없는 탭의 저장본 읽기. 숫자·이름은 지어낸 것이다 ──
describe('inj-save TASK-4: 통계 화면 — 불러올 때 저장 · 저장본 읽기', () => {
  const realCollect = async (...args: Parameters<typeof collectInjPages>) =>
    (await vi.importActual<typeof import('./report/injWeekSaved')>('./report/injWeekSaved')).collectInjPages(...args)
  const cell = (n: number): InjCell => ({ days: n, fresh: 10 * n, freshInj: 5 * n, again: 40 * n, againInj: 20 * n, amount: 900_000 * n })
  // 2026년 10월(1일 목요일) 주차 다섯. 다른 달 장은 이 모양에 달·날짜 칸만 바꾼 것이다(저장소가 가짜라 장 안 모양은 보지 않는다)
  const WEEKS = [
    ['2026-10-01', '2026-10-03'],
    ['2026-10-04', '2026-10-10'],
    ['2026-10-11', '2026-10-17'],
    ['2026-10-18', '2026-10-24'],
    ['2026-10-25', '2026-10-31'],
  ].map(([from, to]) => ({ from: from!, to: to!, loaded: true }))
  const OCT_MONTH: InjWeekMonth = {
    month: '2026-10',
    from: '2026-10-01',
    to: '2026-10-31',
    last: '2026-10-31',
    weeks: WEEKS,
    doctors: [{ name: '가짜원장', weeks: WEEKS.map(() => cell(1)), total: cell(5) }],
    total: cell(5),
  }
  const pageOf = (month: string, to: string, last = to): InjWeekPage => ({
    month: { ...OCT_MONTH, month, from: `${month}-01`, to, last },
    previous: null,
    fates: [],
    fees: null,
  })
  const SEP = pageOf('2026-09', '2026-09-30')
  const OCT = pageOf('2026-10', '2026-10-31')
  const NOV = pageOf('2026-11', '2026-11-12', '2026-11-30') // 덜 불러온 이번 달(그 달 안 불러온 끝 날 11월 12일)
  const PAGES: Record<string, InjWeekPage> = { '2026-09': SEP, '2026-10': OCT, '2026-11': NOV }
  const RANGE = { from: '2026-09-01', to: '2026-11-12' }
  // 달 목록 없이 물으면 기본 달(10월) 장 하나, 한 달을 물으면 그 달 장
  const answerAll = (months: readonly string[]): InjWeekView => ({
    kind: 'ready',
    range: RANGE,
    available: ['2026-09', '2026-10', '2026-11'],
    pages: (months.length === 0 ? ['2026-10'] : months).map((month) => PAGES[month]!),
  })
  // 기본 주사 묶음: 이름에 '주사'가 든 첫 묶음(처방이 든 묶음 가운데). SAVED_GROUP(가짜 묶음)보다 뒤에 있어도 이것이다
  const INJ_GROUP: RxGroup = { id: 'g1', name: '가짜 주사 묶음', codes: ['J100'], sortOrder: 1 }
  const KEY = groupKey(INJ_GROUP.codes) // 빼는 처방·조건이 없는 묶음이라 groupKey(codes, 묶음)과 같다
  const SAVED_ROW: InjWeekSaved = { month: '2026-10', grp: KEY, group: INJ_GROUP.name, savedAt: '2026-11-12T09:30:00+00:00', page: OCT }
  const BIT_VIEW = {
    state: 'ready' as const,
    profile: defaultProfile(),
    saved: true,
    signupName: '',
    signupPhone: null,
    name: '',
    logoDataUrl: null,
    reload: () => undefined,
  }
  const UIS_VIEW = { ...BIT_VIEW, profile: { ...defaultProfile(), emr: 'uisarang' as const } }

  function deferred<T>() {
    let resolve!: (value: T) => void
    let reject!: (reason: unknown) => void
    const promise = new Promise<T>((yes, no) => {
      resolve = yes
      reject = no
    })
    return { promise, resolve, reject }
  }

  // fakeWorker에 주차별 주사치료 현황 답을 더한다. hold()가 참인 동안 온 묻기는 답을 쥐고 있다가 release()로 차례대로 준다
  function savingWorker(answer: (months: readonly string[]) => InjWeekView | { kind: 'failed' }) {
    const fake = fakeWorker()
    const base = fake.worker.postMessage.getMockImplementation()!
    const held: (() => void)[] = []
    let holding = false
    fake.worker.postMessage.mockImplementation((message: StatsWorkerRequest) => {
      base(message)
      if (message.type !== 'inj-week') return
      const view = answer(message.months)
      const data: StatsWorkerMessage =
        view.kind === 'failed'
          ? { type: 'failed', streamId: message.streamId, code: 'E-ANALYZE-FAILED' }
          : { type: 'inj-week-result', streamId: message.streamId, view }
      const send = () => fake.worker.onmessage?.({ data } as MessageEvent<StatsWorkerMessage>)
      if (holding) held.push(send)
      else queueMicrotask(send)
    })
    return {
      ...fake,
      hold: () => {
        holding = true
      },
      release: () =>
        act(async () => {
          holding = false
          for (const send of held.splice(0)) send()
        }),
    }
  }
  const injSent = (sent: StatsWorkerRequest[]) => sent.filter((message): message is StatsInjWeekRequest => message.type === 'inj-week')
  // 모으기마다 실제로 물은 것(진짜 모으기를 돌리되 묻기를 감싸 적는다). 보고 카드(InjWeekSection)도 같은 Worker에 묻기 때문에 Worker 메시지로는 나눌 수 없다
  function realCollectLogged() {
    const asked: { months: readonly string[]; group: string }[][] = []
    vi.mocked(collectInjPages).mockImplementation((ask: InjWeekAskFn, group, pick, alive) => {
      const mine: { months: readonly string[]; group: string }[] = []
      asked.push(mine)
      return realCollect(
        (request) => {
          mine.push(request)
          return ask(request)
        },
        group,
        pick,
        alive,
      )
    })
    return asked
  }
  const lastCard = (): InjWeekCardInput | undefined => vi.mocked(StatsSections).mock.calls.at(-1)![0].injWeek as InjWeekCardInput | undefined
  // 오류 카드(숨은 탭 패널 안도 센다)
  const alerts = () => [...document.querySelectorAll('[role="alert"]')]

  async function loaded(worker: () => ReturnType<typeof fakeWorker> = () => fakeWorker()) {
    const port = fakeChrome()
    const fake = worker()
    draw()
    sayHello(port)
    await sectionsShown()
    pressLoad(port)
    await loadIsFree()
    return { port, fake }
  }

  beforeEach(() => {
    vi.mocked(listStatsRxGroups).mockResolvedValue([SAVED_GROUP, INJ_GROUP])
  })

  afterEach(() => {
    clinicOverride.view = null
  })

  describe('불러올 때 저절로 저장 (AC-8203.1 ~ AC-8203.3)', () => {
    it('AC-8203.1: keepAt 조각을 저장하면 기본 주사 묶음으로 Worker에 달 목록 없이 한 번, 그다음 가장 새 달부터 한 달씩 물어 모은 장을 saveRowsOf 모양으로 저장한다(덜 불러온 이번 달도)', async () => {
      const asked = realCollectLogged()
      const { fake } = await loaded(() => savingWorker(answerAll))
      // 묶음 목록에 처방 든 묶음이 둘이라 다른 묶음(SAVED_GROUP)도 그 뒤에 모은다(tab-save-all AC-2701.1). 여기서는 저장 묶음 차례(첫 모으기·첫 저장)를 본다
      await waitFor(() => expect(saveInjWeeks).toHaveBeenCalledTimes(2))
      expect(collectInjPages).toHaveBeenCalledTimes(2)
      expect(vi.mocked(collectInjPages).mock.calls[0]!.slice(1, 3)).toEqual([KEY, { newest: 13 }])
      expect(asked).toHaveLength(2)
      expect(asked[0]).toEqual([
        { months: [], group: KEY },
        { months: ['2026-11'], group: KEY },
        { months: ['2026-10'], group: KEY },
        { months: ['2026-09'], group: KEY },
      ])
      // 묻기는 이 화면의 Worker(useStatsWorker.injWeek)로 간다
      for (const request of asked[0]!) expect(injSent(fake.sent)).toContainEqual({ type: 'inj-week', streamId: expect.any(String), months: [...request.months], group: KEY })
      expect(vi.mocked(saveInjWeeks).mock.calls[0]).toEqual([
        [
          { month: '2026-11', grp: KEY, loaded_to: '2026-11-12', page: { v: 1, group: INJ_GROUP.name, ...NOV } },
          { month: '2026-10', grp: KEY, loaded_to: '2026-10-31', page: { v: 1, group: INJ_GROUP.name, ...OCT } },
          { month: '2026-09', grp: KEY, loaded_to: '2026-09-30', page: { v: 1, group: INJ_GROUP.name, ...SEP } },
        ],
      ])
      expect(alerts()).toEqual([])
    })

    it('AC-8203.1: 모으기를 기다리지 않는다 — 장을 다 모으지 못해도 불러오기 일이 끝나고(단추가 풀림) 매출 읽기도 그대로 한다', async () => {
      vi.mocked(collectInjPages).mockReturnValue(new Promise(() => undefined))
      const { port } = await loaded()
      expect(collectInjPages).toHaveBeenCalledTimes(1)
      await waitFor(() => expect(port.sent.some((message) => message.cmd === 'revenue.days')).toBe(true))
      expect(saveInjWeeks).not.toHaveBeenCalled()
      expect(alerts()).toEqual([])
    })

    it('AC-8203.1: 나눠 읽기면 keepAt 조각을 저장한 뒤 한 번만 모은다(다른 조각은 모으지 않는다)', async () => {
      vi.mocked(listStatsRxGroups).mockResolvedValue([INJ_GROUP]) // 묶음 하나 — 모으기 한 번 = collectInjPages 한 번
      const port = fakeChrome()
      fakeWorker()
      draw()
      sayHello(port)
      await sectionsShown()
      const plan = planLoad(TODAY, R30, 'all')
      expect(plan.parts.length).toBeGreaterThan(1)
      pressSpan('전체 기간')
      for (let k = 1; k <= plan.parts.length; k++) {
        await waitFor(() => expect(port.sent.filter((message) => message.cmd === 'stats.rows')).toHaveLength(k))
        finishStream(port)
      }
      await loadIsFree()
      await flush()
      expect(collectInjPages).toHaveBeenCalledTimes(1)
    })

    it('AC-8203.2: 처방이 든 묶음이 없으면(기본 주사 묶음 없음) 모으지 않고 저장하지 않는다', async () => {
      vi.mocked(listStatsRxGroups).mockResolvedValue([])
      const { fake } = await loaded(() => savingWorker(answerAll))
      await flush()
      expect(collectInjPages).not.toHaveBeenCalled()
      expect(injSent(fake.sent)).toEqual([])
      expect(saveInjWeeks).not.toHaveBeenCalled()
    })

    it.each(['none', 'old-helper', 'no-group'] as const)('AC-8203.2: Worker 답이 %s이면 저장하지 않고 화면도 그대로다', async (kind) => {
      vi.mocked(listStatsRxGroups).mockResolvedValue([INJ_GROUP]) // 묶음 하나(여럿일 때 묶음마다는 AC-2701.x)
      const asked = realCollectLogged()
      await loaded(() => savingWorker(() => ({ kind })))
      await waitFor(() => expect(asked).toHaveLength(1))
      await waitFor(() => expect(asked[0]).toEqual([{ months: [], group: KEY }]))
      await flush()
      expect(saveInjWeeks).not.toHaveBeenCalled()
      expect(alerts()).toEqual([])
    })

    it('AC-8203.2: keepAt 조각이 확인 필요(incomplete)면 모으지 않는다', async () => {
      await loaded(() => fakeWorker(INCOMPLETE))
      await screen.findByText('일부 기록을 확인하지 못해 저장하지 않았어요')
      await flush()
      expect(collectInjPages).not.toHaveBeenCalled()
      expect(saveInjWeeks).not.toHaveBeenCalled()
    })

    it('AC-8203.2: keepAt 조각 저장이 실패하면 모으지 않는다', async () => {
      vi.mocked(saveStats).mockRejectedValueOnce(new Error('가짜 실패'))
      await loaded()
      await screen.findByRole('button', { name: '다시 저장' })
      await flush()
      expect(collectInjPages).not.toHaveBeenCalled()
      expect(saveInjWeeks).not.toHaveBeenCalled()
    })

    it('AC-8203.2: 저장(saveInjWeeks)이 실패해도 조용히 버리고 오류 카드·안내가 없다', async () => {
      vi.mocked(listStatsRxGroups).mockResolvedValue([INJ_GROUP]) // 묶음 하나(여럿일 때 다음 묶음은 AC-2701.2)
      vi.mocked(collectInjPages).mockResolvedValue([OCT])
      vi.mocked(saveInjWeeks).mockRejectedValue(Object.assign(new Error('가짜 실패'), { code: 'E-STATS-SAVE-FAILED' }))
      await loaded()
      await waitFor(() => expect(saveInjWeeks).toHaveBeenCalledTimes(1))
      await flush()
      expect(alerts()).toEqual([])
      expect(screen.queryByRole('button', { name: '다시 저장' })).toBeNull()
      expect(pageText()).not.toContain('E-STATS-SAVE-FAILED')
    })

    // 보고 카드도 같은 Worker에 묻기 때문에 Worker 실패는 카드 자기 오류 카드(inj-week 그대로)가 된다. 여기서는 모으기의 묻기만 실패시킨다
    it('AC-8203.2: 모으기의 Worker 묻기가 실패해도(모으기가 거절) 조용히 버리고 저장하지 않으며 오류 카드가 없다', async () => {
      vi.mocked(listStatsRxGroups).mockResolvedValue([INJ_GROUP]) // 묶음 하나(여럿일 때 다음 묶음은 AC-2701.2)
      vi.mocked(collectInjPages).mockImplementation((_ask, group, pick, alive) =>
        realCollect(async () => Promise.reject(Object.assign(new Error('가짜 실패'), { code: 'E-ANALYZE-FAILED' })), group, pick, alive),
      )
      await loaded()
      await waitFor(() => expect(collectInjPages).toHaveBeenCalledTimes(1))
      await flush()
      expect(saveInjWeeks).not.toHaveBeenCalled()
      expect(alerts()).toEqual([])
      expect(pageText()).not.toContain('E-ANALYZE-FAILED')
    })

    it('AC-8203.3: 새 불러오기의 keepAt 조각을 Worker에 보내기 전에 앞 모으기의 alive가 거짓이 되고, 앞 모으기가 늦게 준 장은 저장하지 않는다', async () => {
      vi.mocked(listStatsRxGroups).mockResolvedValue([INJ_GROUP]) // 묶음 하나 — 모으기마다 collectInjPages 한 번(여럿일 때 남은 묶음은 AC-2701.3)
      const first = deferred<InjWeekPage[]>()
      vi.mocked(collectInjPages).mockReturnValueOnce(first.promise)
      const { port, fake } = await loaded()
      expect(collectInjPages).toHaveBeenCalledTimes(1)
      const alive = vi.mocked(collectInjPages).mock.calls[0]![3]!
      expect(alive()).toBe(true)
      // 다음 불러오기의 load 메시지가 Worker에 갈 때 앞 모으기의 alive를 본다
      const atLoad: boolean[] = []
      const base = fake.worker.postMessage.getMockImplementation()!
      fake.worker.postMessage.mockImplementation((message: StatsWorkerRequest) => {
        if (message.type === 'load') atLoad.push(alive())
        base(message)
      })
      pressLoad(port)
      await loadIsFree()
      expect(atLoad).toEqual([false])
      expect(collectInjPages).toHaveBeenCalledTimes(2)
      expect(vi.mocked(collectInjPages).mock.calls[1]![3]!()).toBe(true)
      await act(async () => first.resolve([OCT]))
      await flush()
      expect(saveInjWeeks).not.toHaveBeenCalled()
    })

    it('AC-8203.3: (진짜 모으기) 앞 모으기가 답을 기다리는 동안 다시 불러오면 앞 모으기는 그 답을 쓰지 않고 더 묻지 않으며, 새 모으기만 저장한다', async () => {
      vi.mocked(listStatsRxGroups).mockResolvedValue([INJ_GROUP]) // 묶음 하나 — 모으기마다 asked 한 칸(여럿일 때 남은 묶음은 AC-2701.3)
      const asked = realCollectLogged()
      const port = fakeChrome()
      const fake = savingWorker(answerAll)
      draw()
      sayHello(port)
      await sectionsShown()
      fake.hold()
      pressLoad(port)
      await loadIsFree()
      await waitFor(() => expect(asked[0]).toEqual([{ months: [], group: KEY }]))
      pressLoad(port)
      await loadIsFree()
      await waitFor(() => expect(asked).toHaveLength(2))
      await fake.release()
      await waitFor(() => expect(saveInjWeeks).toHaveBeenCalledTimes(1))
      await flush()
      expect(asked[0]).toEqual([{ months: [], group: KEY }])
      expect(asked[1]!.map((request) => request.months)).toEqual([[], ['2026-11'], ['2026-10'], ['2026-09']])
      expect(saveInjWeeks).toHaveBeenCalledTimes(1)
      expect(vi.mocked(saveInjWeeks).mock.calls[0]![0].map((row) => row.month)).toEqual(['2026-11', '2026-10', '2026-09'])
    })
  })

  // 저장 묶음 병원마다 고르기(inj-group AC-8303.1, design.md §4): 모으기 맨 앞에서 고른 묶음을 읽고 그 저장 묶음으로 센다
  describe('고른 묶음으로 저장 (inj-group AC-8303.1)', () => {
    const PICKED_KEY = groupKey(SAVED_GROUP.codes) // 고른 묶음 = SAVED_GROUP(이름에 '주사' 없음, 빼는 처방·조건 없음)
    const rowsOf = (key: string, name: string) => [{ month: '2026-10', grp: key, loaded_to: '2026-10-31', page: { v: 1, group: name, ...OCT } }]

    it('AC-8303.1: 모으기를 시작하면 고른 묶음을 인자 없이 한 번 읽고 saveInjGroup(묶음 목록, 고른 묶음)으로 센다 — 고른 묶음 열쇠로 모아 그 이름으로 저장한다', async () => {
      vi.mocked(readInjGroupChoice).mockResolvedValue(SAVED_GROUP.id)
      vi.mocked(collectInjPages).mockResolvedValue([OCT])
      await loaded()
      // 다른 묶음(INJ_GROUP)도 그 뒤에 저장한다(tab-save-all AC-2701.1). 여기서는 첫 모으기·첫 저장 = 저장 묶음을 본다
      await waitFor(() => expect(saveInjWeeks).toHaveBeenCalledTimes(2))
      expect(readInjGroupChoice).toHaveBeenCalledTimes(1)
      expect(readInjGroupChoice).toHaveBeenCalledWith()
      expect(vi.mocked(collectInjPages).mock.calls[0]!.slice(1, 3)).toEqual([PICKED_KEY, { newest: 13 }])
      expect(vi.mocked(saveInjWeeks).mock.calls[0]).toEqual([rowsOf(PICKED_KEY, SAVED_GROUP.name)])
      expect(alerts()).toEqual([])
    })

    it('AC-8303.1: 고른 묶음을 다 읽기 전에는 모으지 않는다(읽기가 먼저)', async () => {
      let answer!: (id: string | null) => void
      vi.mocked(readInjGroupChoice).mockReturnValue(new Promise((done) => (answer = done)))
      await loaded()
      await waitFor(() => expect(readInjGroupChoice).toHaveBeenCalledTimes(1))
      await flush()
      expect(collectInjPages).not.toHaveBeenCalled()
      await act(async () => answer(null))
      await waitFor(() => expect(collectInjPages).toHaveBeenCalledTimes(2)) // 저장 묶음 → 다른 묶음(AC-2701.1)
      expect(vi.mocked(collectInjPages).mock.calls[0]![1]).toBe(KEY)
    })

    it('AC-8303.1: 고른 묶음 읽기가 실패하면 이번에는 모으지도 저장하지도 않고 조용하다(오류 카드·번호 없음)', async () => {
      vi.mocked(readInjGroupChoice).mockRejectedValue(Object.assign(new Error('가짜 실패'), { code: 'E-STATS-READ-FAILED' }))
      vi.mocked(collectInjPages).mockResolvedValue([OCT])
      const { port } = await loaded()
      await waitFor(() => expect(readInjGroupChoice).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(port.sent.some((message) => message.cmd === 'revenue.days')).toBe(true))
      await flush()
      expect(collectInjPages).not.toHaveBeenCalled()
      expect(saveInjWeeks).not.toHaveBeenCalled()
      expect(alerts()).toEqual([])
      expect(pageText()).not.toContain('E-STATS-READ-FAILED')
    })

    it('AC-8303.1: 고른 묶음이 목록에 없으면(지워짐) 기본 규칙 묶음(이름에 주사)으로 센다', async () => {
      vi.mocked(readInjGroupChoice).mockResolvedValue('99999999-9999-4999-8999-999999999999')
      vi.mocked(collectInjPages).mockResolvedValue([OCT])
      await loaded()
      await waitFor(() => expect(saveInjWeeks).toHaveBeenCalledTimes(2)) // 저장 묶음 → 다른 묶음(AC-2701.1), 첫 것을 본다
      expect(vi.mocked(collectInjPages).mock.calls[0]![1]).toBe(KEY)
      expect(vi.mocked(saveInjWeeks).mock.calls[0]).toEqual([rowsOf(KEY, INJ_GROUP.name)])
    })

    it('AC-8303.1: 고른 묶음이 있어도 처방이 든 묶음이 없으면(저장 묶음 없음) 모으지 않고 저장하지 않는다', async () => {
      vi.mocked(listStatsRxGroups).mockResolvedValue([])
      vi.mocked(readInjGroupChoice).mockResolvedValue(SAVED_GROUP.id)
      await loaded()
      await waitFor(() => expect(readInjGroupChoice).toHaveBeenCalledTimes(1))
      await flush()
      expect(collectInjPages).not.toHaveBeenCalled()
      expect(saveInjWeeks).not.toHaveBeenCalled()
    })
  })

  // 통계 탭 불러오기 모으기 — 처방 든 묶음 모두(tab-save-all REQ-2701, design.md §1). 저장 묶음 → otherInjGroups(목록 차례)를 하나씩, 묶음마다 가장 새 13달.
  // treat-week AC-1908.3(저장 묶음 하나만)을 바꾼다 — 그 시험은 아래 AC-2701.1 세 묶음 시험으로 고쳐 썼다
  describe('처방 든 묶음 모두 모으기 (tab-save-all AC-2701.1 ~ AC-2701.4)', () => {
    const PKEY = groupKey(SAVED_GROUP.codes)
    const BLOCK_GROUP: RxGroup = { id: 'g2', name: '가짜 블록 묶음', codes: ['B100'], sortOrder: 2 }
    const BKEY = groupKey(BLOCK_GROUP.codes)
    const EMPTY_GROUP: RxGroup = { id: 'g3', name: '가짜 빈 묶음', codes: [], sortOrder: 3 }
    const SAME_AS_INJ: RxGroup = { id: 'g4', name: '가짜 겹친 묶음', codes: ['J100'], sortOrder: 4 } // 열쇠 = KEY(저장 묶음과 같음)
    const SAME_AS_SAVED: RxGroup = { id: 'g5', name: '가짜 겹친 둘째 묶음', codes: ['A100'], sortOrder: 5 } // 열쇠 = PKEY(SAVED_GROUP과 같음)
    const rowsOf = (key: string, name: string) => [{ month: '2026-10', grp: key, loaded_to: '2026-10-31', page: { v: 1, group: name, ...OCT } }]
    const collectedKeys = () => vi.mocked(collectInjPages).mock.calls.map((call) => call[1])
    const failure = (code: string) => Object.assign(new Error('가짜 실패'), { code })

    it('AC-2701.1: 처방 든 묶음이 셋이면 고른 묶음을 인자 없이 한 번 읽고 저장 묶음 → 다른 묶음(목록 차례)마다 그 열쇠로 가장 새 13달을 이 화면 Worker에 물어 모아 그 묶음 이름으로 한 번씩 저장한다', async () => {
      vi.mocked(listStatsRxGroups).mockResolvedValue([SAVED_GROUP, INJ_GROUP, BLOCK_GROUP])
      const asked = realCollectLogged()
      const { fake } = await loaded(() => savingWorker(answerAll))
      await waitFor(() => expect(saveInjWeeks).toHaveBeenCalledTimes(3))
      await flush()
      expect(readInjGroupChoice).toHaveBeenCalledTimes(1)
      expect(readInjGroupChoice).toHaveBeenCalledWith()
      expect(collectInjPages).toHaveBeenCalledTimes(3)
      expect(vi.mocked(collectInjPages).mock.calls.map((call) => call.slice(1, 3))).toEqual([
        [KEY, { newest: 13 }],
        [PKEY, { newest: 13 }],
        [BKEY, { newest: 13 }],
      ])
      // 묶음마다 달 목록 없이 한 번, 그다음 가장 새 달부터 한 달씩 — 모두 그 묶음 열쇠로, 이 화면 Worker에
      const months = [[], ['2026-11'], ['2026-10'], ['2026-09']]
      expect(asked).toEqual([KEY, PKEY, BKEY].map((group) => months.map((m) => ({ months: m, group }))))
      for (const request of asked.flat()) expect(injSent(fake.sent)).toContainEqual({ type: 'inj-week', streamId: expect.any(String), months: [...request.months], group: request.group })
      expect(saveInjWeeks).toHaveBeenCalledTimes(3)
      expect(vi.mocked(saveInjWeeks).mock.calls.map(([rows]) => rows.map((row) => [row.month, row.grp, row.page.group]))).toEqual(
        (
          [
            [KEY, INJ_GROUP.name],
            [PKEY, SAVED_GROUP.name],
            [BKEY, BLOCK_GROUP.name],
          ] as const
        ).map(([key, name]) => ['2026-11', '2026-10', '2026-09'].map((month) => [month, key, name])),
      )
      expect(alerts()).toEqual([])
    })

    it('AC-2701.1: 고른 묶음이 있으면 그 묶음이 맨 앞이고 다른 묶음은 목록 차례다', async () => {
      vi.mocked(listStatsRxGroups).mockResolvedValue([SAVED_GROUP, INJ_GROUP, BLOCK_GROUP])
      vi.mocked(readInjGroupChoice).mockResolvedValue(BLOCK_GROUP.id)
      vi.mocked(collectInjPages).mockResolvedValue([OCT])
      await loaded()
      await waitFor(() => expect(saveInjWeeks).toHaveBeenCalledTimes(3))
      await flush()
      expect(readInjGroupChoice).toHaveBeenCalledTimes(1)
      expect(collectedKeys()).toEqual([BKEY, PKEY, KEY])
      expect(vi.mocked(saveInjWeeks).mock.calls).toEqual([[rowsOf(BKEY, BLOCK_GROUP.name)], [rowsOf(PKEY, SAVED_GROUP.name)], [rowsOf(KEY, INJ_GROUP.name)]])
    })

    it('AC-2701.1: 묶음은 하나씩 — 앞 묶음의 저장이 끝나기 전에는 다음 묶음을 모으지 않는다', async () => {
      const pages = deferred<InjWeekPage[]>()
      const saving = deferred<{ saved: number }>()
      vi.mocked(collectInjPages).mockReturnValueOnce(pages.promise).mockResolvedValue([OCT])
      vi.mocked(saveInjWeeks).mockReturnValueOnce(saving.promise)
      await loaded()
      expect(collectedKeys()).toEqual([KEY])
      await act(async () => pages.resolve([OCT]))
      await waitFor(() => expect(saveInjWeeks).toHaveBeenCalledTimes(1))
      await flush()
      expect(collectedKeys()).toEqual([KEY])
      await act(async () => saving.resolve({ saved: 1 }))
      await waitFor(() => expect(saveInjWeeks).toHaveBeenCalledTimes(2))
      expect(collectedKeys()).toEqual([KEY, PKEY])
      expect(vi.mocked(saveInjWeeks).mock.calls).toEqual([[rowsOf(KEY, INJ_GROUP.name)], [rowsOf(PKEY, SAVED_GROUP.name)]])
    })

    it('AC-2701.1: 처방이 빈 묶음과 열쇠가 앞 묶음과 같은 묶음은 모으지도 저장하지도 않는다', async () => {
      vi.mocked(listStatsRxGroups).mockResolvedValue([EMPTY_GROUP, SAVED_GROUP, SAME_AS_INJ, INJ_GROUP, SAME_AS_SAVED])
      vi.mocked(collectInjPages).mockResolvedValue([OCT])
      await loaded()
      await waitFor(() => expect(saveInjWeeks).toHaveBeenCalledTimes(2))
      await flush()
      expect(collectedKeys()).toEqual([KEY, PKEY])
      expect(vi.mocked(saveInjWeeks).mock.calls).toEqual([[rowsOf(KEY, INJ_GROUP.name)], [rowsOf(PKEY, SAVED_GROUP.name)]])
    })

    it('AC-2701.1: 모은 장이 없는 묶음은 저장하지 않고 다음 묶음으로 간다', async () => {
      vi.mocked(collectInjPages).mockResolvedValueOnce([]).mockResolvedValue([OCT])
      await loaded()
      await waitFor(() => expect(saveInjWeeks).toHaveBeenCalledTimes(1))
      await flush()
      expect(collectedKeys()).toEqual([KEY, PKEY])
      expect(vi.mocked(saveInjWeeks).mock.calls).toEqual([[rowsOf(PKEY, SAVED_GROUP.name)]])
    })

    it('AC-2701.2: 앞 묶음의 Worker 묻기가 실패해도 그 묶음만 건너뛰고 다음 묶음을 저장하며, 오류 카드·번호가 없다', async () => {
      vi.mocked(collectInjPages)
        .mockImplementationOnce((_ask, group, pick, alive) => realCollect(async () => Promise.reject(failure('E-ANALYZE-FAILED')), group, pick, alive))
        .mockResolvedValue([OCT])
      await loaded()
      await waitFor(() => expect(saveInjWeeks).toHaveBeenCalledTimes(1))
      await flush()
      expect(collectedKeys()).toEqual([KEY, PKEY])
      expect(vi.mocked(saveInjWeeks).mock.calls).toEqual([[rowsOf(PKEY, SAVED_GROUP.name)]])
      expect(alerts()).toEqual([])
      expect(pageText()).not.toContain('E-ANALYZE-FAILED')
    })

    it('AC-2701.2: 앞 묶음의 저장이 실패해도 다음 묶음을 모아 저장하며, 오류 카드·[다시 저장]·번호가 없다', async () => {
      vi.mocked(collectInjPages).mockResolvedValue([OCT])
      vi.mocked(saveInjWeeks).mockRejectedValueOnce(failure('E-STATS-SAVE-FAILED'))
      await loaded()
      await waitFor(() => expect(saveInjWeeks).toHaveBeenCalledTimes(2))
      await flush()
      expect(collectedKeys()).toEqual([KEY, PKEY])
      expect(vi.mocked(saveInjWeeks).mock.calls).toEqual([[rowsOf(KEY, INJ_GROUP.name)], [rowsOf(PKEY, SAVED_GROUP.name)]])
      expect(alerts()).toEqual([])
      expect(screen.queryByRole('button', { name: '다시 저장' })).toBeNull()
      expect(pageText()).not.toContain('E-STATS-SAVE-FAILED')
    })

    it('AC-2701.3: 앞 묶음을 모으는 동안 화면이 내려가면(다른 탭으로 옮김) alive가 거짓이 되고 남은 묶음은 묻지도 저장하지도 않는다(끈 Worker를 다시 만들지 않음)', async () => {
      const first = deferred<InjWeekPage[]>()
      vi.mocked(collectInjPages).mockReturnValueOnce(first.promise)
      await loaded()
      expect(collectInjPages).toHaveBeenCalledTimes(1)
      const alive = vi.mocked(collectInjPages).mock.calls[0]![3]!
      expect(alive()).toBe(true)
      cleanup()
      expect(alive()).toBe(false)
      await act(async () => first.resolve([OCT]))
      await flush()
      expect(collectInjPages).toHaveBeenCalledTimes(1)
      expect(saveInjWeeks).not.toHaveBeenCalled()
    })

    it('AC-2701.3: 앞 묶음을 모으는 동안 새 불러오기면 앞 모으기는 늦게 받은 장을 저장하지 않고 남은 묶음도 묻지 않는다(새 모으기만 묶음 모두)', async () => {
      const first = deferred<InjWeekPage[]>()
      vi.mocked(collectInjPages).mockReturnValueOnce(first.promise).mockResolvedValue([])
      const { port } = await loaded()
      expect(collectedKeys()).toEqual([KEY])
      const oldAlive = vi.mocked(collectInjPages).mock.calls[0]![3]!
      pressLoad(port)
      await loadIsFree()
      expect(oldAlive()).toBe(false)
      await act(async () => first.resolve([OCT]))
      await flush()
      const calls = vi.mocked(collectInjPages).mock.calls
      // 앞 모으기(alive 거짓)는 저장 묶음 하나만 물었고, 새 모으기(alive 참)는 묶음 모두
      expect(calls.filter((call) => !call[3]!()).map((call) => call[1])).toEqual([KEY])
      expect(calls.filter((call) => call[3]!()).map((call) => call[1])).toEqual([KEY, PKEY])
      expect(saveInjWeeks).not.toHaveBeenCalled()
    })

    it('AC-2701.3: 앞 묶음을 저장하는 동안 새 불러오기면 저장이 끝난 뒤 앞 모으기는 다음 묶음을 묻지도 저장하지도 않는다', async () => {
      const saving = deferred<{ saved: number }>()
      vi.mocked(collectInjPages).mockResolvedValueOnce([OCT]).mockResolvedValue([])
      vi.mocked(saveInjWeeks).mockReturnValueOnce(saving.promise)
      const { port } = await loaded()
      await waitFor(() => expect(saveInjWeeks).toHaveBeenCalledTimes(1))
      const oldAlive = vi.mocked(collectInjPages).mock.calls[0]![3]!
      pressLoad(port)
      await loadIsFree()
      expect(oldAlive()).toBe(false)
      await act(async () => saving.resolve({ saved: 1 }))
      await flush()
      const calls = vi.mocked(collectInjPages).mock.calls
      expect(calls.filter((call) => !call[3]!()).map((call) => call[1])).toEqual([KEY])
      expect(calls.filter((call) => call[3]!()).map((call) => call[1])).toEqual([KEY, PKEY])
      expect(vi.mocked(saveInjWeeks).mock.calls).toEqual([[rowsOf(KEY, INJ_GROUP.name)]])
    })

    it('AC-2701.4: 처방 든 묶음이 없으면(빈 묶음만) 아무 묶음도 모으지 않고 저장하지 않는다', async () => {
      vi.mocked(listStatsRxGroups).mockResolvedValue([EMPTY_GROUP])
      vi.mocked(collectInjPages).mockResolvedValue([OCT])
      await loaded()
      await waitFor(() => expect(readInjGroupChoice).toHaveBeenCalledTimes(1))
      await flush()
      expect(collectInjPages).not.toHaveBeenCalled()
      expect(saveInjWeeks).not.toHaveBeenCalled()
      expect(alerts()).toEqual([])
    })

    it('AC-2701.4: 고른 묶음 읽기가 실패하면 묶음이 여럿이어도 아무 묶음도 모으지 않고 저장하지 않으며 조용하다', async () => {
      vi.mocked(listStatsRxGroups).mockResolvedValue([SAVED_GROUP, INJ_GROUP, BLOCK_GROUP])
      vi.mocked(readInjGroupChoice).mockRejectedValue(failure('E-STATS-READ-FAILED'))
      vi.mocked(collectInjPages).mockResolvedValue([OCT])
      const { port } = await loaded()
      await waitFor(() => expect(readInjGroupChoice).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(port.sent.some((message) => message.cmd === 'revenue.days')).toBe(true))
      await flush()
      expect(collectInjPages).not.toHaveBeenCalled()
      expect(saveInjWeeks).not.toHaveBeenCalled()
      expect(alerts()).toEqual([])
      expect(pageText()).not.toContain('E-STATS-READ-FAILED')
    })
  })

  // 저장본 카드의 처음 묶음(treat-week AC-1908.2): 그 병원 화면도 저장본 · 고른 묶음 · 처방 묶음을 다 읽은 뒤 chosen을 함께 넘긴다
  describe('그 병원 저장본 카드의 처음 묶음 (treat-week AC-1908.2)', () => {
    beforeEach(() => {
      vi.mocked(saveInjGroupChoice).mockReset()
    })

    it('AC-1908.2: 그 병원 [보고] 탭은 저장본을 읽은 뒤 고른 묶음을 인자 없이 한 번 읽고, 다 읽을 때까지 카드 입력이 없으며, 다 읽으면 saved = { who, state, chosen }을 넘긴다(고르기 저장 없음)', async () => {
      clinicOverride.view = BIT_VIEW
      vi.mocked(readInjWeeks).mockResolvedValue([SAVED_ROW])
      const answer = deferred<string | null>()
      vi.mocked(readInjGroupChoice).mockReturnValue(answer.promise)
      draw()
      await sectionsShown()
      await flush()
      expect(readInjGroupChoice).not.toHaveBeenCalled()
      showTab('보고')
      await waitFor(() => expect(readInjGroupChoice).toHaveBeenCalledTimes(1))
      expect(readInjGroupChoice).toHaveBeenCalledWith()
      await flush()
      expect(lastCard()).toBeUndefined()
      await act(async () => answer.resolve(INJ_GROUP.id))
      await waitFor(() => expect(lastCard()?.saved).toBeDefined())
      expect(lastCard()).toEqual({ ask: expect.any(Function), loads: 0, loadedOn: '', saved: { who: 'clinic', state: { kind: 'ready', rows: [SAVED_ROW] }, chosen: INJ_GROUP.id } })
      await flush()
      expect(readInjGroupChoice).toHaveBeenCalledTimes(1)
      expect(saveInjGroupChoice).not.toHaveBeenCalled()
      expect(saveInjWeeks).not.toHaveBeenCalled()
    })

    it('AC-1908.2: 그 병원 처방 묶음을 읽는 동안은 저장본·고른 묶음을 다 읽었어도 카드 입력이 없다', async () => {
      clinicOverride.view = BIT_VIEW
      vi.mocked(readInjWeeks).mockResolvedValue([SAVED_ROW])
      const groupsAnswer = deferred<RxGroup[]>()
      vi.mocked(listStatsRxGroups).mockReturnValue(groupsAnswer.promise)
      draw()
      await waitFor(() => expect(screen.queryAllByRole('tabpanel').some((el) => el.id.startsWith('stats-panel-'))).toBe(true))
      showTab('보고')
      await waitFor(() => expect(readInjWeeks).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(readInjGroupChoice).toHaveBeenCalledTimes(1))
      await flush()
      expect(lastCard()).toBeUndefined()
      await act(async () => groupsAnswer.resolve([SAVED_GROUP, INJ_GROUP]))
      await waitFor(() => expect(lastCard()?.saved).toEqual({ who: 'clinic', state: { kind: 'ready', rows: [SAVED_ROW] }, chosen: null }))
    })

    it('AC-1908.2: 고른 묶음 읽기가 실패해도 chosen null로 카드 입력을 넘기고 오류 카드가 없다', async () => {
      clinicOverride.view = BIT_VIEW
      vi.mocked(readInjWeeks).mockResolvedValue([SAVED_ROW])
      vi.mocked(readInjGroupChoice).mockRejectedValue(Object.assign(new Error('가짜 실패'), { code: 'E-STATS-READ-FAILED' }))
      draw()
      await sectionsShown()
      showTab('보고')
      await waitFor(() => expect(lastCard()?.saved).toEqual({ who: 'clinic', state: { kind: 'ready', rows: [SAVED_ROW] }, chosen: null }))
      expect(readInjGroupChoice).toHaveBeenCalledTimes(1)
    })
  })

  describe('비트 없는 탭의 저장본 읽기 (AC-8205.1)', () => {
    it('AC-8205.1: 불러오기 전 [보고] 탭을 열면 저장본을 한 번 읽고, 읽는 동안은 카드 입력이 없으며, 다 읽으면 그 병원 저장본 카드 입력이다', async () => {
      clinicOverride.view = BIT_VIEW
      const answer = deferred<InjWeekSaved[]>()
      vi.mocked(readInjWeeks).mockReturnValue(answer.promise)
      draw()
      await sectionsShown()
      await flush()
      // [보고] 탭이 아니면 읽지 않는다
      expect(readInjWeeks).not.toHaveBeenCalled()
      expect(lastCard()).toBeUndefined()
      showTab('보고')
      await waitFor(() => expect(readInjWeeks).toHaveBeenCalledTimes(1))
      expect(lastCard()).toBeUndefined()
      await act(async () => answer.resolve([SAVED_ROW]))
      await waitFor(() => expect(lastCard()?.saved).toBeDefined())
      expect(lastCard()).toEqual({ ask: expect.any(Function), loads: 0, loadedOn: '', saved: { who: 'clinic', state: { kind: 'ready', rows: [SAVED_ROW] }, chosen: null } })
      await flush()
      expect(readInjWeeks).toHaveBeenCalledTimes(1)
      expect(readInjWeeks).toHaveBeenCalledWith()
    })

    it('AC-8205.1: 저장본이 하나도 없어도 저장본 카드 입력이다(빈 rows)', async () => {
      clinicOverride.view = BIT_VIEW
      draw()
      await sectionsShown()
      showTab('보고')
      await waitFor(() => expect(lastCard()).toEqual({ ask: expect.any(Function), loads: 0, loadedOn: '', saved: { who: 'clinic', state: { kind: 'ready', rows: [] }, chosen: null } }))
    })

    it('AC-8205.1: 저장본 읽기에 실패하면 실패 상태(E-STATS-READ-FAILED)를 넘긴다', async () => {
      clinicOverride.view = BIT_VIEW
      vi.mocked(readInjWeeks).mockRejectedValue(Object.assign(new Error('가짜 실패'), { code: 'E-STATS-READ-FAILED' }))
      draw()
      await sectionsShown()
      showTab('보고')
      await waitFor(() => expect(lastCard()?.saved).toEqual({ who: 'clinic', state: { kind: 'failed', code: 'E-STATS-READ-FAILED' }, chosen: null }))
    })

    it('AC-8205.1: 병원 정보를 읽는 중이면 [보고] 탭이어도 읽지 않고, 다 읽으면 그때 한 번 읽는다', async () => {
      clinicOverride.view = { ...BIT_VIEW, state: 'loading' as const }
      const view = draw()
      await sectionsShown()
      showTab('보고')
      await flush()
      expect(readInjWeeks).not.toHaveBeenCalled()
      expect(lastCard()).toBeUndefined()
      clinicOverride.view = BIT_VIEW
      view.rerender(<StatsScreen hospitalName={HOSPITAL} today={TODAY} />)
      await waitFor(() => expect(readInjWeeks).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(lastCard()?.saved?.who).toBe('clinic'))
    })

    it('AC-8205.1: 의사랑 의원이면 [보고] 탭이어도 읽지 않는다', async () => {
      clinicOverride.view = UIS_VIEW
      vi.mocked(readUisPeriods).mockReset()
      vi.mocked(readUisPeriods).mockResolvedValue([])
      vi.mocked(readUisHave).mockReset()
      vi.mocked(readUisHave).mockResolvedValue({ covered: [], worked: [], income: [], rx: [], age: [] })
      draw()
      await sectionsShown()
      showTab('보고')
      await flush()
      expect(readInjWeeks).not.toHaveBeenCalled()
      expect(lastCard()).toBeUndefined()
    })

    it('AC-8205.1: 이 탭에서 비트를 불러오면 살아 있는 카드 입력(불러오기 수 · 불러온 날)이고 저장본은 쓰지 않는다', async () => {
      clinicOverride.view = BIT_VIEW
      const port = fakeChrome()
      fakeWorker()
      draw()
      sayHello(port)
      await sectionsShown()
      showTab('보고')
      await waitFor(() => expect(lastCard()?.saved).toBeDefined())
      expect(readInjWeeks).toHaveBeenCalledTimes(1)
      pressLoad(port)
      await loadIsFree()
      await waitFor(() => expect(lastCard()?.loads).toBe(1))
      const card = lastCard()!
      expect(card).toEqual({ ask: expect.any(Function), loads: 1, loadedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
      expect('saved' in card).toBe(false)
      expect(readInjWeeks).toHaveBeenCalledTimes(1)
    })

    it('AC-8205.1: 병원 정보를 읽지 못했으면(failed) 읽지 않는다 — 지금 시험의 기본(가짜 Supabase)과 같다', async () => {
      draw()
      await sectionsShown()
      showTab('보고')
      await flush()
      expect(readInjWeeks).not.toHaveBeenCalled()
      expect(lastCard()).toBeUndefined()
    })
  })

  // 저장본 길 처방 묶음 읽기 실패(treat-week AC-1908.4, design.md §12 검토 고침): 저장본·고른 묶음을 읽었는데 처방 묶음 읽기가 실패하면
  // '처방 묶음이 없어요'가 아니라 E-STATS-GROUP-READ-FAILED 오류 카드 + [다시 읽기]이고, 다시 읽어 성공하면 그 저장본 카드가 된다.
  // 저장본 읽기 자체가 실패했으면 그 오류가 이기고 다시 읽기가 없다. 관리자 보는 의원·그 병원 둘 다 본다(의원 이름·id는 지어낸 값)
  describe('저장본 길 처방 묶음 읽기 실패 (treat-week AC-1908.4)', () => {
    const VIEWING: Viewing = { hospitalId: '00000000-0000-4000-8000-0000000000d2', name: '가짜다라정형외과의원' }
    const drawAs = (viewing: Viewing | null) =>
      render(
        <ViewingProvider viewing={viewing}>
          <StatsScreen hospitalName={HOSPITAL} today={TODAY} />
        </ViewingProvider>,
      )
    const injSection = () => within(card('stats-report')).queryByRole('heading', { level: 3, name: '주차별 치료 현황' })?.closest('section') ?? null
    const GROUP_FAILED = { kind: 'failed', code: 'E-STATS-GROUP-READ-FAILED' } as const
    const WHO = [
      ['관리자 보는 의원', VIEWING, 'admin'],
      ['그 병원(viewing={null})', null, 'clinic'],
    ] as const

    it.each(WHO)(
      'AC-1908.4: %s — 처방 묶음 읽기가 실패하면 saved = { who, E-STATS-GROUP-READ-FAILED 실패, chosen, retry }이고 카드는 오류 카드 + [다시 읽기]이며 처방 묶음이 없어요 상자가 없다. 누르면 다시 읽고 성공하면 저장본 표다',
      async (_name, viewing, who) => {
        clinicOverride.view = BIT_VIEW
        vi.mocked(readInjWeeks).mockResolvedValue([SAVED_ROW])
        vi.mocked(readInjGroupChoice).mockResolvedValue(INJ_GROUP.id)
        vi.mocked(listStatsRxGroups).mockRejectedValueOnce(new Error('가짜 실패'))
        drawAs(viewing)
        await sectionsShown()
        showTab('보고')
        await waitFor(() => expect(lastCard()?.saved).toBeDefined())
        expect(lastCard()).toEqual({
          ask: expect.any(Function),
          loads: 0,
          loadedOn: '',
          saved: { who, state: GROUP_FAILED, chosen: INJ_GROUP.id, retry: expect.any(Function) },
        })
        const failedPart = injSection()!
        expect(within(failedPart).getByRole('alert').textContent).toContain('오류 번호 E-STATS-GROUP-READ-FAILED')
        expect(within(failedPart).queryByText('처방 묶음이 없어요')).toBeNull()
        expect(within(failedPart).queryByRole('combobox')).toBeNull()
        expect(listStatsRxGroups).toHaveBeenCalledTimes(1)
        fireEvent.click(within(failedPart).getByRole('button', { name: '다시 읽기' }))
        await waitFor(() => expect(lastCard()?.saved?.state).toEqual({ kind: 'ready', rows: [SAVED_ROW] }))
        expect(listStatsRxGroups).toHaveBeenCalledTimes(2)
        expect(lastCard()!.saved).toEqual({ who, state: { kind: 'ready', rows: [SAVED_ROW] }, chosen: INJ_GROUP.id })
        expect('retry' in lastCard()!.saved!).toBe(false)
        await waitFor(() => expect(injSection()!.querySelectorAll('[data-print-inj]').length).toBeGreaterThan(0))
        const readyPart = injSection()!
        expect(within(readyPart).queryByRole('alert')).toBeNull()
        expect(within(readyPart).queryByText('처방 묶음이 없어요')).toBeNull()
        expect((within(readyPart).getByRole('combobox', { name: '치료 묶음' }) as HTMLSelectElement).selectedOptions[0]?.textContent).toBe(INJ_GROUP.name)
        expect(saveInjWeeks).not.toHaveBeenCalled()
      },
    )

    it.each(WHO)('AC-1908.4: %s — 저장본 읽기 자체가 실패했으면 처방 묶음 읽기도 실패해도 그 오류(E-STATS-READ-FAILED)가 이기고 [다시 읽기]가 없다', async (_name, viewing, who) => {
      clinicOverride.view = BIT_VIEW
      vi.mocked(readInjWeeks).mockRejectedValue(Object.assign(new Error('가짜 실패'), { code: 'E-STATS-READ-FAILED' }))
      vi.mocked(listStatsRxGroups).mockRejectedValueOnce(new Error('가짜 실패'))
      drawAs(viewing)
      await sectionsShown()
      showTab('보고')
      await waitFor(() => expect(lastCard()?.saved).toBeDefined())
      expect(listStatsRxGroups).toHaveBeenCalledTimes(1)
      const saved = lastCard()!.saved!
      expect(saved).toEqual({ who, state: { kind: 'failed', code: 'E-STATS-READ-FAILED' }, chosen: null })
      expect('retry' in saved).toBe(false)
      const part = injSection()!
      expect(within(part).getByRole('alert').textContent).toContain('오류 번호 E-STATS-READ-FAILED')
      expect(within(part).queryByRole('button', { name: '다시 읽기' })).toBeNull()
    })
  })
})

// ── 원장님별 1회 신환 환자(rx-once-doctor AC-2306.1·AC-2306.6): 원장님별 탭 원장님별 카드 다음 새 카드. 원장님별 탭이 칸 셋일 때만 있고,
// 고른 처방은 원장님별 탭을 처음 열 때(그 전에는 읽지 않음) · 다시 열 때마다 한 번 읽는다. 이름·숫자는 지어낸 것이다 ──
describe('rx-once-doctor: 원장님별 탭 원장님별 1회 신환 환자 카드 (AC-2306.1·AC-2306.6)', () => {
  const DR_TITLE = '원장님별 1회 신환 환자'
  const SINGLE = '이 기간은 원장님이 한 분이라 나누어 볼 것이 없어요.'
  const answer =
    (view: BitSectionsView) =>
    (message: StatsSectionsRequest): StatsWorkerMessage => ({ type: 'sections-result', streamId: message.streamId, view })
  const doctorsH2s = () => h2sIn(panelOf('doctors'))
  const reads = () => vi.mocked(readRxPicks).mock.calls.length

  it('AC-2306.1·AC-2306.6: 원장님이 두 분 이상이면 원장님별 카드 바로 다음에 새 카드(h2)가 있고, 고른 처방은 원장님별 탭을 처음 열 때 한 번 · 다시 열 때마다 한 번 읽는다', async () => {
    await loadedWithBit(answer(BIT_READY))
    await waitFor(() => expect(doctorsH2s()).toEqual(['원장님별', DR_TITLE]))
    const next = document.getElementById('stats-doctors')!.nextElementSibling!
    expect(next.querySelector('h2')!.textContent).toBe(DR_TITLE)
    await act(async () => {})
    const before = reads()
    showTab('요약')
    expect(reads()).toBe(before)
    showTab('원장님별')
    expect(reads()).toBe(before + 1)
    showTab('원장님별')
    expect(reads()).toBe(before + 1)
    showTab('환자')
    expect(reads()).toBe(before + 2) // 환자 탭을 다시 열면 1회 신환 환자 카드가 한 번 읽는다(rx-month-once AC-4307.5)
    showTab('원장님별')
    expect(reads()).toBe(before + 3)
    await act(async () => {})
  })

  it('AC-2306.1: 원장님이 한 분이면 새 카드가 없고 원장님별 탭을 열어도 고른 처방을 더 읽지 않는다', async () => {
    await loadedWithBit(answer({ ...(BIT_READY as Extract<BitSectionsView, { kind: 'ready' }>), doctors: { kind: 'single' } }))
    await waitFor(() => expect(card('stats-doctors').textContent).toContain(SINGLE))
    await act(async () => {})
    const before = reads()
    showTab('원장님별')
    expect(doctorsH2s()).toEqual(['원장님별'])
    expect(reads()).toBe(before)
  })

  it('AC-2306.1: 비트 답을 기다리는 동안은 새 카드가 없다', async () => {
    await loadedWithBit(() => null)
    expect(doctorsH2s()).toEqual(['원장님별'])
    expect(pageText()).not.toContain(DR_TITLE)
  })

  it('AC-2306.1: 이 기기에서 불러오기 전(빈 자리)이면 새 카드가 없다', async () => {
    await drawReady()
    expect(doctorsH2s()).toEqual(['원장님별'])
    expect(pageText()).not.toContain(DR_TITLE)
  })
})

// ── 내 병원 저장본 보기(stats-board REQ-10006 AC-10006.1 · AC-10006.2 · AC-10006.4, design.md '데이터 흐름' 3): 우리 병원 원장 화면이
// 이 기기에서 비트를 불러올 수 없으면(확장 없음 · 도우미 없음 등) 관리자 보는 중처럼 그 병원 비트 PC가 저장한 통째 저장본(저장소 가짜 readSnapshots)으로
// 비트 칸을 그린다. 연결을 확인하는 중(connecting)에는 아직 모르므로 읽지 않는다. 원장님·처방·동네 이름과 숫자·시각은 모두 지어낸 값이다 ──
describe('stats-board: 내 병원 저장본 보기 — 비트 PC가 아닌 곳 (AC-10006.1 · AC-10006.2 · AC-10006.4)', () => {
  const BIT_VIEW = {
    state: 'ready' as const,
    profile: defaultProfile(),
    saved: true,
    signupName: '',
    signupPhone: null,
    name: '',
    logoDataUrl: null,
    reload: () => undefined,
  }
  const UIS_VIEW = { ...BIT_VIEW, profile: { ...defaultProfile(), emr: 'uisarang' as const } }
  const SIG = 's0123456789abcdef'
  // 저장 시각 2026-11-12T23:52Z = 한국 11월 13일 08:52, 자료 끝 날 = 어제(11월 12일)
  const SAVED_AT = '2026-11-12T23:52:00Z'
  const SPAN = { from: R30.current.from, to: YESTERDAY, prevFrom: R30.previous.from, prevTo: R30.previous.to }
  const SNAP_DOCTORS = {
    kind: 'table' as const,
    rows: [
      { ...BIT_DOCTOR, label: '가짜저장일원장', visits: 36 },
      { ...BIT_DOCTOR, label: '가짜저장이원장', visits: 24 },
    ],
    total: { ...BIT_DOCTOR, label: '합계', visits: 60 },
  }
  const BIT_SNAP_ROW: SavedSnapshotRow = {
    key: 'q30d',
    part: 'bit',
    asOf: YESTERDAY,
    span: SPAN,
    sig: SIG,
    body: { v: 1, mix: { all: BIT_MIX, new: BIT_MIX }, hours: BIT_HOURS, doctors: SNAP_DOCTORS, sunap: null, sunapDoctors: null, period: null, checks: { noChart: 0, duplicate: 0, noFirst: 0 } },
    updatedAt: SAVED_AT,
  }
  const SPLIT_SNAP_ROW: SavedSnapshotRow = {
    key: 'q30d',
    part: 'split',
    asOf: YESTERDAY,
    span: SPAN,
    sig: SIG,
    body: {
      v: 1,
      split: { from: SPAN.from, to: SPAN.to, visits: 60, patients: 30, newPatients: 6, returning: 24, lines: [{ code: 'A100', label: '가짜저장처방', newPatients: 2, returning: 5, total: 7 }], invalidCodes: 0 },
    },
    updatedAt: SAVED_AT,
  }
  const RX_SNAP_ROW: SavedSnapshotRow = {
    key: 'q30d',
    part: 'rx',
    asOf: YESTERDAY,
    span: SPAN,
    sig: SIG,
    body: { v: 1, doctorRx: { kind: 'one' }, lines: { fresh: [{ name: '가짜 만든 줄', codes: ['A100'] }], dose: [] } },
    updatedAt: SAVED_AT,
  }
  const REPORT_SNAP_ROW: SavedSnapshotRow = {
    key: 'all',
    part: 'report',
    asOf: YESTERDAY,
    span: { from: '2026-05-01', to: YESTERDAY, prevFrom: null, prevTo: null },
    sig: SIG,
    body: { v: 1, daily: [numbers(YESTERDAY)], monthly: [numbers('2026-11'), numbers('2026-10')] },
    updatedAt: SAVED_AT,
  }
  const READY_ROWS = [BIT_SNAP_ROW, SPLIT_SNAP_ROW, RX_SNAP_ROW, REPORT_SNAP_ROW]
  const Q30_WANT = { kind: 'key' as const, key: 'q30d' as const, month: null }
  const NOT_HERE = '비트 PC에서 불러오면 보여요'
  // 저장본 상자 글(stats-snapshot AC-4204.4 'none' 글 그대로)
  const NONE_BOX = '아직 저장된 비트 숫자가 없어요그 병원 비트 PC가 웹앱을 처음 여는 날 저장돼요.'
  const lastProps = () => vi.mocked(StatsSections).mock.calls.at(-1)![0]
  const bitStatus = () => statusItem('비트 자료')
  const boxesIn = (id: string) => [...card(id).querySelectorAll('[data-bit-empty]')].map((box) => box.textContent)
  const answerBit = (message: StatsSectionsRequest): StatsWorkerMessage => ({ type: 'sections-result', streamId: message.streamId, view: BIT_READY })

  beforeEach(() => {
    clinicOverride.view = BIT_VIEW
  })
  afterEach(() => {
    clinicOverride.view = null
  })

  it("AC-10006.1: 우리 병원 원장 · 비트 의원 · 이 기기에 확장이 없음 · 이 창에서 안 불러옴이면 열 때 [고른 열쇠, 'all'] 저장본을 읽고, 기간을 바꾸면 그 열쇠로 다시 읽는다. 저장은 하지 않는다", async () => {
    draw()
    await sectionsShown()
    await waitFor(() => expect(readSnapshots).toHaveBeenCalledWith(['q30d', 'all']))
    pressPeriod('최근 7일')
    await waitFor(() => expect(readSnapshots).toHaveBeenLastCalledWith(['q7d', 'all']))
    await sectionsShown()
    expect(saveSnapshots).not.toHaveBeenCalled()
    expect(readSnapshotMarks).not.toHaveBeenCalled()
  })

  it('AC-10006.1: 연결을 확인하는 중에는 읽지 않고, 도우미가 없다는 답(E-HELPER-MISSING)으로 이 기기에서 불러올 수 없게 되면 그때 저장본을 읽는다', async () => {
    const port = fakeChrome()
    draw()
    await sectionsShown()
    await flush()
    expect(readSnapshots).not.toHaveBeenCalled()
    act(() => port.reply({ v: 1, id: port.last().id, type: 'error', code: 'E-HELPER-MISSING' }))
    await waitFor(() => expect(readSnapshots).toHaveBeenCalledWith(['q30d', 'all']))
    expect(saveSnapshots).not.toHaveBeenCalled()
  })

  it('AC-10006.1: 비트 PC(연결 ready) · 의사랑 의원 · 병원 정보를 읽는 중이거나 못 읽은 화면은 저장본을 읽지 않고 지금 그대로다', async () => {
    const port = fakeChrome()
    fakeWorker()
    const ready = draw()
    sayHello(port)
    await sectionsShown()
    await flush()
    expect(within(card('stats-doctors')).getByText(NOT_HERE)).toBeTruthy()
    expect(bitStatus()).toMatch(/^비트 자료이 창에서 아직 불러오지 않았어요/)
    ready.unmount()
    vi.unstubAllGlobals()

    clinicOverride.view = UIS_VIEW
    vi.mocked(readUisPeriods).mockReset()
    vi.mocked(readUisPeriods).mockResolvedValue([])
    vi.mocked(readUisHave).mockReset()
    vi.mocked(readUisHave).mockResolvedValue({ covered: [], worked: [], income: [], rx: [], age: [] })
    const uis = draw()
    await sectionsShown()
    await flush()
    uis.unmount()

    clinicOverride.view = { ...BIT_VIEW, state: 'loading' as const }
    const loading = draw()
    await sectionsShown()
    await flush()
    expect(bitStatus()).toMatch(/^비트 자료이 기기에서는 불러올 수 없어요/)
    loading.unmount()

    clinicOverride.view = null // 진짜 훅 + 가짜 Supabase = 병원 정보 읽기 실패
    draw()
    await sectionsShown()
    await flush()
    expect(bitStatus()).toMatch(/^비트 자료이 기기에서는 불러올 수 없어요/)
    expect(within(card('stats-doctors')).getByText(NOT_HERE)).toBeTruthy()
    expect(readSnapshots).not.toHaveBeenCalled()
  }, 30_000)

  it("AC-10006.2: 저장본이 있으면 비트 칸은 저장본 섹션 값 · 처방별 신환·재진은 저장본 split · 실은 줄은 저장본 만든 줄로 그려지고, 상태 한 줄 '비트 자료' 칸은 저장본 칸('{저장 시각} 저장 · {자료 끝 날}까지 숫자')이다", async () => {
    vi.mocked(readSnapshots).mockResolvedValue(READY_ROWS)
    draw()
    await sectionsShown()
    const composed = composeSnapshot(READY_ROWS, Q30_WANT, TODAY)
    if (composed.key.kind !== 'ready') throw new Error('저장본 합치기 실패')
    const ready = composed.key
    await waitFor(() => expect(lastProps().bit).toEqual(ready.bit))
    expect(lastProps().split).toEqual(ready.split)
    expect(lastProps().doctorLines?.asked).toEqual(ready.lines)
    expect(within(card('stats-doctors')).getAllByText('가짜저장일원장').length).toBeGreaterThan(0)
    expect(within(rxPanel('처방별 신환·재진')).getByRole('row', { name: /가짜저장처방/ })).toBeTruthy()
    expect(pageText()).not.toContain(NOT_HERE)
    await waitFor(() => expect(bitStatus()).toBe('비트 자료11월 13일 08:52 저장 · 11월 12일까지 숫자'))
    expect(saveSnapshots).not.toHaveBeenCalled()
    expect(saveStats).not.toHaveBeenCalled()
  })

  it("AC-10006.2: 저장본을 읽는 동안은 비트 칸이 기다림이고 '비트 자료' 칸이 없으며, 저장본이 없으면 비트 전용 칸은 저장본 빈 자리 상자(불러오기 단추 없음)이고 '비트 자료' 칸은 저장본 없음 글이다", async () => {
    let answer!: (rows: SavedSnapshotRow[]) => void
    vi.mocked(readSnapshots).mockReturnValue(
      new Promise<SavedSnapshotRow[]>((resolve) => {
        answer = resolve
      }),
    )
    draw()
    await sectionsShown()
    await waitFor(() => expect(lastProps().bit).toBe('waiting'))
    expect(bitStatus()).toBeNull()
    expect(boxesIn('stats-doctors')).toEqual([])
    await act(async () => answer([]))
    await waitFor(() => expect(bitStatus()).toBe('비트 자료아직 저장된 숫자가 없어요 · 그 병원 비트 PC가 웹앱을 처음 여는 날 저장돼요'))
    expect(lastProps().bit).toBeNull()
    expect(boxesIn('stats-doctors')).toEqual([NONE_BOX])
    expect(boxesIn('stats-patients')).toEqual([NONE_BOX])
    expect(within(card('stats-doctors')).queryByRole('button', { name: LOAD })).toBeNull()
    expect(pageText()).not.toContain(NOT_HERE)
  })

  it('AC-10006.4: 비트 PC에서 [이 기간 불러오기]를 누르면 저장본을 읽지 않고 이 창 자료로 그리며, 불러온 뒤 연결이 끊겨도(불러올 수 없음) 이 창 자료 그대로다', async () => {
    vi.mocked(readSnapshots).mockResolvedValue(READY_ROWS)
    const { port } = await loadedWithBit(answerBit)
    await waitFor(() => expect(lastProps().bit).toEqual(BIT_READY))
    await waitFor(() => expect(bitStatus()).toMatch(/^비트 자료이 창에 불러왔어요 · 오늘 \d{2}:\d{2}$/))
    act(() => port.fireDisconnect())
    await flush()
    expect(lastProps().bit).toEqual(BIT_READY)
    expect(bitStatus()).toMatch(/^비트 자료이 창에 불러왔어요 · 오늘 \d{2}:\d{2}$/)
    expect(readSnapshots).not.toHaveBeenCalled()
  })
})
