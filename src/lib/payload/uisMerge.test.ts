import { describe, expect, it, vi } from 'vitest'
import { addDays, diffDays, eachDay } from '@/lib/analytics/dates'
import { AGE_BANDS } from '@/lib/analytics/patientMix'
import { readGrid } from '@/lib/parsers/common'
import { settleMergeBatch, type UisMergeFileIn } from '@/lib/parsers/uisarang/merge/batch'
import { emptyUisStore, type UisChanged, type UisStore } from '@/lib/parsers/uisarang/merge/store'
import { paidRevenueRow } from '@/lib/parsers/uisarang/money'
import { readUisFile } from '@/lib/parsers/uisarang/readFile'
import { bookBytes, FAKE_TEXTS, PATIENTS_HEADER, patientRows, TODAY } from '@/lib/parsers/uisarang/testBooks'
import { ageBandOf, readVisitPeopleMerge } from '@/lib/parsers/uisarang/visitPatients'
import { toUisDayPayload, validateUisAgePayload } from '@/lib/payload/uisarang'
import { validateDayPayload } from '@/lib/payload/validate'
import type { DateRange } from '@/types/dates'
import type { RevenueDayRow } from '@/types/revenue'
import type { UisAgePayload, UisPlan, UisRxPayload, UisSpan, UisVisitDay } from '@/types/uisarang'
import type { PaidRow, PersonRow, RxlogRow, UisMergedSnapshot, UisMergeRead } from '@/types/uisMerge'
import { planMergeSave } from './uisMerge'

// 나이대 규칙(ageBandOf)을 누가 부르는지 보려고 흉내(spy)로 감싼다. 하는 일은 진짜 함수 그대로다
vi.mock('@/lib/parsers/uisarang/visitPatients', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/parsers/uisarang/visitPatients')>()
  return { ...real, ageBandOf: vi.fn(real.ageBandOf) }
})

// 합친 의사랑 자료의 저장 계획(specs/uis-merge design.md §8, TASK-10). 지금 UisPlan 모양 · 지금 saveUisPlan이 보낸다(새 SQL 없음).
// 시험 자료는 손으로 만든 읽은 줄을 같은 번 정리(settleMergeBatch) → 창 메모리(UisStore)에 넣어 snapshot · changed를 만든다

const N = (d: number) => `2026-11-${String(d).padStart(2, '0')}`
const span = (from: string, to = from): DateRange => ({ from, to })
const day = (d: string): UisSpan => ({ from: d, to: d, unit: 'day' })
const WEEK: UisSpan = { from: N(2), to: N(8), unit: 'week' }
const NOVEMBER: UisSpan = { from: N(1), to: N(30), unit: 'month' }
const NOV = span(N(1), N(30))
const NO_BIRTH_AT = AGE_BANDS.length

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
  insurer: total - 1_000,
  copay: 1_000,
  noncovered: 0,
  paid: total,
  cash: 1_000,
  card: total - 1_000,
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
const revenue = (date: string, total = 55_000): RevenueDayRow => ({
  date,
  visits: 3,
  newPatients: null,
  returnVisits: null,
  total,
  insurer: total - 5_000,
  noncovered: 0,
  copay: 5_000,
  otherTotal: 0,
  cash: 5_000,
  card: total - 5_000,
  transfer: 0,
  receivableIn: 0,
  unconfirmed: false,
  splitUnconfirmed: false,
})
const rxPayload = (qty: number): UisRxPayload => ({ v: 1, rows: [{ code: 'MT30', name: '도수치료 30분', qty, amount: qty * 1000 }], total: qty * 1000 })

const read = (r: UisMergeRead): UisMergeFileIn => ({ status: 'read', read: r })
const rxlog = (covered: DateRange, rows: RxlogRow[]) => read({ kind: 'rxlog', covered, rows })
const paid = (covered: DateRange, rows: PaidRow[]) => read({ kind: 'paid', covered, rows })
const dayppl = (s: DateRange, rows: PersonRow[]) => read({ kind: 'dayppl', span: s, rows })
const daysum = (s: UisSpan, days: UisVisitDay[]) => read({ kind: 'daysum', span: s, days })
const rxqty = (s: UisSpan, payload: UisRxPayload) => read({ kind: 'rxqty', span: s, payload })
const paysum = (s: UisSpan, row: RevenueDayRow) => read({ kind: 'paysum', span: s, row })

