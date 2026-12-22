import type { BoardAppt } from '@/lib/analytics/board/input'
import { addDays, addMonths, compareYmd, eachDay, monthOf, monthRange } from '@/lib/analytics/dates'
import { RSV_AHEAD_DAYS } from '@/lib/uispull/plan'
import type { DateRange } from '@/types/dates'
import type { UisCoverage, Ymd } from '@/types/uisMerge'

// 이 PC에 둔 의사랑 예약(예약환자통계) → 통계 카드 셈의 예약(specs/uis-helper REQ-18119) [환자 자료 구역 — 통계 Worker 안에서만].
// 의사랑 표에는 시각 · 종류 · 취소가 없다. 그 날이 지난 뒤에 받은 예약만 왔는지 안 왔는지 안다.
// 모르는 날을 0건으로 세지 않도록 줄까지 아는 날(known)을 함께 준다

/** 예약 하루. rows null = 날 합계만 앎(차트번호 없는 줄은 rows에만 없다) · settled = 그 날이 지난 뒤에 받음(안 온 분을 안다) */
export type UisRsvDay = { total: number; visited: number; rows: ReadonlyArray<readonly [chart: string, visited: boolean]> | null; settled: boolean }
/** 저장 덩이에서 읽은 예약. ahead = 앞날 예약(on = 받은 날), since = 처음 불러온 날(모르면 null) */
export type UisRsv = {
  days: ReadonlyMap<Ymd, UisRsvDay>
  ahead: { on: Ymd; to: Ymd; rows: ReadonlyArray<readonly [day: Ymd, chart: string]> } | null
  since: Ymd | null
}
/**
 * 카드 셈이 읽는 모양. known = 예약을 줄까지 아는 날(쉰 날 포함) · worked = 진료한 날 · sums = 다 지난 날의 [예약, 안 옴](쉰 날은 0건) ·
 * next = 다음 예약을 셀 수 있는 신환의 날(from ~ to)과 차트마다 가장 늦은 예약 날
 */
export type UisRsvView = {
  appts: BoardAppt[]
  known: DateRange[]
  worked: ReadonlySet<Ymd>
  sums: ReadonlyMap<Ymd, readonly [total: number, missed: number]>
  next: { from: Ymd; to: Ymd; last: ReadonlyMap<string, Ymd> } | null
}

const MONTHS = 12

const isIn = (day: Ymd, ranges: readonly DateRange[]) => ranges.some(({ from, to }) => compareYmd(from, day) <= 0 && compareYmd(day, to) <= 0)
const chartOf = (chart: string) => chart.trim()

/** 이어진 날 → 기간 */
function rangesOf(days: readonly Ymd[]): DateRange[] {
  const ranges: DateRange[] = []
  for (const day of days) {
    const last = ranges.at(-1)
    if (last !== undefined && addDays(last.to, 1) === day) last.to = day
    else ranges.push({ from: day, to: day })
  }
  return ranges
}

/** 앞날 예약을 60일까지 다 못 받았으면 null이다(못 받은 날의 예약은 모르는 것이라 '안 잡음'으로 세지 않는다). 다음 예약: 그 뒤 날들의 예약을 받은 날까지 빠짐없이 아는 날 가운데, 처음 불러온 날부터 */
function nextOf({ days, ahead, since }: UisRsv, known: ReadonlySet<Ymd>): UisRsvView['next'] {
  if (ahead === null || compareYmd(ahead.to, addDays(ahead.on, RSV_AHEAD_DAYS)) < 0) return null
  const to = addDays(ahead.on, -1)
  const start = since === null || compareYmd(since, ahead.on) > 0 ? ahead.on : since
  let from = ahead.on
  while (compareYmd(from, start) > 0 && (from === ahead.on || known.has(from))) from = addDays(from, -1)
  if (compareYmd(from, to) > 0) return null
  const last = new Map<string, Ymd>()
  const note = (day: Ymd, chart: string) => {
    const seen = last.get(chartOf(chart))
    if (seen === undefined || compareYmd(day, seen) > 0) last.set(chartOf(chart), day)
  }
  for (const [day, { rows }] of days) if (compareYmd(day, from) > 0 && compareYmd(day, to) <= 0) for (const [chart] of rows ?? []) note(day, chart)
  for (const [day, chart] of ahead.rows) note(day, chart)
  return { from, to, last }
}

