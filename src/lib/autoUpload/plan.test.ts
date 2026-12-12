import { describe, expect, it } from 'vitest'
import { addDays, addMonths, compareYmd, diffDays, eachDay, monthOf, monthRange } from '@/lib/analytics/dates'
import { MAX_READ_DAYS } from '@/components/stats/loadPlan'
import { REVENUE_MAX_DAYS } from '@/types/revenue'
import type { SavedSalesMark, StatsMarks } from '@/lib/storage/autoUpload'
import type { DateRange } from '@/types/dates'
import type { InjWeekMark } from '@/types/injWeek'
import type { RevenueDayRow } from '@/types/revenue'
import type { SnapshotKey, SnapshotMark, SnapshotPart } from '@/types/snapshot'
import { FILL_CHOICES, fillRange } from './range'
import { MONTH_ONCE_MONTHS, marksOfResult, monthOnceTodo, progressOf, revenueSaved, snapshotTasks, uploadPlan, type PlanInput, type UploadTask } from './plan'

// 저절로 올리기 — 할 일 셈(spec admin-view REQ-8021 AC-8021.2·AC-8021.9, design.md '저절로 올리기 — 통계 조각'·'2차 기본값' 3·4,
// spec inj-save REQ-8204 AC-8204.1~8204.3 — 최근 3달 주사치료 현황 할 일, spec treat-week REQ-1906 AC-1906.3 — 묶음마다 할 달).
// 순수 함수만 본다. 날짜·숫자는 모두 지어낸 값이다. 오늘은 2026-11-24(화) — 어제 11월 23일, 채울 기간 2달 = 9월 1일 ~ 11월 23일

const TODAY = '2026-11-24'
const YESTERDAY = '2026-11-23'
const FILL = { from: '2026-09-01', to: YESTERDAY }
const ALL_GROUPS = { rx: true, sunap: true }

const saved = (range: DateRange, over: Partial<SavedSalesMark> = {}): SavedSalesMark[] =>
  eachDay(range).map((date) => ({ date, dayCodes: true, unconfirmed: false, roughTotal: null, ...over }))
const NO_MARKS: StatsMarks = { days: [], months: [] }

// 다 올라온 2달(9·10·11월): 매출 다 저장, 통계 다 덮음, 날 줄마다 수납 합계, 끝난 달 줄마다 몇 번까지 받나(자료 끝 = 어제)
function doneMarks(range: DateRange = FILL): StatsMarks {
  const months: StatsMarks['months'] = []
  for (let month = monthOf(range.from); month <= monthOf(range.to); month = addMonths(month, 1)) {
    const finished = compareYmd(monthRange(month).to, YESTERDAY) <= 0
    months.push({ month, partial: !finished, dropoffAsOf: finished ? YESTERDAY : null })
  }
  return { days: eachDay(range).map((day) => ({ day, partial: false, hasSunap: true })), months }
}

function input(over: Partial<PlanInput> = {}): PlanInput {
  return {
    today: TODAY,
    months: 2,
    throughDay: YESTERDAY,
    sales: saved(FILL),
    coverage: [FILL],
    marks: doneMarks(),
    groups: ALL_GROUPS,
    helperVersion: '0.13.2',
    ...over,
  }
}

const revenue = (from: string, to: string): UploadTask => ({ kind: 'revenue', range: { from, to } })
const stats = (save: DateRange, read: DateRange): UploadTask => ({ kind: 'stats', part: { save, read } })
const statsOnly = (tasks: UploadTask[]) => tasks.filter((task) => task.kind === 'stats')
const endOf = (task: UploadTask) => (task.kind === 'revenue' ? task.range.to : task.kind === 'stats' ? task.part.save.to : task.read.to)

describe('AC-8021.2 uploadPlan — 할 일이 없으면 빈 목록', () => {
  it('AC-8021.2 매출·통계·합계가 다 올라왔고 그날 두 번째 열기(through_day = 어제)면 빈 목록이다', () => {
    expect(uploadPlan(input())).toEqual([])
  })

  it('AC-8021.2 그날 두 번째 열기면 저장된 어제 매출은 다시 읽지 않는다(어제는 그날 처음일 때만)', () => {
    expect(uploadPlan(input({ throughDay: '2026-11-30' }))).toEqual([])
  })
})

describe('AC-8021.2 uploadPlan — 어제 묶음 먼저, 그다음 끝날이 늦은 것부터', () => {
  it('AC-8021.2 처음(through_day 없음, 아무것도 없음): 어제가 든 매출 덩어리 → 어제까지 저장하는 통계 새 조각 → 옛 매출 덩어리 차례다', () => {
    const tasks = uploadPlan(input({ throughDay: null, sales: [], coverage: [], marks: NO_MARKS }))
    expect(tasks).toEqual([
      revenue('2026-10-24', '2026-11-23'),
      stats({ from: '2026-09-01', to: YESTERDAY }, { from: '2026-08-01', to: YESTERDAY }),
      revenue('2026-09-23', '2026-10-23'),
      revenue('2026-09-01', '2026-09-22'),
    ])
  })

  it('AC-8021.2 그날 처음 열면(through_day < 어제) 다 저장된 어제 매출도 한 번 다시 읽는다 — 통계는 덮었으면 다시 읽지 않는다', () => {
    expect(uploadPlan(input({ throughDay: '2026-11-22' }))).toEqual([revenue(YESTERDAY, YESTERDAY)])
  })

  it('AC-8021.2 그날 두 번째 열기라도 어제 매출이 다 저장되지 않았으면 읽는다', () => {
    const sales = saved(FILL).map((row) => (row.date === YESTERDAY ? { ...row, dayCodes: false } : row))
    expect(uploadPlan(input({ sales }))).toEqual([revenue(YESTERDAY, YESTERDAY)])
  })

  it('AC-8021.2 매출은 planRevenue·savedMark 그대로: 저장 안 된 날만 31일 이하 덩어리, 확인 필요한 날은 도우미 판에 따라 다시 읽는다', () => {
    const sales = saved(FILL)
      .filter((row) => row.date !== '2026-09-10')
      .map((row) => (row.date === '2026-10-05' ? { ...row, unconfirmed: true } : row))
    // 판을 모르면 확인 필요한 날은 저장된 것으로 본다(지금 savedMark)
    expect(uploadPlan(input({ sales, helperVersion: null }))).toEqual([revenue('2026-09-10', '2026-09-10')])
    // 0.13.0 이상이면 확인 필요한 날도 한 번 다시 읽는다
    expect(uploadPlan(input({ sales, helperVersion: '0.13.2' }))).toEqual([revenue('2026-10-05', '2026-10-05'), revenue('2026-09-10', '2026-09-10')])
  })

  it('AC-8021.2 같은 끝날이면 매출이 먼저이고, 옛 통계 조각은 끝날 차례로 매출 덩어리 사이에 든다', () => {
    const tasks = uploadPlan(input({ months: 36, throughDay: null, sales: [], coverage: [], marks: NO_MARKS }))
    const ends = tasks.map(endOf)
    expect([...ends].sort((a, b) => compareYmd(b, a))).toEqual(ends)
    expect(tasks.slice(0, 2).map((task) => task.kind)).toEqual(['revenue', 'stats'])
    expect(endOf(tasks[0])).toBe(YESTERDAY)
    expect(endOf(tasks[1])).toBe(YESTERDAY)
    const old = statsOnly(tasks).slice(1)
    expect(old.length).toBeGreaterThan(0)
    for (const task of old) {
      const at = tasks.indexOf(task)
      expect(tasks[at - 1].kind).toBe('revenue')
    }
  })
})

