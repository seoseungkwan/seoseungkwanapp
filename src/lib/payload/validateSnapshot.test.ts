import { describe, expect, it } from 'vitest'
import type { ClinicReportNumbers } from '@/types/clinicReport'
import type { SnapshotKey, SnapshotPart, SnapshotSpan } from '@/types/snapshot'
import type {
  DoctorLines,
  DoctorRow,
  DoctorRxView,
  DoctorsView,
  DropoffLine,
  FreshWindow,
  MixRow,
  MixRowKind,
  MonthValue,
  PatientMix,
  PeriodValue,
  RxInterval,
  RxSplit,
  RxTimes,
  Split,
  VisitHours,
} from '@/types/stats'
import type { DoctorBreakdown, SunapRates } from '@/types/sunap'
import { jsonbBytes } from './jsonbText'
import { SNAPSHOT_PART_BYTES, validateSnapshotRow } from './validate'

// 통계 통째 저장본 한 줄 검사(spec stats-snapshot AC-4202.3~AC-4202.6). 원장님 이름·묶음·처방 코드·숫자는 모두 지어낸 값이다.
// 전화·주민번호·메일 모양은 소스에 통째로 쓰지 않는다(검문소가 막는다) — 조각을 이어 만든다
const phoneLike = () => ['010', '1234', '5678'].join('-')
const mailLike = () => ['someone', 'example.com'].join('@')

const G1 = 't0123456789abcdef'
const G2 = 'tfedcba9876543210'
const SIG = 's0123456789abcdef'
const AS_OF = '2026-12-02'
const SPAN: SnapshotSpan = { from: '2026-11-03', to: '2026-12-02', prevFrom: '2026-10-04', prevTo: '2026-11-02' }
const ALL_SPAN: SnapshotSpan = { from: '2026-06-01', to: '2026-12-02', prevFrom: null, prevTo: null }
const WIDE_SPAN: SnapshotSpan = { from: '2025-01-01', to: '2026-11-30', prevFrom: null, prevTo: null }

// ── 가짜 bit 몸 ──
const mixRow = (label: string, people: number, visits: number, kind: MixRowKind = 'row', previous: number | null = null): MixRow => ({
  label,
  people,
  visits,
  share: people / 40,
  kind,
  previous,
})

function mix(): PatientMix {
  return {
    total: { people: 40, visits: 55 },
    compared: true,
    age: [mixRow('20대', 3, 4, 'row', 1), mixRow('30대', 37, 50, 'row', 30), mixRow('생년월일 없음', 0, 1, 'none')],
    insurance: [mixRow('건강보험', 38, 52, 'row', 30), mixRow('의료급여', 2, 3, 'row', 0)],
    city: [mixRow('가나구', 30, 40, 'row', 25), mixRow('그 밖 3곳', 7, 10, 'rest'), mixRow('주소 없음', 3, 5, 'none')],
    town: [
      mixRow('다라동', 12, 15, 'row', 9),
      mixRow('마바동', 6, 8, 'row'),
      mixRow('그 밖 1,204곳', 19, 27, 'rest'),
      mixRow('동 없는 주소', 0, 0, 'noTown'),
      mixRow('주소 없음', 3, 5, 'none'),
    ],
  }
}

const hours = (): VisitHours => ({
  hours: [8, 9, 10],
  rows: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, openDays: weekday <= 5 ? 4 : 0, cells: weekday <= 5 ? [2, 5, 3] : [0, 0, 0] })),
  unknown: 1,
  peak: { weekday: 1, hour: 9, average: 1.25 },
})

const doctorRow = (label: string, patients: number, visits: number, amount: number): DoctorRow => ({
  label,
  patients,
  newPatients: 1,
  visits,
  amount,
  perVisit: visits > 0 ? Math.trunc(amount / visits) : null,
  share: 0.5,
})

const doctors = (): DoctorsView => ({
  kind: 'table',
  rows: [doctorRow('김원장', 20, 30, 1_500_000), doctorRow('진료의 미지정', 2, 0, -20_000)],
  total: doctorRow('합계', 22, 30, 1_480_000),
})

const RATES: SunapRates = { visits: 10, first_n: 2, d90_n: 1, ret_n: 7, block_n: 3, pt_n: 4, first_block: 1, d90_block: 0, ret_block: 2 }
const breakdown = (): DoctorBreakdown => ({
  rows: [
    { code: 'D01', label: '김원장', rates: { ...RATES } },
    { code: null, label: '진료의 미지정', rates: { ...RATES } },
  ],
  total: { ...RATES },
})

const period = (): PeriodValue => ({
  from: '2026-11-03',
  to: '2026-12-02',
  n: 6,
  average: 120_000,
  times: 2.5,
  perVisit: 48_000,
  lines: [
    { groups: [G1], n: 3, average: 100_000 },
    { groups: [], n: 2, average: 50_000 },
    { groups: null, n: 1, average: -3_000 },
  ],
})

const bitBody = () => ({
  v: 1,
  mix: { all: mix(), new: mix() },
  hours: hours(),
  doctors: doctors(),
  sunap: { ...RATES },
  sunapDoctors: breakdown(),
  period: period(),
  checks: { noChart: 0, duplicate: 1, noFirst: 2 },
})

// ── 가짜 split·rx 몸 ──
const split = (): RxSplit => ({
  from: SPAN.from,
  to: SPAN.to,
  visits: 50,
  patients: 40,
  newPatients: 6,
  returning: 34,
  lines: [
    { code: 'MT20', label: '도수치료 20분', newPatients: 2, returning: 10, total: 12 },
    { code: '641900051', label: '', newPatients: 0, returning: 1, total: 1 },
  ],
  invalidCodes: 0,
})

