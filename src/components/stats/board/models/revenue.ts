import { formatCount } from '@/components/charts/format'
import { formatManWon, formatWon } from '@/components/revenue/money'
import { docKey } from '@/lib/analytics/board/docKey'
import { SPREAD_SHARES, type RevenueMain, type RevenueMix, type RevenueScope } from '@/lib/analytics/board/revenue'
import { compare } from '@/lib/revenue/summary'
import type { BoardCtx, BoardNote, CardModel, Delta, Num, NumUnit, RxPick, TableModel, Viz } from '@/types/statsBoard'
import type { BoardData, ModelFn, ModelMap } from '../collect'
import type { RevenueDays, RevenueDaySums, RevenuePairSums, RevenueSlice } from '../collect/revenue'
import { deltaText, MINUS } from '../format'
import { josa } from '../periods'
import { yearAgoOf } from '../yearAgo'

// 매출 탭 카드 모델 16개(spec stats-board REQ-10011, TASK-12): 항목 id → (BoardData, 거르기) → CardModel, 순수.
// - 거르기가 꺼져 있으면(전체) 1 · 5 · 15 · 2 · 3 · 8 · 10 · 11 · 7은 매출 날 줄 합(slice.days, 지금 revenueView와 같은 셈)을 쓴다
// - 처방 · 원장님을 고르면 이 기기 Worker 합계(slice.bit: 처방이 든 환자·날 진료비 · 접수 원장님)를 쓴다. 원장님 × 처방 코드는 나누지 않아 빈 자리다
// - 4 치료별 매출 · 10 결제 수단은 원장님별 금액이 없어(처방 금액 · 수납 수단은 날 합계뿐) 원장님을 고르면 흐리게 한다
// - 비율은 소수 첫째 자리 아래를 버리고, 금액은 원 단위 정수 그대로다(만 원 그림은 만 원 아래 버림)
// - 작년 같은 때는 매출 날 줄로 셀 수 있는 카드만 견주고, 나머지는 비교 줄이 '작년 같은 달과는 견줄 수 없어요'이고 변화가 없다
// - 화면 글은 누가 봐도 쉬운 말(REQ-10034, design.md §19-A), 7 · 13 · 9 그림은 문장 줄(REQ-10033 · REQ-10035, design.md §18 · §20)

type Ok = Extract<CardModel, { kind: 'ok' }>
type Pair = RevenuePairSums & { name: string }
type Got<T> = T | { note: BoardNote }
type Sentence = { text: string; tone: 'good' | 'bad' | null; sub: string | null }

const EPSILON = 1e-9
const DASH = '–'
const NO_YOY = '작년 같은 달과는 견줄 수 없어요'
const NO_COMPARE = '비교할 자료가 없어요'
const YOY_NAME = '작년 같은 때'
const NONE: BoardNote = { title: '', text: '이 기간에 셀 자료가 없어요' }
const BIT_HERE: BoardNote = {
  title: '비트 PC에서 불러오면 보여요',
  text: '환자 한 명 한 명의 진료 기록은 인터넷에 올리지 않아서, 비트가 깔린 PC에서 불러온 화면에서만 볼 수 있어요.',
}
const OLD_HELPER: BoardNote = { title: '', text: '도우미를 업데이트하면 보여요' }
const UISARANG: BoardNote = { title: '', text: '의사랑 의원은 셀 수 없어요' }
const NO_MATERIAL: BoardNote = { title: '', text: '재고 탭에 단가와 비트 코드를 적은 물품이 없어요' }
const WEEKDAY = ['월', '화', '수', '목', '금', '토', '일']
const SUNDAY = 6
const BAND_LABELS = ['1만 원 미만', '1만~3만 원', '3만~10만 원', '10만 원 넘게']
const SPREAD_LABELS = ['많이 낸 10명 중 1명', '많이 낸 10명 중 2명', '많이 낸 절반']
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
/** 비율 변화는 이번 값을 now로 싣는다(큰 숫자가 없는 칸도 '앞%→이번%', AC-10037.1) */
function rateDelta(now: number, before: number, better: 'up' | 'down'): Delta {
  return { abs: floor1(now - before), pct: null, unit: '%', rate: true, better, now }
}
/** 표 칸의 비율 변화 글: '▲|▼ {앞}%→{이번}%' · 같으면 '– 그대로'(%p를 쓰지 않는다, stats-restore AC-17701.3) */
export const rateDeltaText = (now: number, old: number): string => deltaText(rateDelta(now, old, 'up'))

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
        ['한 번 평균 진료비', formatWon(value)],
        ['내원', days.now.visits === null ? DASH : countText(days.now.visits)],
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
      ['한 번 평균 진료비', formatWon(value)],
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
const SPLIT_HEAD = ['구분', '매출', '매출 중 %']
const noncoveredPhrase = (pct: number) => `매출의 ${pctText(pct)}가 비급여예요`
const splitShares = (split: Split) => ({
  covered: share(split.covered, split.splitTotal),
  noncovered: share(split.noncovered, split.splitTotal),
  other: share(split.other, split.splitTotal),
})

