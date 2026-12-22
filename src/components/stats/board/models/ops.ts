import { formatCount } from '@/components/charts/format'
import { codeKey } from '@/components/stats/view'
import { docKey } from '@/lib/analytics/board/docKey'
import { LEAD_NAMES, type OpsCount, type OpsMinCount } from '@/lib/analytics/board/ops'
import { STAY_FIRST_HOUR, STAY_LAST_HOUR, type StayBar, type StayTotals } from '@/lib/analytics/board/stays'
import { averageText, foldHours, foldWindow, VISIT_HOURS, withoutWeekdays } from '@/lib/analytics/visitHours'
import { josa } from '@/lib/calendar/josa'
import { calendarRange } from '@/lib/clinic/format'
import { ERRORS } from '@/lib/errors'
import type { DayHours } from '@/types/clinicProfile'
import type { VisitHours } from '@/types/stats'
import type { BoardCtx, BoardNote, BoardPeriod, CardModel, Delta, NumUnit, TableModel, Viz } from '@/types/statsBoard'
import type { BoardData, ModelMap } from '../collect'
import type { OpsSlice } from '../collect/ops'
import type { StayCardData, StayCatalogRow, StayCellView, StayChartView, StayKindView } from '../stay/types'

// 운영·예약 탭 카드 모델 12개(spec stats-board REQ-10016 · REQ-10004, 102는 new-stay REQ-10905): 합계 조각 + 거르기 → 카드 모델, 순수.
// 원장님 칸은 고른 원장님 코드를 docKey로 바꿔 읽는다(AC-10026.1).
// 말 규칙: 내원 · 예약은 '건', 비율은 소수 첫째 자리 버림, 만 원은 버림, 비율 카드 변화는 delta rate(Delta가 앞%→이번%로 씀, AC-10034.6),
// 앞 값이 0이면 변화 비율 없음. 화면 글은 design.md §19-C 쉬운 말(AC-10034.3).
// 작년 같은 달 비교는 69(전체, 날마다 저장된 내원)만 — 다른 변화 카드는 비교 줄에 '작년 같은 달과는 견줄 수 없어요'

const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일'] as const
const NO_RATE = '–'
const NO_YOY = '작년 같은 달과는 견줄 수 없어요'
const CLINIC_HOURS_BASIS = '병원 정보의 진료시간 기준'
const SCHEDULE_BASIS = '근무표의 시간대별 인원 기준'
const LEAD_PHRASE = ['당일', '1일 전', '2–3일 전', '4–7일 전', '8일 넘게 전'] as const
const OUT_NAMES = ['문 열기 전', '점심시간', '닫기 30분 전·닫은 뒤'] as const
const CLOSING_MINUTES = 30
const MANWON = 10_000

// ── 까닭 한 줄(AC-10004.6) ──
const NOT_HERE: BoardNote = { title: '비트 PC에서 불러오면 보여요', text: '환자 한 명 한 명의 기록은 병원 PC 밖에 두지 않아서, 비트가 깔린 PC에서 불러온 화면에서만 볼 수 있어요.' }
const OLD_HELPER: BoardNote = { title: '도우미를 업데이트하면 보여요', text: '비트 PC의 청구 도우미를 새 판으로 바꾸면 이 숫자를 셀 수 있어요.' }
const UISARANG: BoardNote = { title: '의사랑 의원은 셀 수 없어요', text: '이 숫자는 비트 자료로만 셀 수 있어요.' }
const NO_DATA: BoardNote = { title: '자료 없음', text: '불러온 숫자에 이 기간 자료가 없어요.' }
const NO_CAL: BoardNote = { title: '예약 탭에 적은 예약이 없어요', text: '예약 탭에 예약을 적으면 보여요.' }
const NO_UIS_RSV: BoardNote = { title: '', text: '이 기간에 의사랑 예약이 없어요' }
const NO_UIS_COLUMN = '의사랑에 없어요'
const UIS_BASIS = '의사랑 예약환자통계로 셌어요.'
const READ_FAILED: BoardNote = { title: ERRORS['E-STATS-READ-FAILED'].what, text: ERRORS['E-STATS-READ-FAILED'].fix }
const READING: BoardNote = { title: '', text: '' }
const NO_HOURS: BoardNote = { title: '병원 정보에 진료시간이 없어요', text: '설정의 병원 정보에서 진료시간을 넣으면 보여요.' }
const NO_SCHEDULE: BoardNote = { title: '근무표가 없어요', text: '직원 탭 근무표에 기본 근무를 넣으면 보여요.' }

const empty = (note: BoardNote): CardModel => ({ kind: 'empty', note })
const DIM_RX: CardModel = { kind: 'dim', why: 'rx' }
/** 고른 원장님의 칸 열쇠(전체면 null) */
const docOf = (ctx: BoardCtx): string | null => (ctx.doc === null ? null : docKey(ctx.doc))

/** 비트 자료(이 기간 board 합계)가 없을 때의 까닭 */
function bitNote(data: BoardData, slice: OpsSlice): BoardNote {
  if (data.notes.uisarang) return UISARANG
  if (!slice.board) return NOT_HERE
  return OLD_HELPER
}
/** 저장본 bit 칸(시간대별 접수)이 없을 때의 까닭 — 옛 도우미 답에도 있는 칸이라 비트 PC 글 */
const heatNote = (data: BoardData): BoardNote => (data.notes.uisarang ? UISARANG : NOT_HERE)

