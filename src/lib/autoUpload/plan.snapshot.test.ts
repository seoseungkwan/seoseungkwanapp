import { describe, expect, it } from 'vitest'
import { addMonths, compareYmd, eachDay, monthOf, monthRange } from '@/lib/analytics/dates'
import type { SavedSalesMark, StatsMarks } from '@/lib/storage/autoUpload'
import type { DateRange } from '@/types/dates'
import type { InjWeekMark } from '@/types/injWeek'
import type { SnapshotKey, SnapshotMark, SnapshotPart } from '@/types/snapshot'
import { snapKeySaved, snapshotTasks, uploadPlan, type PlanInput, type UploadTask } from './plan'

// 저절로 올리기 — 통째 저장 할 일 셈(spec stats-snapshot REQ-4203 AC-4203.1·AC-4203.2, design.md §3 '계획').
// 순수 함수만 본다. 날짜·서명은 모두 지어낸 값이다. 오늘은 2026-12-03(목) — 어제 12월 2일, 지난달 말일 11월 30일,
// 매일 읽기 = 6월 1일 ~ 12월 2일, 달마다 읽기 = 2025년 1월 1일 ~ 11월 30일, 채울 기간 2달 = 10월 1일 ~ 12월 2일

const TODAY = '2026-12-03'
const Y = '2026-12-02'
const LAST_END = '2026-11-30'
const FILL = { from: '2026-10-01', to: Y }
const FIRST = '2026-12-01' // 그날 처음 열기(through_day < 어제)
const SIG = 's0123456789abcdef'
const OTHER_SIG = 's1111111111111111'
const DAY_TASK: UploadTask = { kind: 'snap-day', read: { from: '2026-06-01', to: Y } }
const MONTH_TASK: UploadTask = { kind: 'snap-month', read: { from: '2025-01-01', to: LAST_END } }

// 다 올라온 2달: 매출 다 저장, 통계 다 덮음, 날 줄마다 수납 합계, 끝난 달 줄마다 몇 번까지 받나(자료 끝 = 어제)
function doneMarks(range: DateRange = FILL): StatsMarks {
  const months: StatsMarks['months'] = []
  for (let month = monthOf(range.from); month <= monthOf(range.to); month = addMonths(month, 1)) {
    const finished = compareYmd(monthRange(month).to, Y) <= 0
    months.push({ month, partial: !finished, dropoffAsOf: finished ? Y : null })
  }
  return { days: eachDay(range).map((day) => ({ day, partial: false, hasSunap: true })), months }
}
const saved = (range: DateRange): SavedSalesMark[] => eachDay(range).map((date) => ({ date, dayCodes: true, unconfirmed: false, roughTotal: null }))

// 매출·통계는 다 올라옴 → 그날 처음 열기면 어제 매출 다시 읽기 하나만 남는다
function input(over: Partial<PlanInput> = {}): PlanInput {
  return {
    today: TODAY,
    months: 2,
    throughDay: FIRST,
    sales: saved(FILL),
    coverage: [FILL],
    marks: doneMarks(),
    groups: { rx: true, sunap: true },
    helperVersion: '0.13.2',
    ...over,
  }
}
const revenueY: UploadTask = { kind: 'revenue', range: { from: Y, to: Y } }

const mark = (key: SnapshotKey, part: SnapshotPart, asOf: string, sig = SIG): SnapshotMark => ({
  key,
  part,
  asOf,
  sig,
  // 최근 12달은 견줄 기간 끝(작년 같은 날)도 본다(spec year-compare AC-12901.3). 11월 30일 · 10월 31일의 작년 같은 날
  span: { from: '2026-01-01', to: asOf, prevFrom: key === 'q12m' ? '2025-01-01' : null, prevTo: key === 'q12m' ? `2025${asOf.slice(4)}` : null },
  // board 줄 셈(stats-board AC-10036.2, BOARD_SINCE 12-05 10:00Z)이 끼지 않게 그 뒤에 저장된 줄로 둔다 — 이 파일은 bit 표시 규칙만 본다
  updatedAt: '2026-12-05T10:10:00.000Z',
})
// 두 표시 줄이 지금 것: (q7d, bit) 끝 날 = 어제, (q12m, bit) 끝 날 = 지난달 말일, 서명 같음
const FRESH: SnapshotMark[] = [mark('q7d', 'bit', Y), mark('q12m', 'bit', LAST_END)]
const snap = (marks: SnapshotMark[], sig = SIG) => ({ sig, marks })