type Shares = ReturnType<typeof splitShares>
type SplitCell = Extract<Viz, { kind: 'stat4' }>['cells'][number]
type SplitParts = { split: Split; now: Shares; pair: Pair | null; before: Shares | null; cells: SplitCell[] }

/** 견줄 쪽 나눔 몫: 이 기간 · 그 쌍 두 쪽 모두 나눔을 못 한 날이 없을 때만(revenueView 급여·비급여·기타 탭과 같다) */
function comparable(now: RevenueDaySums, pair: RevenuePairSums): Shares | null {
  const split = now.noSplit === 0 && pair.now.noSplit === 0 && pair.before.noSplit === 0 ? pair.before.split : null
  return split === null ? null : splitShares(split)
}

/** 이 기간 나눔 몫 · 비교 쌍 · 급여 · 비급여 · 기타 칸. 이 기간 나눔이 없으면 null */
function splitParts(days: RevenueDays, ctx: BoardCtx): SplitParts | null {
  const split = days.now.split
  if (split === null) return null
  const now = splitShares(split)
  const pair = pairOf(days, ctx)
  const before = pair === null ? null : comparable(days.now, pair)
  const cell = (label: string, value: number, old: number | null): SplitCell => ({ label, num: num(value, '%', 1), delta: old === null ? null : rateDelta(value, old, 'up') })
  const cells = [cell('급여', now.covered, before?.covered ?? null), cell('비급여', now.noncovered, before?.noncovered ?? null), cell('기타', now.other, before?.other ?? null)]
  return { split, now, pair, before, cells }
}

/** 3의 급여 · 비급여 · 기타 칸(위 칸 '매출 중 비급여'가 읽는다). 그림이 두 비교 표여도 같은 칸이다. 셀 수 없으면 빈 목록 */
export function splitCells(data: BoardData, ctx: BoardCtx): SplitCell[] {
  const days = slice(data).days
  if (ctx.doc !== null || days === null) return []
  return splitParts(days, ctx)?.cells ?? []
}

/** 한 달을 바로 앞과 견줄 때(stats-restore AC-17701.3)의 작년 같은 때 나눔 몫. 그 조건이 아니거나 작년 쪽 나눔이 없으면 null */
function yearShares(data: BoardData, days: RevenueDays, ctx: BoardCtx): Shares | null {
  if (ctx.cmp !== 'prev' || ctx.doc !== null || yearAgoOf(data.period) === null || days.yoy === null) return null
  return comparable(days.now, days.yoy)
}

/** 두 비교 표: 급여 · 비급여 · 기타 줄마다 매출 · 매출 중 % · 바로 앞보다 · 작년 같은 때보다 */
function twoTable(split: Split, now: Shares, before: Shares, year: Shares, name: string): Viz {
  const line = (label: string, amount: number, key: keyof Shares) => [label, formatManWon(amount), pctText(now[key]), rateDeltaText(now[key], before[key]), rateDeltaText(now[key], year[key])]
  return {
    kind: 'table',
    table: {
      head: [...SPLIT_HEAD, `${name}보다`, '작년 같은 때보다'],
      rows: [line('급여', split.covered, 'covered'), line('비급여', split.noncovered, 'noncovered'), line('기타', split.other, 'other')],
      lefts: [0],
    },
    sortable: false,
    expandable: false,
    clickRows: false,
  }
}