// ── 숫자 글 ──
const EPSILON = 1e-9
/** 소수 첫째 자리 버림(0 쪽으로) */
const trunc1 = (value: number) => Math.trunc(value * 10 + (value >= 0 ? EPSILON : -EPSILON)) / 10
const pctOf = (part: number, whole: number) => trunc1((part / whole) * 100)
const pctText = (part: number, whole: number) => (whole === 0 ? NO_RATE : `${pctOf(part, whole).toFixed(1)}%`)
const countText = (n: number) => `${formatCount(n)}건`
const monthName = (month: string) => `${Number(month.slice(5, 7))}월`

function deltaOf(cur: number | null, prev: number | null, unit: NumUnit, better: 'up' | 'down', rate = false): Delta {
  if (cur === null || prev === null) return null
  const abs = rate ? Math.round((cur - prev) * 10) / 10 : cur - prev
  return { abs, pct: rate || prev === 0 ? null : trunc1(((cur - prev) / prev) * 100), unit, rate, better }
}

const isMonthPeriod = (period: BoardPeriod) => period.key === 'this' || period.key === 'last' || /^m\d/.test(period.key)
const yoyName = (period: BoardPeriod) => (isMonthPeriod(period) ? '작년 같은 달' : '작년 같은 때')

function ok(parts: Partial<Extract<CardModel, { kind: 'ok' }>> & { table: TableModel }): CardModel {
  return { kind: 'ok', num: null, phrase: null, delta: null, viz: null, alt: null, compare: null, tags: [], ...parts }
}
const tableViz = (table: TableModel, sortable = false): Viz => ({ kind: 'table', table, sortable, expandable: false, clickRows: false })

// ── 거르기 → Worker 합계 칸 ──

/** 처방 거르기 열쇠: 묶음 열쇠 그대로, 코드는 'code:' + 대문자 */
function rxKeyOf(ctx: BoardCtx): string | null {
  if (ctx.rx.kind === 'group') return ctx.rx.key
  if (ctx.rx.kind === 'code') return `code:${ctx.rx.code.trim().toUpperCase()}`
  return null
}

/** 합계에 그 열쇠가 없을 때 0건으로 볼 수 있는가(묶음 열쇠 · 묶음 코드는 늘 저장하므로 없으면 0건) */
function knownRx(data: BoardData, key: string, stored: readonly Record<string, unknown>[]): boolean {
  if (stored.some((map) => Object.hasOwn(map, key))) return true
  if (data.clinic.groups.some((group) => group.key === key)) return true
  return key.startsWith('code:') && data.clinic.groups.some((group) => group.codes.some((code) => `code:${code.toUpperCase()}` === key))
}

type Cells = { n: number; wd: number[]; hours: number[][] } // hours[요일 0~6][시 칸 VISIT_HOURS] 건
const WEEK0 = () => [0, 0, 0, 0, 0, 0, 0]
const blankHours = () => WEEKDAYS.map(() => VISIT_HOURS.map(() => 0))
const hourCell = (hour: number) => Math.min(VISIT_HOURS.length - 1, Math.max(0, hour - VISIT_HOURS[0]!))

function fromMin(count: OpsMinCount | undefined): Cells {
  const hours = blankHours()
  for (const [w, bin, n] of count?.mn ?? []) hours[w - 1]![hourCell(Math.floor(bin / 6))]! += n
  return { n: count?.n ?? 0, wd: count?.wd ?? WEEK0(), hours }
}
function fromHour(count: OpsCount | undefined): Cells {
  const hours = blankHours()
  for (const [w, hour, n] of count?.hr ?? []) hours[w - 1]![hourCell(hour)]! += n
  return { n: count?.n ?? 0, wd: count?.wd ?? WEEK0(), hours }
}

/** 거르기에 맞는 이 기간 접수 칸. 저장하지 않은 코드면 'dim' */
function filtered(data: BoardData, slice: OpsSlice, ctx: BoardCtx): Cells | 'dim' | null {
  const visits = slice.visits
  if (visits === null) return null
  const key = rxKeyOf(ctx)
  const doc = docOf(ctx)
  if (key === null) return doc === null ? fromMin(visits.all) : fromMin(visits.byDoc[doc])
  if (!knownRx(data, key, [visits.byRx])) return 'dim'
  return doc === null ? fromHour(visits.byRx[key]) : fromHour(visits.byDocRx[doc]?.[key])
}

/**
 * 거르기에 맞는 비교 기간 접수 건(비교 합계가 없으면 null). 저장본의 비교 칸은 모르는 처방 열쇠를 뺀다(analytics/board/rebase.ts) →
 * 처방 열쇠가 없으면 모름이고, 원장님 줄만 없으면 다른 원장님 줄과 원장님 없는 접수로 그 처방 합이 안 찰 때 모름이다(stats-compare AC-12606.2)
 */
function filteredPrev(slice: OpsSlice, ctx: BoardCtx): number | null {
  const prev = slice.prevVisits
  if (prev === null) return null
  const key = rxKeyOf(ctx)
  const doc = docOf(ctx)
  if (key === null) return doc === null ? prev.all.n : (prev.byDoc[doc]?.n ?? 0)
  const total = prev.byRx[key]
  if (total === undefined) return slice.visits?.byRx[key] === undefined ? 0 : null
  if (doc === null) return total
  const mine = prev.byDocRx[doc]?.[key]
  if (mine !== undefined) return mine
  const told = sum(Object.values(prev.byDocRx).map((inner) => inner[key] ?? 0))
  const noDoctor = prev.all.n - sum(Object.values(prev.byDoc).map((one) => one.n))
  return told + noDoctor < total ? null : 0
}

const sum = (values: readonly number[]) => values.reduce((total, n) => total + n, 0)