/** 번마다 같은 번 정리 → store.add. 마지막 store를 돌려준다 */
function drops(...batches: UisMergeFileIn[][]): UisStore {
  let store = emptyUisStore()
  for (const files of batches) store = store.add(settleMergeBatch(files).drop)
  return store
}
const planOf = (store: UisStore): UisPlan => planMergeSave({ snapshot: store.snapshot(), changed: store.changed })

const noChange = (): UisChanged => ({ days: { rxlog: [], paid: [], daysum: [], paysum: [] }, dayppl: [], rxqty: [], age: [], codes: false })
const emptySnapshot = (): UisMergedSnapshot => ({ days: { rxlog: {}, paid: {}, daysum: {}, paysum: {} }, dayppl: [], rxqty: [], codes: [] })
const ages = (plan: UisPlan) => plan.periods.filter((entry) => entry.kind === 'age')
const ageOn = (plan: UisPlan, d: string): UisAgePayload => {
  const entry = ages(plan).find((item) => item.from === d)
  if (entry === undefined) throw new Error(`나이대 줄 없음: ${d}`)
  return entry.payload as UisAgePayload
}
const bandsAt = (pairs: Array<[number, number]>): number[] => {
  const bands = Array<number>(NO_BIRTH_AT + 1).fill(0)
  for (const [at, n] of pairs) bands[at] = n
  return bands
}

