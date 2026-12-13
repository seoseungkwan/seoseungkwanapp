import { weekdayOf } from '@/lib/analytics/dates'
import { josa } from '@/lib/calendar/josa'
import type { ClinicInput, MetricId } from '@/types/consulting'
import type { DateRange } from '@/types/dates'
import { exactText } from './benchmark'
import { METRICS, oneText } from './metrics'
import { cutRange, sumOf, type Sum } from './period'

// 같은 조건으로 맞춰 보기(spec consulting REQ-13214, design.md §9). 직접 표준화: 칸마다 (이쪽 비율) × (비교 쪽 구성)을 더한다.
// 두 기간이든 두 원장님이든 같은 함수다. 양쪽에 다 있고 표본이 넉넉한 칸만 쓰고, 뺀 몫을 숨기지 않는다. 조건은 한 번에 하나만 맞춘다.
// 저장본 모양은 모른다 — 부르는 쪽이 칸 목록(cellsFrom · hourCells · weekdayCells)으로 바꿔 넘긴다

export type Dim = 'days' | 'weekday' | 'age' | 'insurance' | 'hour'
export const DIM_NAMES: Record<Dim, string> = { days: '진료일수', weekday: '요일', age: '나이', insurance: '보험', hour: '시간대' }

type Per = 'day' | 'visit' | 'cohort' | 'patient'
const MEASURES = {
  revenuePerDay: 'day', visitsPerDay: 'day', freshPerDay: 'day', perVisit: 'visit', revisit7: 'cohort', revisit14: 'cohort', revisit30: 'cohort', perPatient: 'patient',
} as const satisfies Partial<Record<MetricId | 'perPatient', Per>>
export type MeasureId = keyof typeof MEASURES
/** 조건마다 맞춰 볼 수 있는 값. 나이는 신환의 재방문(무리 · 다시 온 수)과 환자 1명당 매출, 보험 · 시간대는 1회 진료비 */
export const MEASURES_OF = {
  weekday: ['revenuePerDay', 'visitsPerDay', 'freshPerDay', 'perVisit', 'revisit30'],
  age: ['revisit30', 'perPatient'],
  insurance: ['perVisit'],
  hour: ['perVisit'],
} as const satisfies Record<Exclude<Dim, 'days'>, readonly MeasureId[]>
export type DaysMeasure = 'revenue' | 'visits' | 'fresh' | 'back'

/** 칸 하나: n = 밑(날 · 내원 · 신환 · 환자 수), hit = 위(금액 · 다시 온 수 …). hit가 null이면 값을 모르는 칸 */
export type Cell = { key: string; label: string; n: number; hit: number | null }
/** whole = 칸으로 나뉘지 않은 몫까지 든 전체(저장본은 5명이 안 되는 나이대를 감춘다). 없으면 칸의 합 */
export type CellSide = { name: string; cells: readonly Cell[]; whole?: { n: number; hit: number | null } }

const MIN_N: Record<Per, number> = { day: 2, visit: 20, cohort: 10, patient: 10 }
const N_TEXT: Record<Per, string> = { day: '진료한 날 2일', visit: '내원 20명', cohort: '신환 10명', patient: '환자 10명' }
const MIN_COVER = 70
const MIN_OPEN = 3 // 진료일수를 맞출 때 하루 평균으로 칠 날 수

export type Gap = { kind: 'rate' | 'point'; value: number } // 비율은 %p, 나머지는 %
export type AdjustRow = { key: string; label: string; a: { n: number; share: number; rate: number | null } | null; b: { n: number; share: number; rate: number | null } | null; used: boolean; why: string | null }
export type Adjusted = {
  dim: Dim
  measure: MeasureId | DaysMeasure
  a: { name: string; raw: number; kept: number; adj: number } // raw 실제, kept 쓴 칸만으로 다시 센 값, adj 비교 쪽 구성으로 맞춘 값
  b: { name: string; raw: number; kept: number }
  moved: Gap | null // 맞추니 이쪽 값이 얼마나 달라졌나(kept → adj)
  gapRaw: Gap | null // 이쪽이 비교 쪽보다(실제)
  gapAdj: Gap | null // 이쪽이 비교 쪽보다(맞춘 뒤, 비교 쪽도 같은 칸만)
  covered: number // 쓴 몫 %(두 쪽 가운데 작은 쪽)
  cells: number
  rows: AdjustRow[] // 칸마다의 표(진료일수는 없음)
  sentences: string[]
}
type Why = { why: string }

// ── 글과 숫자 ─────────────────────────────────────────────

