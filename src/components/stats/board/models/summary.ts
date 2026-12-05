import { formatCount, truncatedOne } from '@/components/charts/format'
import { formatManWon, formatWon } from '@/components/revenue/money'
import type { Alert } from '@/lib/analytics/alerts'
import type { BoardCtx, BoardNote, CardModel, Delta, NumUnit, TableModel, Viz } from '@/types/statsBoard'
import type { BoardData, ModelMap } from '../collect'
import type { ChangeRow, CheckDay, GoalKey, GoalLine, SummarySlice } from '../collect/summary'

// 요약 탭 카드 모델 아홉(spec stats-board REQ-10010 · AC-10009.4 · AC-10004.7). 순수 함수: 합계 조각(SummarySlice) + 거르기 → 카드 모델.
// 72 · 85 · 87 · 88은 지금 셈(alerts · goalPace · reportData)과 같은 숫자를 조각에서 그대로 옮긴다. 거르기를 따를 수 없으면 dim,
// 자료가 없으면 빈 자리 한 줄(숫자를 지어내지 않는다). 모든 글 · 숫자는 NaN · undefined · Infinity가 없게 만든다

/** 72 부품이 받는 것 */
export type C72Data = { rows: Alert[] }
/** 85 부품이 받는 것. month = 'YYYY-MM', editable = 이번 달이라 목표를 고칠 수 있음 */
export type C85Data = { mode: 'pace' | 'done'; month: string; early: boolean; elapsed: number; lines: GoalLine[]; editable: boolean }
/** 101 부품이 받는 것 */
export type C101Data = { days: CheckDay[] }

const MINUS = '−'
const DASH = '–'
const LIST_MAX = 5
const EARLY_FROM = 8
const FACTOR_YEARS = 3
const BACKTEST_MONTHS = 6
const EPSILON = 1e-9

const NOT_LOADED: BoardNote = { title: '이 기간은 아직 불러오지 않았어요', text: '[이 기간 불러오기]를 누르면 보여요.' }
const NO_SAVED: BoardNote = { title: '자료 없음', text: '저장된 숫자가 아직 없어요' }
const UIS: BoardNote = { title: '', text: '의사랑 의원은 셀 수 없어요' }
const NO_COMPARE: BoardNote = { title: '', text: '비교할 자료가 없어요' }
const ALERTS_NONE: BoardNote = { title: '', text: '이번 주는 아직 견줄 수 있는 날이 없어요.' }
const GOAL_UNREAD: BoardNote = { title: '', text: '목표를 읽지 못했어요' }
const WEEK_NO_GOALS: BoardNote = { title: '', text: '설정에서 묶음마다 주 목표를 적으면 이번 주(월–토) 채운 만큼 보여요.' }
const PEERS_FEW: BoardNote = { title: '', text: '견줄 병원이 아직 5곳보다 적어요' }
const PEERS_UNREAD: BoardNote = { title: '', text: '비슷한 병원 숫자를 읽지 못했어요' }
const NO_FORECAST: BoardNote = { title: '', text: '지난 해 같은 달 자료가 없어 예상할 수 없어요' }
const DOC_NO_FORECAST: BoardNote = { title: '', text: '원장님별 예상은 지난 해 달 숫자가 없어 보이지 않아요' }

const GOAL_NAME: Record<GoalKey, string> = { visits: '내원', newPatients: '신환', revenue: '매출' }

const empty = (note: BoardNote): CardModel => ({ kind: 'empty', note })
const dimRx: CardModel = { kind: 'dim', why: 'rx' }
const table = (head: string[], rows: (string | number | null)[][]): TableModel => ({ head, rows, lefts: [0] })
function ok(part: Partial<Extract<CardModel, { kind: 'ok' }>> & { table: TableModel }): CardModel {
  return { kind: 'ok', num: null, phrase: null, delta: null, viz: null, alt: null, compare: null, tags: [], ...part }
}

