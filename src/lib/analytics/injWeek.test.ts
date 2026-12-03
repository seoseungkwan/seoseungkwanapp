import { describe, expect, it } from 'vitest'
import type { RxGroupDef } from '@/types/analysis'
import type { InjCell, InjWeekMonth } from '@/types/injWeek'
import { injWeekMonth, injWeekMonths, type InjWeekInput } from './injWeek'

// 환자 번호·날짜·진료의 코드·이름·처방 코드·금액은 모두 지어낸 값이다. p = 메모리 환자 번호(차트번호 없으면 -1).
// 2026-11-01은 일요일이다 → 11월 주차: 1~7 · 8~14 · 15~21 · 22~28 · 29~30
const MONTH = '2026-11'
const FULL = { from: '2026-10-01', to: '2026-12-31' }
const DOCTORS = new Map<string, string | null>([
  ['DA', '가원장'],
  ['DB', '나원장'],
  ['DC', null],
])
const INJ: RxGroupDef = { id: 'g-inj', codes: ['inj1', 'INJ2'], out: ['XOUT'] }

// [환자, 날, 진료의(undefined = 접수 줄 없음), ...그날 처방]
type Seen = [number, string, string | null | undefined, ...string[]]
function clinic(seen: Seen[]): Pick<InjWeekInput, 'visits' | 'rows'> {
  const visits: InjWeekInput['visits'][number][] = []
  const rows: InjWeekInput['rows'][number][] = []
  for (const [p, d, doc, ...codes] of seen) {
    if (doc !== undefined) visits.push({ p, d, doc })
    rows.push(...codes.map((rxCode) => ({ patient: p, date: d, rxCode })))
  }
  return { visits, rows }
}

const fresh = (patient: number, date: string, firstVisit = true) => ({ patient, date, firstVisit })
const paid = (d: string, doc: string, amount: number) => ({ d, doc, amount })

function input(over: Partial<InjWeekInput>): InjWeekInput {
  return { range: FULL, month: MONTH, rows: [], visits: [], days: [], doctors: DOCTORS, doctorDays: [], group: INJ, ...over }
}

// once = 1회 신환(treat-week AC-1903.1). injWeekMonth는 칸마다 늘 once를 싣는다
const cell = (over: Partial<InjCell> = {}): InjCell => ({ days: 0, fresh: 0, freshInj: 0, again: 0, againInj: 0, amount: 0, once: 0, ...over })

function rowOf(view: InjWeekMonth, name: string) {
  const row = view.doctors.find((doctor) => doctor.name === name)
  if (row === undefined) throw new Error(`${name} 줄이 없어요`)
  return row
}

