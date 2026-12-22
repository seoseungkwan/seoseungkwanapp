import { groupKey } from '@/components/stats/treatmentView'
import { codeKey } from '@/components/stats/view'
import type { RxTotals } from '@/lib/analytics/board/rx'
import { addMonths, compareYmd, monthOf } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { DayPayload } from '@/types/payload'
import type { BoardPeriod, GroupChart } from '@/types/statsBoard'
import { grainBuckets, graphGrain } from '../grain'
import type { BoardSources } from './index'

// 진료·처방 탭 모으기(spec stats-board design.md §2): 화면 자료 → 이 탭 합계 조각. 받는 HTML에도 이 조각이 그대로 들어가므로 합계만 담는다.
// - totals: board 합계의 진료·처방 칸(cRX · 44 · 46 · 47 · 48 · 49, 원장님별 포함)
// - saved: 저장된 날 숫자(지금 stats_days)의 묶음 · 코드 합 — 42 · 45 · 43이 지금 처방별 추세 · 처방 골라 보기와 같은 숫자를 낸다.
//   charts는 42 묶음 그래프 칸(stats-restore AC-17705.3) — 보는 기간 · 비교 기간 날 줄을 그래프 칸(grain.ts)마다 모은 합이다(날짜 글은 담지 않는다)
// - months: 46 진료만 온 비율 12달(저장본 m 열쇠 board), amounts: 매출 코드 합(대소문자 합침)과 묶음 합, names: 코드 이름
// 코드 열쇠는 'code:' + 대문자 코드(숫자만인 코드가 차트번호 모양 검사에 걸리지 않게)

export type RxSavedLine = { count: number; newCount: number; returningCount: number; prev: number | null; yoy: number | null }
export type RxSavedCode = RxSavedLine & { key: string; name: string }
export type RxSaved = {
  visits: number // 기간 내원 합(42 환자 대비의 밑수)
  prevVisits: number | null
  yoyVisits: number | null
  groups: Record<string, RxSavedLine | null> // null = 기간 안 어느 날이 그 묶음 열쇠로 세지 않음(다시 불러오면 보여요)
  codes: RxSavedCode[] // 그 기간 처방 모두, 건수 많은 차례(stats-restore AC-17702.6 — 찾기로 고른 처방도 실제 건수. 받는 HTML은 export/html trimCodes가 줄인다)
  gone: RxSavedCode[] // 그 기간엔 없고 비교 기간 · 작년 같은 날들에만 있던 처방(count 0). 43 합계 줄이 비교 밑수로 센다(AC-17702.2)
  /** 날 줄이 아니라 board 합계로 셈(의사랑 — 저장된 날 숫자에 처방이 없다). codes는 묶음에 든 처방만 */
  fromTotals?: true
  charts: Record<string, GroupChart> // 묶음 열쇠 → 42 묶음 그래프. groups가 null인 묶음은 없다
}
export type PlainTotals = { visits: number; plain: number }
export type RxMonth = { month: string; partial: boolean; all: PlainTotals | null; byDoc: Record<string, PlainTotals> }
export type RxSlice = {
  totals: RxTotals | null
  saved: RxSaved | null
  months: RxMonth[]
  amounts: Record<string, number> | null
  names: Record<string, string>
}

// 같은 날은 뒤의 것(통계 탭 rowsIn과 같다), 날 차례
function rowsIn(days: readonly DayPayload[], range: DateRange): DayPayload[] {
  const byDay = new Map<string, DayPayload>()
  for (const row of days) if (compareYmd(row.day, range.from) >= 0 && compareYmd(row.day, range.to) <= 0) byDay.set(row.day, row)
  return [...byDay.values()].sort((a, b) => compareYmd(a.day, b.day))
}

type Tally = { count: number; newCount: number; returningCount: number }
const ZERO: Tally = { count: 0, newCount: 0, returningCount: 0 }
const add = (a: Tally, line: { patients: number; newPatients: number; returning: number }): Tally => ({
  count: a.count + line.patients,
  newCount: a.newCount + line.newPatients,
  returningCount: a.returningCount + line.returning,
})

function groupTallies(rows: readonly DayPayload[]): Map<string, Tally> {
  const map = new Map<string, Tally>()
  for (const row of rows) for (const line of row.groups) map.set(line.id, add(map.get(line.id) ?? ZERO, line))
  return map
}
function codeTallies(rows: readonly DayPayload[]): Map<string, Tally> {
  const map = new Map<string, Tally>()
  for (const row of rows) for (const line of row.rx) map.set(codeKey(line.code), add(map.get(codeKey(line.code)) ?? ZERO, line))
  return map
}

// 처방 든 묶음만, sortOrder 차례, 같은 열쇠는 처음 것 하나(collect/index boardGroups와 같은 규칙)
function groupsOf(src: BoardSources): { key: string; codes: string[] }[] {
  const seen = new Set<string>()
  return [...src.rxGroups]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .flatMap((group) => {
      if (group.codes.length === 0) return []
      const key = groupKey(group.codes, group)
      if (seen.has(key)) return []
      seen.add(key)
      return [{ key, codes: [...group.codes] }]
    })
}