const DOCS = ['김원장', '이원장']
const MONTHS = ['2026-11', '2026-12']
const per = (a = 0, b = 0): number[] => [a, b]
const split2 = (a = 1, b = 0): Split<number[]> => ({
  sum: per(a, b),
  week: Array.from({ length: 7 }, () => per()),
  month: MONTHS.map((key) => ({ key, value: per(a, b) })),
})
const oneInterval = (): RxInterval => ({ counted: per(2, 1), d7: per(1, 0), d14: per(1, 0), d30: per(2, 1), days: per(9, 4) })
const interval = (): Split<RxInterval> => ({
  sum: oneInterval(),
  week: Array.from({ length: 7 }, oneInterval),
  month: MONTHS.map((key) => ({ key, value: oneInterval() })),
})
const times = (): RxTimes => ({ patients: per(2, 1), times: [per(1, 1), per(1, 0), per(), per()], sum: per(3, 1) })
const window = (): FreshWindow => ({ cohort: split2(3, 1), within: split2(1, 0) })

function doctorRx(): DoctorRxView {
  return {
    kind: 'ready',
    doctors: [...DOCS],
    visits: split2(10, 4),
    bases: [
      {
        key: G1,
        with: [G2],
        base: split2(5, 2),
        withCounts: [split2(1, 0)],
        only: split2(4, 2),
        interval: { visit: interval(), base: interval() },
        waiting: 1,
        times: { visit: times(), base: times() },
      },
    ],
    fresh: [
      { line: null, d7: window(), d14: window(), d30: window() },
      { line: 0, d7: window(), d14: window(), d30: window() },
    ],
    compare: [{ key: G1, counts: split2(5, 2), codes: [{ code: 'INJA', counts: per(3, 1) }] }],
    dose: [
      {
        line: 0,
        n: split2(2, 1),
        q: { sum: [1.5, null], week: Array.from({ length: 7 }, () => [0, null]), month: MONTHS.map((key) => ({ key, value: [1.5, null] })) },
      },
    ],
    hasDose: true,
  }
}

const lines = (): DoctorLines => ({ fresh: [{ name: '주사', codes: ['INJA', 'INJB'] }], dose: [{ name: 'INJA', codes: ['INJA'] }] })

// ── 가짜 wide·report 몸 ──
const DROP: DropoffLine = { group: G1, n: 10, atLeast: [10, 6, 4, 3, 2, 1], ten: 0, once: 4, average: 2.6, drop: 1 }
const monthValue = (month: string, to: string): MonthValue => ({
  month,
  to,
  n: 4,
  average: 90_000,
  times: 1.5,
  perVisit: 60_000,
  lines: [{ groups: [G1, G2], n: 4, average: 90_000 }],
})
const wideBody = () => ({ v: 1, dropoff: [{ ...DROP }, { ...DROP, group: G2 }], values: [monthValue('2026-10', '2026-10-31'), monthValue('2026-11', '2026-11-30')] })

// 도우미 helper/src/Precheck.Core/Stats/StatsReport.cs의 Notes.Add 글 그대로(104·106자가 넘는 글이 있다)
const COMMON_NOTES = [
  '총환은 취소·제외 기록을 뺀 외래 내원 건수입니다. 같은 환자의 추가 접수도 포함합니다.',
  '신환은 같은 병원 보유 이력의 유효 외래·입원 첫 내원이 조회 기간에 있는 환자 수이며, 재진은 총내원에서 신환을 뺀 건수입니다. 이관 전·삭제된 과거 기록은 확인할 수 없습니다.',
]
const TAIL_NOTES = [
  'LA 코드는 실제 LA 접두어 코드별 유효 처방행 수입니다. 횟수·수량을 곱한 값이 아닙니다.',
  '금액은 외래환자경영통계의 회계일 기준 정상수납·미수입금 조건으로 집계합니다. 환불·변경수납·예치금 또는 연결 중복이 있는 기간도 같은 조건으로 집계해 비트 원본 통계와 다를 수 있습니다.',
  '입금액은 선택 기간 정상수납과 미수입금 합계입니다. 현금·카드·계좌 구분을 유지하고 현금영수증 발급 기록·미수발생은 입금액에 중복 반영하지 않습니다. 미수상각은 입금액에서 차감하지 않습니다.',
  '건당진료비는 총진료비÷총내원건수로 계산합니다. 원본 통계의 수납액 기준 건당 지표와 다를 수 있습니다.',
]
const DAILY_NOTES = [...COMMON_NOTES, '일일 치료는 치료별 차트번호 중복을 제거한 환자 수입니다.', ...TAIL_NOTES, '조회는 DB의 기존 스냅샷 격리를 사용했습니다.']
const MONTH_NOTES = [
  ...COMMON_NOTES,
  '월간 치료는 유효 처방행 수입니다. 동일 환자의 여러 처방을 각각 셉니다.',
  ...TAIL_NOTES,
  '조회시점의 자료입니다. 조회 중 변경된 기록은 다음 조회 결과에 반영될 수 있습니다.',
  '월중 집계: 선택한 달의 1일부터 오늘까지 집계했습니다.',
]

const reportSet = (period: string, notes: string[]): Extract<ClinicReportNumbers, { ok: true }> => ({
  ok: true,
  period,
  totalVisits: 50,
  newPatients: 6,
  returnPatients: 44,
  totalAmount: 2_000_000,
  insurerAmount: 1_200_000,
  noncoveredAmount: 300_000,
  cashAmount: 100_000,
  cardAmount: 350_000,
  transferAmount: -10_000,
  treatments: { manual: 3, eswt: 1, carm: 0, sono: 2, cryo: 0 },
  laCodes: [{ code: 'LA123', count: 4 }],
  financeUnconfirmed: false,
  notes: [...notes],
})
const reportBody = () => ({ v: 1, daily: [reportSet(AS_OF, DAILY_NOTES)], monthly: [reportSet('2026-12', MONTH_NOTES), reportSet('2026-11', MONTH_NOTES.slice(0, 8))] })