describe('AC-4203.1·AC-4203.2 snapshotTasks — 표시 줄 둘만 보고 할 일을 정한다', () => {
  it('AC-4203.1·AC-4203.2 표시가 하나도 없으면 snap-day(dayRead) · snap-month(monthRead) 차례로 둘', () => {
    expect(snapshotTasks(TODAY, snap([]))).toEqual([DAY_TASK, MONTH_TASK])
  })

  it('AC-4203.1·AC-4203.2 두 표시 줄이 지금 것이면 할 일이 없다', () => {
    expect(snapshotTasks(TODAY, snap(FRESH))).toEqual([])
  })

  it('AC-4203.1 다른 매일 줄(q30d·q90d·이번 달 m·all report)·다른 칸이 없거나 오래되거나 서명이 달라도 (q7d, bit)가 지금 것이면 snap-day는 없다', () => {
    const others = [
      mark('q30d', 'bit', '2026-11-20'),
      mark('q90d', 'bit', Y, OTHER_SIG),
      mark('q7d', 'split', '2026-11-01'),
      mark('q7d', 'rx', '2026-11-01', OTHER_SIG),
      mark('all', 'report', '2026-10-01'),
    ]
    expect(snapshotTasks(TODAY, snap([...FRESH, ...others]))).toEqual([])
  })

  it('AC-4203.2 다른 달마다 줄(지난 달 m 열쇠·all wide)·q12m 다른 칸이 없거나 오래돼도 (q12m, bit)가 지금 것이면 snap-month는 없다', () => {
    const others = [mark('m05', 'bit', '2026-05-31', OTHER_SIG), mark('all', 'wide', '2026-09-30'), mark('q12m', 'rx', '2026-10-31')]
    expect(snapshotTasks(TODAY, snap([...FRESH, ...others]))).toEqual([])
  })

  it.each<[string, SnapshotMark[]]>([
    ['(q7d, bit) 표시가 없음(다른 칸만 있음)', [mark('q7d', 'split', Y), mark('q12m', 'bit', LAST_END)]],
    ['(q7d, bit) 서명이 다름(묶음·만든 줄이 바뀜)', [mark('q7d', 'bit', Y, OTHER_SIG), mark('q12m', 'bit', LAST_END)]],
    ['(q7d, bit) 끝 날 < 어제', [mark('q7d', 'bit', '2026-12-01'), mark('q12m', 'bit', LAST_END)]],
  ])('AC-4203.1 %s이면 snap-day 할 일 하나', (_name, marks) => {
    expect(snapshotTasks(TODAY, snap(marks))).toEqual([DAY_TASK])
  })

  it.each<[string, SnapshotMark[]]>([
    ['(q12m, bit) 표시가 없음(다른 칸만 있음)', [mark('q7d', 'bit', Y), mark('q12m', 'split', LAST_END)]],
    ['(q12m, bit) 서명이 다름', [mark('q7d', 'bit', Y), mark('q12m', 'bit', LAST_END, OTHER_SIG)]],
    ['(q12m, bit) 끝 날 < 지난달 말일', [mark('q7d', 'bit', Y), mark('q12m', 'bit', '2026-10-31')]],
  ])('AC-4203.2 %s이면 snap-month 할 일 하나', (_name, marks) => {
    expect(snapshotTasks(TODAY, snap(marks))).toEqual([MONTH_TASK])
  })

  it('AC-4203.2 2년 읽기는 달마다 한 번: q12m이 지난달 말일까지 저장되면 그 달 남은 날에는 없고, 달이 바뀌면 다시 있다', () => {
    const q12m = [mark('q12m', 'bit', LAST_END)]
    for (const today of ['2026-12-01', '2026-12-15', '2026-12-31']) {
      expect(snapshotTasks(today, snap(q12m)).some((task) => task.kind === 'snap-month')).toBe(false)
    }
    expect(snapshotTasks('2027-01-01', snap(q12m))).toContainEqual({ kind: 'snap-month', read: { from: '2025-02-01', to: '2026-12-31' } })
  })

  it('AC-12901.3 (q12m, bit)가 지난달 말일까지 저장됐어도 견줄 기간이 작년 12달 통째(고치기 전 저장)면 snap-month 할 일 하나, 다시 저장하면 없다', () => {
    const old = FRESH.map((row) => (row.key === 'q12m' ? { ...row, span: { ...row.span, prevTo: '2025-12-31' } } : row))
    expect(snapshotTasks(TODAY, snap(old))).toEqual([MONTH_TASK])
    expect(snapshotTasks(TODAY, snap(FRESH))).toEqual([])
  })

  it('AC-12901.3 PC 시계가 한 달 늦어도 더 새 달까지 저장된 최근 12달은 지금 것이다(저장된 줄 자신의 끝 날로 본다)', () => {
    expect(snapshotTasks('2026-11-20', snap(FRESH))).toEqual([])
  })

  it('AC-12901.3 이어 하기도 같다 — 옛 최근 12달은 저장된 것으로 치지 않고, 다른 열쇠는 견줄 기간을 보지 않는다', () => {
    const both = (key: SnapshotKey, prevTo: string | null) => (['bit', 'board'] as const).map((part) => ({ ...mark(key, part, LAST_END), span: { from: '2026-01-01', to: LAST_END, prevFrom: '2025-01-01', prevTo } }))
    expect(snapKeySaved(both('q12m', '2025-12-31'), 'q12m', SIG, LAST_END)).toBe(false)
    expect(snapKeySaved(both('q12m', '2025-11-30'), 'q12m', SIG, LAST_END)).toBe(true)
    expect(snapKeySaved(both('ytd', '2025-12-31'), 'ytd', SIG, LAST_END)).toBe(true)
  })

  it('AC-4203.1 읽는 기간은 오늘로 센다(오늘 − 180일이 든 달 1일 ~ 어제, 해 넘김 포함)', () => {
    expect(snapshotTasks('2027-01-01', snap([]))[0]).toEqual({ kind: 'snap-day', read: { from: '2026-07-01', to: '2026-12-31' } })
    expect(snapshotTasks('2027-03-10', snap([]))).toEqual([
      { kind: 'snap-day', read: { from: '2026-09-01', to: '2027-03-09' } },
      { kind: 'snap-month', read: { from: '2025-04-01', to: '2027-02-28' } },
    ])
  })
})

