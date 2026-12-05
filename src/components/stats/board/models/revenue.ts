import { formatCount } from '@/components/charts/format'
import { formatManWon, formatWon } from '@/components/revenue/money'
import { docKey } from '@/lib/analytics/board/docKey'
import type { RevenueMain, RevenueMix, RevenueScope } from '@/lib/analytics/board/revenue'
import { compare } from '@/lib/revenue/summary'
import type { BoardCtx, BoardNote, CardModel, Delta, Num, NumUnit, RxPick, TableModel, Viz } from '@/types/statsBoard'
import type { BoardData, ModelFn, ModelMap } from '../collect'
import type { RevenueDays, RevenueDaySums, RevenuePairSums, RevenueSlice } from '../collect/revenue'

// 매출 탭 카드 모델 16개(spec stats-board REQ-10011, TASK-12): 항목 id → (BoardData, 거르기) → CardModel, 순수.
// - 거르기가 꺼져 있으면(전체) 1 · 5 · 15 · 2 · 3 · 8 · 10 · 11 · 7은 매출 날 줄 합(slice.days, 지금 revenueView와 같은 셈)을 쓴다
// - 처방 · 원장님을 고르면 이 기기 Worker 합계(slice.bit: 처방이 든 환자·날 진료비 · 접수 원장님)를 쓴다. 원장님 × 처방 코드는 나누지 않아 빈 자리다
// - 4 치료별 매출 · 10 결제 수단은 원장님별 금액이 없어(처방 금액 · 수납 수단은 날 합계뿐) 원장님을 고르면 흐리게 한다
// - 비율은 소수 첫째 자리 아래를 버리고, 금액은 원 단위 정수 그대로다(만 원 그림은 만 원 아래 버림)
// - 작년 같은 때는 매출 날 줄로 셀 수 있는 카드만 견주고, 나머지는 비교 줄이 '작년 같은 달과는 견줄 수 없어요'이고 변화가 없다

type Ok = Extract<CardModel, { kind: 'ok' }>
type Pair = RevenuePairSums & { name: string }
type Got<T> = T | { note: BoardNote }

const EPSILON = 1e-9
const DASH = '–'
const NO_YOY = '작년 같은 달과는 견줄 수 없어요'
const NO_COMPARE = '비교할 자료가 없어요'
const YOY_NAME = '작년 같은 때'
const NONE: BoardNote = { title: '', text: '자료 없음' }
const BIT_HERE: BoardNote = { title: '비트 PC에서 불러오면 보여요', text: '진료 줄은 서버에 저장하지 않아서, 비트 PC에서 불러온 화면에서만 볼 수 있어요.' }
const OLD_HELPER: BoardNote = { title: '', text: '도우미를 업데이트하면 보여요' }
const UISARANG: BoardNote = { title: '', text: '의사랑 의원은 셀 수 없어요' }
const NO_MATERIAL: BoardNote = { title: '', text: '재고 탭에 단가와 비트 코드를 적은 물품이 없어요' }
const WEEKDAY = ['월', '화', '수', '목', '금', '토', '일']
const SUNDAY = 6
const BAND_LABELS = ['1만 미만', '1~3만', '3~10만', '10만 넘게']
const SPREAD_LABELS = ['상위 10%', '상위 20%', '상위 50%']
const PRICE_LINES = 3
const UNIT_WORD = { day: '날', week: '주', month: '달' } as const
const REST_DETAIL = '진찰료·약·검사 등'

// ── 작은 도구 ────────────────────────────────────────────

const empty = (note: BoardNote): CardModel => ({ kind: 'empty', note })
const dimDoc: CardModel = { kind: 'dim', why: 'doc' }
const isNote = <T extends object>(value: Got<T>): value is { note: BoardNote } => 'note' in value
/** 소수 첫째 자리까지 0 쪽으로 버림(−0은 0) */
const floor1 = (x: number) => (Math.sign(x) * Math.trunc(Math.abs(x) * 10 + EPSILON)) / 10 || 0
const share = (part: number, whole: number) => floor1((part / whole) * 100)
const man = (won: number) => Math.trunc(won / 10_000) || 0
const num = (value: number, unit: NumUnit, digits: 0 | 1 = 0): Num => ({ value, unit, digits })
const pctText = (x: number) => `${x.toFixed(1)}%`
const countText = (n: number) => `${formatCount(n)}건`
const monthName = (label: string) => (/^\d{4}-\d{2}$/.test(label) ? `${Number(label.slice(5, 7))}월` : label)
const isAll = (ctx: BoardCtx) => ctx.doc === null && ctx.rx.kind === 'all'
const sum = (values: readonly number[]) => values.reduce((n, v) => n + v, 0)
const upper = (code: string) => code.trim().toUpperCase()

function moneyDelta(now: number, before: number): Delta {
  return { abs: now - before, pct: compare(now, before)?.rate ?? null, unit: '원', rate: false, better: 'up' }
}
function rateDelta(now: number, before: number, better: 'up' | 'down'): Delta {
  return { abs: floor1(now - before), pct: null, unit: '%', rate: true, better }
}