describe('AC-11112.1 저장 계획 = 지금 UisPlan 모양: 날 합계 → stats · 매출 → revenue · 처방량 → periods rx · 나이대 → periods age', () => {
  it('AC-11112.1: 네 종류가 지금 저장 모양으로 나뉘고 줄마다 그 줄을 낸 파일 차례가 붙는다', () => {
    const store = drops([
      daysum(WEEK, [v(N(2), 2, 1), v(N(3), 1, 0)]),
      paysum(day(N(2)), revenue(N(2))),
      rxqty(NOVEMBER, rxPayload(10)),
      dayppl(span(N(2)), [who('880077', { isNew: true }), who('000881', { birth: '1950-01-01' })]),
    ])
    const plan = planOf(store)

    const days = [toUisDayPayload(v(N(2), 2, 1)), toUisDayPayload(v(N(3), 1, 0))]
    expect(plan.stats).toStrictEqual([{ files: [0], covered: span(WEEK.from, WEEK.to), days }])
    for (const payload of plan.stats[0].days) expect(validateDayPayload(payload)).not.toBeNull()
    expect(plan.revenue).toStrictEqual([{ files: [1], row: revenue(N(2)) }])
    expect(plan.periods).toStrictEqual([
      { files: [2], kind: 'rx', from: N(1), to: N(30), payload: rxPayload(10) },
      {
        files: [3],
        kind: 'age',
        from: N(2),
        to: N(2),
        payload: { v: 1, patients: 2, newPatients: 1, bands: bandsAt([[4, 1], [7, 1]]), newBands: bandsAt([[4, 1]]) },
      },
    ])
    expect(plan.refused).toStrictEqual([])
  })

  it('AC-11112.1: 날 합계는 이어진 날 덩어리마다 stats 한 줄(덮은 기간 = 그 덩어리, 파일 = 그 덩어리를 낸 파일들)', () => {
    const plan = planOf(drops([daysum(day(N(9)), [v(N(9), 4)]), daysum(day(N(2)), [v(N(2), 2)]), daysum(day(N(3)), [v(N(3), 3, 1)])]))
    expect(plan.stats).toStrictEqual([
      { files: [1, 2], covered: span(N(2), N(3)), days: [toUisDayPayload(v(N(2), 2)), toUisDayPayload(v(N(3), 3, 1))] },
      { files: [0], covered: span(N(9)), days: [toUisDayPayload(v(N(9), 4))] },
    ])
    expect(plan.revenue).toStrictEqual([])
    expect(plan.periods).toStrictEqual([])
  })

  it('AC-11112.1: 줄 없이 덮은 날(휴진)은 덮은 기간에만 들고 날 줄은 없다 — 지금 의사랑 날 합계 저장과 같다', () => {
    const plan = planOf(drops([daysum(WEEK, [v(N(4), 5, 2)])]))
    expect(plan.stats).toStrictEqual([{ files: [0], covered: span(WEEK.from, WEEK.to), days: [toUisDayPayload(v(N(4), 5, 2))] }])
  })

  it('AC-11112.1: 800일을 넘게 이어진 날 합계는 stats_coverage 한도(끝 − 시작 < 800일) 안 덩어리로 나눠 빠짐없이 보낸다', () => {
    const all = eachDay({ from: '2024-01-01', to: '2026-06-30' })
    const snapshot = emptySnapshot()
    snapshot.days.daysum = Object.fromEntries(all.map((d) => [d, [v(d, 3, 1)]]))
    const changed = noChange()
    changed.days.daysum = all.map((d) => ({ day: d, files: [0] }))
    const plan = planMergeSave({ snapshot, changed })

    expect(plan.stats.length).toBeGreaterThan(1)
    for (const entry of plan.stats) {
      expect(diffDays(entry.covered!.from, entry.covered!.to)).toBeLessThan(800)
      expect(entry.files).toStrictEqual([0])
    }
    expect(plan.stats.map((entry) => entry.covered!.from)).toStrictEqual(
      plan.stats.map((_, i) => (i === 0 ? all[0] : addDays(plan.stats[i - 1].covered!.to, 1))),
    )
    expect(plan.stats.at(-1)?.covered?.to).toBe(all.at(-1))
    expect(plan.stats.flatMap((entry) => entry.days.map((payload) => payload.day))).toStrictEqual(all)
  })

  it('AC-11112.1: 검사를 못 지난 처방량 기간은 계획에 넣지 않고 그 파일 차례를 refused에 둔다', () => {
    const snapshot = emptySnapshot()
    const bad: UisRxPayload = {
      v: 1,
      rows: [
        { code: 'MT30', name: '도수치료 30분', qty: 1, amount: 1000 },
        { code: 'ES1', name: '체외충격파', qty: 1, amount: 1000 }, // 코드 차례가 아님
      ],
      total: 2000,
    }
    snapshot.rxqty = [
      { from: N(1), to: N(30), payload: bad, owner: { source: 'loose', drop: 0, made: null } },
      { from: N(2), to: N(8), payload: rxPayload(3), owner: { source: 'loose', drop: 0, made: null } },
    ]
    const changed = noChange()
    changed.rxqty = [
      { span: span(N(1), N(30)), files: [4] },
      { span: span(N(2), N(8)), files: [2] },
    ]
    const plan = planMergeSave({ snapshot, changed })
    expect(plan.periods).toStrictEqual([{ files: [2], kind: 'rx', from: N(2), to: N(8), payload: rxPayload(3) }])
    expect(plan.refused).toStrictEqual([4])
  })
})

