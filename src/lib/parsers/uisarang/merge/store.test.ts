import { describe, expect, it } from 'vitest'
import type { DateRange } from '@/types/dates'
import type { RevenueDayRow } from '@/types/revenue'
import type { CodeRow, FileKey, HapbonParts, PaidRow, PersonRow, RxlogRow, UisMergeNotice, UisMergeRead } from '@/types/uisMerge'
import type { UisRxPayload, UisSpan, UisVisitDay } from '@/types/uisarang'
import { writeHapbon } from '../hapbon/write'
import { settleMergeBatch, type UisMergeFileIn } from './batch'
import { emptyUisStore, type UisChanged, type UisStore } from './store'
import { toStatsRows } from './toStatsRows'

// 창 메모리(UisStore, specs/uis-merge design.md §3-1 · §3-3 · §3-5, TASK-6). 읽은 줄은 손으로 만들고 같은 번 정리(batch)를 거쳐 넣는다

const N = (d: number) => `2026-11-${String(d).padStart(2, '0')}`
const NOV = Array.from({ length: 30 }, (_, i) => N(i + 1))
const span = (from: string, to = from): DateRange => ({ from, to })
const day = (d: string): UisSpan => ({ from: d, to: d, unit: 'day' })
const WEEK: UisSpan = { from: N(2), to: N(8), unit: 'week' }
const NOVEMBER: UisSpan = { from: N(1), to: N(30), unit: 'month' }
const MADE_OLD = '2026-12-01 09:00'
const MADE_NEW = '2026-12-03 10:00'

const rx = (chart: string, d: string, code: string, more: Partial<RxlogRow> = {}): RxlogRow => ({
  chart,
  day: d,
  code,
  name: null,
  doctor: '원장 A',
  first: false,
  room: null,
  patient: null,
  ...more,
})
const pay = (chart: string, d: string, total: number): PaidRow => ({
  chart,
  day: d,
  insurance: '건강보험',
  total,
  covered: total,
  insurer: null,
  copay: null,
  noncovered: 0,
  paid: total,
  cash: 0,
  card: total,
  cashReceipt: 0,
})
const who = (chart: string, more: Partial<PersonRow> = {}): PersonRow => ({
  chart,
  day: null,
  birth: '1980-05-01',
  sex: 'F',
  area: '경기도 수원시 팔달구 인계동',
  insurance: '건강보험',
  room: '1진료실',
  isNew: false,
  ...more,
})
const v = (d: string, patients: number, newPatients = 0): UisVisitDay => ({ day: d, patients, newPatients })
const revenue = (date: string, total = 1000): RevenueDayRow => ({
  date,
  visits: 3,
  newPatients: null,
  returnVisits: null,
  total,
  insurer: total,
  noncovered: 0,
  copay: 0,
  otherTotal: 0,
  cash: 0,
  card: total,
  transfer: 0,
  receivableIn: 0,
  unconfirmed: false,
  splitUnconfirmed: false,
})
const payload = (qty: number): UisRxPayload => ({ v: 1, rows: [{ code: 'MT30', name: '도수치료 30분', qty, amount: qty * 1000 }], total: qty * 1000 })
const code = (c: string, name = `${c} 처방`): CodeRow => ({ code: c, claimCode: null, name, type: null, price: null, payKind: null })