/** 의사랑 예약이 한 건도 없으면(예약을 의사랑에 적지 않는 의원) null — 그때는 웹앱 예약 탭으로 센다 */
export function rsvViewOf(rsv: UisRsv | null, { kinds, worked, range }: UisCoverage): UisRsvView | null {
  if (rsv === null) return null
  const { days, ahead } = rsv
  if ((ahead?.rows.length ?? 0) === 0 && ![...days.values()].some(({ total }) => total > 0)) return null
  const came = new Set(worked)
  // 받은 날과 그 뒤는 앞날 예약이 더 새것이다. 그 날이 지난 뒤에 다시 받은 날은 그 줄이 맞다
  const older = (day: Ymd, settled: boolean) => ahead !== null && !settled && compareYmd(day, ahead.on) >= 0
  const appts: BoardAppt[] = []
  const sums = new Map<Ymd, readonly [number, number]>()
  const known = new Set<Ymd>()
  const add = (day: Ymd, chart: string, state: BoardAppt['state']) => appts.push({ chart, day, staff: null, kind: null, state, made: null })
  for (const [day, { total, visited, rows, settled }] of [...days].sort(([a], [b]) => compareYmd(a, b))) {
    if (older(day, settled)) continue
    for (const [chart, visit] of rows ?? []) add(day, chart, visit ? 'came' : settled ? 'noshow' : 'open')
    if (!settled) continue
    sums.set(day, [total, total - visited])
    if (rows !== null) known.add(day)
  }
  if (range !== null) {
    for (const day of eachDay(range)) {
      if (came.has(day) || !isIn(day, kinds.daysum)) continue
      known.add(day)
      if (!sums.has(day)) sums.set(day, [0, 0])
    }
  }
  for (const [day, chart] of ahead?.rows ?? []) if (!sums.has(day)) add(day, chart, 'open')
  return { appts, known: rangesOf([...known].sort(compareYmd)), worked: came, sums, next: nextOf(rsv, known) }
}

/** 이번 달까지 12달 [예약, 안 옴]. 어제까지의 모든 날을 아는 달만 있다 */
export function countRsvMonths({ sums }: UisRsvView, today: Ymd): Record<string, [total: number, missed: number]> {
  const yesterday = addDays(today, -1)
  const months: Record<string, [number, number]> = {}
  for (let i = MONTHS - 1; i >= 0; i--) {
    const month = addMonths(monthOf(today), -i)
    const { from, to } = monthRange(month)
    const last = compareYmd(to, yesterday) <= 0 ? to : yesterday
    if (compareYmd(last, from) < 0) continue
    const days = eachDay({ from, to: last }).map((day) => sums.get(day))
    if (days.includes(undefined)) continue
    months[month] = [days.reduce((sum, day) => sum + day![0], 0), days.reduce((sum, day) => sum + day![1], 0)]
  }
  return months
}

/** 그 기간에 온 신환 가운데 그 뒤 예약이 있는 분. 셀 수 있는 날이 기간에 없으면 null */
export function countNext({ next }: UisRsvView, visits: Iterable<{ chart: string; day: Ymd; isNew: boolean }>, range: DateRange): { fresh: number; booked: number } | null {
  if (next === null || compareYmd(range.to, next.from) < 0 || compareYmd(next.to, range.from) < 0) return null
  const inside = [range, next]
  let fresh = 0
  let booked = 0
  for (const { chart, day, isNew } of visits) {
    if (!isNew || !inside.every((span) => isIn(day, [span]))) continue
    fresh += 1
    const last = next.last.get(chartOf(chart))
    if (last !== undefined && compareYmd(last, day) > 0) booked += 1
  }
  return { fresh, booked }
}

/** 그 기간의 진료한 날마다 예약을 아나(할 수 있는 것 표의 rsvGap = 0과 같은 뜻) */
export const knowsAll = ({ known, worked }: UisRsvView, { from, to }: DateRange) => eachDay({ from, to }).every((day) => !worked.has(day) || isIn(day, known))