// ── 70 시간대별 접수 ──

/** 휴진 요일(1~7) */
const closedWeekdays = (hours: readonly DayHours[] | null) => (hours === null ? [] : hours.flatMap((day, i) => (day === null ? [i + 1] : [])))

function shownHeat(view: VisitHours, hours: readonly DayHours[] | null): VisitHours {
  if (hours === null || hours.every((day) => day === null)) return view
  return withoutWeekdays(foldHours(view, foldWindow(calendarRange(hours))), closedWeekdays(hours))
}

const cellValue = (total: number, openDays: number) => {
  if (openDays === 0) return null
  const text = averageText(total / openDays)
  return text === '–' ? 0 : Number(text)
}

const EDGE_CELLS = 3
/** 70 꼬리 글(AC-10035.2): 그림 칸 값(하루 평균) 0 아닌 칸 가운데 가장 큰 3칸 / 남은 칸 가운데 가장 작은 3칸. 같은 값이면 요일 · 시 차례 */
function heatTail(view: VisitHours, cells: readonly (readonly (number | null)[])[]): string | null {
  const shown = view.rows.flatMap((row, r) =>
    view.hours.flatMap((hour, c) => {
      const value = cells[r]?.[c] ?? null
      return value === null || value === 0 ? [] : [{ name: `${WEEKDAYS[row.weekday - 1]}요일 ${hour}시`, value }]
    }),
  )
  if (shown.length === 0) return null
  const busy = [...shown].sort((a, b) => b.value - a.value).slice(0, EDGE_CELLS)
  const calm = shown
    .filter((one) => !busy.includes(one))
    .sort((a, b) => a.value - b.value)
    .slice(0, EDGE_CELLS)
  const names = (list: readonly { name: string }[]) => list.map((one) => one.name).join(' · ')
  return calm.length === 0 ? `가장 붐비는 때: ${names(busy)}` : `가장 붐비는 때: ${names(busy)} / 가장 한가한 때: ${names(calm)}`
}

function heatModel(view: VisitHours): CardModel {
  const cols = view.hours.map((hour) => `${hour}시`)
  const rows = view.rows.map((row) => WEEKDAYS[row.weekday - 1]!)
  const cells = view.rows.map((row) => row.cells.map((total) => cellValue(total, row.openDays)))
  const peak = view.peak
  return ok({
    phrase: peak === null ? null : `가장 붐비는 때: ${WEEKDAYS[peak.weekday - 1]}요일 ${peak.hour}시 (하루 평균 ${averageText(peak.average)}건)`,
    viz: { kind: 'heat', rows, cols, cells, unit: '건' },
    compare: heatTail(view, cells),
    table: {
      head: ['요일', ...cols],
      rows: view.rows.map((row, r) => [rows[r]!, ...row.cells.map((total) => (row.openDays === 0 ? NO_RATE : averageText(total / row.openDays)))]),
      lefts: [0],
    },
  })
}

function c70(data: BoardData, ctx: BoardCtx): CardModel {
  const slice = data.slices.ops
  if (ctx.doc === null && ctx.rx.kind === 'all') {
    if (slice.heat === null) return empty(heatNote(data))
    return heatModel(shownHeat(slice.heat, slice.clinicHours))
  }
  const cells = filtered(data, slice, ctx)
  if (cells === 'dim') return DIM_RX
  if (cells === null) return empty(bitNote(data, slice))
  const open = slice.visits!.open
  // 13칸 그대로 접어(8~20시) 가장 붐비는 칸(peak)을 visitHours와 같은 규칙으로 찾는다
  const view = foldHours(
    {
      hours: [...VISIT_HOURS],
      rows: WEEKDAYS.map((_, i) => ({ weekday: i + 1, openDays: open[i] ?? 0, cells: cells.hours[i]! })),
      unknown: 0,
      peak: null,
    },
    { from: VISIT_HOURS[0]!, to: VISIT_HOURS[VISIT_HOURS.length - 1]! },
  )
  return heatModel(shownHeat(view, slice.clinicHours))
}

// ── 69 요일별 내원 ──

function weekModel(
  data: BoardData,
  ctx: BoardCtx,
  bars: { label: string; value: number }[],
  cur: number | null,
  prev: number | null,
  yoy: number | null | 'none',
): CardModel {
  const period = data.period
  const top = bars.reduce<{ label: string; value: number } | null>((best, bar) => (best === null || bar.value > best.value ? bar : best), null)
  const useYoy = ctx.cmp === 'yoy'
  const base = useYoy ? (yoy === 'none' ? null : yoy) : prev
  const compareName = useYoy ? yoyName(period) : period.prevName
  const compare =
    useYoy && yoy === 'none' ? NO_YOY : base === null || cur === null ? null : `하루 평균 내원 ${compareName} ${countText(base)} → ${period.name} ${countText(cur)}`
  return ok({
    num: cur === null ? null : { value: cur, unit: '건', digits: 0 },
    phrase: top === null || top.value === 0 ? null : `${top.label}요일이 가장 많아요 (하루 ${formatCount(top.value)}건)`,
    delta: useYoy && yoy === 'none' ? null : deltaOf(cur, base, '건', 'up'),
    viz: { kind: 'bars', labels: bars.map((bar) => bar.label), values: bars.map((bar) => bar.value), unit: '건', partialLast: false },
    compare,
    table: { head: ['요일', '하루 평균 내원'], rows: bars.map((bar) => [bar.label, countText(bar.value)]), lefts: [0] },
  })
}

