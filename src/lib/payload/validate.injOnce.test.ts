import { describe, expect, it } from 'vitest'
import { addDays, compareYmd, monthRange, weekdayOf } from '@/lib/analytics/dates'
import type { InjCell, InjWeekMonth, InjWeekSaveBody, InjWeekSpan } from '@/types/injWeek'
import { validateInjWeekSave } from './validate'

// ── 주차별 치료 현황 저장본의 1회 신환 수(spec treat-week AC-1903.4) ──
// 원장님 이름·숫자·묶음 이름은 모두 지어낸 값이다. 2026-11-01은 일요일 → 11월 주차 1~7 · 8~14 · 15~21 · 22~28 · 29~30
// 칸 모양은 형에 기대지 않고 글자 열쇠로 만든다(once 칸은 같은 때 다른 작업이 형에 더한다)
type Loose = Record<string, unknown>

const injCell = (n: number): InjCell => ({ days: n, fresh: 2 * n, freshInj: n, again: 3 * n, againInj: n, amount: 10_000 * n })

// 그 달 안을 일~토로 자른 주차(lib/analytics/injWeek와 같은 자름), to까지 불러옴
function injSpans(month: string, to: string): InjWeekSpan[] {
  const { from, to: last } = monthRange(month)
  const spans: InjWeekSpan[] = []
  for (let start = from; compareYmd(start, last) <= 0; ) {
    let end = start
    while (weekdayOf(end) !== 6 && compareYmd(end, last) < 0) end = addDays(end, 1)
    spans.push({ from: start, to: end, loaded: compareYmd(start, to) <= 0 })
    start = addDays(end, 1)
  }
  return spans
}

function injMonth(month: string, to = monthRange(month).to, names = ['가원장', '나원장']): InjWeekMonth {
  const weeks = injSpans(month, to)
  const loaded = weeks.filter((week) => week.loaded).length
  const doctors = names.map((name) => ({ name, weeks: weeks.map((week) => (week.loaded ? injCell(2) : null)), total: injCell(2 * loaded) }))
  return { month, from: `${month}-01`, to, last: monthRange(month).to, weeks, doctors, total: injCell(4 * loaded) }
}

// 옛 저장본(once 없음): 11월은 20일까지(집계 중 — 4·5주차는 null 칸), 앞 달 10월은 다 불러옴. 시험마다 새로 만든다
function oldBody(): InjWeekSaveBody {
  return {
    v: 1,
    group: '도수치료',
    month: injMonth('2026-11', '2026-11-20'),
    previous: injMonth('2026-10'),
    fates: [{ name: '가원장', cohort: 5, same: 3, other: 1, none: 1, waiting: 2 }],
    fees: [{ name: '가원장', inj: { n: 4, amount: 120_000 }, plain: { n: 6, amount: 90_000 } }],
  }
}

// 장 하나의 모든 칸(주차 칸·원장님 합·병원 합)에 once를 단다. 기본 = 그 칸 신환 치료(끝값)
type OnceOf = (cell: InjCell) => number
const withOnce = (cell: InjCell, onceOf: OnceOf): Loose => ({ ...cell, once: onceOf(cell) })
const onceMonth = (m: InjWeekMonth, onceOf: OnceOf): Loose => ({
  ...m,
  doctors: m.doctors.map((doctor) => ({
    ...doctor,
    weeks: doctor.weeks.map((cell) => (cell === null ? null : withOnce(cell, onceOf))),
    total: withOnce(doctor.total, onceOf),
  })),
  total: withOnce(m.total, onceOf),
})
const onceBody = (onceOf: OnceOf = (cell) => cell.freshInj): Loose => {
  const b = oldBody()
  return { ...b, month: onceMonth(b.month, onceOf), previous: onceMonth(b.previous!, onceOf) }
}

// 장 안의 null 아닌 칸 모두
const cellsOf = (m: InjWeekMonth): InjCell[] => [
  m.total,
  ...m.doctors.flatMap((doctor) => [doctor.total, ...doctor.weeks.filter((cell): cell is InjCell => cell !== null)]),
]

