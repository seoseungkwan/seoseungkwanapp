import { beforeAll, describe, expect, it } from 'vitest'
import type { Span } from '@/components/admin/compare/stats/period'
import { comparePlan, stepsOf } from '@/components/admin/compare/stats/plan'
import { buildRows, headsOf } from '@/components/admin/compare/stats/rows'
import { compareReady } from '@/components/admin/compare/stats/source'
import { partsOf, serve, testClinic, type FakeClinic } from '@/components/admin/compare/stats/testParts'
import type { Cell } from '@/components/admin/compare/stats/types'
import { groupDefs, groupKey } from '@/components/stats/treatmentView'
import { uisRevenueShown, uisSavedNumbers, type UisMergedNumbers } from '@/components/stats/uismerge/useUisMerge'
import { rangeOf } from '@/components/stats/view'
import { publishUis, type PublishDeps } from '@/components/uispull/publish'
import type { BoardAppt, BoardTotals } from '@/lib/analytics/board'
import { PEER_METRICS } from '@/lib/analytics/board/summary'
import { addDays, addMonths, compareYmd, eachDay, monthOf, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { uisCapsOf } from '@/lib/analytics/uisCaps'
import { validateSnapshotRow, validateUisSpanRow, type UisSpanPart, type UisSpanRow } from '@/lib/payload/validate'
import { packBlob, type MonthSaved } from '@/lib/uispull/blob'
import type { DateRange } from '@/types/dates'
import type { InvItem } from '@/types/inventory'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { SnapshotBodies, SnapshotRow } from '@/types/snapshot'
import type { StatsWorkerMessage, StatsWorkerRequest } from '@/types/stats'
import type { BoardCtx, BoardTabId, CardModel, ItemId } from '@/types/statsBoard'
import type { UisCaps, UisMergeReply, Ymd } from '@/types/uisMerge'
import type { UisRsvBlob } from '@/types/uisPull'
import { requestBoard, requestSections, requestSplit, requestUisStore } from '@/workers/statsClient'
import { createStatsHost } from '@/workers/stats/jobs'
import { fakeDoor } from '@/workers/uispull/testDoor'
import { blankSources, collectAll, type BoardData, type BoardSources } from './collect'
import { cardModel } from './models'
import { c43Pick, type C43Data } from './models/rx'
import { boardPeriod, statsChoiceOf, type PeriodPick } from './periods'
import { howOf } from './howText'
import { uisLacks } from './models/uisCaps'
import { BOARD_ITEMS, BOARD_TABS, itemById, uisHow } from './registry'
import { withYtd, ytdOf } from './sources'

// 기준표대로 카드(specs/uis-helper TASK-14, REQ-18119). 자료 불러오기가 이 PC에 두는 달 덩이(열다섯 달)를 지어내 통계 Worker에 넣고,
// 통계 탭이 하는 차례 그대로(uis-store → 세 칸 · 나눔 · 보드 → 모으기 → 카드 모델) 89개 카드를 하나씩 본다. 환자는 모두 지어낸 것이다.
// 기준표 = docs/research/uis-cards.md (아래 id 목록은 그 표의 화면 이름을 registry 제목으로 옮긴 것)

const SLOW = { timeout: 240_000 }
const TODAY = '2026-12-18'
const LAST = '2026-12-17'
const FIRST = '2025-10-01'
/** 처음 불러온 날. 마지막으로 불러온 것은 오늘 아침이다 */
const FIRST_PULL = '2026-12-01'
const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const Q30: PeriodPick = { key: 'q30d' }

// ── 기준표 ──────────────────────────────────────────────

const WORKS: readonly ItemId[] = [
  // ① 합계 표만으로 됨 21
  'c72', 'c85', 'c89', 'c101', 'c87', 'c88', 'c1', 'c5', 'c15', 'c2', 'c3', 'c4', 'c8', 'c10', 'c17', 'c18', 'c27', 'c19', 'c69', 'c77', 'c71',
  // ② 웹앱을 고치면 12
  'c91', 'c9', 'c7', 'c16', 'c20', 'c81', 'c82', 'c39', 'c45', 'c97', 'c98', 'c93',
  // ③ 환자별 표도 PC 안에서 읽으면 44
  'c92', 'c14', 'c13', 'c6', 'c23', 'c22', 'c21', 'c79', 'c80', 'c83', 'c84', 'c28', 'c29', 'c41', 'c30', 'c31', 'c32', 'c33', 'c34', 'c35', 'c38',
  'c36', 'c37', 'c40', 'cRX', 'c42', 'c46', 'c43', 'c44', 'c47', 'c24', 'c56', 'c58', 'c59', 'c50', 'c51', 'c52', 'c60', 'c53a', 'c53b', 'c53c', 'c53d',
  'c55', 'c54',
]
/** 접수 시각 · 상병 · 수납 시각이 더 있어야 함 9 */
const NEEDS_MORE: readonly ItemId[] = ['c70', 'c75', 'c76', 'c57', 'c25', 'c74', 'c102', 'c48', 'c49']
/** 의사랑에 칸이 없어 안 됨 3(미수금 · 예약 종류 · 언제 잡았나) */
const NEVER: readonly ItemId[] = ['c11', 'c94', 'c96']
/** 긴 기간으로 보는 것: 끊긴 환자의 마지막 치료(90일 넘게 안 온 분만) · 직원 급여 비율(다 끝난 달만). 최근 30일로는 지금 규칙대로 까닭 글이다 */
const LONG: readonly ItemId[] = ['c17', 'c38']
const LONG_PICK: PeriodPick = { key: 'custom', from: '2026-03-01', to: LAST }

// ── 지어낸 의원 ─────────────────────────────────────────

const DRUGS: Record<string, { name: string; price: number; free: boolean }> = {
  AA154: { name: '진찰료', price: 13_000, free: false },
  MM010: { name: '표층열', price: 5_000, free: false },
  MM301: { name: '도수치료 30분', price: 70_000, free: true },
  KK090: { name: '관절강내주사', price: 15_000, free: false },
}
const GROUPS: StatsRxGroup[] = [
  { id: 'g1', name: '물리치료', codes: ['MM010'], sortOrder: 0 },
  { id: 'g2', name: '도수치료', codes: ['MM301'], sortOrder: 1 },
  { id: 'g3', name: '주사', codes: ['KK090'], sortOrder: 2 },
]
const DEFS = groupDefs(GROUPS)
const SUNAP = { block: { id: 'block', codes: ['KK090'] }, pt: { id: 'pt', codes: ['MM010', 'MM301'] } }
const LINES = {
  fresh: [{ name: '도수 신환', codes: ['MM301'] }],
  dose: [
    { name: '주사 양', codes: ['KK090'] },
    { name: '도수 양', codes: ['MM301'] },
  ],
}
const ROOMS = ['원장 A', '원장 B']
const AREAS = ['경남 가짜시 가상동', '경남 가짜시 모의동', '부산 견본구 예시동']

type Visit = { day: Ymd; chart: string; isNew: boolean; room: string; insurance: string; rx: [code: string, dose: number][] }

/** 처음 온 날 뒤 며칠째에 또 오나(여덟 갈래) */
const BACK: readonly (readonly number[])[] = [[], [3, 7], [7, 14, 21, 28], [2, 5, 9, 40], Array.from({ length: 36 }, (_, i) => (i + 1) * 10), [1], [45, 180], [7, 21, 120]]
const CHART_BASE = 100_000
const openDay = (day: Ymd) => (weekdayOf(day) === 7 ? addDays(day, 1) : day)
const isPast = (day: Ymd) => compareYmd(day, LAST) <= 0

const visits = new Map<Ymd, Visit[]>()
const booked = new Map<Ymd, Map<string, boolean>>()
const visitsOn = (day: Ymd) => visits.get(day) ?? []
const visitsIn = (range: DateRange) => eachDay(range).flatMap(visitsOn)
const booksOn = (day: Ymd) => [...(booked.get(day) ?? [])].map(([chart, came]) => ({ day, chart, came }))
const booksIn = (range: DateRange) => eachDay(range).flatMap(booksOn)

function rxOf(k: number, turn: number): Visit['rx'] {
  const rx: Visit['rx'] = [['AA154', 1]]
  if ((k + turn) % 3 !== 1) rx.push(['MM010', 1])
  if ((k + turn) % 4 === 0) rx.push(['MM301', 1])
  if (k % 5 === 0 || (k + turn) % 6 === 0) rx.push(['KK090', turn % 2 === 0 ? 2 : 0.5])
  return rx
}
function addBook(day: Ymd, chart: string, came: boolean) {
  const list = booked.get(day) ?? new Map<string, boolean>()
  booked.set(day, list.set(chart, came))
}
function addPerson(k: number, first: Ymd) {
  const chart = String(CHART_BASE + k)
  const insurance = k % 7 === 3 ? '자동차보험' : k % 11 === 5 ? '의료급여' : '건강보험'
  const days = [first, ...BACK[k % BACK.length].map((off) => openDay(addDays(first, off)))]
  if (k % 4 === 1) addBook(openDay(addDays(first, 5)), chart, false) // 예약하고 안 온 분
  for (const [turn, day] of days.entries()) {
    if (turn > 0 && k % 3 !== 0) addBook(day, chart, isPast(day))
    if (!isPast(day)) continue
    // 아홉째마다 예전부터 다니던 분(신환 아님)
    visits.set(day, [...visitsOn(day), { day, chart, isNew: turn === 0 && k % 9 !== 8, room: ROOMS[k % 3 === 0 ? 1 : 0], insurance, rx: rxOf(k, turn) }])
  }
}
eachDay({ from: FIRST, to: LAST })
  .filter((day) => weekdayOf(day) !== 7)
  // 마지막 주는 새로 오는 분이 셋에서 하나로 준다('평소와 다른 것')
  .forEach((day, i) => (compareYmd(day, '2026-12-14') >= 0 ? [0] : [0, 1, 2]).forEach((n) => addPerson(i * 3 + n, day)))

const totalOf = (visit: Visit) => visit.rx.reduce((sum, [code, dose]) => sum + DRUGS[code].price * dose, 0)
const freeOf = (visit: Visit) => visit.rx.reduce((sum, [code, dose]) => sum + (DRUGS[code].free ? DRUGS[code].price * dose : 0), 0)
const sumOf = <T,>(rows: readonly T[], of: (row: T) => number) => rows.reduce((sum, row) => sum + of(row), 0)

type Parts = MonthSaved['parts']
function moneyRow(day: Ymd): Parts['paysum'][number] {
  const rows = visitsOn(day)
  const total = sumOf(rows, totalOf)
  const noncovered = sumOf(rows, freeOf)
  const copay = Math.floor((total - noncovered) * 0.3)
  const cash = Math.floor((copay + noncovered) / 4)
  return {
    date: day, visits: rows.length, newPatients: null, returnVisits: null, total, insurer: total - noncovered - copay, copay, noncovered, otherTotal: 0,
    cash, card: copay + noncovered - cash, transfer: 0, receivableIn: 0, unconfirmed: false, splitUnconfirmed: false,
  } as Parts['paysum'][number]
}
function rxPeriod(from: Ymd, to: Ymd): Parts['rxqty'][number] {
  const sums = new Map<string, number>()
  for (const { rx } of visitsIn({ from, to })) for (const [code, dose] of rx) sums.set(code, (sums.get(code) ?? 0) + dose)
  const rows = [...sums].sort().map(([code, qty]) => ({ code, name: DRUGS[code].name, qty, amount: qty * DRUGS[code].price }))
  return { from, to, payload: { v: 1, rows, total: sumOf(rows, (row) => row.amount) } }
}
function personRow({ day, chart, insurance, room, isNew }: Visit): Parts['dayppl'][number]['rows'][number] {
  const k = Number(chart) - CHART_BASE
  return { chart, day, birth: `${1940 + ((k * 7) % 70)}-0${1 + (k % 9)}-1${k % 10}`, sex: k % 2 === 0 ? 'M' : 'F', area: AREAS[k % 3], insurance, room, isNew }
}

/** 불러오기가 쓰는 달 덩이: 총투여량은 있고 원장님 · 초진 칸은 비었다(원장님은 환자 목록의 진료실로 안다). 예약은 그 날이 지난 뒤에 받은 것만 다 받은 것 */
function monthBlob(month: string): MonthSaved {
  const now = month === monthOf(TODAY)
  const made = now ? TODAY : FIRST_PULL
  const month1 = monthRange(month)
  const span = { from: month1.from, to: now ? LAST : month1.to }
  const days = eachDay(span)
  const worked = days.filter((day) => visitsOn(day).length > 0)
  const rsvDays = now ? [...days, TODAY] : days
  return {
    v: 1,
    month,
    made: `${made} 09:30`,
    parts: {
      covered: { rxlog: [span], paid: [span], daysum: [span], paysum: [span] },
      rxlog: visitsIn(span).flatMap(({ day, chart, rx }) => rx.map(([code, dose]) => ({ chart, day, code, name: DRUGS[code].name, doctor: null, first: null, room: null, patient: null, dose }))),
      paid: visitsIn(span).map((visit) => ({
        chart: visit.chart, day: visit.day, insurance: visit.insurance, total: totalOf(visit), covered: totalOf(visit) - freeOf(visit), insurer: 0, copay: 0, noncovered: freeOf(visit),
        paid: totalOf(visit), cash: 0, card: totalOf(visit), cashReceipt: 0,
      })),
      daysum: worked.map((day) => ({ day, patients: visitsOn(day).length, newPatients: visitsOn(day).filter((visit) => visit.isNew).length })),
      paysum: worked.map(moneyRow),
      dayppl: worked.map((day) => ({ span: { from: day, to: day }, rows: visitsOn(day).map(personRow) })),
      // 처방량은 옛 달은 온 달로, 최근 두 달은 하루씩 받았다
      rxqty: compareYmd(month, '2026-11') >= 0 ? worked.map((day) => rxPeriod(day, day)) : [rxPeriod(span.from, span.to)],
      codes: Object.entries(DRUGS).map(([code, { name, price }]) => ({ code, claimCode: null, name, type: null, price, payKind: null })),
    },
    rsv: {
      days: rsvDays.map((day) => [day, booksOn(day).length, booksOn(day).filter((one) => one.came).length]),
      rows: rsvDays.flatMap((day) => booksOn(day).map(({ chart, came }): [Ymd, string, boolean] => [day, chart, came])),
    },
    done: days,
    gaps: { rx: [], sheets: [] },
    fresh: { daysum: days, dayppl: days, paid: days, paysum: days, rxlog: days, rxqty: days, rsv: days },
  }
}

const MONTHS = Array.from({ length: 15 }, (_, i) => addMonths(monthOf(FIRST), i))
const AHEAD: DateRange = { from: TODAY, to: addDays(TODAY, 60) }
const aheadBlob = (): UisRsvBlob => ({ v: 1, at: `${TODAY} 09:30`, span: AHEAD, rows: booksIn(AHEAD).map(({ day, chart }) => [day, chart, false]) })

/** since = 불러오기가 이 PC에 적어 둔 '처음 불러온 날'. 없으면 그 칸이 없던 옛 자료다 */
type StoreOver = { months?: readonly string[]; edit?: (blob: MonthSaved) => MonthSaved; ahead?: UisRsvBlob | null; since?: Ymd }
async function storeOf({ months = MONTHS, edit = (blob) => blob, ahead = aheadBlob(), since }: StoreOver = {}): Promise<Map<string, string>> {
  const store = new Map<string, string>()
  const index: Record<string, { done: Ymd[]; worked: Ymd[] }> = {}
  for (const month of months) {
    const blob = edit(monthBlob(month))
    index[month] = { done: blob.done, worked: blob.parts.daysum.map((row) => row.day) }
    store.set(`m-${month}`, await packBlob(blob))
  }
  store.set('index', await packBlob({ v: 1, at: `${TODAY} 09:30`, since, months: index }))
  if (ahead !== null) store.set('rsv', await packBlob(ahead))
  return store
}
/** 의사랑 예약을 하나도 안 쓰는 의원 */
const noBooks = (blob: MonthSaved): MonthSaved => ({ ...blob, rsv: { days: blob.rsv.days.map(([day]) => [day, 0, 0]), rows: [] } })
/** 그 날들의 예약을 못 받은 의원 */
const withoutBooks = (lost: readonly Ymd[]) => (blob: MonthSaved): MonthSaved => ({
  ...blob,
  rsv: { days: blob.rsv.days.filter(([day]) => !lost.includes(day)), rows: blob.rsv.rows.filter(([day]) => !lost.includes(day)) },
  fresh: { ...blob.fresh, rsv: blob.fresh?.rsv?.filter((day) => !lost.includes(day)) },
})

// ── Worker 자리(같은 말, 새 스레드 없음) ─────────────────

function statsWorker(store: Map<string, string>): Worker {
  const worker = { onmessage: null as ((event: MessageEvent<StatsWorkerMessage>) => void) | null, onerror: null, onmessageerror: null, terminate: () => undefined, postMessage }
  const host = createStatsHost((message) => worker.onmessage?.({ data: structuredClone(message) } as MessageEvent<StatsWorkerMessage>))
  host.uisPort(fakeDoor({ clinic: { days: {}, drugs: {} }, store }).port)
  function postMessage(sent: StatsWorkerRequest) {
    const message = structuredClone(sent)
    if (message.type === 'uis-store') void host.uisLoad(message)
    if (message.type === 'uis-settle') host.uisSettle(message)
    if (message.type === 'sections') host.sections(message)
    if (message.type === 'split') host.split(message)
    if (message.type === 'board') host.board(message)
  }
  return worker as unknown as Worker
}

/** 화면이 읽는 만큼(지난 13달 ~ 오늘) */
const HELD_FROM = monthRange(addMonths(monthOf(TODAY), -13)).from
type Loaded = { worker: Worker; reply: UisMergeReply; months: Partial<Record<string, BoardTotals>> }
async function load(over: StoreOver = {}): Promise<Loaded> {
  const worker = statsWorker(await storeOf(over))
  const reply = await requestUisStore(worker, { span: { from: HELD_FROM, to: TODAY }, today: TODAY, closeToday: false, groups: DEFS, sunap: SUNAP })
  const months: Loaded['months'] = {}
  for (let i = 12; i >= 0; i--) {
    const month = addMonths(monthOf(TODAY), -i)
    const { from, to } = monthRange(month)
    const totals = await requestBoard(worker, { from, to: isPast(to) ? to : LAST, previous: null, today: TODAY })
    if (totals !== null) months[month] = totals
  }
  return { worker, reply, months }
}

// ── 화면이 가진 다른 자료(웹앱에 적는 것 · 서버에 저장된 날 숫자) ──

const stock = (id: string, bitCode: string, unitPrice: number): InvItem => ({
  id, categoryId: 'c', name: id, unit: '개', minQty: null, qty: 100, lastCountQty: null, lastCountedAt: null, expiry: null, vendor: null, unitPrice, bitCode, sortOrder: 0, hidden: false, orderedAt: null,
})
const HOURS = { open: 540, close: 1080, lunchFrom: 780, lunchTo: 840 }
const SATURDAY = { open: 540, close: 780, lunchFrom: null, lunchTo: null }
const nothing = () => undefined

/** 저장된 매출 날 줄(의사랑은 날마다 처방 금액이 없다) */
const salesOf = ({ reply }: Loaded) => reply.save.revenue.map(({ row }) => ({ ...row, dayCodes: false }))
const daysOf = ({ reply }: Loaded) => reply.save.stats.flatMap((part) => part.days)
const numbersOf = ({ reply: { coverage, codes, range, rxPeriods, codeDays } }: Loaded): UisMergedNumbers => ({ coverage, codes, range, rxPeriods, codeDays })
/** 저장된 처방량과 날 숫자로 만든 것(다른 PC · 관리자) */
const savedNumbersOf = (loaded: Loaded): UisMergedNumbers =>
  uisSavedNumbers(
    loaded.reply.save.periods.flatMap((one) => ('rows' in one.payload ? [{ kind: 'rx' as const, from: one.from, to: one.to, payload: one.payload, updatedAt: '' }] : [])),
    daysOf(loaded),
  )!

function sourcesOf(loaded: Loaded, pick: PeriodPick, numbers: UisMergedNumbers): BoardSources {
  const period = boardPeriod(pick, { today: TODAY, savedAt: null })
  const range = rangeOf(TODAY, statsChoiceOf(pick, TODAY), false)
  const sales = salesOf(loaded)
  const shown = uisRevenueShown({ state: 'ready', days: sales, codes: [], monthCodes: [], noDayCodes: false }, numbers, { view: period.range, lastDay: LAST })
  const thisMonth = monthOf(TODAY)
  return {
    ...blankSources(period),
    clinic: { name: '가짜의원', emr: 'uisarang', hours: [HOURS, HOURS, HOURS, HOURS, HOURS, SATURDAY, null], closedDates: [] },
    doctors: ROOMS.map((name) => ({ code: name, name })),
    rxGroups: GROUPS,
    lines: LINES,
    months: loaded.months,
    days: daysOf(loaded),
    revenue: { range, lastDay: LAST, days: shown.days, codes: shown.codes, monthCodes: shown.monthCodes, groups: GROUPS, noDayCodes: shown.noDayCodes },
    goals: { today: TODAY, goal: { visits: 400, newPatients: 70, revenue: 20_000_000 }, revenue: sales.map((row) => ({ day: row.date, value: row.total ?? 0 })), onReread: nothing, onSave: async () => undefined },
    sunap: { closed: [], groups: 'chosen', onReread: nothing },
    staff: Array.from({ length: 12 }, (_, i) => ({ month: addMonths(thisMonth, i - 11), employerCost: 500_000, costSavedOn: null, copiedOn: null, pay: 5_000_000, cost: 5_500_000, count: 3 })),
    inventory: [stock('주사액', 'KK090', 1_200), stock('패드', 'MM010', 90)],
    server: {
      adCosts: Array.from({ length: 6 }, (_, i) => ({ month: addMonths(thisMonth, i - 5), amount: 1_000_000 })),
      doctorGoals: ROOMS.map((doctor) => ({ month: monthOf(period.range.to), doctor, visits: 200, newPatients: 30, revenue: 9_000_000 })),
      groupGoals: [0, 1].map((at) => ({ grp: groupKey(GROUPS[at].codes, GROUPS[at]), weekly: 40 })),
      peers: PEER_METRICS.map((metric) => ({ metric, median: 10, n: 6 })),
    },
  }
}

/** 모으기 + 올해 매출(화면은 작년 1월부터 저장된 매출을 따로 읽는다) */
const boardOf = (loaded: Loaded, sources: BoardSources) => withYtd(collectAll(sources), ytdOf(sources, salesOf(loaded)))

/** 이 PC에서 보는 통계 탭. appts · calendar = 웹앱 예약 탭 */
async function drawn(loaded: Loaded, pick: PeriodPick, web: { appts?: BoardAppt[]; calendar?: BoardSources['calendar'] } = {}, edit = (base: BoardSources) => base): Promise<BoardData> {
  const base = edit(sourcesOf(loaded, pick, numbersOf(loaded)))
  const { range, prev, name } = base.period
  const bit = await requestSections(loaded.worker, { ...range, previous: prev, sunap: SUNAP, lines: LINES })
  const split = await requestSplit(loaded.worker, range)
  const totals = await requestBoard(loaded.worker, { ...range, previous: prev, today: TODAY, appts: web.appts ?? [] })
  if (bit.kind !== 'ready' || split.kind !== 'split') throw new Error(`${bit.kind} ${split.kind}`)
  const { caps } = uisCapsOf({ coverage: loaded.reply.coverage, range, lastDay: LAST, periodName: name })
  const { mix, hours, doctors, sunap = null, sunapDoctors = null, period = null, dropoff = null, values = null, doctorRx = null } = bit
  return boardOf(loaded, {
    ...base,
    totals,
    bit: { v: 1, mix, hours, doctors, sunap, sunapDoctors, period, checks: { noChart: 0, duplicate: 0, noFirst: 0 } },
    wide: { v: 1, dropoff, values },
    split: split.split,
    doctorRx,
    calendar: web.calendar ?? null,
    uis: { caps },
  })
}

/** 올리기가 부르는 것(저장은 부르는 쪽이 받는다) */
const publishDeps = (store: Map<string, string>, over: Partial<PublishDeps>): PublishDeps => ({
  makeWorker: () => statsWorker(store),
  attach: () => true,
  readInputs: async () => ({ rx: DEFS, sunap: SUNAP, picks: null, lines: LINES, stay: { view: [], skip: [] } }),
  savePlan: async () => ({ failed: [] }),
  saveSnapshots: async () => undefined,
  saveSpans: async () => undefined,
  saveBook: async () => undefined,
  ...over,
})

/** 고른 기간을 올린 저장본 네 줄(검사를 지난 것) → 다른 PC · 관리자가 그리는 자료 */
async function fromSaved(store: Map<string, string>, loaded: Loaded, pick: PeriodPick): Promise<{ data: BoardData; caps: UisCaps; text: string }> {
  const span = boardPeriod(pick, { today: TODAY, savedAt: null }).range
  const rows: UisSpanRow[] = []
  const deps = publishDeps(store, { saveSpans: async (list) => rows.push(...list) })
  expect((await publishUis({ span, today: TODAY, nowHm: '09:40', months: [], misses: [], parts: ['span'] }, deps)).failed).toEqual([])
  const text = JSON.stringify(rows)
  const read = (JSON.parse(text) as unknown[]).map(validateUisSpanRow)
  const bodyOf = <P extends UisSpanPart>(part: P): SnapshotBodies[P] => {
    const row = read.find((one) => one?.part === part)
    if (row === undefined || row === null) throw new Error(`${part} 줄이 검사를 못 지남`)
    return row.body as SnapshotBodies[P]
  }
  const { totals, uis } = bodyOf('board')
  if (uis === undefined) throw new Error('할 수 있는 것 표가 없음')
  const { doctorRx, lines } = bodyOf('rx')
  const wide = await requestSections(loaded.worker, { ...span, previous: null, sunap: SUNAP, lines: LINES })
  if (wide.kind !== 'ready') throw new Error(wide.kind)
  const data = boardOf(loaded, {
    ...sourcesOf(loaded, pick, savedNumbersOf(loaded)),
    totals, bit: bodyOf('bit'), split: bodyOf('split').split, doctorRx, lines, wide: { v: 1, dropoff: wide.dropoff ?? null, values: wide.values ?? null }, uis: { caps: uis.caps },
  })
  return { data, caps: uis.caps, text }
}

// ── 카드 보기 ───────────────────────────────────────────

const model = (data: BoardData, id: ItemId): CardModel => cardModel(itemById(id)!, data, ALL)
function okOf(data: BoardData, id: ItemId) {
  const got = model(data, id)
  if (got.kind !== 'ok') throw new Error(`${id} ${JSON.stringify(got)}`)
  return got
}
function noteOf(data: BoardData, id: ItemId): string {
  const got = model(data, id)
  if (got.kind !== 'empty') throw new Error(`${id} ${JSON.stringify(got).slice(0, 300)}`)
  return `${got.note.title} ${got.note.text}`.trim()
}
/** 숫자 카드: 까닭 글이 아니고 큰 숫자 · 한 줄 글 · 표 어디엔가 0이 아닌 숫자가 있다 */
function hasNumber(got: CardModel): boolean {
  if (got.kind !== 'ok') return false
  return [got.num?.value, got.phrase, ...got.table.rows.flatMap((row) => row.slice(1))].some((text) => /[1-9]/.test(String(text ?? '')))
}
const tenth = (part: number, whole: number) => Math.trunc((part / whole) * 1000) / 10

// ── 시험 ────────────────────────────────────────────────

let whole: Loaded
let q30: BoardData
let long: BoardData
beforeAll(async () => {
  whole = await load()
  q30 = await drawn(whole, Q30)
  long = await drawn(whole, LONG_PICK)
}, SLOW.timeout)

describe('AC-18119.1 불러온 자료가 다 있으면 기준표대로 카드가 찬다', () => {
  it('AC-18119.1 기준표의 카드는 되는 것 77 · 더 필요한 것 9 · 안 되는 것 3이고 통계 탭 카드 89개와 같다', () => {
    expect([WORKS.length, NEEDS_MORE.length, NEVER.length]).toEqual([77, 9, 3])
    expect([...WORKS, ...NEEDS_MORE, ...NEVER].sort()).toEqual(BOARD_ITEMS.map(({ id }) => id).sort())
  })

  it.each(WORKS)('AC-18119.1 되는 것 %s은 숫자다(까닭 글 아님)', (id) => {
    const got = model(LONG.includes(id) ? long : q30, id)
    expect(hasNumber(got), JSON.stringify(got).slice(0, 600)).toBe(true)
  })

  it.each([...NEEDS_MORE, ...NEVER])('AC-18119.1 더 필요하거나 안 되는 것 %s은 까닭 글이다', (id) => {
    expect(noteOf(q30, id)).toContain('의사랑')
  })
})

describe('AC-18119.1 치료마다 재료비(c16)는 총투여량 × 물품 값', () => {
  const span = { from: '2026-11-18', to: LAST }
  const doses = (code: string) => visitsIn(span).flatMap(({ rx }) => rx.filter(([one]) => one === code))
  const costOf = (code: string, price: number) => Math.floor(price * sumOf(doses(code), ([, dose]) => dose))
  const want = [['주사', costOf('KK090', 1_200)], ['물리치료', costOf('MM010', 90)]]

  it('AC-18119.1 이 PC · 저장본이 같은 값이고, 처방 줄 수로 센 것과 다르다', SLOW, async () => {
    expect(costOf('KK090', 1_200)).not.toBe(1_200 * doses('KK090').length)
    const got = (data: BoardData) => data.slices.revenue.material!.map(({ name, cost }) => [name, cost]).sort()
    expect(got(q30)).toEqual([...want].sort())
    expect(got((await fromSaved(await storeOf(), whole, Q30)).data)).toEqual([...want].sort())
  })

  it('AC-18119.1 처방 단가(c9) · 치료별 건수는 지금처럼 처방 줄 수로 나눈다', () => {
    const line = q30.slices.revenue.treatments!.find(({ name }) => name === '주사')!
    expect(line.count).toBe(doses('KK090').length)
  })
})

describe('AC-18119.5 날마다 처방을 모르는 자리는 0으로 그리지 않는다', () => {
  it('AC-18119.5 치료별 카드(c42)는 날마다 막대를 붙이지 않는다(의사랑 날 숫자에는 처방이 없다)', () => {
    expect(okOf(q30, 'c42').viz).not.toHaveProperty('charts')
  })

  it('AC-18119.5 처방 골라 보기(c43): 묶음에 없는 처방은 0건이 아니라 빈 칸이고, 묶음에 든 처방만 센다고 알린다', () => {
    const got = okOf(q30, 'c43')
    expect(got.compare).toContain('치료 묶음에 든 처방만')
    if (got.viz?.kind !== 'custom') throw new Error('c43 부품 아님')
    const shown = got.viz.data as C43Data
    const inGroup = shown.rows[0]!
    expect(c43Pick(shown, inGroup).cells[2]).toMatch(/^[1-9]/)
    expect(c43Pick(shown, { code: 'QQ777', name: '묶음에 없는 처방' }).cells).toEqual(['QQ777', '묶음에 없는 처방', ...shown.head.slice(2).map(() => null)])
  })

  it('AC-18119.5 치료 묶음을 새로 만들어 합계에 아직 없으면 그 묶음은 0건이 아니라 빈 칸이다', () => {
    const base = sourcesOf(whole, Q30, numbersOf(whole))
    const added = { ...GROUPS[0], id: 'g-new', name: '새 묶음', codes: ['ZZ999'] }
    const data = collectAll({ ...base, rxGroups: [...GROUPS, added], totals: whole.months[monthOf(LAST)]!, uis: { caps: q30.notes.uisCaps! } })
    const row = okOf(data, 'c42').table.rows.find(([name]) => name === '새 묶음')
    expect(row?.slice(1, 4)).toEqual([null, null, null])
  })
})

describe('AC-18119.1 아직 채울 수 없는 카드 모아 보기', () => {
  it('AC-18119.1 까닭 글이 있는 카드만 실제로 센 수로 모으고, 까닭이 같은 카드는 한 줄이다', () => {
    const lacks = uisLacks(BOARD_ITEMS, q30.notes.uisCaps!)
    expect(lacks.count).toBe(NEEDS_MORE.length + NEVER.length)
    const nameOf = (id: ItemId) => itemById(id)!.title
    expect(lacks.rows).toEqual([
      { names: expect.stringMatching(/ 등 6개$/), why: '접수 시각이 의사랑 엑셀에 없어요.' },
      { names: nameOf('c11'), why: '미수금으로 받은 돈이 의사랑 엑셀에 따로 없어요.' },
      { names: `${nameOf('c48')} · ${nameOf('c49')}`, why: '상병(아픈 곳)이 의사랑 엑셀에 없어요.' },
      { names: nameOf('c102'), why: '접수·수납 시각이 의사랑 엑셀에 없어요.' },
      { names: nameOf('c94'), why: '의사랑 예약에는 예약 종류와 취소 칸이 없어요.' },
      { names: nameOf('c96'), why: '예약을 언제 잡았는지가 의사랑 예약에 없어요.' },
    ])
    // 자료가 모자란 카드는 무엇이 더 있어야 하는지
    const less = uisLacks(BOARD_ITEMS, { ...q30.notes.uisCaps!, f90Gap: 12 })
    expect(less.count).toBe(lacks.count + 1)
    expect(less.rows).toContainEqual({ names: nameOf('c20'), why: '90일초진은 앞 90일 자료가 있어야 보여요' })
  })
})

describe('AC-18113.4 저장본(다른 PC · 관리자)도 같은 카드다', () => {
  it('AC-18119.1 · AC-18113.4 고른 기간을 올렸다 읽으면 77개는 숫자, 12개는 같은 까닭 글이다', SLOW, async () => {
    const store = await storeOf()
    const { data, caps, text } = await fromSaved(store, whole, Q30)
    const older = await fromSaved(store, whole, LONG_PICK)
    expect(WORKS.filter((id) => !hasNumber(model(LONG.includes(id) ? older.data : data, id)))).toEqual([])
    for (const id of [...NEEDS_MORE, ...NEVER]) expect(noteOf(data, id), id).toBe(noteOf(q30, id))
    expect(caps).toMatchObject({ time: false, dx: false, stay: false, receivable: false, dose: true, nextRsv: true })
    for (const id of ['c20', 'c23', 'c39', 'c40', 'c53d', 'c93', 'c97', 'c98'] as const) expect(okOf(data, id).num, id).toEqual(okOf(q30, id).num)
    expect(text).not.toMatch(/"1\d{5}"/) // 차트번호 없음
  })

  it('AC-18113.4 할 수 있는 것 표: 새 칸이 없는 옛 저장본도 읽고, 모양이 틀린 칸은 버린다', SLOW, async () => {
    const { text } = await fromSaved(await storeOf(), whole, Q30)
    type Row = { part: string; body: { uis: { caps: Record<string, unknown> } } }
    const board = (JSON.parse(text) as Row[]).find((row) => row.part === 'board')!
    const read = (caps: Record<string, unknown>) => validateUisSpanRow({ ...board, body: { ...board.body, uis: { ...board.body.uis, caps } } })
    const { caps } = board.body.uis
    const old = { time: false, dx: false, dose: false, stay: false, receivable: false, nextRsv: false, pay: true, rxAmount: true, payNote: '', rxMonths: [] }
    expect(read(caps)).toMatchObject({ body: { uis: { caps } } })
    expect(read(old)).toMatchObject({ body: { uis: { caps: old } } })
    for (const bad of [{ doseGap: -1 }, { rsvGap: 1.5 }, { f90Gap: '3' }, { nextFrom: '12월 1일' }, { dose: 1 }, { nextRsv: null }, { time: true }, { memo: '글' }]) {
      expect(read({ ...caps, ...bad }), JSON.stringify(bad)).toBeNull()
    }
  })
})

describe('AC-18119.6 의원 비교에서도 숫자가 나오는 칸 · 안 나오는 칸이 기준표와 같다', () => {
  const at = { today: TODAY }
  const LAST30: Span = { kind: 'q30d' }
  const YEAR: Span = { kind: 'q12m' }
  let clinic: FakeClinic

  /** 올리기(publishUis)가 서버에 저장한 빠른 기간 저장본 · 날 숫자 · 매출 · 처방량을 그대로 가진 의원. 그 밖의 표는 지어낸 의사랑 의원 것 */
  beforeAll(async () => {
    const saved: SnapshotRow[] = []
    const deps = publishDeps(await storeOf(), { saveSnapshots: async (rows) => saved.push(...rows) })
    const end = await publishUis({ span: { from: LAST, to: LAST }, today: TODAY, nowHm: '09:40', months: MONTHS, misses: [], parts: ['quick'] }, deps)
    expect(end.failed).toEqual([])
    const base = testClinic('uis')
    const thisMonth = monthOf(TODAY)
    clinic = {
      ...base,
      days: daysOf(whole),
      sales: salesOf(whole).map((row) => ({ ...row, roughTotal: null })),
      groups: GROUPS.map((group) => ({ out: [], cond: [], ...group })),
      goals: [addMonths(thisMonth, -1), thisMonth].map((month) => ({ month, visits: 400, newPatients: 70, revenue: 20_000_000 })),
      groupGoals: [0, 1].map((n) => ({ grp: groupKey(GROUPS[n].codes, GROUPS[n]), weekly: 40 })),
      doctorGoals: ROOMS.map((doctor) => ({ month: thisMonth, doctor, visits: 200, newPatients: 30, revenue: 9_000_000 })),
      items: [stock('주사액', 'KK090', 1_200), stock('패드', 'MM010', 90)],
      sunapGroups: { block: 'g3', pt: 'g1' },
      picks: [{ code: 'KK090', name: '관절강내주사' }],
      hours: [HOURS, HOURS, HOURS, HOURS, HOURS, SATURDAY, null],
      adCosts: Array.from({ length: 6 }, (_, i) => ({ month: addMonths(thisMonth, i - 5), amount: 1_000_000 })),
      periods: whole.reply.save.periods.flatMap((one) => ('rows' in one.payload ? [{ from: one.from, to: one.to, payload: one.payload }] : [])),
      snapshots: (JSON.parse(JSON.stringify(saved)) as unknown[]).map((row) => {
        const checked = validateSnapshotRow(row)
        if (checked === null) throw new Error('저장본 줄이 검사를 못 지남')
        return { ...checked, updatedAt: `${TODAY}T00:40:00.000Z` }
      }),
    }
  }, SLOW.timeout)

  const stateOf = (tab: BoardTabId, span: Span) =>
    compareReady({ hospital: clinic.hospital, parts: partsOf(stepsOf(comparePlan(tab, span, TODAY), 'uisarang'), (step) => serve(clinic, step)), span, ...at })
  const rowsIn = (tab: BoardTabId, span: Span) => buildRows({ tab, list: [{ hospital: clinic.hospital, state: stateOf(tab, span) }], span, ...at })
  const cellsOf = (span: Span) => new Map<ItemId, Cell>(BOARD_TABS.flatMap(({ id }) => rowsIn(id, span).flatMap((row) => row.cells.map(({ cell }) => [row.item.id, cell] as const))))
  /** 다른 정형외과와 견주기는 의원 비교에서 셈하지 않는 줄이다 */
  const IN_TABLE = WORKS.filter((id) => id !== 'c92')

  it('AC-18119.6 되는 것은 숫자 · 글 · 펼쳐 보기이고, 더 필요하거나 안 되는 것 12는 통계 탭과 같은 까닭 글을 단 의사랑 칸이다', SLOW, () => {
    const [month, year] = [cellsOf(LAST30), cellsOf(YEAR)]
    // 30일이 다 지난 신환 · 치료로 세는 것은 최근 30일에 셀 사람이 없다(비트 의원의 칸도 같다)
    const byYear: readonly ItemId[] = [...LONG, 'c31', 'c53a', 'c53b']
    // 이 자료에는 앞 기간보다 늘어난 치료 · 닷새가 넘는 연휴 다음 날이 없다(비트 의원의 칸도 같다)
    const nothing: readonly ItemId[] = ['c42', 'c71']
    const blank = IN_TABLE.flatMap((id) => {
      const cell = (byYear.includes(id) ? year : month).get(id)
      return cell?.kind === 'num' || cell?.kind === 'text' || cell?.kind === 'open' ? [] : [[id, cell?.kind === 'none' ? cell.why : cell]]
    })
    expect(blank.sort()).toEqual(nothing.map((id) => [id, '셀 것 없음']))
    for (const id of [...NEEDS_MORE, ...NEVER]) {
      const got = model(q30, id)
      if (got.kind !== 'empty') throw new Error(id)
      expect([id, month.get(id)]).toEqual([id, { kind: 'none', why: '의사랑', long: `${got.note.title}. ${got.note.text}` }])
    }
    expect(month.size).toBe(88)
  })

  it('AC-18119.6 카드 숫자 · 글 · 표는 그 PC 통계 탭과 같다. 다른 것은 읽은 달 수로 갈리는 넷뿐이다', SLOW, () => {
    const facts = (card: CardModel) => (card.kind === 'ok' ? [card.num, card.phrase, card.table] : card)
    const states = new Map(BOARD_TABS.map(({ id }) => [id, stateOf(id, LAST30).data]))
    const differ = IN_TABLE.filter((id) => JSON.stringify(facts(model(states.get(itemById(id)!.tab)!, id))) !== JSON.stringify(facts(model(q30, id))))
    // 달마다 저장본은 열두 달(c32 · c36의 첫 달 — 이 PC 화면 자료는 13달), 2년치 줄은 가진 달 모두(c31 · c6의 달마다 줄).
    // 오래 다니는 환자(c58)는 가진 달 수와 상관없이 답이 같다(TASK-18)
    expect(differ.sort()).toEqual(['c31', 'c32', 'c36', 'c6'])
    for (const id of ['c32', 'c36', 'c6'] as const) expect([id, okOf(states.get(itemById(id)!.tab)!, id).num]).toEqual([id, okOf(q30, id).num])
  })

  it('AC-18118.8 · AC-18119.6 올린 2년치 줄로 다른 PC · 비교 화면에도 치료를 몇 번까지 받나(c31)와 신환 1명당 값의 달마다 줄(c6)이 있다', SLOW, () => {
    const wide = clinic.snapshots.filter((row) => row.key === 'all')
    expect(wide.map((row) => [row.part, row.span.from, row.asOf])).toEqual([['wide', FIRST, LAST]])
    const at = (id: ItemId) => stateOf(itemById(id)!.tab, LAST30).data!.slices
    const { dropoff, values } = wide[0]!.body as SnapshotBodies['wide']
    expect(dropoff!.length).toBeGreaterThan(0)
    expect(at('c31').retention.dropoff).toEqual(dropoff)
    expect(at('c6').patients.valueMonths.map((one) => [one.month, one.n, one.average])).toEqual(values!.map((one) => [one.month, one.n, one.average]))
    expect(values!.length).toBeGreaterThan(12)
  })

  it('AC-18119.6 총매출 · 신환 · 90일초진 카드 설명도 의사랑 표를 기준으로 한 글이다(비트 글 아님). 의사랑 자료가 아니면 글이 그대로다', () => {
    for (const id of ['c1', 'c18', 'c20'] as const) {
      const text = howOf(itemById(id)!, q30)!
      expect(text, id).toContain('의사랑')
      expect(text, id).not.toContain('비트')
      expect(text.startsWith(itemById(id)!.how.slice(0, itemById(id)!.how.indexOf('. ') + 1)), id).toBe(true)
      expect(uisHow(itemById(id)!, null), id).toBeNull()
    }
  })

  it('AC-18119.6 의원 칩은 의사랑이고, 예약 카드 설명은 의사랑 예약환자통계를 기준으로 한 글이다', SLOW, () => {
    const rows = rowsIn('ops', LAST30)
    expect(headsOf({ rows, list: [{ hospital: clinic.hospital, state: stateOf('ops', LAST30) }], span: LAST30, ...at })).toEqual([{ hospitalId: clinic.hospital.id, chip: '의사랑', until: null, title: '12월 17일까지 저장된 숫자' }])
    const hows = [...rows, ...rowsIn('patients', LAST30), ...rowsIn('retention', LAST30)]
    for (const id of ['c23', 'c39', 'c93', 'c97'] as const) expect(hows.find((row) => row.item.id === id)!.how, id).toContain('의사랑 예약환자통계')
  })
})

describe('AC-18119.2 예약 카드는 의사랑 예약환자통계로', () => {
  const span = { from: '2026-11-18', to: LAST }
  const books = booksIn(span)
  const missed = books.filter((one) => !one.came)
  /** 웹앱 예약 탭에 적힌 다른 예약(섞이면 숫자가 달라진다) */
  const web = {
    appts: [
      { chart: '100001', day: '2026-12-01', staff: null, kind: 'k', state: 'noshow', made: '2026-11-30' },
      { chart: visitsOn('2026-12-01')[0].chart, day: '2026-12-01', staff: null, kind: 'k', state: 'came', made: '2026-11-30' },
    ] satisfies BoardAppt[],
    calendar: {
      today: TODAY,
      rows: [{ day: '2026-11-20', staffId: null, staffName: null, kindId: 'k', kindName: '도수', status: 'noshow', auto: null, origDay: null, gMoved: false }],
      onReread: nothing,
    } as unknown as BoardSources['calendar'],
  }

  it('AC-18119.2 예약하고 온 비율(c97) = 그날 예약이 있던 내원 ÷ 내원', () => {
    const lines = visitsIn(span)
    const own = lines.filter((visit) => booked.get(visit.day)?.has(visit.chart) === true)
    const got = okOf(q30, 'c97')
    expect(got.num!.value).toBe(tenth(own.length, lines.length))
    expect(got.table.rows[0][1]).toBe(`${own.length}건`)
  })

  it('AC-18119.2 놓친 매출(c98) = 안 온 예약 × 온 예약의 평균 진료비', () => {
    const came = books.filter((one) => one.came)
    const paid = sumOf(came, (one) => totalOf(visitsOn(one.day).find((visit) => visit.chart === one.chart)!))
    const got = okOf(q30, 'c98')
    expect(got.num!.value).toBe(Math.floor(Math.floor((missed.length * paid) / came.length) / 10_000))
    expect(got.compare).toContain(`안 온 예약 ${missed.length}건`)
    expect(got.compare).not.toContain('종류')
  })

  it('AC-18119.2 예약한 날에 왔나(c39) · 안 온 예약 뒤(c40)도 의사랑 예약 수로 센다', () => {
    const until = (days: number) => ({ day }: { day: Ymd }) => isPast(addDays(day, days))
    expect(okOf(q30, 'c39').compare).toBe(`예약 ${books.filter(until(3)).length}건`)
    expect(okOf(q30, 'c40').compare).toBe(`안 온 예약 ${missed.filter(until(7)).length}건`)
  })

  it('AC-18119.2 12달 예약(c93): 예약 · 안 옴은 숫자, 취소 · 날짜 바꿈은 0이 아니라 의사랑에 없어요', () => {
    const got = okOf(q30, 'c93')
    const nov = booksIn(monthRange('2026-11'))
    expect(got.num).toEqual({ value: nov.length, unit: '건', digits: 0 })
    const row = got.table.rows.find((one) => one[0] === '11월')!
    const at = (head: string) => row[got.table.head.indexOf(head)]
    expect(at('예약')).toBe(`${nov.length}건`)
    expect(at('안 옴')).toBe(`${nov.filter((one) => !one.came).length}건`)
    for (const head of ['취소', '날짜 바꿈', '취소 비율', '날짜 바꾼 비율']) expect(at(head), head).toBe('의사랑에 없어요')
    expect(got.compare).toContain('의사랑에 없어요')
    expect(got.compare).not.toContain('0%')
    // 위 4칸이 고르는 '안 온 비율'은 있고, 모르는 칸은 만들지 않는다
    expect(got.alt?.kind === 'stat4' ? got.alt.cells.map((cell) => cell.label) : null).toEqual(['예약', '안 온 비율'])
  })

  it('AC-18119.2 이번 달은 어제까지 지난 예약만 센다(오늘 · 앞날 예약은 안 온 것이 아니다)', () => {
    expect(booksIn(AHEAD).length).toBeGreaterThan(0)
    const dec = booksIn({ from: '2026-12-01', to: LAST })
    const { head, rows } = okOf(q30, 'c93').table
    expect([rows.at(-1)![0], rows.at(-1)![1], rows.at(-1)![head.indexOf('안 옴')]]).toEqual(['12월', `${dec.length}건`, `${dec.filter((one) => !one.came).length}건`])
  })

  it('AC-18119.2 예약 종류(c94) · 며칠 전에 잡았나(c96)는 의사랑에 없어요', () => {
    for (const id of ['c94', 'c96'] as const) expect(noteOf(q30, id), id).toContain('의사랑에 없어요')
  })

  it('AC-18119.2 웹앱 예약 탭에 적힌 예약과 더하지 않는다', SLOW, async () => {
    const both = await drawn(whole, Q30, web)
    for (const id of ['c39', 'c40', 'c72', 'c93', 'c94', 'c96', 'c97', 'c98'] as const) expect(model(both, id), id).toEqual(model(q30, id))
  })

  it('AC-18119.2 의사랑 예약을 안 쓰는 의원은 지금처럼 웹앱 예약 탭으로 센다', SLOW, async () => {
    const none = await load({ edit: noBooks, ahead: { ...aheadBlob(), rows: [] } })
    const bare = await drawn(none, Q30)
    for (const id of ['c93', 'c94', 'c96', 'c97', 'c98'] as const) expect(noteOf(bare, id), id).toContain('예약 탭')
    const own = await drawn(none, Q30, web)
    expect(okOf(own, 'c93').num).toEqual({ value: 1, unit: '건', digits: 0 })
    expect(okOf(own, 'c98').compare).toContain('안 온 예약 1건')
    expect(okOf(own, 'c96').phrase).toContain('1일 전')
  })
})

describe('AC-18119.3 다음 예약 잡고 간 신환(c23)', () => {
  const later = ({ day, chart }: Visit) => [...booked].some(([on, charts]) => compareYmd(on, day) > 0 && compareYmd(on, AHEAD.to) <= 0 && charts.has(chart))

  it('AC-18119.3 처음 불러온 날의 신환부터, 그 뒤 예약이 있는 분을 센다', () => {
    const came = visitsIn({ from: FIRST_PULL, to: LAST }).filter((visit) => visit.isNew)
    const kept = came.filter(later)
    const got = okOf(q30, 'c23')
    expect(kept.length).toBeGreaterThan(0)
    expect(got.num).toEqual({ value: tenth(kept.length, came.length), unit: '%', digits: 1 })
    expect(got.compare).toContain(`신환 ${came.length}명 가운데 ${kept.length}명`)
    expect(got.compare).toContain('12월 1일')
  })

  it('AC-18119.3 · AC-18119.5 불러온 날보다 앞선 기간은 0이 아니라 언제부터 셀 수 있는지 알린다', SLOW, async () => {
    expect(noteOf(await drawn(whole, { key: 'last' }), 'c23')).toContain('12월 1일')
  })

  it('AC-18119.3 모두 다시 받아 달 자료를 오늘 만들었어도, 적어 둔 처음 불러온 날부터 센 같은 숫자다', SLOW, async () => {
    const renewed = (blob: MonthSaved): MonthSaved => ({ ...blob, made: `${TODAY} 09:30` })
    const kept = await drawn(await load({ edit: renewed, since: FIRST_PULL }), Q30)
    expect(okOf(kept, 'c23')).toEqual(okOf(q30, 'c23'))
    // 적어 둔 날이 없는 옛 자료는 달 자료를 만든 날로 짐작한다
    expect(model(await drawn(await load({ edit: renewed }), Q30), 'c23').kind).toBe('empty')
  })

  it('AC-18119.3 앞날 예약을 아직 안 불러왔으면 까닭 글이고, 지난 예약 카드는 그대로다', SLOW, async () => {
    const none = await drawn(await load({ ahead: null }), Q30)
    expect(model(none, 'c23').kind).toBe('empty')
    expect(okOf(none, 'c97').num).toEqual(okOf(q30, 'c97').num)
  })
})

describe('AC-18119.4 원장님별 총 투여량(c53d)', () => {
  it('AC-18119.4 처방 환자 줄의 총투여량을 진료실(원장님)로 나눠 더한다', () => {
    const text = JSON.stringify(okOf(q30, 'c53d').table)
    for (const room of ROOMS) {
      const doses = visitsIn(q30.period.range).filter((visit) => visit.room === room).flatMap(({ rx }) => rx.filter(([code]) => code === 'KK090'))
      expect(text).toContain(room)
      expect(text).toContain(String(sumOf(doses, ([, dose]) => dose)))
    }
  })
})

describe('AC-18119.5 자료가 모자라면 0 대신 얼마나 더 있어야 하는지', () => {
  it('AC-18119.5 보는 기간에 예약을 모르는 날이 있으면 그 날 수를 알린다', SLOW, async () => {
    const holes = await load({ edit: withoutBooks(['2026-12-03', '2026-12-04']) })
    const data = await drawn(holes, Q30)
    for (const id of ['c39', 'c40', 'c97', 'c98'] as const) expect(noteOf(data, id), id).toContain('2일')
    // 그 달 12달 예약 칸도 적게 센 수가 아니라 비운다
    expect(String(okOf(data, 'c93').table.rows.at(-1)![1])).not.toMatch(/\d/)
    // 다 아는 앞 기간은 숫자다
    expect(okOf(await drawn(holes, { key: 'last' }), 'c97').num!.value).toBeGreaterThan(0)
  })

  it('AC-18119.5 매출이 빠진 날이 있으면 매출 견줌(c7)은 까닭 글이다(쉰 날은 빠진 날이 아니다)', SLOW, async () => {
    const without = async (gone: string[], visits: boolean) => {
      const keep = (day: string) => !gone.includes(day)
      return drawn(whole, Q30, {}, (base) => ({
        ...base,
        days: visits ? base.days : base.days!.filter(({ day }) => keep(day)),
        revenue: { ...base.revenue!, days: base.revenue!.days.filter(({ date }) => keep(date)) },
      }))
    }
    expect(okOf(q30, 'c7').num ?? okOf(q30, 'c7').delta).not.toBeNull()
    expect(model(await without(['2026-12-03'], true), 'c7').kind).toBe('empty') // 온 분은 있는데 매출이 없음
    expect(model(await without(eachDay({ from: '2026-11-30', to: '2026-12-12' }), false), 'c7').kind).toBe('empty') // 이어서 열흘 넘게 빔
  })

  it('AC-18119.5 두 달만 불러왔으면 90일초진(c20)은 며칠 치가 더 있어야 하는지 알린다', SLOW, async () => {
    const data = await drawn(await load({ months: ['2026-11', '2026-12'] }), Q30)
    const lack = eachDay({ from: addDays(data.period.range.from, -90), to: '2026-10-31' }).length
    expect(noteOf(data, 'c20')).toContain(`${lack}일`)
    expect(noteOf(data, 'c20')).not.toContain('도우미')
    // 6달이 지나야 하는 카드는 지금 규칙 글 그대로다
    expect(model(data, 'c58').kind).toBe('empty')
  })

  it('AC-18119.5 90일초진(c20)은 신환이 아니면서 90일 넘게 안 오다 온 접수다', () => {
    const { range } = q30.period
    const old = visitsIn(range).filter(({ day, chart, isNew }) => !isNew && !visitsIn({ from: addDays(day, -90), to: addDays(day, -1) }).some((visit) => visit.chart === chart))
    expect(old.length).toBeGreaterThan(0)
    const got = okOf(q30, 'c20')
    expect(got.num).toEqual({ value: old.length, unit: '명', digits: 0 })
    expect(got.compare).toContain('90일 넘게')
  })
})