function c69(data: BoardData, ctx: BoardCtx): CardModel {
  const slice = data.slices.ops
  if (ctx.doc === null && ctx.rx.kind === 'all') {
    const week = slice.week
    if (week === null) return empty(NO_DATA)
    const bars = week.rows.flatMap((row) => (row.average === null ? [] : [{ label: row.name, value: row.average }]))
    return weekModel(data, ctx, bars, week.average, week.prev, week.yoy)
  }
  const cells = filtered(data, slice, ctx)
  if (cells === 'dim') return DIM_RX
  if (cells === null) return empty(bitNote(data, slice))
  const open = slice.visits!.open
  const bars = WEEKDAYS.flatMap((label, i) => ((open[i] ?? 0) > 0 ? [{ label, value: Math.floor((cells.wd[i] ?? 0) / open[i]!) }] : []))
  const days = sum(open)
  const prevTotal = filteredPrev(slice, ctx)
  const prevDays = slice.prevVisits === null ? 0 : sum(slice.prevVisits.open)
  return weekModel(
    data,
    ctx,
    bars,
    days === 0 ? null : Math.floor(cells.n / days),
    prevTotal === null || prevDays === 0 ? null : Math.floor(prevTotal / prevDays),
    'none',
  )
}

// ── 75 진료시간 밖 접수 ──

/** 요일마다 10분 칸을 문 열기 전 · 점심시간 · 닫기 30분 전(닫은 뒤 포함)으로 센다. 휴진 요일 · 진료시간 안은 세지 않는다 */
function outOfHours(mn: readonly number[][], hours: readonly DayHours[]): number[] {
  const out = [0, 0, 0]
  for (const [w, bin, n] of mn) {
    const day = hours[w! - 1]
    if (day === null || day === undefined) continue
    const minute = bin! * 10
    if (minute < day.open) out[0] += n!
    else if (minute >= day.close - CLOSING_MINUTES) out[2] += n!
    else if (day.lunchFrom !== null && day.lunchTo !== null && minute >= day.lunchFrom && minute < day.lunchTo) out[1] += n!
  }
  return out
}

function c75(data: BoardData, ctx: BoardCtx): CardModel {
  const slice = data.slices.ops
  const visits = slice.visits
  if (visits === null) return empty(bitNote(data, slice))
  const hours = slice.clinicHours
  if (hours === null || hours.every((day) => day === null)) return empty(NO_HOURS)
  const doc = docOf(ctx)
  const pick = (v: { all: OpsMinCount; byDoc: Record<string, OpsMinCount> }) => (doc === null ? v.all : v.byDoc[doc])
  const values = outOfHours(pick(visits)?.mn ?? [], hours)
  const total = sum(values)
  const prev = slice.prevVisits === null ? null : sum(outOfHours(pick(slice.prevVisits)?.mn ?? [], hours))
  const yoy = ctx.cmp === 'yoy'
  return ok({
    num: { value: total, unit: '건', digits: 0 },
    delta: yoy ? null : deltaOf(total, prev, '건', 'up'),
    viz: { kind: 'bars', labels: [...OUT_NAMES], values, unit: '건', partialLast: false },
    compare: yoy ? NO_YOY : CLINIC_HOURS_BASIS,
    table: { head: ['언제', '접수 (건)'], rows: OUT_NAMES.map((name, i) => [name, countText(values[i]!)]), lefts: [0] },
  })
}

// ── 76 직원 1명당 환자 ──

function c76(data: BoardData): CardModel {
  const slice = data.slices.ops
  const per = slice.perStaff
  if (per === null) return empty(heatNote(data))
  if (per === 'no-schedule') return empty(NO_SCHEDULE)
  const best = per.hours.reduce<{ hour: number; value: number } | null>((top, hour, i) => {
    const value = per.values[i] ?? null
    return value !== null && (top === null || value > top.value) ? { hour, value } : top
  }, null)
  return ok({
    phrase: best === null || best.value === 0 ? null : `${best.hour}시가 가장 바빠요: 직원 1명이 하루 평균 ${best.value.toFixed(1)}건을 맞아요`,
    viz: { kind: 'bars', labels: per.hours.map((hour) => `${hour}시`), values: per.values.map((value) => value ?? null), unit: '건', partialLast: false },
    compare: SCHEDULE_BASIS,
    table: {
      head: ['시간', '직원 1명이 맞은 접수 (하루 평균)'],
      rows: per.hours.map((hour, i) => {
        const value = per.values[i] ?? null
        return [`${hour}시`, value === null ? NO_RATE : `${value.toFixed(1)}건`]
      }),
      lefts: [0],
    },
  })
}

// ── 77 계절 겹쳐 보기 ──

/** 올해와 작년 같은 달의 차이(정수 %, 0 쪽 버림) 범위 글 */
function seasonPhrase(last: readonly (number | null)[], cur: readonly (number | null)[]): string | null {
  const pcts = cur.flatMap((value, m) => {
    const base = last[m] ?? null
    return value === null || base === null || base === 0 ? [] : [Math.trunc(((value - base) / base) * 100 + (value >= base ? EPSILON : -EPSILON))]
  })
  if (pcts.length === 0) return null
  const lo = Math.min(...pcts)
  const hi = Math.max(...pcts)
  const span = (a: number, b: number) => (a === b ? `${a}%` : `${a}~${b}%`)
  if (lo >= 0 && hi === 0) return '올해는 작년과 달마다 비슷해요'
  if (lo >= 0) return `올해는 작년보다 달마다 ${span(lo, hi)} 많아요`
  if (hi <= 0) return `올해는 작년보다 달마다 ${span(-hi, -lo)} 적어요`
  return `올해는 작년과 달마다 −${-lo}~+${hi}% 차이 나요`
}

