import { describe, expect, it } from 'vitest'
import type { RxGroupDef } from '@/types/analysis'
import type { ClinicReportNumbers } from '@/types/clinicReport'
import type { SavedDoctorLine } from '@/types/db'
import type { SnapshotBitBody, SnapshotRow } from '@/types/snapshot'
import type { BitSectionsView, DoctorLines, DoctorRxView, MixRow, MixRowKind, PatientMix, RxSplitView, Split, StatsSunapGroups } from '@/types/stats'
import { foldRegions, keyRows, linesOfSaved, reportRow, snapshotSig, wideRow } from './forSave'
import { snapshotJobs } from './spans'

// 통째 저장 줄 만들기(spec stats-snapshot AC-4202.7). Worker 답은 시험 안에서 지은 가짜다. 이름·묶음·코드·숫자는 모두 지어낸 값이다
const phoneLike = () => ['010', '1234', '5678'].join('-')

const TODAY = '2026-12-03'
const G1 = 't0123456789abcdef'
const G2 = 'tfedcba9876543210'
const SIG = 's0123456789abcdef'
const JOB = snapshotJobs(TODAY, 'day').find((job) => job.key === 'q30d')!
const AS_OF = '2026-12-02'
const CHECKS = { noChart: 0, duplicate: 1, noFirst: 0 }

const mixRow = (label: string, people: number, visits: number, kind: MixRowKind = 'row', previous: number | null = null, total = 100): MixRow => ({
  label,
  people,
  visits,
  share: people / total,
  kind,
  previous,
})

// 동네 두 목록에 5명 미만 row 줄이 섞인 환자 구성(전체 100명)
function mix(): PatientMix {
  return {
    total: { people: 100, visits: 150 },
    compared: true,
    age: [mixRow('20대', 2, 2, 'row', 1), mixRow('30대', 98, 148, 'row', 80), mixRow('생년월일 없음', 0, 0, 'none')],
    insurance: [mixRow('건강보험', 97, 145, 'row', 70), mixRow('의료급여', 3, 5, 'row', 2)],
    city: [
      mixRow('가나구', 60, 90, 'row', 50),
      mixRow('다라구', 4, 6, 'row', 2),
      mixRow('마바구', 3, 3, 'row', 0),
      mixRow('그 밖 1,234곳', 30, 45, 'rest'),
      mixRow('주소 없음', 3, 6, 'none'),
    ],
    town: [mixRow('사아동', 40, 60, 'row', 33), mixRow('자차동', 2, 2, 'row', 1), mixRow('동 없는 주소', 55, 85, 'noTown'), mixRow('주소 없음', 3, 3, 'none')],
  }
}

const hours = () => ({ hours: [9, 10], rows: [{ weekday: 1, openDays: 1, cells: [3, 4] }], unknown: 0, peak: { weekday: 1, hour: 10, average: 4 } })
const doctorRow = (label: string) => ({ label, patients: 10, newPatients: 2, visits: 12, amount: 300_000, perVisit: 25_000, share: 0.5 })
const RATES = { visits: 10, first_n: 2, d90_n: 1, ret_n: 7, block_n: 3, pt_n: 4, first_block: 1, d90_block: 0, ret_block: 2 }

const per = (a = 0, b = 0) => [a, b]
const split2 = (): Split<number[]> => ({ sum: per(1, 1), week: Array.from({ length: 7 }, () => per()), month: [{ key: '2026-11', value: per(1, 1) }] })
const doctorRx = (): DoctorRxView => ({
  kind: 'ready',
  doctors: ['김원장', '이원장'],
  visits: split2(),
  bases: [],
  fresh: [{ line: null, d7: { cohort: split2(), within: split2() }, d14: { cohort: split2(), within: split2() }, d30: { cohort: split2(), within: split2() } }],
  compare: [{ key: G1, counts: split2(), codes: [{ code: 'INJA', counts: per(1, 0) }] }],
  dose: [],
  hasDose: false,
})

const LINES: DoctorLines = { fresh: [{ name: '주사', codes: ['INJA'] }], dose: [] }