const sliceOf = (data: BoardData): SummarySlice => data.slices.summary
const monthName = (month: string) => `${Number(month.slice(5, 7))}월`
const count = (n: number, unit: string) => `${formatCount(n)}${unit}`
const signOf = (n: number) => (n > 0 ? '+' : n < 0 ? MINUS : '')
/** 끝 글자에 받침이 있는지(조사 '과/와'). 한글이 아니면 받침이 있다고 본다 */
const hasFinal = (word: string) => {
  const code = word.charCodeAt(word.length - 1) - 0xac00
  return code < 0 || code > 11171 || code % 28 !== 0
}
/** 앞 값보다 몇 % 달라졌나(소수 첫째 자리 버림). 앞 값이 0 이하면 null */
const changePct = (now: number, before: number) => (before > 0 ? Math.trunc(((now - before) * 1000) / before) / 10 : null)
function delta(now: number, before: number | null, unit: NumUnit, better: 'up' | 'down' = 'up'): Delta {
  if (before === null) return null
  return { abs: now - before, pct: changePct(now, before), unit, rate: false, better }
}

/** 거르기에 맞는 달 줄(48달 또는 12달). 맞는 줄이 없으면 null */
function monthlySeries(slice: SummarySlice, ctx: BoardCtx): { months: string[]; values: (number | null)[] } | null {
  if (ctx.doc !== null) {
    if (ctx.rx.kind !== 'all') return null
    const values = slice.docMonths.visits[ctx.doc]
    return values === undefined ? null : { months: slice.docMonths.months, values }
  }
  const monthly = slice.monthly
  if (monthly === null) return null
  if (ctx.rx.kind === 'all') return { months: monthly.months, values: monthly.all }
  const key = ctx.rx.kind === 'group' ? ctx.rx.key : `code:${ctx.rx.code.toUpperCase()}`
  const values = monthly.byRx[key]
  return values === undefined ? null : { months: monthly.months, values }
}

// ── 72 평소와 다른 것 ─────────────────────────────────────

function c72(data: BoardData): CardModel {
  const alerts = sliceOf(data).alerts
  if (alerts.kind === 'missing') return empty(NO_SAVED)
  if (alerts.kind === 'none') return empty(ALERTS_NONE)
  const fallback = table(
    ['알림', '기간'],
    alerts.rows.map((alert) => [alert.text, alert.range]),
  )
  const payload: C72Data = { rows: alerts.rows.map((alert) => ({ ...alert })) }
  return ok({
    phrase: alerts.rows.length > 0 ? `${alerts.rows.length}가지가 평소와 달라요` : '평소와 비슷해요',
    compare: `${alerts.range} · 지난 4주 같은 요일 평균과 비교`,
    viz: { kind: 'custom', key: 'c72', data: payload, fallback },
    table: fallback,
  })
}

// ── 85 목표 · 월말 예상 ───────────────────────────────────

const goalText = (key: GoalKey, n: number) => (key === 'revenue' ? formatManWon(n) : count(n, key === 'visits' ? '건' : '명'))
const doneText = (key: GoalKey, n: number) => (key === 'revenue' ? formatWon(n) : count(n, key === 'visits' ? '건' : '명'))

