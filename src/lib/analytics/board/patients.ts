import { createPatientIds } from '@/lib/parsers/bit/patientIds'
import type { RxGroupDef } from '@/types/analysis'
import type { PatientIds } from '@/types/consumption'
import type { DateRange } from '@/types/dates'
import type { MixRow, PatientMix } from '@/types/stats'
import { toConsumptionRows, toFirstVisits, toPatientDays, toPatientPays, toStatsExtra, type StatsExtra } from '@/workers/stats/helperData'
import { addDays, compareYmd, diffDays, eachDay, monthOf, weekdayOf, weekStartOf } from '../dates'
import { groupMatches } from '../groupMatch'
import { patientMix, townNamer, townPlaceOf, type MixInput, type VisitLine } from '../patientMix'
import { docKey } from './docKey'
import type { BoardComputeInput } from './input'

// 환자 탭 합계 셈(spec stats-board REQ-10012 · design.md §3, 환자 자료 구역 — Worker 안에서만).
// 합계만 낸다: 숫자 · 묶음/코드/원장님 열쇠 · 'M/D' · 'M월' · 나이대 · 보험 · 동네 이름. 차트번호 · 환자별 날짜 줄은 내지 않는다.
// 셈의 한 칸 = 환자·날(접수 줄 patientDays 한 줄). 그날 접수 원장님 = 그날 접수 줄 가운데 null 아닌 가장 작은 코드(doctorStats와 같은 규칙),
// 그날 처방 = 그날 진료 줄 코드, 그날 진료비 = 금액 줄(환자·수납일) 합. 거르기 칸(처방 묶음 · 묶음에 든 코드 · 원장님 · 원장님 × 묶음)은
// 그 조건에 맞는 환자·날만 센다. 환자층 묶음(동네)은 5명 이상만 따로 두고 나머지는 '그 밖 N곳'으로 접는다(지금 저장본 foldRegions 규칙)

export type PatientsCount = [visits: number, patients: number, newPatients: number, first90: number]
export type SexSplit = [female: number, male: number, unknown: number]
/** 환자층 한 무리(사람 수). 줄 = [이름, 명] */
export type MixLite = { people: number; age: [string, number][]; insurance: [string, number][]; town: [string, number][] }
/** 처방별 신환·재진 한 줄: 열쇠 'code:' + 코드, 이름(모르면 null), 신환 명, 받은 환자 명 */
export type SplitLite = [key: string, label: string | null, newPatients: number, total: number]
export type PatientsCut = {
  now: PatientsCount
  prev: PatientsCount | null
  value: [newPatients: number, amount: number, visitDays: number] | null // 신환 1명당 매출 셈(금액 줄이 없으면 null)
  series: [newPatients: number, first90: number, returning: number][] // 칸(buckets)마다 내원 건
  heat: number[][] // 월~토 × 9~17시, 신환 명
  heatUnknown: number // 접수 시각을 모르는 신환 명
  sex: { all: SexSplit; new: SexSplit } | null // 0.18.0 미만 도우미 답이면 null
  mix: { all: MixLite; new: MixLite } | null // 전체 · 묶음 · 원장님 · 원장님 × 묶음 칸만(코드 칸은 null)
  split: SplitLite[] | null // 전체 · 원장님 칸만
}
export const INSURANCE_KINDS = ['건강보험', '자동차보험', '산재', '의료급여', '그 밖'] as const
export type InsuranceKind = (typeof INSURANCE_KINDS)[number]
/** 30일 재방문 줄: [이름, 보는 기간 환자, 30일 무리, 30일 안에 다시 온 수, 보는 기간 매출] */
export type BandRow = [label: string, patients: number, cohort: number, back: number, amount: number | null]
/** 연령대 × 묶음 줄: [이름, 환자, 내원(환자·날), 묶음 열쇠 → 그 묶음을 받은 날 수] */
export type AgeRxRow = [label: string, patients: number, visits: number, byGroup: Record<string, number>]
/** 보험 줄: [보험, 환자, 내원 건, 매출] */
export type InsRow = [kind: InsuranceKind, patients: number, visits: number, amount: number | null]
export type PatientsDoc = {
  revisit: { from: string; to: string; age: BandRow[]; town: BandRow[] } // from~to = 30일 무리를 세운 날(보는 기간 30일 앞)
  ageRx: AgeRxRow[]
  insurance: InsRow[]
  auto: [patients: number, visits: number, amount: number | null, total: number | null]
  // cells = 등급마다 [사람, 매출](칸 이름 'rows'는 환자 줄처럼 보여 바꿈, AC-10026.2)
  tiers: { from: string; to: string; people: number; amount: number | null; cells: [people: number, amount: number | null][] }
}
export type PatientsTotals = {
  v: 1
  range: DateRange
  bucket: 'day' | 'week' | 'month'
  buckets: string[]
  sexKnown: boolean
  paysKnown: boolean
  all: PatientsCut
  byRx: Record<string, PatientsCut> // 묶음 열쇠 · 'code:' + 묶음에 든 코드
  byDoc: Record<string, PatientsCut> // 원장님 열쇠 docKey(접수 원장님 코드)
  byDocRx: Record<string, Record<string, PatientsCut>> // 원장님 → 묶음 열쇠
  doc: { all: PatientsDoc; byDoc: Record<string, PatientsDoc> } // 80 · 83 · 81 · 82 · 84(처방 거르기 없음)
}