const read = (r: UisMergeRead): UisMergeFileIn => ({ status: 'read', read: r })
const rxlog = (covered: DateRange, rows: RxlogRow[]) => read({ kind: 'rxlog', covered, rows })
const paid = (covered: DateRange, rows: PaidRow[]) => read({ kind: 'paid', covered, rows })
const dayppl = (s: DateRange, rows: PersonRow[]) => read({ kind: 'dayppl', span: s, rows })
const daysum = (s: UisSpan, days: UisVisitDay[]) => read({ kind: 'daysum', span: s, days })
const rxqty = (s: UisSpan, p: UisRxPayload) => read({ kind: 'rxqty', span: s, payload: p })
const paysum = (row: RevenueDayRow) => read({ kind: 'paysum', span: day(row.date), row })
const codes = (rows: CodeRow[]) => read({ kind: 'codes', rows })
const NO_PARTS: HapbonParts = {
  covered: { rxlog: [], paid: [], daysum: [], paysum: [] },
  rxlog: [],
  paid: [],
  daysum: [],
  paysum: [],
  dayppl: [],
  rxqty: [],
  codes: [],
}
const hapbon = (made: string, covered: DateRange, parts: Partial<HapbonParts>, cover: Partial<HapbonParts['covered']> = {}) =>
  read({ kind: 'hapbon', made, covered, parts: { ...NO_PARTS, ...parts, covered: { ...NO_PARTS.covered, ...cover } } })

const put = (store: UisStore, files: UisMergeFileIn[]): UisStore => store.add(settleMergeBatch(files).drop)
const NOTHING: UisChanged = { days: { rxlog: [], paid: [], daysum: [], paysum: [] }, dayppl: [], rxqty: [], age: [], codes: false }
const EMPTY = emptyUisStore()

describe('AC-11107.1 같은 숫자를 다시 넣기', () => {
  it('AC-11107.1: 같은 종류·같은 날을 같은 숫자로 다시 넣으면(원본 · 합본 모두) 그대로 두고 알림 · 바뀐 것이 없다', () => {
    const s1 = put(EMPTY, [rxlog(span(N(2), N(3)), [rx('100', N(2), 'MT30'), rx('101', N(3), 'PT01')])])
    expect(s1.notices).toStrictEqual([])
    expect(s1.changed.days.rxlog).toStrictEqual([
      { day: N(2), files: [0] },
      { day: N(3), files: [0] },
    ])
    const s2 = put(s1, [rxlog(span(N(2), N(3)), [rx('101', N(3), 'PT01'), rx('100', N(2), 'MT30')])])
    expect(s2.notices).toStrictEqual([])
    expect(s2.changed).toStrictEqual(NOTHING)
    expect(s2.snapshot().days).toStrictEqual(s1.snapshot().days)

    const again = hapbon(MADE_NEW, span(N(2), N(3)), { rxlog: [rx('100', N(2), 'MT30', { first: null }), rx('101', N(3), 'PT01')] }, { rxlog: [span(N(2), N(3))] })
    const s3 = put(s2, [again])
    expect(s3.notices).toStrictEqual([])
    expect(s3.changed).toStrictEqual(NOTHING)
    expect(s3.snapshot().days).toStrictEqual(s1.snapshot().days)
  })

  it('AC-11107.1: 숫자가 아닌 칸(수진자명)만 다른 원본이 나중에 오면 알림 · 바뀐 것 없이 그 줄을 쓴다', () => {
    const s1 = put(EMPTY, [hapbon(MADE_OLD, span(N(2)), { rxlog: [rx('100', N(2), 'MT30')] }, { rxlog: [span(N(2))] })])
    const named = rx('100', N(2), 'MT30', { patient: '김가짜' })
    const s2 = put(s1, [rxlog(span(N(2)), [named])])
    expect(s2.notices).toStrictEqual([])
    expect(s2.changed).toStrictEqual(NOTHING)
    expect(s2.snapshot().days.rxlog[N(2)]).toStrictEqual([named])
  })
})