// ── 줄 ──
type Row = { key: string; part: string; asOf: string; span: SnapshotSpan; sig: string; body: unknown }
const row = (key: SnapshotKey, part: SnapshotPart, body: unknown, span: SnapshotSpan = SPAN, asOf = AS_OF): Row => ({ key, part, asOf, span: { ...span }, sig: SIG, body })
const bitRow = () => row('q30d', 'bit', bitBody())
const splitRow = () => row('q30d', 'split', { v: 1, split: split() })
const rxRow = () => row('q30d', 'rx', { v: 1, doctorRx: doctorRx(), lines: lines() })
const wideRow = () => row('all', 'wide', wideBody(), WIDE_SPAN, '2026-11-30')
const reportRow = () => row('all', 'report', reportBody(), ALL_SPAN)

// 깊은 복사본의 path 자리를 바꾼다(DELETE면 열쇠를 뺀다)
const DELETE = Symbol('delete')
type Path = (string | number)[]
function setAt<T>(value: T, path: Path, next: unknown): T {
  const copy = structuredClone(value) as Record<string | number, unknown>
  let at = copy
  for (const key of path.slice(0, -1)) at = at[key] as Record<string | number, unknown>
  const last = path[path.length - 1]!
  if (next === DELETE) delete at[last]
  else at[last] = next
  return copy as T
}

type Case = [string, Path, unknown]
const rejects = (make: () => Row, cases: Case[]) =>
  it.each(cases)('%s → null', (_name, path, next) => {
    expect(validateSnapshotRow(setAt(make(), path, next))).toBeNull()
  })

// slots개 글자 칸에 extra 글자를 앞 칸부터 cap까지 나눠 채운다. 한 글자(ASCII)는 jsonb 글에서 1바이트다
function spread(slots: number, cap: number, extra: number): number[] {
  if (extra > slots * cap) throw new Error('칸이 모자람')
  return Array.from({ length: slots }, (_, i) => Math.max(0, Math.min(cap, extra - i * cap)))
}
function exactBody(make: (pads: number[]) => unknown, slots: number, cap: number, bytes: number): unknown {
  const base = jsonbBytes(make(spread(slots, cap, 0)))
  if (base > bytes) throw new Error('바탕이 너무 큼')
  const body = make(spread(slots, cap, bytes - base))
  expect(jsonbBytes(body)).toBe(bytes)
  return body
}
const pad = (head: string, n: number) => `${head}${'x'.repeat(n)}`

describe('AC-4202.3 줄 모양 · 기간 열쇠와 칸 짝 · 날짜 · span · sig · v', () => {
  it('AC-4202.3 맞는 다섯 칸 줄은 같은 값의 새 객체로 지난다', () => {
    for (const make of [bitRow, splitRow, rxRow, wideRow, reportRow]) {
      const value = make()
      const checked = validateSnapshotRow(value)
      expect(checked).toEqual(value)
      expect(checked).not.toBe(value)
      expect(checked!.body).not.toBe(value.body)
    }
  })

  it('AC-4202.3 정해 둔 열쇠만 남긴다(몸 안에 undefined 열쇠는 빼고)', () => {
    const value = setAt(reportRow(), ['body', 'daily', 0, 'financeUnconfirmedReason'], undefined)
    const checked = validateSnapshotRow(value)
    expect(checked).not.toBeNull()
    expect(Object.keys((checked!.body as { daily: object[] }).daily[0]!)).not.toContain('financeUnconfirmedReason')
  })

  it('AC-4202.3 m 열쇠는 아무 해의 그 번호 달 1일부터면 지난다', () => {
    const span = { from: '2025-11-01', to: '2025-11-30', prevFrom: '2025-10-01', prevTo: '2025-10-31' }
    expect(validateSnapshotRow(row('m11', 'bit', bitBody(), span, '2026-11-30'))).not.toBeNull()
    expect(validateSnapshotRow(row('m11', 'split', { v: 1, split: null }, span, '2026-11-30'))).not.toBeNull()
  })

  it.each([
    ['all', 'bit'],
    ['all', 'split'],
    ['all', 'rx'],
    ['q30d', 'wide'],
    ['q30d', 'report'],
    ['m11', 'wide'],
    ['q12m', 'report'],
  ] as const)('AC-4202.3 기간 열쇠 %s와 칸 %s는 짝이 아니라 null', (key, part) => {
    const body = part === 'bit' ? bitBody() : part === 'wide' ? wideBody() : part === 'report' ? reportBody() : { v: 1, split: null }
    const span = key === 'all' ? ALL_SPAN : SPAN
    expect(validateSnapshotRow(row(key, part, body, span))).toBeNull()
  })

  it('AC-4202.3 값이 객체가 아니면 null', () => {
    for (const value of [null, undefined, 1, 'row', [bitRow()]]) expect(validateSnapshotRow(value)).toBeNull()
  })

  describe('AC-4202.3 틀린 줄', () => {
    rejects(bitRow, [
      ['AC-4202.3 줄 열쇠가 하나 더', ['hospital_id'], 'x'],
      ['AC-4202.3 줄 열쇠 sig가 없음', ['sig'], DELETE],
      ['AC-4202.3 updatedAt을 붙인 줄', ['updatedAt'], '2026-12-03T00:00:00Z'],
      ['AC-4202.3 모르는 기간 열쇠', ['key'], 'm13'],
      ['AC-4202.3 모르는 칸', ['part'], 'all'],
      ['AC-4202.3 asOf가 날짜가 아님', ['asOf'], '2026-12-32'],
      ['AC-4202.3 asOf가 2020-01-01보다 앞(DB 검사)', ['asOf'], '2019-12-31'],
      ['AC-4202.3 span 열쇠가 하나 더', ['span', 'days'], 30],
      ['AC-4202.3 span from > to', ['span', 'from'], '2026-12-03'],
      ['AC-4202.3 span to > asOf', ['span', 'to'], '2026-12-03'],
      ['AC-4202.3 prevFrom만 null', ['span', 'prevFrom'], null],
      ['AC-4202.3 prevTo만 null', ['span', 'prevTo'], null],
      ['AC-4202.3 prevFrom > prevTo', ['span', 'prevFrom'], '2026-11-03'],
      ['AC-4202.3 prevTo가 날짜가 아님', ['span', 'prevTo'], '2026-11'],
      ['AC-4202.3 sig 16진 15자', ['sig'], 's0123456789abcde'],
      ['AC-4202.3 sig 대문자', ['sig'], 's0123456789ABCDEF'],
      ['AC-4202.3 sig 앞 글자가 t', ['sig'], 't0123456789abcdef'],
      ['AC-4202.3 body v = 2', ['body', 'v'], 2],
      ['AC-4202.3 body v 없음', ['body', 'v'], DELETE],
      ['AC-4202.3 body가 배열', ['body'], []],
    ])
  })

  it('AC-4202.3 all 열쇠는 prevFrom·prevTo가 둘 다 null이어야 한다', () => {
    expect(validateSnapshotRow(row('all', 'report', reportBody(), { ...ALL_SPAN, prevFrom: '2026-05-01', prevTo: '2026-05-31' }))).toBeNull()
  })

  it('AC-4202.3 빠른 열쇠·m 열쇠는 prevFrom·prevTo가 null이면 안 된다', () => {
    expect(validateSnapshotRow(row('q30d', 'bit', bitBody(), { ...SPAN, prevFrom: null, prevTo: null }))).toBeNull()
  })

  it('AC-4202.3 m 열쇠의 from이 그 번호 달 1일이 아니면 null', () => {
    const asOf = '2026-11-30'
    expect(validateSnapshotRow(row('m11', 'bit', bitBody(), { from: '2026-11-02', to: '2026-11-30', prevFrom: '2026-10-01', prevTo: '2026-10-31' }, asOf))).toBeNull()
    expect(validateSnapshotRow(row('m10', 'bit', bitBody(), { from: '2026-11-01', to: '2026-11-30', prevFrom: '2026-10-01', prevTo: '2026-10-31' }, asOf))).toBeNull()
  })
})