function ok(parts: Partial<Omit<Ok, 'kind' | 'table'>> & { table: TableModel }): CardModel {
  return { kind: 'ok', num: null, phrase: null, delta: null, viz: null, alt: null, compare: null, tags: [], ...parts }
}

const slice = (data: BoardData): RevenueSlice => data.slices.revenue

function bitNote(data: BoardData): BoardNote {
  if (data.notes.uisarang) return UISARANG
  if (data.notes.helperOld) return OLD_HELPER
  return BIT_HERE
}

const rxKey = (rx: RxPick): string | null => (rx.kind === 'group' ? rx.key : rx.kind === 'code' ? `code:${upper(rx.code)}` : null)

/** 처방 · 원장님 거르기에 맞는 Worker 갈래. 원장님 × 처방 코드는 나누지 않는다 */
function scopeOf(data: BoardData, ctx: BoardCtx): Got<RevenueScope> {
  const { bit } = slice(data)
  if (bit === null) return { note: bitNote(data) }
  const key = rxKey(ctx.rx)
  if (ctx.doc === null) return key === null ? bit.all : (bit.byRx[key] ?? { note: NONE })
  if (key === null) return bit.byDoc[docKey(ctx.doc)] ?? { note: NONE }
  if (ctx.rx.kind === 'code') return { note: NONE }
  return bit.byDocRx[docKey(ctx.doc)]?.[key] ?? { note: NONE }
}

/** 전체 · 원장님 갈래(구간 · 비급여 · 구성이 있는 쪽) */
function mainOf(data: BoardData, ctx: BoardCtx): Got<RevenueMain> {
  const { bit } = slice(data)
  if (bit === null) return { note: bitNote(data) }
  if (ctx.doc === null) return bit.all
  return bit.byDoc[docKey(ctx.doc)] ?? { note: NONE }
}

/** 매출 날 줄 비교 쌍: 바로 전 기간 또는 작년 같은 때(없으면 null) */
function pairOf(days: RevenueDays, ctx: BoardCtx): Pair | null {
  if (ctx.cmp === 'prev') return days.main
  return days.yoy === null ? null : { ...days.yoy, name: YOY_NAME }
}

const noPair = (ctx: BoardCtx) => (ctx.cmp === 'yoy' ? NO_YOY : NO_COMPARE)
/** Worker 갈래의 앞 기간(작년 같은 때는 Worker가 세지 않는다) */
const prevOf = (scope: RevenueScope, ctx: BoardCtx) => (ctx.cmp === 'prev' && scope.prev !== null && scope.prev.days > 0 ? scope.prev : null)

// 그룹 하나에 처방 코드가 드는지(대소문자 가리지 않음)
function groupOfCode(data: BoardData, code: string) {
  return data.clinic.groups.find((group) => group.codes.some((one) => upper(one) === upper(code))) ?? null
}
function pickedGroup(data: BoardData, rx: RxPick) {
  if (rx.kind === 'group') return data.clinic.groups.find((group) => group.key === rx.key) ?? null
  if (rx.kind === 'code') return groupOfCode(data, rx.code)
  return null
}

const nameTable = (rows: (string | number | null)[][]): TableModel => ({ head: ['항목', '값'], rows, lefts: [0] })

// ── 1 총매출·하루 평균 ────────────────────────────────────

function totalCells(total: number, days: number, pair: { now: { total: number; days: number }; before: { total: number; days: number } } | null): Viz {
  const daily = Math.floor(total / days)
  const dailyDelta = pair === null ? null : moneyDelta(Math.floor(pair.now.total / pair.now.days), Math.floor(pair.before.total / pair.before.days))
  return {
    kind: 'stat4',
    cells: [
      { label: '하루 평균', num: num(daily, '원'), delta: dailyDelta },
      { label: '진료한 날', num: num(days, '일'), delta: null },
    ],
  }
}

const c1: ModelFn = (data, ctx) => {
  if (isAll(ctx)) {
    const days = slice(data).days
    if (days === null || days.now.workDays === 0) return empty(NONE)
    const { total, workDays } = days.now
    const pair = pairOf(days, ctx)
    const daily = Math.floor(total / workDays)
    const pairDays = pair === null ? null : { now: { total: pair.now.total, days: pair.now.workDays }, before: { total: pair.before.total, days: pair.before.workDays } }
    return ok({
      num: num(total, '원'),
      phrase: `하루 평균 ${formatManWon(daily)} · 진료한 날 ${formatCount(workDays)}일`,
      delta: pair === null ? null : moneyDelta(pair.now.total, pair.before.total),
      viz: totalCells(total, workDays, pairDays),
      alt: { kind: 'spark', values: days.trend.values, partialLast: days.trend.partialLast },
      compare: pair === null ? noPair(ctx) : `${pair.name} ${formatManWon(pair.before.total)}`,
      table: nameTable([
        ['총매출', formatWon(total)],
        ['하루 평균', formatWon(daily)],
        ['진료한 날', `${formatCount(workDays)}일`],
      ]),
    })
  }
  const scope = scopeOf(data, ctx)
  if (isNote(scope)) return empty(scope.note)
  if (scope.days === 0) return empty(NONE)
  const prev = prevOf(scope, ctx)
  const daily = Math.floor(scope.rev / scope.days)
  return ok({
    num: num(scope.rev, '원'),
    phrase: `하루 평균 ${formatManWon(daily)} · 진료한 날 ${formatCount(scope.days)}일`,
    delta: prev === null ? null : moneyDelta(scope.rev, prev.rev),
    viz: totalCells(scope.rev, scope.days, prev === null ? null : { now: { total: scope.rev, days: scope.days }, before: { total: prev.rev, days: prev.days } }),
    alt: { kind: 'spark', values: scope.trend.map(man), partialLast: data.period.partial },
    compare: prev === null ? noPair(ctx) : `${data.period.prevName} ${formatManWon(prev.rev)}`,
    table: nameTable([
      ['매출', formatWon(scope.rev)],
      ['하루 평균', formatWon(daily)],
      ['진료한 날', `${formatCount(scope.days)}일`],
    ]),
  })
}