describe('AC-4203.1·AC-4203.2 uploadPlan — 통째 저장 할 일은 그날 처음 열 때만 맨 끝에', () => {
  it('AC-4203.1·AC-4203.2 그날 처음 열기이고 표시가 없으면 다른 일 뒤에 snap-day, snap-month 차례로 붙인다', () => {
    expect(uploadPlan(input({ snap: snap([]) }))).toEqual([revenueY, DAY_TASK, MONTH_TASK])
    // through_day가 없을 때도 그날 처음이다
    expect(uploadPlan(input({ throughDay: null, snap: snap([]) })).slice(-2)).toEqual([DAY_TASK, MONTH_TASK])
  })

  it('AC-4203.2 정렬한 매출·통계 일과 주사치료 현황 일 뒤 맨 끝이다(다른 일 차례는 그대로)', () => {
    const base = input({ months: 36, throughDay: null, sales: [], coverage: [], marks: { days: [], months: [] } })
    const inj = { key: 't0123456789abcdef', marks: [] as InjWeekMark[] }
    const without = uploadPlan({ ...base, inj })
    expect(without.at(-1)?.kind).toBe('inj-week')
    expect(uploadPlan({ ...base, inj, snap: snap([]) })).toEqual([...without, DAY_TASK, MONTH_TASK])
  })

  it('AC-4203.1·AC-4203.2 표시 줄이 지금 것이면 통째 저장 할 일이 없고 다른 할 일은 그대로다', () => {
    expect(uploadPlan(input({ snap: snap(FRESH) }))).toEqual([revenueY])
    expect(uploadPlan(input({ snap: snap([mark('q7d', 'bit', Y)]) }))).toEqual([revenueY, MONTH_TASK])
  })

  it('AC-4203.1·AC-4203.2 같은 날 두 번째 열기(through_day ≥ 어제)면 표시가 없거나 오래돼도 할 일이 없다', () => {
    expect(uploadPlan(input({ throughDay: Y, snap: snap([]) }))).toEqual([])
    expect(uploadPlan(input({ throughDay: '2026-12-05', snap: snap([mark('q7d', 'bit', '2026-01-01')]) }))).toEqual([])
  })

  it('AC-2502.2 같은 날 이어 하기(again 참)면 through_day ≥ 어제여도 표시가 아직인 통째 저장 일을 맨 끝에 붙이고, 지금 것이면 없다 — again이 없거나 거짓이면 지금처럼 없다', () => {
    expect(uploadPlan(input({ throughDay: Y, snap: snap([]), again: true }))).toEqual([DAY_TASK, MONTH_TASK])
    expect(uploadPlan(input({ throughDay: Y, snap: snap([mark('q7d', 'bit', Y)]), again: true }))).toEqual([MONTH_TASK])
    expect(uploadPlan(input({ throughDay: Y, snap: snap(FRESH), again: true }))).toEqual([])
    expect(uploadPlan(input({ throughDay: Y, snap: snap([]), again: false }))).toEqual([])
    expect(uploadPlan(input({ throughDay: Y, snap: snap([]) }))).toEqual([])
  })

  it('AC-4203.2 snap이 없으면(표시·만든 줄·묶음을 읽지 못함) 통째 저장 일만 없고 다른 할 일은 그대로다', () => {
    expect(uploadPlan(input({ snap: null }))).toEqual([revenueY])
    expect(uploadPlan(input())).toEqual([revenueY])
    const base = input({ throughDay: null, sales: [], coverage: [], marks: { days: [], months: [] } })
    expect(uploadPlan({ ...base, snap: null })).toEqual(uploadPlan(base))
  })
})