const tidy = (x: number) => Math.round(x * 1e6) / 1e6 // 같은 값이 소수 끝에서 어긋나 1원 모자라 보이지 않게
type AnyMeasure = MeasureId | DaysMeasure
export const measureName = (m: AnyMeasure) => (m === 'perPatient' ? '환자 1명당 매출' : METRICS[m].name)
const unitOf = (m: AnyMeasure) => (m === 'perPatient' ? '원' : METRICS[m].unit)
const TOTALS: ReadonlySet<AnyMeasure> = new Set<AnyMeasure>(['revenue', 'visits', 'fresh', 'back']) // 합계는 사람을 쪼개지 않는다(1,813.6명 → 1,813명)
export const measureText = (m: AnyMeasure, value: number) => exactText(m === 'perPatient' ? 'perVisit' : m, TOTALS.has(m) ? Math.trunc(value) : value)

function gapOf(m: AnyMeasure, now: number, base: number): Gap | null {
  if (unitOf(m) === '%') return { kind: 'point', value: tidy(now - base) }
  return base <= 0 ? null : { kind: 'rate', value: tidy(((now - base) / base) * 100) }
}

/** 크고 작음만 적는다. 어느 쪽이 낫다고 하지 않는다 */
function gapText(m: AnyMeasure, gap: Gap | null): string | null {
  if (gap === null) return null
  const size = oneText(Math.abs(gap.value))
  if (size === '0') return null
  const [more, less] = unitOf(m) === '명' ? ['많아요', '적어요'] : ['높아요', '낮아요']
  return `${size}${gap.kind === 'point' ? '%p' : '%'} ${gap.value > 0 ? more : less}`
}

const ONE_BY_ONE = '조건은 하나씩만 맞춰요. 두 조건을 한꺼번에 맞춘 값이 아니에요.'
const DOCTORS = '맡은 환자가 서로 달라 생기는 차이를 줄여 본 숫자예요. 진료를 평가하는 숫자가 아니에요.'

function rawSentence(m: AnyMeasure, a: Adjusted['a'], b: Adjusted['b'], gap: Gap | null): string {
  const [name, left, right] = [measureName(m), measureText(m, a.raw), measureText(m, b.raw)]
  const diff = gapText(m, gap)
  return `실제 ${name}${josa(name, '은/는')} ${a.name} ${left}, ${b.name} ${right}${diff ? `${josa(right, '로/으로')} ${a.name} 쪽이 ${diff}.` : `${josa(right, '로/으로')} 거의 같아요.`}`
}

function fitSentence(m: AnyMeasure, how: string, a: Adjusted['a'], b: Adjusted['b'], gap: Gap | null): string {
  const [left, right] = [measureText(m, a.adj), measureText(m, b.kept)]
  const diff = gapText(m, gap)
  return `${how} 맞추면 ${a.name}${josa(a.name, '은/는')} ${left}${josa(left, '로/으로')}, ${b.name}(${right})${diff ? `보다 ${diff}.` : `${josa(b.name, '와/과')} 거의 같아요.`}`
}

// ── 칸으로 맞추기 ───────────────────────────────────────────

const add = (list: readonly number[]) => list.reduce((s, x) => s + x, 0)