describe('AC-8401.2 원장님 칸의 신환·재진·주사·진료일수', () => {
  it('AC-8401.2: 신환·재진은 환자·날 수(하루 여러 접수도 1), 주사는 묶음이 맞은 수(빼는 처방 그대로), 진료일수는 환자·날이 있는 날 수', () => {
    const view = injWeekMonth(
      input({
        ...clinic([
          [7301, '2026-11-03', 'DA', 'INJ1'],
          [7301, '2026-11-03', 'DA'], // 같은 날 두 번째 접수 → 그래도 1
          [7302, '2026-11-03', 'DA', 'MAN1'], // 재진, 주사 아님
          [7303, '2026-11-04', 'DA', 'inj2', 'MAN1'], // 재진 주사(대소문자 무시)
          [7304, '2026-11-10', 'DB'], // 신환, 처방 없음
          [7305, '2026-11-10', 'DB', 'INJ1', 'XOUT'], // 빼는 처방을 받아 주사 아님
          [7306, '2026-11-10', 'DA', 'INJ1'],
          [7307, '2026-11-12', 'DB', 'INJ2'],
          [-1, '2026-11-05', 'DB', 'INJ1'], // 차트번호 없는 줄은 어디에도 안 쓴다
        ]),
        days: [
          fresh(7301, '2026-11-03'),
          fresh(7301, '2026-11-03'), // 같은 날 접수 날 줄이 둘이어도 신환 1
          fresh(7302, '2026-11-03', false),
          fresh(7304, '2026-11-10'),
          fresh(7307, '2026-11-12'),
          fresh(-1, '2026-11-05'),
        ],
      }),
    )
    expect(view.doctors.map((row) => row.name)).toEqual(['가원장', '나원장'])
    const da = rowOf(view, '가원장')
    // 신환 주사 7301(11/3)·7307(11/12)은 그 달 안에 다시 주사를 받지 않아 1회 신환이다(once 1)
    expect(da.total).toEqual(cell({ days: 3, fresh: 1, freshInj: 1, again: 3, againInj: 2, once: 1 }))
    expect(da.weeks).toEqual([
      cell({ days: 2, fresh: 1, freshInj: 1, again: 2, againInj: 1, once: 1 }),
      cell({ days: 1, again: 1, againInj: 1 }),
      cell(),
      cell(),
      cell(),
    ])
    const db = rowOf(view, '나원장')
    expect(db.total).toEqual(cell({ days: 2, fresh: 2, freshInj: 1, again: 1, once: 1 }))
    expect(db.weeks).toEqual([cell(), cell({ days: 2, fresh: 2, freshInj: 1, again: 1, once: 1 }), cell(), cell(), cell()])
    // 병원 진료일수는 어느 원장님이든 환자·날이 있는 날(3 + 2가 아니라 11/3·4·10·12 넷), 나머지는 원장님 칸의 합
    expect(view.total).toEqual(cell({ days: 4, fresh: 3, freshInj: 2, again: 4, againInj: 2, once: 2 }))
  })

  it('AC-8401.2: 원장님은 그날 접수 줄의 null 아닌 가장 작은 진료의 코드, 접수 줄이 없거나 진료의가 없으면 진료의 미지정', () => {
    const view = injWeekMonth(
      input({
        ...clinic([
          [7311, '2026-11-16', 'DB'],
          [7311, '2026-11-16', 'DA', 'INJ1'], // 같은 날 DB·DA → DA
          [7312, '2026-11-17', undefined, 'INJ1'], // 진료 줄만 → 미지정
          [7313, '2026-11-17', null], // 진료의 없음 → 미지정
          [7314, '2026-11-18', null],
          [7314, '2026-11-18', 'DB'], // null은 건너뛰고 DB
        ]),
      }),
    )
    expect(rowOf(view, '가원장').total).toEqual(cell({ days: 1, again: 1, againInj: 1 }))
    expect(rowOf(view, '진료의 미지정').total).toEqual(cell({ days: 1, again: 2, againInj: 1 }))
    expect(rowOf(view, '나원장').total).toEqual(cell({ days: 1, again: 1 }))
    expect(view.total).toEqual(cell({ days: 3, again: 4, againInj: 2 }))
  })
})

describe('AC-8401.3 진료비는 수납한 날·수납 진료의', () => {
  it('AC-8401.3: 칸 날짜 안 수납 진료의 금액의 합(환불 음수 포함), 진료비만 있는 진료의도 줄이 되고 진료일수·신환·재진은 0', () => {
    const view = injWeekMonth(
      input({
        ...clinic([
          [7321, '2026-11-03', 'DA', 'INJ1'],
          [7322, '2026-11-10', 'DB'],
        ]),
        doctorDays: [
          paid('2026-11-03', 'DA', 10000),
          paid('2026-11-03', 'DA', 5000),
          paid('2026-11-04', 'DB', 20000), // 나원장 환자가 없던 날이어도 수납 진료의로
          paid('2026-11-30', 'DB', -3000), // 환불
          paid('2026-11-12', 'DC', 7000), // 진료비만 있는 진료의(이름표 없음 → 코드)
          paid('2026-10-31', 'DA', 99999), // 달 밖
          paid('2026-12-01', 'DA', 88888),
        ],
      }),
    )
    expect(view.doctors.map((row) => row.name)).toEqual(['가원장', '나원장', 'DC'])
    expect(rowOf(view, '가원장').total).toEqual(cell({ days: 1, again: 1, againInj: 1, amount: 15000 }))
    expect(rowOf(view, '가원장').weeks.map((week) => week?.amount)).toEqual([15000, 0, 0, 0, 0])
    expect(rowOf(view, '나원장').total).toEqual(cell({ days: 1, again: 1, amount: 17000 }))
    expect(rowOf(view, '나원장').weeks.map((week) => week?.amount)).toEqual([20000, 0, 0, 0, -3000])
    const dc = rowOf(view, 'DC')
    expect(dc.total).toEqual(cell({ amount: 7000 }))
    expect(dc.weeks).toEqual([cell(), cell({ amount: 7000 }), cell(), cell(), cell()])
    // 진료비만 있는 날(11/4·12·30)은 병원 진료일수에 들지 않는다
    expect(view.total).toEqual(cell({ days: 2, again: 2, againInj: 1, amount: 39000 }))
  })
})