const MIN_GROUP = 5 // 환자층 묶음은 5명 이상만(MIN_REGION_PATIENTS와 같은 수)
const MAX_CODES = 40 // 처방 칸에 두는 코드 수
const MAX_SPLIT = 30 // 처방별 신환·재진 줄 수
const OPEN = 9 // 25 신환 요일·시간대 첫 칸(9시)
const CLOSE = 17 // 마지막 칸(17시)
const CHART_LIKE = /^\d{5,}$/
const REST_LABEL = /^그 밖 ([\d,]+)곳$/
const BANDS = ['20대 이하', '30대', '40대', '50대', '60대', '70대 이상'] as const
const TIER_EDGES = [1, 5, 20] // 1회 · 2–5회 · 6–20회 · 21회 넘게

// ── 칸 나누기 ─────────────────────────────────────────────

export type PatientBuckets = { bucket: PatientsTotals['bucket']; labels: string[]; indexOf(day: string): number }

const md = (ymd: string) => `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}`
const monthIndex = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1

/** 보는 기간 칸: 31일 이하 = 날('M/D'), 92일 이하 = 월요일 시작 주(첫 칸 이름은 기간 첫날), 그 밖 = 달('M월'). 기간 밖 날은 -1 */
export function patientBuckets(range: DateRange): PatientBuckets {
  const { from, to } = range
  const inside = (day: string) => compareYmd(day, from) >= 0 && compareYmd(day, to) <= 0
  const length = diffDays(from, to) + 1
  if (length <= 31) {
    return { bucket: 'day', labels: eachDay(range).map(md), indexOf: (day) => (inside(day) ? diffDays(from, day) : -1) }
  }
  if (length <= 92) {
    const head = weekStartOf(from)
    const labels: string[] = []
    for (let start = head; compareYmd(start, to) <= 0; start = addDays(start, 7)) labels.push(md(compareYmd(start, from) < 0 ? from : start))
    return { bucket: 'week', labels, indexOf: (day) => (inside(day) ? diffDays(head, weekStartOf(day)) / 7 : -1) }
  }
  const first = monthIndex(monthOf(from))
  const labels: string[] = []
  for (let at = first; at <= monthIndex(monthOf(to)); at++) labels.push(`${(at % 12) + 1}월`)
  return { bucket: 'month', labels, indexOf: (day) => (inside(day) ? monthIndex(monthOf(day)) - first : -1) }
}

// ── 환자층 ────────────────────────────────────────────────

const safeLabel = (label: string) => (CHART_LIKE.test(label) ? '알 수 없음' : label)