describe('AC-8021.2 uploadPlan — 통계 할 달(최근 24달은 새 조각 하나)', () => {
  it('AC-8021.2 (가) 덮지 않은 날이 있는 달부터 어제까지 한 조각으로 다시 저장한다(가운데 다 된 달도 같이)', () => {
    const coverage = [
      { from: '2026-09-01', to: '2026-09-29' },
      { from: '2026-10-01', to: YESTERDAY },
    ]
    expect(statsOnly(uploadPlan(input({ coverage })))).toEqual([stats({ from: '2026-09-01', to: YESTERDAY }, { from: '2026-08-01', to: YESTERDAY })])
  })

  it('AC-8021.2 (가) 붙어 있는 덮은 기간은 이어진 것으로 본다', () => {
    const coverage = [
      { from: '2026-10-16', to: YESTERDAY },
      { from: '2026-09-01', to: '2026-10-15' },
    ]
    expect(uploadPlan(input({ coverage }))).toEqual([])
  })

  it('AC-8021.2 (나) Block·물리치료 묶음이 있는데 수납 합계 없는 날 줄이 있는 달 — 묶음이 없으면 할 달이 아니다', () => {
    const marks = doneMarks()
    marks.days = marks.days.map((row) => (row.day === '2026-10-10' ? { ...row, hasSunap: false } : row))
    expect(statsOnly(uploadPlan(input({ marks })))).toEqual([stats({ from: '2026-10-01', to: YESTERDAY }, { from: '2026-08-31', to: YESTERDAY })])
    expect(uploadPlan(input({ marks, groups: { rx: true, sunap: false } }))).toEqual([])
  })

  it('AC-8021.2 (다) 처방 묶음이 있고 다 끝난 달인데 dropoff가 없거나 asOf < min(그 달 + 석 달 끝, 어제)인 달 — 묶음이 없으면 아니다', () => {
    const marks = doneMarks()
    marks.months = marks.months.map((row) => (row.month === '2026-09' ? { ...row, dropoffAsOf: null } : row))
    expect(statsOnly(uploadPlan(input({ marks })))).toEqual([stats({ from: '2026-09-01', to: YESTERDAY }, { from: '2026-08-01', to: YESTERDAY })])
    expect(uploadPlan(input({ marks, groups: { rx: false, sunap: true } }))).toEqual([])

    const older = doneMarks()
    older.months = older.months.map((row) => (row.month === '2026-10' ? { ...row, dropoffAsOf: '2026-11-22' } : row))
    expect(statsOnly(uploadPlan(input({ marks: older })))).toEqual([stats({ from: '2026-10-01', to: YESTERDAY }, { from: '2026-08-31', to: YESTERDAY })])
  })

  it('AC-8021.2 (다) 석 달 넘게 지켜본 달(asOf ≥ 그 달 + 석 달의 끝)은 다시 읽지 않는다', () => {
    const fill = fillRange(TODAY, 6) // 2026-05-01 ~ 11-23
    const marks = doneMarks(fill)
    // 7월 + 석 달 = 10월 31일. 그날까지 지켜봤으면 됐고, 하루 모자라면 할 달이다
    const at = (asOf: string) => ({ ...marks, months: marks.months.map((row) => (row.month === '2026-07' ? { ...row, dropoffAsOf: asOf } : row)) })
    const base = { months: 6, sales: saved(fill), coverage: [fill] }
    expect(uploadPlan(input({ ...base, marks: at('2026-10-31') }))).toEqual([])
    expect(statsOnly(uploadPlan(input({ ...base, marks: at('2026-10-30') })))).toEqual([
      stats({ from: '2026-07-01', to: YESTERDAY }, { from: '2026-05-31', to: YESTERDAY }),
    ])
  })

  it('AC-8021.2 (다) 지금 달(다 끝나지 않음)·달 줄이 없는 달(그달 내원 없음)은 dropoff가 없어도 할 달이 아니다', () => {
    const marks = doneMarks()
    marks.months = marks.months.filter((row) => row.month !== '2026-09')
    expect(marks.months.find((row) => row.month === '2026-11')?.dropoffAsOf).toBeNull()
    expect(uploadPlan(input({ marks }))).toEqual([])
  })

  it('AC-8021.2 묶음 정의 읽기가 실패했으면(groups null) 통계 일은 없고 매출 일만 있다', () => {
    const tasks = uploadPlan(input({ throughDay: null, sales: [], coverage: [], marks: NO_MARKS, groups: null }))
    expect(statsOnly(tasks)).toEqual([])
    expect(tasks.map((task) => task.kind)).toEqual(['revenue', 'revenue', 'revenue'])
  })
})

describe('AC-8021.2 uploadPlan — 24달보다 옛 달은 이어진 12달 이하 옛 조각', () => {
  // 5년 = 2021-11-01 ~ 2026-11-23. 최근 24달 = 2024-12 ~ 2026-11
  const fill5y = fillRange(TODAY, 60)

  it('AC-8021.2 아무것도 없으면 새 조각(2024-12 ~ 어제) 하나와 최근 달부터 12달씩 옛 조각: 저장 = 그 달들, 읽기 = 앞 31일 ~ 끝 달 + 석 달의 끝', () => {
    const parts = statsOnly(uploadPlan(input({ months: 60, throughDay: null, sales: [], coverage: [], marks: NO_MARKS })))
    expect(parts).toEqual([
      stats({ from: '2024-12-01', to: YESTERDAY }, { from: '2024-10-31', to: YESTERDAY }),
      stats({ from: '2023-12-01', to: '2024-11-30' }, { from: '2023-10-31', to: '2025-02-28' }),
      stats({ from: '2022-12-01', to: '2023-11-30' }, { from: '2022-10-31', to: '2024-02-29' }),
      stats({ from: '2021-12-01', to: '2022-11-30' }, { from: '2021-10-31', to: '2023-02-28' }),
      stats({ from: '2021-11-01', to: '2021-11-30' }, { from: '2021-10-01', to: '2022-02-28' }),
    ])
  })

  it('AC-8021.2 옛 조각은 이어진 할 달끼리만 묶는다(사이에 다 된 달이 있으면 나뉜다)', () => {
    const coverage = [
      { from: fill5y.from, to: '2023-02-28' },
      { from: '2023-05-01', to: '2023-05-31' },
      { from: '2023-07-01', to: YESTERDAY },
    ]
    expect(statsOnly(uploadPlan(input({ months: 60, sales: saved(fill5y), coverage, marks: doneMarks(fill5y) })))).toEqual([
      stats({ from: '2023-06-01', to: '2023-06-30' }, { from: '2023-05-01', to: '2023-09-30' }),
      stats({ from: '2023-03-01', to: '2023-04-30' }, { from: '2023-01-29', to: '2023-07-31' }),
    ])
  })

  it('AC-8021.2 24달보다 옛 달은 (가)만 본다 — 수납 합계·dropoff가 없어도 덮었으면 다시 읽지 않는다', () => {
    const marks = doneMarks(fill5y)
    marks.days = marks.days.map((row) => (row.day < '2024-12-01' ? { ...row, hasSunap: false } : row))
    marks.months = marks.months.map((row) => (row.month < '2024-12' ? { ...row, dropoffAsOf: null } : row))
    expect(uploadPlan(input({ months: 60, sales: saved(fill5y), coverage: [fill5y], marks }))).toEqual([])
  })
})

describe('AC-8021.2 uploadPlan — 저장은 늘 달째, 읽기는 800일 이하', () => {
  it('AC-8021.2 2026 ~ 2030년 여러 오늘 × 채울 기간 아홉(아무것도 없음): 조각 저장은 달 1일 ~ 달 끝(지금 달만 어제), 읽기 = 저장 앞 31일 ~ (어제 이하), 800일 이하, 빈틈·겹침 없이 채울 기간을 덮는다', () => {
    for (let today = '2026-01-01'; today <= '2030-12-31'; today = addDays(today, 37)) {
      for (const { months } of FILL_CHOICES) {
        const fill = fillRange(today, months)
        const yesterday = fill.to
        const tasks = uploadPlan({ today, months, throughDay: null, sales: [], coverage: [], marks: NO_MARKS, groups: ALL_GROUPS, helperVersion: null })
        expect(endOf(tasks[0])).toBe(yesterday)
        const parts = statsOnly(tasks).map((task) => (task as Extract<UploadTask, { kind: 'stats' }>).part)
        for (const { save, read } of parts) {
          expect(save.from.slice(8)).toBe('01')
          expect(save.to === yesterday || save.to === monthRange(monthOf(save.to)).to).toBe(true)
          expect(read.from).toBe(addDays(save.from, -31))
          expect(compareYmd(read.to, yesterday)).toBeLessThanOrEqual(0)
          expect(compareYmd(read.to, save.to)).toBeGreaterThanOrEqual(0)
          expect(diffDays(read.from, read.to) + 1).toBeLessThanOrEqual(MAX_READ_DAYS)
        }
        const sorted = [...parts].sort((a, b) => compareYmd(a.save.from, b.save.from))
        expect(sorted[0].save.from).toBe(fill.from)
        expect(sorted.at(-1)!.save.to).toBe(yesterday)
        sorted.slice(1).forEach((part, i) => expect(part.save.from).toBe(addDays(sorted[i].save.to, 1)))
        const ranges = tasks.flatMap((task) => (task.kind === 'revenue' ? [task.range] : []))
        for (const range of ranges) expect(diffDays(range.from, range.to) + 1).toBeLessThanOrEqual(REVENUE_MAX_DAYS)
        expect(ranges.reduce((sum, range) => sum + diffDays(range.from, range.to) + 1, 0)).toBe(diffDays(fill.from, fill.to) + 1)
      }
    }
  })
})

