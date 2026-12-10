import { describe, expect, it } from 'vitest'
import type { DateRange } from '@/types/dates'
import type { RevenueDayRow } from '@/types/revenue'
import type {
  CodeRow,
  FileKey,
  HapbonParts,
  PaidRow,
  PersonRow,
  RxlogRow,
  UisDayKind,
  UisMergeFileResult,
  UisMergeNotice,
  UisMergeRead,
} from '@/types/uisMerge'
import type { UisRxPayload, UisSpan, UisVisitDay } from '@/types/uisarang'
import { settleMergeBatch, type UisDrop, type UisDropOwner, type UisMergeFileIn } from './batch'

// 같은 번 정리(specs/uis-merge design.md §3-2, TASK-6). 읽은 줄은 손으로 만든다 — 엑셀 읽기는 TASK-3~5·9·11 시험이 본다

const N = (d: number) => `2026-11-${String(d).padStart(2, '0')}`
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
const pay = (chart: string, d: string, total: number, more: Partial<PaidRow> = {}): PaidRow => ({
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
  ...more,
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

const LOOSE: UisDropOwner = { source: 'loose', made: null }
const HAP = (made: string): UisDropOwner => ({ source: 'hapbon', made })
const twice = (kind: FileKey | 'hapbon', s: DateRange | null): UisMergeFileResult => ({ status: 'refused', code: 'E-UIS-TWICE', kind, span: s })

type Seen = { rows: unknown; owner: UisDropOwner; files: number[]; twins: number[] }
const byNumber = (a: number, b: number) => a - b

/** 단위마다(종류|날 · 종류|시작|끝 · codes) 줄 · 주인 · 그 줄을 낸 파일 · 같은 엑셀로 건너뛴 파일. back = 파일 차례를 처음 차례로 */
function unitsOf(drop: UisDrop, back: (file: number) => number = (file) => file): Record<string, Seen> {
  const out: Record<string, Seen> = {}
  const put = (key: string, unit: { rows: unknown; owner: UisDropOwner; files: number[]; twins: number[] }) => {
    out[key] = { rows: unit.rows, owner: unit.owner, files: unit.files.map(back).sort(byNumber), twins: unit.twins.map(back).sort(byNumber) }
  }
  for (const kind of ['rxlog', 'paid', 'daysum', 'paysum'] as const satisfies readonly UisDayKind[]) {
    for (const [d, unit] of Object.entries(drop.days[kind])) put(`${kind}|${d}`, unit)
  }
  for (const [key, unit] of Object.entries(drop.dayppl)) put(`dayppl|${key}`, unit)
  for (const [key, unit] of Object.entries(drop.rxqty)) put(`rxqty|${key}`, unit)
  if (drop.codes !== null) put('codes', drop.codes)
  return out
}

const KIND_ORDER: readonly FileKey[] = ['rxlog', 'paid', 'dayppl', 'codes', 'daysum', 'rxqty', 'paysum']
const sortNotices = (notices: readonly UisMergeNotice[]) =>
  [...notices].sort((a, b) => a.file - b.file || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))

describe('AC-11106.2 같은 번 원본끼리 같은 종류', () => {
  it('AC-11106.2 (가): 조회 기간이 똑같고 숫자도 같으면 뒤 파일은 건너뜀(same) · 남은 파일이 그 날들을 낸다', () => {
    const rows = [rx('100', N(2), 'MT30'), rx('101', N(3), 'PT01')]
    const files = [rxlog(span(N(2), N(3)), rows), rxlog(span(N(2), N(3)), [...rows].reverse())]
    const { results, drop } = settleMergeBatch(files)
    expect(results).toStrictEqual([
      { status: 'read', kind: 'rxlog', covered: span(N(2), N(3)) },
      { status: 'skipped', why: 'same', kind: 'rxlog', span: span(N(2), N(3)) },
    ])
    expect(unitsOf(drop)).toStrictEqual({
      [`rxlog|${N(2)}`]: { rows: [rows[0]], owner: LOOSE, files: [0], twins: [1] },
      [`rxlog|${N(3)}`]: { rows: [rows[1]], owner: LOOSE, files: [0], twins: [1] },
    })
    expect(drop.notices).toStrictEqual([])
  })

  it('AC-11106.2 (가): 수진자명·처방명·진료실·진료의 · 초진 모름(빈칸)/재진처럼 숫자가 아닌 칸만 다르면 같은 엑셀 — 남길 파일은 차례가 아니라 내용으로', () => {
    const named = rxlog(span(N(2)), [rx('100', N(2), 'MT30', { patient: '김가짜', name: '도수치료 30분', room: '1진료실', first: null })])
    const bare = rxlog(span(N(2)), [rx('100', N(2), 'MT30', { doctor: '원장 B' })])
    const one = settleMergeBatch([named, bare])
    const two = settleMergeBatch([bare, named])
    expect(one.results.map((r) => r.status).sort()).toStrictEqual(['read', 'skipped'])
    expect(two.results.map((r) => r.status).sort()).toStrictEqual(['read', 'skipped'])
    // 같은 파일(내용)이 남는다 — one에서 i번 파일 = two에서 1−i번 파일
    expect(two.results[0].status).toBe(one.results[1].status)
    expect(one.drop.days.rxlog[N(2)].rows).toStrictEqual(two.drop.days.rxlog[N(2)].rows)
  })

  it('AC-11106.2 (나): 겹친 날 하나라도 숫자가 다르면(초진 참/거짓 포함) 둘 다 E-UIS-TWICE · 다른 종류 파일은 그대로', () => {
    const a = rxlog(span(N(2), N(3)), [rx('100', N(2), 'MT30'), rx('101', N(3), 'PT01')])
    const b = rxlog(span(N(3), N(4)), [rx('101', N(3), 'PT01', { first: true }), rx('102', N(4), 'PT01')])
    const p = paid(span(N(2)), [pay('100', N(2), 5000)])
    const { results, drop } = settleMergeBatch([a, p, b])
    expect(results).toStrictEqual([
      twice('rxlog', span(N(2), N(3))),
      { status: 'read', kind: 'paid', covered: span(N(2)) },
      twice('rxlog', span(N(3), N(4))),
    ])
    expect(Object.keys(unitsOf(drop))).toStrictEqual([`paid|${N(2)}`])
  })

  it('AC-11106.2 (나): 환자별 수납은 금액이 다르면 둘 다 E-UIS-TWICE · 보험구분 글만 다르면 같은 숫자', () => {
    const base = paid(span(N(2)), [pay('100', N(2), 5000)])
    expect(settleMergeBatch([base, paid(span(N(2)), [pay('100', N(2), 5000, { cash: 1000, card: 4000 })])]).results).toStrictEqual([
      twice('paid', span(N(2))),
      twice('paid', span(N(2))),
    ])
    const other = settleMergeBatch([base, paid(span(N(2)), [pay('100', N(2), 5000, { insurance: null })])])
    expect(other.results.map((r) => r.status).sort()).toStrictEqual(['read', 'skipped'])
  })

  it('AC-11106.2 (다): 기간이 다르고 겹친 날 숫자가 모두 같으면 둘 다 받아 날마다 합친다(겹치지 않는 날을 잃지 않음)', () => {
    const a = rxlog(span(N(2), N(3)), [rx('100', N(2), 'MT30'), rx('101', N(3), 'PT01')])
    const b = rxlog(span(N(3), N(4)), [rx('101', N(3), 'PT01', { patient: '이가명' }), rx('102', N(4), 'PT01')])
    const { results, drop } = settleMergeBatch([a, b])
    expect(results).toStrictEqual([
      { status: 'read', kind: 'rxlog', covered: span(N(2), N(3)) },
      { status: 'read', kind: 'rxlog', covered: span(N(3), N(4)) },
    ])
    const units = unitsOf(drop)
    expect(Object.keys(units).sort()).toStrictEqual([`rxlog|${N(2)}`, `rxlog|${N(3)}`, `rxlog|${N(4)}`])
    expect(units[`rxlog|${N(2)}`].files).toStrictEqual([0])
    expect(units[`rxlog|${N(3)}`].files).toStrictEqual([0, 1])
    expect(units[`rxlog|${N(4)}`]).toStrictEqual({ rows: [rx('102', N(4), 'PT01')], owner: LOOSE, files: [1], twins: [] })
    expect(drop.notices).toStrictEqual([])
  })

  it('AC-11106.2: 날 합계 한 주 + 한 달 — 겹친 날이 같으면 둘 다 받고 덮은 날 가운데 줄 없는 날은 0줄, 다르면(줄 있음/없음 포함) 둘 다 E-UIS-TWICE', () => {
    const week = daysum(WEEK, [v(N(2), 40, 5), v(N(3), 52, 7), v(N(4), 38)])
    const month = daysum(NOVEMBER, [v(N(1), 12), v(N(2), 40, 5), v(N(3), 52, 7), v(N(4), 38), v(N(9), 30, 2)])
    const ok = settleMergeBatch([month, week])
    expect(ok.results).toStrictEqual([
      { status: 'read', kind: 'daysum', span: NOVEMBER },
      { status: 'read', kind: 'daysum', span: WEEK },
    ])
    const units = unitsOf(ok.drop)
    expect(Object.keys(units).filter((key) => key.startsWith('daysum|'))).toHaveLength(30)
    expect(units[`daysum|${N(3)}`]).toStrictEqual({ rows: [v(N(3), 52, 7)], owner: LOOSE, files: [0, 1], twins: [] })
    expect(units[`daysum|${N(5)}`]).toStrictEqual({ rows: [], owner: LOOSE, files: [0, 1], twins: [] })
    expect(units[`daysum|${N(9)}`].files).toStrictEqual([0])

    const gap = daysum(NOVEMBER, [v(N(2), 40, 5), v(N(4), 38)]) // 3일 줄 없음
    expect(settleMergeBatch([week, gap]).results).toStrictEqual([twice('daysum', span(N(2), N(8))), twice('daysum', span(N(1), N(30)))])
  })

  it('AC-11106.2: 매출 합계 하루 파일 — 같은 날 같으면 same, 다르면 둘 다 E-UIS-TWICE, 다른 날은 둘 다 받음', () => {
    expect(settleMergeBatch([paysum(revenue(N(2))), paysum(revenue(N(3))), paysum(revenue(N(2)))]).results).toStrictEqual([
      { status: 'read', kind: 'paysum', span: day(N(2)) },
      { status: 'read', kind: 'paysum', span: day(N(3)) },
      { status: 'skipped', why: 'same', kind: 'paysum', span: day(N(2)) },
    ])
    expect(settleMergeBatch([paysum(revenue(N(2))), paysum(revenue(N(2), 2000))]).results).toStrictEqual([
      twice('paysum', span(N(2))),
      twice('paysum', span(N(2))),
    ])
  })

  it('AC-11106.2: 환자 목록 · 처방량 덩어리 — 같은 기간이면 (가)·(나)만, 기간이 다르면 겹쳐도 둘 다 받아 덩어리마다 둔다', () => {
    const month = dayppl(span(N(1), N(30)), [who('100', { isNew: true }), who('101')])
    const sameMonth = dayppl(span(N(1), N(30)), [who('101'), who('100', { isNew: true })])
    const oneDay = dayppl(span(N(2)), [who('100', { day: N(2), isNew: true })])
    const { results, drop } = settleMergeBatch([month, oneDay, sameMonth])
    expect(results).toStrictEqual([
      { status: 'read', kind: 'dayppl', covered: span(N(1), N(30)) },
      { status: 'read', kind: 'dayppl', covered: span(N(2)) },
      { status: 'skipped', why: 'same', kind: 'dayppl', span: span(N(1), N(30)) },
    ])
    expect(Object.keys(drop.dayppl).sort()).toStrictEqual([`${N(1)}|${N(30)}`, `${N(2)}|${N(2)}`])
    expect(drop.dayppl[`${N(1)}|${N(30)}`]).toMatchObject({ owner: LOOSE, files: [0], twins: [2] })
    expect(drop.dayppl[`${N(1)}|${N(30)}`].rows.span).toStrictEqual(span(N(1), N(30)))

    const other = dayppl(span(N(1), N(30)), [who('100', { isNew: true }), who('101', { birth: '1990-01-01' })])
    expect(settleMergeBatch([month, other]).results).toStrictEqual([twice('dayppl', span(N(1), N(30))), twice('dayppl', span(N(1), N(30)))])

    const rq = settleMergeBatch([rxqty(NOVEMBER, payload(3)), rxqty(WEEK, payload(1)), rxqty(NOVEMBER, payload(3))])
    expect(rq.results).toStrictEqual([
      { status: 'read', kind: 'rxqty', span: NOVEMBER },
      { status: 'read', kind: 'rxqty', span: WEEK },
      { status: 'skipped', why: 'same', kind: 'rxqty', span: NOVEMBER },
    ])
    expect(rq.drop.rxqty[`${N(2)}|${N(8)}`]).toMatchObject({ rows: { from: N(2), to: N(8), payload: payload(1) }, files: [1] })
    expect(settleMergeBatch([rxqty(NOVEMBER, payload(3)), rxqty(NOVEMBER, payload(4))]).results).toStrictEqual([
      twice('rxqty', span(N(1), N(30))),
      twice('rxqty', span(N(1), N(30))),
    ])
  })

  it('AC-11106.2: 받지 않음 · 건너뜀(rsv) 결과는 그대로 지나고 겨루기에 들지 않는다', () => {
    const kind: UisMergeFileIn = { status: 'refused', code: 'E-UIS-KIND', kind: null, span: null, columns: ['차트번호'] }
    const rsv: UisMergeFileIn = { status: 'skipped', why: 'rsv', kind: 'rsv', span: null }
    const a = paysum(revenue(N(2)))
    const { results, drop } = settleMergeBatch([kind, a, rsv])
    expect(results).toStrictEqual([kind, { status: 'read', kind: 'paysum', span: day(N(2)) }, rsv])
    expect(unitsOf(drop)).toStrictEqual({ [`paysum|${N(2)}`]: { rows: [revenue(N(2))], owner: LOOSE, files: [1], twins: [] } })
  })
})

describe('AC-11107.3 같은 번 원본 대 합본 · 합본끼리', () => {
  const H_RX = hapbon(MADE_OLD, span(N(2), N(3)), { rxlog: [rx('100', N(2), 'MT30'), rx('101', N(3), 'PT02')] }, { rxlog: [span(N(2), N(3))] })

  it('AC-11107.3: 원본과 합본이 같은 날 다르면 원본이 이기고 합본 파일에 E-UIS-REPLACED(그 날) — 차례를 바꿔도 같다', () => {
    const loose = rxlog(span(N(3)), [rx('101', N(3), 'PT01')])
    const { results, drop } = settleMergeBatch([H_RX, loose])
    expect(results).toStrictEqual([
      { status: 'hapbon', from: N(2), to: N(3) },
      { status: 'read', kind: 'rxlog', covered: span(N(3)) },
    ])
    expect(drop.notices).toStrictEqual([{ file: 0, kind: 'rxlog', days: [N(3)] }])
    expect(unitsOf(drop)).toStrictEqual({
      [`rxlog|${N(2)}`]: { rows: [rx('100', N(2), 'MT30')], owner: HAP(MADE_OLD), files: [0], twins: [] },
      [`rxlog|${N(3)}`]: { rows: [rx('101', N(3), 'PT01')], owner: LOOSE, files: [1], twins: [] },
    })
    const swapped = settleMergeBatch([loose, H_RX])
    expect(swapped.drop.notices).toStrictEqual([{ file: 1, kind: 'rxlog', days: [N(3)] }])
    expect(unitsOf(swapped.drop, (f) => 1 - f)).toStrictEqual(unitsOf(drop))
  })

  it('AC-11107.3: 숫자가 같으면 알림 없이 원본 줄(수진자명 있는 쪽)을 쓰고 두 파일 모두 그 날을 낸 파일', () => {
    const named = rx('101', N(3), 'PT02', { patient: '이가명', name: '물리치료' })
    const { drop } = settleMergeBatch([H_RX, rxlog(span(N(3)), [named])])
    expect(drop.notices).toStrictEqual([])
    expect(unitsOf(drop)[`rxlog|${N(3)}`]).toStrictEqual({ rows: [named], owner: LOOSE, files: [0, 1], twins: [] })
  })

  it('AC-11107.3: 합본이 덮은 날에 줄이 없으면 그 날 0줄 — 원본에 줄이 있으면 원본이 이기고 합본에 알림', () => {
    const empty = hapbon(MADE_OLD, span(N(2), N(4)), { paid: [pay('100', N(2), 5000)] }, { paid: [span(N(2), N(4))] })
    const { drop } = settleMergeBatch([empty, paid(span(N(4)), [pay('103', N(4), 7000)])])
    const units = unitsOf(drop)
    expect(units[`paid|${N(3)}`]).toStrictEqual({ rows: [], owner: HAP(MADE_OLD), files: [0], twins: [] })
    expect(units[`paid|${N(4)}`].owner).toStrictEqual(LOOSE)
    expect(drop.notices).toStrictEqual([{ file: 0, kind: 'paid', days: [N(4)] }])
  })

  it('AC-11107.3: 합본 둘이 같은 날 다르면 만든 때가 늦은 것이 이기고 진 합본에 E-UIS-REPLACED · 덩어리는 그 기간 날들', () => {
    const older = hapbon(
      MADE_OLD,
      span(N(1), N(30)),
      { paid: [pay('100', N(2), 5000)], dayppl: [{ span: span(N(1), N(30)), rows: [who('100')] }], rxqty: [{ from: N(1), to: N(30), payload: payload(3) }] },
      { paid: [span(N(2))] },
    )
    const newer = hapbon(
      MADE_NEW,
      span(N(1), N(30)),
      { paid: [pay('100', N(2), 6000)], dayppl: [{ span: span(N(1), N(30)), rows: [who('100', { isNew: true })] }], rxqty: [{ from: N(1), to: N(30), payload: payload(3) }] },
      { paid: [span(N(2))] },
    )
    for (const [files, oldAt] of [
      [[older, newer], 0],
      [[newer, older], 1],
    ] as const) {
      const { results, drop } = settleMergeBatch(files)
      expect(results.map((r) => r.status)).toStrictEqual(['hapbon', 'hapbon'])
      expect(drop.days.paid[N(2)]).toMatchObject({ rows: [pay('100', N(2), 6000)], owner: HAP(MADE_NEW), files: [1 - oldAt] })
      expect(drop.dayppl[`${N(1)}|${N(30)}`].owner).toStrictEqual(HAP(MADE_NEW))
      expect(drop.rxqty[`${N(1)}|${N(30)}`].files).toStrictEqual([0, 1]) // 같은 처방량은 두 합본 모두 낸 것
      const novDays = Array.from({ length: 30 }, (_, i) => N(i + 1))
      expect(drop.notices).toStrictEqual([
        { file: oldAt, kind: 'paid', days: [N(2)] },
        { file: oldAt, kind: 'dayppl', days: novDays },
      ])
    }
  })

  it('AC-11107.3: 합본 둘의 만든 때가 같고 같은 단위가 다르면 둘 다 E-UIS-TWICE(합본 기간) · 다른 단위가 없으면 둘 다 받음', () => {
    const a = hapbon(MADE_OLD, span(N(1), N(15)), { paid: [pay('100', N(2), 5000)] }, { paid: [span(N(1), N(15))] })
    const b = hapbon(MADE_OLD, span(N(2), N(20)), { paid: [pay('100', N(2), 6000)] }, { paid: [span(N(2), N(20))] })
    const loose = paysum(revenue(N(2)))
    const { results, drop } = settleMergeBatch([a, loose, b])
    expect(results).toStrictEqual([twice('hapbon', span(N(1), N(15))), { status: 'read', kind: 'paysum', span: day(N(2)) }, twice('hapbon', span(N(2), N(20)))])
    expect(Object.keys(unitsOf(drop))).toStrictEqual([`paysum|${N(2)}`])

    const c = hapbon(MADE_OLD, span(N(16), N(30)), { paid: [pay('100', N(20), 6000)] }, { paid: [span(N(16), N(30))] })
    expect(settleMergeBatch([a, c]).results).toStrictEqual([
      { status: 'hapbon', from: N(1), to: N(15) },
      { status: 'hapbon', from: N(16), to: N(30) },
    ])
  })

  it('AC-11105.2: 처방 목록은 원본이 합본보다 이기고 알림이 없다 · 같은 번 원본 처방 목록 둘이 같으면 same, 다르면 E-UIS-TWICE', () => {
    const fresh = codes([code('MT30'), code('PT01')])
    const old = hapbon(MADE_OLD, span(N(2)), { codes: [code('MT30', '옛 이름')] })
    const { drop } = settleMergeBatch([old, fresh])
    expect(drop.codes).toMatchObject({ rows: [code('MT30'), code('PT01')], owner: LOOSE, files: [1] })
    expect(drop.notices).toStrictEqual([])

    expect(settleMergeBatch([fresh, codes([code('MT30'), code('PT01')])]).results).toStrictEqual([
      { status: 'read', kind: 'codes', count: 2 },
      { status: 'skipped', why: 'same', kind: 'codes', span: null },
    ])
    expect(settleMergeBatch([fresh, codes([code('MT30')])]).results).toStrictEqual([twice('codes', null), twice('codes', null)])
  })
})

describe('AC-11107.4 같은 번 파일 차례는 열쇠가 아니다', () => {
  // 원본끼리(다) · 원본 대 합본 · 합본끼리 만든 때 · 덩어리 · 처방 목록 · 받지 않음이 한 번에 섞인 묶음
  const FILES: UisMergeFileIn[] = [
    rxlog(span(N(2), N(3)), [rx('100', N(2), 'MT30', { patient: '김가짜' }), rx('101', N(3), 'PT01')]),
    rxlog(span(N(3), N(4)), [rx('101', N(3), 'PT01', { patient: '이가명' }), rx('102', N(4), 'PT01')]),
    hapbon(
      MADE_OLD,
      span(N(1), N(4)),
      {
        rxlog: [rx('100', N(2), 'PT01'), rx('100', N(1), 'MT30')],
        paid: [pay('100', N(1), 5000), pay('100', N(2), 5000)],
        dayppl: [{ span: span(N(1), N(30)), rows: [who('100', { isNew: true }), who('101')] }],
        codes: [code('MT30', '옛 이름')],
      },
      { rxlog: [span(N(1), N(2))], paid: [span(N(1), N(2))] },
    ),
    hapbon(MADE_NEW, span(N(1), N(2)), { paid: [pay('100', N(1), 4000)] }, { paid: [span(N(1), N(2))] }),
    paid(span(N(2)), [pay('100', N(2), 8000)]),
    daysum(WEEK, [v(N(2), 40, 5), v(N(3), 52, 7)]),
    daysum(NOVEMBER, [v(N(2), 40, 5), v(N(3), 52, 7), v(N(10), 9)]),
    rxqty(WEEK, payload(1)),
    { status: 'refused', code: 'E-UIS-KIND', kind: null, span: null },
    paysum(revenue(N(2))),
    codes([code('MT30'), code('PT01')]),
    dayppl(span(N(1), N(30)), [who('100', { isNew: true, insurance: '의료급여' })]),
  ]

  function run(order: readonly number[]) {
    const { results, drop } = settleMergeBatch(order.map((i) => FILES[i]))
    const back = (at: number) => order[at]
    const res: UisMergeFileResult[] = []
    results.forEach((result, at) => {
      res[back(at)] = result
    })
    return { results: res, notices: sortNotices(drop.notices.map((n) => ({ ...n, file: back(n.file) }))), units: unitsOf(drop, back) }
  }

  it('AC-11107.4: 차례를 바꿔 넣어도 파일 결과 · 알림 · 단위(줄 · 주인 · 낸 파일)가 같다', () => {
    const identity = FILES.map((_, i) => i)
    const base = run(identity)
    // 한 번 정한 값이 맞는지 몇 개만 — 원본 > 합본, 합본끼리 만든 때, 같은 기간 환자 목록 원본 대 합본
    expect(base.units[`paid|${N(1)}`].owner).toStrictEqual(HAP(MADE_NEW))
    expect(base.units[`paid|${N(2)}`].owner).toStrictEqual(LOOSE)
    expect(base.units[`rxlog|${N(2)}`].rows).toStrictEqual([rx('100', N(2), 'MT30', { patient: '김가짜' })])
    expect(base.units[`dayppl|${N(1)}|${N(30)}`].files).toStrictEqual([11])
    expect(base.notices).toStrictEqual([
      { file: 2, kind: 'rxlog', days: [N(2)] },
      { file: 2, kind: 'paid', days: [N(1), N(2)] },
      { file: 2, kind: 'dayppl', days: Array.from({ length: 30 }, (_, i) => N(i + 1)) },
      { file: 3, kind: 'paid', days: [N(2)] },
    ])
    const reversed = [...identity].reverse()
    const rotated = [...identity.slice(5), ...identity.slice(0, 5)]
    const shuffled = [7, 2, 11, 0, 9, 4, 1, 10, 3, 8, 6, 5]
    for (const order of [reversed, rotated, shuffled]) expect(run(order)).toStrictEqual(base)
  })
})