// ── 5 건당 진료비 ─────────────────────────────────────────

const c5: ModelFn = (data, ctx) => {
  if (isAll(ctx)) {
    const days = slice(data).days
    const value = days?.now.perVisit ?? null
    if (days === null || value === null) return empty(NONE)
    const pair = pairOf(days, ctx)
    const before = pair?.before.perVisit ?? null
    const nowSide = pair?.now.perVisit ?? null
    const compared = pair !== null && before !== null && nowSide !== null
    return ok({
      num: num(value, '원'),
      delta: compared ? moneyDelta(nowSide, before) : null,
      viz: { kind: 'spark', values: days.perVisitTrend, partialLast: days.trend.partialLast },
      compare: compared ? `${pair.name} ${formatWon(before)} → ${days.name} ${formatWon(value)}` : noPair(ctx),
      table: nameTable([
        ['건당 진료비', formatWon(value)],
        ['접수', days.now.visits === null ? DASH : countText(days.now.visits)],
      ]),
    })
  }
  const scope = scopeOf(data, ctx)
  if (isNote(scope)) return empty(scope.note)
  if (scope.visits === 0) return empty(NONE)
  const value = Math.floor(scope.rev / scope.visits)
  const prev = prevOf(scope, ctx)
  const before = prev === null || prev.visits === 0 ? null : Math.floor(prev.rev / prev.visits)
  return ok({
    num: num(value, '원'),
    delta: before === null ? null : moneyDelta(value, before),
    compare: before === null ? noPair(ctx) : `${data.period.prevName} ${formatWon(before)} → ${data.period.name} ${formatWon(value)}`,
    table: nameTable([
      ['건당 진료비', formatWon(value)],
      ['내원', countText(scope.visits)],
    ]),
  })
}

// ── 15 진료 1시간당 매출 ──────────────────────────────────

const openMinutes = (wdDays: readonly number[], hours: readonly number[]) => sum(wdDays.map((days, i) => days * (hours[i] ?? 0)))
const perHour = (total: number, minutes: number) => Math.floor((total * 60) / minutes)

const c15: ModelFn = (data, ctx) => {
  const { hours } = slice(data)
  let now: { total: number; wdDays: number[] }
  let before: { total: number; wdDays: number[] } | null
  let name: string
  if (ctx.doc === null) {
    const days = slice(data).days
    if (days === null) return empty(NONE)
    const pair = pairOf(days, ctx)
    now = { total: days.now.total, wdDays: days.now.wdDays }
    before = pair === null ? null : { total: pair.before.total, wdDays: pair.before.wdDays }
    name = pair?.name ?? ''
  } else {
    const scope = scopeOf(data, ctx)
    if (isNote(scope)) return empty(scope.note)
    const prev = prevOf(scope, ctx)
    now = { total: scope.rev, wdDays: scope.wdDays }
    before = prev === null ? null : { total: prev.rev, wdDays: prev.wdDays }
    name = data.period.prevName
  }
  if (hours === null) return empty(NONE)
  const minutes = openMinutes(now.wdDays, hours)
  if (minutes <= 0) return empty(NONE)
  const value = perHour(now.total, minutes)
  const beforeMinutes = before === null ? 0 : openMinutes(before.wdDays, hours)
  const beforeValue = before === null || beforeMinutes <= 0 ? null : perHour(before.total, beforeMinutes)
  const base = `진료시간 ${formatCount(Math.floor(minutes / 60))}시간 기준`
  return ok({
    num: num(value, '원'),
    delta: beforeValue === null ? null : moneyDelta(value, beforeValue),
    compare: beforeValue === null ? (ctx.cmp === 'yoy' ? `${base} · ${NO_YOY}` : base) : `${base} · ${name} ${formatWon(beforeValue)}`,
    table: nameTable([
      ['1시간당 매출', formatWon(value)],
      ['매출', formatWon(now.total)],
      ['진료시간', `${formatCount(Math.floor(minutes / 60))}시간 ${minutes % 60}분`],
    ]),
  })
}

// ── 2 매출 추이 ──────────────────────────────────────────