describe('AC-11107.2 앞 번과 숫자가 다를 때 이기는 쪽', () => {
  const LOOSE_D2 = rxlog(span(N(2)), [rx('100', N(2), 'MT30')])
  const HAP_D2_D3 = hapbon(MADE_NEW, span(N(2), N(3)), { rxlog: [rx('100', N(2), 'PT01'), rx('101', N(3), 'PT01')] }, { rxlog: [span(N(2), N(3))] })
  const DAYS = { [N(2)]: [rx('100', N(2), 'MT30')], [N(3)]: [rx('101', N(3), 'PT01')] }

  it('AC-11107.2 (1): 원본 엑셀이 합본보다 이긴다 — 넣은 차례와 상관없이, 이번 번 파일에 E-UIS-REPLACED 한 번', () => {
    const looseFirst = put(put(EMPTY, [LOOSE_D2]), [HAP_D2_D3])
    expect(looseFirst.snapshot().days.rxlog).toStrictEqual(DAYS)
    expect(looseFirst.notices).toStrictEqual([{ file: 0, kind: 'rxlog', days: [N(2)] }]) // 진 합본 쪽에도 알림
    expect(looseFirst.changed.days.rxlog).toStrictEqual([{ day: N(3), files: [0] }])

    const hapbonFirst = put(put(EMPTY, [HAP_D2_D3]), [LOOSE_D2])
    expect(hapbonFirst.snapshot().days.rxlog).toStrictEqual(DAYS)
    expect(hapbonFirst.notices).toStrictEqual([{ file: 0, kind: 'rxlog', days: [N(2)] }])
    expect(hapbonFirst.changed.days.rxlog).toStrictEqual([{ day: N(2), files: [0] }])
  })

  it('AC-11107.2 (2): 원본끼리는 나중 번이 이기고 진 쪽 그 날 줄은 모두 이긴 쪽 그 날 줄로 바뀐다 — 번이 다르면 차례가 결과를 바꾼다(AC-11107.4)', () => {
    const first = paid(span(N(2)), [pay('101', N(2), 3000), pay('100', N(2), 5000)])
    const later = paid(span(N(2), N(3)), [pay('100', N(2), 7000), pay('102', N(3), 1000)])
    const s = put(put(EMPTY, [first]), [later])
    expect(s.snapshot().days.paid).toStrictEqual({ [N(2)]: [pay('100', N(2), 7000)], [N(3)]: [pay('102', N(3), 1000)] })
    expect(s.notices).toStrictEqual([{ file: 0, kind: 'paid', days: [N(2)] }])
    expect(s.changed.days.paid).toStrictEqual([
      { day: N(2), files: [0] },
      { day: N(3), files: [0] },
    ])

    const swapped = put(put(EMPTY, [later]), [first])
    expect(swapped.snapshot().days.paid).toStrictEqual({ [N(2)]: [pay('100', N(2), 5000), pay('101', N(2), 3000)], [N(3)]: [pay('102', N(3), 1000)] })
    expect(swapped.notices).toStrictEqual([{ file: 0, kind: 'paid', days: [N(2)] }])
  })

  it('AC-11107.2 (3): 합본끼리는 만든 때가 늦은 것, 같으면 나중 번이 이긴다', () => {
    const at = (made: string, total: number) => hapbon(made, span(N(2)), { paysum: [revenue(N(2), total)] }, { paysum: [span(N(2))] })
    const newerFirst = put(put(EMPTY, [at(MADE_NEW, 2000)]), [at(MADE_OLD, 1000)])
    expect(newerFirst.snapshot().days.paysum[N(2)]).toStrictEqual([revenue(N(2), 2000)])
    expect(newerFirst.notices).toStrictEqual([{ file: 0, kind: 'paysum', days: [N(2)] }])
    expect(newerFirst.changed).toStrictEqual(NOTHING)

    const olderFirst = put(put(EMPTY, [at(MADE_OLD, 1000)]), [at(MADE_NEW, 2000)])
    expect(olderFirst.snapshot().days.paysum[N(2)]).toStrictEqual([revenue(N(2), 2000)])
    expect(olderFirst.changed.days.paysum).toStrictEqual([{ day: N(2), files: [0] }])

    const sameMade = put(put(EMPTY, [at(MADE_OLD, 1000)]), [at(MADE_OLD, 3000)])
    expect(sameMade.snapshot().days.paysum[N(2)]).toStrictEqual([revenue(N(2), 3000)])
    expect(sameMade.notices).toStrictEqual([{ file: 0, kind: 'paysum', days: [N(2)] }])
  })

  it('AC-11107.2: add는 새 store를 돌려주고 앞 store(줄 · 덮은 날 · 바뀐 것 · 알림 · 번)는 그대로다', () => {
    const s1 = put(EMPTY, [paid(span(N(2)), [pay('100', N(2), 5000)]), dayppl(span(N(1), N(30)), [who('100', { isNew: true })])])
    const look = (s: UisStore) => JSON.stringify([s.snapshot(), s.coverage(), s.changed, s.notices, s.drops])
    const before = look(s1)
    const s2 = put(s1, [paid(span(N(2), N(3)), [pay('100', N(2), 7000), pay('102', N(3), 1000)]), dayppl(span(N(1), N(30)), [who('100')])])
    expect(look(s1)).toBe(before)
    expect([s1.drops, s2.drops]).toStrictEqual([1, 2])
    expect(s2.snapshot().days.paid[N(2)]).toStrictEqual([pay('100', N(2), 7000)])
    expect(look(EMPTY)).toBe(look(emptyUisStore()))
  })

  it('AC-11107.2 · design §3-5: 나이대 날 — 환자 목록 덩어리가 바뀌면 그 기간 모든 날, 다른 종류로 그날 환자나 newMark 날이 바뀌면 그 날', () => {
    const chunk = dayppl(span(N(1), N(10)), [who('X', { isNew: true }), who('Y')])
    const s1 = put(EMPTY, [chunk, rxlog(span(N(8), N(10)), [rx('X', N(9), 'MT30'), rx('Y', N(10), 'PT01')])])
    expect(s1.changed.dayppl).toStrictEqual([{ span: span(N(1), N(10)), files: [0] }])
    expect(s1.changed.age).toStrictEqual(NOV.slice(0, 10).map((d, i) => ({ day: d, files: i + 1 >= 8 ? [0, 1] : [0] })))

    // X가 5일에도 옴 → 5일(그날 환자가 바뀜) · 9일(X의 newMark가 9일 → 5일로 옮김)
    const s2 = put(s1, [rxlog(span(N(5)), [rx('X', N(5), 'PT01')])])
    expect(s2.changed.age).toStrictEqual([
      { day: N(5), files: [0] },
      { day: N(9), files: [0] },
    ])

    // 덩어리 밖 날의 처방 기록은 나이대 날이 아니다
    const s3 = put(s2, [rxlog(span(N(20)), [rx('Z', N(20), 'MT30')])])
    expect(s3.changed.days.rxlog).toStrictEqual([{ day: N(20), files: [0] }])
    expect(s3.changed.age).toStrictEqual([])

    // 같은 덩어리를 다시 넣으면 바뀐 것 없음 · 생년월일이 다른 같은 기간 덩어리는 그 기간 모든 날 + 바꿈 알림
    const s4 = put(s3, [chunk])
    expect(s4.changed).toStrictEqual(NOTHING)
    const s5 = put(s4, [dayppl(span(N(1), N(10)), [who('X', { isNew: true, birth: '1990-01-01' }), who('Y')])])
    expect(s5.changed.age.map((a) => a.day)).toStrictEqual(NOV.slice(0, 10))
    expect(s5.notices).toStrictEqual([{ file: 0, kind: 'dayppl', days: NOV.slice(0, 10) }])
  })
})