describe('AC-4202.3 칸마다 크기 한도(jsonbBytes, 한도 N바이트는 지나고 N + 1바이트는 걸린다)', () => {
  it('AC-4202.3 한도는 bit 131,072 · split 262,144 · rx 1,048,576 · wide 65,536 · report 32,768바이트', () => {
    expect(SNAPSHOT_PART_BYTES).toEqual({ bit: 131_072, split: 262_144, rx: 1_048_576, wide: 65_536, report: 32_768 })
  })

  // bit: 신환 1명당 줄 50개 × 묶음 열쇠 40개(열쇠 1~64자)
  const bitPadded = (pads: number[]) => ({
    ...bitBody(),
    period: {
      ...period(),
      lines: Array.from({ length: 50 }, (_, i) => ({ groups: Array.from({ length: 40 }, (_, j) => pad('t', pads[i * 40 + j]!)), n: 1, average: 1 })),
    },
  })
  // split: 처방 줄 2,000개(이름 1~100자)
  const splitPadded = (pads: number[]) => ({
    v: 1,
    split: { ...split(), lines: pads.map((n, i) => ({ code: `C${i}`, label: pad('a', n), newPatients: 0, returning: 0, total: 0 })) },
  })
  // rx: 원장님 한 분, 처방 비교 묶음 셋 × 코드 4,000개(코드 1~100자)
  const rxPadded = (pads: number[]) => {
    const empty = (): Split<number[]> => ({ sum: [0], week: Array.from({ length: 7 }, () => [0]), month: [] })
    const doctorRx: DoctorRxView = {
      kind: 'ready',
      doctors: ['김원장'],
      visits: empty(),
      bases: [],
      fresh: [],
      compare: [G1, G2, 't1111111111111111'].map((key, g) => ({
        key,
        counts: empty(),
        codes: Array.from({ length: 4000 }, (_, i) => ({ code: pad('C', pads[g * 4000 + i]!), counts: [0] })),
      })),
      dose: [],
      hasDose: false,
    }
    return { v: 1, doctorRx, lines: { fresh: [], dose: [] } }
  }
  // wide: 몇 번까지 받나 500줄(묶음 열쇠 5~64자, 겹치지 않음)
  const widePadded = (pads: number[]) => ({
    v: 1,
    dropoff: pads.map((n, i) => ({ ...DROP, group: pad(`t${String(i).padStart(4, '0')}`, n) })),
    values: null,
  })
  // report: 세 벌 × LA 코드 100개(코드 2~100자)
  const reportPadded = (pads: number[]) => {
    const set = (period: string, k: number): ClinicReportNumbers => ({
      ...reportSet(period, []),
      laCodes: Array.from({ length: 100 }, (_, i) => ({ code: pad('LA', pads[k * 100 + i]!), count: 1 })),
    })
    return { v: 1, daily: [set(AS_OF, 0)], monthly: [set('2026-12', 1), set('2026-11', 2)] }
  }

  const cases: [SnapshotPart, SnapshotKey, SnapshotSpan, string, (pads: number[]) => unknown, number, number][] = [
    ['bit', 'q30d', SPAN, AS_OF, bitPadded, 2000, 63],
    ['split', 'q30d', SPAN, AS_OF, splitPadded, 2000, 99],
    ['rx', 'q30d', SPAN, AS_OF, rxPadded, 12000, 99],
    ['wide', 'all', WIDE_SPAN, '2026-11-30', widePadded, 500, 59],
    ['report', 'all', ALL_SPAN, AS_OF, reportPadded, 300, 98],
  ]

  it.each(cases)('AC-4202.3 %s 칸: 한도 바이트 몸은 지나고 한 바이트 넘으면 null', (part, key, span, asOf, make, slots, cap) => {
    const limit = SNAPSHOT_PART_BYTES[part]
    const atLimit = exactBody(make, slots, cap, limit)
    const over = exactBody(make, slots, cap, limit + 1)
    expect(validateSnapshotRow(row(key, part, atLimit, span, asOf))).not.toBeNull()
    expect(validateSnapshotRow(row(key, part, over, span, asOf))).toBeNull()
  })
})