// (라) 1회 신환 숫자가 굳지 않은 지난 달(spec rx-month-once REQ-4304 AC-4304.2·AC-4304.5, design.md '5. 저절로 올리기').
// 채울 기간 24달 = 2024-11-01 ~ 11월 23일. (라)가 보는 달 = 2025-11 ~ 2026-10. 열쇠는 지어낸 해시다
describe('AC-4304.2 uploadPlan — (라) 지난 달 1회 신환 숫자를 굳은 값으로 다시 저장', () => {
  const PICK = 't0123456789abcdef'
  const OTHER_PICK = 't1111111111111111'
  const FILL24 = fillRange(TODAY, 24)
  const FIRST = '2026-11-22' // 그날 처음 열기(through_day < 어제)
  const RY = revenue(YESTERDAY, YESTERDAY)
  const lastOf = (day: string) => monthRange(monthOf(day)).to
  const earlierOf = (a: string, b: string) => (compareYmd(a, b) <= 0 ? a : b)
  type DayMark = StatsMarks['days'][number]
  // 다 굳은 표시: 날마다 셈 끝 날 = min(그 달 말일, 어제), 고른 처방 열쇠 PICK
  function onceDone(range: DateRange = FILL24): StatsMarks {
    const marks = doneMarks(range)
    return { ...marks, days: marks.days.map((row) => ({ ...row, onceTo: earlierOf(lastOf(row.day), YESTERDAY), pickKey: PICK })) }
  }
  const change = (marks: StatsMarks, days: readonly string[], edit: (row: DayMark) => DayMark): StatsMarks => ({
    ...marks,
    days: marks.days.map((row) => (days.includes(row.day) ? edit(row) : row)),
  })
  const set = (cells: Partial<DayMark>) => (row: DayMark) => ({ ...row, ...cells })
  const unknown = (row: DayMark): DayMark => ({ day: row.day, partial: row.partial, hasSunap: row.hasSunap })
  const onceInput = (over: Partial<PlanInput> = {}): PlanInput =>
    input({ months: 24, throughDay: FIRST, sales: saved(FILL24), coverage: [FILL24], marks: onceDone(), pickKey: PICK, ...over })
  // 새 조각: 그 달 1일 ~ 어제, 읽기 = 앞 31일 ~ 어제
  const fromMonth = (month: string) => stats({ from: `${month}-01`, to: YESTERDAY }, { from: addDays(`${month}-01`, -31), to: YESTERDAY })

  it('AC-4304.2 (라)가 보는 달 수는 12달이다', () => {
    expect(MONTH_ONCE_MONTHS).toBe(12)
  })

  it('AC-4304.2 지난 달이 다 굳었으면(셈 끝 날 = 말일 · 열쇠 같음) 그날 처음 열기에도 (라) 할 일이 없다', () => {
    expect(uploadPlan(onceInput())).toEqual([RY])
    expect(monthOnceTodo(onceInput(), FILL24)).toEqual(new Set())
  })

  it.each<[string, string | null]>([
    ['null(셈 칸 없이 저장된 날)', null],
    ['말일 앞', '2026-09-29'],
    ['그날 − 1일', '2026-09-14'],
  ])('AC-4304.2 지난 달 한 날의 onceTo가 %s이면 그 달 1일 ~ 어제 새 조각 하나(읽기 첫날 −31일)', (_name, onceTo) => {
    const marks = change(onceDone(), ['2026-09-15'], set({ onceTo }))
    expect(uploadPlan(onceInput({ marks }))).toEqual([RY, fromMonth('2026-09')])
    expect(monthOnceTodo(onceInput({ marks }), FILL24)).toEqual(new Set(['2026-09']))
  })

  it('AC-4304.2 그날 두 번째 열기(through_day = 어제·그 뒤)에는 (라)를 보지 않는다 — 같은 표시로 처음 열기에는 있다', () => {
    const marks = change(onceDone(), ['2026-09-15'], set({ onceTo: null }))
    expect(uploadPlan(onceInput({ marks, throughDay: YESTERDAY }))).toEqual([])
    expect(uploadPlan(onceInput({ marks, throughDay: '2026-11-30' }))).toEqual([])
    expect(monthOnceTodo(onceInput({ marks, throughDay: YESTERDAY }), FILL24)).toEqual(new Set())
    expect(uploadPlan(onceInput({ marks, throughDay: FIRST }))).toEqual([RY, fromMonth('2026-09')])
    expect(statsOnly(uploadPlan(onceInput({ marks, throughDay: null })))).toEqual([fromMonth('2026-09')])
  })

  it('AC-4304.2 그 달 날 표시 중 하나라도 onceTo가 undefined(모름 — 데스크 SQL 전)면 (라)는 그 달을 보지 않는다', () => {
    const partly = change(change(onceDone(), ['2026-09-10'], set({ onceTo: null })), ['2026-09-11'], unknown)
    expect(uploadPlan(onceInput({ marks: partly }))).toEqual([RY])
    // 다른 달은 그대로 본다
    const withOct = change(partly, ['2026-10-05'], set({ onceTo: null }))
    expect(uploadPlan(onceInput({ marks: withOct }))).toEqual([RY, fromMonth('2026-10')])
    // 모든 날을 모르면 할 달이 없다(열쇠가 달라도)
    expect(uploadPlan(onceInput({ marks: doneMarks(FILL24), pickKey: OTHER_PICK }))).toEqual([RY])
  })

  it('AC-4304.2 이번 달은 (라)에 들지 않는다(셈 끝 날이 말일 앞·열쇠가 달라도)', () => {
    expect(uploadPlan(onceInput({ marks: change(onceDone(), ['2026-11-10'], set({ onceTo: null })) }))).toEqual([RY])
    expect(uploadPlan(onceInput({ marks: change(onceDone(), ['2026-11-10'], set({ pickKey: OTHER_PICK })) }))).toEqual([RY])
  })

  it('AC-4304.2 이번 달 − 12달(2025-11)까지 보고 − 13달(2025-10)은 보지 않는다', () => {
    expect(uploadPlan(onceInput({ marks: change(onceDone(), ['2025-10-15'], set({ onceTo: null })) }))).toEqual([RY])
    expect(uploadPlan(onceInput({ marks: change(onceDone(), ['2025-11-15'], set({ onceTo: null })) }))).toEqual([RY, fromMonth('2025-11')])
  })

  it('AC-4304.2 채울 기간 밖 달은 보지 않는다(최근 12달 안이어도)', () => {
    // 채울 기간 2달 = 9월 1일 ~ 어제. 8월 표시는 기간 밖
    const fill2 = onceDone(FILL)
    const august: StatsMarks['days'] = eachDay({ from: '2026-08-01', to: '2026-08-31' }).map((day) => ({ day, partial: false, hasSunap: true, onceTo: null, pickKey: null }))
    const base = { throughDay: FIRST, pickKey: PICK }
    expect(uploadPlan(input({ ...base, marks: { ...fill2, days: [...august, ...fill2.days] } }))).toEqual([RY])
    expect(uploadPlan(input({ ...base, marks: change(fill2, ['2026-09-10'], set({ onceTo: null })) }))).toEqual([RY, fromMonth('2026-09')])
  })

  it('AC-4304.2 고른 처방 열쇠: 지금 열쇠가 글자이고 표시 열쇠가 다르거나 null이면 할 달, 지금 열쇠가 null(고른 처방 없음)·undefined(못 읽음)면 고르기 조건을 보지 않는다', () => {
    const other = change(onceDone(), ['2026-10-07'], set({ pickKey: OTHER_PICK }))
    expect(uploadPlan(onceInput({ marks: other }))).toEqual([RY, fromMonth('2026-10')])
    expect(uploadPlan(onceInput({ marks: change(onceDone(), ['2026-10-07'], set({ pickKey: null })) }))).toEqual([RY, fromMonth('2026-10')])
    expect(uploadPlan(onceInput({ marks: other, pickKey: null }))).toEqual([RY])
    expect(uploadPlan(onceInput({ marks: other, pickKey: undefined }))).toEqual([RY])
    // 고르기를 바꾸면 (라)가 보는 가장 이른 달(채울 기간 안)부터 다시 저장한다
    expect(uploadPlan(onceInput({ pickKey: OTHER_PICK }))).toEqual([RY, fromMonth('2025-11')])
    expect(monthOnceTodo(onceInput({ pickKey: OTHER_PICK }), FILL24).size).toBe(MONTH_ONCE_MONTHS)
    // 지금 열쇠를 모르면(undefined) 셈 끝 날 조건은 그대로 본다
    expect(uploadPlan(onceInput({ marks: change(other, ['2026-09-03'], set({ onceTo: null })), pickKey: undefined }))).toEqual([RY, fromMonth('2026-09')])
  })

  it('AC-4304.2 monthOnceTodo: 1일에 열면 어제(말일)로 끝난 지난 달도 본다', () => {
    const today = '2026-12-01'
    const fill = fillRange(today, 2) // 10월 1일 ~ 11월 30일
    const days: StatsMarks['days'] = eachDay(fill).map((day) => ({ day, partial: false, hasSunap: true, onceTo: day < '2026-11-01' ? lastOf(day) : '2026-11-29', pickKey: PICK }))
    const at = { ...onceInput(), today, months: 2, throughDay: null, marks: { days, months: [] } }
    expect(monthOnceTodo(at, fill)).toEqual(new Set(['2026-11']))
    const fixed = days.map((row) => ({ ...row, onceTo: lastOf(row.day) }))
    expect(monthOnceTodo({ ...at, marks: { days: fixed, months: [] } }, fill)).toEqual(new Set())
  })
})