// 동네 목록: 5명 미만 row 줄을 '그 밖 N곳' 한 줄로 접는다(forSave foldPlaces와 같은 규칙, 이미 접힌 목록은 그대로)
function foldTowns(rows: readonly MixRow[]): MixRow[] {
  const small = rows.filter((row) => row.kind === 'row' && row.people < MIN_GROUP)
  if (small.length === 0) return [...rows]
  const kept = rows.filter((row) => !small.includes(row))
  const rest = kept.find((row) => row.kind === 'rest')
  const places = (rest === undefined ? 0 : Number(REST_LABEL.exec(rest.label)?.[1]?.replace(/,/g, '') ?? 0)) + small.length
  const people = (rest?.people ?? 0) + small.reduce((sum, row) => sum + row.people, 0)
  const folded: MixRow = { label: `그 밖 ${places.toLocaleString('en-US')}곳`, people, visits: 0, share: 0, kind: 'rest', previous: null }
  const others = kept.filter((row) => row !== rest)
  const at = others.filter((row) => row.kind === 'row').length
  return [...others.slice(0, at), folded, ...others.slice(at)]
}

/** 환자 구성(patientMix) → 저장하는 가벼운 모양: 사람이 있는 줄만, 동네는 5명 미만을 접는다 */
export function liteMix(mix: PatientMix): MixLite {
  const rows = (list: readonly MixRow[]) => list.filter((row) => row.people > 0).map((row): [string, number] => [safeLabel(row.label), row.people])
  return { people: mix.total.people, age: rows(mix.age), insurance: rows(mix.insurance), town: rows(foldTowns(mix.town)) }
}

/** 접수 보험 이름 → 81 · 82의 보험 종류 */
export function insuranceKind(name: string | null): InsuranceKind {
  const text = (name ?? '').replace(/\s/g, '')
  if (text.includes('자동차') || text.includes('자보')) return '자동차보험'
  if (text.includes('산재')) return '산재'
  // 비트 이름 '보호1종' · '보호2종' · '행여'(행려 환자)도 의료급여다(stats-ins-town AC-10601.1)
  if (['의료급여', '의료보호', '보호', '행려', '행여'].some((word) => text.includes(word))) return '의료급여'
  if (text.includes('건강') || text.includes('건보') || text.includes('차상위') || text.includes('공단')) return '건강보험'
  return '그 밖'
}

// 그날 나이(만)로 80 · 83의 여섯 연령대. 생년월일이 없거나 이상하면 null
function bandOf(birth: string | null, day: string): string | null {
  if (birth === null) return null
  const years = Number(day.slice(0, 4)) - Number(birth.slice(0, 4))
  const age = day.slice(5) < birth.slice(5) ? years - 1 : years
  if (!(age >= 0 && age <= 120)) return null
  return BANDS[Math.min(Math.max(Math.floor(age / 10) - 2, 0), BANDS.length - 1)] ?? null
}

// ── 환자·날 ──────────────────────────────────────────────

type Day = {
  p: number
  d: string
  receptions: number
  isNew: boolean
  f90: number
  codes: string[]
  doc: string | null
  hour: number | null
  ins: string | null // 그날 첫 접수 보험
  insHour: number | null
  amount: number
  groups: boolean[] // 묶음 차례마다 맞음
}
type Cut = (day: Day) => boolean

/**
 * 대소문자만 다른 처방코드를 한 꼴로 맞춘다(misread-fix AC-14703.2). 있는 꼴 가운데 글자 차례로 앞선 것(MT210 · mt210이면 MT210)이라
 * 자료 차례와 상관없이 같다. codes = 그 기간 코드 — 기간 밖 옛 꼴까지 주면 요즘 줄의 코드가 바뀐다
 */
export function oneSpelling(codes: ReadonlySet<string>): (code: string) => string {
  const forms = new Map<string, string>()
  for (const code of codes) {
    const key = code.toUpperCase()
    const seen = forms.get(key)
    if (seen === undefined || code < seen) forms.set(key, code)
  }
  return (code) => forms.get(code.toUpperCase()) ?? code
}

/** 처방 이름 찾기. 글자가 똑같은 줄이 먼저이고, 없으면 대소문자만 다른 줄 */
export function nameFinder(names: ReadonlyMap<string, string>): (code: string) => string | null {
  const folded = new Map([...names].filter(([, name]) => name !== '').map(([code, name]) => [code.toUpperCase(), name]))
  return (code) => names.get(code) || folded.get(code.toUpperCase()) || null
}