describe('AC-11105.2 처방 목록은 통째로', () => {
  it('AC-11105.2: 새 처방 목록은 통째로 바꾸고(같으면 그대로) 알림이 없다 · 합본의 처방 목록은 원본을 바꾸지 못한다', () => {
    const s1 = put(EMPTY, [codes([code('MT30'), code('PT01')])])
    expect(s1.changed.codes).toBe(true)
    expect(s1.coverage().codes).toBe(2)

    const same = put(s1, [codes([code('MT30'), code('PT01')])])
    expect(same.changed).toStrictEqual(NOTHING)
    expect(same.notices).toStrictEqual([])

    const renamed = put(s1, [codes([code('MT30', '도수치료 30분')])])
    expect(renamed.snapshot().codes).toStrictEqual([code('MT30', '도수치료 30분')])
    expect(renamed.changed.codes).toBe(true)
    expect(renamed.notices).toStrictEqual([])

    const old = hapbon(MADE_NEW, span(N(2)), { codes: [code('MT30', '옛 이름')] })
    const afterHapbon = put(s1, [old])
    expect(afterHapbon.snapshot().codes).toStrictEqual([code('MT30'), code('PT01')])
    expect(afterHapbon.changed.codes).toBe(false)
    expect(afterHapbon.notices).toStrictEqual([])
    expect(put(put(EMPTY, [old]), [codes([code('PT01')])]).snapshot().codes).toStrictEqual([code('PT01')])
  })
})