describe('AC-8401.4 주차는 그 달 안 일~토, 불러온 범위 밖 주차는 비움', () => {
  it('AC-8401.4: 다 불러온 11월은 1~7·8~14·15~21·22~28·29~30 다섯 주차, 불러온 첫·끝 날과 말일', () => {
    const view = injWeekMonth(input({ ...clinic([[7331, '2026-11-02', 'DA']]) }))
    expect(view.month).toBe('2026-11')
    expect(view.weeks).toEqual([
      { from: '2026-11-01', to: '2026-11-07', loaded: true },
      { from: '2026-11-08', to: '2026-11-14', loaded: true },
      { from: '2026-11-15', to: '2026-11-21', loaded: true },
      { from: '2026-11-22', to: '2026-11-28', loaded: true },
      { from: '2026-11-29', to: '2026-11-30', loaded: true },
    ])
    expect([view.from, view.to, view.last]).toEqual(['2026-11-01', '2026-11-30', '2026-11-30'])
  })

  it('AC-8401.4: 금요일에 시작하는 달은 여섯 주차(마지막은 하루), 일요일에 시작해 토요일에 끝나는 달은 네 주차', () => {
    const january = injWeekMonth(input({ month: '2027-01', range: { from: '2026-12-01', to: '2027-03-31' } }))
    expect(january.weeks.map(({ from, to }) => [from, to])).toEqual([
      ['2027-01-01', '2027-01-02'],
      ['2027-01-03', '2027-01-09'],
      ['2027-01-10', '2027-01-16'],
      ['2027-01-17', '2027-01-23'],
      ['2027-01-24', '2027-01-30'],
      ['2027-01-31', '2027-01-31'],
    ])
    expect(january.last).toBe('2027-01-31')
    const february = injWeekMonth(input({ month: '2026-02', range: { from: '2026-01-01', to: '2026-03-31' } }))
    expect(february.weeks.map(({ from, to }) => [from, to])).toEqual([
      ['2026-02-01', '2026-02-07'],
      ['2026-02-08', '2026-02-14'],
      ['2026-02-15', '2026-02-21'],
      ['2026-02-22', '2026-02-28'],
    ])
    expect(february.last).toBe('2026-02-28')
  })

  it('AC-8401.4: 불러온 범위와 겹치지 않는 주차는 loaded false · 칸 null, 일부만 겹친 주차는 겹친 날만 센다', () => {
    const view = injWeekMonth(
      input({
        range: { from: '2026-11-10', to: '2026-11-24' },
        ...clinic([
          [7341, '2026-11-03', 'DA', 'INJ1'], // 1주차(불러오지 않음)
          [7342, '2026-11-08', 'DA', 'INJ1'], // 2주차지만 범위 앞
          [7343, '2026-11-12', 'DA', 'INJ1'],
          [7344, '2026-11-24', 'DA'],
          [7345, '2026-11-25', 'DA'], // 4주차지만 범위 뒤
          [7346, '2026-11-29', 'DA', 'INJ2'], // 5주차(불러오지 않음)
        ]),
        days: [fresh(7342, '2026-11-08'), fresh(7344, '2026-11-24')],
        doctorDays: [paid('2026-11-09', 'DA', 1000), paid('2026-11-11', 'DA', 2000), paid('2026-11-29', 'DA', 500)],
      }),
    )
    expect(view.weeks.map((week) => week.loaded)).toEqual([false, true, true, true, false])
    expect([view.from, view.to, view.last]).toEqual(['2026-11-10', '2026-11-24', '2026-11-30'])
    const da = rowOf(view, '가원장')
    expect(da.weeks).toEqual([
      null,
      cell({ days: 1, again: 1, againInj: 1, amount: 2000 }),
      cell(),
      cell({ days: 1, fresh: 1 }),
      null,
    ])
    expect(da.total).toEqual(cell({ days: 2, fresh: 1, again: 1, againInj: 1, amount: 2000 }))
    expect(view.total).toEqual(da.total)
  })

  it('AC-8401.4: 말일까지 불러오지 않은 달은 끝 날이 불러온 끝 날이고 그 뒤 주차는 loaded false', () => {
    const view = injWeekMonth(
      input({ range: { from: '2026-10-01', to: '2026-11-18' }, ...clinic([[7351, '2026-11-16', 'DB']]) }),
    )
    expect(view.weeks.map((week) => week.loaded)).toEqual([true, true, true, false, false])
    expect([view.from, view.to, view.last]).toEqual(['2026-11-01', '2026-11-18', '2026-11-30'])
    expect(rowOf(view, '나원장').weeks).toEqual([cell(), cell(), cell({ days: 1, again: 1 }), null, null])
  })
})