function trendCard(labels: string[], values: (number | null)[], unit: keyof typeof UNIT_WORD, partialLast: boolean, lead: string | null, compareText: string | null): CardModel {
  const shown = labels.map(monthName)
  let top = -1
  values.forEach((value, i) => {
    if (value !== null && (top < 0 || value > (values[top] ?? 0))) top = i
  })
  const best = top < 0 ? null : `가장 높은 ${UNIT_WORD[unit]} ${shown[top]} ${formatCount(values[top] ?? 0)}만 원`
  const phrase = [lead, best].filter((part) => part !== null).join(' · ')
  return ok({
    phrase: phrase === '' ? null : phrase,
    viz: { kind: 'bars', labels: shown, values, unit: '만원', partialLast },
    alt: { kind: 'lines', labels: shown, series: [{ name: '매출', values }], unit: '만원' },
    compare: compareText,
    table: { head: [UNIT_WORD[unit], '매출(만원)'], rows: shown.map((label, i) => [label, values[i] ?? DASH]), lefts: [0] },
    tags: partialLast ? ['집계 중'] : [],
  })
}

const c2: ModelFn = (data, ctx) => {
  if (isAll(ctx)) {
    const days = slice(data).days
    if (days === null || days.now.workDays === 0) return empty(NONE)
    const pair = pairOf(days, ctx)
    const { trend } = days
    const lead = `하루 평균 ${formatManWon(Math.floor(days.now.total / days.now.workDays))}`
    const compareText = pair === null ? (ctx.cmp === 'yoy' ? NO_YOY : null) : `${pair.name} ${formatManWon(pair.before.total)}`
    return trendCard(trend.labels, trend.values, trend.unit, trend.partialLast, lead, compareText)
  }
  const scope = scopeOf(data, ctx)
  if (isNote(scope)) return empty(scope.note)
  const { bit } = slice(data)
  if (bit === null) return empty(bitNote(data))
  const prev = prevOf(scope, ctx)
  const lead = scope.days > 0 ? `하루 평균 ${formatManWon(Math.floor(scope.rev / scope.days))}` : null
  const compareText = ctx.cmp === 'yoy' ? NO_YOY : prev === null ? null : `${data.period.prevName} ${formatManWon(prev.rev)}`
  return trendCard(bit.labels, scope.trend.map(man), bit.unit, data.period.partial, lead, compareText)
}

// ── 3 급여·비급여·기타 ────────────────────────────────────

type Split = NonNullable<RevenueDaySums['split']>
const splitShares = (split: Split) => ({
  covered: share(split.covered, split.splitTotal),
  noncovered: share(split.noncovered, split.splitTotal),
  other: share(split.other, split.splitTotal),
})

const c3: ModelFn = (data, ctx) => {
  if (ctx.doc !== null) return c3Doc(data, ctx, ctx.doc)
  const days = slice(data).days
  const split = days?.now.split ?? null
  if (days === null || split === null) return empty(NONE)
  const now = splitShares(split)
  const pair = pairOf(days, ctx)
  // 이 기간이나 비교 기간에 나눔을 못 한 날이 있으면 견주지 않는다(revenueView 급여·비급여·기타 탭과 같다)
  const beforeSplit = pair !== null && days.now.noSplit === 0 && pair.now.noSplit === 0 && pair.before.noSplit === 0 ? pair.before.split : null
  const before = beforeSplit === null ? null : splitShares(beforeSplit)
  const cell = (label: string, value: number, old: number | null) => ({ label, num: num(value, '%', 1), delta: old === null ? null : rateDelta(value, old, 'up') })
  const row = (label: string, amount: number) => [label, formatManWon(amount), pctText(share(amount, split.splitTotal))]
  return ok({
    phrase: `비급여 ${pctText(now.noncovered)}`,
    delta: before === null ? null : rateDelta(now.noncovered, before.noncovered, 'up'),
    viz: {
      kind: 'stat4',
      cells: [cell('급여', now.covered, before?.covered ?? null), cell('비급여', now.noncovered, before?.noncovered ?? null), cell('기타', now.other, before?.other ?? null)],
    },
    alt: {
      kind: 'donut',
      parts: [
        { name: '공단부담', value: split.insurer },
        { name: '본인부담', value: split.selfPay },
        { name: '비급여', value: split.noncovered },
        { name: '기타', value: split.other },
      ],
    },
    compare: before === null || pair === null ? (ctx.cmp === 'yoy' ? NO_YOY : null) : `${pair.name} 비급여 ${pctText(before.noncovered)}`,
    table: {
      head: ['나눔', '매출', '몫'],
      rows: [
        row('급여', split.covered),
        row('공단부담', split.insurer),
        row('본인부담', split.selfPay),
        row('비급여', split.noncovered),
        row('기타', split.other),
        ['합계', formatManWon(split.splitTotal), '100.0%'],
      ],
      lefts: [0],
    },
  })
}