describe('AC-11114.4 여러 합본과 원본을 함께 · 덮은 날', () => {
  it('AC-11114.4: 9~10월 합본 + 11월 합본 + 11월 원본을 함께 넣으면 하나의 범위 · 겹친 날은 원본이 이김 — 번을 나눠 넣어도 같은 창 메모리', () => {
    const SEP1 = '2026-09-01'
    const OCT15 = '2026-10-15'
    const OCT31 = '2026-10-31'
    const autumn = hapbon(
      '2026-11-01 08:00',
      span(SEP1, OCT31),
      { rxlog: [rx('100', OCT15, 'MT30')], daysum: [v(OCT15, 1, 1)], dayppl: [{ span: span(SEP1, OCT31), rows: [who('100', { isNew: true })] }] },
      { rxlog: [span(SEP1, OCT31)], daysum: [span(SEP1, OCT31)] },
    )
    const november = hapbon(MADE_OLD, span(N(1), N(30)), { rxlog: [rx('100', N(2), 'MT30'), rx('101', N(3), 'PT01')] }, { rxlog: [span(N(1), N(30))] })
    const loose = rxlog(span(N(3)), [rx('101', N(3), 'PT02')])

    const once = put(EMPTY, [november, loose, autumn])
    expect(once.coverage().range).toStrictEqual(span(SEP1, N(30)))
    expect(once.coverage().kinds.rxlog).toStrictEqual([span(SEP1, N(30))])
    expect(once.coverage().kinds.dayppl).toStrictEqual([span(SEP1, OCT31)])
    expect(once.coverage().worked).toStrictEqual([OCT15, N(2), N(3)])
    expect(once.snapshot().days.rxlog[N(3)]).toStrictEqual([rx('101', N(3), 'PT02')])
    expect(once.notices).toStrictEqual([{ file: 0, kind: 'rxlog', days: [N(3)] }])

    const split = put(put(EMPTY, [autumn]), [november, loose])
    expect(split.snapshot()).toStrictEqual(once.snapshot())
    expect(split.coverage()).toStrictEqual(once.coverage())
    expect(split.notices).toStrictEqual([{ file: 0, kind: 'rxlog', days: [N(3)] }])
  })

  it('AC-11114.4 · AC-11106.2: coverage — 종류마다 이어진 덮은 날, 환자 목록은 덩어리 기간의 합, 처방량 기간, 처방 목록 수, 일한 날, 합친 범위', () => {
    expect(EMPTY.coverage()).toStrictEqual({
      kinds: { rxlog: [], paid: [], dayppl: [], daysum: [], paysum: [] },
      rxPeriods: [],
      codes: 0,
      worked: [],
      range: null,
    })
    const s = put(EMPTY, [
      rxlog(span(N(2), N(3)), [rx('100', N(2), 'MT30')]),
      rxlog(span(N(5)), [rx('101', N(5), 'PT01')]),
      paid(span(N(2)), [pay('100', N(2), 5000)]),
      daysum(WEEK, [v(N(2), 40, 5), v(N(3), 0)]),
      dayppl(span(N(2), N(4)), [who('100'), who('102', { day: N(4) })]),
      dayppl(span(N(4), N(6)), [who('101')]),
      rxqty(WEEK, payload(1)),
      rxqty(NOVEMBER, payload(3)),
      codes([code('MT30'), code('PT01')]),
      paysum(revenue(N(9))),
    ])
    expect(s.coverage()).toStrictEqual({
      kinds: { rxlog: [span(N(2), N(3)), span(N(5))], paid: [span(N(2))], dayppl: [span(N(2), N(6))], daysum: [span(N(2), N(8))], paysum: [span(N(9))] },
      rxPeriods: [span(N(1), N(30)), span(N(2), N(8))],
      codes: 2,
      worked: [N(2), N(4), N(5)],
      // 합친 범위 = 날 종류 · 덩어리(환자 목록 · 처방량)의 처음 ~ 끝(design.md §3-5) — 처방량 한 달(11-01 ~ 11-30)도 든다
      range: span(N(1), N(30)),
    })
  })

  it('AC-11114.4: snapshot — 날 종류는 날 → 그 날 줄(덮었지만 줄 없는 날은 빈 배열), 덩어리는 주인(원본/합본 · 번 · 만든 때)과 함께 기간 차례', () => {
    const s1 = put(EMPTY, [
      hapbon(
        MADE_OLD,
        span(N(1), N(3)),
        { paid: [pay('100', N(2), 5000)], rxqty: [{ from: N(1), to: N(30), payload: payload(3) }] },
        { paid: [span(N(1), N(3))] },
      ),
    ])
    const s2 = put(s1, [dayppl(span(N(2)), [who('100', { day: N(2) })]), rxqty(WEEK, payload(1)), codes([code('MT30')])])
    expect(s2.snapshot()).toStrictEqual({
      days: { rxlog: {}, paid: { [N(1)]: [], [N(2)]: [pay('100', N(2), 5000)], [N(3)]: [] }, daysum: {}, paysum: {} },
      dayppl: [{ span: span(N(2)), rows: [who('100', { day: N(2) })], owner: { source: 'loose', drop: 1, made: null } }],
      rxqty: [
        { from: N(1), to: N(30), payload: payload(3), owner: { source: 'hapbon', drop: 0, made: MADE_OLD } },
        { from: N(2), to: N(8), payload: payload(1), owner: { source: 'loose', drop: 1, made: null } },
      ],
      codes: [code('MT30')],
    })
  })
})