describe('AC-8401.5 원장님 차례와 답 모양', () => {
  it('AC-8401.5: 그 달 환자·날 수 많은 차례, 같으면 이름 차례(진료비만 있는 진료의는 0건)', () => {
    const doctors = new Map<string, string | null>([...DOCTORS, ['DD', '다원장']])
    const view = injWeekMonth(
      input({
        doctors,
        ...clinic([
          [7361, '2026-11-02', 'DB'],
          [7362, '2026-11-02', 'DB'],
          [7363, '2026-11-03', 'DB'],
          [7364, '2026-11-02', null],
          [7365, '2026-11-03', null],
          [7366, '2026-11-04', 'DA'],
          [7367, '2026-11-05', 'DA'],
          [7368, '2026-10-30', 'DA'], // 달 밖이라 차례에 안 든다
          [7369, '2026-10-30', 'DA'],
        ]),
        doctorDays: [paid('2026-11-06', 'DD', 300), paid('2026-11-06', 'DC', 100), paid('2026-11-06', 'DB', 900000)],
      }),
    )
    expect(view.doctors.map((row) => row.name)).toEqual(['나원장', '가원장', '진료의 미지정', 'DC', '다원장'])
  })

  it('AC-8401.5: 답에는 원장님 이름(이름표 없을 때만 코드)과 날짜 칸·숫자만 있다(환자 번호·처방 코드·묶음 열쇠·이름 있는 진료의 코드 없음)', () => {
    const view = injWeekMonth(
      input({
        ...clinic([
          [7371, '2026-11-02', 'DA', 'INJ1'],
          [7372, '2026-11-09', 'DC', 'INJ2'],
        ]),
        days: [fresh(7371, '2026-11-02')],
        doctorDays: [paid('2026-11-02', 'DA', 1234), paid('2026-11-09', 'DZ', 4321)], // DZ는 이름표에 없음 → 코드
      }),
    )
    expect(Object.keys(view).sort()).toEqual(['doctors', 'from', 'last', 'month', 'to', 'total', 'weeks'])
    for (const row of view.doctors) expect(Object.keys(row).sort()).toEqual(['name', 'total', 'weeks'])
    expect(view.doctors.map((row) => row.name).sort()).toEqual(['DC', 'DZ', '가원장'])
    const text = JSON.stringify(view)
    for (const secret of ['7371', '7372', 'INJ', 'g-inj', '"DA"']) expect(text).not.toContain(secret)
  })
})