// 원장님을 고르면 Worker 비급여 합(도우미 0.18.0 v7) ÷ 그 원장님 매출. 급여 · 기타는 나누지 못한다
function c3Doc(data: BoardData, ctx: BoardCtx, doc: string): CardModel {
  const { bit } = slice(data)
  if (bit === null) return empty(bitNote(data))
  const main = bit.byDoc[docKey(doc)]
  if (main === undefined) return empty(NONE)
  if (main.nonPay === null) return empty(OLD_HELPER)
  if (main.rev <= 0) return empty(NONE)
  const nonPay = share(main.nonPay, main.rev)
  const rest = share(main.rev - main.nonPay, main.rev)
  return ok({
    phrase: `비급여 ${pctText(nonPay)}`,
    viz: {
      kind: 'stat4',
      cells: [
        { label: '비급여', num: num(nonPay, '%', 1), delta: null },
        { label: '급여·기타', num: num(rest, '%', 1), delta: null },
      ],
    },
    compare: ctx.cmp === 'yoy' ? NO_YOY : `비급여 ${formatManWon(main.nonPay)} ÷ 매출 ${formatManWon(main.rev)}`,
    table: {
      head: ['나눔', '매출', '몫'],
      rows: [
        ['비급여', formatManWon(main.nonPay), pctText(nonPay)],
        ['급여·기타', formatManWon(main.rev - main.nonPay), pctText(rest)],
        ['합계', formatManWon(main.rev), '100.0%'],
      ],
      lefts: [0],
    },
  })
}

// ── 4 치료별 매출 ────────────────────────────────────────

const c4: ModelFn = (data, ctx) => {
  if (ctx.doc !== null) return dimDoc
  const lines = slice(data).treatments
  if (lines === null || lines.length === 0) return empty(NONE)
  const whole = sum(lines.map((line) => line.amount ?? 0))
  const text = (amount: number | null) => (amount === null ? DASH : formatManWon(amount))
  const shareOf = (amount: number | null) => (amount === null || whole <= 0 ? DASH : pctText(share(amount, whole)))
  const group = pickedGroup(data, ctx.rx)
  let phrase: string | null = null
  if (ctx.rx.kind === 'code') {
    const picked = ctx.rx.code.trim()
    const code = slice(data).codes.find((one) => one.code === `code:${upper(picked)}`)
    phrase = code === undefined ? `처방 ${picked} 금액이 없어요` : `처방 ${picked} ${formatManWon(code.amount)}`
    if (group !== null) phrase = `${phrase} · ${group.name} 묶음`
  } else if (group !== null) {
    const line = lines.find((one) => one.key === group.key)
    phrase = line === undefined ? `${group.name} 처방 금액이 없어요` : `${group.name} ${text(line.amount)} · ${shareOf(line.amount)}`
  } else {
    const top = lines.find((line) => !line.rest && line.amount !== null)
    phrase = top === undefined ? null : `가장 많은 묶음 ${top.name} · ${shareOf(top.amount)}`
  }
  return ok({
    phrase,
    viz: { kind: 'hbars', rows: lines.map((line) => ({ label: line.name, value: line.amount ?? 0, text: text(line.amount) })) },
    compare: ctx.cmp === 'yoy' ? NO_YOY : null,
    table: {
      head: ['처방 묶음', '매출', '몫', '처방'],
      rows: lines.map((line) => [line.name, text(line.amount), shareOf(line.amount), line.rest ? REST_DETAIL : `${formatCount(line.count)}번`]),
      lefts: [0],
      rowKeys: lines.map((line) => line.key),
    },
  })
}

// ── 9 처방 단가 추이 ─────────────────────────────────────

const c9: ModelFn = (data, ctx) => {
  const { prices, codes } = slice(data)
  if (prices === null) return empty(NONE)
  const amountOf = (code: string) => codes.find((one) => one.code === code)?.amount ?? 0
  const group = ctx.rx.kind === 'group' ? pickedGroup(data, ctx.rx) : null
  const wanted =
    ctx.rx.kind === 'code' ? new Set([`code:${upper(ctx.rx.code)}`]) : group === null ? null : new Set(group.codes.map((code) => `code:${upper(code)}`))
  const series = prices.series
    .filter((line) => (wanted === null || wanted.has(line.code)) && line.values.some((value) => value !== null))
    .sort((a, b) => amountOf(b.code) - amountOf(a.code))
    .slice(0, PRICE_LINES)
  if (series.length === 0) return empty(NONE)
  const labels = prices.months.map(monthName)
  const first = series[0]
  const known = first.values.filter((value): value is number => value !== null)
  const start = known[0]
  const end = known.at(-1) ?? start
  const change = known.length >= 2 && start > 0 ? floor1(((end - start) / start) * 100) : null
  return ok({
    phrase: change === null ? `${first.name} 1건 평균 ${formatWon(end)}` : `${first.name} 1건 평균 ${change >= 0 ? '▲' : '▼'} ${Math.abs(change).toFixed(1)}%`,
    viz: { kind: 'lines', labels, series: series.map((line) => ({ name: line.name, values: line.values })), unit: '원' },
    compare: ctx.cmp === 'yoy' ? NO_YOY : null,
    table: {
      head: ['달', ...series.map((line) => line.name)],
      rows: labels.map((label, i) => [label, ...series.map((line) => (line.values[i] === null ? DASH : formatWon(line.values[i] ?? 0)))]),
      lefts: [0],
    },
    tags: prices.partialLast ? ['집계 중'] : [],
  })
}