const keyOf = (p: number, d: string) => `${p}|${d}`
const within = (day: string, range: DateRange) => compareYmd(day, range.from) >= 0 && compareYmd(day, range.to) <= 0

// ids는 toStatsExtra · 금액 줄 · 첫 내원과 같은 표를 넘긴다(같은 환자 = 같은 번호, 줄 차례와 상관없이)
function buildDays(input: BoardComputeInput, extra: StatsExtra, ids: PatientIds): { days: Day[]; paysKnown: boolean } {
  const { rows, groups } = input
  const byKey = new Map<string, Day>()
  for (const one of toPatientDays(rows, ids)) {
    const key = keyOf(one.patient, one.date)
    const seen = byKey.get(key)
    if (seen !== undefined) {
      seen.receptions += one.receptions
      seen.isNew ||= one.firstVisit
      seen.f90 += one.first90 ?? 0
      continue
    }
    byKey.set(key, { p: one.patient, d: one.date, receptions: one.receptions, isNew: one.firstVisit, f90: one.first90 ?? 0, codes: [], doc: null, hour: null, ins: null, insHour: null, amount: 0, groups: [] })
  }
  for (const row of toConsumptionRows(rows, ids)) byKey.get(keyOf(row.patient, row.date))?.codes.push(row.rxCode)
  const firstLine = new Set<string>()
  for (const line of extra.visits) {
    if (line.p < 0) continue
    const day = byKey.get(keyOf(line.p, line.d))
    if (day === undefined) continue
    if (line.doc !== null && (day.doc === null || line.doc < day.doc)) day.doc = line.doc
    if (line.h !== null && (day.hour === null || line.h < day.hour)) day.hour = line.h
    // 그날 첫 접수(시각이 가장 이른 줄, 시각 모르는 줄은 뒤) 보험
    const key = keyOf(line.p, line.d)
    if (!firstLine.has(key) || (line.h !== null && (day.insHour === null || line.h < day.insHour))) {
      firstLine.add(key)
      day.ins = line.ins
      day.insHour = line.h
    }
  }
  const pays = toPatientPays(rows, ids)
  for (const pay of pays ?? []) {
    const day = byKey.get(keyOf(pay.p, pay.d))
    if (day !== undefined) day.amount += pay.amount
  }
  const days = [...byKey.values()]
  for (const day of days) day.groups = groups.map((def) => groupMatches(def, day.codes))
  return { days, paysKnown: pays !== null }
}

// ── 칸 하나 ──────────────────────────────────────────────

type Ctx = {
  input: BoardComputeInput
  extra: StatsExtra
  first: Map<number, string>
  now: Day[]
  prev: Day[] | null
  buckets: PatientBuckets
  sexOf: Map<number, 'M' | 'F' | null> | null
  paysKnown: boolean
  payOf: Map<number, number> // 보는 기간 환자 진료비 합(금액 줄 그대로, patientValue와 같다)
  daysOf: Map<number, number> // 보는 기간 환자 내원 날 수
  dayOf: Map<string, Day>
}

function countOf(list: readonly Day[]): PatientsCount {
  let visits = 0
  let first90 = 0
  const people = new Set<number>()
  const fresh = new Set<number>()
  for (const day of list) {
    visits += day.receptions
    people.add(day.p)
    if (day.isNew) fresh.add(day.p)
    else first90 += day.f90
  }
  return [visits, people.size, fresh.size, first90]
}

function sexSplit(people: Iterable<number>, sexOf: Map<number, 'M' | 'F' | null>): SexSplit {
  const out: SexSplit = [0, 0, 0]
  for (const p of people) {
    const sex = sexOf.get(p)
    out[sex === 'F' ? 0 : sex === 'M' ? 1 : 2]++
  }
  return out
}