describe('AC-4304.5 uploadPlan — (라)로 생긴 할 달도 지금 일 종류·차례 그대로', () => {
  const PICK = 't0123456789abcdef'
  const FILL24 = fillRange(TODAY, 24)
  const INJ_MONTHS = ['2026-09', '2026-10', '2026-11']
  const INJ_TASK: UploadTask = { kind: 'inj-week', months: INJ_MONTHS, read: { from: '2026-08-01', to: YESTERDAY }, jobs: [{ key: PICK, months: INJ_MONTHS }] }

  it('AC-4304.5 (라) 할 달 둘(3월·8월)은 가장 이른 달 1일 ~ 어제 새 조각 하나로 묶이고, 매출 먼저·옛 조각 끝날 차례·주사치료 현황 맨 뒤는 그대로다', () => {
    const base = doneMarks(FILL24)
    const days = base.days.map((row) => ({
      ...row,
      onceTo: row.day === '2026-03-09' || row.day === '2026-08-20' ? null : compareYmd(monthRange(monthOf(row.day)).to, YESTERDAY) <= 0 ? monthRange(monthOf(row.day)).to : YESTERDAY,
      pickKey: PICK,
    }))
    const tasks = uploadPlan(
      input({
        months: 24,
        throughDay: '2026-11-22',
        sales: saved(FILL24),
        // 2024-11은 덮지 않음 → (가) 옛 조각
        coverage: [{ from: '2024-12-01', to: YESTERDAY }],
        marks: { ...base, days },
        pickKey: PICK,
        inj: { key: PICK, marks: [] },
      }),
    )
    expect(tasks).toEqual([
      revenue(YESTERDAY, YESTERDAY),
      stats({ from: '2026-03-01', to: YESTERDAY }, { from: '2026-01-29', to: YESTERDAY }),
      stats({ from: '2024-11-01', to: '2024-11-30' }, { from: '2024-10-01', to: '2025-02-28' }),
      INJ_TASK,
    ])
    expect(new Set(tasks.map((task) => task.kind))).toEqual(new Set(['revenue', 'stats', 'inj-week']))
  })
})

describe('AC-8021.9 progressOf — 매출·통계가 둘 다 저장된 날로 through_day·filled_from', () => {
  const marks = (range: DateRange) => revenueSaved(saved(range), '0.13.2')

  it('AC-8021.9 둘 다 저장된 날이 없으면 둘 다 null이다', () => {
    expect(progressOf(FILL, new Map(), [FILL])).toEqual({ through: null, filledFrom: null })
    expect(progressOf(FILL, marks(FILL), [])).toEqual({ through: null, filledFrom: null })
  })

  it('AC-8021.9 다 저장됐으면 through = 어제, filled_from = 채울 기간 첫날(1일)', () => {
    expect(progressOf(FILL, marks(FILL), [FILL])).toEqual({ through: YESTERDAY, filledFrom: '2026-09-01' })
  })

  it('AC-8021.9 끊김 없이 저장된 첫날이 1일이 아니면 그 다음 달 1일이다', () => {
    expect(progressOf(FILL, marks({ from: '2026-09-15', to: YESTERDAY }), [FILL])).toEqual({ through: YESTERDAY, filledFrom: '2026-10-01' })
  })

  it('AC-8021.9 그런 달이 없으면(다음 달 1일이 through보다 뒤) filled_from은 null이다', () => {
    expect(progressOf(FILL, marks({ from: '2026-11-10', to: YESTERDAY }), [FILL])).toEqual({ through: YESTERDAY, filledFrom: null })
  })

  it('AC-8021.9 through = 어제부터 거꾸로 보아 둘 다 저장된 가장 늦은 날(어제가 아직이면 그 앞)', () => {
    expect(progressOf(FILL, marks({ from: '2026-09-01', to: '2026-11-20' }), [FILL])).toEqual({ through: '2026-11-20', filledFrom: '2026-09-01' })
    expect(progressOf(FILL, marks(FILL), [{ from: '2026-09-01', to: '2026-11-21' }])).toEqual({ through: '2026-11-21', filledFrom: '2026-09-01' })
  })

  it('AC-8021.9 사이에 빈 날이 있으면 그 뒤에서 끊긴다', () => {
    const revenue = marks(FILL)
    revenue.set('2026-10-15', false)
    expect(progressOf(FILL, revenue, [FILL])).toEqual({ through: YESTERDAY, filledFrom: '2026-11-01' })
    expect(progressOf(FILL, marks(FILL), [{ from: '2026-09-01', to: '2026-09-30' }, { from: '2026-10-02', to: YESTERDAY }])).toEqual({
      through: YESTERDAY,
      filledFrom: '2026-11-01',
    })
  })

  it('AC-8021.9 revenueSaved는 savedMark 그대로(판에 따라 확인 필요한 날은 거짓), marksOfResult는 저장한 답을 같은 표시로 바꾼다', () => {
    const rows = saved({ from: '2026-09-01', to: '2026-09-02' }, { unconfirmed: true })
    expect([...revenueSaved(rows, null).values()]).toEqual([true, true])
    expect([...revenueSaved(rows, '0.13.2').values()]).toEqual([false, false])
    const day = (date: string, unconfirmed: boolean, roughTotal?: number) => ({ date, unconfirmed, ...(roughTotal === undefined ? {} : { roughTotal }) }) as RevenueDayRow
    expect(marksOfResult({ days: [day('2026-09-01', false), day('2026-09-02', true, 500)], codes: [], dayCodes: [] })).toEqual([
      { date: '2026-09-01', dayCodes: true, unconfirmed: false, roughTotal: null },
      { date: '2026-09-02', dayCodes: true, unconfirmed: true, roughTotal: 500 },
    ])
    expect(marksOfResult({ days: [day('2026-09-01', false)], codes: [] })).toEqual([{ date: '2026-09-01', dayCodes: false, unconfirmed: false, roughTotal: null }])
  })
})

