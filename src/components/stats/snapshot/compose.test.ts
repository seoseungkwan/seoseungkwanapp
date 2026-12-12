import { describe, expect, it } from 'vitest'
import type { BoardTotals } from '@/lib/analytics/board'
import { formatRxVisitSplit, rxVisitHeadline } from '@/lib/analytics/rxVisitSplit'
import type { ClinicReportNumbers } from '@/types/clinicReport'
import type { SavedSnapshotRow, SnapshotBitBody, SnapshotSpan, SnapshotWant } from '@/types/snapshot'
import type { DoctorLines, DoctorRxView, DropoffLine, MonthValue, PatientMix, RxSplit, Split } from '@/types/stats'
import { composeSnapshot } from './compose'

// 읽은 저장본 줄 합치기(spec stats-snapshot AC-4202.8). 줄은 검사를 지난 모양으로 시험 안에서 지었다. 이름·숫자·시각은 모두 지어낸 값이다

const TODAY = '2026-12-03'
const G1 = 't0123456789abcdef'
const SIG = 's0123456789abcdef'
const OTHER_SIG = 's1111111111111111'
const AS_OF = '2026-12-02'
const SAVED_AT = '2026-12-02T23:52:00+00:00'
const SPAN: SnapshotSpan = { from: '2026-11-03', to: '2026-12-02', prevFrom: '2026-10-04', prevTo: '2026-11-02' }
const M11: SnapshotSpan = { from: '2026-11-01', to: '2026-11-30', prevFrom: '2026-10-01', prevTo: '2026-10-31' }

const mix = (): PatientMix => ({
  total: { people: 10, visits: 12 },
  compared: false,
  age: [{ label: '30대', people: 10, visits: 12, share: 1, kind: 'row', previous: null }],
  insurance: [],
  city: [],
  town: [],
})
const RATES = { visits: 10, first_n: 2, d90_n: 1, ret_n: 7, block_n: 3, pt_n: 4, first_block: 1, d90_block: 0, ret_block: 2 }
const CHECKS = { noChart: 2, duplicate: 0, noFirst: 1 }

function bitBody(over: Partial<SnapshotBitBody> = {}): SnapshotBitBody {
  return {
    v: 1,
    mix: { all: mix(), new: mix() },
    hours: { hours: [9], rows: [{ weekday: 1, openDays: 1, cells: [12] }], unknown: 0, peak: { weekday: 1, hour: 9, average: 12 } },
    doctors: { kind: 'single' },
    sunap: { ...RATES },
    sunapDoctors: { rows: [{ code: 'D01', label: '김원장', rates: { ...RATES } }], total: { ...RATES } },
    period: { from: SPAN.from, to: SPAN.to, n: 1, average: 10_000, times: 1, perVisit: 10_000, lines: [] },
    checks: { ...CHECKS },
    ...over,
  }
}

const SPLIT: RxSplit = {
  from: SPAN.from,
  to: SPAN.to,
  visits: 12,
  patients: 10,
  newPatients: 2,
  returning: 8,
  lines: [{ code: 'INJA', label: '주사약 A', newPatients: 1, returning: 3, total: 4 }],
  invalidCodes: 0,
}
const split1 = (): Split<number[]> => ({ sum: [1], week: Array.from({ length: 7 }, () => [0]), month: [] })
const DOCTOR_RX: DoctorRxView = { kind: 'ready', doctors: ['김원장'], visits: split1(), bases: [], fresh: [], compare: [], dose: [], hasDose: false }
const LINES: DoctorLines = { fresh: [{ name: '주사', codes: ['INJA'] }], dose: [] }
const DROP: DropoffLine[] = [{ group: G1, n: 3, atLeast: [3, 2, 1, 1, 0, 0], ten: 0, once: 1, average: 2.3, drop: 1 }]
const VALUES: MonthValue[] = [{ month: '2026-11', to: '2026-11-30', n: 1, average: 1, times: 1, perVisit: 1, lines: [] }]

const set = (period: string): ClinicReportNumbers => ({ ok: false, period, reason: 'invalid_aggregate' })