function mixOf(ctx: Ctx, cut: Cut | null): { all: MixLite; new: MixLite } {
  const { range } = ctx.input
  const visits: VisitLine[] =
    cut === null
      ? ctx.extra.visits
      : ctx.extra.visits.filter((line) => {
          if (line.p < 0 || !within(line.d, range)) return false
          const day = ctx.dayOf.get(keyOf(line.p, line.d))
          return day !== undefined && cut(day)
        })
  const mixInput: MixInput = { from: range.from, to: range.to, previous: null, visits, people: ctx.extra.people, first: ctx.first }
  return { all: liteMix(patientMix(mixInput, 'all')), new: liteMix(patientMix(mixInput, 'new')) }
}

function splitOf(ctx: Ctx, list: readonly Day[]): SplitLite[] {
  const nameOf = nameFinder(new Map(ctx.input.rows.codes))
  const tallies = new Map<string, { seen: Set<number>; fresh: Set<number> }>()
  const inList = new Set<string>()
  for (const day of list) for (const code of day.codes) inList.add(code)
  const spell = oneSpelling(inList)
  for (const day of list) {
    for (const code of new Set(day.codes.map(spell))) {
      const tally = tallies.get(code) ?? { seen: new Set<number>(), fresh: new Set<number>() }
      tally.seen.add(day.p)
      if (day.isNew) tally.fresh.add(day.p)
      tallies.set(code, tally)
    }
  }
  return [...tallies]
    .sort(([a, x], [b, y]) => y.seen.size - x.seen.size || (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, MAX_SPLIT)
    .map(([code, tally]) => {
      const name = ctx.input.codeNames[code] || nameOf(code)
      return [`code:${code}`, name === null || CHART_LIKE.test(name) ? null : name, tally.fresh.size, tally.seen.size]
    })
}

/**
 * 카드 19 판정(신환 · 90일초진 · 재진 건, new-stay AC-10903.3도 같이 쓴다): 환자·날 하나에서 신환 표시면 신환 1건,
 * 아니면 90일초진 접수 수만큼 90일초진, 나머지 접수가 재진이다
 */
export function visitKinds(isNew: boolean, first90: number, receptions: number): [fresh: number, first90: number, returning: number] {
  const fresh = isNew ? 1 : 0
  const f90 = isNew ? 0 : first90
  return [fresh, f90, receptions - fresh - f90]
}

function cutOf(ctx: Ctx, cut: Cut | null, extras: { mix: boolean; split: boolean }): PatientsCut {
  const now = cut === null ? ctx.now : ctx.now.filter(cut)
  const prev = ctx.prev === null ? null : cut === null ? ctx.prev : ctx.prev.filter(cut)
  const series = ctx.buckets.labels.map((): [number, number, number] => [0, 0, 0])
  const heat = Array.from({ length: 6 }, () => Array.from({ length: CLOSE - OPEN + 1 }, () => 0))
  let heatUnknown = 0
  const firstNew = new Map<number, Day>()
  for (const day of now) {
    const cell = series[ctx.buckets.indexOf(day.d)]
    if (cell !== undefined) {
      const [fresh, f90, returning] = visitKinds(day.isNew, day.f90, day.receptions)
      cell[0] += fresh
      cell[1] += f90
      cell[2] += returning
    }
    if (day.isNew) {
      const seen = firstNew.get(day.p)
      if (seen === undefined || compareYmd(day.d, seen.d) < 0) firstNew.set(day.p, day)
    }
  }
  for (const day of firstNew.values()) {
    const weekday = weekdayOf(day.d)
    if (weekday === 7) continue
    if (day.hour === null) heatUnknown++
    else heat[weekday - 1]![Math.min(Math.max(day.hour, OPEN), CLOSE) - OPEN]!++
  }
  const people = new Set(now.map((day) => day.p))
  const fresh = [...firstNew.keys()]
  const value: PatientsCut['value'] = ctx.paysKnown
    ? [fresh.length, fresh.reduce((sum, p) => sum + (ctx.payOf.get(p) ?? 0), 0), fresh.reduce((sum, p) => sum + (ctx.daysOf.get(p) ?? 0), 0)]
    : null
  return {
    now: countOf(now),
    prev: prev === null ? null : countOf(prev),
    value,
    series,
    heat,
    heatUnknown,
    sex: ctx.sexOf === null ? null : { all: sexSplit(people, ctx.sexOf), new: sexSplit(fresh, ctx.sexOf) },
    mix: extras.mix ? mixOf(ctx, cut) : null,
    split: extras.split ? splitOf(ctx, now) : null,
  }
}

// ── 원장님 칸(80 · 83 · 81 · 82 · 84) ─────────────────────

function revisitOf(ctx: Ctx, days: readonly Day[], cut: Cut | null, now: readonly Day[]): PatientsDoc['revisit'] {
  const { range, rows } = ctx.input
  const from = compareYmd(addDays(range.from, -30), rows.from) < 0 ? rows.from : addDays(range.from, -30)
  const end = compareYmd(range.to, rows.to) < 0 ? range.to : rows.to
  const to = addDays(end, -30)
  // 무리: 무리 칸(from~to)에 온 환자의 그 칸 첫 내원(d0). 다시 옴 = d0 뒤 30일 안 내원(원장님 상관없이)
  const startOf = new Map<number, string>()
  for (const day of days) {
    if (!within(day.d, { from, to }) || (cut !== null && !cut(day))) continue
    const seen = startOf.get(day.p)
    if (seen === undefined || compareYmd(day.d, seen) < 0) startOf.set(day.p, day.d)
  }
  const visitsOf = new Map<number, string[]>()
  for (const day of days) {
    if (!startOf.has(day.p)) continue
    const list = visitsOf.get(day.p)
    if (list === undefined) visitsOf.set(day.p, [day.d])
    else list.push(day.d)
  }
  const back = (p: number, d0: string) => (visitsOf.get(p) ?? []).some((d) => compareYmd(d, d0) > 0 && diffDays(d0, d) <= 30)

  type Tally = { people: Set<number>; cohort: number; back: number; amount: number }
  const tallies = { age: new Map<string, Tally>(), town: new Map<string, Tally>() }
  const ageOf = (p: number) => bandOf(ctx.extra.people.get(p)?.birth ?? null, range.to)
  // 동네 = 21(patientMix)과 같은 열쇠 · 이름(stats-ins-town REQ-10602). 80이 센 사람마다 한 번 구한다
  const places = new Map<number, ReturnType<typeof townPlaceOf>>()
  const placeOf = (p: number) => {
    if (!places.has(p)) places.set(p, townPlaceOf(ctx.extra.people.get(p)?.area ?? null))
    return places.get(p) ?? null
  }
  const tally = <T extends Tally>(map: Map<string, T>, key: string, blank: () => T) => {
    const got = map.get(key) ?? blank()
    map.set(key, got)
    return got
  }
  const blank = (): Tally => ({ people: new Set(), cohort: 0, back: 0, amount: 0 })
  const groupsOf = (p: number): Tally[] => {
    const out: Tally[] = []
    const age = ageOf(p)
    if (age !== null) out.push(tally(tallies.age, age, blank))
    const townKey = placeOf(p)?.townKey ?? null
    if (townKey !== null) out.push(tally(tallies.town, townKey, blank))
    return out
  }
  for (const day of now) {
    for (const one of groupsOf(day.p)) {
      one.people.add(day.p)
      one.amount += day.amount
    }
  }
  for (const [p, d0] of startOf) {
    const again = back(p, d0)
    for (const one of groupsOf(p)) {
      one.cohort++
      if (again) one.back++
    }
  }
  const row = (label: string, one: Tally): BandRow => [label, one.people.size, one.cohort, one.back, ctx.paysKnown ? one.amount : null]
  const age = BANDS.flatMap((band) => {
    const one = tallies.age.get(band)
    return one !== undefined && one.people.size >= MIN_GROUP ? [row(band, one)] : []
  })
  // 이름은 5명 거르기 앞 열쇠 모두 · [구·시]가 있는 사람 모두로 짓는다(21 townLabeler와 같이, AC-10602.3)
  const cityPeople = new Map<string, number>()
  for (const place of places.values()) {
    if (place !== null) cityPeople.set(place.cityKey, (cityPeople.get(place.cityKey) ?? 0) + 1)
  }
  const townName = townNamer(cityPeople, tallies.town.keys())
  const town = [...tallies.town]
    .filter(([, one]) => one.people.size >= MIN_GROUP)
    .map(([key, one]) => row(townName(key), one))
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  return { from, to, age, town }
}

function docOf(ctx: Ctx, cut: Cut | null): PatientsDoc {
  const { input, paysKnown } = ctx
  const all = [...ctx.dayOf.values()]
  const now = cut === null ? ctx.now : ctx.now.filter(cut)
  const groups: readonly RxGroupDef[] = input.groups

  // 83: 연령대마다 내원(환자·날) 가운데 묶음을 받은 날
  const ageRx = new Map<string, { people: Set<number>; visits: number; by: number[] }>()
  for (const day of now) {
    const band = bandOf(ctx.extra.people.get(day.p)?.birth ?? null, input.range.to)
    if (band === null) continue
    const one = ageRx.get(band) ?? { people: new Set<number>(), visits: 0, by: groups.map(() => 0) }
    one.people.add(day.p)
    one.visits++
    day.groups.forEach((hit, i) => {
      if (hit) one.by[i]!++
    })
    ageRx.set(band, one)
  }
  const ageRxRows = BANDS.flatMap((band): AgeRxRow[] => {
    const one = ageRx.get(band)
    if (one === undefined || one.people.size < MIN_GROUP) return []
    const by: Record<string, number> = {}
    groups.forEach((def, i) => {
      by[def.id] = (by[def.id] ?? 0) + (one.by[i] ?? 0)
    })
    return [[band, one.people.size, one.visits, by]]
  })

  // 81 · 82: 접수 줄마다 그 줄 보험(내원 건 · 환자), 진료비는 그날 첫 접수 보험으로
  const ins = new Map<InsuranceKind, { people: Set<number>; visits: number; amount: number }>(INSURANCE_KINDS.map((kind) => [kind, { people: new Set(), visits: 0, amount: 0 }]))
  for (const line of ctx.extra.visits) {
    if (line.p < 0 || !within(line.d, input.range)) continue
    const day = ctx.dayOf.get(keyOf(line.p, line.d))
    if (day === undefined || (cut !== null && !cut(day))) continue
    const one = ins.get(insuranceKind(line.ins))!
    one.people.add(line.p)
    one.visits++
  }
  for (const day of now) ins.get(insuranceKind(day.ins))!.amount += day.amount
  const insurance = INSURANCE_KINDS.flatMap((kind): InsRow[] => {
    const one = ins.get(kind)!
    if (kind === '그 밖' && one.people.size === 0 && one.visits === 0 && one.amount === 0) return []
    return [[kind, one.people.size, one.visits, paysKnown ? one.amount : null]]
  })
  const total = now.reduce((sum, day) => sum + day.amount, 0)
  const autoRow = ins.get('자동차보험')!
  const auto: PatientsDoc['auto'] = [autoRow.people.size, autoRow.visits, paysKnown ? autoRow.amount : null, paysKnown ? total : null]

  // 84: 최근 12달(불러온 범위 안) 내원 날 수
  const end = compareYmd(input.range.to, input.rows.to) < 0 ? input.range.to : input.rows.to
  const head = addDays(end, -364)
  const span = { from: compareYmd(head, input.rows.from) < 0 ? input.rows.from : head, to: end }
  const perPerson = new Map<number, { days: number; amount: number }>()
  for (const day of all) {
    if (!within(day.d, span) || (cut !== null && !cut(day))) continue
    const one = perPerson.get(day.p) ?? { days: 0, amount: 0 }
    one.days++
    one.amount += day.amount
    perPerson.set(day.p, one)
  }
  const tiers = Array.from({ length: TIER_EDGES.length + 1 }, () => ({ people: 0, amount: 0 }))
  for (const one of perPerson.values()) {
    const at = TIER_EDGES.findIndex((edge) => one.days <= edge)
    const tier = tiers[at < 0 ? TIER_EDGES.length : at]!
    tier.people++
    tier.amount += one.amount
  }
  const tierAmount = tiers.reduce((sum, one) => sum + one.amount, 0)
  return {
    revisit: revisitOf(ctx, all, cut, now),
    ageRx: ageRxRows,
    insurance,
    auto,
    tiers: {
      ...span,
      people: perPerson.size,
      amount: paysKnown ? tierAmount : null,
      cells: tiers.map((one): [number, number | null] => [one.people, paysKnown ? one.amount : null]),
    },
  }
}

// ── 합계 ──────────────────────────────────────────────────

export function computePatients(input: BoardComputeInput): PatientsTotals | null {
  const { rows, range } = input
  const ids = createPatientIds()
  const extra = toStatsExtra(rows, ids)
  if (extra === null) return null
  const { days, paysKnown } = buildDays(input, extra, ids)
  const prevRange = input.prev !== null && compareYmd(input.prev.from, rows.from) >= 0 && compareYmd(input.prev.to, rows.to) <= 0 ? input.prev : null
  const now = days.filter((day) => within(day.d, range))
  const prev = prevRange === null ? null : days.filter((day) => within(day.d, prevRange))
  const sexes = rows.extra?.sexes
  const payOf = new Map<number, number>()
  for (const pay of toPatientPays(rows, ids) ?? []) if (within(pay.d, range)) payOf.set(pay.p, (payOf.get(pay.p) ?? 0) + pay.amount)
  const daysOf = new Map<number, number>()
  for (const day of now) daysOf.set(day.p, (daysOf.get(day.p) ?? 0) + 1)
  const buckets = patientBuckets(range)
  const ctx: Ctx = {
    input,
    extra,
    first: toFirstVisits(rows, ids),
    now,
    prev,
    buckets,
    sexOf: sexes === undefined ? null : new Map(sexes.map(([chart, sex]) => [ids.idOf(chart), sex])),
    paysKnown,
    payOf,
    daysOf,
    dayOf: new Map(days.map((day) => [keyOf(day.p, day.d), day])),
  }

  const groupCuts = new Map<string, Cut>()
  input.groups.forEach((def, i) => {
    if (!groupCuts.has(def.id)) groupCuts.set(def.id, (day) => day.groups[i] === true)
  })
  const codes = [...new Set(input.groups.flatMap((def) => def.codes))].slice(0, MAX_CODES)
  const byRx: Record<string, PatientsCut> = {}
  for (const [key, cut] of groupCuts) byRx[key] = cutOf(ctx, cut, { mix: true, split: false })
  // 열쇠는 묶음에 적힌 글자 그대로 두고(저장된 옛 통계와 같은 열쇠), 셀 때는 대소문자만 다른 꼴을 모두 센다(misread-fix AC-14703.1)
  const forms = new Map<string, Set<string>>(codes.map((code) => [code.toUpperCase(), new Set()]))
  for (const day of days) for (const code of day.codes) forms.get(code.toUpperCase())?.add(code)
  for (const code of codes) {
    const same = [...forms.get(code.toUpperCase())!]
    byRx[`code:${code}`] = cutOf(ctx, (day) => same.some((form) => day.codes.includes(form)), { mix: false, split: false })
  }

  // 열쇠는 docKey — 숫자만 5자리 넘는 코드도 빼지 않는다(AC-10026.1)
  const doctors = [...new Set([...now, ...(prev ?? [])].flatMap((day) => (day.doc === null ? [] : [day.doc])))].sort()
  const byDoc: Record<string, PatientsCut> = {}
  const byDocRx: Record<string, Record<string, PatientsCut>> = {}
  const docs: Record<string, PatientsDoc> = {}
  for (const code of doctors) {
    const mine: Cut = (day) => day.doc === code
    byDoc[docKey(code)] = cutOf(ctx, mine, { mix: true, split: true })
    const inner: Record<string, PatientsCut> = {}
    for (const [key, cut] of groupCuts) inner[key] = cutOf(ctx, (day) => mine(day) && cut(day), { mix: true, split: false })
    byDocRx[docKey(code)] = inner
    docs[docKey(code)] = docOf(ctx, mine)
  }

  return {
    v: 1,
    range: { from: range.from, to: range.to },
    bucket: buckets.bucket,
    buckets: buckets.labels,
    sexKnown: sexes !== undefined,
    paysKnown,
    all: cutOf(ctx, null, { mix: true, split: true }),
    byRx,
    byDoc,
    byDocRx,
    doc: { all: docOf(ctx, null), byDoc: docs },
  }
}