// 큰 의원의 달마다 통째 저장 — 이 달 기억이 'trying'·'split'이면 snap.split 참(spec snap-split REQ-10303).
// 나눠 읽는 달에는 q12m 표시가 생기지 않으므로 고리 안 지난 11달 달 열쇠(m01~m11, 오늘 12월)가 다 저장되면 그 달 일은 끝이다
describe('AC-10303 snapshotTasks — split이면 지난 11달 달 열쇠가 다 저장되면 snap-month 없음', () => {
  const MONTH_KEYS: SnapshotKey[] = ['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11']
  const keySaved = (key: SnapshotKey, sig = SIG): SnapshotMark[] => [mark(key, 'bit', LAST_END, sig), mark(key, 'board', LAST_END, sig)]
  const dayFresh = [mark('q7d', 'bit', Y), mark('q7d', 'board', Y)]
  const allMonths = MONTH_KEYS.flatMap((key) => keySaved(key))
  const splitSnap = (marks: SnapshotMark[]) => ({ sig: SIG, marks, split: true })

  it('AC-10303.1 split 참 · 지난 11달 달 열쇠가 모두 bit · board 저장(같은 서명, 끝 날 = 지난달 말일)이면 q12m 표시가 없어도 snap-month는 없다', () => {
    expect(snapshotTasks(TODAY, splitSnap([...dayFresh, ...allMonths]))).toEqual([])
  })

  it.each<[string, SnapshotMark[]]>([
    ['한 달(m03)이 없음', MONTH_KEYS.filter((key) => key !== 'm03').flatMap((key) => keySaved(key))],
    ['한 달(m11) board 표시가 없음', [...MONTH_KEYS.filter((key) => key !== 'm11').flatMap((key) => keySaved(key)), mark('m11', 'bit', LAST_END)]],
    ['한 달(m06) 서명이 다름', [...MONTH_KEYS.filter((key) => key !== 'm06').flatMap((key) => keySaved(key)), ...keySaved('m06', OTHER_SIG)]],
    [
      '한 달(m01) 끝 날 < 지난달 말일',
      [...MONTH_KEYS.filter((key) => key !== 'm01').flatMap((key) => keySaved(key)), mark('m01', 'bit', '2026-10-31'), mark('m01', 'board', '2026-10-31')],
    ],
  ])('AC-10303.1 split 참 · %s이면 snap-month 할 일 하나', (_name, marks) => {
    expect(snapshotTasks(TODAY, splitSnap([...dayFresh, ...marks]))).toEqual([MONTH_TASK])
  })

  it('AC-10303.1 split 참이어도 q12m 표시가 지금 것(bit · board)이면 snap-month는 없다(지금 규칙)', () => {
    expect(snapshotTasks(TODAY, splitSnap([...dayFresh, mark('q12m', 'bit', LAST_END), mark('q12m', 'board', LAST_END)]))).toEqual([])
  })

  it('AC-10303.2 split이 없거나 거짓이면 달 열쇠가 다 저장돼도 q12m 표시가 없으면 snap-month가 있다(지금 규칙)', () => {
    expect(snapshotTasks(TODAY, { sig: SIG, marks: [...dayFresh, ...allMonths] })).toEqual([MONTH_TASK])
    expect(snapshotTasks(TODAY, { sig: SIG, marks: [...dayFresh, ...allMonths], split: false })).toEqual([MONTH_TASK])
  })

  it('AC-10303.2 매일 일 규칙은 split과 상관없다 — (q7d, bit) 표시가 없으면 snap-day가 먼저 있다', () => {
    expect(snapshotTasks(TODAY, splitSnap(allMonths))).toEqual([DAY_TASK])
  })

  it('AC-10303.1 uploadPlan은 입력 snap.split을 snapshotTasks에 그대로 넘긴다(그날 처음 열기 맨 끝)', () => {
    const tasks = uploadPlan(input({ snap: splitSnap([...dayFresh, ...allMonths]) }))
    expect(tasks.some((task) => task.kind === 'snap-month')).toBe(false)
    expect(uploadPlan(input({ snap: { sig: SIG, marks: [...dayFresh, ...allMonths] } })).at(-1)).toEqual(MONTH_TASK)
  })
})