describe('AC-8204.1 uploadPlan — 최근 3달 주사치료 현황(inj-week) 할 일', () => {
  // 어제 11월 23일 → 세 달 = 9·10·11월, 읽기 = 8월 1일 ~ 어제. 묶음 열쇠는 지어낸 해시
  const KEY = 't0123456789abcdef'
  const OTHER = 't1111111111111111'
  const M = ['2026-09', '2026-10', '2026-11']
  const INJ_TASK: UploadTask = { kind: 'inj-week', months: M, read: { from: '2026-08-01', to: YESTERDAY }, jobs: [{ key: KEY, months: M }] }
  const withDue = (months: string[]): UploadTask => ({ ...INJ_TASK, jobs: [{ key: KEY, months }] })
  const fresh = (): InjWeekMark[] => [
    { month: '2026-09', grp: KEY, loadedTo: '2026-09-30' },
    { month: '2026-10', grp: KEY, loadedTo: '2026-10-31' },
    { month: '2026-11', grp: KEY, loadedTo: YESTERDAY },
  ]
  const FIRST = '2026-11-22' // 그날 처음 열기(through_day < 어제)
  const inj = (marks: InjWeekMark[]) => ({ key: KEY, marks })

  it('AC-8204.1 그날 처음 열기이고 세 달 표시가 하나도 없으면 inj-week 할 일 하나(세 달 · 읽기 = Y의 달 − 3의 1일 ~ Y)를 맨 끝에 둔다', () => {
    expect(uploadPlan(input({ throughDay: FIRST, inj: inj([]) }))).toEqual([revenue(YESTERDAY, YESTERDAY), INJ_TASK])
    // through_day가 없을 때도 그날 처음이다
    expect(uploadPlan(input({ throughDay: null, inj: inj([]) })).at(-1)).toEqual(INJ_TASK)
  })

  it('AC-8204.1 늘 마지막: 다른 할 일은 지금 차례 그대로이고(끝날이 어제여도 앞으로 가지 않음) inj-week는 그 뒤 하나뿐이다', () => {
    const base = input({ months: 36, throughDay: null, sales: [], coverage: [], marks: NO_MARKS })
    const without = uploadPlan(base)
    const tasks = uploadPlan({ ...base, inj: inj([]) })
    expect(tasks).toEqual([...without, INJ_TASK])
    expect(tasks.filter((task) => task.kind === 'inj-week')).toHaveLength(1)
  })

  it('AC-8204.1 세 달 모두 같은 묶음이고 loaded_to ≥ min(그 달 말일, Y)이면 할 일이 없다(세 달 밖 표시는 보지 않는다)', () => {
    expect(uploadPlan(input({ throughDay: FIRST, inj: inj(fresh()) }))).toEqual([revenue(YESTERDAY, YESTERDAY)])
    const withOld = [{ month: '2026-08', grp: OTHER, loadedTo: '2026-08-02' }, ...fresh()]
    expect(uploadPlan(input({ throughDay: FIRST, inj: inj(withOld) }))).toEqual([revenue(YESTERDAY, YESTERDAY)])
  })

  it.each<[string, (marks: InjWeekMark[]) => InjWeekMark[], string[]]>([
    ['한 달 표시가 없음', (marks) => marks.filter((mark) => mark.month !== '2026-09'), ['2026-09']],
    ['한 달 묶음 열쇠가 다름(묶음이 바뀜 — 그 (달, 열쇠) 표시가 없음)', (marks) => marks.map((mark) => (mark.month === '2026-10' ? { ...mark, grp: OTHER } : mark)), ['2026-09', '2026-10']],
    ['다 끝난 달 loaded_to < 그 달 말일', (marks) => marks.map((mark) => (mark.month === '2026-10' ? { ...mark, loadedTo: '2026-10-30' } : mark)), ['2026-09', '2026-10']],
    ['이번 달 loaded_to < Y', (marks) => marks.map((mark) => (mark.month === '2026-11' ? { ...mark, loadedTo: '2026-11-22' } : mark)), ['2026-10', '2026-11']],
    ['두 달이 모자람', (marks) => marks.filter((mark) => mark.month === '2026-10'), ['2026-09', '2026-10', '2026-11']],
  ])('AC-8204.1·AC-1906.3·AC-2573.1 %s이면 inj-week 할 일 하나(months는 세 달 그대로)에 그 열쇠의 할 달(모자란 달 + 바로 다음 달이 모자란 달)만 jobs로 둔다', (_name, change, due) => {
    expect(uploadPlan(input({ throughDay: FIRST, inj: inj(change(fresh())) }))).toEqual([revenue(YESTERDAY, YESTERDAY), withDue(due)])
  })

  it('AC-8204.1 세 달 · 읽기 기간은 Y의 달로 센다(채울 기간 달 수와 상관없음, 해 넘김 포함)', () => {
    expect(uploadPlan(input({ months: 1, throughDay: FIRST, inj: inj([]) })).at(-1)).toEqual(INJ_TASK)
    // 12월 1일에 열면 Y = 11월 30일: 11월은 말일까지 불러와야 다 된 달이다
    const dec1 = input({ today: '2026-12-01', throughDay: null, sales: [], coverage: [], marks: NO_MARKS })
    const stale = fresh().map((mark) => (mark.month === '2026-11' ? { ...mark, loadedTo: '2026-11-29' } : mark))
    expect(uploadPlan({ ...dec1, inj: inj(stale) }).at(-1)).toEqual({ ...withDue(['2026-10', '2026-11']), read: { from: '2026-08-01', to: '2026-11-30' } })
    const done = fresh().map((mark) => (mark.month === '2026-11' ? { ...mark, loadedTo: '2026-11-30' } : mark))
    expect(uploadPlan({ ...dec1, inj: inj(done) }).some((task) => task.kind === 'inj-week')).toBe(false)
    const jan = input({ today: '2027-01-15', throughDay: null, sales: [], coverage: [], marks: NO_MARKS, inj: inj([]) })
    const JAN = ['2026-11', '2026-12', '2027-01']
    expect(uploadPlan(jan).at(-1)).toEqual({ kind: 'inj-week', months: JAN, read: { from: '2026-10-01', to: '2027-01-14' }, jobs: [{ key: KEY, months: JAN }] })
  })

  it('AC-8204.3 같은 날 두 번째 열기(through_day = Y)·그 뒤면 표시가 옛것이어도 inj-week 할 일이 없다 — 다른 할 일도 없으면 빈 목록', () => {
    expect(uploadPlan(input({ throughDay: YESTERDAY, inj: inj([]) }))).toEqual([])
    expect(uploadPlan(input({ throughDay: '2026-11-30', inj: inj([]) }))).toEqual([])
    const stale = fresh().map((mark) => ({ ...mark, grp: OTHER }))
    expect(uploadPlan(input({ throughDay: YESTERDAY, inj: inj(stale) }))).toEqual([])
  })

  it('AC-2502.2 같은 날 이어 하기(again 참)면 그날 두 번째 열기(through_day = Y)여도 표시가 아직인 inj-week 할 일을 맨 끝에 둔다 — 표시가 지금 것이면 없고, again이 없거나 거짓이면 지금처럼 없다', () => {
    expect(uploadPlan(input({ throughDay: YESTERDAY, inj: inj([]), again: true }))).toEqual([INJ_TASK])
    expect(uploadPlan(input({ throughDay: YESTERDAY, inj: inj([fresh()[0], fresh()[1]]), again: true }))).toEqual([withDue(['2026-10', '2026-11'])])
    expect(uploadPlan(input({ throughDay: YESTERDAY, inj: inj(fresh()), again: true }))).toEqual([])
    expect(uploadPlan(input({ throughDay: YESTERDAY, inj: inj([]), again: false }))).toEqual([])
    // 그날 처음 열기면 again과 상관없이 같다
    expect(uploadPlan(input({ throughDay: FIRST, inj: inj([]), again: true }))).toEqual(uploadPlan(input({ throughDay: FIRST, inj: inj([]) })))
  })

  it('AC-8204.2 기본 주사 묶음·표시를 모르면(inj null·없음) inj-week 할 일만 없고 다른 할 일은 그대로다', () => {
    expect(uploadPlan(input({ throughDay: FIRST, inj: null }))).toEqual([revenue(YESTERDAY, YESTERDAY)])
    expect(uploadPlan(input({ throughDay: FIRST }))).toEqual([revenue(YESTERDAY, YESTERDAY)])
    const base = input({ throughDay: null, sales: [], coverage: [], marks: NO_MARKS })
    expect(uploadPlan({ ...base, inj: null })).toEqual(uploadPlan(base))
  })
})