describe('AC-11112.2 매출: 매출 합계 줄 → 없으면 환자별 수납 합을 지금 맞춤 규칙으로 · visits = 그날 수납 환자 수', () => {
  it('AC-11112.2: 환자별 수납만 있는 날은 그 날 줄들을 paidRevenueRow(TASK-4)로 — 같은 환자 두 줄은 한 명', () => {
    const rows = [pay('880077', N(2), 30_000), pay('880077', N(2), 12_000), pay('000881', N(2), 82_900, { noncovered: 70_000, covered: 12_900, insurer: 11_900 })]
    const plan = planOf(drops([paid(span(N(2)), rows)]))
    expect(plan.revenue).toHaveLength(1)
    const [entry] = plan.revenue
    expect(entry.files).toStrictEqual([0])
    expect(entry.row).toStrictEqual(paidRevenueRow(N(2), rows))
    expect(entry.row).toMatchObject({ date: N(2), visits: 2, total: 124_900, cash: 3_000, card: 121_900, transfer: 0, receivableIn: 0, newPatients: null, returnVisits: null, unconfirmed: false })
  })

  it('AC-11112.2: 매출 합계 줄이 있는 날은 그 줄 그대로(환자별 수납 합보다 앞), 없는 날만 환자별 수납 합', () => {
    const plan = planOf(
      drops([
        paysum(day(N(2)), revenue(N(2), 99_000)),
        paid(span(N(2), N(3)), [pay('880077', N(2), 30_000), pay('880078', N(3), 20_000)]),
      ]),
    )
    expect(plan.revenue).toStrictEqual([
      { files: [0, 1], row: revenue(N(2), 99_000) },
      { files: [1], row: paidRevenueRow(N(3), [pay('880078', N(3), 20_000)]) },
    ])
  })

  it('AC-11112.2: 진료수납액 ≠ 현금 + 카드면 금액을 셀 수 없는 줄(지금 일일수입통계 맞춤 규칙 그대로)', () => {
    const rows = [pay('880077', N(5), 30_000, { paid: 31_000 })]
    const plan = planOf(drops([paid(span(N(5)), rows)]))
    expect(plan.revenue).toStrictEqual([{ files: [0], row: paidRevenueRow(N(5), rows) }])
    expect(plan.revenue[0].row).toMatchObject({ total: null, cash: null, card: null, unconfirmed: true, visits: 1 })
  })

  it('AC-11112.2: 환자별 수납이 덮었지만 수납 줄이 없는 날(휴진)은 매출 줄을 만들지 않는다', () => {
    const plan = planOf(drops([paid(span(N(2), N(4)), [pay('880077', N(2), 30_000), pay('880078', N(4), 20_000)])]))
    expect(plan.revenue.map((entry) => entry.row.date)).toStrictEqual([N(2), N(4)])
  })
})