describe('AC-4202.4 bit 칸 몸', () => {
  it('AC-4202.4 sunap·sunapDoctors·period가 null이어도 지나고, 원장님이 한 분이면 doctors single', () => {
    const body = { ...bitBody(), sunap: null, sunapDoctors: null, period: null, doctors: { kind: 'single' } }
    expect(validateSnapshotRow(row('q30d', 'bit', body))).not.toBeNull()
  })

  it('AC-4202.4 연령대·보험 줄은 5명 미만도 받고, 동네 rest·none·noTown 줄은 명 수 한도가 없다', () => {
    const checked = validateSnapshotRow(bitRow())
    const body = checked!.body as ReturnType<typeof bitBody>
    expect(body.mix.all.age[0]!.people).toBe(3)
    expect(body.mix.all.insurance[1]!.people).toBe(2)
    expect(body.mix.all.town[3]!.people).toBe(0)
  })

  it('AC-4202.4 신환 1명당: n 0이면 lines [], 금액은 음수도 받음, 5명 미만 줄도 받음', () => {
    const empty = { ...period(), n: 0, average: 0, times: 0, perVisit: 0, lines: [] }
    expect(validateSnapshotRow(row('q30d', 'bit', { ...bitBody(), period: empty }))).not.toBeNull()
    const refund = { ...period(), average: -1_000, perVisit: -500 }
    expect(validateSnapshotRow(row('q30d', 'bit', { ...bitBody(), period: refund }))).not.toBeNull()
  })

  describe('AC-4202.4 틀린 bit 몸', () => {
    const mixAll: Path = ['body', 'mix', 'all']
    rejects(bitRow, [
      ['AC-4202.4 몸 열쇠가 하나 더', ['body', 'dropoff'], []],
      ['AC-4202.4 checks 없음', ['body', 'checks'], DELETE],
      ['AC-4202.4 sunap 없음(null이 아니라 빠짐)', ['body', 'sunap'], DELETE],
      ['AC-4202.4 mix에 new 없음', ['body', 'mix', 'new'], DELETE],
      ['AC-4202.4 환자 구성 total 명이 음수', [...mixAll, 'total', 'people'], -1],
      ['AC-4202.4 환자 구성 compared가 참/거짓 아님', [...mixAll, 'compared'], 'yes'],
      ['AC-4202.4 줄 라벨이 전화 모양', [...mixAll, 'insurance', 0, 'label'], phoneLike()],
      ['AC-4202.4 줄 라벨이 101자', [...mixAll, 'age', 0, 'label'], '가'.repeat(101)],
      ['AC-4202.4 줄 명이 소수', [...mixAll, 'age', 0, 'people'], 1.5],
      ['AC-4202.4 줄 건이 음수', [...mixAll, 'age', 0, 'visits'], -1],
      ['AC-4202.4 share > 1', [...mixAll, 'age', 0, 'share'], 1.2],
      ['AC-4202.4 share < 0', [...mixAll, 'age', 0, 'share'], -0.1],
      ['AC-4202.4 모르는 줄 종류', [...mixAll, 'age', 0, 'kind'], 'other'],
      ['AC-4202.4 rest 줄에 previous 수', [...mixAll, 'city', 1, 'previous'], 3],
      ['AC-4202.4 none 줄에 previous 수', [...mixAll, 'age', 2, 'previous'], 0],
      ['AC-4202.4 row 줄 previous가 음수', [...mixAll, 'age', 0, 'previous'], -1],
      ['AC-4202.4 구·시 row 줄이 4명', [...mixAll, 'city', 0, 'people'], 4],
      ['AC-4202.4 동 row 줄이 4명', ['body', 'mix', 'new', 'town', 1, 'people'], 4],
      ['AC-4202.4 rest 줄 라벨이 그 밖 N곳이 아님', [...mixAll, 'town', 2, 'label'], '나머지'],
      ['AC-4202.4 rest 줄 라벨 N이 없음', [...mixAll, 'city', 1, 'label'], '그 밖 곳'],
      ['AC-4202.4 연령대 21줄', [...mixAll, 'age'], Array.from({ length: 21 }, () => mixRow('30대', 1, 1))],
      ['AC-4202.4 구·시 21줄', [...mixAll, 'city'], Array.from({ length: 21 }, () => mixRow('가나구', 5, 5))],
      ['AC-4202.4 시가 24시', ['body', 'hours', 'hours', 2], 24],
      ['AC-4202.4 시가 오름차례가 아님', ['body', 'hours', 'hours'], [9, 8, 10]],
      ['AC-4202.4 요일이 8', ['body', 'hours', 'rows', 6, 'weekday'], 8],
      ['AC-4202.4 요일 줄 칸 수가 시 수와 다름', ['body', 'hours', 'rows', 0, 'cells'], [1, 2]],
      ['AC-4202.4 요일 칸이 음수', ['body', 'hours', 'rows', 0, 'cells', 0], -1],
      ['AC-4202.4 문 연 날이 소수', ['body', 'hours', 'rows', 0, 'openDays'], 0.5],
      ['AC-4202.4 시각 모름이 음수', ['body', 'hours', 'unknown'], -1],
      ['AC-4202.4 가장 붐빈 칸 요일 0', ['body', 'hours', 'peak', 'weekday'], 0],
      ['AC-4202.4 가장 붐빈 칸 평균이 무한', ['body', 'hours', 'peak', 'average'], Infinity],
      ['AC-4202.4 원장님 종류를 모름', ['body', 'doctors', 'kind'], 'many'],
      ['AC-4202.4 원장님 이름이 메일 모양', ['body', 'doctors', 'rows', 0, 'label'], mailLike()],
      ['AC-4202.4 원장님 매출이 소수', ['body', 'doctors', 'rows', 0, 'amount'], 1.5],
      ['AC-4202.4 원장님 실환자가 음수', ['body', 'doctors', 'rows', 0, 'patients'], -1],
      ['AC-4202.4 건당 진료비가 소수', ['body', 'doctors', 'rows', 0, 'perVisit'], 10.5],
      ['AC-4202.4 비중이 글자', ['body', 'doctors', 'total', 'share'], '50%'],
      ['AC-4202.4 합계 줄 없음', ['body', 'doctors', 'total'], DELETE],
      ['AC-4202.4 Block 전환 Block 합이 맞지 않음', ['body', 'sunap', 'block_n'], 9],
      ['AC-4202.4 sunap 없이 sunapDoctors', ['body', 'sunap'], null],
      ['AC-4202.4 원장님별 Block 코드가 전화 모양', ['body', 'sunapDoctors', 'rows', 0, 'code'], phoneLike()],
      ['AC-4202.4 원장님별 Block 아홉 칸이 틀림', ['body', 'sunapDoctors', 'rows', 0, 'rates', 'visits'], 11],
      ['AC-4202.4 신환 1명당 from > to', ['body', 'period', 'from'], '2026-12-03'],
      ['AC-4202.4 신환 1명당 n 0인데 줄 있음', ['body', 'period', 'n'], 0],
      ['AC-4202.4 신환 1명당 평균이 소수', ['body', 'period', 'average'], 1.5],
      ['AC-4202.4 신환 1명당 내원 횟수가 음수', ['body', 'period', 'times'], -1],
      ['AC-4202.4 신환 1명당 내원 횟수가 무한', ['body', 'period', 'times'], Infinity],
      ['AC-4202.4 받은 치료 줄 인원 0', ['body', 'period', 'lines', 0, 'n'], 0],
      ['AC-4202.4 받은 치료 줄 묶음 열쇠 모양이 틀림', ['body', 'period', 'lines', 0, 'groups'], ['t 1']],
      ['AC-4202.4 받은 치료 줄 평균이 소수', ['body', 'period', 'lines', 0, 'average'], 0.5],
      ['AC-4202.4 받은 치료 51줄', ['body', 'period', 'lines'], Array.from({ length: 51 }, () => ({ groups: null, n: 1, average: 1 }))],
      ['AC-4202.4 확인 건수가 음수', ['body', 'checks', 'noFirst'], -1],
      ['AC-4202.4 확인 건수 열쇠가 하나 더', ['body', 'checks', 'other'], 0],
    ])
  })
})