describe('AC-1906.3 uploadPlan — 처방이 든 묶음마다 할 달(inj-week jobs)', () => {
  // 어제 11월 23일 → 세 달 M = 9·10·11월. 저장 묶음 열쇠 KEY, 다른 묶음 열쇠 A·B(모두 지어낸 해시)
  const KEY = 't0123456789abcdef'
  const A = 't1111111111111111'
  const B = 't2222222222222222'
  const M = ['2026-09', '2026-10', '2026-11']
  const READ = { from: '2026-08-01', to: YESTERDAY }
  const FIRST = '2026-11-22'
  const done = (key: string): InjWeekMark[] => [
    { month: '2026-09', grp: key, loadedTo: '2026-09-30' },
    { month: '2026-10', grp: key, loadedTo: '2026-10-31' },
    { month: '2026-11', grp: key, loadedTo: YESTERDAY },
  ]
  const task = (jobs: { key: string; months: string[] }[]): UploadTask => ({ kind: 'inj-week', months: M, read: READ, jobs })
  const injOf = (others: string[] | undefined, marks: InjWeekMark[]) => (others === undefined ? { key: KEY, marks } : { key: KEY, others, marks })
  const injTasks = (tasks: UploadTask[]) => tasks.filter((item) => item.kind === 'inj-week')

  it('AC-1906.3 표시가 하나도 없으면 [저장 묶음, …다른 묶음] 열쇠 차례로 묶음마다 세 달(오래된 차례)을 jobs로 단 할 일 하나', () => {
    expect(uploadPlan(input({ throughDay: FIRST, inj: injOf([A, B], []) }))).toEqual([
      revenue(YESTERDAY, YESTERDAY),
      task([
        { key: KEY, months: M },
        { key: A, months: M },
        { key: B, months: M },
      ]),
    ])
  })

  it('AC-1906.3 (달, 열쇠)마다 따로 본다 — 다 된 묶음은 jobs에 없고, 다른 묶음은 모자란 달(과 그 바로 앞 달, AC-2573.1)만(같은 달 다른 묶음 표시는 보지 않음)', () => {
    const marks = [...done(KEY), ...done(A).filter((mark) => mark.month !== '2026-10'), { month: '2026-11', grp: B, loadedTo: '2026-11-20' }]
    expect(injTasks(uploadPlan(input({ throughDay: FIRST, inj: injOf([A, B], marks) })))).toEqual([
      task([
        { key: A, months: ['2026-09', '2026-10'] },
        { key: B, months: M },
      ]),
    ])
  })

  it('AC-1906.3 모든 묶음의 세 달이 다 되었으면(끝 날 ≥ min(말일, 어제)) inj-week 할 일이 없다', () => {
    const marks = [...done(KEY), ...done(A), ...done(B)]
    expect(uploadPlan(input({ throughDay: FIRST, inj: injOf([A, B], marks) }))).toEqual([revenue(YESTERDAY, YESTERDAY)])
  })

  it('AC-1906.3 겹친 열쇠는 처음 것만이다(다른 묶음 안의 저장 묶음 열쇠·같은 열쇠 둘)', () => {
    expect(injTasks(uploadPlan(input({ throughDay: FIRST, inj: injOf([A, KEY, A], done(KEY)) })))).toEqual([task([{ key: A, months: M }])])
    expect(injTasks(uploadPlan(input({ throughDay: FIRST, inj: injOf([KEY, A, B, A], []) }))).map((item) => (item.kind === 'inj-week' ? item.jobs.map((job) => job.key) : []))).toEqual([
      [KEY, A, B],
    ])
  })

  it('AC-1906.3 others가 없거나 비면 열쇠 하나(저장 묶음)만이다', () => {
    const one = uploadPlan(input({ throughDay: FIRST, inj: injOf(undefined, []) }))
    expect(one).toEqual([revenue(YESTERDAY, YESTERDAY), task([{ key: KEY, months: M }])])
    expect(uploadPlan(input({ throughDay: FIRST, inj: injOf([], []) }))).toEqual(one)
  })

  it('AC-1906.3 자리는 그대로 — 정렬한 매출·통계 일 뒤 · 통째 저장 일 앞 하나뿐이고, 두 번째 열기면 묶음이 모자라도 없다', () => {
    const base = input({ months: 36, throughDay: null, sales: [], coverage: [], marks: NO_MARKS })
    const without = uploadPlan(base)
    const tasks = uploadPlan({ ...base, inj: injOf([A], done(KEY)) })
    expect(tasks).toEqual([...without, task([{ key: A, months: M }])])
    expect(injTasks(tasks)).toHaveLength(1)
    const withSnap = uploadPlan({ ...base, inj: injOf([A], done(KEY)), snap: { sig: 's0123456789abcdef', marks: [] } })
    expect(withSnap.slice(without.length).map((item) => item.kind)).toEqual(['inj-week', 'snap-day', 'snap-month'])
    expect(uploadPlan(input({ throughDay: YESTERDAY, inj: injOf([A, B], []) }))).toEqual([])
  })
})

describe('AC-2573.1 uploadPlan — 신환 따라가기 한 번 채우기(inj.all)', () => {
  // 어제 11월 23일 → 세 달 M = 9·10·11월. 저장 묶음 열쇠 KEY, 다른 묶음 열쇠 A(모두 지어낸 해시)
  const KEY = 't0123456789abcdef'
  const A = 't1111111111111111'
  const M = ['2026-09', '2026-10', '2026-11']
  const READ = { from: '2026-08-01', to: YESTERDAY }
  const FIRST = '2026-11-22'
  const done = (key: string): InjWeekMark[] => [
    { month: '2026-09', grp: key, loadedTo: '2026-09-30' },
    { month: '2026-10', grp: key, loadedTo: '2026-10-31' },
    { month: '2026-11', grp: key, loadedTo: YESTERDAY },
  ]
  const task = (jobs: { key: string; months: string[] }[]): UploadTask => ({ kind: 'inj-week', months: M, read: READ, jobs })
  const injTasks = (tasks: UploadTask[]) => tasks.filter((item) => item.kind === 'inj-week')

  it('AC-2573.1 그날 처음 열기에 all이 참이면 표시가 다 찼어도 열쇠마다 세 달 모두 할 달이다(열쇠 둘이면 jobs 둘)', () => {
    const marks = [...done(KEY), ...done(A)]
    expect(uploadPlan(input({ throughDay: FIRST, inj: { key: KEY, others: [A], marks, all: true } }))).toEqual([
      revenue(YESTERDAY, YESTERDAY),
      task([
        { key: KEY, months: M },
        { key: A, months: M },
      ]),
    ])
    // 열쇠 하나(others 없음)여도 세 달 모두
    expect(injTasks(uploadPlan(input({ throughDay: null, inj: { key: KEY, marks: done(KEY), all: true } })))).toEqual([task([{ key: KEY, months: M }])])
  })

  it('AC-2573.1 all이 참이면 일부만 모자란 표시도 상관없이 세 달 모두이고, 겹친 열쇠는 처음 것만이다', () => {
    const marks = [...done(KEY).filter((mark) => mark.month !== '2026-10'), { month: '2026-11', grp: A, loadedTo: '2026-11-20' }]
    expect(injTasks(uploadPlan(input({ throughDay: FIRST, inj: { key: KEY, others: [A, KEY, A], marks, all: true } })))).toEqual([
      task([
        { key: KEY, months: M },
        { key: A, months: M },
      ]),
    ])
  })

  it('AC-2573.1 같은 날 이어 하기(again 참)에도 all이 참이면 세 달 × 열쇠 모두다', () => {
    const marks = [...done(KEY), ...done(A)]
    expect(uploadPlan(input({ throughDay: YESTERDAY, again: true, inj: { key: KEY, others: [A], marks, all: true } }))).toEqual([
      task([
        { key: KEY, months: M },
        { key: A, months: M },
      ]),
    ])
  })

  it('AC-2573.1 all이 거짓이거나 없으면 표시 규칙(AC-1906.3 + 바로 다음 달이 모자라면 그 앞 달도) 그대로다', () => {
    const marks = [...done(KEY), ...done(A).filter((mark) => mark.month !== '2026-10')]
    const without = uploadPlan(input({ throughDay: FIRST, inj: { key: KEY, others: [A], marks } }))
    expect(injTasks(without)).toEqual([task([{ key: A, months: ['2026-09', '2026-10'] }])])
    expect(uploadPlan(input({ throughDay: FIRST, inj: { key: KEY, others: [A], marks, all: false } }))).toEqual(without)
    // 다 찼으면 all 거짓에는 할 일이 없다
    const full = [...done(KEY), ...done(A)]
    expect(uploadPlan(input({ throughDay: FIRST, inj: { key: KEY, others: [A], marks: full, all: false } }))).toEqual([revenue(YESTERDAY, YESTERDAY)])
  })

  it('AC-2573.1 그날 두 번째 열기(이어 하기 아님)면 all이 참이어도 inj-week 할 일이 없다', () => {
    expect(uploadPlan(input({ throughDay: YESTERDAY, inj: { key: KEY, others: [A], marks: [], all: true } }))).toEqual([])
    expect(uploadPlan(input({ throughDay: YESTERDAY, again: false, inj: { key: KEY, marks: done(KEY), all: true } }))).toEqual([])
  })

  it('AC-2573.1 자리는 그대로 — 정렬한 매출·통계 일 뒤 · 통째 저장 일 앞', () => {
    const base = input({ months: 36, throughDay: null, sales: [], coverage: [], marks: NO_MARKS })
    const without = uploadPlan(base)
    const withSnap = uploadPlan({ ...base, inj: { key: KEY, marks: done(KEY), all: true }, snap: { sig: 's0123456789abcdef', marks: [] } })
    expect(withSnap.slice(0, without.length)).toEqual(without)
    expect(withSnap.slice(without.length)).toEqual([task([{ key: KEY, months: M }]), ...withSnap.slice(without.length + 1)])
    expect(withSnap.slice(without.length).map((item) => item.kind)).toEqual(['inj-week', 'snap-day', 'snap-month'])
  })
})

