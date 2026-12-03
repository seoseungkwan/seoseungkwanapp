import type { PatientDay, RxGroupDef } from '@/types/analysis'
import type { ConsumptionRow } from '@/types/consumption'
import type {
  CompareGroup,
  DoctorLine,
  DoctorLines,
  DoctorRxBase,
  DoctorRxView,
  DoseLine,
  DoseRow,
  FreshRow,
  FreshWindow,
  Per,
  RxInterval,
  RxTimes,
  Split,
} from '@/types/stats'
import { addDays, addMonths, compareYmd, diffDays, monthOf, weekdayOf } from './dates'
import { NO_DOCTOR } from './doctorStats'
import { groupMatches } from './groupMatch'
import type { VisitLine } from './patientMix'

// 원장님별 진료 [환자 자료 구역] (spec room-rx REQ-9901). Worker 메모리의 진료 줄·접수 줄·접수 날·양 줄과 불러온 묶음,
// 병원이 만든 줄로 원장님(접수할 때 정한 진료의)마다 함께 받은 치료·F/U·신환 재방문·처방 비교·총투여량을 센다.
// 결과에는 원장님 이름·묶음 열쇠·줄 차례 번호·처방 코드·달 열쇠·숫자만 있다(차트번호·환자 번호·환자별 날짜·진료의 코드 없음, AC-9901.12).
// 날짜 견주기는 dates.ts만 쓴다. 묶음 규칙은 groupMatches(빼는 처방·조건 처방)

export type DoctorRxInput = {
  from: string // 고른 기간(끝 날 포함)
  to: string
  end: string // 불러온 범위 끝 날 — 다시 온 간격·신환 재방문의 창이 다 지났는지 본다
  rows: readonly Pick<ConsumptionRow, 'patient' | 'date' | 'rxCode'>[]
  visits: readonly Pick<VisitLine, 'p' | 'd' | 'doc'>[]
  days: readonly Pick<PatientDay, 'patient' | 'date' | 'firstVisit'>[]
  doctors: ReadonlyMap<string, string | null> // 진료의 코드 → 이름(모르면 null)
  groups: readonly RxGroupDef[] // 불러올 때 실은 묶음(id = groupKey 지문)
  doses: readonly DoseLine[] | null // v5 이하 답이면 null
  lines: DoctorLines
}

const WINDOW = 30 // 다시 온 간격은 기준 날 + 30일이 불러온 끝 날 안일 때만 센다
const NEAR = [7, 14, 30] as const
const MANY = 4 // 몇 번 왔나: 1·2·3·4회 이상
const EPSILON = 1e-9 // 0.1 + 0.2 같은 부동소수 오차가 반올림을 바꾸지 않게(양은 0 이상)

const codeKey = (code: string) => code.toUpperCase()
const dayKey = (p: number, d: string) => `${p}|${d}`
const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const round3 = (n: number) => Math.round(n * 1000 + EPSILON) / 1000

// 환자 한 명의 하루(접수 줄 또는 진료 줄이 있는 날). doc = 그날 접수 줄의 null 아닌 가장 작은 진료의 코드(AC-9901.1),
// codes = 그날 처방 코드(대문자), groups = 묶음마다 맞았나(불러온 차례, 같은 열쇠는 앞 것만). 주차별 주사(inj-week)도 함께 쓴다
export type Seen = { p: number; d: string; doc: string | null; codes: Set<string>; groups: boolean[] }
// 기간 안 하루 + 원장님 차례 번호
type Counted = Seen & { i: number }

// 칸 셋을 만들고 날 d가 드는 칸(기간 합·요일·달)을 준다
function frameOf(from: string, to: string) {
  const months: string[] = []
  for (let month = monthOf(from), last = monthOf(to); compareText(month, last) <= 0; month = addMonths(month, 1)) months.push(month)
  const monthIndex = new Map(months.map((month, index) => [month, index]))
  return {
    split<T>(make: () => T): Split<T> {
      return { sum: make(), week: Array.from({ length: 7 }, () => make()), month: months.map((key) => ({ key, value: make() })) }
    },
    cells<T>(split: Split<T>, d: string): T[] {
      return [split.sum, split.week[weekdayOf(d) - 1]!, split.month[monthIndex.get(d.slice(0, 7))!]!.value]
    },
  }
}