type Base = { asOf?: string; span?: SnapshotSpan; sig?: string; updatedAt?: string }
const base = (over: Base = {}) => ({ asOf: AS_OF, span: { ...SPAN }, sig: SIG, updatedAt: SAVED_AT, ...over })
const bitRow = (key: 'q30d' | 'm11' | 'm12' = 'q30d', over: Base = {}, body = bitBody()): SavedSnapshotRow => ({ key, part: 'bit', ...base(over), body })
const splitRow = (over: Base = {}, split: RxSplit | null = SPLIT): SavedSnapshotRow => ({ key: 'q30d', part: 'split', ...base(over), body: { v: 1, split } })
const rxRow = (over: Base = {}): SavedSnapshotRow => ({ key: 'q30d', part: 'rx', ...base(over), body: { v: 1, doctorRx: DOCTOR_RX, lines: LINES } })
const wideRow = (over: Base = {}, body = { v: 1 as const, dropoff: DROP as DropoffLine[] | null, values: VALUES as MonthValue[] | null }): SavedSnapshotRow => ({
  key: 'all',
  part: 'wide',
  ...base({ asOf: '2026-11-30', span: { from: '2025-01-01', to: '2026-11-30', prevFrom: null, prevTo: null }, ...over }),
  body,
})
const reportRow = (over: Base = {}): SavedSnapshotRow => ({
  key: 'all',
  part: 'report',
  ...base({ span: { from: '2026-06-01', to: AS_OF, prevFrom: null, prevTo: null }, ...over }),
  body: { v: 1, daily: [set(AS_OF)], monthly: [set('2026-12'), set('2026-11')] },
})

const Q30: SnapshotWant = { kind: 'key', key: 'q30d', month: null }
const all = () => [bitRow(), splitRow(), rxRow(), wideRow(), reportRow()]