/** 이쪽(a)을 비교 쪽(b)의 구성으로 맞춘다. doctors = 원장님끼리 견줄 때(평가가 아니라는 글을 더한다) */
export function adjust(dim: Exclude<Dim, 'days'>, measure: MeasureId, a: CellSide, b: CellSide, { doctors = false }: { doctors?: boolean } = {}): Adjusted | Why {
  const per: Per = MEASURES[measure]
  const scale = unitOf(measure) === '%' ? 100 : 1
  const word = DIM_NAMES[dim]
  const live = [a, b].map((s) => s.cells.filter((c) => c.n > 0))
  for (const [i, s] of [a, b].entries()) {
    if (live[i].length === 0) return { why: `${s.name}의 ${word}별 자료가 없어요` }
    if (live[i].every((c) => c.hit === null)) return { why: `${s.name}의 ${measureName(measure)}${josa(measureName(measure), '을/를')} 몰라서 맞출 수 없어요` }
  }
  const total = [a, b].map((s, i) => Math.max(s.whole?.n ?? 0, add(live[i].map((c) => c.n))))
  const raw = [a, b].map((s, i) => {
    if (s.whole && s.whole.hit !== null && s.whole.n > 0) return (s.whole.hit / s.whole.n) * scale
    const known = live[i].filter((c) => c.hit !== null)
    return (add(known.map((c) => c.hit ?? 0)) / add(known.map((c) => c.n))) * scale
  })
  const [inA, inB] = live.map((list) => new Map(list.map((c) => [c.key, c])))
  const cellOf = (c: Cell | undefined, all: number) => (c ? { n: c.n, share: (c.n / all) * 100, rate: c.hit === null ? null : (c.hit / c.n) * scale } : null)
  const rows = [...new Map([...live[0], ...live[1]].map((c) => [c.key, c.label])).entries()].map(([key, label]): AdjustRow => {
    const [x, y] = [inA.get(key), inB.get(key)]
    const why = !y ? `${b.name}에 없는 칸이에요` : !x ? `${a.name}에 없는 칸이에요` : Math.min(x.n, y.n) < MIN_N[per] ? `표본이 적어요(${N_TEXT[per]}은 있어야 해요)` : x.hit === null || y.hit === null ? '값을 모르는 칸이에요' : null
    return { key, label, a: cellOf(x, total[0]), b: cellOf(y, total[1]), used: why === null, why }
  })
  const used = rows.filter((r) => r.used).map((r) => [inA.get(r.key)!, inB.get(r.key)!] as const)
  const [nA, nB] = [add(used.map(([x]) => x.n)), add(used.map(([, y]) => y.n))]
  const covered = tidy(Math.min(nA / total[0], nB / total[1]) * 100)
  if (covered < MIN_COVER) return { why: `${word}별로 함께 견줄 수 있는 몫이 ${oneText(covered)}%뿐이에요(${MIN_COVER}%는 있어야 해요). 칸마다 양쪽에 ${N_TEXT[per]}은 있어야 세요` }

  const kept = [(add(used.map(([x]) => x.hit ?? 0)) / nA) * scale, (add(used.map(([, y]) => y.hit ?? 0)) / nB) * scale]
  const adj = add(used.map(([x, y]) => (y.n / nB) * ((x.hit ?? 0) / x.n))) * scale
  const sideA = { name: a.name, raw: tidy(raw[0]), kept: tidy(kept[0]), adj: tidy(adj) }
  const sideB = { name: b.name, raw: tidy(raw[1]), kept: tidy(kept[1]) }
  const gaps = { moved: gapOf(measure, sideA.adj, sideA.kept), gapRaw: gapOf(measure, sideA.raw, sideB.raw), gapAdj: gapOf(measure, sideA.adj, sideB.kept) }

  const sentences = [rawSentence(measure, sideA, sideB, gaps.gapRaw)]
  if (covered < 100) {
    const dropped = rows.filter((r) => !r.used).map((r) => r.label)
    const left = measureText(measure, sideB.kept)
    sentences.push(`양쪽에 다 있고 표본이 넉넉한 칸만 썼어요. ${oneText(tidy(100 - covered))}%는 빼고 셌어요(${dropped.length > 0 ? dropped.join(' · ') : '수가 적어 나뉘지 않은 몫'}). 쓴 칸만 다시 세면 ${a.name} ${measureText(measure, sideA.kept)}, ${b.name} ${left}${left.endsWith('%') ? '예요' : '이에요'}.`)
  }
  const same = used.every(([x, y]) => Math.abs(x.n / nA - y.n / nB) < 1e-9)
  const leftGap = gapText(measure, gaps.gapAdj)
  const still = covered < 100 && leftGap ? `남은 칸은 ${word} 구성이 같아서 맞춰도 그대로고, ${a.name} 쪽이 ${leftGap}.` : `${word} 구성이 같아서 맞춰도 값이 그대로예요.`
  sentences.push(same ? still : fitSentence(measure, `${word} 구성을 ${b.name}${josa(b.name, '와/과')} 같게`, sideA, sideB, gaps.gapAdj), ONE_BY_ONE)
  if (doctors) sentences.push(DOCTORS)
  return { dim, measure, a: sideA, b: sideB, ...gaps, covered, cells: used.length, rows, sentences }
}

// ── 진료일수로 맞추기 ─────────────────────────────────────────

/** total = 합, days = 그 값을 아는 문 연 날(원장님이면 진료한 날), openDays = 문 연 날 */
export type DaySide = { name: string; total: number | null; days: number; openDays: number }

export function daySideOf(name: string, measure: DaysMeasure, sum: Sum): DaySide {
  return { name, total: sum[measure], days: measure === 'revenue' ? sum.revenueDays : measure === 'visits' ? sum.visitDays : sum.freshDays, openDays: sum.openDays }
}