// ── 1회 신환(treat-week REQ-1903): 신환 치료 환자·날 가운데 그날 다음 날부터 그 달 안 불러온 날까지 그 묶음을 다시 받지 않은 것 ──
// 주차·원장님은 신환 치료 날의 것이다. 다시 받은 날의 원장님은 보지 않는다
const freshAndOnce = (cells: readonly (InjCell | null)[]) => cells.map((c) => (c === null ? null : [c.freshInj, c.once]))

// 모든 칸(주차 칸·원장님 합·병원 합)
const allCells = (view: InjWeekMonth): InjCell[] => [
  ...view.doctors.flatMap((row) => [...row.weeks.filter((c): c is InjCell => c !== null), row.total]),
  view.total,
]

// 1회 신환을 가르는 여러 경우(11월, 다 불러옴)
const ONCE_CASES: Seen[] = [
  [7401, '2026-11-03', 'DA', 'INJ1'], // 신환 주사 → 11/17 다시 주사(나원장) → 1회 아님
  [7401, '2026-11-17', 'DB', 'INJ2'],
  [7402, '2026-11-04', 'DA', 'INJ1'], // 신환 주사 → 11/20 다른 처방으로만 옴 → 1회
  [7402, '2026-11-20', 'DA', 'MAN1'],
  [7403, '2026-11-05', 'DB', 'INJ1'], // 신환 주사 → 11/25 빼는 처방과 함께라 묶음 아님 → 1회
  [7403, '2026-11-25', 'DB', 'INJ1', 'XOUT'],
  [7404, '2026-11-10', 'DB', 'INJ2'], // 신환 주사 → 다음 달 12/2에 다시 주사 → 그 달 안에는 없으니 1회
  [7404, '2026-12-02', 'DB', 'INJ1'],
  [7405, '2026-11-11', 'DA', 'MAN1'], // 신환인데 주사 안 함 → 신환 치료 아님(11/18 주사는 재진 주사)
  [7405, '2026-11-18', 'DA', 'INJ1'],
  [7406, '2026-11-12', 'DA', 'INJ1'], // 같은 날 두 번 받아도 하루 → 1회
  [7406, '2026-11-12', 'DA', 'INJ2'],
  [7407, '2026-10-28', 'DA', 'INJ1'], // 앞 달 주사는 보지 않는다 → 11/13 신환 주사는 1회
  [7407, '2026-11-13', 'DA', 'INJ1'],
]
const ONCE_FRESH = [
  fresh(7401, '2026-11-03'),
  fresh(7402, '2026-11-04'),
  fresh(7403, '2026-11-05'),
  fresh(7404, '2026-11-10'),
  fresh(7405, '2026-11-11'),
  fresh(7406, '2026-11-12'),
  fresh(7407, '2026-11-13'),
]