describe('AC-11109.4 · AC-11108.1 합친 범위는 하나 — 화면(coverage) · Worker 통계 메모리(toStatsRows) · 합본 기간이 같다', () => {
  // 1월에 11월 합본 + 12월 처방량만 넣은 창. 처방량도 날을 덮는 종류라 합친 범위에 든다(design.md §3-5 · §4)
  const DECEMBER: UisSpan = { from: '2026-12-01', to: '2026-12-31', unit: 'month' }
  const november = hapbon(MADE_OLD, span(N(1), N(30)), { rxlog: [rx('100', N(2), 'MT30')] }, { rxlog: [span(N(1), N(30))] })

  it('AC-11109.4 · AC-11108.1: 11월 합본 + 12월 처방량만 → coverage().range = 11-01 ~ 12-31 = toStatsRows from · to = 합본 이름의 기간', () => {
    const s = put(EMPTY, [november, rxqty(DECEMBER, payload(2))])
    const whole = span(N(1), '2026-12-31')
    expect(s.coverage().range).toStrictEqual(whole)
    const rows = toStatsRows(s.snapshot())
    if (rows === null || !rows.ok) throw new Error('StatsRowsData 없음')
    expect({ from: rows.data.from, to: rows.data.to }).toStrictEqual(whole)
    expect(writeHapbon(s.snapshot(), { made: MADE_NEW, today: '2027-01-15' }).fileName).toBe('의사랑합본_20261101-20261231.xlsx')
  })

  it('AC-11109.4: 처방량만 넣은 창도 그 기간이 합친 범위다(날 종류가 없어도)', () => {
    expect(put(EMPTY, [rxqty(DECEMBER, payload(2))]).coverage().range).toStrictEqual(span('2026-12-01', '2026-12-31'))
  })
})