function seasonModel(years: readonly number[], values: readonly (number | null)[][]): CardModel {
  const labels = Array.from({ length: 12 }, (_, m) => `${m + 1}월`)
  const series = years.map((year, i) => ({ name: `${year}년`, values: [...(values[i] ?? [])] }))
  return ok({
    phrase: seasonPhrase(values[values.length - 2] ?? [], values[values.length - 1] ?? []),
    // 그림은 올해 · 작년 두 선, 재작년은 표에만(AC-10035.2)
    viz: { kind: 'lines', labels, series: series.slice(-2), unit: '건' },
    table: {
      head: ['달', ...series.map((s) => s.name)],
      rows: labels.map((label, m) => [label, ...series.map((s) => (s.values[m] === null || s.values[m] === undefined ? null : countText(s.values[m])))]),
      lefts: [0],
    },
  })
}

function c77(data: BoardData, ctx: BoardCtx): CardModel {
  const slice = data.slices.ops
  if (ctx.doc === null && ctx.rx.kind === 'all') return slice.season === null ? empty(NO_DATA) : seasonModel(slice.season.years, slice.season.values)
  const months = Object.values(slice.seasonBy)
  const key = rxKeyOf(ctx)
  const doc = docOf(ctx)
  if (key !== null && !knownRx(data, key, [...months.map((m) => m.byRx), ...(slice.visits === null ? [] : [slice.visits.byRx])])) return DIM_RX
  if (months.length === 0) return empty(data.notes.uisarang ? UISARANG : NOT_HERE)
  const year = Number(data.period.today.slice(0, 4))
  const current = data.period.today.slice(0, 7)
  const years = [year - 2, year - 1, year]
  const values = years.map((y) =>
    Array.from({ length: 12 }, (_, m) => {
      const month = `${y}-${String(m + 1).padStart(2, '0')}`
      const saved = month >= current ? undefined : slice.seasonBy[month]
      if (saved === undefined) return null
      if (key === null) return doc === null ? saved.all : (saved.byDoc[doc] ?? 0)
      return doc === null ? (saved.byRx[key] ?? 0) : (saved.byDocRx[doc]?.[key] ?? 0)
    }),
  )
  return seasonModel(years, values)
}

// ── 71 휴일 앞뒤 ──

const FEW_DAYS = 5
const HOLIDAY_CLOSED_TAG = '병원 휴진일 포함'
function c71(data: BoardData): CardModel {
  const rows = data.slices.ops.holiday
  if (rows === null) return empty(NO_DATA)
  const vs = (row: (typeof rows)[number]) => {
    if (row.key === 'usual' || row.vsUsual === null) return NO_RATE
    if (row.days < FEW_DAYS) return `날이 ${FEW_DAYS}일보다 적어 아직 몰라요`
    return row.vsUsual === 0 ? '0%' : `${row.vsUsual > 0 ? '+' : '−'}${Math.abs(row.vsUsual)}%`
  }
  const table: TableModel = {
    head: ['날', '날 수', '하루 평균 내원', '평소보다'],
    rows: rows.map((row) => [row.name, `${formatCount(row.days)}일`, row.average === null ? NO_RATE : countText(row.average), vs(row)]),
    lefts: [0],
  }
  const shown = rows.filter((row) => row.key !== 'usual' && row.days >= FEW_DAYS && row.vsUsual !== null)
  const top = shown.reduce<(typeof rows)[number] | null>((best, row) => (best === null || Math.abs(row.vsUsual!) > Math.abs(best.vsUsual!) ? row : best), null)
  const phrase =
    top === null ? null : top.vsUsual === 0 ? `${top.name}은 평소와 같아요` : `${top.name}은 평소보다 ${Math.abs(top.vsUsual!)}% ${top.vsUsual! > 0 ? '많아요' : '적어요'}`
  // 병원 정보 휴진일도 쉬는 날로 쳐서 셌으면 꼬리표(stats-restore AC-17711.1)
  const tags = data.slices.ops.holidayClosed === true ? [HOLIDAY_CLOSED_TAG] : []
  return ok({ phrase, viz: tableViz(table), table, tags })
}

// ── 93 · 94 예약 탭 ──

function calendarOf(slice: OpsSlice): Exclude<OpsSlice['calendar'], 'reading' | 'failed' | null> | BoardNote {
  const calendar = slice.calendar
  if (calendar === null) return NO_CAL
  if (calendar === 'failed') return READ_FAILED
  if (calendar === 'reading') return READING
  return calendar
}
const isNote = (value: object): value is BoardNote => Object.hasOwn(value, 'title')

/** 의사랑 예약으로 셌으면 까닭 · 셈 방법 글이 웹앱 예약 탭과 다르다(specs/uis-helper AC-18119.2) */
const byUis = (data: BoardData) => data.notes.uisCaps?.rsvGap !== undefined
const withBasis = (data: BoardData, compare: string | null) => (!byUis(data) ? compare : compare === null ? UIS_BASIS : `${compare}\n${UIS_BASIS}`)