describe('AC-1903.1 칸마다 once = 그 칸 신환 치료 가운데 1회 신환 수', () => {
  it('AC-1903.1: 그 달 안 다음 날에 그 묶음을 다시 받으면 1회 아님, 다른 처방·빼는 처방·다음 달·앞 달 주사는 상관없다', () => {
    const view = injWeekMonth(input({ ...clinic(ONCE_CASES), days: ONCE_FRESH }))
    const da = rowOf(view, '가원장')
    const db = rowOf(view, '나원장')
    // 가원장: 1주차 7401(다시 받음)·7402(1회), 2주차 7406·7407(1회). 3주차는 재진뿐
    expect(freshAndOnce(da.weeks)).toEqual([[2, 1], [2, 2], [0, 0], [0, 0], [0, 0]])
    expect([da.total.freshInj, da.total.once]).toEqual([4, 3])
    // 나원장: 1주차 7403·2주차 7404 모두 1회. 7401이 다시 받은 11/17(3주차, 나원장)은 once에 들지 않는다
    expect(freshAndOnce(db.weeks)).toEqual([[1, 1], [1, 1], [0, 0], [0, 0], [0, 0]])
    expect(db.weeks[2]).toEqual(cell({ days: 1, again: 1, againInj: 1 }))
    expect([db.total.freshInj, db.total.once]).toEqual([2, 2])
    expect([view.total.freshInj, view.total.once]).toEqual([6, 5])
  })

  it('AC-1903.1: 고른 묶음으로 가른다 — 다른 묶음(INJ2만)으로 세면 INJ1 다시 받음은 상관없다', () => {
    const only2: RxGroupDef = { id: 'g-two', codes: ['INJ2'] }
    const view = injWeekMonth(
      input({
        group: only2,
        ...clinic([
          [7431, '2026-11-02', 'DA', 'INJ2'], // 신환 INJ2 → 11/9 INJ1만 → INJ2 묶음으로는 1회
          [7431, '2026-11-09', 'DA', 'INJ1'],
          [7432, '2026-11-03', 'DA', 'INJ2'], // 신환 INJ2 → 11/24 INJ2 다시 → 1회 아님
          [7432, '2026-11-24', 'DB', 'INJ2'],
        ]),
        days: [fresh(7431, '2026-11-02'), fresh(7432, '2026-11-03')],
      }),
    )
    expect(rowOf(view, '가원장').total).toEqual(cell({ days: 3, fresh: 2, freshInj: 2, again: 1, once: 1 }))
    expect(rowOf(view, '나원장').total).toEqual(cell({ days: 1, again: 1, againInj: 1 }))
    expect(view.total.once).toBe(1)
  })
})

describe('AC-1903.2 집계 중인 달은 불러온 날까지만 본다', () => {
  const CASES: Seen[] = [
    [7411, '2026-11-03', 'DA', 'INJ1'], // 11/10 다시 받음(불러온 범위 안) → 1회 아님
    [7411, '2026-11-10', 'DA', 'INJ1'],
    [7412, '2026-11-05', 'DA', 'INJ1'], // 11/20 다시 받음(불러온 끝 11/18 뒤) → 아직 모름 → 1회로 센다
    [7412, '2026-11-20', 'DA', 'INJ1'],
    [7413, '2026-11-16', 'DB', 'INJ2'], // 불러온 끝 날 11/18에 다시 받음 → 1회 아님
    [7413, '2026-11-18', 'DB', 'INJ2'],
  ]
  const DAYS = [fresh(7411, '2026-11-03'), fresh(7412, '2026-11-05'), fresh(7413, '2026-11-16')]

  it('AC-1903.2: 11/18까지 불러온 11월 — 불러온 끝 날 뒤 다시 받음은 보지 않고, 끝 날까지의 다시 받음은 본다', () => {
    const view = injWeekMonth(input({ range: { from: '2026-10-01', to: '2026-11-18' }, ...clinic(CASES), days: DAYS }))
    expect([view.to, view.last]).toEqual(['2026-11-18', '2026-11-30'])
    expect(freshAndOnce(rowOf(view, '가원장').weeks)).toEqual([[2, 1], [0, 0], [0, 0], null, null])
    expect(freshAndOnce(rowOf(view, '나원장').weeks)).toEqual([[0, 0], [0, 0], [1, 0], null, null])
    expect([view.total.freshInj, view.total.once]).toEqual([3, 1])
  })

  it('AC-1903.2: 같은 자료를 말일까지 불러오면 11/20 다시 받음도 보여 1회 신환이 없다(말일 뒤에 굳음)', () => {
    const view = injWeekMonth(input({ ...clinic(CASES), days: DAYS }))
    expect([rowOf(view, '가원장').total.once, rowOf(view, '나원장').total.once, view.total.once]).toEqual([0, 0, 0])
    expect(view.total.freshInj).toBe(3)
  })
})

