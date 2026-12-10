import { describe, expect, it } from 'vitest'
import type { BoardTotals } from '@/lib/analytics/board'
import { addDays, addMonths, compareYmd, monthOf } from '@/lib/analytics/dates'
import { validateSnapshotRow } from '@/lib/payload/validate'
import { dayRead, monthRead } from '@/lib/snapshot/keys'
import { boardJob } from '@/workers/stats/board'
import { loadJob, sectionsJob, splitJob } from '@/workers/stats/jobs'
import type { RxGroupDef } from '@/types/analysis'
import type { ClinicReportNumbers } from '@/types/clinicReport'
import type { SavedDoctorLine } from '@/types/db'
import type { SnapshotBitBody, SnapshotRow } from '@/types/snapshot'
import type { BitSectionsView, DoctorLines, DoctorRxView, MixRow, MixRowKind, PatientMix, RxSplitView, Split, StatsSunapGroups } from '@/types/stats'
import { boardRow, foldRegions, keyRows, linesOfSaved, reportRow, snapshotSig, wideRow } from './forSave'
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

describe('AC-10007.1·AC-10007.3 boardRow', () => {
  const totals = (): BoardTotals => ({ v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null })
  const chartLike = () => ['8', '00002'].join('')

  it('AC-10007.1·AC-10007.3: 합계로 job 열쇠·span·asOf·sig의 board 줄 { v: 1, totals }를 검사해 준다', () => {
    const row = boardRow({ job: JOB, asOf: AS_OF, sig: SIG, totals: totals() })
    expect(row).toEqual({ key: 'q30d', part: 'board', asOf: AS_OF, span: JOB.span, sig: SIG, body: { v: 1, totals: totals() } })
    expect(validateSnapshotRow(row)).toEqual(row)
  })

  it('AC-10007.3: ytd 열쇠 job이면 ytd board 줄', () => {
    const ytd = snapshotJobs(TODAY, 'month').find((job) => job.key === 'ytd')!
    expect(boardRow({ job: ytd, asOf: '2026-11-30', sig: SIG, totals: totals() })).toMatchObject({ key: 'ytd', part: 'board', span: ytd.span })
  })

  it('AC-10007.2·AC-10024.1: 합계가 null(Worker가 세지 못함)이거나 검사에 걸리면(차트번호 모양 글) null — 저장하지 않는다', () => {
    expect(boardRow({ job: JOB, asOf: AS_OF, sig: SIG, totals: null })).toBeNull()
    const bad = { ...totals(), summary: { top: chartLike() } } as unknown as BoardTotals
    expect(boardRow({ job: JOB, asOf: AS_OF, sig: SIG, totals: bad })).toBeNull()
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
    // v 2 = board 칸·ytd 열쇠를 더한 판(spec stats-board AC-10007.3) — 판이 바뀌면 서명이 달라져 모든 열쇠를 한 번 다시 저장한다
    expect(sig).toBe(fnv(JSON.stringify({ v: 2, rx: [G1, G2], block: G1, pt: G2, lines: LINES })))
    expect(snapshotSig(RX, null, { fresh: [], dose: [] })).toBe(fnv(JSON.stringify({ v: 2, rx: [G1, G2], block: null, pt: null, lines: { fresh: [], dose: [] } })))
    expect(sig).not.toBe(fnv(JSON.stringify({ rx: [G1, G2], block: G1, pt: G2, lines: LINES }))) // 앞 판(board 없음) 서명과 다르다
  })

  it('AC-4202.7 묶음 차례·Block 묶음·만든 줄이 바뀌면 서명도 바뀐다', () => {
    const sig = snapshotSig(RX, SUNAP, LINES)
    expect(snapshotSig([...RX].reverse(), SUNAP, LINES)).not.toBe(sig)
    expect(snapshotSig(RX, { ...SUNAP, block: SUNAP.pt }, LINES)).not.toBe(sig)
    expect(snapshotSig(RX, SUNAP, { ...LINES, dose: [{ name: 'INJA', codes: ['INJA'] }] })).not.toBe(sig)
    expect(snapshotSig(RX, SUNAP, LINES)).toBe(sig)
  })

  // 환자가 머문 시간 카드(spec new-stay AC-10906.4): 고른 볼·뺄 코드(지어낸 코드)와 새 도우미 여부(도우미 ≥ STAY_HELPER)를 서명에 넣는다
  it('AC-10906.4 고른 코드가 없고 새 도우미가 아니면(stay 없음 · 빈 코드 + on 거짓) 서명은 지금 글 그대로다(배포만으로 다시 저장하지 않음)', () => {
    const now = fnv(JSON.stringify({ v: 2, rx: [G1, G2], block: G1, pt: G2, lines: LINES }))
    expect(snapshotSig(RX, SUNAP, LINES)).toBe(now)
    expect(snapshotSig(RX, SUNAP, LINES, { view: [], skip: [], on: false })).toBe(now)
  })

  it('AC-10906.4 코드가 하나라도 있거나 새 도우미면 JSON 맨 끝에 stay { view, skip, on }이 들어간다', () => {
    const base = { v: 2, rx: [G1, G2], block: G1, pt: G2, lines: LINES }
    expect(snapshotSig(RX, SUNAP, LINES, { view: ['PT101', 'AA154'], skip: ['MT20'], on: false })).toBe(
      fnv(JSON.stringify({ ...base, stay: { view: ['PT101', 'AA154'], skip: ['MT20'], on: false } })),
    )
    expect(snapshotSig(RX, SUNAP, LINES, { view: [], skip: ['MT20'], on: false })).toBe(fnv(JSON.stringify({ ...base, stay: { view: [], skip: ['MT20'], on: false } })))
    expect(snapshotSig(RX, SUNAP, LINES, { view: [], skip: [], on: true })).toBe(fnv(JSON.stringify({ ...base, stay: { view: [], skip: [], on: true } })))
  })

  it('AC-10906.4 볼 코드 · 뺄 코드 · 새 도우미 여부가 바뀌면 서명도 바뀐다', () => {
    const sig = snapshotSig(RX, SUNAP, LINES, { view: ['PT101'], skip: ['MT20'], on: false })
    expect(sig).not.toBe(snapshotSig(RX, SUNAP, LINES))
    expect(snapshotSig(RX, SUNAP, LINES, { view: ['MT20'], skip: ['PT101'], on: false })).not.toBe(sig)
    expect(snapshotSig(RX, SUNAP, LINES, { view: ['PT101', 'AA154'], skip: ['MT20'], on: false })).not.toBe(sig)
    expect(snapshotSig(RX, SUNAP, LINES, { view: ['PT101'], skip: ['MT20'], on: true })).not.toBe(sig)
    expect(snapshotSig(RX, SUNAP, LINES, { view: [], skip: [], on: true })).not.toBe(snapshotSig(RX, SUNAP, LINES))
    expect(snapshotSig(RX, SUNAP, LINES, { view: ['PT101'], skip: ['MT20'], on: false })).toBe(sig)
  })

  it('AC-10906.4 서명에는 처방 코드 글자와 참거짓만 들어가고 넘긴 목록은 바꾸지 않는다', () => {
    const stay = { view: ['PT101'], skip: ['MT20'], on: true }
    const copy = structuredClone(stay)
    snapshotSig(RX, SUNAP, LINES, stay)
    expect(stay).toEqual(copy)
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

// ── 진짜 Worker 셈 → 저장 줄 → 검사(모양 어긋남 지킴, AC-4202.4·4202.5·4202.6·4202.7) ──
// 위 시험의 섹션 답은 손으로 지은 것이라, Worker 셈(patientMix·visitHours·doctorStats·sunapRates·sunapDoctors·periodValue·
// doctorRx·dropoff·monthValues·rxVisitSplit)의 실제 모양이 바뀌어 검사와 어긋나도 잡지 못한다. 여기서는 가짜 도우미 v6 답을
// 진짜 loadJob에 넣고 sectionsJob·splitJob 답을 그대로 keyRows·wideRow·reportRow에 넘겨, 만든 줄이 모두 검사를 지나고
// 한 줄도 빠지지 않는지 본다. 차트번호·생년월일·주소·이름·코드·금액·양은 모두 지어낸 값이다(차트번호는 소스에 통째로 쓰지 않고 이어 만든다)
describe('AC-4202.4·AC-4202.5·AC-4202.6·AC-4202.7 진짜 Worker 답으로 만든 저장 줄이 모두 검사를 지난다', () => {
  const fakeChart = (n: number) => '9' + String(n).padStart(5, '0')
  const ymd = (day: string) => day.replaceAll('-', '')
  const INJ: RxGroupDef = { id: 't00000000000000a1', codes: ['KK062', '643503030'] }
  const PT: RxGroupDef = { id: 't00000000000000a2', codes: ['MM042', 'MM301'] }
  const MANUAL: RxGroupDef = { id: 't00000000000000a3', codes: ['HS012'] }
  const RX = [INJ, PT, MANUAL]
  const SUNAP: StatsSunapGroups = { block: INJ, pt: PT }
  const REAL_LINES: DoctorLines = { fresh: [{ name: '주사 신환', codes: ['KK062'] }], dose: [{ name: '트리암 양', codes: ['643503030'] }] }
  const REAL_SIG = snapshotSig(RX, SUNAP, REAL_LINES)
  const CODES: [string, string][] = [
    ['AA154', '초진 진찰료'],
    ['AA254', '재진 진찰료'],
    ['MM042', '표층열치료'],
    ['MM301', '간섭파전류치료'],
    ['KK062', '관절강내 주사'],
    ['643503030', '트리암시놀론아세토니드주 40mg/1mL (가짜 약 이름, 시험용으로 길게 지은 이름)'],
    ['HS012', '도수치료'],
    ['B4001', '일반혈액검사'],
  ]
  // 사람마다 받는 처방(첫날은 초진 + 이것, 그 뒤는 재진 + 이것)
  const PLANS = [['KK062', '643503030'], ['MM042', 'MM301'], ['HS012'], ['MM042', 'B4001']]
  // 동네: 앞 아홉(5명 넘게 오는 곳·동 없는 주소·주소 없음)과 뒤 열넷(한 곳에 몇 명뿐 — 접기·그 밖 줄)
  const AREAS: (string | null)[] = [
    '경기 수원시 영통구 매탄동',
    '경기 수원시 영통구 원천동',
    '경기 수원시 팔달구 인계동',
    '경기 수원시 영통구 매탄동',
    '경기 수원시 영통구 원천동',
    '경기 용인시 기흥구 구갈동',
    '경기 화성시 봉담읍',
    '경기 수원시 권선구',
    null,
    '서울 강남구 역삼동',
    '경기 오산시 원동',
    '경기 평택시 비전동',
    '경기 안산시 상록구 본오동',
    '경기 성남시 분당구 정자동',
    '경기 안양시 동안구 평촌동',
    '경기 군포시 산본동',
    '경기 의왕시 내손동',
    '인천 남동구 구월동',
    '대전 서구 둔산동',
    '충남 천안시 서북구 불당동',
    '경기 광명시 철산동',
    '경기 시흥시 정왕동',
    '부산 해운대구 우동',
  ]
  const INSURANCE: (string | null)[] = ['건강보험', '건강보험', '건강보험', '의료급여 1종', '자동차보험', '산재보험', '차상위 1종', null]
  const BIRTHS: (string | null)[] = ['19550301', '19620715', '19781120', '19850505', '19920915', '20050102', '20150720', null]
  const DOCTORS: [string, string | null][] = [
    ['D9001', '김가상'],
    ['D9002', '이가상'],
    ['D9003', null],
  ]

  // 가짜 도우미 v6 답(stats.rows). 사람 240명: 앞 15명은 범위 전 첫 내원(재진), 1명은 첫 내원 모름, 나머지는 범위 안 첫 내원(신환, 끝 날까지 고르게)
  const PEOPLE_N = 240
  function helperV6(read: { from: string; to: string }): string {
    const span = Math.max(1, Math.round((Date.parse(read.to) - Date.parse(read.from)) / 86_400_000))
    const rows: [string, string, string, string | null][] = []
    const patientDays: [string, string, number, string | null, number, number][] = []
    const visits: [string | null, string, string | null, string | null, string | null][] = []
    const people: [string, string | null, string | null][] = []
    const pays: [string, string, number][] = []
    const doses: [string, string, string, number][] = []
    const money = new Map<string, number>()
    const days = new Map<string, { visits: number; patients: number; newPatients: number }>()
    for (let i = 0; i < PEOPLE_N; i++) {
      const chart = fakeChart(i + 1)
      // 열에 여덟은 앞 아홉 곳(많이 온 동네·동 없는 주소·주소 없음), 둘은 뒤 열네 곳(한 곳에 몇 명뿐)
      const area = i % 10 < 8 ? AREAS[i % 9]! : AREAS[9 + (Math.floor(i / 10) % (AREAS.length - 9))]!
      people.push([chart, BIRTHS[i % BIRTHS.length]!, area])
      const old = i < 15
      const start = addDays(read.from, old ? i : Math.floor(((i - 15) * span) / (PEOPLE_N - 16)))
      if (compareYmd(start, read.to) > 0) continue
      const first = i === 15 ? null : old ? addDays(read.from, -100 - i) : start
      const gap = 3 + (i % 9)
      const plan = PLANS[i % PLANS.length]!
      for (let k = 0, day = start; k < 1 + (i % 7) && compareYmd(day, read.to) <= 0; k++, day = addDays(day, gap)) {
        const fresh = first === day
        // 가끔 진료의 없는 접수(진료의 미지정 줄)
        const doctor = (i + 2 * k) % 7 === 0 ? null : DOCTORS[(i + k) % DOCTORS.length]![0]
        const codes = [fresh ? 'AA154' : 'AA254', ...plan]
        for (const code of codes) rows.push([chart, ymd(day), code, first === null ? null : ymd(first)])
        patientDays.push([chart, ymd(day), 1, first === null ? null : ymd(first), 0, fresh ? 1 : 0])
        const hour = 9 + ((i + k) % 9)
        visits.push([chart, ymd(day), k % 5 === 4 ? null : `${String(hour).padStart(2, '0')}${String((i * 7) % 60).padStart(2, '0')}`, INSURANCE[(i + k) % INSURANCE.length]!, doctor])
        const amount = i % 23 === 7 && k > 0 ? -5_000 : 15_000 + ((i * 13 + k * 7) % 40) * 1_000
        pays.push([chart, ymd(day), amount])
        if (doctor !== null) money.set(`${ymd(day)}|${doctor}`, (money.get(`${ymd(day)}|${doctor}`) ?? 0) + amount)
        for (const code of plan) if (code === 'KK062' || code === '643503030') doses.push([chart, ymd(day), code, code === 'KK062' ? 1 : 0.5 + (k % 3) * 0.25])
        const tally = days.get(ymd(day)) ?? { visits: 0, patients: 0, newPatients: 0 }
        days.set(ymd(day), { visits: tally.visits + 1, patients: tally.patients + 1, newPatients: tally.newPatients + (fresh ? 1 : 0) })
      }
    }
    // 차트번호 없는 접수 하나(확인 건수 noChart)
    visits.push([null, ymd(read.to), '1010', '건강보험', 'D9001'])
    const doctorDays = [...money].filter(([, won]) => won !== 0).map(([key, won]) => [...key.split('|'), won] as [string, string, number])
    const set = (period: string, daily: boolean) => ({
      ok: true,
      period,
      totalVisits: 40,
      newPatients: 6,
      returnPatients: 34,
      totalAmount: 1_250_000,
      insurerAmount: 800_000,
      noncoveredAmount: 150_000,
      cashAmount: 50_000,
      cardAmount: 380_000,
      transferAmount: 20_000,
      treatments: { manual: 3, eswt: 1, carm: 0, sono: 2, cryo: 0 },
      laCodes: [{ code: 'LA322', count: 2 }],
      financeUnconfirmed: !daily,
      ...(daily ? {} : { financeUnconfirmedReason: '이번 달 회계 마감 전이라 금액이 바뀔 수 있습니다.' }),
      // 도우미 StatsReport.cs Notes.Add 글 그대로
      notes: [
        '총환은 취소·제외 기록을 뺀 외래 내원 건수입니다. 같은 환자의 추가 접수도 포함합니다.',
        '신환은 같은 병원 보유 이력의 유효 외래·입원 첫 내원이 조회 기간에 있는 환자 수이며, 재진은 총내원에서 신환을 뺀 건수입니다. 이관 전·삭제된 과거 기록은 확인할 수 없습니다.',
        daily ? '일일 치료는 치료별 차트번호 중복을 제거한 환자 수입니다.' : '월간 치료는 유효 처방행 수입니다. 동일 환자의 여러 처방을 각각 셉니다.',
        'LA 코드는 실제 LA 접두어 코드별 유효 처방행 수입니다. 횟수·수량을 곱한 값이 아닙니다.',
        '금액은 외래환자경영통계의 회계일 기준 정상수납·미수입금 조건으로 집계합니다. 환불·변경수납·예치금 또는 연결 중복이 있는 기간도 같은 조건으로 집계해 비트 원본 통계와 다를 수 있습니다.',
        '입금액은 선택 기간 정상수납과 미수입금 합계입니다. 현금·카드·계좌 구분을 유지하고 현금영수증 발급 기록·미수발생은 입금액에 중복 반영하지 않습니다. 미수상각은 입금액에서 차감하지 않습니다.',
        '건당진료비는 총진료비÷총내원건수로 계산합니다. 원본 통계의 수납액 기준 건당 지표와 다를 수 있습니다.',
        '조회시점의 자료입니다. 조회 중 변경된 기록은 다음 조회 결과에 반영될 수 있습니다.',
        ...(daily ? [] : ['월중 집계: 선택한 달의 1일부터 오늘까지 집계했습니다.']),
      ],
    })
    const month = monthOf(read.to)
    const dayRows = [...days].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, t]) => [day, t.visits, t.patients, t.newPatients])
    return JSON.stringify({
      v: 6,
      from: read.from,
      to: read.to,
      summary: { visits: patientDays.length, patients: people.length, newPatients: patientDays.filter((line) => line[5] > 0).length, noChart: 1, duplicate: 0, noFirst: 1 },
      days: dayRows,
      patientDays,
      codes: CODES,
      rows,
      report: { daily: [set(read.to, true), set(addDays(read.to, -1), true)], monthly: [set(month, false), set(addMonths(month, -1), false)] },
      visits,
      people,
      doctors: DOCTORS,
      doctorDays,
      pays,
      doses,
    })
  }

  // 저절로 올리기 snap 일과 같은 셈(runUpload snapTask): load(keep) 뒤 열쇠마다 sections·split → keyRows
  function rowsFor(kind: 'day' | 'month') {
    const read = kind === 'day' ? dayRead(TODAY) : monthRead(TODAY)
    const { view, memory, bit } = loadJob(helperV6(read), { from: read.from, to: read.to, today: TODAY, closeToday: false, groups: RX, sunap: SUNAP })
    const keys = snapshotJobs(TODAY, kind).map((job) => {
      const { span } = job
      const previous = span.prevFrom === null || span.prevTo === null ? null : { from: span.prevFrom, to: span.prevTo }
      const sections = sectionsJob(bit, { from: span.from, to: span.to, previous, sunap: SUNAP, lines: REAL_LINES })
      const split = splitJob(memory, { from: span.from, to: span.to })
      return { job, sections, split, rows: keyRows({ job, asOf: read.to, sig: REAL_SIG, sections, split, checks: view.checks, lines: REAL_LINES }) }
    })
    return { read, view, keys }
  }

  const readyOf = (sections: BitSectionsView) => {
    if (sections.kind !== 'ready') throw new Error('섹션 답이 ready가 아니다')
    return sections
  }

  it.each(['day', 'month'] as const)('AC-4202.4·AC-4202.5·AC-4202.7 %s 일: 열쇠마다 bit·split·rx 세 줄이 다 남고 다시 검사해도 같은 값이다', (kind) => {
    const { keys, view } = rowsFor(kind)
    expect(view.checks).toEqual({ noChart: 1, duplicate: 0, noFirst: 1 })
    expect(keys.length).toBeGreaterThan(0)
    for (const { job, sections, split, rows } of keys) {
      const ready = readyOf(sections)
      // 시험 자료가 칸마다 실제 값을 내는지(빈 칸·null만으로 지나지 않게)
      expect(ready.doctors.kind === 'table' && ready.doctors.rows.some((row) => row.label === '진료의 미지정')).toBe(true)
      expect(ready.sunap).toBeDefined()
      expect(ready.sunapDoctors).not.toBeNull()
      expect(ready.period?.n ?? 0).toBeGreaterThan(0)
      expect(ready.doctorRx?.kind === 'ready' && ready.doctorRx.hasDose && ready.doctorRx.dose.length > 0).toBe(true)
      expect(split.kind === 'split' && split.split.lines.some((line) => line.code === '643503030')).toBe(true)
      expect({ key: job.key, parts: rows.map((row) => row.part) }).toEqual({ key: job.key, parts: ['bit', 'split', 'rx'] })
      for (const row of rows) expect(validateSnapshotRow(row)).toEqual(row)
    }
  })

  it.each(['day', 'month'] as const)('AC-10007.1·AC-10007.3·AC-10024.1 %s 일: 열쇠마다 Worker board 일 답으로 만든 board 줄도 검사를 지난다', (kind) => {
    const read = kind === 'day' ? dayRead(TODAY) : monthRead(TODAY)
    const { bit } = loadJob(helperV6(read), { from: read.from, to: read.to, today: TODAY, closeToday: false, groups: RX, sunap: SUNAP })
    const jobs = snapshotJobs(TODAY, kind)
    expect(jobs.some((job) => job.key === 'ytd')).toBe(kind === 'month')
    for (const job of jobs) {
      const { span } = job
      const previous = span.prevFrom === null || span.prevTo === null ? null : { from: span.prevFrom, to: span.prevTo }
      const totals = boardJob(bit, { from: span.from, to: span.to, previous, today: TODAY, appts: [] })
      expect(totals).not.toBeNull()
      const row = boardRow({ job, asOf: read.to, sig: REAL_SIG, totals })
      expect(row).not.toBeNull()
      expect(validateSnapshotRow(row)).toEqual(row)
    }
  })

  it('AC-4202.4·AC-4202.7 동네 5명 미만 줄은 접혀 그 밖 줄로 남고, 연령대·보험 5명 미만 줄은 그대로 남는다', () => {
    const { keys } = rowsFor('day')
    const q90 = keys.find(({ job }) => job.key === 'q90d')!
    const body = bodyOf(q90.rows, 'bit')!
    const raw = readyOf(q90.sections).mix.all
    expect(raw.city.some((row) => row.kind === 'row' && row.people < 5)).toBe(true) // 접을 줄이 실제로 있었다
    for (const list of [body.mix.all.city, body.mix.all.town, body.mix.new.city, body.mix.new.town]) {
      expect(list.every((row) => row.kind !== 'row' || row.people >= 5)).toBe(true)
    }
    expect(body.mix.all.city.some((row) => row.kind === 'rest')).toBe(true)
    expect(body.mix.all.age).toEqual(raw.age)
    expect(body.mix.all.insurance).toEqual(raw.insurance)
  })

  it('AC-4202.6·AC-4202.7 2년 읽기의 q12m 답으로 만든 all/wide 줄과 6달 읽기의 all/report 줄이 검사를 지난다', () => {
    const month = rowsFor('month')
    const q12m = month.keys.find(({ job }) => job.key === 'q12m')!
    const ready = readyOf(q12m.sections)
    expect(ready.dropoff?.length ?? 0).toBeGreaterThan(0)
    expect(ready.values?.length ?? 0).toBeGreaterThan(0)
    const wide = wideRow({ read: month.read, sig: REAL_SIG, sections: q12m.sections })
    expect(wide).not.toBeNull()
    expect(wide!.body).toEqual({ v: 1, dropoff: ready.dropoff, values: ready.values })
    expect(validateSnapshotRow(wide)).toEqual(wide)

    const day = rowsFor('day')
    const report = reportRow({ read: day.read, sig: REAL_SIG, report: day.view.report })
    expect(report).not.toBeNull()
    expect(validateSnapshotRow(report)).toEqual(report)
  })
})