// 한 자리 칸만 바꾼 몸. 주차 칸 = 첫 원장님의 첫 주차(불러온 주차)
const SPOTS = ['그 달 주차 칸', '그 달 원장님 합 칸', '그 달 병원 합 칸', '앞 달 주차 칸', '앞 달 원장님 합 칸', '앞 달 병원 합 칸'] as const
type Spot = (typeof SPOTS)[number]
function atSpot(body: Loose, spot: Spot, change: (cell: Loose) => Loose): Loose {
  const key = spot.startsWith('앞 달') ? 'previous' : 'month'
  const m = body[key] as { doctors: { weeks: (Loose | null)[]; total: Loose }[]; total: Loose }
  const [doctor, ...others] = m.doctors
  if (spot.endsWith('병원 합 칸')) return { ...body, [key]: { ...m, total: change(m.total) } }
  if (spot.endsWith('원장님 합 칸')) return { ...body, [key]: { ...m, doctors: [{ ...doctor!, total: change(doctor!.total) }, ...others] } }
  const [first, ...rest] = doctor!.weeks
  return { ...body, [key]: { ...m, doctors: [{ ...doctor!, weeks: [change(first!), ...rest] }, ...others] } }
}
const dropOnce = (cell: Loose): Loose => Object.fromEntries(Object.entries(cell).filter(([key]) => key !== 'once'))
const setOnce = (once: unknown) => (cell: Loose): Loose => ({ ...cell, once })

describe('AC-1903.4 validateInjWeekSave: 1회 신환(once)이 맞으면 받는다', () => {
  it('AC-1903.4: once가 없는 옛 저장본은 지금처럼 받고 결과 칸에도 once가 없다', () => {
    const body = oldBody()
    const out = validateInjWeekSave(body)
    expect(out).toEqual(body)
    for (const cell of [...cellsOf(out!.month), ...cellsOf(out!.previous!)]) expect(cell).not.toHaveProperty('once')
  })

  it('AC-1903.4: 모든 칸 once = 그 칸 freshInj(끝값)이면 받고 결과 칸에 그대로 둔다(새 객체)', () => {
    const body = onceBody()
    const out = validateInjWeekSave(body)
    expect(out).toEqual(body)
    expect(out).not.toBe(body)
    expect(out!.month.total).not.toBe((body.month as Loose).total)
    const cells = [...cellsOf(out!.month), ...cellsOf(out!.previous!)]
    expect(cells.length).toBeGreaterThan(6)
    for (const cell of cells) expect(cell).toHaveProperty('once', cell.freshInj)
  })

  it('AC-1903.4: 모든 칸 once = 0이어도 받는다', () => {
    const body = onceBody(() => 0)
    const out = validateInjWeekSave(body)
    expect(out).toEqual(body)
    for (const cell of [...cellsOf(out!.month), ...cellsOf(out!.previous!)]) expect(cell).toHaveProperty('once', 0)
  })

  it('AC-1903.4: 칸마다 다른 once(0~freshInj)여도 받는다', () => {
    const body = onceBody((cell) => Math.floor(cell.freshInj / 2))
    expect(validateInjWeekSave(body)).toEqual(body)
  })

  it('AC-1903.4: 불러오지 않은 주차의 null 칸은 다 있거나 다 없음에서 빼고 본다(집계 중인 달)', () => {
    const body = onceBody()
    const weeks = (body.month as { doctors: { weeks: unknown[] }[] }).doctors[0]!.weeks
    expect(weeks).toContain(null)
    expect(validateInjWeekSave(body)).toEqual(body)
  })

  it('AC-1903.4: 원장님 0줄인 장은 병원 합 칸 하나로 본다(있음·없음 둘 다 받음)', () => {
    const empty = { ...oldBody(), month: injMonth('2026-11', '2026-11-20', []), fates: [], fees: null }
    expect(validateInjWeekSave(empty)).toEqual(empty)
    const withOne = { ...empty, month: { ...empty.month, total: { ...empty.month.total, once: 0 } } }
    expect(validateInjWeekSave(withOne)).toEqual(withOne)
  })

  it('AC-1903.4: 그 달 장과 앞 달 장은 장마다 따로 본다(장 안에서 다 있거나 다 없으면 받음)', () => {
    const b = oldBody()
    const monthOnly = { ...b, month: onceMonth(b.month, (cell) => cell.freshInj) }
    expect(validateInjWeekSave(monthOnly)).toEqual(monthOnly)
    const previousOnly = { ...b, previous: onceMonth(b.previous!, () => 0) }
    expect(validateInjWeekSave(previousOnly)).toEqual(previousOnly)
  })

  it('AC-1903.4: once가 undefined인 칸은 없는 것과 같다(결과 칸에 열쇠가 없음)', () => {
    const body = oldBody()
    const out = validateInjWeekSave({ ...body, month: { ...body.month, total: { ...body.month.total, once: undefined } } })
    expect(out).toEqual(body)
    expect(out!.month.total).not.toHaveProperty('once')
  })
})