// ── 14 1회 진료비 구간 ───────────────────────────────────

const c14: ModelFn = (data, ctx) => {
  const main = mainOf(data, ctx)
  if (isNote(main)) return empty(main.note)
  const { counts: visits, amounts } = main.bands
  const allVisits = sum(visits)
  if (allVisits === 0) return empty(NONE)
  const allAmounts = sum(amounts)
  const amountShare = (i: number) => (allAmounts > 0 ? pctText(share(amounts[i], allAmounts)) : DASH)
  return ok({
    phrase: `3만 원 아래 ${pctText(share(visits[0] + visits[1], allVisits))}`,
    viz: { kind: 'bars', labels: BAND_LABELS, values: visits, unit: '건', partialLast: false },
    compare: ctx.cmp === 'yoy' ? NO_YOY : allAmounts > 0 ? `매출 몫: ${BAND_LABELS.map((label, i) => `${label} ${amountShare(i)}`).join(' · ')}` : null,
    table: {
      head: ['구간', '내원', '매출', '매출 몫'],
      rows: BAND_LABELS.map((label, i) => [label, countText(visits[i]), formatManWon(amounts[i]), amountShare(i)]),
      lefts: [0],
    },
  })
}

// ── 7 매출 증감 원인 나누기 ───────────────────────────────

type Causes = { visitEffect: number; perEffect: number; mixEffect: number }

/**
 * 내원 효과 = (내원₁ − 내원₀) × 건당₀, 구성 효과 = Σ묶음 (몫₁ − 몫₀) × 내원₁ × 묶음 건당₀(앞 기간에 없던 묶음은 건당₀),
 * 건당 효과 = 매출₁ − 매출₀ − 내원 효과 − 구성 효과. 효과는 원 아래를 0 쪽으로 버리고, 건당 효과가 나머지를 받아 세 값의 합이 매출 차이와 원 단위로 같다
 */
function causesOf(R1: number, R0: number, V1: number, V0: number, mix: RevenueMix, prevMix: RevenueMix): Causes {
  const p0 = R0 / V0
  const visitEffect = Math.trunc((V1 - V0) * p0) || 0
  const s1 = sum(Object.values(mix).map(([visits]) => visits))
  const s0 = sum(Object.values(prevMix).map(([visits]) => visits))
  let mixRaw = 0
  if (s1 > 0 && s0 > 0) {
    for (const key of new Set([...Object.keys(mix), ...Object.keys(prevMix)])) {
      const share1 = (mix[key]?.[0] ?? 0) / s1
      const share0 = (prevMix[key]?.[0] ?? 0) / s0
      const before = prevMix[key]
      const p0g = before !== undefined && before[0] > 0 ? before[1] / before[0] : p0
      mixRaw += (share1 - share0) * V1 * p0g
    }
  }
  const mixEffect = Math.trunc(mixRaw) || 0
  return { visitEffect, mixEffect, perEffect: R1 - R0 - visitEffect - mixEffect }
}

const SUBJECT: Record<string, string> = { '환자 수': '환자 수가', '건당 진료비': '건당 진료비가', '치료 구성': '치료 구성이' }
const signed = (won: number) => `${won > 0 ? '+' : ''}${formatWon(won)}`

const c7: ModelFn = (data, ctx) => {
  const { bit, days } = slice(data)
  if (bit === null) return empty(bitNote(data))
  let side: { R1: number; R0: number; V1: number; V0: number; mix: RevenueMix; prevMix: RevenueMix; nowName: string; beforeName: string }
  if (ctx.doc === null) {
    const main = days?.main ?? null
    const V1 = main?.now.visits ?? null
    const V0 = main?.before.visits ?? null
    if (days === null || main === null || V1 === null || V0 === null || bit.all.prevMix === null) return empty(NONE)
    side = { R1: main.now.total, R0: main.before.total, V1, V0, mix: bit.all.mix, prevMix: bit.all.prevMix, nowName: days.name, beforeName: main.name }
  } else {
    const doc = bit.byDoc[docKey(ctx.doc)]
    if (doc === undefined || doc.prev === null || doc.prevMix === null) return empty(NONE)
    side = { R1: doc.rev, R0: doc.prev.rev, V1: doc.visits, V0: doc.prev.visits, mix: doc.mix, prevMix: doc.prevMix, nowName: data.period.name, beforeName: data.period.prevName }
  }
  if (side.V0 <= 0) return empty(NONE)
  const { R1, R0 } = side
  const causes = causesOf(R1, R0, side.V1, side.V0, side.mix, side.prevMix)
  const steps = [
    { label: side.beforeName, value: R0 },
    { label: '환자 수', value: causes.visitEffect },
    { label: '건당 진료비', value: causes.perEffect },
    { label: '치료 구성', value: causes.mixEffect },
    { label: side.nowName, value: R1 },
  ]
  const big = steps.slice(1, 4).reduce((a, b) => (Math.abs(b.value) > Math.abs(a.value) ? b : a))
  const yoy = ctx.cmp === 'yoy'
  return ok({
    phrase: big.value === 0 ? '매출이 그대로예요' : `${SUBJECT[big.label]} 가장 크게 ${big.value > 0 ? '올렸어요' : '내렸어요'} (${big.value > 0 ? '+' : '−'}${formatManWon(Math.abs(big.value))})`,
    delta: yoy ? null : moneyDelta(R1, R0),
    viz: { kind: 'waterfall', steps },
    compare: yoy ? NO_YOY : `${side.beforeName} ${formatManWon(R0)} → ${side.nowName} ${formatManWon(R1)}`,
    table: {
      head: ['단계', '금액'],
      rows: steps.map((step, i) => [step.label, i === 0 || i === steps.length - 1 ? formatWon(step.value) : signed(step.value)]),
      lefts: [0],
    },
  })
}