describe('AC-4202.8 composeSnapshot — 열쇠', () => {
  it('AC-4202.8 want가 custom·old면 그대로', () => {
    expect(composeSnapshot(all(), { kind: 'custom' }, TODAY).key).toEqual({ kind: 'custom' })
    expect(composeSnapshot(all(), { kind: 'old' }, TODAY).key).toEqual({ kind: 'old' })
  })

  it('AC-4202.8 want 열쇠의 bit 줄이 없으면 none', () => {
    expect(composeSnapshot([splitRow(), rxRow(), reportRow()], Q30, TODAY).key).toEqual({ kind: 'none' })
    expect(composeSnapshot(all(), { kind: 'key', key: 'q7d', month: null }, TODAY).key).toEqual({ kind: 'none' })
  })

  it('AC-4202.8 m 열쇠 bit 줄이 그 달이 아니면(한 해 앞 줄) none, 그 달이면 ready', () => {
    const lastYear = bitRow('m11', { asOf: '2025-11-30', span: { from: '2025-11-01', to: '2025-11-30', prevFrom: '2025-10-01', prevTo: '2025-10-31' } })
    expect(composeSnapshot([lastYear], { kind: 'key', key: 'm11', month: '2026-11' }, TODAY).key).toEqual({ kind: 'none' })
    const thisYear = bitRow('m11', { asOf: '2026-11-30', span: M11 })
    expect(composeSnapshot([thisYear], { kind: 'key', key: 'm11', month: '2026-11' }, TODAY).key.kind).toBe('ready')
  })

  it('AC-4202.8 ready = bit 줄 섹션 값 · 쓸 수 있는 split·rx·wide · checks · 저장 시각 · 자료 끝 날 · 오래됨', () => {
    const { key } = composeSnapshot(all(), Q30, TODAY)
    expect(key).toEqual({
      kind: 'ready',
      key: 'q30d',
      bit: {
        kind: 'ready',
        mix: { all: mix(), new: mix() },
        hours: bitBody().hours,
        doctors: { kind: 'single' },
        sunap: RATES,
        sunapDoctors: bitBody().sunapDoctors,
        period: bitBody().period,
        doctorRx: DOCTOR_RX,
        dropoff: DROP,
        values: VALUES,
      },
      split: { kind: 'split', split: SPLIT, days: [], text: formatRxVisitSplit('', SPLIT), headline: rxVisitHeadline(SPLIT) },
      lines: LINES,
      checks: CHECKS,
      updatedAt: SAVED_AT,
      asOf: AS_OF,
      stale: false,
      board: null, // board 줄이 없다(spec stats-board AC-10007.4)
    })
  })

  it('AC-4202.8 sunap·sunapDoctors·period가 null이면 섹션 값에 열쇠가 없다', () => {
    const rows = [bitRow('q30d', {}, bitBody({ sunap: null, sunapDoctors: null, period: null }))]
    const { key } = composeSnapshot(rows, Q30, TODAY)
    if (key.kind !== 'ready') throw new Error('ready가 아님')
    expect(Object.keys(key.bit).sort()).toEqual(['doctors', 'hours', 'kind', 'mix'])
    expect([key.split, key.lines]).toEqual([null, null])
  })

  it('AC-4202.8 split 줄의 split이 null이면 split null', () => {
    const { key } = composeSnapshot([bitRow(), splitRow({}, null)], Q30, TODAY)
    expect(key.kind === 'ready' && key.split).toBeNull()
  })

  it('AC-4202.8 asOf·span·sig가 bit 줄과 다른 split·rx 줄(앞 저장에서 남은 줄)은 쓰지 않는다', () => {
    const stale = [
      [splitRow({ asOf: '2026-12-01', span: { ...SPAN, to: '2026-12-01' } }), rxRow({ asOf: '2026-12-01', span: { ...SPAN, to: '2026-12-01' } })],
      [splitRow({ span: { ...SPAN, prevFrom: '2026-10-03' } }), rxRow({ span: { ...SPAN, prevTo: '2026-11-01' } })],
      [splitRow({ sig: OTHER_SIG }), rxRow({ sig: OTHER_SIG })],
    ]
    for (const leftovers of stale) {
      const { key } = composeSnapshot([bitRow(), ...leftovers], Q30, TODAY)
      if (key.kind !== 'ready') throw new Error('ready가 아님')
      expect(key.split).toBeNull()
      expect(key.lines).toBeNull()
      expect(Object.keys(key.bit)).not.toContain('doctorRx')
    }
  })

  it('AC-4202.8 all wide 줄은 sig가 bit 줄과 같을 때만, null 칸은 넣지 않는다', () => {
    const other = composeSnapshot([bitRow(), wideRow({ sig: OTHER_SIG })], Q30, TODAY).key
    expect(other.kind === 'ready' && Object.keys(other.bit)).not.toContain('dropoff')
    expect(other.kind === 'ready' && Object.keys(other.bit)).not.toContain('values')
    const half = composeSnapshot([bitRow(), wideRow({}, { v: 1, dropoff: null, values: VALUES })], Q30, TODAY).key
    if (half.kind !== 'ready') throw new Error('ready가 아님')
    expect(half.bit.values).toEqual(VALUES)
    expect(Object.keys(half.bit)).not.toContain('dropoff')
  })

  it('AC-4202.8 오래됨은 isStale 규칙(매일 줄은 as_of < 어제)', () => {
    const { key } = composeSnapshot([bitRow('q30d', { asOf: '2026-12-01', span: { ...SPAN, to: '2026-12-01' } })], Q30, TODAY)
    expect(key.kind === 'ready' && key.stale).toBe(true)
    const month = composeSnapshot([bitRow('m11', { asOf: '2026-11-30', span: M11 })], { kind: 'key', key: 'm11', month: '2026-11' }, '2027-01-02').key
    expect(month.kind === 'ready' && month.stale).toBe(true)
  })
})