type Ready = Extract<BitSectionsView, { kind: 'ready' }>
function ready(over: Partial<Ready> = {}): Ready {
  return {
    kind: 'ready',
    mix: { all: mix(), new: mix() },
    hours: hours(),
    doctors: { kind: 'table', rows: [doctorRow('김원장'), doctorRow('이원장')], total: doctorRow('합계') },
    sunap: { ...RATES },
    sunapDoctors: { rows: [{ code: 'D01', label: '김원장', rates: { ...RATES } }], total: { ...RATES } },
    dropoff: [{ group: G1, n: 3, atLeast: [3, 2, 1, 1, 0, 0], ten: 0, once: 1, average: 2.3, drop: 1 }],
    values: [{ month: '2026-11', to: '2026-11-30', n: 2, average: 80_000, times: 1.5, perVisit: 53_333, lines: [] }],
    period: { from: JOB.span.from, to: JOB.span.to, n: 2, average: 80_000, times: 1.5, perVisit: 53_333, lines: [{ groups: [G1], n: 2, average: 80_000 }] },
    doctorRx: doctorRx(),
    ...over,
  }
}

const SPLIT: RxSplitView = {
  kind: 'split',
  split: {
    from: JOB.span.from,
    to: JOB.span.to,
    visits: 12,
    patients: 10,
    newPatients: 2,
    returning: 8,
    lines: [{ code: 'INJA', label: '주사약 A', newPatients: 1, returning: 3, total: 4 }],
    invalidCodes: 0,
  },
  days: [{ date: JOB.span.to, visits: 1, patients: 1, newPatients: 0, returning: 1, lines: [] }],
  text: '\n처방별 신환·재진',
  headline: '머리 글',
}

const args = (over: Partial<Parameters<typeof keyRows>[0]> = {}): Parameters<typeof keyRows>[0] => ({
  job: JOB,
  asOf: AS_OF,
  sig: SIG,
  sections: ready(),
  split: SPLIT,
  checks: CHECKS,
  lines: LINES,
  ...over,
})

const bodyOf = <P extends SnapshotRow['part']>(rows: SnapshotRow[], part: P) => rows.find((row) => row.part === part)?.body as Extract<SnapshotRow, { part: P }>['body'] | undefined

describe('AC-4202.7 foldRegions', () => {
  it('AC-4202.7 동네 두 목록의 5명 미만 row 줄을 rest 줄 하나로 접고 라벨 N(세 자리 쉼표)·명·건·share를 다시 센다', () => {
    const folded = foldRegions(mix())
    expect(folded.city).toEqual([
      mixRow('가나구', 60, 90, 'row', 50),
      { label: '그 밖 1,236곳', people: 37, visits: 54, share: 0.37, kind: 'rest', previous: null },
      mixRow('주소 없음', 3, 6, 'none'),
    ])
  })

  it('AC-4202.7 rest 줄이 없으면 row 줄 뒤(동 없는 주소 앞)에 새로 둔다', () => {
    const folded = foldRegions(mix())
    expect(folded.town).toEqual([
      mixRow('사아동', 40, 60, 'row', 33),
      { label: '그 밖 1곳', people: 2, visits: 2, share: 0.02, kind: 'rest', previous: null },
      mixRow('동 없는 주소', 55, 85, 'noTown'),
      mixRow('주소 없음', 3, 3, 'none'),
    ])
  })

  it('AC-4202.7 연령대·보험·total·compared는 그대로(5명 미만 줄도)이고 접을 줄이 없으면 목록 그대로', () => {
    const before = mix()
    const folded = foldRegions(before)
    expect(folded.age).toEqual(before.age)
    expect(folded.insurance).toEqual(before.insurance)
    expect(folded.total).toEqual(before.total)
    expect(folded.compared).toBe(true)
    const wide = { ...before, city: [mixRow('가나구', 60, 90, 'row', 50), mixRow('그 밖 7곳', 40, 60, 'rest')] }
    expect(foldRegions(wide).city).toEqual(wide.city)
    expect(before.city).toHaveLength(5) // 받은 값은 바꾸지 않는다
  })

  it('AC-4202.7 전체 0명이면 share 0', () => {
    const empty: PatientMix = { total: { people: 0, visits: 2 }, compared: false, age: [], insurance: [], city: [mixRow('가나구', 0, 2, 'row')], town: [] }
    expect(foldRegions(empty).city).toEqual([{ label: '그 밖 1곳', people: 0, visits: 2, share: 0, kind: 'rest', previous: null }])
  })
})