describe('AC-4202.5 split·rx 칸 몸', () => {
  it('AC-4202.5 split null도 지난다', () => {
    expect(validateSnapshotRow(row('q30d', 'split', { v: 1, split: null }))).not.toBeNull()
  })

  it('AC-4202.5 원장님별 진료 one도 지난다', () => {
    expect(validateSnapshotRow(row('q30d', 'rx', { v: 1, doctorRx: { kind: 'one' }, lines: { fresh: [], dose: [] } }))).not.toBeNull()
  })

  it('AC-4202.5 처방 2,000줄은 지나고 2,001줄은 null', () => {
    const many = (n: number) => ({ v: 1, split: { ...split(), lines: Array.from({ length: n }, (_, i) => ({ code: `C${i}`, label: '', newPatients: 0, returning: 0, total: 0 })) } })
    expect(validateSnapshotRow(row('q30d', 'split', many(2000)))).not.toBeNull()
    expect(validateSnapshotRow(row('q30d', 'split', many(2001)))).toBeNull()
  })

  describe('AC-4202.5 틀린 split 몸', () => {
    rejects(splitRow, [
      ['AC-4202.5 몸 열쇠가 하나 더', ['body', 'days'], []],
      ['AC-4202.5 from이 span.from과 다름', ['body', 'split', 'from'], '2026-11-04'],
      ['AC-4202.5 to가 span.to와 다름', ['body', 'split', 'to'], '2026-12-01'],
      ['AC-4202.5 내원이 음수', ['body', 'split', 'visits'], -1],
      ['AC-4202.5 빠진 코드 수가 소수', ['body', 'split', 'invalidCodes'], 0.5],
      ['AC-4202.5 처방 코드가 전화 모양', ['body', 'split', 'lines', 0, 'code'], phoneLike()],
      ['AC-4202.5 처방 코드가 빈 글자', ['body', 'split', 'lines', 0, 'code'], ''],
      ['AC-4202.5 처방 이름이 메일 모양', ['body', 'split', 'lines', 0, 'label'], mailLike()],
      ['AC-4202.5 처방 줄 합계가 음수', ['body', 'split', 'lines', 0, 'total'], -1],
      ['AC-4202.5 처방 줄 열쇠가 하나 더', ['body', 'split', 'lines', 0, 'name'], 'x'],
    ])
  })

  describe('AC-4202.5 틀린 rx 몸', () => {
    const view: Path = ['body', 'doctorRx']
    rejects(rxRow, [
      ['AC-4202.5 몸에 lines 없음', ['body', 'lines'], DELETE],
      ['AC-4202.5 모르는 종류', [...view, 'kind'], 'many'],
      ['AC-4202.5 원장님 이름이 전화 모양', [...view, 'doctors', 0], phoneLike()],
      ['AC-4202.5 칸 길이가 원장님 수와 다름', [...view, 'visits', 'sum'], [1]],
      ['AC-4202.5 요일 칸이 6개', [...view, 'visits', 'week'], Array.from({ length: 6 }, () => per())],
      ['AC-4202.5 달 칸 열쇠가 달이 아님', [...view, 'visits', 'month', 0, 'key'], '2026-13'],
      ['AC-4202.5 수가 음수', [...view, 'bases', 0, 'base', 'sum', 0], -1],
      ['AC-4202.5 수가 소수', [...view, 'bases', 0, 'only', 'week', 0, 1], 0.5],
      ['AC-4202.5 기준 묶음 열쇠 모양이 틀림', [...view, 'bases', 0, 'key'], 't 1'],
      ['AC-4202.5 함께 본 묶음 열쇠 모양이 틀림', [...view, 'bases', 0, 'with', 0], ''],
      ['AC-4202.5 함께 본 칸 수가 with와 다름', [...view, 'bases', 0, 'withCounts'], []],
      ['AC-4202.5 간격 칸 길이가 틀림', [...view, 'bases', 0, 'interval', 'visit', 'sum', 'd7'], [1, 2, 3]],
      ['AC-4202.5 기다림이 음수', [...view, 'bases', 0, 'waiting'], -1],
      ['AC-4202.5 몇 번 왔나 칸이 셋', [...view, 'bases', 0, 'times', 'base', 'times'], [per(), per(), per()]],
      ['AC-4202.5 신환 재방문 줄 번호 = 만든 신환 줄 수', [...view, 'fresh', 1, 'line'], 1],
      ['AC-4202.5 신환 재방문 줄 번호가 음수', [...view, 'fresh', 1, 'line'], -1],
      ['AC-4202.5 신환 재방문 창 칸이 틀림', [...view, 'fresh', 0, 'd30', 'within', 'sum'], [1]],
      ['AC-4202.5 처방 비교 코드가 메일 모양', [...view, 'compare', 0, 'codes', 0, 'code'], mailLike()],
      ['AC-4202.5 처방 비교 코드 건수 칸 길이가 틀림', [...view, 'compare', 0, 'codes', 0, 'counts'], [1]],
      ['AC-4202.5 총투여량 줄 번호 = 만든 양 줄 수', [...view, 'dose', 0, 'line'], 1],
      ['AC-4202.5 총투여량 양이 음수', [...view, 'dose', 0, 'q', 'sum', 0], -1],
      ['AC-4202.5 총투여량 양이 무한', [...view, 'dose', 0, 'q', 'sum', 0], Infinity],
      ['AC-4202.5 총투여량 양이 글자', [...view, 'dose', 0, 'q', 'month', 0, 'value', 1], '1'],
      ['AC-4202.5 hasDose가 참/거짓 아님', [...view, 'hasDose'], 1],
      ['AC-4202.5 만든 줄 이름이 41자', ['body', 'lines', 'fresh', 0, 'name'], '가'.repeat(41)],
      ['AC-4202.5 만든 줄 코드가 전화 모양', ['body', 'lines', 'dose', 0, 'codes', 0], phoneLike()],
      ['AC-4202.5 만든 줄 코드가 없음', ['body', 'lines', 'dose', 0, 'codes'], []],
      ['AC-4202.5 만든 줄 열쇠가 하나 더', ['body', 'lines', 'fresh', 0, 'kind'], 'fresh'],
    ])
  })

  it('AC-4202.5 총투여량 양은 0 이상 유한 수 또는 null', () => {
    const value = setAt(rxRow(), ['body', 'doctorRx', 'dose', 0, 'q', 'sum'], [0, 12.345])
    expect(validateSnapshotRow(value)).not.toBeNull()
  })
})