describe('AC-4202.8 composeSnapshot — 보고', () => {
  it('AC-4202.8 report = all report 줄의 daily·monthly 숫자 · 저장 시각 · 자료 끝 날 · 오래됨(기간 고르기와 상관없음)', () => {
    const expected = { numbers: { daily: [set(AS_OF)], monthly: [set('2026-12'), set('2026-11')] }, updatedAt: SAVED_AT, asOf: AS_OF, stale: false }
    expect(composeSnapshot(all(), Q30, TODAY).report).toEqual(expected)
    expect(composeSnapshot(all(), { kind: 'custom' }, TODAY).report).toEqual(expected)
    expect(composeSnapshot([reportRow()], { kind: 'old' }, TODAY).report).toEqual(expected)
  })

  it('AC-4202.8 report 줄이 없으면 null, 어제보다 옛 줄은 오래됨', () => {
    expect(composeSnapshot([bitRow()], Q30, TODAY).report).toBeNull()
    expect(composeSnapshot([reportRow()], Q30, '2026-12-05').report?.stale).toBe(true)
  })
})

// ── 통계 카드 board 칸(spec stats-board AC-10007.4) ──
// 고른 열쇠의 board 줄 → SnapshotReady.board(bit 줄과 같은 asOf·span·sig일 때만), m 열쇠 board 줄 → months('YYYY-MM' → 합계, 고른 기간과 상관없음).
// 합계 값은 지어낸 모양이다(검사는 validate 몫이라 compose는 몸을 그대로 옮긴다)
describe('AC-10007.4 composeSnapshot — board · months', () => {
  const totals = (mark: number): BoardTotals => ({ v: 1, summary: { mark } as never, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null })
  const boardRow = (key: SavedSnapshotRow['key'] = 'q30d', over: Base = {}, body = totals(1)): SavedSnapshotRow => ({ key, part: 'board', ...base(over), body: { v: 1, totals: body } }) as SavedSnapshotRow
  const monthBoard = (key: SavedSnapshotRow['key'], month: string, mark: number): SavedSnapshotRow =>
    boardRow(key, { asOf: `${month}-28`, span: { from: `${month}-01`, to: `${month}-28`, prevFrom: '2020-01-01', prevTo: '2020-01-28' } }, totals(mark))

  it('AC-10007.4: 고른 열쇠에 board 줄이 있으면 SnapshotReady.board = 그 줄의 totals', () => {
    const { key } = composeSnapshot([...all(), boardRow()], Q30, TODAY)
    expect(key.kind === 'ready' && key.board).toEqual(totals(1))
  })

  it('AC-10007.4: board 줄이 없거나 bit 줄과 asOf·span·sig가 다르면(앞 저장에서 남은 줄) board null', () => {
    const none = composeSnapshot(all(), Q30, TODAY).key
    expect(none.kind === 'ready' && none.board).toBeNull()
    for (const over of [{ asOf: '2026-12-01', span: { ...SPAN, to: '2026-12-01' } }, { span: { ...SPAN, prevFrom: '2026-10-03' } }, { sig: OTHER_SIG }]) {
      const { key } = composeSnapshot([...all(), boardRow('q30d', over)], Q30, TODAY)
      expect(key.kind === 'ready' && key.board).toBeNull()
    }
  })

  it('AC-10007.4: m 열쇠 board 줄은 span 첫날의 달로 months에 들고, 고른 기간(custom·old·다른 열쇠)과 상관없다', () => {
    const rows = [...all(), monthBoard('m11', '2026-11', 11), monthBoard('m01', '2026-01', 1), monthBoard('m12', '2025-12', 12)]
    const expected = { '2026-11': totals(11), '2026-01': totals(1), '2025-12': totals(12) }
    expect(composeSnapshot(rows, Q30, TODAY).months).toEqual(expected)
    expect(composeSnapshot(rows, { kind: 'custom' }, TODAY).months).toEqual(expected)
    expect(composeSnapshot(rows, { kind: 'old' }, TODAY).months).toEqual(expected)
  })

  it('AC-10007.4: q·ytd 열쇠 board 줄은 months에 넣지 않고, m 열쇠 board 줄이 없으면 months는 빈 객체다', () => {
    const ytd = boardRow('ytd', { asOf: '2026-11-30', span: { from: '2026-01-01', to: '2026-11-30', prevFrom: '2025-01-01', prevTo: '2025-11-30' } })
    expect(composeSnapshot([...all(), boardRow(), ytd], Q30, TODAY).months).toEqual({})
  })

  it('AC-10007.4: m 열쇠를 고르면 그 달 board가 SnapshotReady.board이고 months에도 든다', () => {
    const rows = [bitRow('m11', { asOf: '2026-11-30', span: M11 }), boardRow('m11', { asOf: '2026-11-30', span: M11 }, totals(11))]
    const composed = composeSnapshot(rows, { kind: 'key', key: 'm11', month: '2026-11' }, TODAY)
    expect(composed.key.kind === 'ready' && composed.key.board).toEqual(totals(11))
    expect(composed.months).toEqual({ '2026-11': totals(11) })
  })
})