// ── 8 요일별 매출·건당 ───────────────────────────────────

const c8: ModelFn = (data, ctx) => {
  let week: { wdDays: number[]; wdRev: number[]; wdVisits: number[]; wdPv: number[] }
  if (isAll(ctx)) {
    const days = slice(data).days
    if (days === null) return empty(NONE)
    week = { wdDays: days.now.wdDays, wdRev: days.now.wdRev, wdVisits: days.now.wdVisits, wdPv: days.now.wdPvRev }
  } else {
    const scope = scopeOf(data, ctx)
    if (isNote(scope)) return empty(scope.note)
    week = { wdDays: scope.wdDays, wdRev: scope.wdRev, wdVisits: scope.wdVisits, wdPv: scope.wdRev }
  }
  if (week.wdRev.every((value) => value === 0) && week.wdVisits.every((value) => value === 0)) return empty(NONE)
  const shown = WEEKDAY.map((_, i) => i).filter((i) => i !== SUNDAY || week.wdDays[SUNDAY] > 0)
  const perOf = (i: number) => (week.wdVisits[i] > 0 ? Math.floor(week.wdPv[i] / week.wdVisits[i]) : null)
  const top = shown.reduce((a, b) => (week.wdRev[b] > week.wdRev[a] ? b : a))
  const pers = shown.flatMap((i) => {
    const value = perOf(i)
    return value === null ? [] : [{ i, value }]
  })
  const low = pers.length === 0 ? null : pers.reduce((a, b) => (b.value < a.value ? b : a))
  return ok({
    phrase: `${WEEKDAY[top]}요일 ${formatManWon(week.wdRev[top])}이 가장 많아요`,
    viz: { kind: 'bars', labels: shown.map((i) => WEEKDAY[i]), values: shown.map((i) => man(week.wdRev[i])), unit: '만원', partialLast: false },
    compare: ctx.cmp === 'yoy' ? NO_YOY : low === null ? null : `건당 진료비는 ${WEEKDAY[low.i]}요일이 가장 낮아요 (${formatWon(low.value)})`,
    table: {
      head: ['요일', '매출', '내원', '건당 진료비'],
      rows: shown.map((i) => {
        const per = perOf(i)
        return [WEEKDAY[i], formatManWon(week.wdRev[i]), countText(week.wdVisits[i]), per === null ? DASH : formatWon(per)]
      }),
      lefts: [0],
    },
  })
}

// ── 74 시간대별 매출 ─────────────────────────────────────

const c74: ModelFn = (data, ctx) => {
  const scope = scopeOf(data, ctx)
  if (isNote(scope)) return empty(scope.note)
  const { hourRev } = scope
  const first = hourRev.findIndex((value) => value !== 0)
  if (first < 0) return empty(NONE)
  const last = hourRev.length - 1 - [...hourRev].reverse().findIndex((value) => value !== 0)
  const hours = Array.from({ length: last - first + 1 }, (_, i) => first + i)
  const top = hours.reduce((a, b) => (hourRev[b] > hourRev[a] ? b : a))
  return ok({
    phrase: `${top}시대가 가장 높아요 · ${formatManWon(hourRev[top])}`,
    viz: { kind: 'bars', labels: hours.map(String), values: hours.map((h) => man(hourRev[h])), unit: '만원', partialLast: false },
    compare: ctx.cmp === 'yoy' ? NO_YOY : null,
    table: { head: ['시', '매출'], rows: hours.map((h) => [`${h}시`, formatManWon(hourRev[h])]), lefts: [0] },
  })
}

// ── 13 매출 쏠림 ─────────────────────────────────────────

const c13: ModelFn = (data, ctx) => {
  const { bit } = slice(data)
  if (bit === null) return empty(bitNote(data))
  const { spread } = bit
  if (spread === null || spread.total <= 0) return empty(NONE)
  const rows = [
    ...SPREAD_LABELS.map((label, i) => {
      const value = share(spread.top[i], spread.total)
      return { label, value, text: pctText(value), max: 100 }
    }),
    { label: '전체', value: 100, text: pctText(100), max: 100 },
  ]
  return ok({
    phrase: `상위 10% 환자가 매출의 ${rows[0].text}`,
    viz: { kind: 'hbars', rows },
    compare: ctx.cmp === 'yoy' ? NO_YOY : `환자 ${formatCount(spread.patients)}명 기준 · 상위 10% = ${formatCount(Math.ceil(spread.patients / 10))}명`,
    table: { head: ['환자', '매출 몫'], rows: rows.map((row) => [row.label, row.text]), lefts: [0] },
  })
}