describe('AC-11112.3 나이대: 환자 목록이 덮은 날마다 그날 patientDays 환자로 지금 규칙과 같은 숫자', () => {
  /** 지금 아래쪽 표 엑셀(testBooks 열일곱 줄, 2026-11-03 하루)을 합치기 모드 환자 목록 줄로 읽는다 — 종류 알아보기(TASK-11) 없이 칸 자리를 손으로 */
  function oneDayPeople(): { rows: PersonRow[]; age: UisAgePayload | null } {
    const grid = readGrid(bookBytes(patientRows()))
    if (!grid.ok) throw new Error(grid.code)
    const at = grid.value.findIndex((row) => row[0] === '차트번호')
    const col = (name: string) => PATIENTS_HEADER.indexOf(name as (typeof PATIENTS_HEADER)[number])
    const sheet = {
      grid: grid.value,
      at,
      header: grid.value[at].map((cell) => String(cell ?? '')),
      col: { 차트번호: col('차트번호'), 주민등록번호: col('주민등록번호'), 신규환자: col('신규환자'), insurance: col('보험구분'), room: col('진료실'), address: col('주소') },
    }
    const body = readVisitPeopleMerge(sheet, span('2026-11-03'))
    if (!body.ok) throw new Error(body.code)
    return { rows: body.value.read.rows, age: body.value.age }
  }

  it('AC-11112.3: 같은 가짜 하루 — 지금 visitPatients 나이대(옛 칸 · 합치기 모드 하루)와 같은 숫자(생년월일 없음 · 그날 뒤 생년월일은 열째 칸)', () => {
    const { rows, age } = oneDayPeople()
    const classic = readUisFile(bookBytes(patientRows()), TODAY)
    if (classic.status !== 'read' || classic.read.kind !== 'visitPatients') throw new Error('옛 칸으로 못 읽음')

    const plan = planOf(drops([dayppl(span('2026-11-03'), rows)]))
    expect(ages(plan)).toHaveLength(1)
    const got = ageOn(plan, '2026-11-03')
    expect(got).toStrictEqual(age)
    expect(got).toStrictEqual(classic.read.payload)
    expect(got.bands[NO_BIRTH_AT]).toBe(4)
    expect(got.bands.reduce((a, b) => a + b, 0)).toBe(got.patients)
  })

  it('AC-11112.3: 환자 목록에 없거나 생년월일이 없는 환자도 열째 칸에 들어 칸 합 = 그날 환자 수(처방 기록 ∪ 환자별 수납 ∪ 날 정해진 환자 목록 줄)', () => {
    const plan = planOf(
      drops([
        dayppl(NOV, [who('880077', { birth: '1990-01-01' }), who('880078', { birth: null })]),
        rxlog(span(N(2)), [rx('880077', N(2), 'PT01'), rx('880078', N(2), 'PT01')]),
        paid(span(N(2)), [pay('880079', N(2), 5_000)]), // 환자 목록에 없는 환자
      ]),
    )
    const got = ageOn(plan, N(2))
    expect(got).toStrictEqual({ v: 1, patients: 3, newPatients: 0, bands: bandsAt([[3, 1], [NO_BIRTH_AT, 2]]), newBands: bandsAt([]) })
    expect(validateUisAgePayload(got)).toStrictEqual(got)
  })

  it('AC-11112.3: newBands = 그날 newMark 환자(TASK-7 peopleOf — 날 없는 신규 줄은 덩어리 안 첫 내원 날만)', () => {
    const plan = planOf(
      drops([
        dayppl(NOV, [who('880077', { birth: '2000-01-01', isNew: true }), who('880078', { birth: '1960-06-06' })]),
        rxlog(span(N(2), N(5)), [rx('880077', N(2), 'PT01'), rx('880077', N(5), 'PT01'), rx('880078', N(5), 'PT01')]),
      ]),
    )
    expect(ageOn(plan, N(2))).toStrictEqual({ v: 1, patients: 1, newPatients: 1, bands: bandsAt([[2, 1]]), newBands: bandsAt([[2, 1]]) })
    expect(ageOn(plan, N(5))).toStrictEqual({ v: 1, patients: 2, newPatients: 0, bands: bandsAt([[2, 1], [6, 1]]), newBands: bandsAt([]) })
  })

  it('AC-11112.3: 환자 목록이 덮은 날 가운데 환자가 0명인 날은 나이대 줄이 없고, 줄은 하루(from = to)이며 validateUisAgePayload를 지난다', () => {
    const plan = planOf(
      drops([
        dayppl(NOV, [who('880077'), who('880078')]),
        rxlog(span(N(1), N(30)), [rx('880077', N(2), 'PT01'), rx('880078', N(9), 'PT01'), rx('880077', N(9), 'PT01')]),
      ]),
    )
    expect(ages(plan).map((entry) => [entry.from, entry.to])).toStrictEqual([
      [N(2), N(2)],
      [N(9), N(9)],
    ])
    for (const entry of ages(plan)) expect(validateUisAgePayload(entry.payload)).toStrictEqual(entry.payload)
    expect(ageOn(plan, N(9)).patients).toBe(2)
  })

  it('AC-11112.3: 나이대 칸은 visitPatients.ts의 나이대 규칙(ageBandOf) 하나로 센다 — 두 벌이 따로 바뀔 수 없다', () => {
    vi.mocked(ageBandOf).mockClear()
    const plan = planOf(drops([dayppl(NOV, [who('880077', { birth: '1990-01-01' }), who('880078', { birth: null })]), rxlog(span(N(2)), [rx('880077', N(2), 'PT01'), rx('880078', N(2), 'PT01')])]))
    expect(ageOn(plan, N(2)).bands).toStrictEqual(bandsAt([[3, 1], [NO_BIRTH_AT, 1]]))
    expect(vi.mocked(ageBandOf).mock.calls).toEqual([
      ['1990-01-01', N(2)],
      [null, N(2)],
    ])
  })

  it('AC-11112.3: 환자 목록이 덮지 않은 날은 나이대 줄이 없다', () => {
    const plan = planOf(drops([dayppl(span(N(2)), [who('880077')]), rxlog(span(N(2), N(3)), [rx('880077', N(2), 'PT01'), rx('880077', N(3), 'PT01')])]))
    expect(ages(plan).map((entry) => entry.from)).toStrictEqual([N(2)])
  })
})