function mapSplit<T, U>(split: Split<T>, f: (value: T) => U): Split<U> {
  return { sum: f(split.sum), week: split.week.map(f), month: split.month.map(({ key, value }) => ({ key, value: f(value) })) }
}

// 차례대로 둔 날 가운데 d보다 뒤의 가장 이른 날
function nextAfter(sorted: readonly string[] | undefined, d: string): string | undefined {
  if (sorted === undefined) return undefined
  let low = 0
  let high = sorted.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (compareYmd(sorted[mid]!, d) <= 0) low = mid + 1
    else high = mid
  }
  return sorted[low]
}

function pushTo<K>(map: Map<K, string[]>, key: K, d: string): void {
  const list = map.get(key)
  if (list === undefined) map.set(key, [d])
  else list.push(d)
}

const sortDays = (map: Map<number, string[]>) => {
  for (const list of map.values()) list.sort(compareYmd)
  return map
}

// 만든 줄: 그날 처방 코드 중 줄 코드가 하나라도 있으면 맞다(대소문자 무시, AC-9901.2)
function lineTest(line: DoctorLine): (codes: ReadonlySet<string>) => boolean {
  const wanted = [...new Set(line.codes.map(codeKey))]
  return (codes) => wanted.some((code) => codes.has(code))
}

// 접수 줄·진료 줄 → 환자·날마다 하루(p = -1은 쓰지 않는다)
export function seenDays(input: Pick<DoctorRxInput, 'visits' | 'rows'>, defs: readonly RxGroupDef[]): Map<string, Seen> {
  const seen = new Map<string, Seen>()
  const dayOf = (p: number, d: string) => {
    const key = dayKey(p, d)
    let day = seen.get(key)
    if (day === undefined) {
      day = { p, d, doc: null, codes: new Set(), groups: [] }
      seen.set(key, day)
    }
    return day
  }
  for (const { p, d, doc } of input.visits) {
    if (p < 0) continue
    const day = dayOf(p, d)
    if (doc !== null && (day.doc === null || compareText(doc, day.doc) < 0)) day.doc = doc
  }
  for (const { patient, date, rxCode } of input.rows) {
    if (patient >= 0) dayOf(patient, date).codes.add(codeKey(rxCode))
  }
  for (const day of seen.values()) {
    const codes = [...day.codes]
    day.groups = defs.map((def) => codes.length > 0 && groupMatches(def, codes))
  }
  return seen
}

// 기간 안 접수 줄(p ≥ 0)의 null 아닌 진료의 코드가 하나 이하면 나눠 볼 것이 없다(AC-9901.4)
function oneDoctor({ visits, from, to }: DoctorRxInput): boolean {
  const codes = new Set<string>()
  for (const { p, d, doc } of visits) {
    if (p >= 0 && doc !== null && compareYmd(d, from) >= 0 && compareYmd(d, to) <= 0) codes.add(doc)
  }
  return codes.size <= 1
}

// 진료 건 많은 차례, 같으면 이름 차례(AC-9901.3). 이름 = doctors의 이름, 없으면 코드, 원장님 없음은 진료의 미지정
function doctorOrder(period: readonly Seen[], doctors: ReadonlyMap<string, string | null>) {
  const tally = new Map<string | null, number>()
  for (const { doc } of period) tally.set(doc, (tally.get(doc) ?? 0) + 1)
  const labelOf = (doc: string | null) => (doc === null ? NO_DOCTOR : doctors.get(doc) || doc)
  const order = [...tally]
    .map(([doc, count]) => ({ doc, count, name: labelOf(doc) }))
    .sort((a, b) => b.count - a.count || compareText(a.name, b.name) || compareText(a.doc ?? '', b.doc ?? ''))
  return { names: order.map((row) => row.name), index: new Map(order.map((row, i) => [row.doc, i])) }
}