describe('AC-4202.7 keyRows', () => {
  it('AC-4202.7 섹션 답이 ready가 아니면 []', () => {
    expect(keyRows(args({ sections: { kind: 'none' } }))).toEqual([])
    expect(keyRows(args({ sections: { kind: 'old-helper' } }))).toEqual([])
  })

  it('AC-4202.7 ready면 bit·split·rx 줄을 job 열쇠·span·asOf·sig로 준다', () => {
    const rows = keyRows(args())
    expect(rows.map((row) => [row.key, row.part, row.asOf, row.sig])).toEqual([
      ['q30d', 'bit', AS_OF, SIG],
      ['q30d', 'split', AS_OF, SIG],
      ['q30d', 'rx', AS_OF, SIG],
    ])
    for (const row of rows) expect(row.span).toEqual(JOB.span)
  })

  it('AC-4202.7 bit 몸 = 접은 환자 구성 · 시간대 · 원장님 · Block 전환 · 신환 1명당 기간 값 · 확인 건수(doctorRx·dropoff·values 없음)', () => {
    const body = bodyOf(keyRows(args()), 'bit')!
    const sections = ready()
    const expected: SnapshotBitBody = {
      v: 1,
      mix: { all: foldRegions(sections.mix.all), new: foldRegions(sections.mix.new) },
      hours: sections.hours,
      doctors: sections.doctors,
      sunap: sections.sunap!,
      sunapDoctors: sections.sunapDoctors!,
      period: sections.period!,
      checks: CHECKS,
    }
    expect(body).toEqual(expected)
    expect(Object.keys(body)).not.toContain('doctorRx')
  })

  it('AC-4202.7 Block 전환·신환 1명당이 없으면 null', () => {
    const sections = ready()
    delete sections.sunap
    delete sections.sunapDoctors
    delete sections.period
    const body = bodyOf(keyRows(args({ sections })), 'bit')!
    expect([body.sunap, body.sunapDoctors, body.period]).toEqual([null, null, null])
  })

  it('AC-4202.7 split 몸은 split만(text·headline·days는 저장하지 않음), 답이 split이 아니면 null', () => {
    expect(bodyOf(keyRows(args()), 'split')).toEqual({ v: 1, split: (SPLIT as Extract<RxSplitView, { kind: 'split' }>).split })
    expect(bodyOf(keyRows(args({ split: { kind: 'none' } })), 'split')).toEqual({ v: 1, split: null })
  })

  it('AC-4202.7 rx 줄은 doctorRx가 있을 때만, 실은 만든 줄과 함께', () => {
    expect(bodyOf(keyRows(args()), 'rx')).toEqual({ v: 1, doctorRx: doctorRx(), lines: LINES })
    const sections = ready()
    delete sections.doctorRx
    expect(keyRows(args({ sections })).map((row) => row.part)).toEqual(['bit', 'split'])
  })

  it('AC-4202.7 bit 줄이 검사에 걸리면 그 열쇠는 []', () => {
    const sections = ready({ doctors: { kind: 'table', rows: [doctorRow(phoneLike())], total: doctorRow('합계') } })
    expect(keyRows(args({ sections }))).toEqual([])
  })

  it('AC-4202.7 split·rx 줄이 검사에 걸리면 그 줄만 빠진다', () => {
    const badRx = { ...doctorRx(), doctors: ['김원장'] } as DoctorRxView // 칸 길이 2 ≠ 원장님 1
    expect(keyRows(args({ sections: ready({ doctorRx: badRx }) })).map((row) => row.part)).toEqual(['bit', 'split'])
    const badSplit: RxSplitView = { ...(SPLIT as Extract<RxSplitView, { kind: 'split' }>), split: { ...(SPLIT as Extract<RxSplitView, { kind: 'split' }>).split, from: '2026-11-01' } }
    expect(keyRows(args({ split: badSplit })).map((row) => row.part)).toEqual(['bit', 'rx'])
  })
})

describe('AC-4202.7 reportRow', () => {
  const READ = { from: '2026-06-01', to: AS_OF }
  const set = (period: string): Extract<ClinicReportNumbers, { ok: true }> => ({
    ok: true,
    period,
    totalVisits: 10,
    newPatients: 2,
    returnPatients: 8,
    totalAmount: 500_000,
    insurerAmount: 300_000,
    noncoveredAmount: 50_000,
    cashAmount: 10_000,
    cardAmount: 140_000,
    transferAmount: 0,
    treatments: { manual: 1, eswt: 0, carm: 0, sono: 0, cryo: 0 },
    laCodes: [],
    financeUnconfirmed: false,
    notes: [],
  })
  const report = { daily: [set(AS_OF), set('2026-12-01')], monthly: [set('2026-12'), set('2026-11')] }

  it('AC-4202.7 어제 일일 벌과 그 달·앞 달 월말 벌로 all/report 줄(asOf = 읽은 끝 날)', () => {
    expect(reportRow({ read: READ, sig: SIG, report })).toEqual({
      key: 'all',
      part: 'report',
      asOf: AS_OF,
      span: { from: READ.from, to: READ.to, prevFrom: null, prevTo: null },
      sig: SIG,
      body: { v: 1, daily: [set(AS_OF)], monthly: [set('2026-12'), set('2026-11')] },
    })
  })

  it('AC-4202.7 벌이 하나라도 없거나 검사에 걸리면 null', () => {
    expect(reportRow({ read: READ, sig: SIG, report: { ...report, daily: [set('2026-12-01')] } })).toBeNull()
    expect(reportRow({ read: READ, sig: SIG, report: { ...report, monthly: [set('2026-12')] } })).toBeNull()
    expect(reportRow({ read: READ, sig: SIG, report: { ...report, monthly: [set('2026-12'), { ...set('2026-11'), notes: [phoneLike()] }] } })).toBeNull()
  })
})