describe('AC-11112.4 이번 넣기로 새로 생기거나 바뀐 종류 · 날만 보내고, 보내는 값에 차트번호 · 이름 · 생년월일 · 동네 · 파일 이름이 없다', () => {
  const FIRST = (): UisMergeFileIn[] => [
    daysum(WEEK, [v(N(2), 2, 1), v(N(3), 1, 0)]),
    paysum(day(N(2)), revenue(N(2))),
    paid(span(N(3)), [pay('880077', N(3), 30_000)]),
    rxqty(NOVEMBER, rxPayload(10)),
    dayppl(NOV, [who('880077', { isNew: true }), who('000881')]),
    rxlog(span(N(2), N(3)), [rx('880077', N(2), 'PT01'), rx('000881', N(3), 'PT01')]),
  ]

  it('AC-11112.4: 같은 엑셀을 다시 넣으면 보낼 것이 없다', () => {
    const plan = planOf(drops(FIRST(), FIRST()))
    expect(plan).toStrictEqual({ stats: [], revenue: [], periods: [], refused: [] })
  })

  it('AC-11112.4: 한 날만 바뀌면 그 날(종류)만 보낸다', () => {
    const plan = planOf(drops(FIRST(), [daysum(day(N(3)), [v(N(3), 4, 0)]), paid(span(N(3)), [pay('880077', N(3), 44_000)])]))
    expect(plan.stats).toStrictEqual([{ files: [0], covered: span(N(3)), days: [toUisDayPayload(v(N(3), 4, 0))] }])
    expect(plan.revenue).toStrictEqual([{ files: [1], row: paidRevenueRow(N(3), [pay('880077', N(3), 44_000)]) }])
    expect(plan.periods).toStrictEqual([])
  })

  it('AC-11112.4: 환자별 수납만 바뀌고 그 날 매출 합계 줄이 그대로면 매출은 보내지 않는다', () => {
    const plan = planOf(drops(FIRST(), [paid(span(N(2)), [pay('880077', N(2), 70_000)])]))
    expect(plan.revenue).toStrictEqual([])
  })

  it('AC-11112.4: 계획 JSON에 가짜 차트번호 · 이름 · 생년월일 · 동네 · 진료실 · 보험 글이 없다', () => {
    const charts = ['880077', '000881', '880078', '880079']
    const people = [
      who('880077', { birth: '1990-01-01', isNew: true, area: '서울특별시 강남구 역삼동', room: '제1진료실' }),
      who('000881', { birth: '1985-05-05', area: '부산광역시 해운대구 우동', insurance: '자동차보험' }),
    ]
    const plan = planOf(
      drops([
        dayppl(NOV, people),
        rxlog(span(N(2), N(3)), [rx('880077', N(2), 'PT01', { patient: '홍길동', doctor: '원장 A' }), rx('000881', N(3), 'PT01', { patient: '김가짜' })]),
        paid(span(N(2), N(3)), [pay('880077', N(2), 30_000), pay('000881', N(3), 20_000)]),
        daysum(WEEK, [v(N(2), 1, 1), v(N(3), 1, 0)]),
      ]),
    )
    expect(ages(plan)).not.toHaveLength(0)
    expect(plan.revenue).not.toHaveLength(0)
    const text = JSON.stringify(plan)
    const banned = [
      ...charts,
      ...FAKE_TEXTS,
      '1990-01-01',
      '19900101',
      '1985-05-05',
      '19850505',
      '역삼동',
      '해운대구',
      '제1진료실',
      '자동차보험',
      '건강보험',
      '원장 A',
      '홍길동',
      '김가짜',
      '.xlsx',
    ]
    for (const value of banned) expect(text, value).not.toContain(value)
  })
})