export function doctorRx(input: DoctorRxInput): DoctorRxView {
  if (oneDoctor(input)) return { kind: 'one' }
  const { from, to, end, lines } = input

  const defs: RxGroupDef[] = []
  const ids = new Set<string>()
  for (const def of input.groups) {
    if (ids.has(def.id)) continue // 같은 열쇠는 앞 묶음만(AC-9901.2)
    ids.add(def.id)
    defs.push(def)
  }

  const seen = seenDays(input, defs)
  const inPeriod = (d: string) => compareYmd(d, from) >= 0 && compareYmd(d, to) <= 0
  // 환자 → 접수 또는 진료 줄이 있는 날(불러온 범위 전체), 묶음마다 환자 → 그 묶음이 맞은 날
  const visitDays = new Map<number, string[]>()
  const groupDays = defs.map(() => new Map<number, string[]>())
  for (const day of seen.values()) {
    pushTo(visitDays, day.p, day.d)
    day.groups.forEach((hit, g) => {
      if (hit) pushTo(groupDays[g]!, day.p, day.d)
    })
  }
  sortDays(visitDays)
  groupDays.forEach(sortDays)

  const periodSeen = [...seen.values()].filter((day) => inPeriod(day.d))
  const { names, index } = doctorOrder(periodSeen, input.doctors)
  const period: Counted[] = periodSeen.map((day) => ({ ...day, i: index.get(day.doc)! }))
  const periodVisits = new Map<number, number>() // 환자 → 기간 안 접수·진료 날 수
  for (const { p } of period) periodVisits.set(p, (periodVisits.get(p) ?? 0) + 1)

  const frame = frameOf(from, to)
  const zeros = (): Per => new Array<number>(names.length).fill(0)
  const perSplit = () => frame.split(zeros)
  const add = (split: Split<Per>, d: string, i: number, amount = 1) => {
    for (const cell of frame.cells(split, d)) cell[i] += amount
  }

  const visits = perSplit()
  for (const { d, i } of period) add(visits, d, i)

  // ── 기준 묶음마다 함께 받은 치료·다시 온 간격·몇 번 왔나(AC-9901.6~8) ──
  const emptyInterval = (): RxInterval => ({ counted: zeros(), d7: zeros(), d14: zeros(), d30: zeros(), days: zeros() })
  const addGap = (split: Split<RxInterval>, d: string, i: number, next: string | undefined) => {
    const gap = next === undefined ? null : diffDays(d, next)
    for (const cell of frame.cells(split, d)) {
      cell.counted[i]++
      if (gap === null) continue
      if (gap <= 7) cell.d7[i]++
      if (gap <= 14) cell.d14[i]++
      if (gap <= WINDOW) {
        cell.d30[i]++
        cell.days[i] += gap
      }
    }
  }
  const timesOf = (patients: Iterable<{ i: number; count: number }>): RxTimes => {
    const times: RxTimes = { patients: zeros(), times: [zeros(), zeros(), zeros(), zeros()], sum: zeros() }
    for (const { i, count } of patients) {
      times.patients[i]++
      times.times[Math.min(count, MANY) - 1]![i]++
      times.sum[i] += count
    }
    return times
  }

  const bases = defs.map((def, g): DoctorRxBase => {
    const others = defs.map((_, k) => k).filter((k) => k !== g)
    const base = perSplit()
    const withCounts = others.map(() => perSplit())
    const only = perSplit()
    const interval = { visit: frame.split(emptyInterval), base: frame.split(emptyInterval) }
    let waiting = 0
    const first = new Map<number, { d: string; i: number; count: number }>() // 환자 → 기간 안 첫 기준 날·원장님·기준 날 수
    for (const day of period) {
      if (!day.groups[g]) continue
      const { p, d, i } = day
      add(base, d, i)
      let alone = true
      others.forEach((k, j) => {
        if (!day.groups[k]) return
        add(withCounts[j]!, d, i)
        alone = false
      })
      if (alone) add(only, d, i)
      if (compareYmd(addDays(d, WINDOW), end) <= 0) {
        addGap(interval.visit, d, i, nextAfter(visitDays.get(p), d))
        addGap(interval.base, d, i, nextAfter(groupDays[g]!.get(p), d))
      } else waiting++
      const known = first.get(p)
      if (known === undefined) first.set(p, { d, i, count: 1 })
      else {
        known.count++
        if (compareYmd(d, known.d) < 0) Object.assign(known, { d, i })
      }
    }
    const patients = [...first]
    return {
      key: def.id,
      with: others.map((k) => defs[k]!.id),
      base,
      withCounts,
      only,
      interval,
      waiting,
      times: {
        visit: timesOf(patients.map(([p, { i }]) => ({ i, count: periodVisits.get(p) ?? 0 }))),
        base: timesOf(patients.map(([, { i, count }]) => ({ i, count }))),
      },
    }
  })

  // ── 신환 재방문(AC-9901.9) ──
  const freshDays: { p: number; d: string; i: number; codes: ReadonlySet<string> }[] = []
  const freshKeys = new Set<string>()
  for (const { patient, date, firstVisit } of input.days) {
    const key = dayKey(patient, date)
    if (!firstVisit || patient < 0 || !inPeriod(date) || freshKeys.has(key)) continue
    freshKeys.add(key)
    const day = seen.get(key)
    const i = index.get(day?.doc ?? null)
    if (i !== undefined) freshDays.push({ p: patient, d: date, i, codes: day?.codes ?? new Set() })
  }
  const freshRow = (line: number | null, test: (codes: ReadonlySet<string>) => boolean): FreshRow => {
    const windows = NEAR.map((): FreshWindow => ({ cohort: perSplit(), within: perSplit() }))
    for (const { p, d, i, codes } of freshDays) {
      if (!test(codes)) continue
      const next = nextAfter(visitDays.get(p), d)
      NEAR.forEach((days, w) => {
        if (compareYmd(addDays(d, days), end) > 0) return
        add(windows[w]!.cohort, d, i)
        if (next !== undefined && diffDays(d, next) <= days) add(windows[w]!.within, d, i)
      })
    }
    return { line, d7: windows[0]!, d14: windows[1]!, d30: windows[2]! }
  }
  const fresh = [freshRow(null, () => true), ...lines.fresh.map((line, k) => freshRow(k, lineTest(line)))]

  // ── 처방별 비교(AC-9901.10) ──
  const compare = defs.map((def, g): CompareGroup => {
    const counts = perSplit()
    const perCode = new Map([...new Set(def.codes.map(codeKey))].map((code) => [code, zeros()]))
    for (const { d, i, codes, groups } of period) {
      if (!groups[g]) continue
      add(counts, d, i)
      for (const code of codes) {
        const tally = perCode.get(code)
        if (tally !== undefined) tally[i]++
      }
    }
    const codes = [...perCode]
      .filter(([, tally]) => tally.some((n) => n > 0))
      .map(([code, tally]) => ({ code, counts: tally }))
    return { key: def.id, counts, codes }
  })

  // ── 총투여량(AC-9901.11) ──
  const { doses } = input
  const doseOf = new Map<string, Map<string, number>>() // 환자·날 → 대문자 코드 → 양 합
  for (const { p, d, code, qty } of doses ?? []) {
    if (p < 0) continue
    const key = dayKey(p, d)
    let byCode = doseOf.get(key)
    if (byCode === undefined) {
      byCode = new Map()
      doseOf.set(key, byCode)
    }
    byCode.set(codeKey(code), (byCode.get(codeKey(code)) ?? 0) + qty)
  }
  const dose = lines.dose.map((line, k): DoseRow => {
    const test = lineTest(line)
    const wanted = [...new Set(line.codes.map(codeKey))]
    const n = perSplit()
    const q = perSplit()
    for (const { p, d, i, codes } of period) {
      if (!test(codes)) continue
      add(n, d, i)
      const byCode = doseOf.get(dayKey(p, d))
      if (byCode !== undefined) add(q, d, i, wanted.reduce((sum, code) => sum + (byCode.get(code) ?? 0), 0))
    }
    return { line: k, n, q: mapSplit(q, (per) => per.map((value) => (doses === null ? null : round3(value)))) }
  })

  return { kind: 'ready', doctors: names, visits, bases, fresh, compare, dose, hasDose: doses !== null }
}