/** 하루 평균 × 비교 쪽 날 수. 숫자를 모르는 날은 양쪽 다 세지 않는다 */
export function adjustDays(measure: DaysMeasure, a: DaySide, b: DaySide, { doctors = false }: { doctors?: boolean } = {}): Adjusted | Why {
  const name = measureName(measure)
  const object = `${name}${josa(name, '을/를')}`
  for (const s of [a, b]) {
    if (s.total === null) return { why: `${s.name}의 ${object} 몰라서 맞출 수 없어요` }
    if (s.days < MIN_OPEN) return { why: `${s.name}에 ${object} 아는 날이 ${s.days}일뿐이에요(${MIN_OPEN}일은 있어야 해요)` }
    if ((s.days / s.openDays) * 100 < MIN_COVER) return { why: `${s.name}에 문 연 날 ${s.openDays}일 가운데 ${s.days}일(${oneText((s.days / s.openDays) * 100)}%)만 ${object} 알아요(${MIN_COVER}%는 있어야 해요)` }
  }
  const [rawA, rawB] = [a.total ?? 0, b.total ?? 0]
  const sideA = { name: a.name, raw: rawA, kept: rawA, adj: tidy((rawA * b.days) / a.days) }
  const sideB = { name: b.name, raw: rawB, kept: rawB }
  const gaps = { moved: gapOf(measure, sideA.adj, rawA), gapRaw: gapOf(measure, rawA, rawB), gapAdj: gapOf(measure, sideA.adj, rawB) }
  const sentences = [
    rawSentence(measure, sideA, sideB, gaps.gapRaw),
    a.days === b.days ? '진료일수가 같아서 맞춰도 값이 그대로예요.' : fitSentence(measure, `진료일수를 ${b.name}${josa(b.name, '와/과')} 같게(${a.days}일 → ${b.days}일)`, sideA, sideB, gaps.gapAdj),
  ]
  const partly = [a, b].filter((s) => s.days < s.openDays)
  if (partly.length > 0) sentences.push(`${object} 아는 날만 셌어요(${partly.map((s) => `${s.name} ${s.openDays}일 가운데 ${s.days}일`).join(' · ')}).`)
  sentences.push(ONE_BY_ONE)
  if (doctors) sentences.push(DOCTORS)
  return { dim: 'days', measure, a: sideA, b: sideB, ...gaps, covered: tidy(Math.min(a.days / a.openDays, b.days / b.openDays, 1) * 100), cells: 1, rows: [], sentences }
}

// ── 칸 만들기 ─────────────────────────────────────────────

/** [이름, 밑, 위] 줄에서 칸. 같은 이름은 더한다(여러 달 저장본) — 내원 · 신환 · 금액 · 날만. 환자 수는 달끼리 겹쳐서 한 저장본 것만 넣는다 */
export function cellsFrom(rows: readonly (readonly [label: string, n: number | null, hit: number | null])[]): Cell[] {
  const cells = new Map<string, Cell>()
  for (const [label, n, hit] of rows) {
    if (n === null || n <= 0) continue
    const c = cells.get(label)
    if (!c) cells.set(label, { key: label, label, n, hit })
    else cells.set(label, { ...c, n: c.n + n, hit: c.hit === null || hit === null ? null : c.hit + hit })
  }
  return [...cells.values()]
}

const [FIRST_HOUR, LAST_HOUR] = [8, 20]

/** 0~23시 숫자 둘(접수 수 · 그 시각 첫 접수의 매출)에서 시간 칸. 9시 전과 20시부터는 한 칸으로 접는다 */
export function hourCells(visits: readonly number[], won: readonly number[] | null): Cell[] {
  const cells: Cell[] = []
  for (let h = FIRST_HOUR; h <= LAST_HOUR; h++) {
    const inside = (_: number, at: number) => (h === FIRST_HOUR ? at <= h : h === LAST_HOUR ? at >= h : at === h)
    cells.push({ key: String(h), label: h === FIRST_HOUR ? `${h + 1}시 전` : h === LAST_HOUR ? `${h}시부터` : `${h}시`, n: add(visits.filter(inside)), hit: won === null ? null : add(won.filter(inside)) })
  }
  return cells
}

const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일']

/** 날 숫자에서 요일 칸. 요일마다 그 요일만 남긴 날로 기간 합(sumOf)을 다시 부른다 — 세는 규칙이 지표와 같게 */
export function weekdayCells(input: ClinicInput, range: DateRange, measure: (typeof MEASURES_OF.weekday)[number] | 'revisit7' | 'revisit14'): Cell[] {
  const cut = cutRange(range, input.today)
  return WEEKDAYS.flatMap((label, i): Cell[] => {
    const sum = sumOf({ ...input.series, days: input.series.days.filter((d) => weekdayOf(d.day) === i + 1), appts: [] }, cut, input.facts, input.today)
    const [n, hit] = baseOf(sum, measure)
    return n > 0 ? [{ key: String(i + 1), label, n, hit }] : []
  })
}

function baseOf(sum: Sum, measure: Parameters<typeof weekdayCells>[2]): [n: number, hit: number | null] {
  switch (measure) {
    case 'revenuePerDay':
      return [sum.revenueDays, sum.revenue]
    case 'visitsPerDay':
      return [sum.visitDays, sum.visits]
    case 'freshPerDay':
      return [sum.freshDays, sum.fresh]
    case 'perVisit':
      return [sum.pair.visits, sum.pair.revenue]
    default: {
      const c = sum.cohort[measure === 'revisit7' ? 7 : measure === 'revisit14' ? 14 : 30]
      return [c.n, c.back]
    }
  }
}