describe('AC-4202.7 wideRow', () => {
  const READ = { from: '2025-01-01', to: '2026-11-30' }

  it('AC-4202.7 섹션 답의 dropoff·values로 all/wide 줄(asOf = 읽은 끝 날)', () => {
    const sections = ready()
    expect(wideRow({ read: READ, sig: SIG, sections })).toEqual({
      key: 'all',
      part: 'wide',
      asOf: READ.to,
      span: { from: READ.from, to: READ.to, prevFrom: null, prevTo: null },
      sig: SIG,
      body: { v: 1, dropoff: sections.dropoff, values: sections.values },
    })
  })

  it('AC-4202.7 dropoff·values가 없으면 null 칸, ready가 아니면 null', () => {
    const sections = ready()
    delete sections.dropoff
    delete sections.values
    expect(wideRow({ read: READ, sig: SIG, sections })?.body).toEqual({ v: 1, dropoff: null, values: null })
    expect(wideRow({ read: READ, sig: SIG, sections: { kind: 'old-helper' } })).toBeNull()
  })
})

describe('AC-4202.7 snapshotSig · linesOfSaved', () => {
  const RX: RxGroupDef[] = [
    { id: G1, codes: ['INJA'] },
    { id: G2, codes: ['MT20'], out: ['MT30'] },
  ]
  const SUNAP: StatsSunapGroups = { block: { id: G1, codes: ['INJA'] }, pt: { id: G2, codes: ['MT20'] } }

  // 시험 쪽 FNV-1a 64비트(UTF-8 바이트)
  function fnv(text: string): string {
    let hash = BigInt('0xcbf29ce484222325')
    for (const byte of new TextEncoder().encode(text)) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * BigInt('0x100000001b3'))
    return `s${hash.toString(16).padStart(16, '0')}`
  }

  it('AC-4202.7 묶음 열쇠 차례·Block·물리치료 열쇠·만든 줄의 JSON 글 FNV-1a 64비트 = s + 16진 16자', () => {
    const sig = snapshotSig(RX, SUNAP, LINES)
    expect(sig).toMatch(/^s[0-9a-f]{16}$/)
    expect(sig).toBe(fnv(JSON.stringify({ rx: [G1, G2], block: G1, pt: G2, lines: LINES })))
    expect(snapshotSig(RX, null, { fresh: [], dose: [] })).toBe(fnv(JSON.stringify({ rx: [G1, G2], block: null, pt: null, lines: { fresh: [], dose: [] } })))
  })

  it('AC-4202.7 묶음 차례·Block 묶음·만든 줄이 바뀌면 서명도 바뀐다', () => {
    const sig = snapshotSig(RX, SUNAP, LINES)
    expect(snapshotSig([...RX].reverse(), SUNAP, LINES)).not.toBe(sig)
    expect(snapshotSig(RX, { ...SUNAP, block: SUNAP.pt }, LINES)).not.toBe(sig)
    expect(snapshotSig(RX, SUNAP, { ...LINES, dose: [{ name: 'INJA', codes: ['INJA'] }] })).not.toBe(sig)
    expect(snapshotSig(RX, SUNAP, LINES)).toBe(sig)
  })

  it('AC-4202.7 linesOfSaved는 저장된 만든 줄을 차례 그대로 fresh·dose의 이름·코드로 나눈다', () => {
    const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
    const saved: SavedDoctorLine[] = [
      { id: id(1), kind: 'dose', name: 'INJA', codes: ['INJA'] },
      { id: id(2), kind: 'fresh', name: '주사', codes: ['INJA', 'INJB'] },
      { id: id(3), kind: 'fresh', name: 'MT20', codes: ['MT20'] },
    ]
    expect(linesOfSaved(saved)).toEqual({
      fresh: [
        { name: '주사', codes: ['INJA', 'INJB'] },
        { name: 'MT20', codes: ['MT20'] },
      ],
      dose: [{ name: 'INJA', codes: ['INJA'] }],
    })
    expect(linesOfSaved([])).toEqual({ fresh: [], dose: [] })
  })
})