type MonthCounts = { total: number; cancel: number; moved: number; noshow: number }
/** 93 마지막 다 찬 달 네 칸(예약 · 취소 비율 · 날짜 바꾼 비율 · 안 온 비율, 앞 달과 견줌) — 운영·예약 위 4칸 둘째가 '안 온 비율' 칸을 고른다(AC-10001.7) */
function lastMonthCells(last: MonthCounts | null, before: MonthCounts | null): Viz | null {
  if (last === null || last.total === 0) return null
  const rated = before !== null && before.total > 0 ? before : null
  const rate = (label: string, part: (m: MonthCounts) => number) => ({
    label,
    num: { value: pctOf(part(last), last.total), unit: '%' as const, digits: 1 as const },
    delta: rated === null ? null : deltaOf(pctOf(part(last), last.total), pctOf(part(rated), rated.total), '%', 'down', true),
  })
  return {
    kind: 'stat4',
    cells: [
      { label: '예약', num: { value: last.total, unit: '건', digits: 0 }, delta: before === null ? null : deltaOf(last.total, before.total, '건', 'up') },
      rate('취소 비율', (m) => m.cancel),
      rate('날짜 바꾼 비율', (m) => m.moved),
      rate('안 온 비율', (m) => m.noshow),
    ],
  }
}

/** 93 의사랑 예약: 예약 · 안 옴만 숫자다. 다 알지 못하는 달은 비우고, 의사랑에 없는 취소 · 날짜 바꿈은 0으로 적지 않는다 */
function c93Uis(all: readonly (MonthCounts & { month: string })[], known: readonly string[]): CardModel {
  if (known.length === 0) return empty({ tone: 'need', title: '한 달 치 예약이 다 있어야 보여요', text: '[자료 불러오기]로 한 달을 통째로 불러오면 그 달부터 보여요.' })
  const months = all.map((m) => ({ month: m.month, counts: known.includes(m.month) ? m : null }))
  const last = months.at(-2)?.counts ?? null
  const before = months.at(-3)?.counts ?? null
  const cells = lastMonthCells(last, before)
  return ok({
    num: last === null ? null : { value: last.total, unit: '건', digits: 0 },
    delta: last === null || before === null ? null : deltaOf(last.total, before.total, '건', 'up'),
    viz: { kind: 'bars', labels: months.map((m) => monthName(m.month)), values: months.map((m) => m.counts?.total ?? null), unit: '건', partialLast: true },
    alt: cells?.kind === 'stat4' ? { ...cells, cells: cells.cells.filter(({ label }) => label === '예약' || label === '안 온 비율') } : null,
    compare: `${last === null ? '' : `${monthName(all.at(-2)!.month)} 예약 가운데 안 옴 ${pctText(last.noshow, last.total)} · `}취소 · 날짜 바꿈은 의사랑에 없어요`,
    tags: ['집계 중'],
    table: {
      head: MONTH_HEAD,
      rows: months.map(({ month, counts }) => [
        monthName(month),
        counts === null ? null : countText(counts.total),
        NO_UIS_COLUMN,
        NO_UIS_COLUMN,
        counts === null ? null : countText(counts.noshow),
        NO_UIS_COLUMN,
        NO_UIS_COLUMN,
        counts === null ? null : pctText(counts.noshow, counts.total),
      ]),
      lefts: [0],
    },
  })
}

const MONTH_HEAD = ['달', '예약', '취소', '날짜 바꿈', '안 옴', '취소 비율', '날짜 바꾼 비율', '안 온 비율']

function c93(data: BoardData): CardModel {
  const calendar = calendarOf(data.slices.ops)
  if (isNote(calendar)) return empty(calendar)
  if (calendar.uis !== undefined) return c93Uis(calendar.months, calendar.uis)
  const months = calendar.months
  const last = months[months.length - 2] ?? null // 마지막 다 찬 달
  const before = months[months.length - 3] ?? null
  return ok({
    num: last === null ? null : { value: last.total, unit: '건', digits: 0 },
    delta: last === null || before === null ? null : deltaOf(last.total, before.total, '건', 'up'),
    viz: { kind: 'bars', labels: months.map((m) => monthName(m.month)), values: months.map((m) => m.total), unit: '건', partialLast: true },
    alt: lastMonthCells(last, before),
    compare:
      last === null
        ? null
        : `${monthName(last.month)} 예약 가운데 취소 ${pctText(last.cancel, last.total)} · 날짜 바꿈 ${pctText(last.moved, last.total)} · 안 옴 ${pctText(last.noshow, last.total)}`,
    tags: ['집계 중'],
    table: {
      head: MONTH_HEAD,
      rows: months.map((m) => [
        monthName(m.month),
        countText(m.total),
        countText(m.cancel),
        countText(m.moved),
        countText(m.noshow),
        pctText(m.cancel, m.total),
        pctText(m.moved, m.total),
        pctText(m.noshow, m.total),
      ]),
      lefts: [0],
    },
  })
}

function c94(data: BoardData): CardModel {
  const calendar = calendarOf(data.slices.ops)
  if (isNote(calendar)) return empty(calendar)
  if (calendar.kinds.length === 0) return empty(NO_CAL)
  const table: TableModel = {
    head: ['예약 종류', '예약', '취소', '안 온 비율'],
    rows: calendar.kinds.map((kind) => [kind.label, countText(kind.total), countText(kind.cancel), pctText(kind.noshow, kind.total)]),
    lefts: [0],
  }
  const rated = calendar.kinds.filter((kind) => kind.total > 0)
  const top = rated.reduce<(typeof rated)[number] | null>((best, kind) => (best === null || pctOf(kind.noshow, kind.total) > pctOf(best.noshow, best.total) ? kind : best), null)
  return ok({
    phrase: top === null || top.noshow === 0 ? null : `${top.label} 예약에서 안 온 비율이 가장 높아요 (${pctText(top.noshow, top.total)})`,
    viz: tableViz(table, true),
    table,
  })
}

// ── 97 · 98 · 96 예약 합계 ──