describe('AC-2573.1 uploadPlan — 바로 다음 달 표시가 모자라면 그 앞 달도 할 달(신환 따라가기가 다음 달 말일까지 차게)', () => {
  // 어제 11월 23일 → 세 달 M = 9·10·11월. 저장 묶음 열쇠 KEY, 다른 묶음 열쇠 A·B(모두 지어낸 해시)
  const KEY = 't0123456789abcdef'
  const A = 't1111111111111111'
  const B = 't2222222222222222'
  const M = ['2026-09', '2026-10', '2026-11']
  const READ = { from: '2026-08-01', to: YESTERDAY }
  const FIRST = '2026-11-22'
  const done = (key: string): InjWeekMark[] => [
    { month: '2026-09', grp: key, loadedTo: '2026-09-30' },
    { month: '2026-10', grp: key, loadedTo: '2026-10-31' },
    { month: '2026-11', grp: key, loadedTo: YESTERDAY },
  ]
  const at = (marks: InjWeekMark[], month: string, loadedTo: string) => marks.map((mark) => (mark.month === month ? { ...mark, loadedTo } : mark))
  const task = (jobs: { key: string; months: string[] }[]): UploadTask => ({ kind: 'inj-week', months: M, read: READ, jobs })
  const injTasks = (tasks: UploadTask[]) => tasks.filter((item) => item.kind === 'inj-week')

  it('AC-2573.1 지난달 표시가 다 찼어도 이번 달 표시가 모자라면(끝 날 < 어제) 지난달도 할 달이다 — 지지난달은 이어 번지지 않는다(표시만 봄)', () => {
    const marks = at(done(KEY), '2026-11', '2026-11-22')
    expect(uploadPlan(input({ throughDay: FIRST, inj: { key: KEY, marks } }))).toEqual([revenue(YESTERDAY, YESTERDAY), task([{ key: KEY, months: ['2026-10', '2026-11'] }])])
    // 이번 달 표시가 없어도 같다
    const none = done(KEY).filter((mark) => mark.month !== '2026-11')
    expect(injTasks(uploadPlan(input({ throughDay: FIRST, inj: { key: KEY, marks: none } })))).toEqual([task([{ key: KEY, months: ['2026-10', '2026-11'] }])])
  })

  it('AC-2573.1 이번 달 표시가 다 찼으면(같은 날 이어 하기 — 끝 날 = 어제) 지난달은 할 달이 아니다', () => {
    expect(uploadPlan(input({ throughDay: YESTERDAY, again: true, inj: { key: KEY, marks: done(KEY) } }))).toEqual([])
    // 지지난달만 모자라면 그 달만(지난달은 다음 달 = 이번 달이 다 찼으므로 아님)
    const marks = at(done(KEY), '2026-09', '2026-09-29')
    expect(uploadPlan(input({ throughDay: YESTERDAY, again: true, inj: { key: KEY, marks } }))).toEqual([task([{ key: KEY, months: ['2026-09'] }])])
  })

  it('AC-2573.1 지난달이 모자라면 지지난달도 할 달이다 — 1일에 열면(어제 = 지난달 말일) 지난달 앞 달이 마지막으로 다시 저장된다', () => {
    // 12월 1일: 어제 11월 30일, 세 달 9·10·11월. 11월 표시가 11월 29일까지 → 11월과 10월
    const dec1 = input({ today: '2026-12-01', throughDay: null, sales: [], coverage: [], marks: NO_MARKS })
    const stale = at(done(KEY), '2026-11', '2026-11-29')
    expect(uploadPlan({ ...dec1, inj: { key: KEY, marks: stale } }).at(-1)).toEqual({
      kind: 'inj-week',
      months: M,
      read: { from: '2026-08-01', to: '2026-11-30' },
      jobs: [{ key: KEY, months: ['2026-10', '2026-11'] }],
    })
    // 12월 2일: 어제 12월 1일, 세 달 10·11·12월. 11월이 말일까지 찼고 12월 표시가 없으면 11월·12월(10월은 굳음)
    const dec2 = input({ today: '2026-12-02', throughDay: null, sales: [], coverage: [], marks: NO_MARKS })
    const settled: InjWeekMark[] = [
      { month: '2026-10', grp: KEY, loadedTo: '2026-10-31' },
      { month: '2026-11', grp: KEY, loadedTo: '2026-11-30' },
    ]
    const DEC = ['2026-10', '2026-11', '2026-12']
    expect(uploadPlan({ ...dec2, inj: { key: KEY, marks: settled } }).at(-1)).toEqual({
      kind: 'inj-week',
      months: DEC,
      read: { from: '2026-09-01', to: '2026-12-01' },
      jobs: [{ key: KEY, months: ['2026-11', '2026-12'] }],
    })
    // 해 넘김: 1월 1일(어제 12월 31일), 12월이 30일까지면 11월·12월
    const jan1 = input({ today: '2027-01-01', throughDay: null, sales: [], coverage: [], marks: NO_MARKS })
    const yearEnd: InjWeekMark[] = [
      { month: '2026-10', grp: KEY, loadedTo: '2026-10-31' },
      { month: '2026-11', grp: KEY, loadedTo: '2026-11-30' },
      { month: '2026-12', grp: KEY, loadedTo: '2026-12-30' },
    ]
    expect(uploadPlan({ ...jan1, inj: { key: KEY, marks: yearEnd } }).at(-1)).toEqual({
      kind: 'inj-week',
      months: DEC,
      read: { from: '2026-09-01', to: '2026-12-31' },
      jobs: [{ key: KEY, months: ['2026-11', '2026-12'] }],
    })
  })

  it('AC-2573.1 열쇠마다 따로 본다 — 다른 열쇠의 이번 달이 모자라도 이 열쇠의 지난달은 할 달이 아니다', () => {
    const marks = [...at(done(KEY), '2026-11', '2026-11-20'), ...done(A), ...at(done(B), '2026-10', '2026-10-30')]
    expect(injTasks(uploadPlan(input({ throughDay: FIRST, inj: { key: KEY, others: [A, B], marks } })))).toEqual([
      task([
        { key: KEY, months: ['2026-10', '2026-11'] },
        { key: B, months: ['2026-09', '2026-10'] },
      ]),
    ])
  })

  it('AC-2573.1 그날 두 번째 열기(이어 하기 아님)면 이번 달이 모자라도 inj-week 할 일이 없다', () => {
    const marks = at(done(KEY), '2026-11', '2026-11-22')
    expect(uploadPlan(input({ throughDay: YESTERDAY, inj: { key: KEY, marks } }))).toEqual([])
  })
})