describe('AC-1903.4 validateInjWeekSave: 1회 신환(once)이 어긋나면 몸 전체가 null', () => {
  const bad: [string, (cell: Loose) => unknown][] = [
    ['음수 -1', () => -1],
    ['소수 0.5', () => 0.5],
    ["글자 '1'", () => '1'],
    ['null', () => null],
    ['참거짓 true', () => true],
    ['NaN', () => Number.NaN],
    ['Infinity', () => Number.POSITIVE_INFINITY],
    ['안전한 정수를 넘음', () => Number.MAX_SAFE_INTEGER + 1],
    ['freshInj + 1(초과)', (cell) => (cell.freshInj as number) + 1],
  ]
  const cases = SPOTS.flatMap((spot) => bad.map(([label, valueOf]) => [spot, label, valueOf] as const))

  it.each(cases)('AC-1903.4: %s의 once가 %s이면 null', (spot, _, valueOf) => {
    expect(validateInjWeekSave(onceBody())).not.toBeNull() // 고치기 전 몸은 통과한다
    const broken = atSpot(onceBody(), spot, (cell) => setOnce(valueOf(cell))(cell))
    expect(validateInjWeekSave(broken)).toBeNull()
  })

  it.each(SPOTS)('AC-1903.4: 다른 칸은 다 있는데 %s만 once가 없으면(섞임) null', (spot) => {
    expect(validateInjWeekSave(atSpot(onceBody(), spot, dropOnce))).toBeNull()
  })

  it.each(SPOTS)('AC-1903.4: 옛 저장본에서 %s에만 once가 있으면(섞임) null', (spot) => {
    const old = oldBody() as unknown as Loose
    expect(validateInjWeekSave(old)).not.toBeNull()
    expect(validateInjWeekSave(atSpot(old, spot, setOnce(0)))).toBeNull()
  })

  it('AC-1903.4: 다른 열쇠 규칙은 그대로다 — once가 있어도 모르는 열쇠·freshInj > fresh·열쇠 모자람은 null', () => {
    expect(validateInjWeekSave(atSpot(onceBody(), '그 달 주차 칸', (cell) => ({ ...cell, twice: 0 })))).toBeNull()
    expect(validateInjWeekSave(atSpot(onceBody(), '그 달 주차 칸', (cell) => ({ ...cell, Once: 0 })))).toBeNull()
    expect(validateInjWeekSave(atSpot(onceBody(), '그 달 병원 합 칸', (cell) => ({ ...cell, fresh: 0, freshInj: 1, once: 1 })))).toBeNull()
    expect(validateInjWeekSave(atSpot(onceBody(), '그 달 원장님 합 칸', (cell) => Object.fromEntries(Object.entries(cell).filter(([key]) => key !== 'days'))))).toBeNull()
  })
})