// ── 최근 12달의 옛 저장본(spec year-compare AC-12901.4) ──
// 고치기 전에는 올해 11달을 작년 12달과 견줘 저장했다. 다시 저장하기 전까지 앞 기간 값만 비운다(지금 값은 그대로)
describe('AC-12901.4 composeSnapshot — 작년 12달을 통째로 센 최근 12달 저장본', () => {
  const Q12: SnapshotWant = { kind: 'key', key: 'q12m', month: null }
  const spanTo = (prevTo: string): SnapshotSpan => ({ from: '2026-01-01', to: '2026-11-30', prevFrom: '2025-01-01', prevTo })
  const totals = {
    v: 1,
    summary: { docs: [{ key: 'D01', now: { visits: 11 }, prev: { visits: 12 } }] },
    revenue: { all: { rev: 11, prev: { rev: 12 }, mix: { D: [1, 2] }, prevMix: { D: [3, 4] } } },
    patients: { all: { now: { people: 11 }, prev: { people: 12 } } },
    retention: { fates: { cur: { n: 11 }, prev: { n: 12 } } },
    rx: { lines: { a: { visits: 11, prevVisits: 12 } } },
    people: null,
    ops: { prevArrivals: { n: 12 }, prevAppts: { n: 12 }, prevStays: { n: 12 }, stays: { n: 11 } },
  } as unknown as BoardTotals
  const rows = (key: 'q12m' | 'ytd', prevTo: string): SavedSnapshotRow[] => {
    const over = base({ asOf: '2026-11-30', span: spanTo(prevTo) })
    return [
      { key, part: 'bit', ...over, body: bitBody() },
      { key, part: 'board', ...over, body: { v: 1, totals } },
    ] as SavedSnapshotRow[]
  }
  const readyOf = (key: 'q12m' | 'ytd', prevTo: string) => {
    const composed = composeSnapshot(rows(key, prevTo), { ...Q12, key } as SnapshotWant, '2026-12-12').key
    if (composed.kind !== 'ready') throw new Error('ready가 아님')
    return composed
  }

  it('AC-12901.4: 견줄 기간 끝이 작년 12월 31일이면 합계의 앞 기간 값은 null이고 지금 값은 그대로다', () => {
    const { board, bit } = readyOf('q12m', '2025-12-31')
    expect(board).toEqual({
      v: 1,
      summary: { docs: [{ key: 'D01', now: { visits: 11 }, prev: null }] },
      revenue: { all: { rev: 11, prev: null, mix: { D: [1, 2] }, prevMix: null } },
      patients: { all: { now: { people: 11 }, prev: null } },
      retention: { fates: { cur: { n: 11 }, prev: null } },
      rx: { lines: { a: { visits: 11, prevVisits: null } } },
      people: null,
      ops: { prevArrivals: null, prevAppts: null, prevStays: null, stays: { n: 11 } },
    })
    expect(bit).toMatchObject({ mix: bitBody().mix, hours: bitBody().hours, sunap: RATES })
  })

  it('AC-12901.4: 새 저장본(작년 11월 30일까지)과 다른 열쇠는 그대로다', () => {
    expect(readyOf('q12m', '2025-11-30').board).toEqual(totals)
    expect(readyOf('ytd', '2025-12-31').board).toEqual(totals)
  })
})