describe('AC-4202.6 wide·report 칸 몸', () => {
  it('AC-4202.6 wide의 dropoff·values가 null이어도 지난다', () => {
    expect(validateSnapshotRow(row('all', 'wide', { v: 1, dropoff: null, values: null }, WIDE_SPAN, '2026-11-30'))).not.toBeNull()
  })

  it('AC-4202.6 values는 25달까지', () => {
    const months = (n: number) =>
      Array.from({ length: n }, (_, i) => {
        const month = `${2024 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`
        return monthValue(month, `${month}-01`)
      })
    expect(validateSnapshotRow(row('all', 'wide', { v: 1, dropoff: null, values: months(25) }, WIDE_SPAN, '2026-11-30'))).not.toBeNull()
    expect(validateSnapshotRow(row('all', 'wide', { v: 1, dropoff: null, values: months(26) }, WIDE_SPAN, '2026-11-30'))).toBeNull()
  })

  describe('AC-4202.6 틀린 wide 몸', () => {
    rejects(wideRow, [
      ['AC-4202.6 몸 열쇠가 하나 더', ['body', 'period'], null],
      ['AC-4202.6 몇 번까지 받나 같은 묶음 두 번', ['body', 'dropoff', 1, 'group'], G1],
      ['AC-4202.6 몇 번까지 받나 줄이 틀림(1회만 ≠ 1회 − 2회)', ['body', 'dropoff', 0, 'once'], 3],
      ['AC-4202.6 몇 번까지 받나 대상 0', ['body', 'dropoff', 0, 'n'], 0],
      ['AC-4202.6 달이 오름차례가 아님', ['body', 'values', 1, 'month'], '2026-09'],
      ['AC-4202.6 같은 달 두 번', ['body', 'values', 1, 'month'], '2026-10'],
      ['AC-4202.6 to가 그 달 밖', ['body', 'values', 0, 'to'], '2026-11-01'],
      ['AC-4202.6 달 모양이 틀림', ['body', 'values', 0, 'month'], '2026-10-01'],
      ['AC-4202.6 n 0인데 줄 있음', ['body', 'values', 0, 'n'], 0],
      ['AC-4202.6 1명당 평균이 소수', ['body', 'values', 0, 'average'], 0.5],
      ['AC-4202.6 받은 치료 줄 인원 0', ['body', 'values', 0, 'lines', 0, 'n'], 0],
    ])
  })

  it('AC-4202.6 도우미가 주는 notes 글(StatsReport.cs Notes.Add 그대로)로 만든 보고 줄이 지난다', () => {
    expect(DAILY_NOTES.some((note) => note.length > 100)).toBe(true)
    expect(validateSnapshotRow(reportRow())).toEqual(reportRow())
  })

  it('AC-4202.6 ok:false 벌(period·reason)과 financeUnconfirmedReason이 있는 벌도 지난다', () => {
    const value = setAt(reportRow(), ['body', 'monthly', 1], { ok: false, period: '2026-11', reason: 'invalid_aggregate' })
    expect(validateSnapshotRow(value)).not.toBeNull()
    const reason = setAt(reportRow(), ['body', 'daily', 0, 'financeUnconfirmedReason'], 'unsupported_finance')
    expect(validateSnapshotRow(setAt(reason, ['body', 'daily', 0, 'financeUnconfirmed'], true))).not.toBeNull()
  })

  it('AC-4202.6 LA 코드는 500개까지(도우미 MaxLaCodes)', () => {
    const codes = (n: number) => Array.from({ length: n }, (_, i) => ({ code: `LA${i}`, count: 1 }))
    expect(validateSnapshotRow(setAt(reportRow(), ['body', 'daily', 0, 'laCodes'], codes(500)))).not.toBeNull()
    expect(validateSnapshotRow(setAt(reportRow(), ['body', 'daily', 0, 'laCodes'], codes(501)))).toBeNull()
  })

  it('AC-4202.6 notes는 20개까지 · 300자까지', () => {
    expect(validateSnapshotRow(setAt(reportRow(), ['body', 'daily', 0, 'notes'], Array.from({ length: 20 }, () => '안내')))).not.toBeNull()
    expect(validateSnapshotRow(setAt(reportRow(), ['body', 'daily', 0, 'notes'], Array.from({ length: 21 }, () => '안내')))).toBeNull()
    expect(validateSnapshotRow(setAt(reportRow(), ['body', 'daily', 0, 'notes', 0], '가'.repeat(300)))).not.toBeNull()
    expect(validateSnapshotRow(setAt(reportRow(), ['body', 'daily', 0, 'notes', 0], '가'.repeat(301)))).toBeNull()
  })

  describe('AC-4202.6 틀린 report 몸', () => {
    const daily: Path = ['body', 'daily', 0]
    rejects(reportRow, [
      ['AC-4202.6 몸 열쇠가 하나 더', ['body', 'today'], []],
      ['AC-4202.6 일일 벌이 둘', ['body', 'daily'], [reportSet(AS_OF, []), reportSet('2026-12-01', [])]],
      ['AC-4202.6 일일 벌 period가 asOf가 아님', [...daily, 'period'], '2026-12-01'],
      ['AC-4202.6 월말 벌이 하나', ['body', 'monthly'], [reportSet('2026-12', [])]],
      ['AC-4202.6 월말 첫 벌이 asOf가 든 달이 아님', ['body', 'monthly', 0, 'period'], '2026-11'],
      ['AC-4202.6 월말 둘째 벌이 앞 달이 아님', ['body', 'monthly', 1, 'period'], '2026-10'],
      ['AC-4202.6 ok가 글자', [...daily, 'ok'], 'true'],
      ['AC-4202.6 벌 열쇠가 하나 더', [...daily, 'chart'], 'x'],
      ['AC-4202.6 벌 열쇠 notes 없음', [...daily, 'notes'], DELETE],
      ['AC-4202.6 수가 음수', [...daily, 'totalVisits'], -1],
      ['AC-4202.6 금액이 소수', [...daily, 'cashAmount'], 0.5],
      ['AC-4202.6 치료 칸이 넷', [...daily, 'treatments', 'cryo'], DELETE],
      ['AC-4202.6 치료 수가 음수', [...daily, 'treatments', 'manual'], -1],
      ['AC-4202.6 LA 코드가 메일 모양', [...daily, 'laCodes', 0, 'code'], mailLike()],
      ['AC-4202.6 LA 건수가 소수', [...daily, 'laCodes', 0, 'count'], 1.5],
      ['AC-4202.6 financeUnconfirmed가 글자', [...daily, 'financeUnconfirmed'], 'no'],
      ['AC-4202.6 note에 제어 글자', [...daily, 'notes', 0], '줄\n바꿈'],
      ['AC-4202.6 note가 전화 모양', [...daily, 'notes', 0], `문의 ${phoneLike()}`],
      ['AC-4202.6 note가 글자가 아님', [...daily, 'notes', 0], 1],
      ['AC-4202.6 financeUnconfirmedReason이 메일 모양', [...daily, 'financeUnconfirmedReason'], mailLike()],
      ['AC-4202.6 ok:false 벌 reason이 전화 모양', ['body', 'monthly', 1], { ok: false, period: '2026-11', reason: phoneLike() }],
      ['AC-4202.6 ok:false 벌 reason이 301자', ['body', 'monthly', 1], { ok: false, period: '2026-11', reason: '가'.repeat(301) }],
      ['AC-4202.6 ok:false 벌 열쇠가 하나 더', ['body', 'monthly', 1], { ok: false, period: '2026-11', reason: 'x', notes: [] }],
    ])
  })
})