describe('AC-11107.4 같은 번 차례는 창 메모리를 바꾸지 않는다', () => {
  const BASE = put(EMPTY, [paid(span(N(1), N(2)), [pay('100', N(1), 1000), pay('100', N(2), 2000)]), dayppl(span(N(1), N(30)), [who('100')])])
  const FILES: UisMergeFileIn[] = [
    rxlog(span(N(2), N(3)), [rx('100', N(2), 'MT30', { patient: '김가짜' }), rx('101', N(3), 'PT01')]),
    rxlog(span(N(3), N(4)), [rx('101', N(3), 'PT01', { patient: '이가명' }), rx('102', N(4), 'PT01')]),
    hapbon(
      MADE_OLD,
      span(N(1), N(4)),
      { rxlog: [rx('100', N(2), 'PT01')], paid: [pay('100', N(1), 1500)], dayppl: [{ span: span(N(1), N(30)), rows: [who('100', { isNew: true })] }] },
      { rxlog: [span(N(1), N(2))], paid: [span(N(1))] },
    ),
    paid(span(N(2)), [pay('100', N(2), 2500)]),
    dayppl(span(N(1), N(30)), [who('100', { isNew: true }), who('101')]),
    daysum(WEEK, [v(N(2), 2, 1), v(N(3), 2)]),
  ]
  const KIND_ORDER: readonly FileKey[] = ['rxlog', 'paid', 'dayppl', 'codes', 'daysum', 'rxqty', 'paysum']
  const sortNotices = (notices: UisMergeNotice[]) => [...notices].sort((a, b) => a.file - b.file || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
  const backChanged = (changed: UisChanged, back: (file: number) => number) => {
    const files = <T extends { files: number[] }>(list: T[]) => list.map((item) => ({ ...item, files: item.files.map(back).sort((a, b) => a - b) }))
    return {
      days: { rxlog: files(changed.days.rxlog), paid: files(changed.days.paid), daysum: files(changed.days.daysum), paysum: files(changed.days.paysum) },
      dayppl: files(changed.dayppl),
      rxqty: files(changed.rxqty),
      age: files(changed.age),
      codes: changed.codes,
    }
  }

  function run(order: readonly number[]) {
    const s = put(BASE, order.map((i) => FILES[i]))
    const back = (at: number) => order[at]
    return {
      snapshot: s.snapshot(),
      coverage: s.coverage(),
      notices: sortNotices(s.notices.map((n) => ({ ...n, file: back(n.file) }))),
      changed: backChanged(s.changed, back),
    }
  }

  it('AC-11107.4: 차례를 바꿔 넣어도 snapshot · coverage · 알림 · 바뀐 것(파일 차례를 되돌려 견줌)이 같다', () => {
    const base = run([0, 1, 2, 3, 4, 5])
    expect(base.snapshot.days.paid[N(1)]).toStrictEqual([pay('100', N(1), 1000)]) // 앞 번 원본이 이번 번 합본을 이김
    expect(base.snapshot.days.paid[N(2)]).toStrictEqual([pay('100', N(2), 2500)]) // 이번 번 원본이 앞 번 원본을 이김
    expect(base.notices).toStrictEqual([
      { file: 2, kind: 'rxlog', days: [N(2)] },
      { file: 2, kind: 'paid', days: [N(1)] },
      { file: 2, kind: 'dayppl', days: NOV },
      { file: 3, kind: 'paid', days: [N(2)] },
      { file: 4, kind: 'dayppl', days: NOV },
    ])
    for (const order of [
      [5, 4, 3, 2, 1, 0],
      [2, 0, 4, 1, 5, 3],
      [3, 5, 1, 4, 0, 2],
    ]) {
      expect(run(order)).toStrictEqual(base)
    }
  })
})