// ── 42 묶음 그래프 칸(stats-restore AC-17705.3) ──────────────

/** 날 줄을 그래프 칸마다 나눈다(기간 밖 날은 버림) */
function cellRows(rows: readonly DayPayload[], indexOf: (day: string) => number, size: number): DayPayload[][] {
  const cells: DayPayload[][] = Array.from({ length: size }, () => [])
  for (const row of rows) {
    const at = indexOf(row.day)
    if (at >= 0 && at < size) cells[at]!.push(row)
  }
  return cells
}

/**
 * 칸 건수 = 그 칸 날들의 그 묶음 신환 + 재진, 총환자 = 그 칸 날들 totals.patients 합, 일부 = 기간 밖 날이 걸치거나 아직 안 끝난 날(partial 날 줄)이 든 칸.
 * 비교 = 비교 기간 같은 차례 칸 건수 — 그 칸에 날 줄이 없거나 어느 날이 그 묶음 열쇠로 세지 않았으면 null
 */
function chartsOf(period: BoardPeriod, now: readonly DayPayload[], before: readonly DayPayload[], keys: readonly string[]): Record<string, GroupChart> {
  const grain = graphGrain(period)
  const buckets = grainBuckets(period.range, grain)
  const size = buckets.labels.length
  const nowCells = cellRows(now, buckets.indexOf, size)
  const prevBuckets = period.prev === null ? null : grainBuckets(period.prev, grain)
  const prevCells = prevBuckets === null ? [] : cellRows(before, prevBuckets.indexOf, prevBuckets.labels.length)
  const openDays = now.filter((row) => row.totals.patients > 0).length
  const lineIn = (row: DayPayload, key: string) => row.groups.find((line) => line.id === key)
  const charts: Record<string, GroupChart> = {}
  for (const key of keys) {
    const cells = nowCells.map((rows, i) => {
      let newCount = 0
      let returning = 0
      for (const row of rows) {
        const line = lineIn(row, key)
        newCount += line?.newPatients ?? 0
        returning += line?.returning ?? 0
      }
      const back = (prevCells[i] ?? []).map((row) => lineIn(row, key))
      const before = back.length === 0 || back.includes(undefined) ? null : back.reduce((sum, line) => sum + line!.newPatients + line!.returning, 0)
      return {
        label: buckets.labels[i]!,
        long: buckets.longs[i]!,
        newCount,
        returning,
        patients: rows.reduce((sum, row) => sum + row.totals.patients, 0),
        before,
        partial: buckets.partial(i) || rows.some((row) => row.partial),
      }
    })
    charts[key] = { grain, cells, openDays, name: period.name, prevName: period.prevName }
  }
  return charts
}

/** 달마다 처방 금액 줄의 처방 이름(대문자 코드 → 이름) */
const amountNames = (src: BoardSources) => new Map((src.revenue?.monthCodes ?? []).flatMap(({ code, name }) => (name === null || name === '' ? [] : [[codeKey(code), name]])))

/**
 * 의사랑 날 숫자에는 처방 · 묶음 줄이 없다(저장 모양이 내원 · 신환뿐). 합친 자료로 센 board 합계가 있으면 그 줄로 채운다
 * (specs/uis-helper REQ-18119 — 42 · 45 · 43이 저장본에서도 숫자). 작년 줄은 없어 견주지 않는다
 */
function fromTotals(src: BoardSources, saved: RxSaved, now: readonly DayPayload[]): RxSaved {
  const lines = src.totals?.rx?.all.lines
  if ((src.uis ?? null) === null || lines === undefined || now.some((row) => row.groups.length > 0 || row.rx.length > 0)) return saved
  const lineOf = (key: string): RxSavedLine => {
    const line = lines[key]
    const prev = saved.prevVisits === null ? null : (line?.prevVisits ?? null)
    return { count: line?.visits ?? 0, newCount: line?.newPatients ?? 0, returningCount: line?.returning ?? 0, prev, yoy: null }
  }
  const names = amountNames(src)
  const codes = Object.keys(lines)
    .filter((key) => key.startsWith('code:'))
    .map((key): RxSavedCode => ({ key, name: names.get(key.slice(5)) ?? key.slice(5), ...lineOf(key) }))
    .sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : 1))
  return {
    ...saved,
    fromTotals: true,
    // 합계를 센 뒤에 만든 묶음은 줄이 없다 — 0건이 아니라 모름
    groups: Object.fromEntries(Object.keys(saved.groups).map((key) => [key, lines[key] === undefined ? null : lineOf(key)])),
    codes: codes.filter(({ count }) => count > 0),
    gone: codes.filter(({ count }) => count === 0),
  }
}