function c85(data: BoardData): CardModel {
  const goal = sliceOf(data).goal
  if (goal.kind === 'missing') return empty(GOAL_UNREAD)
  const lines = goal.lines.map((line) => ({ ...line }))
  if (goal.kind === 'done') {
    const set = lines.filter((line) => line.goal !== null)
    if (set.length === 0) return empty({ title: '', text: `${monthName(goal.month)}에 적은 목표가 없어요` })
    const met = set.filter((line) => line.soFar !== null && line.soFar >= line.goal!).length
    const fallback = table(
      ['지표', '실적', '목표', '채움'],
      set.map((line) => [GOAL_NAME[line.key], line.soFar === null ? DASH : doneText(line.key, line.soFar), goalText(line.key, line.goal!), line.donePct === null ? DASH : `${line.donePct}%`]),
    )
    const payload: C85Data = { mode: 'done', month: goal.month, early: false, elapsed: 1, lines, editable: false }
    return ok({
      phrase: `${monthName(goal.month)} 목표 ${set.length}가지 가운데 ${met}가지를 채웠어요`,
      viz: { kind: 'custom', key: 'c85', data: payload, fallback },
      table: fallback,
    })
  }
  const month = Number(goal.month.slice(5, 7))
  const fallback = table(
    ['지표', '지금까지', '목표', '채움', '월말 예상'],
    lines.map((line) => [
      GOAL_NAME[line.key],
      line.soFar === null ? DASH : goalText(line.key, line.soFar),
      line.goal === null ? DASH : goalText(line.key, line.goal),
      line.donePct === null ? DASH : `${line.donePct}%`,
      line.forecast === null ? DASH : goalText(line.key, line.forecast),
    ]),
  )
  const payload: C85Data = { mode: 'pace', month: goal.month, early: goal.early, elapsed: goal.elapsed, lines, editable: true }
  return ok({
    phrase: goal.to === null ? `${goal.from} · 오늘이 첫날이에요` : `${goal.from}–${goal.to} · ${goal.passed}일 지났어요`,
    compare: goal.early ? `월말 예상은 ${month}/${EARLY_FROM}부터` : null,
    viz: { kind: 'custom', key: 'c85', data: payload, fallback },
    table: fallback,
    tags: ['집계 중'],
  })
}

// ── 91 묶음 · 주 단위 목표 ─────────────────────────────────

function c91(data: BoardData): CardModel {
  const week = sliceOf(data).week
  if (week.kind === 'uisarang') return empty(UIS)
  if (week.kind === 'noGoals') return empty(WEEK_NO_GOALS)
  if (week.kind === 'missing') return empty(NOT_LOADED)
  const met = week.rows.filter((row) => row.value >= row.goal).length
  const fallback = table(
    ['묶음', '이번 주', '목표', '채움'],
    week.rows.map((row) => [row.name, count(row.value, '건'), count(row.goal, '건'), row.goal > 0 ? `${truncatedOne((row.value * 100) / row.goal)}%` : DASH]),
  )
  return ok({
    phrase: `묶음 ${week.rows.length}개 가운데 ${met}개가 주 목표를 채웠어요`,
    compare: `${week.from}–${week.to}`,
    viz: { kind: 'progress', rows: week.rows.map((row) => ({ label: row.name, value: row.value, goal: row.goal, unit: '건' })) },
    table: fallback,
    tags: ['집계 중'],
  })
}

// ── 89 올해 누적 매출 ─────────────────────────────────────

function c89(data: BoardData, ctx: BoardCtx): CardModel {
  if (ctx.rx.kind !== 'all') return dimRx
  const slice = sliceOf(data)
  if (ctx.doc !== null) {
    const values = slice.docMonths.revenue[ctx.doc]
    if (values === undefined) return empty(NO_SAVED)
    const year = data.period.today.slice(0, 4)
    const months = slice.docMonths.months
    const picked = months.flatMap((month, i) => (month.startsWith(`${year}-`) ? [values[i] ?? null] : []))
    if (picked.length === 0 || picked.some((value) => value === null)) return empty(NO_SAVED)
    let run = 0
    const cum = picked.map((value) => (run += value!))
    const name = data.clinic.doctors.find((doc) => doc.code === ctx.doc)?.name ?? ctx.doc
    return ok({
      num: { value: run, unit: '원', digits: 0 },
      compare: `${name} · ${year}년 달마다 저장된 숫자로 셈`,
      viz: { kind: 'spark', values: [...cum, ...Array<null>(Math.max(0, 12 - cum.length)).fill(null)], partialLast: true },
      table: table(['달', '누적 매출'], cum.map((value, i) => [`${i + 1}월`, formatWon(value)])),
    })
  }
  const ytd = slice.ytd
  if (ytd.kind === 'missing') return empty(NO_SAVED)
  return ok({
    num: { value: ytd.now, unit: '원', digits: 0 },
    delta: delta(ytd.now, ytd.prev, '원'),
    compare: ytd.prev === null ? `1/1–${ytd.to} · 작년 같은 때 자료 없음` : `작년 같은 때 ${formatWon(ytd.prev)}`,
    viz: { kind: 'spark', values: [...ytd.cum], partialLast: true },
    table: table(
      ['달', '누적 매출'],
      ytd.cum.flatMap((value, i) => (value === null ? [] : [[`${i + 1}월`, formatWon(value)]])),
    ),
  })
}