const c3: ModelFn = (data, ctx) => {
  if (ctx.doc !== null) return c3Doc(data, ctx, ctx.doc)
  const days = slice(data).days
  const parts = days === null ? null : splitParts(days, ctx)
  if (days === null || parts === null) return empty(NONE)
  const { split, now, pair, before, cells } = parts
  const row = (label: string, amount: number) => [label, formatManWon(amount), pctText(share(amount, split.splitTotal))]
  // 바로 앞 · 작년 같은 때 두 쪽 모두 나눔이 있으면 그림만 두 비교 표다(큰 줄 글 · 변화 · 비교 줄 · 도넛 · 표로 보기는 그대로)
  const year = before === null || pair === null ? null : yearShares(data, days, ctx)
  const viz: Viz = before === null || pair === null || year === null ? { kind: 'stat4', cells } : twoTable(split, now, before, year, pair.name)
  return ok({
    phrase: noncoveredPhrase(now.noncovered),
    delta: before === null ? null : rateDelta(now.noncovered, before.noncovered, 'up'),
    viz,
    alt: {
      kind: 'donut',
      parts: [
        { name: '공단부담', value: split.insurer },
        { name: '본인부담', value: split.selfPay },
        { name: '비급여', value: split.noncovered },
        { name: '기타', value: split.other },
      ],
    },
    compare: before === null || pair === null ? (ctx.cmp === 'yoy' ? NO_YOY : null) : `${pair.name}엔 비급여 ${pctText(before.noncovered)}였어요`,
    table: {
      head: SPLIT_HEAD,
      rows: [
        row('급여', split.covered),
        row('급여 중 공단부담', split.insurer),
        row('급여 중 본인부담', split.selfPay),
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
    phrase: noncoveredPhrase(nonPay),
    viz: {
      kind: 'stat4',
      cells: [
        { label: '비급여', num: num(nonPay, '%', 1), delta: null },
        { label: '급여·기타', num: num(rest, '%', 1), delta: null },
      ],
    },
    compare: ctx.cmp === 'yoy' ? NO_YOY : `매출 ${formatManWon(main.rev)} 가운데 비급여 ${formatManWon(main.nonPay)}`,
    table: {
      head: SPLIT_HEAD,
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
    if (group !== null) phrase = `${phrase} · ${group.name}에 들어 있어요`
  } else if (group !== null) {
    const line = lines.find((one) => one.key === group.key)
    phrase = line === undefined ? `${group.name} 처방 금액이 없어요` : `${group.name} ${text(line.amount)} · 매출의 ${shareOf(line.amount)}`
  } else {
    const top = lines.find((line) => !line.rest && line.amount !== null)
    phrase = top === undefined ? null : `가장 많은 치료는 ${top.name} · 매출의 ${shareOf(top.amount)}`
  }
  return ok({
    phrase,
    viz: { kind: 'hbars', rows: lines.map((line) => ({ label: line.name, value: line.amount ?? 0, text: text(line.amount) })) },
    compare: ctx.cmp === 'yoy' ? NO_YOY : null,
    table: {
      head: ['치료', '매출', '매출 중 %', '처방 건수'],
      rows: lines.map((line) => [line.name, text(line.amount), shareOf(line.amount), line.rest ? REST_DETAIL : countText(line.count)]),
      lefts: [0],
      rowKeys: lines.map((line) => line.key),
    },
  })
}

// ── 9 처방 단가 추이 ─────────────────────────────────────

/** 값이 있는 첫 달 · 끝 달 1건 금액과 바뀐 %(소수 첫째 자리 아래 버림, 두 달이 안 되거나 첫 값이 0이면 null) */
function priceEnds(values: readonly (number | null)[]): { start: number; end: number; change: number | null } {
  const known = values.filter((value): value is number => value !== null)
  const start = known[0] ?? 0
  const end = known.at(-1) ?? start
  return { start, end, change: known.length >= 2 && start > 0 ? floor1(((end - start) / start) * 100) : null }
}

/** 9 문장 한 줄(design.md §20): `{이름}: 한 건 {첫 달}원 → {끝 달}원 ({+|−}{n}%)`, 오르면 good · 내리면 bad */
function priceSentence(line: { name: string; values: readonly (number | null)[] }): Sentence {
  const { start, end } = priceEnds(line.values)
  const tone = end > start ? 'good' : end < start ? 'bad' : null
  const head = `${line.name}: 한 건 ${formatWon(start)} → ${formatWon(end)}`
  if (start <= 0) return { text: head, tone, sub: null }
  const n = floor1((Math.abs(end - start) / start) * 100)
  return { text: `${head} (${end < start ? MINUS : '+'}${n.toFixed(1)}%)`, tone, sub: null }
}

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
  const { end, change } = priceEnds(first.values)
  return ok({
    phrase:
      change === null
        ? `${first.name} 1건 평균 ${formatWon(end)}`
        : `${first.name} 한 건 값이 첫 달보다 ${Math.abs(change).toFixed(1)}% ${change >= 0 ? '올랐어요' : '내렸어요'}`,
    viz: { kind: 'sentences', rows: series.map(priceSentence) },
    alt: { kind: 'lines', labels, series: series.map((line) => ({ name: line.name, values: line.values })), unit: '원' },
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
    phrase: `내원의 ${pctText(share(visits[0] + visits[1], allVisits))}는 3만 원 아래로 냈어요`,
    viz: { kind: 'bars', labels: BAND_LABELS, values: visits, unit: '건', partialLast: false },
    compare: ctx.cmp === 'yoy' ? NO_YOY : allAmounts > 0 ? `매출에서 차지한 %: ${BAND_LABELS.map((label, i) => `${label} ${amountShare(i)}`).join(' · ')}` : null,
    table: {
      head: ['한 번에 낸 진료비', '내원', '매출', '매출 중 %'],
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

type Side = { R1: number; R0: number; V1: number; V0: number; mix: RevenueMix; prevMix: RevenueMix; nowName: string; beforeName: string }

const signed = (won: number) => `${won > 0 ? '+' : ''}${formatWon(won)}`
/** ₩(x) = |x|를 만 원 글로(만 원 아래 버림) */
const manAbs = (won: number) => formatManWon(Math.abs(won))
const plusMinus = (won: number) => `${won < 0 ? MINUS : '+'}${manAbs(won)}`
const toneOf = (won: number): Sentence['tone'] => (won > 0 ? 'good' : won < 0 ? 'bad' : null)
const ROUNDING_NOTE = '만 원 아래는 버려서 위 두 금액을 더한 값과 조금 다를 수 있어요.'

/**
 * 7 문장 세 줄(AC-10033.1): A = 내원 값 · B = 진료비 값 · D = 치료 값, p0 = ⌊R0 ÷ V0⌋ · p1 = V1 > 0이면 ⌊R1 ÷ V1⌋.
 * 1줄 내원 건수(A) · 2줄 한 번에 낸 돈(B + D, 작은 글에 D · B) · 3줄 모두 합친 차이
 */
function causeSentences(side: Side, causes: Causes): Sentence[] {
  const { R1, R0, V1, V0 } = side
  const A = causes.visitEffect
  const B = causes.perEffect
  const D = causes.mixEffect
  const p0 = Math.floor(R0 / V0)
  const p1 = V1 > 0 ? Math.floor(R1 / V1) : 0
  const moved = `내원이 ${formatCount(V0)}건에서 ${formatCount(V1)}건으로`
  const visits =
    V1 < V0
      ? `${moved} ${formatCount(V0 - V1)}건 줄었어요. 한 번에 평균 ${formatWon(p0)}씩이라 매출이 ${manAbs(A)} 줄었어요.`
      : V1 > V0
        ? `${moved} ${formatCount(V1 - V0)}건 늘었어요. 한 번에 평균 ${formatWon(p0)}씩이라 매출이 ${manAbs(A)} 늘었어요.`
        : `내원은 ${formatCount(V0)}건 그대로예요.`
  const per = B + D
  const paid = `한 번에 낸 돈은 평균 ${formatWon(p0)}에서 ${formatWon(p1)}으로`
  const perText =
    per > 0
      ? `${paid} 올랐어요. 그래서 매출이 ${manAbs(per)} 늘었어요.`
      : per < 0
        ? `${paid} 내렸어요. 그래서 매출이 ${manAbs(per)} 줄었어요.`
        : `한 번에 낸 돈은 평균 ${formatWon(p0)} 그대로예요.`
  // 금액 글(₩)은 늘 '원'으로 끝나 '이에요'(AC-10033.1). 0인 마디는 빼고, 둘 다 0이면 작은 글 없음(AC-10037.3)
  const mixPart = `${D >= 0 ? '비싼' : '싼'} 치료를 받은 내원이 많아져서 ${plusMinus(D)}`
  const samePart = `같은 치료인데 낸 돈이 달라져서 ${plusMinus(B)}`
  const perSub = D === 0 && B === 0 ? null : D === 0 ? `${samePart}이에요.` : B === 0 ? `${mixPart}이에요.` : `${mixPart}, ${samePart}이에요.`
  const diff = R1 - R0
  const total = `모두 합쳐 ${side.beforeName} ${formatManWon(R0)} → ${side.nowName} ${formatManWon(R1)},`
  return [
    { text: visits, tone: toneOf(A), sub: null },
    { text: perText, tone: toneOf(per), sub: perSub },
    { text: diff === 0 ? `${total} 매출이 같아요.` : `${total} ${manAbs(diff)} ${diff < 0 ? '줄었어요' : '늘었어요'}.`, tone: toneOf(diff), sub: ROUNDING_NOTE },
  ]
}

/** 7 머리 글(AC-10033.2) */
function causePhrase(side: Side, causes: Causes): string {
  const diff = side.R1 - side.R0
  if (diff === 0) return `${side.beforeName}${josa(side.beforeName, '과')} 매출이 같아요`
  const why = Math.abs(causes.visitEffect) >= Math.abs(causes.perEffect + causes.mixEffect) ? '내원 건수예요' : '한 번에 낸 돈이에요'
  return `${side.beforeName}보다 매출이 ${manAbs(diff)} ${diff > 0 ? '늘었어요' : '줄었어요'} · 가장 큰 까닭은 ${why}`
}

const c7: ModelFn = (data, ctx) => {
  const { bit, days } = slice(data)
  if (bit === null) return empty(bitNote(data))
  let side: Side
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
  const { visitEffect: A, perEffect: B, mixEffect: D } = causes
  const yoy = ctx.cmp === 'yoy'
  return ok({
    phrase: causePhrase(side, causes),
    delta: yoy ? null : moneyDelta(R1, R0),
    viz: { kind: 'sentences', rows: causeSentences(side, causes) },
    compare: yoy ? NO_YOY : null,
    table: {
      head: ['까닭', '매출이 달라진 돈'],
      rows: [
        ['내원 건수', signed(A)],
        ['한 번에 낸 돈', signed(B + D)],
        ['└ 비싼·싼 치료', signed(D)],
        ['└ 같은 치료 값', signed(B)],
        ['모두 합친 차이', signed(R1 - R0)],
      ],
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
    compare: ctx.cmp === 'yoy' ? NO_YOY : low === null ? null : `한 번 평균 진료비는 ${WEEKDAY[low.i]}요일이 가장 낮아요 (${formatWon(low.value)})`,
    table: {
      head: ['요일', '매출', '내원', '한 번 평균 진료비'],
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
    phrase: `${top}시에 접수한 환자 매출이 가장 많아요 · ${formatManWon(hourRev[top])}`,
    viz: { kind: 'bars', labels: hours.map((h) => `${h}시`), values: hours.map((h) => man(hourRev[h])), unit: '만원', partialLast: false },
    compare: ctx.cmp === 'yoy' ? NO_YOY : null,
    table: { head: ['접수한 시각', '매출'], rows: hours.map((h) => [`${h}시`, formatManWon(hourRev[h])]), lefts: [0] },
  })
}

// ── 13 매출 쏠림 ─────────────────────────────────────────

const c13: ModelFn = (data, ctx) => {
  const { bit } = slice(data)
  if (bit === null) return empty(bitNote(data))
  const { spread } = bit
  if (spread === null || spread.total <= 0) return empty(NONE)
  const texts = SPREAD_LABELS.map((_, i) => pctText(share(spread.top[i], spread.total)))
  // 사람 수는 Worker와 같은 올림(위 10 · 20 · 50%)
  const [k10, k20, k50] = SPREAD_SHARES.map((pct) => formatCount(Math.ceil((spread.patients * pct) / 100)))
  const rows: Sentence[] = [
    { text: `진료비를 많이 낸 환자 10명 중 1명(${k10}명)이 매출의 ${texts[0]}를 냈어요`, tone: null, sub: null },
    { text: `10명 중 2명(${k20}명)이 ${texts[1]}를 냈어요`, tone: null, sub: null },
    { text: `절반(${k50}명)이 ${texts[2]}를 냈어요`, tone: null, sub: null },
  ]
  return ok({
    phrase: `진료비를 많이 낸 환자 10명 중 1명이 매출의 ${texts[0]}를 냈어요`,
    viz: { kind: 'sentences', rows },
    compare: ctx.cmp === 'yoy' ? NO_YOY : `이 기간 환자 ${formatCount(spread.patients)}명 · 10명 중 1명 = ${k10}명`,
    table: {
      head: ['환자', '낸 돈이 매출의 몇 %'],
      rows: [...SPREAD_LABELS.map((label, i) => [label, texts[i]]), ['모든 환자', pctText(100)]],
      lefts: [0],
    },
  })
}

// ── 10 결제 수단 비율 · 11 미수금 받은 돈 ──────────────────

const payTotal = (pay: NonNullable<RevenueDaySums['pay']>) => pay.card + pay.transfer + pay.cash
// 합친 의사랑 자료로 그린 10은 카드 아래 마지막 줄에 의사랑 셈 방법 한 줄(specs/uis-merge design.md §5-2, AC-11110.8)
const UIS_TRANSFER = '계좌이체는 의사랑에서 현금에 들어 있어요.'

/** 합친 의사랑 자료(notes.uisCaps)가 있으면 비교 줄 아래 마지막 줄로 의사랑 계좌이체 글을 더한다 */
const uisLine = (data: BoardData, compare: string | null) =>
  (data.notes.uisCaps ?? null) === null ? compare : compare === null || compare === '' ? UIS_TRANSFER : `${compare}\n${UIS_TRANSFER}`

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
    { name: '계좌이체', value: pay.transfer },
    { name: '현금', value: pay.cash },
  ]
  return ok({
    num: num(card, '%', 1),
    phrase: `받은 돈의 ${pctText(card)}가 카드예요`,
    delta: before === null ? null : rateDelta(card, before, 'up'),
    viz: { kind: 'donut', parts },
    compare: uisLine(data, before === null || pair === null ? (ctx.cmp === 'yoy' ? NO_YOY : null) : `${pair.name}엔 카드 ${pctText(before)}였어요`),
    table: {
      head: ['내는 방법', '금액', '받은 돈 중 %'],
      rows: parts.map((part) => [part.name, formatManWon(part.value), pctText(share(part.value, whole))]),
      lefts: [0],
    },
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
  // 큰 숫자를 두지 않아 머리 글이 보인다(AC-10037.2), 변화는 이번 값을 실어 '앞%→이번%'
  return ok({
    phrase: `매출의 ${pctText(value)}가 직원 급여로 나갔어요`,
    delta: before === null ? null : rateDelta(value, before, 'down'),
    compare: ctx.cmp === 'yoy' ? NO_YOY : `${months} 매출 ${formatManWon(now.rev)} 가운데 급여 ${formatManWon(now.pay)}`,
    table: { head: ['달', '급여', '매출', '매출 중 급여 %'], rows: [[months, formatManWon(now.pay), formatManWon(now.rev), pctText(value)]], lefts: [0] },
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
      ? `재료비 비율이 가장 큰 치료: ${rows[0].name} (매출의 ${pctText(rows[0].rate)})`
      : pickedRow === undefined
        ? `${group.name}: 재고 탭에 값을 적은 물품이 없어요`
        : `${pickedRow.name} 재료비는 매출의 ${pctText(pickedRow.rate)}`
  const fallback: TableModel = {
    head: ['치료', '매출', '재료비', '매출 중 재료비 %'],
    rows: rows.map((row) => [row.name, row.amount, row.cost, pctText(row.rate)]),
    lefts: [0],
    rowKeys: rows.map((row) => row.key),
  }
  const costData: CostData = { rows, picked }
  return ok({
    phrase,
    viz: { kind: 'custom', key: 'c16:cost', data: costData, fallback },
    compare: ctx.cmp === 'yoy' ? NO_YOY : `재고 탭에 물품 값을 적은 치료 ${formatCount(rows.length)}가지만 셌어요`,
    table: fallback,
  })
}

export const MODELS: ModelMap = { c1, c5, c15, c2, c3, c4, c9, c14, c7, c8, c74, c13, c10, c11, c17, c16 }