function savedOf(src: BoardSources): RxSaved | null {
  const days = src.days ?? []
  const { range, prev, yoy } = src.period
  const now = rowsIn(days, range)
  if (now.length === 0) return null
  const before = prev === null ? [] : rowsIn(days, prev)
  const yearAgo = yoy === null ? [] : rowsIn(days, yoy)
  const visitsOf = (rows: readonly DayPayload[]) => rows.reduce((sum, row) => sum + row.totals.patients, 0)
  const nowGroups = groupTallies(now)
  const prevGroups = before.length === 0 ? null : groupTallies(before)
  const yoyGroups = yearAgo.length === 0 ? null : groupTallies(yearAgo)
  const groups: Record<string, RxSavedLine | null> = {}
  // 어느 날이 그 묶음 열쇠로 세지 않았으면(묶음을 만들기 전 · 처방을 고치기 전에 저장) 그 기간 건수는 모른다. 0건이 아니다
  const keyed = (rows: readonly DayPayload[], key: string) => rows.every((row) => row.groups.some((line) => line.id === key))
  const countOf = (rows: readonly DayPayload[], tallies: Map<string, Tally> | null, key: string) =>
    tallies === null || !keyed(rows, key) ? null : (tallies.get(key)?.count ?? 0)
  for (const { key } of groupsOf(src)) {
    groups[key] = keyed(now, key) ? { ...(nowGroups.get(key) ?? ZERO), prev: countOf(before, prevGroups, key), yoy: countOf(yearAgo, yoyGroups, key) } : null
  }
  const nowCodes = codeTallies(now)
  const prevCodes = before.length === 0 ? null : codeTallies(before)
  const yoyCodes = yearAgo.length === 0 ? null : codeTallies(yearAgo)
  const names = latestNames([...yearAgo, ...before, ...now])
  const lineOf = (code: string, tally: Tally): RxSavedCode => ({
    key: `code:${code}`,
    name: names.get(code) ?? code,
    ...tally,
    prev: prevCodes === null ? null : (prevCodes.get(code)?.count ?? 0),
    yoy: yoyCodes === null ? null : (yoyCodes.get(code)?.count ?? 0),
  })
  const byCount = (a: RxSavedCode, b: RxSavedCode) => b.count - a.count || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  const codes = [...nowCodes].map(([code, tally]) => lineOf(code, tally)).sort(byCount)
  const goneKeys = new Set([...(prevCodes?.keys() ?? []), ...(yoyCodes?.keys() ?? [])].filter((code) => !nowCodes.has(code)))
  const gone = [...goneKeys].sort().map((code) => lineOf(code, ZERO))
  const saved: RxSaved = {
    visits: visitsOf(now),
    prevVisits: before.length === 0 ? null : visitsOf(before),
    yoyVisits: yearAgo.length === 0 ? null : visitsOf(yearAgo),
    groups,
    codes,
    gone,
    charts: chartsOf(src.period, now, before, Object.keys(groups).filter((key) => groups[key] !== null)),
  }
  return fromTotals(src, saved, now)
}

// 대문자 코드 → 가장 최근 날 이름(빈 이름이면 코드)
function latestNames(rows: readonly DayPayload[]): Map<string, string> {
  const names = new Map<string, string>()
  for (const row of rows) for (const line of row.rx) names.set(codeKey(line.code), line.name || line.code)
  return names
}

function monthsOf(src: BoardSources): RxMonth[] {
  const last = monthOf(src.period.today)
  return Array.from({ length: 12 }, (_, i) => {
    const month = addMonths(last, i - 11)
    const rx = src.months[month]?.rx ?? null
    const byDoc: Record<string, PlainTotals> = {}
    if (rx !== null) for (const [key, set] of Object.entries(rx.byDoc)) byDoc[key] = { ...set.plain }
    return { month, partial: month === last, all: rx === null ? null : { ...rx.all.plain }, byDoc }
  })
}

function amountsOf(src: BoardSources): Record<string, number> | null {
  if (src.revenue === null) return null
  const byCode = new Map<string, number>()
  for (const line of src.revenue.codes) byCode.set(codeKey(line.code), (byCode.get(codeKey(line.code)) ?? 0) + line.amount)
  const amounts: Record<string, number> = {}
  for (const { key, codes } of groupsOf(src)) amounts[key] = [...new Set(codes.map(codeKey))].reduce((sum, code) => sum + (byCode.get(code) ?? 0), 0)
  for (const [code, amount] of byCode) amounts[`code:${code}`] = amount
  return amounts
}

export function collectRx(src: BoardSources): RxSlice {
  const names: Record<string, string> = {}
  if ((src.uis ?? null) !== null) for (const [code, name] of amountNames(src)) names[`code:${code}`] = name
  for (const [code, name] of latestNames(rowsIn(src.days ?? [], { from: '0000-01-01', to: src.period.range.to }))) names[`code:${code}`] = name
  return { totals: src.totals?.rx ?? null, saved: savedOf(src), months: monthsOf(src), amounts: amountsOf(src), names }
}