// ── 90 다음 달 예상 내원 ──────────────────────────────────

const average = (values: readonly (number | null | undefined)[]) =>
  values.every((value) => typeof value === 'number') ? (values as number[]).reduce((a, b) => a + b, 0) / values.length : null

/** values[t]를 예상: 앞 셋째~다섯째(t−2 · t−3 · t−4) 달 평균 × 지난 해들(t − 12y)의 같은 달 ÷ 그 앞 석 달 평균의 평균 */
function forecastAt(values: readonly (number | null)[], t: number): number | null {
  const base = average([values[t - 2], values[t - 3], values[t - 4]])
  if (base === null) return null
  const factors: number[] = []
  for (let y = 1; y <= FACTOR_YEARS; y++) {
    const at = t - 12 * y
    const same = values[at]
    const before = average([values[at - 2], values[at - 3], values[at - 4]])
    if (typeof same === 'number' && before !== null && before > 0) factors.push(same / before)
  }
  if (factors.length === 0) return null
  return Math.floor(base * (factors.reduce((a, b) => a + b, 0) / factors.length) + EPSILON)
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

function c90(data: BoardData, ctx: BoardCtx): CardModel {
  if (ctx.doc !== null) return empty(DOC_NO_FORECAST)
  const series = monthlySeries(sliceOf(data), ctx)
  if (series === null) return empty(NO_SAVED)
  const { months, values } = series
  const target = values.length // 다음 달(이번 달 = 끝 칸, 집계 중)
  const forecast = forecastAt(values, target)
  if (forecast === null) return empty(NO_FORECAST)
  const errors: number[] = []
  for (let back = 1; back <= BACKTEST_MONTHS; back++) {
    const at = target - 1 - back
    const actual = values[at]
    const guess = forecastAt(values, at)
    if (typeof actual === 'number' && guess !== null && guess > 0) errors.push(Math.abs(actual - guess) / guess)
  }
  const spread = median(errors)
  const nextMonth = Number(months[months.length - 1]!.slice(5, 7)) % 12 + 1
  const lastYear = values[target - 12]
  const parts = [
    ...(spread === null ? [] : [`예상 범위 ${formatCount(Math.round(forecast * (1 - spread)))}–${count(Math.round(forecast * (1 + spread)), '건')}`]),
    ...(typeof lastYear === 'number' ? [`작년 ${nextMonth}월 ${count(lastYear, '건')}`] : []),
  ]
  const spark = [...values.slice(-13, -1), forecast]
  return ok({
    num: { value: forecast, unit: '건', digits: 0 },
    delta: delta(forecast, typeof lastYear === 'number' ? lastYear : null, '건'),
    compare: parts.length === 0 ? null : parts.join(' · '),
    viz: { kind: 'spark', values: spark, partialLast: true },
    table: table(
      ['달', '내원'],
      [...months.slice(-13, -1).map((month, i) => [monthName(month), spark[i] === null ? DASH : count(spark[i]!, '건')]), [`${nextMonth}월 예상`, count(forecast, '건')]],
    ),
  })
}

// ── 101 자료 점검 ─────────────────────────────────────────

const HAS_TEXT: Record<CheckDay['has'], string> = { both: '다 있음', visits: '내원만 있음', revenue: '매출만 있음' }

function c101(data: BoardData): CardModel {
  const check = sliceOf(data).check
  if (check.kind === 'missing') return empty(NO_SAVED)
  const missing = check.days.filter((day) => day.has !== 'both')
  const fallback = table(
    ['날', '내원', '매출'],
    check.days.map((day) => [day.day, day.has === 'revenue' ? '없음' : '있음', day.has === 'visits' ? '없음' : '있음']),
  )
  const payload: C101Data = { days: check.days.map((day) => ({ ...day })) }
  return ok({
    num: { value: check.complete, unit: '일', digits: 0 },
    compare: missing.length === 0 ? '빠진 날 없음' : `확인할 날 ${missing.length}일: ${missing.map((day) => `${day.day} (${HAS_TEXT[day.has]})`).join(', ')}`,
    viz: { kind: 'custom', key: 'c101', data: payload, fallback },
    table: fallback,
  })
}

// ── 87 달라진 것 ──────────────────────────────────────────

const changeText = (row: ChangeRow, n: number) => (row.unit === '원' ? formatWon(n) : count(n, row.unit))

function docChanges(slice: SummarySlice, doc: string): ChangeRow[] | BoardNote {
  if (slice.docs === null) return NOT_LOADED
  const line = slice.docs.find((one) => one.code === doc)
  if (line === undefined) return NO_SAVED
  if (line.prev === null) return NO_COMPARE
  const rows: ChangeRow[] = [
    { name: '내원', unit: '건', now: line.now.visits, before: line.prev.visits },
    { name: '신환', unit: '명', now: line.now.newPatients, before: line.prev.newPatients },
  ]
  if (line.now.revenue !== null && line.prev.revenue !== null) rows.push({ name: '매출', unit: '원', now: line.now.revenue, before: line.prev.revenue })
  return rows
}

function c87(data: BoardData, ctx: BoardCtx): CardModel {
  const slice = sliceOf(data)
  let rows: ChangeRow[]
  if (ctx.doc !== null) {
    const got = docChanges(slice, ctx.doc)
    if (!Array.isArray(got)) return empty(got)
    rows = got
  } else {
    if (slice.changes.kind === 'missing') return empty(NO_COMPARE)
    rows = slice.changes.rows
  }
  const ranked = rows
    .map((row, i) => ({ row, i, pct: changePct(row.now, row.before) }))
    .sort((a, b) => (b.pct === null ? -1 : Math.abs(b.pct)) - (a.pct === null ? -1 : Math.abs(a.pct)) || a.i - b.i)
    .slice(0, LIST_MAX)
  if (ranked.length === 0) return empty(NO_COMPARE)
  const { period } = data
  const fallback = table(
    ['항목', period.name, period.prevName, '변화'],
    ranked.map(({ row, pct }) => [
      row.name,
      changeText(row, row.now),
      changeText(row, row.before),
      pct === null ? `${signOf(row.now - row.before)}${changeText(row, Math.abs(row.now - row.before))}` : `${signOf(pct)}${truncatedOne(pct)}%`,
    ]),
  )
  const list: Viz = {
    kind: 'list',
    rows: ranked.map(({ row, pct }) => ({ dir: row.now >= row.before ? 'up' : 'down', text: `${row.name} ${changeText(row, row.now)}`, pct: pct ?? 0 })),
    foot: '',
  }
  return ok({
    phrase: `크게 달라진 것 ${ranked.length}개`,
    compare: `${period.prevName}${hasFinal(period.prevName) ? '과' : '와'} 비교`,
    viz: list,
    table: fallback,
  })
}

// ── 88 내원 흐름 12달 ─────────────────────────────────────

function c88(data: BoardData, ctx: BoardCtx): CardModel {
  if (ctx.doc !== null && ctx.rx.kind !== 'all') return dimRx
  const series = monthlySeries(sliceOf(data), ctx)
  if (series === null) return empty(NO_SAVED)
  const months = series.months.slice(-12)
  const values = series.values.slice(-12)
  if (values.every((value) => value === null)) return empty(NO_SAVED)
  const labels = months.map(monthName)
  const last = values[values.length - 2] ?? null
  const lastLabel = labels[labels.length - 2] ?? ''
  const thisLabel = labels[labels.length - 1] ?? ''
  return ok({
    phrase: `${lastLabel} ${last === null ? '자료 없음' : count(last, '건')} · ${thisLabel}은 집계 중`,
    viz: { kind: 'bars', labels, values, unit: '건', partialLast: true },
    alt: { kind: 'lines', labels, series: [{ name: '내원', values }], unit: '건' },
    table: table(
      ['달', '내원'],
      labels.map((label, i) => [label, values[i] === null ? DASH : count(values[i]!, '건')]),
    ),
    tags: ['집계 중'],
  })
}

// ── 92 비슷한 병원 평균 ───────────────────────────────────

type PeerFormat = { name: string; kind: 'count' | 'one' | 'won' | 'rate'; unit: string; lower: boolean }
const PEER: Record<string, PeerFormat> = {
  visits: { name: '내원', kind: 'count', unit: '건', lower: false },
  newPatients: { name: '신환', kind: 'count', unit: '명', lower: false },
  revenuePerVisit: { name: '건당 진료비', kind: 'won', unit: '원', lower: false },
  revisit30: { name: '30일 재방문율', kind: 'rate', unit: '%', lower: false },
  onceRate: { name: '1회 신환', kind: 'rate', unit: '%', lower: true },
  perDay: { name: '하루 평균 내원', kind: 'one', unit: '건', lower: false },
}
const tenths = (n: number) => Math.round(n * 10)
function peerText(format: PeerFormat, n: number): string {
  if (format.kind === 'rate' || format.kind === 'one') return `${n < 0 ? MINUS : ''}${truncatedOne(n)}${format.unit}`
  return count(n, format.unit)
}
function peerDiff(format: PeerFormat, ours: number, median: number): { text: string; diff: number } {
  if (format.kind === 'rate' || format.kind === 'one') {
    const diff = tenths(ours) - tenths(median)
    return { text: `${signOf(diff)}${(Math.abs(diff) / 10).toFixed(1)}${format.kind === 'rate' ? '%p' : format.unit}`, diff }
  }
  const diff = Math.trunc(ours) - Math.trunc(median)
  return { text: `${signOf(diff)}${count(Math.abs(diff), format.unit)}`, diff }
}

function c92(data: BoardData): CardModel {
  const peers = sliceOf(data).peers
  if (peers.kind === 'uisarang') return empty(UIS)
  if (peers.kind === 'few') return empty(PEERS_FEW)
  if (peers.kind === 'missing') return empty(PEERS_UNREAD)
  if (peers.kind === 'notLoaded') return empty(NOT_LOADED)
  let shown = 0
  let good = 0
  const rows = peers.rows.flatMap((row) => {
    const format = PEER[row.metric]
    if (format === undefined) return []
    if (row.ours === null) return [[format.name, DASH, peerText(format, row.median), DASH]]
    const { text, diff } = peerDiff(format, row.ours, row.median)
    shown++
    if (format.lower ? diff < 0 : diff > 0) good++
    return [[format.name, peerText(format, row.ours), peerText(format, row.median), text]]
  })
  if (rows.length === 0) return empty(PEERS_FEW)
  const fallback = table(['항목', '우리 병원', '가운데값', '차이'], rows)
  return ok({
    phrase: shown === 0 ? null : good === shown ? `${shown}가지 모두 가운데값보다 좋아요` : `${shown}가지 가운데 ${good}가지가 가운데값보다 좋아요`,
    compare: `정형외과 ${formatCount(peers.n)}곳 가운데값 · 다른 병원 이름은 보이지 않아요`,
    viz: { kind: 'table', table: fallback, sortable: false, expandable: false, clickRows: false },
    table: fallback,
  })
}

/** 92 [?] 글의 '{n}'을 받은 병원 수로 바꾼다. 받은 수가 없으면 '여러 곳' */
export function fillPeerHow(how: string, data: BoardData): string {
  const peers = sliceOf(data).peers
  return peers.kind === 'ok' ? how.replaceAll('{n}', formatCount(peers.n)) : how.replaceAll('{n}곳', '여러 곳')
}

export const MODELS: ModelMap = { c72, c85, c91, c89, c90, c101, c87, c88, c92 }