// ── 10 결제 수단 비율 · 11 미수금 받은 돈 ──────────────────

const payTotal = (pay: NonNullable<RevenueDaySums['pay']>) => pay.card + pay.transfer + pay.cash

const c10: ModelFn = (data, ctx) => {
  if (ctx.doc !== null) return dimDoc
  const days = slice(data).days
  const pay = days?.now.pay ?? null
  if (days === null || pay === null || payTotal(pay) <= 0) return empty(NONE)
  const whole = payTotal(pay)
  const card = share(pay.card, whole)
  const pair = pairOf(days, ctx)
  const old = pair?.before.pay ?? null
  const before = pair === null || old === null || payTotal(old) <= 0 ? null : share(old.card, payTotal(old))
  const parts = [
    { name: '카드', value: pay.card },
    { name: '계좌', value: pay.transfer },
    { name: '현금', value: pay.cash },
  ]
  return ok({
    num: num(card, '%', 1),
    phrase: `카드 ${pctText(card)}`,
    delta: before === null ? null : rateDelta(card, before, 'up'),
    viz: { kind: 'donut', parts },
    compare: before === null || pair === null ? (ctx.cmp === 'yoy' ? NO_YOY : null) : `${pair.name} 카드 ${pctText(before)}`,
    table: { head: ['수단', '금액', '몫'], rows: parts.map((part) => [part.name, formatManWon(part.value), pctText(share(part.value, whole))]), lefts: [0] },
  })
}

const c11: ModelFn = (data, ctx) => {
  const days = slice(data).days
  const value = days?.now.receivable ?? null
  if (days === null || value === null) return empty(NONE)
  const pair = pairOf(days, ctx)
  const before = pair?.before.receivable ?? null
  return ok({
    num: num(value, '원'),
    delta: before === null ? null : moneyDelta(value, before),
    compare: before === null || pair === null ? noPair(ctx) : `${pair.name} ${formatManWon(before)}`,
    table: nameTable([['받은 미수금', formatWon(value)]]),
  })
}

// ── 17 매출 대비 인건비율 ─────────────────────────────────

const c17: ModelFn = (data, ctx) => {
  const { labor } = slice(data)
  const now = labor?.now ?? null
  if (labor === null || now === null || now.rev <= 0) return empty(NONE)
  const value = share(now.pay, now.rev)
  const before = ctx.cmp === 'prev' && labor.before !== null && labor.before.rev > 0 ? share(labor.before.pay, labor.before.rev) : null
  const months = now.months.map(monthName).join('·')
  return ok({
    num: num(value, '%', 1),
    delta: before === null ? null : rateDelta(value, before, 'down'),
    compare: ctx.cmp === 'yoy' ? NO_YOY : `급여 ${formatManWon(now.pay)} ÷ 매출 ${formatManWon(now.rev)} (${months})`,
    table: { head: ['달', '급여', '매출', '인건비율'], rows: [[months, formatManWon(now.pay), formatManWon(now.rev), pctText(value)]], lefts: [0] },
  })
}

// ── 16 치료별 재료 원가율 ─────────────────────────────────

/** 특수 부품 c16:cost가 받는 자료(custom/revenue.tsx) */
export type CostRow = { key: string; name: string; amount: string; cost: string; rate: number }
export type CostData = { rows: CostRow[]; picked: string | null }

const c16: ModelFn = (data, ctx) => {
  const { material } = slice(data)
  if (material === null) return empty(NONE)
  if (material.length === 0) return empty(NO_MATERIAL)
  const rows: CostRow[] = material.map((line) => ({
    key: line.key,
    name: line.name,
    amount: formatManWon(line.amount),
    cost: formatManWon(line.cost),
    rate: share(line.cost, line.amount),
  }))
  const group = pickedGroup(data, ctx.rx)
  const picked = group?.key ?? null
  const pickedRow = rows.find((row) => row.key === picked)
  const phrase =
    group === null
      ? `${rows[0].name} 원가율 ${pctText(rows[0].rate)}가 가장 높아요`
      : pickedRow === undefined
        ? `${group.name} 묶음은 단가를 적은 물품이 없어요`
        : `${pickedRow.name} 원가율 ${pctText(pickedRow.rate)}`
  const fallback: TableModel = {
    head: ['처방 묶음', '매출', '재료 원가', '원가율'],
    rows: rows.map((row) => [row.name, row.amount, row.cost, pctText(row.rate)]),
    lefts: [0],
    rowKeys: rows.map((row) => row.key),
  }
  const costData: CostData = { rows, picked }
  return ok({
    phrase,
    viz: { kind: 'custom', key: 'c16:cost', data: costData, fallback },
    compare: ctx.cmp === 'yoy' ? NO_YOY : `재고 탭에 단가를 적은 ${formatCount(rows.length)}개 묶음만 셈`,
    table: fallback,
  })
}

export const MODELS: ModelMap = { c1, c5, c15, c2, c3, c4, c9, c14, c7, c8, c74, c13, c10, c11, c17, c16 }