function apptNote(data: BoardData, slice: OpsSlice): BoardNote | null {
  if (data.notes.uisarang || !slice.board) return bitNote(data, slice)
  return slice.appts !== null ? null : byUis(data) ? NO_UIS_RSV : NO_CAL
}

function c97(data: BoardData, ctx: BoardCtx): CardModel {
  const slice = data.slices.ops
  const note = apptNote(data, slice)
  if (note !== null) return empty(note)
  const { visits, booked } = slice.appts!
  if (visits === 0) return empty(NO_DATA)
  const cur = pctOf(booked, visits)
  const prevAppts = slice.prevAppts
  const prev = prevAppts === null || prevAppts.visits === 0 ? null : pctOf(prevAppts.booked, prevAppts.visits)
  const yoy = ctx.cmp === 'yoy'
  const walkIn = visits - booked
  return ok({
    num: { value: cur, unit: '%', digits: 1 },
    delta: yoy ? null : deltaOf(cur, prev, '%', 'up', true),
    viz: {
      kind: 'donut',
      parts: [
        { name: '예약', value: booked },
        { name: '예약 없이 옴', value: walkIn },
      ],
    },
    compare: withBasis(data, yoy ? NO_YOY : prev === null ? null : `${data.period.prevName} ${prev.toFixed(1)}%에서 ${data.period.name} ${cur.toFixed(1)}%로`),
    table: {
      head: ['구분', '내원 (건)', '비율'],
      rows: [
        ['예약', countText(booked), pctText(booked, visits)],
        ['예약 없이 옴', countText(walkIn), pctText(walkIn, visits)],
      ],
      lefts: [0],
    },
  })
}

function c98(data: BoardData, ctx: BoardCtx): CardModel {
  const slice = data.slices.ops
  const note = apptNote(data, slice)
  if (note !== null) return empty(note)
  const appts = slice.appts!
  if (appts.lost === null) return empty(OLD_HELPER)
  const cur = Math.floor(appts.lost / MANWON)
  const prevLost = slice.prevAppts?.lost ?? null
  const prev = prevLost === null ? null : Math.floor(prevLost / MANWON)
  const yoy = ctx.cmp === 'yoy'
  const months = slice.lostMonths
  return ok({
    num: { value: cur, unit: '만원', digits: 0 },
    delta: yoy ? null : deltaOf(cur, prev, '만원', 'down'),
    viz: months === null ? null : { kind: 'spark', values: [...months.values], partialLast: true },
    compare: withBasis(data, yoy ? NO_YOY : `안 온 예약 ${countText(appts.noshow)}에 ${byUis(data) ? '온' : '같은 종류'} 예약 평균 진료비를 곱해 어림했어요`),
    table: {
      head: ['달', '놓친 매출'],
      rows: months === null ? [[data.period.name, `${formatCount(cur)}만원`]] : months.labels.map((label, i) => [label, months.values[i] === null ? null : `${formatCount(months.values[i]!)}만원`]),
      lefts: [0],
    },
  })
}

function c96(data: BoardData): CardModel {
  const slice = data.slices.ops
  const note = apptNote(data, slice)
  if (note !== null) return empty(note)
  const lead = slice.appts!.lead
  const total = sum(lead)
  if (total === 0) return empty(NO_DATA)
  const values = lead.map((n) => pctOf(n, total))
  const top = values.reduce((best, value, i) => (value > values[best]! ? i : best), 0)
  return ok({
    phrase: `${LEAD_PHRASE[top]}에 잡는 예약이 가장 많아요 (전체 예약의 ${values[top]!.toFixed(1)}%)`,
    viz: { kind: 'bars', labels: [...LEAD_NAMES], values, unit: '%', partialLast: false },
    table: { head: ['며칠 전에 잡았나', '예약 (건)', '비율'], rows: LEAD_NAMES.map((name, i) => [name, countText(lead[i] ?? 0), `${values[i]!.toFixed(1)}%`]), lefts: [0] },
  })
}

// ── 102 환자가 머문 시간(new-stay REQ-10905 · AC-10907.2) ──
// 원장님 · 처방 거르기는 따르지 않는다(registry에 r · d 없음 → 고르면 흐린 자리, 숫자 그대로, AC-10905.13).
// 가운데값은 버림 정수 분, 평균 = 합 ÷ 건수 버림, 1시간 넘게 = over ÷ n 소수 첫째까지 버림. 변화는 전체 칸만 두 기간 화면 숫자로(줄면 좋음)

const STAY_TYPES = ['전체', '신환', '90일초진', '재진'] as const
const STAY_WHO = ['환자', '신환', '90일초진 환자', '재진 환자'] as const
const STAY_HOURS = Array.from({ length: STAY_LAST_HOUR - STAY_FIRST_HOUR + 1 }, (_, i) => `${STAY_FIRST_HOUR + i}시`)
const STAY_MIN_BAR = 5 // 내원이 이보다 적은 칸은 막대 없음
const STAY_SUB = '큰 숫자는 가운데값이에요(절반은 이보다 빨리 갔어요)'
const STAY_TAIL2 = '접수부터 수납이 끝날 때까지예요. 수납 뒤 받는 물리치료 시간은 들어가지 않아요.'
const STAY_HEAD = ['환자', '가운데값(분)', '평균(분)', '건수', '1시간 넘게(%)']

export type StayView = {
  none: boolean
  sub: string
  cells: StayCellView[]
  kinds: StayKindView[]
  /** 꼬리 첫 줄(AC-10905.11) */
  tail: string
  table: TableModel
}