// ── 통째 저장 이어 하기(spec stats-board REQ-10036 AC-10036.2, design.md §21) ──
// 표시 열쇠(q7d · q12m)의 bit 줄이 지금 것이어도 board 줄이 없고 그 bit 줄을 새 판 배포(BOARD_SINCE = 2026-12-05T10:00:00Z) 전에 썼으면
// 그 일을 한 번 더 넣는다. 그 일이 bit 줄을 다시 쓰면 updated_at이 배포 뒤라 다시 넣지 않는다(되풀이 없음).
// 오늘 2026-12-06(배포 다음 날) — 어제 12월 5일, 지난달 말일 11월 30일. 날짜·서명은 모두 지어낸 값이다
describe('AC-10036.2 snapshotTasks — 새 판 배포 전에 쓴 bit 표시만 있고 board 줄이 없으면 그 일을 한 번 더', () => {
  const SNAP_TODAY = '2026-12-06'
  const SNAP_Y = '2026-12-05'
  const SNAP_LAST = '2026-11-30'
  const SIG = 's0123456789abcdef'
  const BEFORE = '2026-12-05T09:59:59.999Z' // 배포 바로 전
  const SINCE = '2026-12-05T10:00:00.000Z' // 배포 시각 그 자체(전이 아님)
  const DAY: UploadTask = { kind: 'snap-day', read: { from: '2026-06-01', to: SNAP_Y } }
  const MONTH: UploadTask = { kind: 'snap-month', read: { from: '2025-01-01', to: SNAP_LAST } }
  const mark = (key: SnapshotKey, part: SnapshotPart, asOf: string, updatedAt: string, sig = SIG): SnapshotMark => ({
    key,
    part,
    asOf,
    sig,
    span: { from: '2026-01-01', to: asOf, prevFrom: '2025-01-01', prevTo: '2025-11-30' }, // 최근 12달의 견줄 기간 끝 = 작년 같은 날(spec year-compare AC-12901.3)
    updatedAt,
  })
  // 배포 전에 쓴 지금 것 bit 줄만(board 없음)
  const oldDay = (updatedAt = BEFORE) => [mark('q7d', 'bit', SNAP_Y, updatedAt)]
  const oldMonth = (updatedAt = BEFORE) => [mark('q12m', 'bit', SNAP_LAST, updatedAt)]
  // 새 판으로 다 저장된 표시 열쇠(bit + board)
  const newDay = [mark('q7d', 'bit', SNAP_Y, '2026-12-06T00:10:00.000Z'), mark('q7d', 'board', SNAP_Y, '2026-12-06T00:10:00.000Z')]
  const newMonth = [mark('q12m', 'bit', SNAP_LAST, '2026-12-06T00:20:00.000Z'), mark('q12m', 'board', SNAP_LAST, '2026-12-06T00:20:00.000Z')]
  const tasksOf = (marks: SnapshotMark[], today = SNAP_TODAY) => snapshotTasks(today, { sig: SIG, marks })

  it('AC-10036.2 (q7d, bit)가 지금 것이지만 (q7d, board)가 없고 그 bit 줄을 배포 전에 썼으면 snap-day를 넣는다 — q12m · snap-month도 같다', () => {
    expect(tasksOf([...oldDay(), ...newMonth])).toEqual([DAY])
    expect(tasksOf([...newDay, ...oldMonth()])).toEqual([MONTH])
    expect(tasksOf([...oldDay(), ...oldMonth()])).toEqual([DAY, MONTH])
  })

  it('AC-10036.2 (q7d, board) · (q12m, board) 줄이 있으면 넣지 않는다', () => {
    expect(tasksOf([...newDay, ...newMonth])).toEqual([])
    // bit 줄은 배포 전 것이어도 그 열쇠 board 줄이 있으면 넣지 않는다
    expect(tasksOf([...oldDay(), mark('q7d', 'board', SNAP_Y, SINCE), ...oldMonth(), mark('q12m', 'board', SNAP_LAST, SINCE)])).toEqual([])
  })

  it('AC-10036.2 되풀이 없음 — 그 일이 bit 줄을 다시 써 updated_at이 배포 시각 · 그 뒤면 board 줄이 없어도 다시 넣지 않는다', () => {
    expect(tasksOf([...oldDay(SINCE), ...oldMonth(SINCE)])).toEqual([])
    expect(tasksOf([...oldDay('2026-12-06T00:10:00.000Z'), ...oldMonth('2026-12-06T00:20:00.000Z')])).toEqual([])
  })

  it('AC-10036.2 다른 열쇠의 board 줄은 보지 않는다(q30d · m12 · ytd board가 있어도 표시 열쇠 board가 없으면 넣는다)', () => {
    const others = [mark('q30d', 'board', SNAP_Y, SINCE), mark('m12', 'board', SNAP_Y, SINCE), mark('ytd', 'board', SNAP_LAST, SINCE)]
    expect(tasksOf([...oldDay(), ...oldMonth(), ...others])).toEqual([DAY, MONTH])
  })

  it('AC-10036.2 저장 시각은 시간대 꼴과 상관없이 시각으로 견준다(DB가 주는 +00:00 · 마이크로초 꼴, +09:00 꼴)', () => {
    expect(tasksOf([...oldDay('2026-12-05T09:30:00.123456+00:00'), ...newMonth])).toEqual([DAY])
    expect(tasksOf([...oldDay('2026-12-05T18:59:59+09:00'), ...newMonth])).toEqual([DAY])
    // 한국 시각 19시 = 배포 시각
    expect(tasksOf([...oldDay('2026-12-05T19:00:00+09:00'), ...newMonth])).toEqual([])
    expect(tasksOf([...oldDay('2026-12-05T10:00:00.000001+00:00'), ...newMonth])).toEqual([])
  })

  it('AC-10036.2 bit 표시의 저장 시각을 모르면(빈 글 · 시각이 아닌 글) 이 규칙은 넣지 않는다', () => {
    expect(tasksOf([...oldDay(''), ...oldMonth('모름')])).toEqual([])
  })

  it('AC-10036.2 지금 규칙(표시 없음 · 서명 다름 · 끝 날 모자람)은 그대로 — board 줄이 있어도 넣는다', () => {
    const stale = [mark('q7d', 'bit', '2026-12-04', SINCE), mark('q7d', 'board', '2026-12-04', SINCE)]
    expect(tasksOf([...stale, ...newMonth])).toEqual([DAY])
    const otherSig = [mark('q12m', 'bit', SNAP_LAST, SINCE, 's1111111111111111'), mark('q12m', 'board', SNAP_LAST, SINCE, 's1111111111111111')]
    expect(tasksOf([...newDay, ...otherSig])).toEqual([MONTH])
  })

  it('AC-10036.2 uploadPlan — 그날 처음 열기 · 같은 날 이어 하기에만, 다른 일 뒤 맨 끝(snap-day, snap-month 차례)에 붙고 두 번째 열기면 없다', () => {
    const base = input({ today: SNAP_TODAY, months: 2, throughDay: null, sales: [], coverage: [], marks: NO_MARKS })
    const without = uploadPlan(base)
    expect(uploadPlan({ ...base, snap: { sig: SIG, marks: [...oldDay(), ...oldMonth()] } })).toEqual([...without, DAY, MONTH])
    expect(uploadPlan({ ...base, snap: { sig: SIG, marks: [...newDay, ...newMonth] } })).toEqual(without)
    // 두 번째 열기: 매출은 다 저장, 묶음을 못 읽어 통계 일 없음 — 남는 것은 통째 저장 일뿐
    const second = { ...base, throughDay: SNAP_Y, groups: null, sales: saved({ from: '2026-10-01', to: SNAP_Y }) }
    expect(uploadPlan({ ...second, snap: { sig: SIG, marks: [...oldDay(), ...oldMonth()] } })).toEqual([])
    expect(uploadPlan({ ...second, again: true, snap: { sig: SIG, marks: [...oldDay(), ...oldMonth()] } })).toEqual([DAY, MONTH])
  })
})