describe('AC-1903.3 0 ≤ once ≤ freshInj · 병원 합 = 원장님 합의 합 · 신환 날마다 따로', () => {
  it('AC-1903.3: 같은 환자가 그 달 신환 치료 날이 둘이면 날마다 따로 센다 — 앞 날은 뒤 날에 다시 받아 1회 아님, 뒤 날은 1회', () => {
    const view = injWeekMonth(
      input({
        ...clinic([
          [7421, '2026-11-03', 'DA', 'INJ1'],
          [7421, '2026-11-17', 'DB', 'INJ1'],
        ]),
        days: [fresh(7421, '2026-11-03'), fresh(7421, '2026-11-17')],
      }),
    )
    expect(freshAndOnce(rowOf(view, '가원장').weeks)).toEqual([[1, 0], [0, 0], [0, 0], [0, 0], [0, 0]])
    expect(freshAndOnce(rowOf(view, '나원장').weeks)).toEqual([[0, 0], [0, 0], [1, 1], [0, 0], [0, 0]])
    expect([view.total.freshInj, view.total.once]).toEqual([2, 1])
  })

  it('AC-1903.3: 모든 칸에서 once는 0 이상 freshInj 이하 정수이고, 원장님 합 = 주차 칸의 합, 병원 합 = 원장님 합의 합(진료비만 있는 진료의는 0)', () => {
    for (const range of [FULL, { from: '2026-11-04', to: '2026-11-19' }]) {
      const view = injWeekMonth(
        input({
          range,
          ...clinic(ONCE_CASES),
          days: ONCE_FRESH,
          doctorDays: [paid('2026-11-06', 'DC', 700)],
        }),
      )
      for (const c of allCells(view)) {
        expect(Number.isSafeInteger(c.once)).toBe(true)
        expect(c.once).toBeGreaterThanOrEqual(0)
        expect(c.once).toBeLessThanOrEqual(c.freshInj)
      }
      for (const row of view.doctors) {
        expect(row.total.once).toBe(row.weeks.reduce((sum, c) => sum + (c?.once ?? 0), 0))
      }
      expect(view.total.once).toBe(view.doctors.reduce((sum, row) => sum + row.total.once!, 0))
      expect(rowOf(view, 'DC').total).toEqual(cell({ amount: 700 }))
    }
  })
})

describe('AC-8401.7 고를 수 있는 달과 기본 달', () => {
  it('AC-8401.7: 1일이 불러온 범위 안인 달만(끝 쪽은 덜 불러와도 됨), 기본 달은 범위 안에 다 든 마지막 달', () => {
    expect(injWeekMonths({ from: '2026-09-15', to: '2026-12-10' })).toEqual({
      available: ['2026-10', '2026-11', '2026-12'],
      fallback: '2026-11',
    })
    expect(injWeekMonths({ from: '2026-09-01', to: '2026-09-30' })).toEqual({ available: ['2026-09'], fallback: '2026-09' })
    expect(injWeekMonths({ from: '2026-12-01', to: '2027-02-28' })).toEqual({
      available: ['2026-12', '2027-01', '2027-02'],
      fallback: '2027-02',
    })
  })

  it('AC-8401.7: 다 든 달이 없으면 기본 달은 고를 수 있는 마지막 달, 1일부터 든 달이 없으면 빈 목록과 null', () => {
    expect(injWeekMonths({ from: '2026-11-01', to: '2026-11-20' })).toEqual({ available: ['2026-11'], fallback: '2026-11' })
    expect(injWeekMonths({ from: '2026-10-20', to: '2026-12-05' })).toEqual({ available: ['2026-11', '2026-12'], fallback: '2026-11' })
    expect(injWeekMonths({ from: '2026-11-01', to: '2026-11-01' })).toEqual({ available: ['2026-11'], fallback: '2026-11' })
    expect(injWeekMonths({ from: '2026-11-02', to: '2026-11-29' })).toEqual({ available: [], fallback: null })
  })
})
