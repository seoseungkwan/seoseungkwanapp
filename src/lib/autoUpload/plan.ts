import { isCovered, mergeRanges } from '@/lib/analytics/coverage'
import { addDays, addMonths, compareYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import { planRevenue, savedMark } from '@/lib/revenue/sync'
import { dayRead, lastMonthEnd, monthKeyOf, monthRead, ringMonths, yearAgoEnd } from '@/lib/snapshot/keys'
import type { SavedSalesMark, StatsMarks } from '@/lib/storage/autoUpload'
import type { DateRange } from '@/types/dates'
import type { InjWeekMark } from '@/types/injWeek'
import type { RevenueDaysResult } from '@/types/revenue'
import type { SnapshotKey, SnapshotMark, SnapshotPart } from '@/types/snapshot'
import { fillRange } from './range'

// 저절로 올리기 — 할 일 셈(spec admin-view REQ-8021 AC-8021.2·AC-8021.9, design.md '저절로 올리기 — 통계 조각').
// 순수 함수만(네트워크·저장소 없음, 환자 자료 구역 밖). 받는 것은 저장된 날의 표시(날짜·참거짓)뿐이고 돌려주는 것은 기간뿐이다.
// 매출은 통계 탭과 같은 planRevenue·savedMark, 통계는 '할 달'을 골라 새 조각 하나(최근 24달) + 옛 조각(12달 이하씩)으로 묶는다.
// 일 차례는 끝날이 늦은 것부터(같으면 매출 먼저) — 그래서 어제가 든 매출 덩어리와 어제까지 저장하는 새 조각이 맨 앞이다.
// 주사치료 현황(spec inj-save REQ-8204 AC-8204.1)은 그날 처음 열 때만, 최근 세 달 저장 표시(묶음 열쇠·끝 날)가 모자라면 늘 마지막에 한 번 둔다.
// 치료 현황은 처방이 든 묶음마다(spec treat-week AC-1906.3) — (달, 열쇠)마다 표시를 보고 할 달이 있는 묶음만 jobs에 단다.
// 통계 통째 저장(spec stats-snapshot REQ-4203 AC-4203.1·4203.2)도 그날 처음 열 때만, 각 일이 맨 끝에 저장하는 표시 줄 둘만 보고 그 뒤에 둔다

/** 새 조각이 맡는 최근 달 수(이번 달 포함) */
export const RECENT_MONTHS = 24
/** 옛 조각 하나의 달 수 한도 */
export const OLD_PART_MONTHS = 12
/** '몇 번까지 받나'(dropoff)를 지켜보는 달 수 — 그 달 + 석 달의 끝까지 읽어야 다 센 값이다 */
const WATCH_MONTHS = 3
/** 저장 첫날 앞으로 더 읽는 날(통계 탭 loadPlan과 같은 이웃 여유) */
const NEIGHBOR_DAYS = 31
/** 주사치료 현황을 저장하는 최근 달 수(어제의 달 포함) */
const INJ_MONTHS = 3

export type UploadPart = { save: DateRange; read: DateRange }
/** 주차별 치료 현황 할 일의 묶음 하나: 열쇠와 다시 셀 달(M 가운데 오래된 차례) */
export type InjJob = { key: string; months: string[] }
export type UploadTask =
  | { kind: 'revenue'; range: DateRange }
  | { kind: 'stats'; part: UploadPart }
  | { kind: 'inj-week'; months: string[]; read: DateRange; jobs: InjJob[] }
  | { kind: 'snap-day'; read: DateRange }
  | { kind: 'snap-month'; read: DateRange }
export type UploadProgress = { through: string | null; filledFrom: string | null }
export type PlanInput = {
  today: string
  /** 채울 기간 달 수(fillRange) */
  months: number
  /** DB가 아는 다 올라온 날(없으면 null). 어제보다 앞이면 그날 처음 연 것 */
  throughDay: string | null
  sales: readonly SavedSalesMark[]
  coverage: readonly DateRange[]
  marks: StatsMarks
  /** 그 의원이 고른 묶음이 있는지(처방 묶음·Block·물리치료 묶음). null = 묶음 정의를 읽지 못함 → 통계 일 없음 */
  groups: { rx: boolean; sunap: boolean } | null
  /** 도우미 판(savedMark). 모르면 null */
  helperVersion: string | null | undefined
  /**
   * 저장 묶음 열쇠·다른 처방 든 묶음 열쇠(others)와 최근 세 달 저장 표시. null·없음 = 묶음이 없거나 표시를 읽지 못함 → 치료 현황 일 없음.
   * all = 신환 따라가기 한 번 채우기(treat-cohort AC-2573.1): 참이면 세 달 × 열쇠 모두 할 달
   */
  inj?: { key: string; others?: readonly string[]; marks: readonly InjWeekMark[]; all?: boolean } | null
  /**
   * 통째 저장 서명(묶음·만든 줄 해시)과 저장 표시. null·없음 = 표시·만든 줄·묶음을 읽지 못함 → 통째 저장 일 없음.
   * split = 이 달은 달 열쇠마다 나눠 읽음(이 브라우저 기억이 'trying'·'split', spec snap-split AC-10303.1)
   */
  snap?: { sig: string; marks: readonly SnapshotMark[]; split?: boolean } | null
  /** 지금 고른 처방 열쇠(rx-month-once AC-4304.2). null = 고른 처방 없음, undefined = 못 읽음(고르기 조건은 보지 않음) */
  pickKey?: string | null
  /** 같은 날 이어 하기(spec upload-new-day AC-2502.2): 참이면 그날 처음 열기가 아니어도 치료 현황·통째 저장 일을 표시가 아직인 것만 넣는다 */
  again?: boolean
}

type BitTask = Exclude<UploadTask, { kind: 'inj-week' | 'snap-day' | 'snap-month' }>

const earlier = (a: string, b: string) => (compareYmd(a, b) <= 0 ? a : b)
const endOf = (task: BitTask) => (task.kind === 'revenue' ? task.range.to : task.part.save.to)

/** 매출 날마다 다 저장됐는지(savedMark — 도우미 판에 따라 확인 필요한 날은 거짓) */
export function revenueSaved(sales: readonly SavedSalesMark[], helperVersion: string | null | undefined): Map<string, boolean> {
  return new Map(sales.map((row) => [row.date, savedMark(row, helperVersion)]))
}

/** 방금 저장한 매출 답을 저장 표시와 같은 모양으로(dayCodes = 날 단위 처방 줄을 같이 보냈는지).
 *  dayQty(spec inv-bit-out AC-17702.4): 코드 줄이 있으면 모두 칸 다섯일 때 참 · 하나라도 칸 넷이면 거짓(저장 함수의 day_qty와 같다),
 *  코드 줄이 없거나 dayCodes가 없으면 열쇠 없음(모름 — 지금 규칙) */
export function marksOfResult(result: RevenueDaysResult): SavedSalesMark[] {
  const dayCodes = result.dayCodes !== undefined
  const rows = result.dayCodes ?? []
  const qty = rows.length > 0 ? { dayQty: rows.every((row) => row.length === 5) } : {}
  return result.days.map((row) => ({
    date: row.date,
    dayCodes,
    unconfirmed: row.unconfirmed,
    roughTotal: typeof row.roughTotal === 'number' ? row.roughTotal : null,
    ...qty,
  }))
}

/** 통계 '할 달'(옛 달부터): (가) 채울 기간 안 날이 다 덮이지 않음 · 최근 24달 안에서 (나) Block·물리치료 묶음이 있는데 수납 합계 없는 날 줄이 있음 ·
 * (다) 처방 묶음이 있고 다 끝난 달 줄의 dropoff가 없거나 asOf < min(그 달 + 석 달의 끝, 어제) */
function todoMonths(input: PlanInput, groups: { rx: boolean; sunap: boolean }, fill: DateRange): string[] {
  const yesterday = fill.to
  const covered = mergeRanges([...input.coverage])
  const recentFrom = addMonths(monthOf(input.today), -(RECENT_MONTHS - 1))
  const noSunap = new Set(input.marks.days.filter((row) => !row.hasSunap).map((row) => monthOf(row.day)))
  const monthMarks = new Map(input.marks.months.map((row) => [row.month, row]))
  const onceDue = monthOnceTodo(input, fill)
  const todo: string[] = []
  for (let month = monthOf(fill.from); month <= monthOf(fill.to); month = addMonths(month, 1)) {
    const span = monthRange(month)
    const inFill = { from: compareYmd(span.from, fill.from) >= 0 ? span.from : fill.from, to: earlier(span.to, yesterday) }
    const recent = month >= recentFrom
    const finished = compareYmd(span.to, yesterday) <= 0
    const mark = monthMarks.get(month)
    const watchedTo = earlier(monthRange(addMonths(month, WATCH_MONTHS)).to, yesterday)
    const uncovered = !isCovered(inFill, covered)
    const sunapMissing = recent && groups.sunap && noSunap.has(month)
    const dropoffMissing =
      recent && groups.rx && finished && mark !== undefined && (mark.dropoffAsOf === null || compareYmd(mark.dropoffAsOf, watchedTo) < 0)
    if (uncovered || sunapMissing || dropoffMissing || onceDue.has(month)) todo.push(month)
  }
  return todo
}

/** (라)가 보는 끝난 달 수(이번 달 − 12 ~ − 1, spec rx-month-once AC-4304.2) */
export const MONTH_ONCE_MONTHS = 12

/**
 * (라) 1회 신환 숫자가 굳지 않은 끝난 달('YYYY-MM', spec rx-month-once AC-4304.2): 그날 처음 열 때만(두 번째 열기면 빈 Set).
 * 이번 달 − 12 ~ − 1 가운데 채울 기간 안이고 말일 ≤ 어제인 달 M에서, M의 날 표시 중 셈 끝 날을 모르는(undefined — 데스크 SQL 전) 것이
 * 하나라도 있으면 M을 보지 않고, 아니면 셈 끝 날이 null이거나 말일 앞인 표시, 또는 지금 고른 처방 열쇠(글자)와 다른 열쇠의 표시가 있으면 할 달
 */
export function monthOnceTodo(input: PlanInput, fill: DateRange): Set<string> {
  const yesterday = fill.to
  const due = new Set<string>()
  const firstToday = input.throughDay === null || compareYmd(input.throughDay, yesterday) < 0
  if (!firstToday) return due
  const thisMonth = monthOf(input.today)
  const from = addMonths(thisMonth, -MONTH_ONCE_MONTHS)
  const byMonth = new Map<string, StatsMarks['days']>()
  for (const mark of input.marks.days) {
    const month = monthOf(mark.day)
    if (month < from || month >= thisMonth || month < monthOf(fill.from) || compareYmd(monthRange(month).to, yesterday) > 0) continue
    const list = byMonth.get(month)
    if (list === undefined) byMonth.set(month, [mark])
    else list.push(mark)
  }
  for (const [month, marks] of byMonth) {
    if (marks.some((mark) => mark.onceTo === undefined)) continue
    const last = monthRange(month).to
    const stale = (mark: StatsMarks['days'][number]) =>
      typeof mark.onceTo !== 'string' || compareYmd(mark.onceTo, last) < 0 || (typeof input.pickKey === 'string' && mark.pickKey !== input.pickKey)
    if (marks.some(stale)) due.add(month)
  }
  return due
}

function statsTasks(input: PlanInput, groups: { rx: boolean; sunap: boolean }, fill: DateRange): BitTask[] {
  const yesterday = fill.to
  const recentFrom = addMonths(monthOf(input.today), -(RECENT_MONTHS - 1))
  const todo = todoMonths(input, groups, fill)
  const tasks: BitTask[] = []
  // 새 조각: 최근 할 달 가운데 가장 이른 달 1일 ~ 어제(읽기 끝 = 저장 끝 — 확실한 조각)
  const firstRecent = todo.find((month) => month >= recentFrom)
  if (firstRecent !== undefined) {
    const save = { from: monthRange(firstRecent).from, to: yesterday }
    tasks.push({ kind: 'stats', part: { save, read: { from: addDays(save.from, -NEIGHBOR_DAYS), to: yesterday } } })
  }
  // 옛 조각: 최근 달부터 이어진 할 달 12달 이하씩. 읽기 끝 = 끝 달 + 석 달의 끝(어제를 넘지 않음)
  const runs: string[][] = []
  for (const month of todo.filter((item) => item < recentFrom).reverse()) {
    const run = runs.at(-1)
    if (run !== undefined && run.length < OLD_PART_MONTHS && addMonths(month, 1) === run.at(-1)) run.push(month)
    else runs.push([month])
  }
  for (const run of runs) {
    const last = run[0]!
    const save = { from: monthRange(run.at(-1)!).from, to: monthRange(last).to }
    const read = { from: addDays(save.from, -NEIGHBOR_DAYS), to: earlier(monthRange(addMonths(last, WATCH_MONTHS)).to, yesterday) }
    tasks.push({ kind: 'stats', part: { save, read } })
  }
  return tasks
}

/**
 * 치료 현황 할 일(AC-1906.3): 세 달 M = [Y의 달 − 2, − 1, Y의 달]과 열쇠 [key, …others](겹친 열쇠는 처음 것만)마다
 * 그 (달, 열쇠) 표시가 모자란(없거나 끝 날 < min(말일, Y)) 달이 할 달. 할 달이 있는 열쇠마다 { key, months }를 jobs로 단 하나, 없으면 null.
 * 신환 따라가기(treat-cohort AC-2573.1)가 다음 달 말일까지라 같은 열쇠의 바로 다음 달(세 달 안) 표시가 모자란 달도 할 달이다
 * ('모자람'은 표시만 본다 — 할 달이 된 것으로 이어 번지지 않음). all이 참이면(한 번 채우기) 표시와 상관없이 세 달 모두가 할 달이다
 */
function injTask(inj: NonNullable<PlanInput['inj']>, yesterday: string): UploadTask | null {
  const last = monthOf(yesterday)
  const months = Array.from({ length: INJ_MONTHS }, (_, i) => addMonths(last, i - (INJ_MONTHS - 1)))
  const marks = new Map(inj.marks.map((mark) => [`${mark.month}|${mark.grp}`, mark]))
  const jobs: InjJob[] = []
  for (const key of new Set([inj.key, ...(inj.others ?? [])])) {
    const short = (month: string) => {
      const mark = marks.get(`${month}|${key}`)
      return mark === undefined || compareYmd(mark.loadedTo, earlier(monthRange(month).to, yesterday)) < 0
    }
    const due = inj.all === true ? [...months] : months.filter((month, i) => short(month) || (i + 1 < months.length && short(months[i + 1]!)))
    if (due.length > 0) jobs.push({ key, months: due })
  }
  return jobs.length > 0 ? { kind: 'inj-week', months, read: { from: monthRange(addMonths(last, -INJ_MONTHS)).from, to: yesterday }, jobs } : null
}

/** 통계 카드 board 줄을 저장하는 새 판 배포 시각(spec stats-board AC-10036.2). 이보다 앞에 쓴 bit 줄은 board 없이 저장됐다 */
export const BOARD_SINCE = '2026-12-05T10:00:00Z'

const markOf = (marks: readonly SnapshotMark[], key: SnapshotKey, part: SnapshotPart) => marks.find((row) => row.key === key && row.part === part)
// 최근 12달은 견줄 기간 끝도 작년 같은 날이어야 한다(spec year-compare AC-12901.3) — 작년 12달을 통째로 센 옛 저장은 한 번 다시 한다
const freshMark = (mark: SnapshotMark | undefined, sig: string, through: string) =>
  mark !== undefined && mark.sig === sig && compareYmd(mark.asOf, through) >= 0 && (mark.key !== 'q12m' || mark.span.prevTo === yearAgoEnd(mark.span.to))

/**
 * 통째 저장 이어 하기(AC-10036.1): 그 열쇠의 bit 표시가 같은 서명 · 끝 날 ≥ through(이번 읽기 끝)이고 board 표시도 그렇게 있으면 참 —
 * 그 열쇠는 이미 이번 읽기로 다 저장됐다. 표시는 할 일을 정할 때 읽은 것을 그대로 쓴다(새 서버 읽기 없음)
 */
export function snapKeySaved(marks: readonly SnapshotMark[], key: SnapshotKey, sig: string, through: string): boolean {
  return freshMark(markOf(marks, key, 'bit'), sig, through) && freshMark(markOf(marks, key, 'board'), sig, through)
}

/**
 * 통째 저장 할 일(AC-4203.1·4203.2). 각 일이 맨 끝에 저장하는 표시 줄만 본다 — snap-day = (q7d, bit), snap-month = (q12m, bit)가
 * 없거나 서명이 다르거나 끝 날이 모자라면(어제 · 지난달 말일, q12m은 견줄 기간 끝이 작년 같은 날이 아니어도) 하나씩. 다른 줄은 보지 않아 6달 읽기는 하루 한 번, 2년 읽기는 달마다 한 번이다.
 * 그 bit 줄이 지금 것이어도 같은 열쇠 board 줄이 없고 bit 줄 저장 시각이 BOARD_SINCE 앞이면 한 번 더 넣는다(AC-10036.2 — 그 일이 bit 줄을
 * 다시 쓰면 저장 시각이 그 뒤라 되풀이하지 않는다. 저장 시각을 모르면 이 규칙은 넣지 않는다).
 * 나눠 읽는 달(snap.split, spec snap-split AC-10303.1)에는 q12m 표시가 생기지 않으므로 고리 안 지난 11달 달 열쇠가 모두 이번 읽기 끝까지
 * bit · board 저장되면(snapKeySaved) snap-month는 끝이다. split이 없거나 거짓이면 지금 규칙 그대로다(AC-10303.2).
 * firstToday 판단은 uploadPlan이 한다
 */
export function snapshotTasks(today: string, snap: { sig: string; marks: readonly SnapshotMark[]; split?: boolean }): UploadTask[] {
  const due = (key: 'q7d' | 'q12m', through: string) => {
    const mark = markOf(snap.marks, key, 'bit')
    if (!freshMark(mark, snap.sig, through)) return true
    return markOf(snap.marks, key, 'board') === undefined && Date.parse(mark!.updatedAt) < Date.parse(BOARD_SINCE)
  }
  const tasks: UploadTask[] = []
  if (due('q7d', addDays(today, -1))) tasks.push({ kind: 'snap-day', read: dayRead(today) })
  const monthTo = lastMonthEnd(today)
  const splitDone = () => snap.split === true && ringMonths(today).slice(0, -1).every((month) => snapKeySaved(snap.marks, monthKeyOf(month), snap.sig, monthTo))
  if (due('q12m', monthTo) && !splitDone()) tasks.push({ kind: 'snap-month', read: monthRead(today) })
  return tasks
}

/** 할 일 목록. 할 일이 없으면 빈 목록 */
export function uploadPlan(input: PlanInput): UploadTask[] {
  const fill = fillRange(input.today, input.months)
  const yesterday = fill.to
  const saved = revenueSaved(input.sales, input.helperVersion)
  // planRevenue는 어제를 늘 다시 읽는다. 그날 두 번째 열기부터는 다 저장된 어제를 빼고 셈한다
  const firstToday = input.throughDay === null || compareYmd(input.throughDay, yesterday) < 0
  const whole = firstToday || saved.get(yesterday) !== true ? fill : { from: fill.from, to: addDays(yesterday, -1) }
  const tasks: BitTask[] = planRevenue(whole, input.today, false, saved).map((range) => ({ kind: 'revenue', range }))
  if (input.groups !== null) tasks.push(...statsTasks(input, input.groups, fill))
  // 끝날이 늦은 것부터. sort는 안정적이라 같은 끝날이면 앞에 넣은 매출이 먼저다
  const sorted = tasks.sort((a, b) => compareYmd(endOf(b), endOf(a)))
  // 주사치료 현황은 그날 처음 열 때(와 같은 날 이어 하기, AC-2502.2)만, 정렬한 뒤 늘 마지막(5분 한도에 먼저 빠지고 표시가 그대로라
  // 같은 날 이어 하기·다음 날 다시 한다)
  const heavy = firstToday || input.again === true
  const inj = heavy && input.inj ? injTask(input.inj, yesterday) : null
  // 통째 저장 일은 그 뒤 맨 끝(snap-day, snap-month 차례)
  const snap = heavy && input.snap ? snapshotTasks(input.today, input.snap) : []
  return [...sorted, ...(inj === null ? [] : [inj]), ...snap]
}

/** 채울 기간 안 매출(revenue 참)·통계(덮음)가 둘 다 저장된 날로 through_day·filled_from(AC-8021.9) */
export function progressOf(fill: DateRange, revenue: ReadonlyMap<string, boolean>, coverage: readonly DateRange[]): UploadProgress {
  const covered = mergeRanges([...coverage])
  const done = (day: string) => revenue.get(day) === true && isCovered({ from: day, to: day }, covered)
  let through: string | null = null
  for (let day = fill.to; compareYmd(day, fill.from) >= 0; day = addDays(day, -1)) {
    if (done(day)) {
      through = day
      break
    }
  }
  if (through === null) return { through: null, filledFrom: null }
  let first = through
  while (compareYmd(first, fill.from) > 0 && done(addDays(first, -1))) first = addDays(first, -1)
  const filledFrom = first.endsWith('-01') ? first : monthRange(addMonths(monthOf(first), 1)).from
  return { through, filledFrom: compareYmd(filledFrom, through) <= 0 ? filledFrom : null }
}