/** 화면 가운데값(버림 정수 분). 0건이면 null */
const shownMed = (type: StayTotals['types'][number] | undefined): number | null =>
  type === undefined || type.n === 0 || type.med === null ? null : Math.floor(type.med)
const barOf = (bar: StayBar | undefined): number | null => (bar === undefined || bar.n < STAY_MIN_BAR || bar.med === null ? null : Math.floor(bar.med))

function staySub(cur: number | null, prev: number | null, period: BoardPeriod, ctx: BoardCtx): string {
  if (ctx.cmp === 'yoy') return `${STAY_SUB} · ${NO_YOY}`
  if (cur === null || prev === null) return STAY_SUB
  const diff = cur - prev
  const name = period.prevName
  if (diff === 0) return `${STAY_SUB} · 전체는 ${name}${josa(name, '와/과')} 같아요`
  return `${STAY_SUB} · 전체는 ${name}보다 ${Math.abs(diff)}분 ${diff < 0 ? '줄었어요' : '늘었어요'}`
}

function stayTail(now: StayTotals): string {
  const counted = now.types[0]?.n ?? 0
  const drops = [
    now.noPay > 0 ? `수납 기록이 없거나 다른 날 수납한 ${countText(now.noPay)}` : '',
    now.noView > 0 ? `볼 코드가 없는 ${countText(now.noView)}` : '',
    now.withSkip > 0 ? `뺄 코드가 든 ${countText(now.withSkip)}` : '',
  ].filter((text) => text !== '')
  const head = `환자 내원 ${countText(now.all)} 가운데 ${countText(counted)}을 셌어요`
  return drops.length === 0 ? head : `${head} · ${drops.join(', ')}은 뺐어요`
}

/** 102 글 · 숫자 만들기(순수): 이 기간 · 견줄 기간 합계 + 기간 + 거르기(견주기만 봄) */
export function stayView(stay: { now: StayTotals; prev: StayTotals | null }, period: BoardPeriod, ctx: BoardCtx): StayView {
  const { now } = stay
  const prev = period.prev === null ? null : stay.prev
  const yoy = ctx.cmp === 'yoy'
  const cur = shownMed(now.types[0])
  const before = shownMed(prev?.types[0])
  const none = (now.types[0]?.n ?? 0) === 0
  const cells: StayCellView[] = none
    ? []
    : STAY_TYPES.map((name, k) => {
        const type = now.types[k]!
        return {
          name,
          med: shownMed(type),
          foot: type.n === 0 ? countText(0) : `평균 ${Math.floor(type.sum / type.n)}분 · ${countText(type.n)}`,
          delta: k === 0 && !yoy ? deltaOf(cur, before, '분', 'down') : null,
        }
      })
  const sunday = (now.days[0]?.[6]?.n ?? 0) >= STAY_MIN_BAR
  const dayLabels = WEEKDAYS.slice(0, sunday ? 7 : 6)
  const chart = (labels: readonly string[], bars: readonly StayBar[] | undefined): StayChartView => ({
    labels: [...labels],
    values: labels.map((_, i) => barOf(bars?.[i])),
  })
  const kinds: StayKindView[] = none
    ? []
    : STAY_TYPES.map((_, k) => {
        const { n, over } = now.types[k]!
        const label = `1시간 넘게 있었던 ${STAY_WHO[k]}`
        return {
          over: { label, pct: pctText(over, n), width: n === 0 ? 0 : pctOf(over, n), count: countText(over), tip: `${label} · ${countText(over)} / ${countText(n)}` },
          days: chart(dayLabels, now.days[k]),
          hours: chart(STAY_HOURS, now.hours[k]),
        }
      })
  return {
    none,
    sub: staySub(cur, before, period, ctx),
    cells,
    kinds,
    tail: stayTail(now),
    table: {
      head: [...STAY_HEAD],
      rows: STAY_TYPES.map((name, k) => {
        const type = now.types[k]!
        return [name, shownMed(type), type.n === 0 ? null : Math.floor(type.sum / type.n), type.n, type.n === 0 ? null : pctOf(type.over, type.n)]
      }),
      lefts: [0],
    },
  }
}

/** 코드 찾기 목록: 코드 · 이름 + 그 코드가 든 처방 묶음의 첫 이름 */
function stayCatalog(data: BoardData, slice: OpsSlice): StayCatalogRow[] {
  return slice.catalog.map(({ code, name }) => {
    const group = data.clinic.groups.find((one) => one.codes.some((item) => codeKey(item) === codeKey(code)))
    return { code, name, group: group?.name ?? '' }
  })
}

function c102(data: BoardData, ctx: BoardCtx): CardModel {
  const slice = data.slices.ops
  const stay = slice.stay
  if (data.notes.uisarang || !slice.board || stay === null) return empty(bitNote(data, slice))
  if (!stay.known || stay.now === null) return empty(OLD_HELPER)
  const now = stay.now
  const counted = now.types[0]?.n ?? 0
  if (now.all === 0 || (counted === 0 && now.noView + now.withSkip === 0)) return empty(NO_DATA)
  const view = stayView({ now, prev: stay.prev }, data.period, ctx)
  const card: StayCardData = { none: view.none, sub: view.sub, cells: view.cells, kinds: view.kinds, catalog: stayCatalog(data, slice) }
  return ok({
    viz: { kind: 'custom', key: 'c102', data: card, fallback: view.table },
    compare: view.none ? view.tail : `${view.tail}\n${STAY_TAIL2}`,
    table: view.table,
  })
}

export const MODELS: ModelMap = { c70, c102, c69, c75, c76, c77, c71, c97, c98, c93, c94, c96 }
