import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDays, addMonths, compareYmd, isYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import { validateDayPayload, validateMonthPayload, validateMonthSections } from '@/lib/payload/validate'
import type { Aggregates, Totals } from '@/types/analysis'
import { doctorRx } from '@/lib/analytics/doctorRx'
import { injWeekMonth } from '@/lib/analytics/injWeek'
import { injWeekMore } from '@/lib/analytics/injWeekMore'
import type { InjCohortCell, InjWeekMonth, InjWeekView, StatsInjWeekRequest } from '@/types/injWeek'
import type {
  BitSectionsView,
  DoctorLines,
  RxSplitView,
  StatsBoardRequest,
  StatsLoaded,
  StatsLoadRequest,
  StatsSectionsRequest,
  StatsSplitRequest,
  StatsWorkerMessage,
} from '@/types/stats'
import type { SunapRates } from '@/types/sunap'
import { aggregate } from '@/lib/analytics/aggregate'
import { toDayPayloads } from '@/lib/payload/toDayPayloads'
import type { PickSet } from '@/types/monthOnce'
import { NO_DOCTOR } from '@/lib/analytics/doctorStats'
import { createPatientIds } from '@/lib/parsers/bit'
import {
  parseStatsRows,
  toConsumptionRows,
  toDoseLines,
  toFirstVisits,
  toPatientDays,
  toPatientPays,
  toStatsExtra,
  toVisitRows,
} from './helperData'
import { AnalyzeError } from '../runAnalysis'
import { requestBoard, requestInjWeek, requestLoad, requestSections, requestUisMerge, type WorkerLike } from '../statsClient'
import { boardJob } from './board'
import { createStatsHost, injWeekJob, loadJob, sectionsJob, splitJob, type BitMemory } from './jobs'
import { bookBytes, codesRows, paidRows, rxlogRows, TODAY as BOOK_TODAY } from '@/lib/parsers/uisarang/testBooks'
import type { StatsUisHapbonRequest, StatsUisMergeRequest } from '@/types/uisMerge'

// 부른 인자를 보려고 흉내(spy)로 감싼다. 하는 일은 진짜 함수 그대로다(rx-month-once AC-4301.3)
vi.mock('@/lib/analytics/aggregate', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/analytics/aggregate')>()
  return { ...real, aggregate: vi.fn(real.aggregate) }
})
vi.mock('@/lib/payload/toDayPayloads', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/payload/toDayPayloads')>()
  return { ...real, toDayPayloads: vi.fn(real.toDayPayloads) }
})

const TODAY = '2026-11-01'
const YESTERDAY = '2026-10-31'
const FROM = '2026-09-01'
const SLOW = { timeout: 30_000 }
const OPTS = { from: FROM, to: TODAY, today: TODAY, closeToday: false }

// 가짜 차트번호(9로 시작하는 6자리). 소스에 통째로 쓰지 않고 이어 만든다
const chart = (n: number) => '9' + String(n).padStart(5, '0')
const NO_RX_CHART = chart(7) // 처방 없는 접수만 있는 환자
const CHARTS = [chart(1), chart(2), chart(3), chart(4), chart(5), chart(6), NO_RX_CHART]

const okSet = (period: string) => ({
  ok: true,
  period,
  totalVisits: 10,
  newPatients: 2,
  returnPatients: 8,
  totalAmount: 100_000,
  insurerAmount: 70_000,
  noncoveredAmount: 30_000,
  cashAmount: 10_000,
  cardAmount: 15_000,
  transferAmount: 5_000,
  treatments: { manual: 1, eswt: 2, carm: 3, sono: 4, cryo: 5 },
  laCodes: [{ code: 'LA01', count: 2 }],
  financeUnconfirmed: false,
  notes: [],
})

const reportOf = (to: string) => ({
  daily: [okSet(to), okSet(addDays(to, -1))],
  monthly: [okSet(monthOf(to)), okSet(addMonths(monthOf(to), -1))],
})

// 9월: 5명 + 그중 1명 10월 재방문, 오늘: 옛 환자 1명(동네 칸이 있었다면 '주소 없음' 5명 이상이 된다)
const ROWS = [
  [CHARTS[0], '20260901', 'MM042', '20260901'],
  [CHARTS[1], '20260901', 'MM042', '20260901'],
  [CHARTS[2], '20260902', 'B4001', '20260902'],
  [CHARTS[3], '20260902', 'MM042', '20260902'],
  [CHARTS[4], '20260903', 'MM042', '20260903'],
  [CHARTS[0], '20261005', 'MM042', '20260901'],
  [CHARTS[5], '20261101', 'MM042', '20250101'],
]

// 진료 줄이 있는 환자·날마다 접수 한 건(처방 없는 접수가 없는 답)
function receptionsOf(rows: readonly string[][]): [string, string, number, string | null][] {
  const lines = new Map<string, [string, string, number, string | null]>()
  for (const [person, day, , first] of rows) lines.set(`${person}|${day}`, [person, day, 1, first])
  return [...lines.values()]
}

// 접수 줄을 따로 주지 않으면 그 답의 진료 줄에 맞춘다
const helperJson = (over: Record<string, unknown> = {}, to = TODAY) =>
  JSON.stringify({
    v: 2,
    from: FROM,
    to,
    summary: { visits: 7, patients: 6, newPatients: 5, noChart: 0, duplicate: 0, noFirst: 0 },
    days: [
      ['20260901', 2, 2, 2],
      ['20261101', 1, 1, 0],
    ],
    patientDays: receptionsOf((over.rows as string[][] | undefined) ?? ROWS),
    codes: [
      ['MM042', '표층열치료'],
      ['B4001', '일반혈액검사'],
    ],
    rows: ROWS,
    report: reportOf(to),
    ...over,
  })

// 값 속 모든 열쇠와 글자(객체·배열을 따라 들어간다)
function keysIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(keysIn)
  if (value !== null && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => [k, ...keysIn(v)])
  return []
}
function textsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(textsIn)
  if (value !== null && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => [k, ...textsIn(v)])
  return []
}

const FORBIDDEN_KEYS = ['chart', 'chartNo', 'patient', 'patientId', 'p', 'rows', 'memory', 'visits', 'patientDays', 'receptions']

function expectNoPatientData(value: unknown) {
  const texts = textsIn(value)
  for (const id of CHARTS) expect(texts.some((text) => text.includes(id))).toBe(false)
  for (const key of FORBIDDEN_KEYS) expect(keysIn(value)).not.toContain(key)
}

const dayOf = (view: StatsLoaded, day: string) => view.days?.find((x) => x.day === day)
const monthIn = (view: StatsLoaded, month: string) => view.months?.find((x) => x.month === month)

describe('AC-505.4 loadJob: 도우미 자료 → 화면에 보낼 모양', () => {
  it('달·일 저장 모양, 저장할 덮은 기간, 확인 건수, 보고 숫자 네 벌만 있다', () => {
    const { view } = loadJob(helperJson(), OPTS)
    expect(Object.keys(view).sort()).toEqual(['checks', 'covered', 'days', 'months', 'quality', 'range', 'report'])
    expect(view.range).toEqual({ from: FROM, to: TODAY })
    expect(view.quality).toBe('valid')
    expect(view.checks).toEqual({ noChart: 0, duplicate: 0, noFirst: 0 })
    expect(view.months?.map((m) => m.month)).toEqual(['2026-09', '2026-10', '2026-11'])
    expect(view.days?.map((d) => d.day)).toEqual(['2026-09-01', '2026-09-02', '2026-09-03', '2026-10-05', '2026-11-01'])
    expect(view.report.daily.map((set) => set.period)).toEqual([TODAY, YESTERDAY])
    expect(view.report.monthly.map((set) => set.period)).toEqual(['2026-11', '2026-10'])
  })

  it('저장 모양이 서버 검사를 통과하고 숫자가 맞다', () => {
    const { view } = loadJob(helperJson(), OPTS)
    for (const month of view.months ?? []) expect(validateMonthPayload(month)).toEqual(month)
    for (const day of view.days ?? []) expect(validateDayPayload(day)).toEqual(day)
    const september = monthIn(view, '2026-09')
    expect(september?.totals).toEqual({ patients: 5, newPatients: 5, returning: 0, unknown: 0 })
    expect(september?.rx.map((x) => [x.code, x.name, x.type, x.patients])).toEqual([
      ['B4001', '일반혈액검사', '', 1],
      ['MM042', '표층열치료', '', 4],
    ])
    expect(dayOf(view, TODAY)?.totals).toEqual({ patients: 1, newPatients: 0, returning: 1, unknown: 0 })
  })

  it('요약의 덮은 기간은 [from, min(to, 오늘)]: 끝난 달·날은 완전, to가 오늘보다 뒤여도 오늘까지만 본다', () => {
    const { view } = loadJob(helperJson({}, '2026-11-05'), { ...OPTS, to: '2026-11-05' })
    expect(monthIn(view, '2026-09')?.partial).toBe(false)
    expect(monthIn(view, '2026-10')?.partial).toBe(false)
    expect(monthIn(view, '2026-11')?.partial).toBe(true)
    expect(dayOf(view, '2026-09-01')?.partial).toBe(false)
  })

  it('요약의 덮은 기간 앞은 완전하지 않다: 달 중간부터 불러온 첫 달은 부분이다', () => {
    const { view } = loadJob(
      helperJson({
        from: '2026-09-02',
        rows: ROWS.slice(2),
        summary: { visits: 5, patients: 4, newPatients: 3, noChart: 0, duplicate: 0, noFirst: 0 },
        days: [],
      }),
      { ...OPTS, from: '2026-09-02' },
    )
    expect(monthIn(view, '2026-09')?.partial).toBe(true)
  })

  it('저장 모양의 동네를 비운다(줄 동네가 없어 "주소 없음" 5명 이상이 되어도)', () => {
    const { view } = loadJob(helperJson(), OPTS)
    expect(monthIn(view, '2026-09')?.totals.patients).toBeGreaterThanOrEqual(5)
    for (const month of view.months ?? []) expect(month.regions).toEqual([])
    expect(textsIn(view.months)).not.toContain('주소 없음')
  })

  it('시험: 오늘 아침 진료 전에 불러옴(오늘 줄 없음, 오늘 진료 끝 꺼짐) → 저장할 덮은 기간 끝 = 어제', () => {
    const rows = ROWS.filter((row) => row[1] !== '20261101')
    const { view } = loadJob(helperJson({ rows }), OPTS)
    expect(view.covered).toEqual({ from: FROM, to: YESTERDAY })
  })

  it.each([
    ['오늘 진료 끝 켬 → 끝 = 오늘', { closeToday: true }, { from: FROM, to: TODAY }],
    ['to가 어제보다 앞이면 끝 = to', { to: '2026-10-15' }, { from: FROM, to: '2026-10-15' }],
    ['to가 앞이면 오늘 진료 끝을 켜도 끝 = to', { to: '2026-10-15', closeToday: true }, { from: FROM, to: '2026-10-15' }],
    ['to가 오늘보다 뒤여도 끝 = 어제', { to: '2026-11-05' }, { from: FROM, to: YESTERDAY }],
    ['to가 오늘보다 뒤이고 오늘 진료 끝 켬 → 끝 = 오늘', { to: '2026-11-05', closeToday: true }, { from: FROM, to: TODAY }],
  ])('저장할 덮은 기간: %s', (_name, change, covered) => {
    const opts = { ...OPTS, ...change }
    const rows = ROWS.filter((row) => row[1] <= opts.to.replaceAll('-', ''))
    const { view } = loadJob(helperJson({ rows, days: [] }, opts.to), opts)
    expect(view.covered).toEqual(covered)
  })

  it.each([
    ['오늘 하루만 불러옴, 오늘 진료 끝 꺼짐 → null', { from: TODAY, to: TODAY, closeToday: false }, null],
    ['오늘 하루만 불러옴, 오늘 진료 끝 켬 → 오늘', { from: TODAY, to: TODAY, closeToday: true }, { from: TODAY, to: TODAY }],
    ['시작이 내일 → null', { from: '2026-11-02', to: '2026-11-05', closeToday: true }, null],
  ])('덮은 기간이 비는 경우: %s', (_name, change, covered) => {
    const opts = { ...OPTS, ...change }
    const { view } = loadJob(helperJson({ from: opts.from, rows: [], days: [] }, opts.to), opts)
    expect(view.covered).toEqual(covered)
  })

  it.each([
    ['차트번호 없는 내원', { noChart: 1, duplicate: 0, noFirst: 0 }],
    ['중복 내원', { noChart: 0, duplicate: 2, noFirst: 0 }],
    ['첫 내원 못 찾은 환자', { noChart: 0, duplicate: 0, noFirst: 3 }],
  ])('%s가 있으면 품질 incomplete이고 저장 모양은 null, 확인 건수는 그대로', (_name, checks) => {
    const summary = { visits: 7, patients: 6, newPatients: 5, ...checks }
    const { view } = loadJob(helperJson({ summary }), OPTS)
    expect(view.quality).toBe('incomplete')
    expect(view.months).toBeNull()
    expect(view.days).toBeNull()
    expect(view.checks).toEqual(checks)
    expect(view.report.daily).toHaveLength(2) // 보고 숫자는 그대로 보여 준다
  })

  it('진료 줄이 없는 기간은 valid에 빈 목록이다', () => {
    const { view, memory } = loadJob(helperJson({ rows: [], days: [] }), OPTS)
    expect(view.quality).toBe('valid')
    expect(view.months).toEqual([])
    expect(view.days).toEqual([])
    expect(memory.rows).toEqual([])
  })

  it('모양이 틀린 자료는 그 번호로 던진다', () => {
    expect(() => loadJob(helperJson({ v: 1 }), OPTS)).toThrowError('E-BRIDGE-BAD-REPLY')
  })

  it('두 배열이 어긋난 자료는 E-STATS-CHANGED로 던진다', () => {
    expect(() => loadJob(helperJson({ patientDays: [] }), OPTS)).toThrowError('E-STATS-CHANGED')
  })

  it('달 totals는 일 칸의 합이다: 한 달에 두 번 온 환자는 2다', () => {
    const rows = [
      [CHARTS[0], '20260901', 'MM042', '20260901'],
      [CHARTS[0], '20260902', 'MM042', '20260901'],
      [CHARTS[1], '20260902', 'MM042', '20250101'],
    ]
    const { view } = loadJob(helperJson({ rows, days: [] }), OPTS)
    expect(dayOf(view, '2026-09-01')?.totals).toEqual({ patients: 1, newPatients: 1, returning: 0, unknown: 0 })
    expect(dayOf(view, '2026-09-02')?.totals).toEqual({ patients: 2, newPatients: 0, returning: 2, unknown: 0 })
    expect(monthIn(view, '2026-09')?.totals).toEqual({ patients: 3, newPatients: 1, returning: 2, unknown: 0 })
  })

  it('진료 줄과 접수 줄은 같은 PatientIds로 센다: 신환의 처방 없는 재방문이 재방문이고 신환은 한 명이다', () => {
    // 두 배열의 환자 순서가 달라도 같은 환자는 같은 번호라야 한다
    const rows = [
      [CHARTS[0], '20260901', 'MM042', '20260901'],
      [CHARTS[1], '20260901', 'MM042', '20250101'],
    ]
    const patientDays = [
      [CHARTS[1], '20260901', 1, '20250101'],
      [CHARTS[0], '20260901', 1, '20260901'],
      [CHARTS[0], '20260903', 1, '20260901'],
    ]
    const { view } = loadJob(helperJson({ rows, patientDays, days: [] }), OPTS)
    const revisit = dayOf(view, '2026-09-01')?.revisit
    expect(revisit?.cohort).toBe(1)
    expect(revisit?.within7).toBe(1)
  })
})

describe('AC-505.8 환자 수는 접수 기준이다', () => {
  const twoReceptionsToday = () =>
    receptionsOf(ROWS).map((line): [string, string, number, string | null] => (line[1] === '20261101' ? [line[0], line[1], 2, line[3]] : line))

  it('같은 환자·같은 날 내원 번호가 다른 접수 둘(건수 2, duplicate 0)은 valid이고 그날 totals.patients에 2로 든다', () => {
    const { view } = loadJob(helperJson({ patientDays: twoReceptionsToday() }), OPTS)
    expect(view.quality).toBe('valid')
    expect(view.checks.duplicate).toBe(0)
    const today = dayOf(view, TODAY)
    expect(today?.totals).toEqual({ patients: 2, newPatients: 0, returning: 2, unknown: 0 })
    expect(monthIn(view, '2026-11')?.totals).toEqual({ patients: 2, newPatients: 0, returning: 2, unknown: 0 })
    expect(today?.rx.map((x) => [x.code, x.patients])).toEqual([['MM042', 1]]) // 처방별은 그대로 환자 수다
    expect(validateDayPayload(today)).toEqual(today)
  })

  it('처방 없는 접수만 있는 날은 rx: []인 DayPayload로 저장 모양에 들고 validateDayPayload를 지난다', () => {
    const patientDays = [...receptionsOf(ROWS), [NO_RX_CHART, '20261006', 1, '20250101']]
    const { view } = loadJob(helperJson({ patientDays }), OPTS)
    expect(view.quality).toBe('valid')
    const noRx = dayOf(view, '2026-10-06')
    expect(noRx?.rx).toEqual([])
    expect(noRx?.totals).toEqual({ patients: 1, newPatients: 0, returning: 1, unknown: 0 })
    expect(validateDayPayload(noRx)).toEqual(noRx)
    const october = monthIn(view, '2026-10')
    expect(october?.totals.patients).toBe(2) // 10월 5일 처방 있는 접수 + 10월 6일 처방 없는 접수
    expect(validateMonthPayload(october)).toEqual(october)
  })

  it('취소된 접수는 patientDays에 없으므로 숫자에 들지 않는다(날짜별 합계 days가 아직 세고 있어도)', () => {
    const rows = ROWS.filter((row) => row[0] !== CHARTS[1] && row[0] !== CHARTS[5])
    const { view } = loadJob(helperJson({ rows }), OPTS) // days에는 9월 1일 2명, 오늘 1명이 남아 있다
    expect(view.quality).toBe('valid')
    expect(dayOf(view, '2026-09-01')?.totals.patients).toBe(1)
    expect(dayOf(view, TODAY)).toBeUndefined()
  })

  it('summary.duplicate가 0이 아니면(같은 내원 번호가 두 번) 지금처럼 incomplete이고 저장 모양은 null이다', () => {
    const summary = { visits: 7, patients: 6, newPatients: 5, noChart: 0, duplicate: 1, noFirst: 0 }
    const { view } = loadJob(helperJson({ summary, patientDays: twoReceptionsToday() }), OPTS)
    expect(view.quality).toBe('incomplete')
    expect(view.checks.duplicate).toBe(1)
    expect(view.months).toBeNull()
    expect(view.days).toBeNull()
  })
})

describe('AC-505.5 화면에 가는 값에 환자 자료가 없다', () => {
  it('열쇠와 글자를 모두 훑어도 차트번호·환자 번호·진료 줄이 없다', () => {
    const { view } = loadJob(helperJson(), OPTS)
    expectNoPatientData(view)
    const incomplete = loadJob(helperJson({ summary: { visits: 7, patients: 6, newPatients: 5, noChart: 1, duplicate: 0, noFirst: 0 } }), OPTS)
    expectNoPatientData(incomplete.view)
  })

  it('Worker 메모리에는 진료 줄·기간 합계·날짜별 합계·처방 이름·기간이 있고, 차트번호는 메모리 번호로 바뀐다', () => {
    const { memory } = loadJob(helperJson(), OPTS)
    expect(memory.range).toEqual({ from: FROM, to: TODAY })
    expect(memory.rows).toHaveLength(ROWS.length)
    expect(memory.rows[0]).toEqual({ p: expect.any(Number), d: '2026-09-01', c: 'MM042', f: '2026-09-01' })
    expect(memory.rows[0].p).toBe(memory.rows[5].p) // 같은 환자 = 같은 번호
    expect(memory.summary.visits).toBe(7)
    expect(memory.days[0]).toEqual({ date: '2026-09-01', visits: 2, patients: 2, newPatients: 2 })
    expect(memory.names.get('B4001')).toBe('일반혈액검사')
    expect(textsIn(memory.rows).some((text) => CHARTS.some((id) => text.includes(id)))).toBe(false)
  })

  it('접수 줄은 세는 데만 쓰고 화면에도 메모리에도 남지 않는다', () => {
    const patientDays = [...receptionsOf(ROWS), [NO_RX_CHART, '20261006', 1, '20250101']]
    const { view, memory } = loadJob(helperJson({ patientDays }), OPTS)
    expectNoPatientData(view)
    expect(Object.keys(memory).sort()).toEqual(['days', 'names', 'range', 'rows', 'summary'])
    expect(keysIn(memory)).not.toContain('patientDays')
    expect(keysIn(memory)).not.toContain('receptions')
    // 처방 없는 접수는 진료 줄이 되지 않는다
    expect(memory.rows).toHaveLength(ROWS.length)
    expect(memory.rows.some((row) => row.d === '2026-10-06')).toBe(false)
  })
})

describe('AC-505.6 오늘 진료 끝', () => {
  it('켜면 오늘을 끝난 날로 본다 → 오늘 일 숫자가 partial: false', () => {
    const { view } = loadJob(helperJson(), { ...OPTS, closeToday: true })
    expect(dayOf(view, TODAY)?.partial).toBe(false)
  })

  it('끄면 오늘은 partial: true, 어제까지는 완전하다', () => {
    const { view } = loadJob(helperJson(), OPTS)
    expect(dayOf(view, TODAY)?.partial).toBe(true)
    expect(dayOf(view, '2026-10-05')?.partial).toBe(false)
  })

  it('켜도 아직 안 끝난 달은 partial: true다', () => {
    const { view } = loadJob(helperJson(), { ...OPTS, closeToday: true })
    expect(monthIn(view, '2026-11')?.partial).toBe(true)
  })

  it('켜도 덮지 않은 뒷날은 끝난 날로 보지 않는다: 요약에 넘긴 덮은 기간이 오늘까지다', () => {
    const { view } = loadJob(helperJson({ rows: ROWS.slice(0, 5), days: [] }), { ...OPTS, closeToday: true })
    expect(dayOf(view, TODAY)).toBeUndefined()
    expect(monthIn(view, '2026-09')?.partial).toBe(false)
  })
})

// 통로가 포트로 보내는 모양 그대로(workerSink)
const shaOf = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex')
function bridgeMessages(id: string, text: string, size = 100): Record<string, unknown>[] {
  const parts: string[] = []
  for (let i = 0; i < text.length; i += size) parts.push(text.slice(i, i + size))
  return [
    ...parts.map((data, seq) => ({ type: 'chunk', id, seq, data })),
    { type: 'end', id, count: parts.length, bytes: Buffer.byteLength(text, 'utf8'), sha256: shaOf(text) },
  ]
}

const loadRequest = (streamId: string, over: Partial<StatsLoadRequest> = {}): StatsLoadRequest => ({
  type: 'load',
  streamId,
  ...OPTS,
  ...over,
})

function hostUnderTest() {
  const sent: StatsWorkerMessage[] = []
  const host = createStatsHost((message) => sent.push(message))
  return { host, sent }
}

describe('AC-505.1·AC-505.5 Worker 일: 포트의 조각 + 화면의 load', () => {
  it('조각이 먼저 오고 load가 오면 loaded', async () => {
    const { host, sent } = hostUnderTest()
    bridgeMessages('s1', helperJson()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1'))
    expect(sent).toHaveLength(1)
    const [reply] = sent
    expect(reply.type).toBe('loaded')
    expect(reply.streamId).toBe('s1')
    expect(reply.type === 'loaded' && reply.view.quality).toBe('valid')
    expectNoPatientData(sent)
  })

  it('포트와 화면은 다른 길이라 load가 end보다 먼저 와도 기다렸다가 loaded', async () => {
    const { host, sent } = hostUnderTest()
    const loading = host.load(loadRequest('s1'))
    await Promise.resolve()
    expect(sent).toHaveLength(0)
    bridgeMessages('s1', helperJson()).forEach((m) => host.fromBridge(m))
    await loading
    expect(sent.map((m) => m.type)).toEqual(['loaded'])
  })

  it('SHA-256이 틀리면 failed E-BRIDGE-BAD-REPLY. 번호뿐이다', async () => {
    const { host, sent } = hostUnderTest()
    const messages = bridgeMessages('s1', helperJson())
    messages[messages.length - 1].sha256 = shaOf('다른 글자')
    messages.forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1'))
    expect(sent).toEqual([{ type: 'failed', streamId: 's1', code: 'E-BRIDGE-BAD-REPLY' }])
  })

  it('모양이 틀린 JSON이면 failed E-BRIDGE-BAD-REPLY', async () => {
    const { host, sent } = hostUnderTest()
    bridgeMessages('s1', helperJson({ v: 1 })).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1'))
    expect(sent).toEqual([{ type: 'failed', streamId: 's1', code: 'E-BRIDGE-BAD-REPLY' }])
  })

  it.each<[string, Record<string, unknown>]>([
    ['rows의 환자·날이 patientDays에 없음', { patientDays: receptionsOf(ROWS).slice(1) }],
    [
      '두 배열에서 첫 내원일이 다름',
      { patientDays: receptionsOf(ROWS).map((line) => (line[0] === CHARTS[5] ? [line[0], line[1], line[2], '20240101'] : line)) },
    ],
  ])('AC-505.2: %s이면 화면에 failed E-STATS-CHANGED가 간다. 번호뿐이고 메모리를 남기지 않는다', async (_name, over) => {
    const { host, sent } = hostUnderTest()
    bridgeMessages('s1', helperJson(over)).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1'))
    expect(sent).toEqual([{ type: 'failed', streamId: 's1', code: 'E-STATS-CHANGED' }])
    expect(host.memory()).toBeNull()
    expectNoPatientData(sent)
  })

  it('abort면 받은 번호로 failed(load가 앞이어도 뒤여도)', async () => {
    const after = hostUnderTest()
    after.host.fromBridge({ type: 'chunk', id: 's1', seq: 0, data: 'x' })
    after.host.fromBridge({ type: 'abort', id: 's1', code: 'E-STATS-TOO-BIG' })
    await after.host.load(loadRequest('s1'))
    expect(after.sent).toEqual([{ type: 'failed', streamId: 's1', code: 'E-STATS-TOO-BIG' }])

    const before = hostUnderTest()
    const loading = before.host.load(loadRequest('s2'))
    before.host.fromBridge({ type: 'abort', id: 's2', code: 'E-BRIDGE-DISCONNECTED' })
    await loading
    expect(before.sent).toEqual([{ type: 'failed', streamId: 's2', code: 'E-BRIDGE-DISCONNECTED' }])
  })

  it('다른 예외는 E-ANALYZE-FAILED이고 예외 내용을 옮기지 않는다', async () => {
    const { host, sent } = hostUnderTest()
    bridgeMessages('s1', helperJson()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1', { today: `틀린날짜${CHARTS[0]}` }))
    expect(sent).toEqual([{ type: 'failed', streamId: 's1', code: 'E-ANALYZE-FAILED' }])
  })

  it('포트로 온 엉뚱한 메시지는 무시한다', async () => {
    const { host, sent } = hostUnderTest()
    for (const junk of [null, 1, 'chunk', {}, { type: 'sent', ticket: 1, ok: true }, { type: 'chunk', id: 1, seq: 0, data: 'x' }]) {
      host.fromBridge(junk)
    }
    expect(sent).toHaveLength(0)
    bridgeMessages('s1', helperJson()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1'))
    expect(sent.map((m) => m.type)).toEqual(['loaded'])
  })

  it('진료 줄은 메모리에만 남고 새로 불러오면 바뀐다. 실패한 불러오기는 앞 메모리를 그대로 둔다', async () => {
    const { host, sent } = hostUnderTest()
    expect(host.memory()).toBeNull()

    bridgeMessages('s1', helperJson()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1'))
    expect(host.memory()?.rows).toHaveLength(ROWS.length)

    bridgeMessages('s2', helperJson({ v: 1 })).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s2'))
    expect(host.memory()?.rows).toHaveLength(ROWS.length)

    bridgeMessages('s3', helperJson({ rows: ROWS.slice(0, 2) })).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s3'))
    expect(host.memory()?.rows).toHaveLength(2)
    expect(sent.map((m) => m.type)).toEqual(['loaded', 'failed', 'loaded'])
    expectNoPatientData(sent)
  })
})

describe('AC-505.5 새로 불러오면 메모리가 바뀐다: 앞 일이 늦게 끝나도 되돌리지 않는다', () => {
  it('앞 load가 조각을 기다리는 사이 새 load가 끝나면, 앞 일은 답도 메모리도 남기지 않는다', async () => {
    const { host, sent } = hostUnderTest()
    const first = host.load(loadRequest('old'))
    const second = host.load(loadRequest('new'))
    bridgeMessages('new', helperJson({ rows: ROWS.slice(0, 2) })).forEach((m) => host.fromBridge(m))
    bridgeMessages('old', helperJson()).forEach((m) => host.fromBridge(m))
    await second
    await Promise.race([first, new Promise((resolve) => setTimeout(resolve, 20))])
    expect(sent.map((m) => [m.type, m.streamId])).toEqual([['loaded', 'new']])
    expect(host.memory()?.rows).toHaveLength(2)
  })
})

describe('AC-1205.4 Worker 입구(createStatsHost.load)가 묶음을 세어 일 줄에 채운다', () => {
  // 가짜 묶음 열쇠(t + 16자리). A는 두 코드, B는 한 코드
  const A = 't00000000000000a1'
  const B = 't00000000000000b2'
  const GROUPS = [
    { id: A, codes: ['MM042', 'B4001'] },
    { id: B, codes: ['B4001'] },
  ]
  // 1번 환자가 9월 1일에 MM042와 B4001을 같이 받았다(묶음 A에는 1건)
  const GROUP_ROWS = [...ROWS, [CHARTS[0], '20260901', 'B4001', '20260901']]
  const none = (id: string) => ({ id, patients: 0, newPatients: 0, returning: 0 })

  async function loadedWith(over: Partial<StatsLoadRequest>) {
    const { host, sent } = hostUnderTest()
    bridgeMessages('s1', helperJson({ rows: GROUP_ROWS })).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1', over))
    expect(sent.map((m) => m.type)).toEqual(['loaded'])
    const [reply] = sent
    if (reply.type !== 'loaded') throw new Error('loaded가 아니다')
    return { view: reply.view, sent }
  }

  it('AC-1205.4: host.load({ …, groups })의 loaded 답 days[].groups에 열쇠마다 한 줄. 같은 환자·같은 날 두 코드는 1, 그날 안 받은 묶음은 0줄', async () => {
    const { view, sent } = await loadedWith({ groups: GROUPS })
    expect(view.days?.map((day) => [day.day, day.groups])).toEqual([
      [
        '2026-09-01',
        [
          { id: A, patients: 2, newPatients: 2, returning: 0 },
          { id: B, patients: 1, newPatients: 1, returning: 0 },
        ],
      ],
      [
        '2026-09-02',
        [
          { id: A, patients: 2, newPatients: 2, returning: 0 },
          { id: B, patients: 1, newPatients: 1, returning: 0 },
        ],
      ],
      ['2026-09-03', [{ id: A, patients: 1, newPatients: 1, returning: 0 }, none(B)]],
      ['2026-10-05', [{ id: A, patients: 1, newPatients: 0, returning: 1 }, none(B)]],
      ['2026-11-01', [{ id: A, patients: 1, newPatients: 0, returning: 1 }, none(B)]],
    ])
    for (const day of view.days ?? []) expect(validateDayPayload(day)).toEqual(day)
    expectNoPatientData(sent)
  })

  it('AC-1205.4: 달 줄의 groups는 aggregate가 준 그대로다(그달 안 받은 묶음 줄을 채우지 않는다)', async () => {
    const { view } = await loadedWith({ groups: GROUPS })
    expect(view.months?.map((month) => [month.month, month.groups.map((g) => [g.id, g.patients, g.newPatients, g.returning])])).toEqual([
      [
        '2026-09',
        [
          [A, 5, 5, 0],
          [B, 2, 2, 0],
        ],
      ],
      ['2026-10', [[A, 1, 0, 1]]],
      ['2026-11', [[A, 1, 0, 1]]],
    ])
    for (const month of view.months ?? []) expect(validateMonthPayload(month)).toEqual(month)
  })

  it('AC-1205.4: groups가 없으면 []로 보고 일 줄의 groups가 비어 있다', async () => {
    const { view } = await loadedWith({})
    expect(view.days?.length).toBeGreaterThan(0)
    for (const day of view.days ?? []) expect(day.groups).toEqual([])
    for (const month of view.months ?? []) expect(month.groups).toEqual([])
  })
})

describe('AC-3705.4 비트 불러오기 끝까지: 빼는 처방·조건 묶음의 일 줄 숫자와 0줄', () => {
  // 가짜 묶음 열쇠(t + 16자리, 글자 차례 PLAIN < PT < COND). PLAIN은 PT와 넣는 처방이 같고 빼는 처방이 없다(견줌)
  const PLAIN = 't00000000000000b2'
  const PT = 't00000000000000c3'
  const COND = 't00000000000000d4'
  const GROUPS = [
    { id: PLAIN, codes: ['MM010', 'MM015'] },
    { id: PT, codes: ['MM010', 'MM015'], out: ['eswt7'] }, // 빼는 처방 코드는 대소문자를 가리지 않는다
    { id: COND, codes: ['MM010', 'MM080'], cond: [{ code: 'MM080', unless: ['MM020'] }] },
  ]
  // 9월 1일: 1번 MM010 + (뒤 줄의) ESWT7 → PT에서 빠짐. 2번 MM080 + MM020 → COND 조건에 걸리고 MM010이 없어 0
  // 9월 2일: 1번 MM010(재진), 3번 MM015 + MM010(신환), 2번 MM080만(재진)
  // 9월 3일: 4번 MM042만 → 세 묶음 모두 0건
  const EXCLUDE_ROWS = [
    [CHARTS[0], '20260901', 'MM010', '20260901'],
    [CHARTS[1], '20260901', 'MM080', '20260901'],
    [CHARTS[1], '20260901', 'MM020', '20260901'],
    [CHARTS[0], '20260901', 'ESWT7', '20260901'],
    [CHARTS[0], '20260902', 'MM010', '20260901'],
    [CHARTS[2], '20260902', 'MM015', '20260902'],
    [CHARTS[2], '20260902', 'MM010', '20260902'],
    [CHARTS[1], '20260902', 'MM080', '20260901'],
    [CHARTS[3], '20260903', 'MM042', '20260903'],
  ]
  const count = (id: string, patients: number, newPatients: number, returning: number) => ({ id, patients, newPatients, returning })
  const EXPECTED = [
    ['2026-09-01', [count(PLAIN, 1, 1, 0), count(PT, 0, 0, 0), count(COND, 1, 1, 0)]],
    ['2026-09-02', [count(PLAIN, 2, 1, 1), count(PT, 2, 1, 1), count(COND, 3, 1, 2)]],
    ['2026-09-03', [count(PLAIN, 0, 0, 0), count(PT, 0, 0, 0), count(COND, 0, 0, 0)]],
  ]
  const daysIn = (view: StatsLoaded) => view.days?.map((day) => [day.day, day.groups])

  it('AC-3705.4: host.load({ …, groups })의 loaded 답 days[].groups — 빼는 처방·조건 묶음은 셈 규칙대로이고 그날 0건이면 0줄이다', async () => {
    const { host, sent } = hostUnderTest()
    bridgeMessages('s1', helperJson({ rows: EXCLUDE_ROWS })).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1', { groups: GROUPS }))
    expect(sent.map((m) => m.type)).toEqual(['loaded'])
    const [reply] = sent
    if (reply.type !== 'loaded') throw new Error('loaded가 아니다')
    expect(daysIn(reply.view)).toEqual(EXPECTED)
    for (const day of reply.view.days ?? []) expect(validateDayPayload(day)).toEqual(day)
    expectNoPatientData(sent)
  })

  it('AC-3705.4: 화면 입구 requestLoad → (구조화 복제) → Worker 입구 → loaded로 이어도 같은 숫자다(빼는 처방·조건이 메시지에서 빠지지 않는다)', async () => {
    const sent: StatsWorkerMessage[] = []
    const worker = {
      onmessage: null as ((event: MessageEvent<StatsWorkerMessage>) => void) | null,
      onerror: null,
      onmessageerror: null,
      postMessage: (request: StatsLoadRequest) => void host.load(structuredClone(request)),
    }
    const host = createStatsHost((message) => {
      sent.push(message)
      worker.onmessage?.({ data: structuredClone(message) } as MessageEvent<StatsWorkerMessage>)
    })
    bridgeMessages('s1', helperJson({ rows: EXCLUDE_ROWS })).forEach((m) => host.fromBridge(m))
    // 화면 묶음 값처럼 이름·차례가 붙어 와도 된다
    const screenGroups = GROUPS.map((group, sortOrder) => ({ ...group, name: `가짜 묶음 ${sortOrder}`, sortOrder }))
    const view = await requestLoad(worker as unknown as WorkerLike, { streamId: 's1', ...OPTS, groups: screenGroups })
    expect(daysIn(view)).toEqual(EXPECTED)
    expectNoPatientData(sent)
    expect(JSON.stringify(sent)).not.toContain('가짜 묶음')
  })
})

describe('AC-505.5 stats.worker.ts: 실제 포트(MessageChannel)로 이어 본다', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('bridge-port로 받은 포트의 조각 + load → loaded, 환자 자료 없음', SLOW, async () => {
    const posted: StatsWorkerMessage[] = []
    const scope = {
      onmessage: null as ((event: { data: unknown; ports: readonly MessagePort[] }) => void) | null,
      postMessage: (message: StatsWorkerMessage) => posted.push(message),
    }
    vi.stubGlobal('self', scope)
    await import('../stats.worker')
    const channel = new MessageChannel()
    try {
      scope.onmessage?.({ data: { type: 'bridge-port' }, ports: [channel.port2] })
      bridgeMessages('s1', helperJson()).forEach((m) => channel.port1.postMessage(m))
      scope.onmessage?.({ data: loadRequest('s1'), ports: [] })
      await vi.waitFor(() => expect(posted).toHaveLength(1), { timeout: 10_000 })
      expect(posted[0].type).toBe('loaded')
      expectNoPatientData(posted)
    } finally {
      channel.port1.close()
      channel.port2.close()
    }
  })
})

// 기간 합계에는 visits 칸이 있다(화면에 가는 수). 나머지는 AC-505.5 그대로 없어야 한다
const SPLIT_FORBIDDEN_KEYS = FORBIDDEN_KEYS.filter((key) => key !== 'visits')
function expectNoPatientInSplit(value: unknown) {
  const texts = textsIn(value)
  for (const id of CHARTS) expect(texts.some((text) => text.includes(id))).toBe(false)
  for (const key of SPLIT_FORBIDDEN_KEYS) expect(keysIn(value)).not.toContain(key)
}

// board 답에도 합계 숫자 칸 visits(내원 건수 합 — 서버 stats_peer_medians와 같은 칸 이름)가 있다(AC-10026.2). split 검사처럼 visits만 빼고,
// 그 값이 모두 숫자인지 따로 본다. 그 밖 금지 열쇠(FORBIDDEN_KEYS)는 그대로 없어야 한다
const BOARD_FORBIDDEN_KEYS = FORBIDDEN_KEYS.filter((key) => key !== 'visits')
function valuesAt(value: unknown, name: string): unknown[] {
  if (Array.isArray(value)) return value.flatMap((item) => valuesAt(item, name))
  if (value !== null && typeof value === 'object') return Object.entries(value).flatMap(([key, item]) => [...(key === name ? [item] : []), ...valuesAt(item, name)])
  return []
}
function expectNoPatientInBoard(value: unknown) {
  const texts = textsIn(value)
  for (const id of CHARTS) expect(texts.some((text) => text.includes(id))).toBe(false)
  for (const key of BOARD_FORBIDDEN_KEYS) expect(keysIn(value), key).not.toContain(key)
  const visits = valuesAt(value, 'visits')
  expect(visits.length).toBeGreaterThan(0)
  for (const count of visits) expect(typeof count, 'visits 칸은 숫자').toBe('number')
}

const SPLIT_DAYS = [
  ['20260901', 2, 2, 2],
  ['20260902', 2, 2, 2],
  ['20260903', 1, 1, 1],
  ['20261005', 1, 1, 0],
  ['20261101', 1, 1, 0],
]
const memoryOf = (over: Record<string, unknown> = {}) => loadJob(helperJson({ days: SPLIT_DAYS, ...over }), OPTS).memory
const WHOLE = { from: FROM, to: TODAY }

function splitIn(view: RxSplitView) {
  if (view.kind !== 'split') throw new Error('결과가 없다')
  return view
}

describe('AC-509.4 splitJob: 메모리의 진료 줄 → 처방별 결과', () => {
  it('불러온 자료가 없으면 none', () => {
    expect(splitJob(null, WHOLE)).toEqual({ kind: 'none' })
  })

  it.each([
    ['첫날이 범위 앞', { from: '2026-08-31', to: TODAY }],
    ['끝날이 범위 뒤', { from: FROM, to: '2026-11-02' }],
    ['둘 다 범위 밖', { from: '2026-01-01', to: '2026-01-31' }],
    ['첫날이 끝날 뒤', { from: '2026-10-05', to: '2026-10-01' }],
    ['없는 날', { from: '2026-09-31', to: '2026-10-01' }],
  ])('기간이 불러온 범위 밖이면 none: %s', (_name, range) => {
    expect(splitJob(memoryOf(), range)).toEqual({ kind: 'none' })
  })

  it('불러온 기간 전체: 기간 합계는 날짜별 합계(환자 = 접수 건수), 줄은 합계가 큰 차례이고 처방 이름이 붙는다', () => {
    const view = splitIn(splitJob(memoryOf(), WHOLE))
    expect(view.split).toEqual({
      from: FROM,
      to: TODAY,
      visits: 7,
      patients: 7,
      newPatients: 5,
      returning: 2,
      invalidCodes: 0,
      lines: [
        { code: 'MM042', label: '표층열치료', newPatients: 4, returning: 1, total: 5 },
        { code: 'B4001', label: '일반혈액검사', newPatients: 1, returning: 0, total: 1 },
      ],
    })
    expect(view.headline).toBe('2026-09-01 ~ 2026-11-01 (62일) · 외래 환자 7명 (신환 5명 · 재진 2명) · 내원 7건')
  })

  it('기간 전체의 합계도 날짜별 합계다: 도우미 기간 합계를 쓰지 않는다', () => {
    const summary = { visits: 12, patients: 9, newPatients: 5, noChart: 0, duplicate: 0, noFirst: 0 }
    expect(splitIn(splitJob(memoryOf({ summary }), WHOLE)).split).toMatchObject({ visits: 7, patients: 7, newPatients: 5, returning: 2 })
  })

  const WHOLE_AND_PART = [
    ['불러온 범위 전체', WHOLE],
    ['불러온 범위 일부', { from: '2026-09-01', to: '2026-09-30' }],
  ] as const

  it.each(WHOLE_AND_PART)('AC-509.4 처방 없는 접수만 있는 재진 환자도 머리 글에 든다: %s', (_name, range) => {
    const rows = [[chart(1), '20260902', 'MM042', '20250101']]
    const patientDays = [...receptionsOf(rows), [NO_RX_CHART, '20260902', 1, '20240101']]
    const summary = { visits: 2, patients: 2, newPatients: 0, noChart: 0, duplicate: 0, noFirst: 0 }
    const days = [['20260902', 2, 2, 0]]
    const { split, headline } = splitIn(splitJob(memoryOf({ rows, patientDays, summary, days }), range))
    expect(split).toMatchObject({ visits: 2, patients: 2, newPatients: 0, returning: 2 })
    expect(split.lines).toEqual([{ code: 'MM042', label: '표층열치료', newPatients: 0, returning: 1, total: 1 }])
    expect(headline).toContain('외래 환자 2명 (신환 0명 · 재진 2명) · 내원 2건')
  })

  it.each(WHOLE_AND_PART)('AC-509.4 같은 사람이 다섯 번 오면 머리 글 5, 처방 줄 1: %s', (_name, range) => {
    const visitDays = ['20260901', '20260908', '20260915', '20260922', '20260929']
    const rows = visitDays.map((day) => [chart(1), day, 'MM042', '20260901'])
    const days = visitDays.map((day, i) => [day, 1, 1, i === 0 ? 1 : 0])
    const summary = { visits: 5, patients: 1, newPatients: 1, noChart: 0, duplicate: 0, noFirst: 0 }
    const { split, headline } = splitIn(splitJob(memoryOf({ rows, summary, days }), range))
    expect(split).toMatchObject({ visits: 5, patients: 5, newPatients: 1, returning: 4 })
    expect(split.lines).toEqual([{ code: 'MM042', label: '표층열치료', newPatients: 1, returning: 0, total: 1 }])
    expect(headline).toContain('외래 환자 5명 (신환 1명 · 재진 4명) · 내원 5건')
  })

  it.each(['noChart', 'duplicate', 'noFirst'])('AC-509.4 미완성 불러오기(%s)에도 같은 규칙으로 숫자를 낸다', (key) => {
    const summary = { visits: 9, patients: 8, newPatients: 5, noChart: 0, duplicate: 0, noFirst: 0, [key]: 1 }
    expect(splitIn(splitJob(memoryOf({ summary }), WHOLE)).split).toMatchObject({ visits: 7, patients: 7, newPatients: 5, returning: 2 })
  })

  it('합계가 같으면 코드 순이다. 이름이 없거나 빈 글자면 코드를 이름으로 쓴다', () => {
    const rows = [
      [chart(1), '20260901', 'ZZ100', '20260901'],
      [chart(2), '20260901', 'AA200', '20260901'],
      [chart(3), '20260902', 'MM300', '20250101'],
      [chart(4), '20260902', 'MM300', '20250101'],
    ]
    const codes = [
      ['MM300', '가짜처방'],
      ['ZZ100', ''],
    ]
    const { split } = splitIn(splitJob(memoryOf({ rows, codes }), WHOLE))
    expect(split.lines.map((line) => [line.code, line.label, line.total])).toEqual([
      ['MM300', '가짜처방', 2],
      ['AA200', 'AA200', 1],
      ['ZZ100', 'ZZ100', 1],
    ])
  })

  it('AC-14703.2: 대소문자만 다른 코드는 한 줄이다 — 자료 차례와 상관없이 글자 차례로 앞선 꼴로 적고, 같은 환자는 한 번만 센다', () => {
    const rows = [
      [chart(1), '20260901', 'mm300', '20260901'],
      [chart(1), '20260901', 'MM300', '20260901'],
      [chart(2), '20260902', 'MM300', '20250101'],
      [chart(3), '20260902', 'ZZ100', '20250101'],
    ]
    const view = splitIn(splitJob(memoryOf({ rows, codes: [['MM300', '가짜처방'], ['ZZ100', '']] }), WHOLE))
    expect(view.split.lines).toEqual([
      { code: 'MM300', label: '가짜처방', newPatients: 1, returning: 1, total: 2 },
      { code: 'ZZ100', label: 'ZZ100', newPatients: 0, returning: 1, total: 1 },
    ])
    const codes = view.days.flatMap((day) => day.lines.map((line) => line.code))
    expect(codes).toContain('MM300')
    expect(codes).not.toContain('mm300')
  })

  it('코드 목록은 그 기간 진료 줄의 모든 처방코드다: 기간 밖에만 있는 코드는 줄이 없다', () => {
    const { split } = splitIn(splitJob(memoryOf(), { from: '2026-10-01', to: TODAY }))
    expect(split.lines).toEqual([{ code: 'MM042', label: '표층열치료', newPatients: 0, returning: 2, total: 2 }])
  })

  it('고른 처방이 없으니 원본의 "하나라도" 줄을 넣지 않는다: 모든 줄이 처방이고 글에도 없다', () => {
    const view = splitIn(splitJob(memoryOf(), WHOLE))
    expect(view.split.lines.every((line) => line.code !== '')).toBe(true)
    for (const day of view.days) expect(day.lines.every((line) => line.code !== '')).toBe(true)
    expect(view.text).not.toContain('하나라도')
  })

  it('불러온 기간의 일부: 신환은 그 기간 첫날로 다시 나누고 합계는 그 기간 날 숫자로 낸다', () => {
    const view = splitIn(splitJob(memoryOf(), { from: '2026-09-02', to: '2026-10-05' }))
    expect(view.split).toEqual({
      from: '2026-09-02',
      to: '2026-10-05',
      visits: 4,
      patients: 4,
      newPatients: 3,
      returning: 1,
      invalidCodes: 0,
      lines: [
        { code: 'MM042', label: '표층열치료', newPatients: 2, returning: 1, total: 3 },
        { code: 'B4001', label: '일반혈액검사', newPatients: 1, returning: 0, total: 1 },
      ],
    })
    expect(view.headline).toBe('2026-09-02 ~ 2026-10-05 (34일) · 외래 환자 4명 (신환 3명 · 재진 1명) · 내원 4건')
  })

  it('불러온 기간의 일부: 처방 없는 접수도 그날 숫자로 들어 재진은 환자 − 신환이다', () => {
    const days = [['20260903', 3, 3, 2]]
    const { split } = splitIn(splitJob(memoryOf({ days }), { from: '2026-09-03', to: '2026-09-03' }))
    expect(split).toMatchObject({ visits: 3, patients: 3, newPatients: 2, returning: 1 })
    expect(split.lines).toEqual([{ code: 'MM042', label: '표층열치료', newPatients: 1, returning: 0, total: 1 }])
  })

  it('불러온 기간의 일부: 처방받은 환자가 없는 날이면 줄 없이 0이고 none이 아니다', () => {
    const view = splitIn(splitJob(memoryOf(), { from: '2026-09-15', to: '2026-09-15' }))
    expect(view.split).toMatchObject({ visits: 0, patients: 0, newPatients: 0, returning: 0, lines: [] })
    expect(view.days).toEqual([])
    expect(view.headline).toBe('2026-09-15 (화) · 외래 환자 0명 (신환 0명 · 재진 0명) · 내원 0건')
  })

  it('첫 내원을 못 찾은 환자는 신환이 아니다', () => {
    const rows = [[chart(1), '20260901', 'MM042', null]]
    const summary = { visits: 1, patients: 1, newPatients: 0, noChart: 0, duplicate: 0, noFirst: 1 }
    const { split } = splitIn(splitJob(memoryOf({ rows, summary }), WHOLE))
    expect(split.lines).toEqual([{ code: 'MM042', label: '표층열치료', newPatients: 0, returning: 1, total: 1 }])
  })

  it('날짜별: 그 기간 날만, 줄 차례는 기간과 같고 그날 첫 내원이 신환이다', () => {
    const { days } = splitIn(splitJob(memoryOf(), { from: '2026-09-02', to: '2026-10-05' }))
    expect(days.map((day) => day.date)).toEqual(['2026-09-02', '2026-09-03', '2026-10-05'])
    expect(days[0]).toEqual({
      date: '2026-09-02',
      visits: 2,
      patients: 2,
      newPatients: 2,
      returning: 0,
      lines: [
        { code: 'MM042', label: '표층열치료', newPatients: 1, returning: 0, total: 1 },
        { code: 'B4001', label: '일반혈액검사', newPatients: 1, returning: 0, total: 1 },
      ],
    })
    expect(days[2].lines).toEqual([
      { code: 'MM042', label: '표층열치료', newPatients: 0, returning: 1, total: 1 },
      { code: 'B4001', label: '일반혈액검사', newPatients: 0, returning: 0, total: 0 },
    ])
  })

  it('글: Worker는 병원 이름을 받지 않아 첫 줄이 비어 있다. 나머지는 원본 글 모양이다', () => {
    const view = splitIn(splitJob(memoryOf(), WHOLE))
    expect(view.text).toBe(
      [
        '',
        '처방별 신환·재진',
        '2026-09-01 ~ 2026-11-01 (62일) · 외래 환자 7명 (신환 5명 · 재진 2명) · 내원 7건',
        '',
        '처방       신환   재진   합계',
        '표층열치료      4명    1명    5명',
        '일반혈액검사     1명    0명    1명',
      ].join('\n'),
    )
  })

  it('AC-3801.4: 30일 기간 — 최초 내원일(10-15)에 X, 다시 온 날(10-20)에 Y를 받은 환자는 Y 줄에서 재진. 머리 줄·날짜별은 지금 규칙 값 그대로', () => {
    // 가짜 코드: XX001(초진진찰료 자리), YY001(재진진찰료 자리). 1 = 10-15 첫 방문 뒤 10-20 다시 옴, 2 = 옛 환자, 3 = 10-20 첫 방문
    const rows = [
      [chart(1), '20261015', 'XX001', '20261015'],
      [chart(2), '20261015', 'XX001', '20240101'],
      [chart(1), '20261020', 'YY001', '20261015'],
      [chart(3), '20261020', 'XX001', '20261020'],
    ]
    const codes = [
      ['XX001', '가짜초진'],
      ['YY001', '가짜재진'],
    ]
    const days = [
      ['20261015', 2, 2, 1],
      ['20261020', 2, 2, 1],
    ]
    const summary = { visits: 4, patients: 3, newPatients: 2, noChart: 0, duplicate: 0, noFirst: 0 }
    const view = splitIn(splitJob(memoryOf({ rows, codes, days, summary }), { from: '2026-10-01', to: '2026-10-30' }))
    expect(view.split).toEqual({
      from: '2026-10-01',
      to: '2026-10-30',
      visits: 4,
      patients: 4,
      newPatients: 2,
      returning: 2,
      invalidCodes: 0,
      lines: [
        { code: 'XX001', label: '가짜초진', newPatients: 2, returning: 1, total: 3 },
        { code: 'YY001', label: '가짜재진', newPatients: 0, returning: 1, total: 1 },
      ],
    })
    expect(view.headline).toBe('2026-10-01 ~ 2026-10-30 (30일) · 외래 환자 4명 (신환 2명 · 재진 2명) · 내원 4건')
    expect(view.days).toEqual([
      {
        date: '2026-10-15',
        visits: 2,
        patients: 2,
        newPatients: 1,
        returning: 1,
        lines: [
          { code: 'XX001', label: '가짜초진', newPatients: 1, returning: 1, total: 2 },
          { code: 'YY001', label: '가짜재진', newPatients: 0, returning: 0, total: 0 },
        ],
      },
      {
        date: '2026-10-20',
        visits: 2,
        patients: 2,
        newPatients: 1,
        returning: 1,
        lines: [
          { code: 'XX001', label: '가짜초진', newPatients: 1, returning: 0, total: 1 },
          { code: 'YY001', label: '가짜재진', newPatients: 0, returning: 1, total: 1 },
        ],
      },
    ])
    expectNoPatientInSplit(view)
  })

  it('결과에 환자 번호·진료 줄이 없다: 처방마다 수와 이름뿐이다', () => {
    const view = splitIn(splitJob(memoryOf(), WHOLE))
    expect(Object.keys(view).sort()).toEqual(['days', 'headline', 'kind', 'split', 'text'])
    expect(Object.keys(view.split).sort()).toEqual(['from', 'invalidCodes', 'lines', 'newPatients', 'patients', 'returning', 'to', 'visits'])
    for (const line of [...view.split.lines, ...view.days.flatMap((day) => day.lines)]) {
      expect(Object.keys(line).sort()).toEqual(['code', 'label', 'newPatients', 'returning', 'total'])
    }
    expectNoPatientInSplit(view)
  })
})

describe('AC-509.4 Worker 일: split', () => {
  const splitRequest = (streamId: string, range = WHOLE): StatsSplitRequest => ({ type: 'split', streamId, ...range })

  async function loaded(id: string, over: Record<string, unknown> = {}) {
    const hosted = hostUnderTest()
    bridgeMessages(id, helperJson({ days: SPLIT_DAYS, ...over })).forEach((m) => hosted.host.fromBridge(m))
    await hosted.host.load(loadRequest(id))
    hosted.sent.length = 0
    return hosted
  }

  it('불러오기 전이면 none을 받은 번호로 돌려준다', () => {
    const { host, sent } = hostUnderTest()
    host.split(splitRequest('q1'))
    expect(sent).toEqual([{ type: 'split-result', streamId: 'q1', view: { kind: 'none' } }])
  })

  it('불러온 뒤면 결과를 보낸다. 환자 번호·진료 줄이 없다', async () => {
    const { host, sent } = await loaded('s1')
    host.split(splitRequest('q1'))
    expect(sent).toHaveLength(1)
    const [reply] = sent
    expect(reply.type === 'split-result' && reply.streamId).toBe('q1')
    expect(reply.type === 'split-result' && reply.view.kind).toBe('split')
    expectNoPatientInSplit(sent)
  })

  it('다음 load가 메모리를 덮어쓴다', async () => {
    const { host, sent } = await loaded('s1')
    bridgeMessages('s2', helperJson({ days: SPLIT_DAYS, rows: ROWS.slice(0, 1), codes: [['MM042', '표층열치료']] })).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s2'))
    sent.length = 0
    host.split(splitRequest('q1'))
    const [reply] = sent
    if (reply.type !== 'split-result') throw new Error('split-result가 아니다')
    expect(splitIn(reply.view).split.lines).toEqual([{ code: 'MM042', label: '표층열치료', newPatients: 1, returning: 0, total: 1 }])
  })

  it('split은 메모리를 바꾸지 않는다: 같은 기간을 또 물어도 같다', async () => {
    const { host, sent } = await loaded('s1')
    host.split(splitRequest('q1', { from: '2026-09-02', to: '2026-10-05' }))
    host.split(splitRequest('q2', WHOLE))
    host.split(splitRequest('q3', { from: '2026-09-02', to: '2026-10-05' }))
    const views = sent.map((m) => (m.type === 'split-result' ? m.view : null))
    expect(views[2]).toEqual(views[0])
    expect(views[1]).not.toEqual(views[0])
  })

  it('계산이 터져도 번호만 보낸다', () => {
    const { host, sent } = hostUnderTest()
    const leak = `차트 ${chart(1)}`
    const broken = {
      type: 'split',
      streamId: 'q1',
      to: TODAY,
      get from(): string {
        throw new Error(leak)
      },
    } as StatsSplitRequest
    host.split(broken)
    expect(sent).toEqual([{ type: 'failed', streamId: 'q1', code: 'E-ANALYZE-FAILED' }])
  })
})

describe('AC-509.4 stats.worker.ts: split을 일에 잇는다', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('화면의 split → split-result', SLOW, async () => {
    const posted: StatsWorkerMessage[] = []
    const scope = {
      onmessage: null as ((event: { data: unknown; ports: readonly MessagePort[] }) => void) | null,
      postMessage: (message: StatsWorkerMessage) => posted.push(message),
    }
    vi.stubGlobal('self', scope)
    await import('../stats.worker')
    scope.onmessage?.({ data: { type: 'split', streamId: 'q1', ...WHOLE }, ports: [] })
    expect(posted).toEqual([{ type: 'split-result', streamId: 'q1', view: { kind: 'none' } }])
  })
})

// ── 같은 처방 재방문(again, fu-rate AC-1302.4) ──
// 지어낸 환자 하나가 오늘 − 7일(10/25)에 MM042를 시작하고, 7일째인 오늘 또 받는다. 값은 모두 지어낸 것이다
const AGAIN_START = addDays(TODAY, -7)
const AGAIN_ROWS = [...ROWS, [chart(8), '20261025', 'MM042', '20250101'], [chart(8), '20261101', 'MM042', '20250101']]

describe('AC-1302.4 loadJob: 날 줄마다 같은 처방 재방문(again)', () => {
  it.each([false, true])('AC-1302.4: 오늘 진료 끝 %s → view.days의 날마다 again이 있고 validateDayPayload를 지난다', (closeToday) => {
    const { view } = loadJob(helperJson({ rows: AGAIN_ROWS }), { ...OPTS, closeToday })
    expect(view.days?.map((d) => d.day)).toEqual(['2026-09-01', '2026-09-02', '2026-09-03', '2026-10-05', AGAIN_START, TODAY])
    for (const day of view.days ?? []) {
      expect(day.again).toBeDefined()
      expect(validateDayPayload(day)).toEqual(day)
    }
    // 9/1: 두 명이 MM042를 시작하고 다시 받지 않았다(CHARTS[0]의 10/5는 34일 뒤라 새 시작). 세 창 모두 끝났다
    expect(dayOf(view, '2026-09-01')?.again).toEqual({
      ready: [true, true, true],
      rx: [{ code: 'MM042', starts: 2, back: [0, 0, 0], more: [0, 0, 0] }],
    })
  })

  it('AC-1302.4: 오늘 진료 끝(closeToday true)이면 오늘 − 7일 시작의 7일 창이 숫자다(오늘 줄이 든다)', () => {
    const { view } = loadJob(helperJson({ rows: AGAIN_ROWS }), { ...OPTS, closeToday: true })
    expect(AGAIN_START).toBe('2026-10-25')
    expect(dayOf(view, AGAIN_START)?.again).toEqual({
      ready: [true, false, false],
      rx: [{ code: 'MM042', starts: 1, back: [1, null, null], more: [1, null, null] }],
    })
  })

  it('AC-1302.4: 끄면 오늘 − 7일 시작의 7일 창은 null이다(7일째인 오늘이 아직 집계 중)', () => {
    const { view } = loadJob(helperJson({ rows: AGAIN_ROWS }), OPTS)
    expect(dayOf(view, AGAIN_START)?.partial).toBe(false)
    expect(dayOf(view, AGAIN_START)?.again).toEqual({
      ready: [false, false, false],
      rx: [{ code: 'MM042', starts: 1, back: [null, null, null], more: [null, null, null] }],
    })
  })
})

// ── 비트 전용 세 칸(stats-bit-sections): 환자 구성 · 시간대별 접수 · 원장님별 ──
// v3 답 = v2 열쇠 그대로 + 접수 줄·사람 줄·원장님 줄·날·원장님 금액. 생년월일·주소·이름·코드·금액은 모두 지어낸 값이다
const DOCTOR_CODES = ['D9001', 'D9002']
const RECEIPT_TIMES = ['0915', '0947', '1433', '1012', '1105', '1620', '0930']
const PEOPLE: [string, string | null, string | null][] = [
  [CHARTS[0], '19800505', '경기 수원시 영통구 매탄동'],
  [CHARTS[1], '19920315', '경기 수원시 팔달구 인계동'],
  [CHARTS[2], '20150720', '경기 용인시 기흥구 구갈동'],
  [CHARTS[3], null, '경기 화성시 봉담읍'],
  [CHARTS[4], '19551111', null],
  [CHARTS[5], '19700101', '서울 강남구 역삼동'],
]
const V3_EXTRA = {
  visits: [
    [CHARTS[0], '20260901', '0915', '건강보험', 'D9001'],
    [CHARTS[1], '20260901', '0947', '의료급여 1종', 'D9002'],
    [CHARTS[2], '20260902', '1433', '건강보험', 'D9001'],
    [CHARTS[3], '20260902', '1012', '차상위 1종', 'D9002'],
    [CHARTS[4], '20260903', null, '자동차보험', 'D9001'],
    [CHARTS[0], '20261005', '1105', '건강보험', 'D9001'],
    [null, '20261005', '1620', null, null],
    [CHARTS[5], '20261101', '0930', '건강보험', 'D9002'],
  ],
  people: PEOPLE,
  doctors: [
    ['D9001', '김가상'],
    ['D9002', '이가상'],
  ],
  doctorDays: [
    ['20260901', 'D9001', 120_000],
    ['20260902', 'D9002', 80_000],
    ['20261005', 'D9001', 30_000],
  ],
}
const v3Json = (over: Record<string, unknown> = {}) => helperJson({ v: 3, ...V3_EXTRA, ...over })
const OCTOBER_ON = { from: '2026-10-01', to: TODAY } // 불러온 범위의 일부
const SEPTEMBER = { from: FROM, to: '2026-09-30' } // OCTOBER_ON의 견줄 기간(범위 안)

function readyIn(view: BitSectionsView) {
  if (view.kind !== 'ready') throw new Error('세 칸 보기가 없다')
  return view
}
const rowOf = <T extends { label: string }>(rows: readonly T[], label: string) => rows.find((row) => row.label === label)
const cellSum = (view: ReturnType<typeof readyIn>) => view.hours.rows.flatMap((row) => row.cells).reduce((sum, n) => sum + n, 0)

describe('AC-2702.1·AC-2702.3 sectionsJob: 메모리의 접수 줄 → 세 칸 보기', () => {
  it('AC-2702.3: 불러온 적이 없으면 none', () => {
    expect(sectionsJob(null, WHOLE)).toEqual({ kind: 'none' })
  })

  it.each([
    ['첫날이 범위 앞', { from: '2026-08-31', to: TODAY }],
    ['끝날이 범위 뒤', { from: FROM, to: '2026-11-02' }],
    ['둘 다 범위 밖', { from: '2026-01-01', to: '2026-01-31' }],
    ['첫날이 끝날 뒤', { from: '2026-10-05', to: '2026-10-01' }],
    ['없는 날', { from: '2026-09-31', to: '2026-10-01' }],
  ])('AC-2702.3: 고른 기간이 불러온 범위 밖이면 none(v3·v2 모두): %s', (_name, range) => {
    expect(sectionsJob(loadJob(v3Json(), OPTS).bit, range)).toEqual({ kind: 'none' })
    expect(sectionsJob(loadJob(helperJson(), OPTS).bit, range)).toEqual({ kind: 'none' })
  })

  it('AC-2702.1: v2 답(옛 도우미)을 불러왔으면 범위 안 기간은 old-helper다', () => {
    const { bit } = loadJob(helperJson(), OPTS)
    expect(sectionsJob(bit, WHOLE)).toEqual({ kind: 'old-helper' })
    expect(sectionsJob(bit, { ...OCTOBER_ON, previous: SEPTEMBER })).toEqual({ kind: 'old-helper' })
  })

  it('AC-2702.3: v3 답이면 ready이고 mix에 [전체]·[신환] 둘 다, 동네는 [구·시]·[동] 둘 다 있다(단추를 눌러도 다시 묻지 않는다)', () => {
    const view = readyIn(sectionsJob(loadJob(v3Json(), OPTS).bit, WHOLE))
    expect(Object.keys(view).sort()).toEqual(['doctors', 'hours', 'kind', 'mix'])
    expect(Object.keys(view.mix).sort()).toEqual(['all', 'new'])
    for (const mix of [view.mix.all, view.mix.new]) {
      expect(mix.city.length).toBeGreaterThan(0)
      expect(mix.town.length).toBeGreaterThan(0)
    }
  })

  it('AC-2702.3·AC-3803.4: 불러온 기간 전체 — 명은 서로 다른 환자, 건은 접수, 신환은 그 환자의 첫 내원일(f) 날 접수만', () => {
    const view = readyIn(sectionsJob(loadJob(v3Json(), OPTS).bit, WHOLE))
    const { mix, hours, doctors } = view
    expect(mix.all.total).toEqual({ people: 6, visits: 8 })
    // 9월 신환 5명의 f 날 접수 5건. 10-05에 다시 온 접수, 옛 환자(첫 내원 2025년), 차트번호 없는 접수는 빠진다
    expect(mix.new.total).toEqual({ people: 5, visits: 5 })
    expect(mix.all.compared).toBe(false)
    expect(rowOf(mix.all.insurance, '차상위')?.people).toBe(1)
    expect(rowOf(mix.all.city, '영통구')?.people).toBe(1)
    expect(rowOf(mix.all.town, '매탄동')?.visits).toBe(2)
    expect(hours.unknown).toBe(1)
    expect(cellSum(view)).toBe(7)
    if (doctors.kind !== 'table') throw new Error('원장님 표가 없다')
    // v3 답은 환자·날 금액 줄(pays)이 없어 원장님 매출은 모른다(매출 0 · 건당 진료비 null, AC-10009.2)
    expect(doctors.total).toMatchObject({ patients: 6, newPatients: 5, visits: 8, amount: 0, perVisit: null })
    expect(mix.new.total.people).toBe(doctors.total.newPatients) // 원장님별 신환(이미 f 날 기준)과 같다(AC-3803.4)
    expect(doctors.rows.map((row) => row.label)).toEqual(['김가상', '이가상', '진료의 미지정'])
    expect(rowOf(doctors.rows, '김가상')).toMatchObject({ patients: 3, visits: 4, amount: 0, perVisit: null })
  })

  it('AC-2702.3: 불러온 범위의 일부를 고르면 그 기간 접수·수납만 센다', () => {
    const view = readyIn(sectionsJob(loadJob(v3Json(), OPTS).bit, OCTOBER_ON))
    const { mix, hours, doctors } = view
    expect(mix.all.total).toEqual({ people: 2, visits: 3 })
    expect(mix.new.total).toEqual({ people: 0, visits: 0 })
    expect(hours.unknown).toBe(0)
    expect(cellSum(view)).toBe(3)
    if (doctors.kind !== 'table') throw new Error('원장님 표가 없다')
    expect(doctors.total).toMatchObject({ visits: 3, amount: 0 })
  })

  it('AC-2702.3·AC-2703.9: 견줄 기간이 불러온 범위 안이면 [전체]·[신환] 모두 지난 기간 명이 있다', () => {
    const { mix } = readyIn(sectionsJob(loadJob(v3Json(), OPTS).bit, { ...OCTOBER_ON, previous: SEPTEMBER }))
    expect(mix.all.compared).toBe(true)
    expect(mix.new.compared).toBe(true)
    expect(rowOf(mix.all.age, '40대')).toMatchObject({ people: 1, previous: 1 })
    expect(rowOf(mix.all.age, '50대')).toMatchObject({ people: 1, previous: 0 })
    expect(rowOf(mix.all.age, '30대')).toMatchObject({ people: 0, previous: 1 })
    expect(rowOf(mix.new.age, '40대')).toMatchObject({ people: 0, previous: 1 })
    // 지금 기간 숫자는 견주지 않을 때와 같다
    const alone = readyIn(sectionsJob(loadJob(v3Json(), OPTS).bit, OCTOBER_ON))
    expect(mix.all.total).toEqual(alone.mix.all.total)
    expect(mix.all.age.map((row) => row.people)).toEqual(alone.mix.all.age.map((row) => row.people))
  })

  it.each([
    ['견줄 기간이 없음', null],
    ['앞이 범위 밖(일부만 걸침)', { from: '2026-08-01', to: '2026-09-30' }],
    ['뒤가 범위 밖', { from: '2026-10-15', to: '2026-11-05' }],
    ['첫날이 끝날 뒤', { from: '2026-09-30', to: '2026-09-01' }],
    ['없는 날', { from: '2026-09-31', to: '2026-09-30' }],
  ])('AC-2702.3·AC-2703.9: %s이면 지난 숫자가 없다(compared false, 줄마다 previous null)', (_name, previous) => {
    const { mix } = readyIn(sectionsJob(loadJob(v3Json(), OPTS).bit, { ...OCTOBER_ON, previous }))
    for (const one of [mix.all, mix.new]) {
      expect(one.compared).toBe(false)
      for (const row of [...one.age, ...one.insurance, ...one.city, ...one.town]) expect(row.previous).toBeNull()
    }
  })

  it('AC-2702.3: 고른 기간에 접수가 없어도 ready이고 숫자가 0이다(화면이 "접수가 없어요"를 보인다)', () => {
    const { mix, hours } = readyIn(sectionsJob(loadJob(v3Json(), OPTS).bit, { from: '2026-10-06', to: '2026-10-31' }))
    expect(mix.all.total).toEqual({ people: 0, visits: 0 })
    expect(hours.peak).toBeNull()
  })
})

// 화면에 가도 되는 글자: 일 이름·번호·종류와 묶음 이름(연령대·보험·동네·원장님 이름)
const AGE_LABELS = ['10세 미만', '10대', '20대', '30대', '40대', '50대', '60대', '70대', '80세 이상', '생년월일 없음']
const INSURANCE_LABELS = ['건강보험', '의료급여 1종', '차상위', '자동차보험', '보험 모름']
const PLACE_LABELS = ['영통구', '팔달구', '용인시 기흥구', '화성시', '강남구', '매탄동', '인계동', '구갈동', '봉담읍', '역삼동', '동 없는 주소', '주소 없음']
const DOCTOR_LABELS = ['김가상', '이가상', '진료의 미지정', '합계']
const KINDS = ['ready', 'none', 'old-helper', 'row', 'rest', 'noTown', 'table', 'single']

// 값 자리의 글자만(열쇠는 뺀다)
function valuesIn(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(valuesIn)
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap(valuesIn)
  return []
}

const SECTIONS_FORBIDDEN_KEYS = ['p', 'd', 'h', 'ins', 'doc', 'birth', 'area', 'chart', 'first', 'doctorDays', 'extra', 'bit', 'patientDays']
const dashedDay = (day: string) => `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`

function expectOnlyLabelsAndNumbers(sent: readonly StatsWorkerMessage[]) {
  const json = JSON.stringify(sent)
  for (const id of CHARTS) expect(json).not.toContain(id)
  for (const [, birth, area] of PEOPLE) {
    if (birth !== null) {
      expect(json).not.toContain(birth)
      expect(json).not.toContain(dashedDay(birth))
    }
    if (area !== null) expect(json).not.toContain(area)
  }
  for (const code of DOCTOR_CODES) expect(json).not.toContain(code)
  for (const time of RECEIPT_TIMES) expect(json).not.toContain(`"${time}"`)
  for (const key of SECTIONS_FORBIDDEN_KEYS) expect(keysIn(sent)).not.toContain(key)
  const allowed = new Set([
    'sections-result',
    ...sent.map((message) => message.streamId),
    ...KINDS,
    ...AGE_LABELS,
    ...INSURANCE_LABELS,
    ...PLACE_LABELS,
    ...DOCTOR_LABELS,
  ])
  expect(valuesIn(sent).filter((text) => !allowed.has(text) && !/^그 밖 \d+곳$/.test(text))).toEqual([])
}

type SectionsSpan = { from: string; to: string; previous?: { from: string; to: string } | null }
const sectionsRequest = (streamId: string, span: SectionsSpan = WHOLE): StatsSectionsRequest => ({
  type: 'sections',
  streamId,
  previous: null,
  ...span,
})

describe('AC-2702.1·AC-2702.3 Worker 일: sections', () => {
  async function loadedWith(id: string, text: string) {
    const hosted = hostUnderTest()
    bridgeMessages(id, text).forEach((m) => hosted.host.fromBridge(m))
    await hosted.host.load(loadRequest(id))
    hosted.sent.length = 0
    return hosted
  }

  it('AC-2702.3: 불러오기 전이면 none을 받은 번호로 돌려준다', () => {
    const { host, sent } = hostUnderTest()
    host.sections(sectionsRequest('b1'))
    expect(sent).toEqual([{ type: 'sections-result', streamId: 'b1', view: { kind: 'none' } }])
  })

  it('AC-2702.1: v2 답을 불러온 뒤면 old-helper', async () => {
    const { host, sent } = await loadedWith('s1', helperJson())
    host.sections(sectionsRequest('b1'))
    expect(sent).toEqual([{ type: 'sections-result', streamId: 'b1', view: { kind: 'old-helper' } }])
  })

  it('AC-2702.3: v3 답을 불러온 뒤면 ready를 받은 번호로 보낸다', async () => {
    const { host, sent } = await loadedWith('s1', v3Json())
    host.sections(sectionsRequest('b1', { ...OCTOBER_ON, previous: SEPTEMBER }))
    expect(sent).toHaveLength(1)
    const [reply] = sent
    if (reply.type !== 'sections-result') throw new Error('sections-result가 아니다')
    expect(reply.streamId).toBe('b1')
    expect(readyIn(reply.view).mix.all.compared).toBe(true)
    expect(reply.view).toEqual(sectionsJob(loadJob(v3Json(), OPTS).bit, { ...OCTOBER_ON, previous: SEPTEMBER }))
  })

  it('AC-2702.1: 다음 load가 덮어쓴다(v3 뒤 v2면 old-helper). 실패한 불러오기는 앞 자료를 그대로 둔다', async () => {
    const { host, sent } = await loadedWith('s1', v3Json())
    bridgeMessages('s2', v3Json({ visits: [['x'], 1] })).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s2'))
    host.sections(sectionsRequest('b1'))
    bridgeMessages('s3', helperJson()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s3'))
    host.sections(sectionsRequest('b2'))
    expect(sent.map((m) => m.type)).toEqual(['failed', 'sections-result', 'loaded', 'sections-result'])
    expect(sent.flatMap((m) => (m.type === 'sections-result' ? [m.view.kind] : []))).toEqual(['ready', 'old-helper'])
  })

  it('AC-2702.3: sections는 메모리를 바꾸지 않는다: 같은 기간을 또 물어도 같다', async () => {
    const { host, sent } = await loadedWith('s1', v3Json())
    host.sections(sectionsRequest('b1', OCTOBER_ON))
    host.sections(sectionsRequest('b2', WHOLE))
    host.sections(sectionsRequest('b3', OCTOBER_ON))
    const views = sent.map((m) => (m.type === 'sections-result' ? m.view : null))
    expect(views[2]).toEqual(views[0])
    expect(views[1]).not.toEqual(views[0])
  })

  it('AC-2702.4: 계산이 터져도 번호만 보낸다', async () => {
    const { host, sent } = await loadedWith('s1', v3Json())
    const leak = `차트 ${chart(1)}`
    const broken = {
      type: 'sections',
      streamId: 'b1',
      to: TODAY,
      previous: null,
      get from(): string {
        throw new Error(leak)
      },
    } as StatsSectionsRequest
    host.sections(broken)
    expect(sent).toEqual([{ type: 'failed', streamId: 'b1', code: 'E-ANALYZE-FAILED' }])
  })
})

describe('AC-2702.3 stats.worker.ts: sections를 일에 잇는다', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('AC-2702.3: 화면의 sections → sections-result', SLOW, async () => {
    const posted: StatsWorkerMessage[] = []
    const scope = {
      onmessage: null as ((event: { data: unknown; ports: readonly MessagePort[] }) => void) | null,
      postMessage: (message: StatsWorkerMessage) => posted.push(message),
    }
    vi.stubGlobal('self', scope)
    await import('../stats.worker')
    scope.onmessage?.({ data: sectionsRequest('b1'), ports: [] })
    expect(posted).toEqual([{ type: 'sections-result', streamId: 'b1', view: { kind: 'none' } }])
  })
})

describe('AC-2702.4 화면에 가는 세 칸 보기에는 묶음 이름과 숫자뿐이다', () => {
  it('AC-2702.4: sections-result를 JSON으로 펴도 차트번호·생년월일·주소 앞부분·접수 시각 줄·진료의 코드가 없다', async () => {
    const { host, sent } = hostUnderTest()
    bridgeMessages('s1', v3Json()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1'))
    sent.length = 0
    host.sections(sectionsRequest('b1', WHOLE))
    host.sections(sectionsRequest('b2', { ...OCTOBER_ON, previous: SEPTEMBER }))
    expect(sent.map((m) => m.type)).toEqual(['sections-result', 'sections-result'])
    expect(sent.every((m) => m.type === 'sections-result' && m.view.kind === 'ready')).toBe(true)
    expectOnlyLabelsAndNumbers(sent)
  })

  // stats-bit-ai AC-2906.3 ④: 새 자료 가운데 sections(원장님 이름·5명 이상 보험·동네 이름·수)만 실린다. 그 밖은 지금처럼 없다
  it('AC-2702.4·AC-2906.3: 불러온 메시지(loaded)의 새 자료는 sections뿐이고 진료의 코드·생년월일·주소·5명 미만 묶음 이름은 없다', async () => {
    const { host, sent } = hostUnderTest()
    bridgeMessages('s1', v3Json()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1'))
    expect(sent.map((m) => m.type)).toEqual(['loaded'])
    const json = JSON.stringify(sent)
    for (const word of [...DOCTOR_CODES, '의료급여 1종', '자동차보험', '매탄동', '19800505', '1980-05-05']) {
      expect(json).not.toContain(word)
    }
    const withoutSections = sent.map((m) => (m.type === 'loaded' ? { ...m, view: { ...m.view, sections: undefined } } : m))
    for (const word of ['김가상', '이가상']) expect(JSON.stringify(withoutSections)).not.toContain(word)
    expectNoPatientData(sent)
  })
})

describe('AC-2708.1 저장 줄·AI 보고는 지금 그대로', () => {
  // stats-bit-ai AC-2906.3 ③: v3 화면 값에는 sections 열쇠 하나만 더 있고 나머지는 v2 답과 글자 그대로 같다
  it('AC-2708.1·AC-2906.3: v3 답으로 불러와도 화면이 저장·보고에 쓰는 값(loaded view)이 sections 하나 빼고 v2 답과 같다', () => {
    const v2 = loadJob(helperJson(), OPTS).view
    const { sections, ...v3 } = loadJob(v3Json(), OPTS).view
    expect(sections).not.toBeNull()
    expect(v3).toEqual(v2)
    expect(Object.keys(v3).sort()).toEqual(['checks', 'covered', 'days', 'months', 'quality', 'range', 'report'])
    const keyLists = (view: StatsLoaded) => ({
      months: (view.months ?? []).map((month) => Object.keys(month).sort()),
      days: (view.days ?? []).map((day) => Object.keys(day).sort()),
      report: [...view.report.daily, ...view.report.monthly].map((set) => Object.keys(set).sort()),
    })
    expect(keyLists(v3)).toEqual(keyLists(v2))
    for (const month of v3.months ?? []) expect(validateMonthPayload(month)).toEqual(month)
    for (const day of v3.days ?? []) expect(validateDayPayload(day)).toEqual(day)
  })

  it('AC-2708.1: 처방별 메모리(StatsMemory)의 열쇠는 그대로이고, 세 칸 자료는 따로 Worker 안에만 있으며 차트번호 글자가 없다', () => {
    const { memory, bit } = loadJob(v3Json(), OPTS)
    expect(Object.keys(memory).sort()).toEqual(['days', 'names', 'range', 'rows', 'summary'])
    if (bit === null || bit.extra === null) throw new Error('세 칸 자료가 없다')
    expect(bit.range).toEqual({ from: FROM, to: TODAY })
    expect(textsIn(bit.extra.visits).some((text) => CHARTS.some((id) => text.includes(id)))).toBe(false)
    expect([...bit.extra.people.keys()].every((key) => typeof key === 'number')).toBe(true)
    expect([...bit.first.keys()].every((key) => typeof key === 'number')).toBe(true)
  })
})

describe('AC-2708.2·AC-2708.3 울타리와 지금 시험 자료', () => {
  // 새 계산·Worker 파일을 실제 eslint.config.mjs로 검사한다. 환자 자료 구역 규칙(네트워크·console·저장소·React import 막기)이 걸려 있다
  const NEW_FILES = [
    'src/lib/analytics/patientMix.ts',
    'src/lib/analytics/visitHours.ts',
    'src/lib/analytics/doctorStats.ts',
    'src/workers/stats/helperData.ts',
    'src/workers/stats/jobs.ts',
    'src/workers/stats.worker.ts',
  ]

  it('AC-2708.2: 새 계산 파일과 Worker 파일은 lint 오류가 없다', { timeout: 60_000 }, async () => {
    const { ESLint } = await import('eslint')
    const results = await new ESLint({ cwd: process.cwd() }).lintFiles(NEW_FILES)
    expect(results).toHaveLength(NEW_FILES.length)
    const errors = results.flatMap((r) => r.messages.filter((m) => m.severity === 2).map((m) => `${r.filePath}:${m.line} ${m.ruleId}`))
    expect(errors).toEqual([])
  })

  it('AC-2708.3: v3 시험 자료는 지금 v2 시험 자료에 v와 새 열쇠 넷만 더한 것이다(지금 자료·기대값은 그대로)', () => {
    const v2 = JSON.parse(helperJson()) as Record<string, unknown>
    const v3 = JSON.parse(v3Json()) as Record<string, unknown>
    expect(v2.v).toBe(2)
    expect(v3.v).toBe(3)
    expect(Object.keys(v3).filter((key) => !(key in v2)).sort()).toEqual(['doctorDays', 'doctors', 'people', 'visits'])
    for (const key of Object.keys(v2)) if (key !== 'v') expect(v3[key]).toEqual(v2[key])
  })
})

// ── 통계 비트 세 칸의 달 합계(sections, spec stats-bit-ai REQ-2901) ──
describe('AC-2901.1·AC-2901.6 loadJob: v3 답이면 달 줄마다 같은 달의 sections', () => {
  const sectionsOf = (view: StatsLoaded) => {
    if (!view.sections) throw new Error('sections가 없다')
    return view.sections
  }

  it('AC-2901.1: 달 줄마다 같은 차례로 하나씩이고 month·partial이 그 달 줄과 같으며 저장 검사를 넘는다', () => {
    const { view } = loadJob(v3Json(), OPTS)
    const sections = sectionsOf(view)
    expect(sections.map(({ month, partial }) => ({ month, partial }))).toEqual((view.months ?? []).map(({ month, partial }) => ({ month, partial })))
    expect(sections.map((s) => s.month)).toEqual(['2026-09', '2026-10', '2026-11'])
    for (const s of sections) expect(validateMonthSections(s)).toStrictEqual(s)
  })

  it('AC-2901.1·AC-2901.2·AC-2901.3·AC-2901.4: 9월 sections는 화면 세 칸과 같은 셈이다(5명 미만 보험·동네 없음, 원장님 둘)', () => {
    const [september, october, november] = sectionsOf(loadJob(v3Json(), OPTS).view)
    expect(september.mix.people).toBe(5)
    expect(september.mix.age.filter((row) => row.people > 0)).toEqual([
      { name: '10대', people: 1 },
      { name: '30대', people: 1 },
      { name: '40대', people: 1 },
      { name: '70대', people: 1 },
      { name: '생년월일 없음', people: 1 },
    ])
    expect(september.mix.insurance).toEqual([])
    expect(september.mix.town).toEqual([])
    // 9월 1일(화) 9시 두 건 · 2일(수) 10시·14시 · 3일(목)은 시각 모름 한 건뿐이라 문 연 날이 아니다
    expect(september.hours).toEqual({
      openDays: [0, 1, 1, 0, 0, 0, 0],
      weekdays: [0, 2, 2, 0, 0, 0, 0],
      hours: [0, 2, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0],
      unknown: 1,
    })
    // v3 답은 금액 줄(pays)이 없어 원장님 매출이 0이다(AC-10009.2 — 수납 진료의 금액 doctorDays는 쓰지 않는다)
    expect(september.doctors).toEqual([
      { name: '김가상', patients: 3, newPatients: 3, amount: 0 },
      { name: '이가상', patients: 2, newPatients: 2, amount: 0 },
    ])
    // 10월·11월은 접수한 원장님이 한 분이라 화면이 표를 그리지 않는다(single)
    expect(october.doctors).toEqual([])
    expect(november.doctors).toEqual([])
    expect(november.mix.people).toBe(1)
  })

  it('AC-2901.6: v2 답(옛 도우미)이면 화면 값에 sections 열쇠가 없다', () => {
    const { view } = loadJob(helperJson(), OPTS)
    expect('sections' in view).toBe(false)
  })

  it('AC-2901.6: 확인 건수가 있어 달 줄이 없으면(incomplete) sections도 null이다', () => {
    const summary = { visits: 7, patients: 6, newPatients: 5, noChart: 1, duplicate: 0, noFirst: 0 }
    const { view } = loadJob(v3Json({ summary }), OPTS)
    expect(view.months).toBeNull()
    expect(view.sections).toBeNull()
  })

  it('AC-2901.7: sections를 JSON으로 펴도 차트번호·생년월일·주소 앞부분·접수 시각·진료의 코드·5명 미만 묶음 이름이 없다', () => {
    const sections = sectionsOf(loadJob(v3Json(), OPTS).view)
    const json = JSON.stringify(sections)
    for (const word of [...CHARTS, ...DOCTOR_CODES, ...RECEIPT_TIMES, '19800505', '1980-05-05', '수원시', '매탄동', '의료급여 1종', '자동차보험']) {
      expect(json).not.toContain(word)
    }
    expectNoPatientData(sections)
  })
})

describe('AC-2906.1 새 파일 울타리', () => {
  it('AC-2906.1: 새 계산 파일(toMonthSections)과 고친 Worker 파일은 lint 오류가 없다', { timeout: 60_000 }, async () => {
    const files = ['src/lib/payload/toMonthSections.ts', 'src/lib/payload/validate.ts', 'src/workers/stats/jobs.ts']
    const { ESLint } = await import('eslint')
    const results = await new ESLint({ cwd: process.cwd() }).lintFiles(files)
    expect(results).toHaveLength(files.length)
    const errors = results.flatMap((r) => r.messages.filter((m) => m.severity === 2).map((m) => `${r.filePath}:${m.line} ${m.ruleId}`))
    expect(errors).toEqual([])
  })
})

describe('AC-3304.1 keep: false면 Worker 메모리를 바꾸지 않는다(나눠 읽기의 다른 조각)', () => {
  const A_TODAY = '2026-11-09'
  const A = { from: FROM, to: A_TODAY } // 지금 보는 기간을 담는 조각
  const B = { from: '2024-11-01', to: '2024-12-31' } // 옛 조각
  const A_TEXT = v3Json({ to: A_TODAY, report: reportOf(A_TODAY), days: SPLIT_DAYS })
  const B_ROWS = [
    [CHARTS[0], '20241105', 'MM042', '20241105'],
    [CHARTS[1], '20241210', 'B4001', '20241210'],
  ]
  const B_TEXT = helperJson(
    {
      from: B.from,
      rows: B_ROWS,
      days: [
        ['20241105', 1, 1, 1],
        ['20241210', 1, 1, 1],
      ],
      summary: { visits: 2, patients: 2, newPatients: 2, noChart: 0, duplicate: 0, noFirst: 0 },
    },
    B.to,
  )
  const IN_A = { from: '2026-09-02', to: '2026-10-05' }
  const splitRequest = (streamId: string, range: { from: string; to: string }): StatsSplitRequest => ({ type: 'split', streamId, ...range })

  async function loadInto(host: ReturnType<typeof hostUnderTest>['host'], id: string, text: string, over: Partial<StatsLoadRequest>) {
    bridgeMessages(id, text).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest(id, { today: A_TODAY, ...over }))
  }

  // A 안 기간·B에만 있는 기간을 split·sections로 차례대로 묻고 답만 돌려준다
  function ask(hosted: ReturnType<typeof hostUnderTest>) {
    hosted.sent.length = 0
    hosted.host.split(splitRequest('q1', A))
    hosted.host.split(splitRequest('q2', IN_A))
    hosted.host.sections(sectionsRequest('b1', { ...OCTOBER_ON, previous: SEPTEMBER }))
    hosted.host.sections(sectionsRequest('b2', A))
    hosted.host.split(splitRequest('q3', B))
    hosted.host.sections(sectionsRequest('b3', B))
    return hosted.sent.map((m) => (m.type === 'split-result' || m.type === 'sections-result' ? m.view : m))
  }

  it('AC-3304.1: B를 keep: false로 불러오면 B의 loaded 답은 지금처럼 오고, split·sections는 A의 메모리로 답한다', async () => {
    const hosted = hostUnderTest()
    await loadInto(hosted.host, 'a', A_TEXT, A)
    const before = ask(hosted)
    expect(before.slice(0, 4).map((view) => ('kind' in view ? view.kind : view.type))).toEqual(['split', 'split', 'ready', 'ready'])

    hosted.sent.length = 0
    await loadInto(hosted.host, 'b', B_TEXT, { ...B, keep: false })
    expect(hosted.sent).toHaveLength(1)
    const [reply] = hosted.sent
    if (reply.type !== 'loaded') throw new Error('loaded가 아니다')
    expect(reply.streamId).toBe('b')
    // B의 범위·달·날·확인 건수는 keep 없이 불러올 때와 같다
    expect(reply.view).toEqual(loadJob(B_TEXT, { ...B, today: A_TODAY, closeToday: false }).view)
    expect(reply.view.range).toEqual(B)
    expect(reply.view.months?.map((month) => month.month)).toEqual(['2024-11', '2024-12'])
    expect(reply.view.days?.length).toBeGreaterThan(0)
    expect(reply.view.checks).toEqual({ noChart: 0, duplicate: 0, noFirst: 0 })
    expectNoPatientData(hosted.sent)

    // A 안 기간은 B 전과 같은 답, B에만 있는 기간은 none
    const after = ask(hosted)
    expect(after.slice(0, 4)).toEqual(before.slice(0, 4))
    expect(after.slice(4)).toEqual([{ kind: 'none' }, { kind: 'none' }])
    expect(hosted.host.memory()?.range).toEqual(A)
  })

  it('AC-3304.1: 그 뒤 C를 keep 없이 불러오면 지금처럼 C로 바뀐다', async () => {
    const hosted = hostUnderTest()
    await loadInto(hosted.host, 'a', A_TEXT, A)
    await loadInto(hosted.host, 'b', B_TEXT, { ...B, keep: false })
    await loadInto(hosted.host, 'c', B_TEXT, B)
    expect(hosted.sent.map((m) => [m.type, m.streamId])).toEqual([
      ['loaded', 'a'],
      ['loaded', 'b'],
      ['loaded', 'c'],
    ])

    const views = ask(hosted)
    // A 기간은 이제 범위 밖, C(옛 도우미 v2 답) 기간은 처방별 결과와 old-helper
    expect(views.slice(0, 4)).toEqual([{ kind: 'none' }, { kind: 'none' }, { kind: 'none' }, { kind: 'none' }])
    expect(views.slice(4).map((view) => ('kind' in view ? view.kind : view.type))).toEqual(['split', 'old-helper'])
    expect(hosted.host.memory()?.range).toEqual(B)
  })

  it('AC-3304.1: keep: true는 keep 없음과 같다(메모리를 바꾼다). keep: false로 실패한 불러오기도 메모리를 그대로 둔다', async () => {
    const kept = hostUnderTest()
    await loadInto(kept.host, 'a', A_TEXT, A)
    await loadInto(kept.host, 'b', B_TEXT, { ...B, keep: true })
    expect(kept.host.memory()?.range).toEqual(B)

    const failed = hostUnderTest()
    await loadInto(failed.host, 'a', A_TEXT, A)
    await loadInto(failed.host, 'b', helperJson({ v: 1 }), { ...B, keep: false })
    expect(failed.sent.map((m) => m.type)).toEqual(['loaded', 'failed'])
    expect(failed.host.memory()?.range).toEqual(A)
  })
})

// ── v4 답(first90): v3 답 + 접수 줄 다섯째 칸(그 환자·날의 90일초진 접수 수) ──
// 1번 환자가 10/5에 다시 온 접수가 90일초진이다. 2번 환자의 9/1(첫 내원일) 줄에도 1을 두어 신환 쪽으로 세는지 본다. 숫자는 모두 지어낸 값이다
const V4_LINES = receptionsOf(ROWS).map(([person, day, receptions, first]) => [
  person,
  day,
  receptions,
  first,
  (person === CHARTS[0] && day === '20261005') || (person === CHARTS[1] && day === '20260901') ? 1 : 0,
])
const v4Json = () => v3Json({ v: 4, patientDays: V4_LINES })
const totalsOn = (view: StatsLoaded, day: string) => dayOf(view, day)?.totals

describe('AC-4402.2·AC-4402.4 loadJob: v4 답이면 날·달 저장 줄에 first90', () => {
  it('AC-4402.2·AC-4402.4: 날 줄 totals에 first90(첫 내원일 줄은 빼고), 재진은 그만큼 준다', () => {
    const { view } = loadJob(v4Json(), OPTS)
    expect(totalsOn(view, '2026-09-01')).toEqual({ patients: 2, newPatients: 2, first90: 0, returning: 0, unknown: 0 })
    expect(totalsOn(view, '2026-10-05')).toEqual({ patients: 1, newPatients: 0, first90: 1, returning: 0, unknown: 0 })
    expect(totalsOn(view, TODAY)).toEqual({ patients: 1, newPatients: 0, first90: 0, returning: 1, unknown: 0 })
  })

  it('AC-4402.4: 달 줄 totals의 first90은 그 달 날 줄의 합이고, 날·달 줄 모두 저장 검사를 지난다', () => {
    const { view } = loadJob(v4Json(), OPTS)
    expect(monthIn(view, '2026-09')?.totals).toEqual({ patients: 5, newPatients: 5, first90: 0, returning: 0, unknown: 0 })
    expect(monthIn(view, '2026-10')?.totals).toEqual({ patients: 1, newPatients: 0, first90: 1, returning: 0, unknown: 0 })
    for (const month of view.months ?? []) expect(validateMonthPayload(JSON.parse(JSON.stringify(month)))).toEqual(month)
    for (const day of view.days ?? []) expect(validateDayPayload(JSON.parse(JSON.stringify(day)))).toEqual(day)
  })

  it('AC-4402.2: first90 말고는 v3 답과 같다(재진에 90일초진을 더하면 v3 값)', () => {
    const v3 = loadJob(v3Json(), OPTS).view
    const v4 = loadJob(v4Json(), OPTS).view
    const folded = <T extends { totals: Totals }>(line: T): T => {
      const { first90 = 0, ...totals } = line.totals
      return { ...line, totals: { ...totals, returning: totals.returning + first90 } }
    }
    expect({ ...v4, days: v4.days?.map(folded), months: v4.months?.map(folded) }).toEqual(v3)
    expectNoPatientData(v4)
  })

  it('AC-4402.3: v2·v3 답의 날·달 저장 줄 totals에는 first90 열쇠가 없다', () => {
    for (const text of [helperJson(), v3Json()]) {
      const { view } = loadJob(text, OPTS)
      for (const line of [...(view.days ?? []), ...(view.months ?? [])]) expect(Object.keys(line.totals).sort()).toEqual(['newPatients', 'patients', 'returning', 'unknown'])
    }
  })

  it('AC-4402.1: Worker 메모리(BitMemory)에 답의 판이 남는다', () => {
    expect(loadJob(helperJson(), OPTS).bit.v).toBe(2)
    expect(loadJob(v3Json(), OPTS).bit.v).toBe(3)
    expect(loadJob(v4Json(), OPTS).bit.v).toBe(4)
  })
})

describe('AC-4409.1·AC-4409.2 loadJob: 날 저장 줄 처방마다 once', () => {
  it('AC-4409.1·AC-4409.2: 첫 내원일 처방을 그날만 받은 신환 수. 1번 환자는 10/5에 MM042를 또 받아 9/1에서 빠진다', () => {
    const { view } = loadJob(helperJson(), OPTS)
    const onceOn = (day: string) => dayOf(view, day)?.rx.map((x) => [x.code, x.newPatients, x.once])
    expect(onceOn('2026-09-01')).toEqual([['MM042', 2, 1]])
    expect(onceOn('2026-09-02')).toEqual([
      ['B4001', 1, 1],
      ['MM042', 1, 1],
    ])
    expect(onceOn('2026-10-05')).toEqual([['MM042', 0, 0]])
  })

  it('AC-4409.2: 옛 도우미(v2)·v3·v4 답 모두 같은 once다(Worker가 진료 줄로 센다). 달 줄 처방에는 once가 없다', () => {
    const onceLists = (text: string) => {
      const { view } = loadJob(text, OPTS)
      for (const month of view.months ?? []) for (const x of month.rx) expect('once' in x).toBe(false)
      return (view.days ?? []).map((day) => day.rx.map((x) => x.once))
    }
    const v2 = onceLists(helperJson())
    expect(v2.flat().every((n) => typeof n === 'number')).toBe(true)
    expect(onceLists(v3Json())).toEqual(v2)
    expect(onceLists(v4Json())).toEqual(v2)
  })
})

// ── 통계 '예약·전환'의 Block 전환(spec sunap-ilji AC-4906.3): 세 칸 묻기에 Block·물리치료 묶음 정의가 오면 메모리의 접수·진료 줄로 그 기간 sunapRates를 함께 돌려준다 ──
// v4 답(위 V4_LINES): 1번 환자 10/5 = 90일초진. Block = MM042, 물리치료 = B4001(3번 환자 9/2만). 묶음 열쇠는 지어낸 값이다
describe('AC-4906.3 sectionsJob·sections: 세 칸 보기와 함께 sunapRates', () => {
  const SUNAP = { block: { id: 't00000000000000a1', codes: ['MM042'] }, pt: { id: 't00000000000000a2', codes: ['B4001'] } }
  const RATE_KEYS = ['block_n', 'd90_block', 'd90_n', 'first_block', 'first_n', 'pt_n', 'ret_block', 'ret_n', 'visits']
  const ratesOf = (view: BitSectionsView): SunapRates => {
    const ready = readyIn(view)
    if (ready.sunap === undefined) throw new Error('sunap이 없다')
    return ready.sunap
  }

  it('AC-4906.3: 불러온 범위 전체 — 환자·날마다 초진·90일초진·재진·Block·물리치료와 각 구분의 Block 수이고, 숫자 아홉 칸뿐이다', () => {
    const view = sectionsJob(loadJob(v4Json(), OPTS).bit, { ...WHOLE, sunap: SUNAP })
    const rates = ratesOf(view)
    expect(Object.keys(rates).sort()).toEqual(RATE_KEYS)
    expect(rates).toEqual({ visits: 7, first_n: 5, d90_n: 1, ret_n: 1, block_n: 6, pt_n: 1, first_block: 4, d90_block: 1, ret_block: 1 })
    // 세 칸은 sunap 없이 묻은 답과 같다(묶음과 함께 오는 원장님별 sunapDoctors도 뺀다, spec sunap-doctors AC-5004.1)
    const { sunap, sunapDoctors, ...rest } = readyIn(view)
    expect(sunap).toBe(rates)
    expect(sunapDoctors?.total).toEqual(rates)
    expect(rest).toEqual(sectionsJob(loadJob(v4Json(), OPTS).bit, WHOLE))
  })

  it('AC-4906.3: 불러온 범위의 일부를 고르면 그 기간 환자·날만 센다', () => {
    expect(ratesOf(sectionsJob(loadJob(v4Json(), OPTS).bit, { ...OCTOBER_ON, previous: SEPTEMBER, sunap: SUNAP }))).toEqual({
      visits: 2,
      first_n: 0,
      d90_n: 1,
      ret_n: 1,
      block_n: 2,
      pt_n: 0,
      first_block: 0,
      d90_block: 1,
      ret_block: 1,
    })
  })

  it('AC-4906.3: v3 답(90일초진 칸 없음)이면 다시 온 날은 모두 재진이다', () => {
    expect(ratesOf(sectionsJob(loadJob(v3Json(), OPTS).bit, { ...WHOLE, sunap: SUNAP }))).toMatchObject({ first_n: 5, d90_n: 0, ret_n: 2, d90_block: 0, ret_block: 2 })
  })

  it('AC-4906.3: 묶음 정의가 없으면 sunap 열쇠가 없고, 불러온 적 없음·범위 밖·옛 도우미는 지금 답 그대로다', () => {
    expect('sunap' in readyIn(sectionsJob(loadJob(v4Json(), OPTS).bit, WHOLE))).toBe(false)
    expect(sectionsJob(null, { ...WHOLE, sunap: SUNAP })).toEqual({ kind: 'none' })
    expect(sectionsJob(loadJob(v4Json(), OPTS).bit, { from: '2026-08-01', to: TODAY, sunap: SUNAP })).toEqual({ kind: 'none' })
    expect(sectionsJob(loadJob(helperJson(), OPTS).bit, { ...WHOLE, sunap: SUNAP })).toEqual({ kind: 'old-helper' })
  })

  it('AC-4906.3: Worker 입구(host.sections)에 묶음이 오면 불러온 뒤 sections-result에 sunap을 실어 보내고, 차트번호·묶음 이름이 없다', async () => {
    const { host, sent } = hostUnderTest()
    bridgeMessages('s1', v4Json()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1'))
    sent.length = 0
    host.sections({ ...sectionsRequest('b1', WHOLE), sunap: SUNAP })
    expect(sent).toHaveLength(1)
    const [reply] = sent
    if (reply.type !== 'sections-result') throw new Error('sections-result가 아니다')
    expect(reply.streamId).toBe('b1')
    expect(ratesOf(reply.view)).toEqual(ratesOf(sectionsJob(loadJob(v4Json(), OPTS).bit, { ...WHOLE, sunap: SUNAP })))
    expectOnlyLabelsAndNumbers(sent)
  })

  it('AC-4906.3: 화면 입구 requestSections → (구조화 복제) → Worker 입구로 이어도 같은 숫자다(빼는 처방·조건이 빠지지 않고 이름·차례는 가지 않는다)', async () => {
    const sent: StatsWorkerMessage[] = []
    const received: StatsSectionsRequest[] = []
    const worker = {
      onmessage: null as ((event: MessageEvent<StatsWorkerMessage>) => void) | null,
      onerror: null,
      onmessageerror: null,
      postMessage: (request: StatsSectionsRequest) => {
        const copy = structuredClone(request)
        received.push(copy)
        host.sections(copy)
      },
    }
    const host = createStatsHost((message) => {
      sent.push(message)
      queueMicrotask(() => worker.onmessage?.({ data: structuredClone(message) } as MessageEvent<StatsWorkerMessage>))
    })
    bridgeMessages('s1', v4Json()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1'))
    const block = { id: 't00000000000000a3', codes: ['MM042'], out: ['ZZ999'], cond: [{ code: 'MM042', unless: ['B4001'] }], name: '가짜 블록', sortOrder: 0 }
    const pt = { ...SUNAP.pt, name: '가짜 물리치료', sortOrder: 1 }
    const view = await requestSections(worker as unknown as WorkerLike, { ...WHOLE, sunap: { block, pt } })
    expect(received.at(-1)?.sunap).toEqual({ block: { id: block.id, codes: block.codes, out: block.out, cond: block.cond }, pt: SUNAP.pt })
    expect(JSON.stringify(received)).not.toContain('가짜')
    expect(ratesOf(view)).toEqual(ratesOf(sectionsJob(loadJob(v4Json(), OPTS).bit, { ...WHOLE, sunap: { block: received.at(-1)!.sunap!.block, pt: SUNAP.pt } })))
  })
})

// ── 통계 '예약·전환'의 원장님별(spec sunap-doctors AC-5004.1): 묶음을 실어 물으면 같은 기간·접수 줄·처방 줄·묶음과 접수 줄 진료의로 원장님별 표를 함께 싣는다 ──
// v4 답(위 V3_EXTRA 접수 줄): 김가상(D9001) = 1번 9/1·3번 9/2·5번 9/3·1번 10/5(90일초진), 이가상(D9002) = 2번 9/1·4번 9/2·6번 11/1(재진).
// Block = MM042, 물리치료 = B4001(3번 환자 9/2만). 묶음 열쇠는 지어낸 값이다
describe('AC-5004.1 sectionsJob·sections: 묶음을 실어 물으면 원장님별 표(sunapDoctors)', () => {
  const SUNAP = { block: { id: 't00000000000000b1', codes: ['MM042'] }, pt: { id: 't00000000000000b2', codes: ['B4001'] } }
  const KIM = { visits: 4, first_n: 3, d90_n: 1, ret_n: 0, block_n: 3, pt_n: 1, first_block: 2, d90_block: 1, ret_block: 0 }
  const LEE = { visits: 3, first_n: 2, d90_n: 0, ret_n: 1, block_n: 3, pt_n: 0, first_block: 2, d90_block: 0, ret_block: 1 }
  const doctorsOf = (view: BitSectionsView) => {
    const ready = readyIn(view)
    if (!('sunapDoctors' in ready) || ready.sunapDoctors === undefined) throw new Error('sunapDoctors 열쇠가 없다')
    return ready.sunapDoctors
  }

  it('AC-5004.1: 불러온 범위 전체 — 원장님마다 sunapRates와 같은 규칙으로 세고(내원 많은 차례), 합계는 같은 답의 sunap과 같다', () => {
    const view = sectionsJob(loadJob(v4Json(), OPTS).bit, { ...WHOLE, sunap: SUNAP })
    const table = doctorsOf(view)
    if (table === null) throw new Error('원장님 두 분인데 표가 없다')
    expect(table.rows.map((row) => [row.label, row.rates])).toEqual([
      ['김가상', KIM],
      ['이가상', LEE],
    ])
    expect(table.total).toEqual(readyIn(view).sunap)
  })

  it('AC-5004.1: 불러온 범위의 일부를 고르면 그 기간 환자·날만 원장님별로 센다', () => {
    const table = doctorsOf(sectionsJob(loadJob(v4Json(), OPTS).bit, { ...OCTOBER_ON, previous: SEPTEMBER, sunap: SUNAP }))
    expect(table?.rows.map((row) => [row.label, row.rates.visits, row.rates.d90_n, row.rates.ret_n])).toEqual([
      ['김가상', 1, 1, 0],
      ['이가상', 1, 0, 1],
    ])
  })

  it('AC-5004.1: 접수 줄에 진료의가 없는 환자·날은 "진료의 미지정" 줄로 함께 나온다', () => {
    // 6번 환자 11/1 접수만 진료의를 비운다 → 김가상 4 · 이가상 2 · 미지정 1
    const visits = V3_EXTRA.visits.map((line) => (line[0] === CHARTS[5] ? [...line.slice(0, 4), null] : line))
    const view = sectionsJob(loadJob(v3Json({ v: 4, patientDays: V4_LINES, visits }), OPTS).bit, { ...WHOLE, sunap: SUNAP })
    const table = doctorsOf(view)
    expect(table?.rows.map((row) => [row.label, row.rates.visits])).toEqual([
      ['김가상', 4],
      ['이가상', 2],
      ['진료의 미지정', 1],
    ])
    expect(table?.total).toEqual(readyIn(view).sunap)
  })

  it('AC-5004.1: 그 기간 원장님이 한 분 이하면 null이고, 묶음 없이 물으면 sunapDoctors 열쇠가 없다', () => {
    const { bit } = loadJob(v4Json(), OPTS)
    // 10월은 1번 환자 10/5(김가상)뿐이다(차트번호 없는 접수는 환자·날 줄이 없다)
    const october = readyIn(sectionsJob(bit, { from: '2026-10-01', to: '2026-10-31', sunap: SUNAP }))
    expect(october.sunap?.visits).toBe(1)
    expect('sunapDoctors' in october).toBe(true)
    expect(october.sunapDoctors).toBeNull()
    expect('sunapDoctors' in readyIn(sectionsJob(bit, WHOLE))).toBe(false)
    expect(sectionsJob(loadJob(helperJson(), OPTS).bit, { ...WHOLE, sunap: SUNAP })).toEqual({ kind: 'old-helper' })
  })

  it('AC-5004.1·AC-2702.4: Worker 입구(host.sections)의 sections-result에 원장님별 표가 실리고, 원장님 이름과 수뿐이다(진료의 코드·차트번호 없음)', async () => {
    const { host, sent } = hostUnderTest()
    bridgeMessages('s1', v4Json()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1'))
    sent.length = 0
    host.sections({ ...sectionsRequest('b1', WHOLE), sunap: SUNAP })
    expect(sent).toHaveLength(1)
    const [reply] = sent
    if (reply.type !== 'sections-result') throw new Error('sections-result가 아니다')
    const table = doctorsOf(reply.view)
    expect(table?.rows.map((row) => [row.label, row.rates])).toEqual([
      ['김가상', KIM],
      ['이가상', LEE],
    ])
    expect(table?.rows.map((row) => row.code)).toEqual([null, null])
    expectOnlyLabelsAndNumbers(sent)
  })
})

// ── v5 답(new-mark): v4 답(위 V4_LINES) + 접수 줄 여섯째 칸(그 환자·날 센 접수 가운데 비트 내원 구분 '1' 신환 표시 수) ──
// 신환 날 = 1번 9/1 · 3번 9/2 · 4번 9/2 · 6번 11/1(첫 내원 2025년인 옛 환자인데 표시). 2번 9/1 · 5번 9/3은 첫 내원일인데 표시가 없다
// (2번 9/1은 V4_LINES 그대로 90일초진 1건). 1번 10/5는 90일초진. 숫자는 모두 지어낸 값이다
const V5_MARKED = new Set([`${CHARTS[0]}|20260901`, `${CHARTS[2]}|20260902`, `${CHARTS[3]}|20260902`, `${CHARTS[5]}|20261101`])
const V5_LINES = V4_LINES.map((line) => [...line, V5_MARKED.has(`${line[0]}|${line[1]}`) ? 1 : 0])
const v5Json = (over: Record<string, unknown> = {}) => v3Json({ v: 5, patientDays: V5_LINES, ...over })

// ── 원장님별 매출 = 접수 원장님(stats-board AC-10009.2): 환자·날 진료비(pays)를 그날 그 환자 접수 줄의 null 아닌 가장 작은 진료의 코드에 더한다 ──
// 위 V3_EXTRA 접수 줄: 김가상(D9001) = 1번 9/1·3번 9/2·5번 9/3·1번 10/5, 이가상(D9002) = 2번 9/1·4번 9/2·6번 11/1. 금액은 지어낸 값이다
describe('AC-10009.2 sectionsJob·loadJob: 원장님별 매출은 접수 원장님 기준', () => {
  const PAYS = [
    [CHARTS[0], '20260901', 35_000], // 1번 9/1 → 김가상
    [CHARTS[1], '20260901', 20_000], // 2번 9/1 → 이가상
    [CHARTS[3], '20260902', 10_000], // 4번 9/2 → 이가상
    [CHARTS[0], '20261005', 7_000], // 1번 10/5 → 김가상
    [NO_RX_CHART, '20261005', 5_000], // 7번은 그날 접수 줄이 없다 → 진료의 미지정
  ]
  // 수납 진료의 금액(doctorDays)은 접수 원장님과 달라도 쓰지 않는다
  const PAID = v5Json({ pays: PAYS, doctorDays: [['20260901', 'D9002', 99_999]] })

  it('AC-10009.2: sectionsJob의 원장님별 매출 = 그 원장님 접수 날 환자들의 진료비 합, 건당 진료비 = 매출 ÷ 그 원장님 접수 건수', () => {
    const { doctors } = readyIn(sectionsJob(loadJob(PAID, OPTS).bit, WHOLE))
    if (doctors.kind !== 'table') throw new Error('원장님 표가 없다')
    expect(doctors.rows.map((row) => [row.label, row.visits, row.amount, row.perVisit])).toEqual([
      ['김가상', 4, 42_000, 10_500],
      ['이가상', 3, 30_000, 10_000],
      ['진료의 미지정', 1, 5_000, 5_000],
    ])
    expect(doctors.total).toMatchObject({ visits: 8, amount: 77_000, perVisit: 9_625, share: 1 })
  })

  it('AC-10009.2: 고른 기간 안 진료비만 센다', () => {
    const { doctors } = readyIn(sectionsJob(loadJob(PAID, OPTS).bit, { ...OCTOBER_ON, previous: SEPTEMBER }))
    if (doctors.kind !== 'table') throw new Error('원장님 표가 없다')
    expect(doctors.rows.map((row) => [row.label, row.amount])).toEqual([
      ['김가상', 7_000],
      ['이가상', 0],
      ['진료의 미지정', 5_000],
    ])
  })

  it('AC-10009.2: 달 줄 sections의 원장님 매출도 같은 규칙이다', () => {
    const sections = loadJob(PAID, OPTS).view.sections
    if (!sections) throw new Error('sections가 없다')
    expect(sections[0]!.doctors).toEqual([
      { name: '김가상', patients: 3, newPatients: 2, amount: 35_000 },
      { name: '이가상', patients: 2, newPatients: 1, amount: 30_000 }, // 9월 신환 날은 4번 9/2뿐(2번 9/1은 표시 없음)
    ])
  })
})

describe('AC-6202.1 loadJob: v5 답이면 날·달 저장 줄의 신환은 신환 날', () => {
  it('AC-6202.1: 날 줄 — 신환 = 표시 줄 수, 90일초진 = 표시 없는 줄의 다섯째 칸 합, 재진 = 접수 − 신환 − 90일초진', () => {
    const { view } = loadJob(v5Json(), OPTS)
    expect(totalsOn(view, '2026-09-01')).toEqual({ patients: 2, newPatients: 1, first90: 1, returning: 0, unknown: 0 })
    expect(totalsOn(view, '2026-09-02')).toEqual({ patients: 2, newPatients: 2, first90: 0, returning: 0, unknown: 0 })
    expect(totalsOn(view, '2026-09-03')).toEqual({ patients: 1, newPatients: 0, first90: 0, returning: 1, unknown: 0 })
    expect(totalsOn(view, '2026-10-05')).toEqual({ patients: 1, newPatients: 0, first90: 1, returning: 0, unknown: 0 })
    expect(totalsOn(view, TODAY)).toEqual({ patients: 1, newPatients: 1, first90: 0, returning: 0, unknown: 0 })
  })

  it('AC-6202.1: 달 줄 totals는 날 줄의 합이고, 날·달 줄 모두 저장 검사를 지나며 환자 자료가 없다', () => {
    const { view } = loadJob(v5Json(), OPTS)
    expect(monthIn(view, '2026-09')?.totals).toEqual({ patients: 5, newPatients: 3, first90: 1, returning: 1, unknown: 0 })
    expect(monthIn(view, '2026-10')?.totals).toEqual({ patients: 1, newPatients: 0, first90: 1, returning: 0, unknown: 0 })
    expect(monthIn(view, '2026-11')?.totals).toEqual({ patients: 1, newPatients: 1, first90: 0, returning: 0, unknown: 0 })
    for (const month of view.months ?? []) expect(validateMonthPayload(JSON.parse(JSON.stringify(month)))).toEqual(month)
    for (const day of view.days ?? []) expect(validateDayPayload(JSON.parse(JSON.stringify(day)))).toEqual(day)
    expectNoPatientData(view)
  })

  it('AC-6202.1: Worker 메모리(BitMemory)에 답의 판 5가 남는다', () => {
    expect(loadJob(v5Json(), OPTS).bit.v).toBe(5)
  })
})

describe('AC-6202.2·AC-6202.4 loadJob·splitJob: v5 답이면 처방별 신환·재진도 신환 날', () => {
  const MM042 = (newPatients: number, returning: number) => ({ code: 'MM042', label: '표층열치료', newPatients, returning, total: newPatients + returning })
  const NO_B4001 = { code: 'B4001', label: '일반혈액검사', newPatients: 0, returning: 0, total: 0 }

  it('AC-6202.4: memory.days의 신환은 도우미 날 숫자 대신 그날 신환 날인 접수 줄 수다(없는 날은 0)', () => {
    const { memory } = loadJob(v5Json({ days: SPLIT_DAYS }), OPTS)
    expect(memory.days).toEqual([
      { date: '2026-09-01', visits: 2, patients: 2, newPatients: 1 },
      { date: '2026-09-02', visits: 2, patients: 2, newPatients: 2 },
      { date: '2026-09-03', visits: 1, patients: 1, newPatients: 0 },
      { date: '2026-10-05', visits: 1, patients: 1, newPatients: 0 },
      { date: '2026-11-01', visits: 1, patients: 1, newPatients: 1 },
    ])
  })

  it('AC-6202.2·AC-6202.4: splitJob — 처방 줄은 신환 날이면 신환(첫 내원일과 상관없다), 날 합계 신환은 그날 신환 날인 접수 줄 수', () => {
    const view = splitIn(splitJob(loadJob(v5Json({ days: SPLIT_DAYS }), OPTS).memory, WHOLE))
    expect(view.split).toMatchObject({ visits: 7, patients: 7, newPatients: 4, returning: 3 })
    expect(view.split.lines).toEqual([MM042(3, 2), { code: 'B4001', label: '일반혈액검사', newPatients: 1, returning: 0, total: 1 }])
    const on = (date: string) => view.days.find((day) => day.date === date)
    expect(on('2026-09-01')).toEqual({ date: '2026-09-01', visits: 2, patients: 2, newPatients: 1, returning: 1, lines: [MM042(1, 1), NO_B4001] })
    expect(on('2026-09-03')).toEqual({ date: '2026-09-03', visits: 1, patients: 1, newPatients: 0, returning: 1, lines: [MM042(0, 1), NO_B4001] })
    expect(on(TODAY)).toEqual({ date: TODAY, visits: 1, patients: 1, newPatients: 1, returning: 0, lines: [MM042(1, 0), NO_B4001] })
    expectNoPatientInSplit(view)
  })

  it('AC-6202.6: v2·v3·v4 답의 memory.days 신환은 지금처럼 도우미 날 숫자이고, 처방 줄은 첫 내원일 = 그날이 신환이다', () => {
    const olds = [helperJson({ days: SPLIT_DAYS }), v3Json({ days: SPLIT_DAYS }), v3Json({ v: 4, patientDays: V4_LINES, days: SPLIT_DAYS })]
    for (const text of olds) {
      const { memory } = loadJob(text, OPTS)
      expect(memory.days.map((day) => day.newPatients)).toEqual([2, 2, 1, 0, 0])
      expect(memory.rows.filter((row) => row.f === row.d)).toHaveLength(5) // 9월 다섯 환자의 첫 내원일 줄
    }
  })
})

describe('AC-6202.3 sectionsJob: v5 답이면 원장님별·환자 구성의 신환은 그 환자의 가장 이른 신환 날', () => {
  it('AC-6202.3: 신환 날이 없는 환자(2번·5번)는 신환이 아니고, 옛 환자라도 신환 날이면(6번 11/1) 신환이다', () => {
    const { mix, doctors } = readyIn(sectionsJob(loadJob(v5Json(), OPTS).bit, WHOLE))
    expect(mix.all.total).toEqual({ people: 6, visits: 8 })
    expect(mix.new.total).toEqual({ people: 4, visits: 4 })
    if (doctors.kind !== 'table') throw new Error('원장님 표가 없다')
    expect(doctors.total).toMatchObject({ patients: 6, newPatients: 4, visits: 8 })
    expect(rowOf(doctors.rows, '김가상')).toMatchObject({ newPatients: 2 }) // 1번 9/1 · 3번 9/2 (5번 9/3은 표시 없음)
    expect(rowOf(doctors.rows, '이가상')).toMatchObject({ newPatients: 2 }) // 4번 9/2 · 6번 11/1 (2번 9/1은 표시 없음)
    expect(mix.new.total.people).toBe(doctors.total.newPatients)
  })

  it('AC-6202.3: 한 환자가 두 날 신환 표시면 가장 이른 날 하나만 신환 날로 본다(원장님별 신환은 한 번)', () => {
    // 1번 10/5 접수를 90일초진 대신 신환 표시로 바꾼다
    const lines = V5_LINES.map((line) => (line[0] === CHARTS[0] && line[1] === '20261005' ? [...line.slice(0, 4), 0, 1] : line))
    const { mix, doctors } = readyIn(sectionsJob(loadJob(v5Json({ patientDays: lines }), OPTS).bit, WHOLE))
    expect(mix.new.total).toEqual({ people: 4, visits: 4 }) // 1번은 9/1 접수 하나만
    if (doctors.kind !== 'table') throw new Error('원장님 표가 없다')
    expect(rowOf(doctors.rows, '김가상')).toMatchObject({ newPatients: 2 })
  })

  it('AC-6202.6: v3·v4 답은 지금처럼 첫 내원일로 센다(9월 신환 5명)', () => {
    for (const text of [v3Json(), v4Json()]) {
      const { mix, doctors } = readyIn(sectionsJob(loadJob(text, OPTS).bit, WHOLE))
      expect(mix.new.total).toEqual({ people: 5, visits: 5 })
      if (doctors.kind !== 'table') throw new Error('원장님 표가 없다')
      expect(doctors.total).toMatchObject({ newPatients: 5 })
    }
  })
})

// ── 몇 번까지 받나(stats-insights REQ-6103): 불러올 때 실은 묶음으로 메모리 전체(고른 기간과 상관없이)를 센다 ──
// 자료 끝 날 11/1 − 30일 = 10/2. 1번은 10/5에도 MM042를 받아 아직 다니는 중이고, 6번은 첫 내원이 2025년이라 대상 밖이다(v3·v4).
// v5 답이면 첫 내원일 = 가장 이른 신환 날이라 표시 없는 2번·5번은 대상이 아니다(new-mark와 같은 첫 내원일, toFirstVisits)
describe('AC-6103.1 sectionsJob·sections: 묶음을 실어 불러왔으면 세 칸 보기와 함께 dropoff', () => {
  const HEAT = { id: 't00000000000000b1', codes: ['MM042'] }
  const BLOOD = { id: 't00000000000000b2', codes: ['B4001'] }
  const WITH_GROUPS = { ...OPTS, groups: [HEAT, BLOOD] }
  const onlyOnce = (group: string, n: number) => ({ group, n, atLeast: [n, 0, 0, 0, 0, 0], ten: 0, once: n, average: 1, drop: 1 })

  it('AC-6103.1: v3·v4 답 — 첫 내원일이 불러온 기간 안이고 끝난 환자만 묶음마다 센다(묶음 차례)', () => {
    for (const text of [v3Json(), v4Json()]) {
      const view = readyIn(sectionsJob(loadJob(text, WITH_GROUPS).bit, WHOLE))
      expect(view.dropoff).toEqual([onlyOnce(HEAT.id, 3), onlyOnce(BLOOD.id, 1)])
    }
  })

  it('AC-6103.1: v5 답 — 첫 내원일은 신환 날(toFirstVisits)이다: 신환 표시가 없는 환자는 대상이 아니다', () => {
    const view = readyIn(sectionsJob(loadJob(v5Json(), WITH_GROUPS).bit, WHOLE))
    expect(view.dropoff).toEqual([onlyOnce(HEAT.id, 1), onlyOnce(BLOOD.id, 1)])
  })

  it('AC-6103.1: 고른 기간·견줄 기간과 상관없이 불러온 범위 전체로 센다', () => {
    const { bit } = loadJob(v3Json(), WITH_GROUPS)
    const whole = readyIn(sectionsJob(bit, WHOLE)).dropoff
    expect(readyIn(sectionsJob(bit, { ...OCTOBER_ON, previous: SEPTEMBER })).dropoff).toEqual(whole)
    expect(readyIn(sectionsJob(bit, { from: '2026-09-01', to: '2026-09-01' })).dropoff).toEqual(whole)
  })

  it('AC-6103.1: 묶음 없이 불러왔으면 dropoff 열쇠가 없고(지금 모양 그대로), v2 답은 묶음이 있어도 old-helper다', () => {
    expect('dropoff' in readyIn(sectionsJob(loadJob(v3Json(), OPTS).bit, WHOLE))).toBe(false)
    expect('dropoff' in readyIn(sectionsJob(loadJob(v3Json(), { ...OPTS, groups: [] }).bit, WHOLE))).toBe(false)
    expect(sectionsJob(loadJob(helperJson(), WITH_GROUPS).bit, WHOLE)).toEqual({ kind: 'old-helper' })
    // 대상이 없는 묶음뿐이면 빈 목록이다(열쇠는 있다)
    const nobody = { id: 't00000000000000b3', codes: ['ZZ999'] }
    expect(readyIn(sectionsJob(loadJob(v3Json(), { ...OPTS, groups: [nobody] }).bit, WHOLE)).dropoff).toEqual([])
  })

  it('AC-6103.1: Worker 일 — load에 실은 묶음으로 sections-result에 dropoff가 실리고, 묶음 열쇠와 숫자뿐 차트번호·환자 번호가 없다', async () => {
    const { host, sent } = hostUnderTest()
    bridgeMessages('s1', v3Json()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1', { groups: [HEAT, BLOOD] }))
    sent.length = 0
    host.sections(sectionsRequest('b1', OCTOBER_ON))
    expect(sent.map((m) => m.type)).toEqual(['sections-result'])
    const [reply] = sent
    if (reply?.type !== 'sections-result') throw new Error('sections-result가 아니다')
    const { dropoff } = readyIn(reply.view)
    expect(dropoff).toEqual([onlyOnce(HEAT.id, 3), onlyOnce(BLOOD.id, 1)])
    const json = JSON.stringify(dropoff)
    for (const id of CHARTS) expect(json).not.toContain(id)
    for (const key of [...SECTIONS_FORBIDDEN_KEYS, ...FORBIDDEN_KEYS]) expect(keysIn(dropoff)).not.toContain(key)
    expect(valuesIn(dropoff).every((text) => text === HEAT.id || text === BLOOD.id)).toBe(true)
  })
})

/// ── 신환 1명당 매출 = 그 달 신환(bit-total REQ-6911): 도우미 0.11.0의 v5 답(pays)이면 불러온 범위 전체(고른 기간과 상관없이)를 달마다 센다 ──
// 불러온 범위 6/1~11/1 → 달 줄 = 6월 ~ 11월(11월은 11/1까지). 대상 = 그 달 신환 표시가 있는 접수 줄의 환자. 금액·날은 모두 지어낸 값이다.
// 1번: 6/1 · 9/10 두 달에 신환 표시. 6/1 MM042 · 6/15 B4001(표시 없음) · 9/10 MM042. 금액 3만 · −5천(환불) · 7만(9월)
// 2번: 8/4 신환 표시 · MM042 · 12,345원 · 3번: 8/5 신환 표시 · MM042 · 100만 원 · 4번: 6/2가 첫 내원일인데 신환 표시 없음 → v5에선 신환이 아님
// 10~14번: 7/1 신환 표시 · MM042 · 10만 원씩(접수 줄·사람 줄에 없어도 된다)
describe('AC-6911.1·AC-6911.3 sectionsJob·sections: 금액 줄이 있는 답이면 세 칸 보기와 함께 달마다 신환 1명당 매출(values)', () => {
  const HEAT = { id: 't00000000000000c1', codes: ['MM042'] }
  const BLOOD = { id: 't00000000000000c2', codes: ['B4001'] }
  const VALUE_FROM = '2026-06-01'
  const VALUE_OPTS = { ...OPTS, from: VALUE_FROM, groups: [HEAT, BLOOD] }
  const VALUE_WHOLE = { from: VALUE_FROM, to: TODAY }
  const FIVE = [10, 11, 12, 13, 14].map(chart)
  const VALUE_ROWS = [
    [CHARTS[0], '20260601', 'MM042', '20260601'],
    [CHARTS[0], '20260615', 'B4001', '20260601'],
    [CHARTS[0], '20260910', 'MM042', '20260601'],
    [CHARTS[1], '20260804', 'MM042', '20260804'],
    [CHARTS[2], '20260805', 'MM042', '20260805'],
    [CHARTS[3], '20260602', 'MM042', '20260602'],
    ...FIVE.map((person) => [person, '20260701', 'MM042', '20260701']),
  ]
  const MARKED = new Set([
    `${CHARTS[0]}|20260601`,
    `${CHARTS[0]}|20260910`,
    `${CHARTS[1]}|20260804`,
    `${CHARTS[2]}|20260805`,
    ...FIVE.map((person) => `${person}|20260701`),
  ])
  const VALUE_DAYS = receptionsOf(VALUE_ROWS).map(([person, day, receptions, first]) => [person, day, receptions, first, 0, MARKED.has(`${person}|${day}`) ? 1 : 0])
  const VALUE_PAYS = [
    [CHARTS[0], '20260601', 30_000],
    [CHARTS[0], '20260615', -5_000],
    [CHARTS[0], '20260910', 70_000],
    [CHARTS[1], '20260804', 12_345],
    [CHARTS[2], '20260805', 1_000_000],
    [CHARTS[3], '20260602', 500_000],
    ...FIVE.map((person) => [person, '20260701', 100_000]),
  ]
  const valueJson = (over: Record<string, unknown> = {}) =>
    v3Json({ v: 5, from: VALUE_FROM, rows: VALUE_ROWS, patientDays: VALUE_DAYS, pays: VALUE_PAYS, ...over })
  const nobody = (month: string, to: string) => ({ month, to, n: 0, average: 0, times: 0, perVisit: 0, lines: [] })
  const VALUES = [
    // 1번: 3만 − 5천 = 2만 5천원, 내원 6/1 · 6/15 = 2날. MM042 + B4001은 5명이 안 돼 그 밖
    { month: '2026-06', to: '2026-06-30', n: 1, average: 25_000, times: 2, perVisit: 12_500, lines: [{ groups: null, n: 1, average: 25_000 }] },
    // 10~14번: 10만 원씩, 내원 1날씩
    { month: '2026-07', to: '2026-07-31', n: 5, average: 100_000, times: 1, perVisit: 100_000, lines: [{ groups: [HEAT.id], n: 5, average: 100_000 }] },
    // 2·3번: 1,012,345 ÷ 2 = 506,172.5 → 버림
    { month: '2026-08', to: '2026-08-31', n: 2, average: 506_172, times: 1, perVisit: 506_172, lines: [{ groups: null, n: 2, average: 506_172 }] },
    // 1번(9/10에 또 신환 표시): 그 달 금액 7만 원만
    { month: '2026-09', to: '2026-09-30', n: 1, average: 70_000, times: 1, perVisit: 70_000, lines: [{ groups: null, n: 1, average: 70_000 }] },
    nobody('2026-10', '2026-10-31'),
    nobody('2026-11', TODAY),
  ]
  const DATE_TEXT = /^\d{4}-\d{2}(-\d{2})?$/

  it('AC-6911.1: v5 답 + 금액 줄 — 6월 ~ 자료 끝 날(11/1)까지 달마다 그 달 신환 표시 환자의 그 달 금액·내원·받은 치료로 센다', () => {
    expect(readyIn(sectionsJob(loadJob(valueJson(), VALUE_OPTS).bit, VALUE_WHOLE)).values).toEqual(VALUES)
  })

  it('AC-6911.2: 두 달(6월·9월)에 신환 표시가 있는 1번은 두 달 모두에 들고 달마다 그 달 금액·내원만 센다', () => {
    const values = readyIn(sectionsJob(loadJob(valueJson(), VALUE_OPTS).bit, VALUE_WHOLE)).values!
    expect(values.find((row) => row.month === '2026-06')).toMatchObject({ n: 1, average: 25_000, times: 2 })
    expect(values.find((row) => row.month === '2026-09')).toMatchObject({ n: 1, average: 70_000, times: 1 })
  })

  it('AC-6911.3: 고른 기간·견줄 기간과 상관없이 불러온 범위 전체로 센다', () => {
    const { bit } = loadJob(valueJson(), VALUE_OPTS)
    expect(readyIn(sectionsJob(bit, { ...OCTOBER_ON, previous: SEPTEMBER })).values).toEqual(VALUES)
    expect(readyIn(sectionsJob(bit, { from: '2026-09-01', to: '2026-09-01' })).values).toEqual(VALUES)
  })

  it('AC-6911.1: 묶음 없이 불러왔어도 센다(받은 치료는 모두 진료만)', () => {
    const values = readyIn(sectionsJob(loadJob(valueJson(), { ...VALUE_OPTS, groups: [] }).bit, VALUE_WHOLE)).values!
    type Numbers = { month: string; to: string; n: number; average: number; times: number; perVisit: number }
    const numbers = (rows: readonly Numbers[]) => rows.map(({ month, to, n, average, times, perVisit }) => ({ month, to, n, average, times, perVisit }))
    expect(numbers(values)).toEqual(numbers(VALUES))
    expect(values.find((row) => row.month === '2026-07')?.lines).toEqual([{ groups: [], n: 5, average: 100_000 }])
  })

  it('AC-6911.1: 불러온 범위에 어느 달 1일도 없으면 values는 빈 목록이다(열쇠는 있다)', () => {
    const { bit } = loadJob(valueJson(), VALUE_OPTS)
    const late = { ...bit, range: { from: '2026-10-02', to: '2026-10-31' } }
    expect(readyIn(sectionsJob(late, { from: '2026-10-02', to: '2026-10-31' })).values).toEqual([])
  })

  it('AC-6911.3: 금액 줄이 없는 답(pays 없는 v5·v3·v4)이면 values 열쇠가 없고, 옛 value 열쇠는 어느 답에도 없다. v2 답은 old-helper다', () => {
    const withPays = readyIn(sectionsJob(loadJob(valueJson(), VALUE_OPTS).bit, VALUE_WHOLE))
    expect('values' in withPays).toBe(true)
    expect('value' in withPays).toBe(false)
    for (const view of [
      sectionsJob(loadJob(valueJson({ pays: undefined }), VALUE_OPTS).bit, VALUE_WHOLE),
      sectionsJob(loadJob(v3Json(), OPTS).bit, WHOLE),
      sectionsJob(loadJob(v4Json(), OPTS).bit, WHOLE),
      sectionsJob(loadJob(v5Json(), OPTS).bit, WHOLE),
    ]) {
      expect('values' in readyIn(view)).toBe(false)
      expect('value' in readyIn(view)).toBe(false)
    }
    expect(sectionsJob(loadJob(helperJson(), OPTS).bit, WHOLE)).toEqual({ kind: 'old-helper' })
  })

  it('AC-6911.3: Worker 일 — 금액은 메모리에만 남고 화면에는 달·1명당 숫자와 묶음 열쇠만 간다(환자 번호·환자별 금액 없음)', async () => {
    const { host, sent } = hostUnderTest()
    bridgeMessages('s1', valueJson()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1', VALUE_OPTS))
    const [loaded] = sent
    if (loaded?.type !== 'loaded') throw new Error('loaded가 아니다')
    // 달 줄의 원장님별 매출(amount)은 지금 그대로 있다. 환자·날 금액 줄과 그 금액(2번의 12,345원)은 없다
    expect(keysIn(loaded.view)).not.toContain('pays')
    expect(JSON.stringify(loaded.view)).not.toContain('12345')
    sent.length = 0
    host.sections(sectionsRequest('b1', OCTOBER_ON))
    const [reply] = sent
    if (reply?.type !== 'sections-result') throw new Error('sections-result가 아니다')
    const { values } = readyIn(reply.view)
    expect(values).toEqual(VALUES)
    const json = JSON.stringify(reply)
    for (const id of [...CHARTS, ...FIVE]) expect(json).not.toContain(id)
    expect(json).not.toContain('pays')
    expect(json).not.toContain('12345')
    for (const key of [...SECTIONS_FORBIDDEN_KEYS, ...FORBIDDEN_KEYS, 'amount', 'sum']) expect(keysIn(values)).not.toContain(key)
    expect(valuesIn(values).every((text) => text === HEAT.id || text === BLOOD.id || DATE_TEXT.test(text))).toBe(true)
  })

  // ── 고른 기간 그대로(pv-month REQ-7201): 묻기 from~to로 센 period ──
  // 6/1~9/30: 대상 1번(6/1·9/10 표시, 한 명) · 2·3번 · 10~14번 = 8명. 금액 9만 5천 + 12,345 + 100만 + 50만 = 1,607,345원
  // 내원 1번 3날(6/1·6/15·9/10) + 1 + 1 + 5 = 10날. 받은 치료 HEAT만 7명(1,512,345 ÷ 7 = 216,049.2 → 버림), 1번(HEAT + BLOOD)은 그 밖
  const SUMMER = { from: '2026-06-01', to: '2026-09-30' }
  const SUMMER_VALUE = {
    ...SUMMER,
    n: 8,
    average: 200_918,
    times: 1.2,
    perVisit: 160_734,
    lines: [
      { groups: [HEAT.id], n: 7, average: 216_049 },
      { groups: null, n: 1, average: 95_000 },
    ],
  }

  it('AC-7201.2: 금액 줄이 있는 답이면 ready 답에 period = 묻기 from~to로 센 고른 기간 숫자가 실리고 values는 그대로다', () => {
    const view = readyIn(sectionsJob(loadJob(valueJson(), VALUE_OPTS).bit, SUMMER))
    expect(view.period).toEqual(SUMMER_VALUE)
    expect(view.values).toEqual(VALUES)
  })

  it('AC-7201.2: 기간을 바꿔 다시 물으면 그 기간 숫자다(7월 한 달 = values 7월 줄과 같은 숫자, 신환 없는 10월은 0)', () => {
    const { bit } = loadJob(valueJson(), VALUE_OPTS)
    expect(readyIn(sectionsJob(bit, { from: '2026-07-01', to: '2026-07-31' })).period).toEqual({
      from: '2026-07-01',
      to: '2026-07-31',
      n: 5,
      average: 100_000,
      times: 1,
      perVisit: 100_000,
      lines: [{ groups: [HEAT.id], n: 5, average: 100_000 }],
    })
    expect(readyIn(sectionsJob(bit, OCTOBER_ON)).period).toEqual({ ...OCTOBER_ON, n: 0, average: 0, times: 0, perVisit: 0, lines: [] })
    expect(readyIn(sectionsJob(bit, SUMMER)).period).toEqual(SUMMER_VALUE)
  })

  it('AC-7201.2: 금액 줄이 없는 답(pays 없는 v5·v3·v4)이면 period 열쇠가 없다', () => {
    for (const view of [
      sectionsJob(loadJob(valueJson({ pays: undefined }), VALUE_OPTS).bit, VALUE_WHOLE),
      sectionsJob(loadJob(v3Json(), OPTS).bit, WHOLE),
      sectionsJob(loadJob(v4Json(), OPTS).bit, WHOLE),
      sectionsJob(loadJob(v5Json(), OPTS).bit, WHOLE),
    ]) {
      expect('period' in readyIn(view)).toBe(false)
    }
  })

  it('AC-7201.2: Worker 일 — period에는 기간·1명당 숫자와 묶음 열쇠만 간다(환자 번호·환자별 금액 없음)', async () => {
    const { host, sent } = hostUnderTest()
    bridgeMessages('s1', valueJson()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1', VALUE_OPTS))
    sent.length = 0
    host.sections(sectionsRequest('b1', SUMMER))
    const [reply] = sent
    if (reply?.type !== 'sections-result') throw new Error('sections-result가 아니다')
    const { period } = readyIn(reply.view)
    expect(period).toEqual(SUMMER_VALUE)
    const json = JSON.stringify(period)
    for (const id of [...CHARTS, ...FIVE]) expect(json).not.toContain(id)
    for (const key of [...SECTIONS_FORBIDDEN_KEYS, ...FORBIDDEN_KEYS, 'amount', 'sum', 'pays']) expect(keysIn(period)).not.toContain(key)
    expect(valuesIn(period).every((text) => text === HEAT.id || DATE_TEXT.test(text))).toBe(true)
  })
})


// ── 통계 합계 저장(admin-view REQ-8018): 불러올 때 날 줄에 그날 Block 전환 아홉 칸(sunap), 달 줄에 첫 진료가 그달인 신환의 몇 번까지 받나(dropoff) ──
// 묶음 열쇠는 지어낸 값이다. Block = MM042, 물리치료 = B4001(위 AC-4906.3과 같은 정의)
const SUM_SUNAP = { block: { id: 't00000000000000a1', codes: ['MM042'] }, pt: { id: 't00000000000000a2', codes: ['B4001'] } }
const SUM_HEAT = { id: 't00000000000000b1', codes: ['MM042'] }
const SUM_BLOOD = { id: 't00000000000000b2', codes: ['B4001'] }
const SUM_GROUPS = [SUM_HEAT, SUM_BLOOD]
const SUM_RATE_KEYS = ['block_n', 'd90_block', 'd90_n', 'first_block', 'first_n', 'pt_n', 'ret_block', 'ret_n', 'visits']
const NO_RATES: SunapRates = { visits: 0, first_n: 0, d90_n: 0, ret_n: 0, block_n: 0, pt_n: 0, first_block: 0, d90_block: 0, ret_block: 0 }
function sumRates(list: readonly SunapRates[]): SunapRates {
  const total = { ...NO_RATES }
  for (const rates of list) for (const key of SUM_RATE_KEYS as (keyof SunapRates)[]) total[key] += rates[key]
  return total
}
function tabRates(view: BitSectionsView): SunapRates {
  const rates = readyIn(view).sunap
  if (rates === undefined) throw new Error('sunap이 없다')
  return rates
}
function daySunap(view: StatsLoaded, day: string): SunapRates {
  const rates = dayOf(view, day)?.sunap
  if (rates === undefined) throw new Error(`${day} 날 줄에 sunap이 없다`)
  return rates
}
const inSpan = (day: string, span: { from: string; to: string }) => compareYmd(day, span.from) >= 0 && compareYmd(day, span.to) <= 0
// 그 달과 불러온 범위가 겹치는 기간(통계 탭에서 그 달을 고른 것과 같다)
function monthSpan(month: string, range: { from: string; to: string }) {
  const span = monthRange(month)
  return { from: compareYmd(span.from, range.from) >= 0 ? span.from : range.from, to: compareYmd(span.to, range.to) <= 0 ? span.to : range.to }
}
type SumLine = { group: string; n: number; atLeast: number[]; ten: number; once: number }
const additive = ({ group, n, atLeast, ten, once }: SumLine): SumLine => ({ group, n, atLeast, ten, once })
// 묶음마다 대상·k회 이상·10회 이상·1회만을 더한다(평균은 반올림한 값이라 더하지 않는다)
function summedLines(lines: readonly SumLine[]): SumLine[] {
  return SUM_GROUPS.flatMap(({ id }) => {
    const mine = lines.filter((line) => line.group === id)
    if (mine.length === 0) return []
    const sum = (pick: (line: SumLine) => number) => mine.reduce((total, line) => total + pick(line), 0)
    return [{ group: id, n: sum((line) => line.n), atLeast: [0, 1, 2, 3, 4, 5].map((k) => sum((line) => line.atLeast[k]!)), ten: sum((line) => line.ten), once: sum((line) => line.once) }]
  })
}

// 여러 달(6/1~11/1) v3 답. 첫 내원일은 넷째 칸이다. 자료 끝 날 11/1 − 30일 = 10/2
// 1번 6월(MM042 2날) · 2번 7월(MM042 1날) · 3번 7월(MM042 3날, B4001 1날) · 4번 8월(B4001 1날)
// 5번 9월(MM042 9/20·10/20 — 아직 다니는 중) · 6번 옛 환자(첫 내원 2025년)
const MONTHS_FROM = '2026-06-01'
const MONTHS_ROWS = [
  [CHARTS[0], '20260601', 'MM042', '20260601'],
  [CHARTS[0], '20260615', 'MM042', '20260601'],
  [CHARTS[1], '20260703', 'MM042', '20260703'],
  [CHARTS[2], '20260710', 'MM042', '20260710'],
  [CHARTS[2], '20260710', 'B4001', '20260710'],
  [CHARTS[2], '20260717', 'MM042', '20260710'],
  [CHARTS[2], '20260724', 'MM042', '20260710'],
  [CHARTS[3], '20260805', 'B4001', '20260805'],
  [CHARTS[4], '20260920', 'MM042', '20260920'],
  [CHARTS[4], '20261020', 'MM042', '20260920'],
  [CHARTS[5], '20260602', 'MM042', '20250101'],
  [CHARTS[5], '20261101', 'MM042', '20250101'],
]
const monthsJson = (from = MONTHS_FROM) => {
  const rows = MONTHS_ROWS.filter(([, day]) => day! >= from.replaceAll('-', ''))
  return v3Json({ from, rows, patientDays: receptionsOf(rows), days: [], doctorDays: [], visits: [] })
}
const MONTHS_OPTS = { ...OPTS, from: MONTHS_FROM, groups: SUM_GROUPS }
const MONTHS_WHOLE = { from: MONTHS_FROM, to: TODAY }
const GROUPED = { ...OPTS, groups: SUM_GROUPS }

describe('AC-8018.1 loadJob: 묶음 정의를 실어 불러오면 날 줄마다 그날 Block 전환 아홉 칸(sunap)', () => {
  it('AC-8018.1: 날 줄마다 sunap이 있고 그날 하루를 고른 통계 탭 Block 전환과 같다(9/2 · 10/5는 손으로 센 값)', () => {
    const { view, bit } = loadJob(v4Json(), { ...OPTS, sunap: SUM_SUNAP })
    expect(view.days?.map((day) => day.day)).toEqual(['2026-09-01', '2026-09-02', '2026-09-03', '2026-10-05', '2026-11-01'])
    for (const day of view.days ?? []) {
      expect(Object.keys(day.sunap ?? {}).sort()).toEqual(SUM_RATE_KEYS)
      expect(day.sunap).toEqual(tabRates(sectionsJob(bit, { from: day.day, to: day.day, sunap: SUM_SUNAP })))
      expect(validateDayPayload(day)).toStrictEqual(day)
    }
    // 9/2: 3번(신환·물리치료) · 4번(신환·Block)
    expect(daySunap(view, '2026-09-02')).toEqual({ visits: 2, first_n: 2, d90_n: 0, ret_n: 0, block_n: 1, pt_n: 1, first_block: 1, d90_block: 0, ret_block: 0 })
    // 10/5: 1번 90일초진 · Block
    expect(daySunap(view, '2026-10-05')).toEqual({ visits: 1, first_n: 0, d90_n: 1, ret_n: 0, block_n: 1, pt_n: 0, first_block: 0, d90_block: 1, ret_block: 0 })
  })

  it('AC-8018.1: 날 sunap을 더하면 통계 탭 Block 전환 숫자와 같다(불러온 범위 전체 · 일부 기간, v3·v4·v5 답)', () => {
    for (const text of [v3Json(), v4Json(), v5Json()]) {
      const { view, bit } = loadJob(text, { ...OPTS, sunap: SUM_SUNAP })
      for (const span of [WHOLE, OCTOBER_ON, SEPTEMBER]) {
        const days = (view.days ?? []).filter((day) => inSpan(day.day, span)).map((day) => day.sunap!)
        expect(sumRates(days)).toEqual(tabRates(sectionsJob(bit, { ...span, sunap: SUM_SUNAP })))
      }
    }
    const whole = loadJob(v4Json(), { ...OPTS, sunap: SUM_SUNAP }).view
    expect(sumRates((whole.days ?? []).map((day) => day.sunap!))).toEqual({ visits: 7, first_n: 5, d90_n: 1, ret_n: 1, block_n: 6, pt_n: 1, first_block: 4, d90_block: 1, ret_block: 1 })
  })

  it('AC-8018.1: 처방 없는 접수만 있는 환자도 그날 sunap 내원에 든다(Block·물리치료는 아님)', () => {
    const patientDays = [...receptionsOf(ROWS), [NO_RX_CHART, '20261005', 1, '20250101']]
    const { view } = loadJob(v3Json({ patientDays, people: [...PEOPLE, [NO_RX_CHART, null, null]] }), { ...OPTS, sunap: SUM_SUNAP })
    expect(daySunap(view, '2026-10-05')).toEqual({ visits: 2, first_n: 0, d90_n: 0, ret_n: 2, block_n: 1, pt_n: 0, first_block: 0, d90_block: 0, ret_block: 1 })
  })

  it('AC-8018.1: 묶음 정의 없이 불러오면 날 줄에 sunap 열쇠가 없고 지금 화면 값과 같다. v2 답(옛 도우미)·달 줄은 정의가 있어도 열쇠가 없다', () => {
    const plain = loadJob(v4Json(), OPTS).view
    for (const day of plain.days ?? []) expect('sunap' in day).toBe(false)
    const withSunap = loadJob(v4Json(), { ...OPTS, sunap: SUM_SUNAP }).view
    const withoutSunap = (day: NonNullable<StatsLoaded['days']>[number]) => {
      const copy = { ...day }
      delete copy.sunap
      return copy
    }
    expect({ ...withSunap, days: withSunap.days?.map(withoutSunap) }).toEqual(plain)
    for (const day of loadJob(helperJson(), { ...OPTS, sunap: SUM_SUNAP }).view.days ?? []) expect('sunap' in day).toBe(false)
    for (const month of withSunap.months ?? []) expect('sunap' in month).toBe(false)
  })

  it('AC-8018.1: 확인 건수가 있어 날 줄이 없으면(incomplete) 그대로 null이다', () => {
    const summary = { visits: 7, patients: 6, newPatients: 5, noChart: 1, duplicate: 0, noFirst: 0 }
    expect(loadJob(v3Json({ summary }), { ...OPTS, sunap: SUM_SUNAP }).view.days).toBeNull()
  })
})

describe('AC-8018.2 loadJob: 묶음을 실어 불러오면 달 줄에 첫 진료가 그달인 신환의 몇 번까지 받나(dropoff)', () => {
  it('AC-8018.2: 여러 달 — 달 전체가 불러온 범위 안인 달마다 asOf = 불러온 끝 날, 첫 진료가 그달인 신환만 센다(손으로 센 값)', () => {
    const { view } = loadJob(monthsJson(), MONTHS_OPTS)
    expect(view.months?.map((month) => month.month)).toEqual(['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'])
    const dropoffOn = (month: string) => monthIn(view, month)?.dropoff
    for (const month of ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10']) expect(dropoffOn(month)?.asOf).toBe(TODAY)
    expect(dropoffOn('2026-06')?.lines).toEqual([{ group: SUM_HEAT.id, n: 1, atLeast: [1, 1, 0, 0, 0, 0], ten: 0, once: 0, average: 2, drop: 2 }])
    expect(dropoffOn('2026-07')?.lines).toEqual([
      { group: SUM_HEAT.id, n: 2, atLeast: [2, 1, 1, 0, 0, 0], ten: 0, once: 1, average: 2, drop: 1 },
      { group: SUM_BLOOD.id, n: 1, atLeast: [1, 0, 0, 0, 0, 0], ten: 0, once: 1, average: 1, drop: 1 },
    ])
    expect(dropoffOn('2026-08')?.lines).toEqual([{ group: SUM_BLOOD.id, n: 1, atLeast: [1, 0, 0, 0, 0, 0], ten: 0, once: 1, average: 1, drop: 1 }])
    expect(dropoffOn('2026-09')?.lines).toEqual([]) // 5번은 10/20에도 받아 아직 다니는 중
    expect(dropoffOn('2026-10')?.lines).toEqual([])
    expect('dropoff' in monthIn(view, '2026-11')!).toBe(false) // 11월은 11/1까지만 불러와 그달 신환을 다 보지 못했다
    for (const month of view.months ?? []) expect(validateMonthPayload(month)).toStrictEqual(month)
  })

  it('AC-8018.2: 달 dropoff 줄을 묶음마다 더하면 통계 탭 몇 번까지 받나와 같다(대상·k회 이상·10회 이상·1회만, v3·v4·v5 답과 여러 달)', () => {
    const cases: [string, typeof GROUPED, { from: string; to: string }][] = [
      [monthsJson(), MONTHS_OPTS, MONTHS_WHOLE],
      [v3Json(), GROUPED, WHOLE],
      [v4Json(), GROUPED, WHOLE],
      [v5Json(), GROUPED, WHOLE],
    ]
    for (const [text, opts, whole] of cases) {
      const { view, bit } = loadJob(text, opts)
      const tab = readyIn(sectionsJob(bit, whole)).dropoff ?? []
      expect(tab.length).toBeGreaterThan(0)
      expect(summedLines((view.months ?? []).flatMap((month) => month.dropoff?.lines ?? []))).toEqual(tab.map(additive))
    }
    // 한 달에 대상이 모두 들면 그달 줄이 통계 탭 줄 그대로다(평균·빠지는 곳까지)
    const { view, bit } = loadJob(v3Json(), GROUPED)
    expect(monthIn(view, '2026-09')?.dropoff).toEqual({ asOf: TODAY, lines: readyIn(sectionsJob(bit, WHOLE)).dropoff })
    expect(monthIn(view, '2026-10')?.dropoff).toEqual({ asOf: TODAY, lines: [] })
  })

  it('AC-8018.2: 범위 첫날이 달 중간이면 그 첫 달에는 열쇠가 없다', () => {
    const { view } = loadJob(monthsJson('2026-06-02'), { ...MONTHS_OPTS, from: '2026-06-02' })
    expect(view.months?.[0]?.month).toBe('2026-06')
    expect('dropoff' in view.months![0]!).toBe(false)
    expect(monthIn(view, '2026-07')?.dropoff?.lines).toHaveLength(2)
  })

  it('AC-8018.2: 묶음 없이 불러오면(없음·빈 목록) 달 줄에 dropoff 열쇠가 없다. v2 답은 묶음이 있어도 없고, 날 줄에는 두지 않으며, 다른 칸은 묶음 없이 부른 값과 같다', () => {
    const plain = loadJob(v3Json(), OPTS).view
    for (const view of [plain, loadJob(v3Json(), { ...OPTS, groups: [] }).view]) for (const month of view.months ?? []) expect('dropoff' in month).toBe(false)
    for (const month of loadJob(helperJson(), GROUPED).view.months ?? []) expect('dropoff' in month).toBe(false)
    const grouped = loadJob(v3Json(), GROUPED).view
    for (const day of grouped.days ?? []) expect('dropoff' in day).toBe(false)
    const keysOf = (month: object) => Object.keys(month).filter((key) => key !== 'dropoff').sort()
    for (const month of grouped.months ?? []) expect(keysOf(month)).toEqual(keysOf(plain.months![0]!))
  })
})

describe('AC-8018.3 이미 저장하는 달 줄 rx·sections.mix는 통계 탭 숫자와 같다(새 열쇠 없이)', () => {
  const byCode = <T extends { code: string }>(lines: readonly T[]) => [...lines].sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
  const counts = (lines: readonly { code: string; patients: number; newPatients: number; returning: number }[]) =>
    lines.map(({ code, patients, newPatients, returning }) => [code, patients, newPatients, returning])

  it('AC-8018.3: 달 줄 payload.rx의 처방마다 환자·신환·재진 = 그달을 고른 처방별 신환·재진(splitJob) 줄의 합계·신환·재진(v2~v5 답과 여러 달)', () => {
    const cases: [string, typeof OPTS][] = [
      [helperJson(), OPTS],
      [v3Json(), OPTS],
      [v4Json(), OPTS],
      [v5Json(), OPTS],
      [monthsJson(), MONTHS_OPTS],
    ]
    for (const [text, opts] of cases) {
      const { view, memory } = loadJob(text, opts)
      expect(view.months?.length).toBeGreaterThan(0)
      for (const month of view.months ?? []) {
        const split = splitIn(splitJob(memory, monthSpan(month.month, view.range))).split
        expect(byCode(month.rx).map(({ code, patients, newPatients, returning }) => ({ code, total: patients, newPatients, returning }))).toEqual(
          byCode(split.lines).map(({ code, total, newPatients, returning }) => ({ code, total, newPatients, returning })),
        )
      }
    }
    // 손으로 본 값: 9월 MM042 = 1·2·4·5번 신환, B4001 = 3번 신환. v5 답이면 신환 표시가 있는 1·4번(MM042)·3번(B4001)만 신환이다
    expect(counts(monthIn(loadJob(v4Json(), OPTS).view, '2026-09')?.rx ?? [])).toEqual([
      ['B4001', 1, 1, 0],
      ['MM042', 4, 4, 0],
    ])
    expect(counts(monthIn(loadJob(v5Json(), OPTS).view, '2026-09')?.rx ?? [])).toEqual([
      ['B4001', 1, 1, 0],
      ['MM042', 4, 2, 2],
    ])
  })

  it('AC-8018.3: 달 줄 sections.mix = 그달을 고른 통계 탭 환자 구성 [전체] — 명·연령대는 그대로, 보험·동네는 5명 이상 보통 줄만(보험 모름 빼고)', () => {
    for (const text of [v3Json(), v4Json(), v5Json(), monthsJson()]) {
      const { view, bit } = loadJob(text, text === monthsJson() ? MONTHS_OPTS : OPTS)
      expect(view.sections?.length).toBeGreaterThan(0)
      for (const sections of view.sections ?? []) {
        const tab = readyIn(sectionsJob(bit, monthSpan(sections.month, view.range))).mix.all
        const large = (rows: typeof tab.insurance) =>
          rows.filter((row) => row.kind === 'row' && row.people >= 5 && row.label !== '보험 모름').map((row) => ({ name: row.label, people: row.people }))
        expect(sections.mix.people).toBe(tab.total.people)
        expect(sections.mix.age).toEqual(tab.age.map((row) => ({ name: row.label, people: row.people })))
        expect(sections.mix.insurance).toEqual(large(tab.insurance))
        expect(sections.mix.town).toEqual(large(tab.town))
      }
    }
  })
})

describe('AC-8018.4 Worker 입구: load에 실은 묶음 정의로 날 줄 sunap, 묶음으로 달 줄 dropoff', () => {
  it('AC-8018.4: host.load({ …, sunap, groups })의 loaded 답에 새 열쇠가 실리고 loadJob과 같다. 없으면 지금 답 그대로다', async () => {
    const { host, sent } = hostUnderTest()
    bridgeMessages('s1', v4Json()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1', { groups: SUM_GROUPS, sunap: SUM_SUNAP }))
    const [reply] = sent
    if (reply?.type !== 'loaded') throw new Error('loaded가 아니다')
    expect(reply.view).toEqual(loadJob(v4Json(), { ...GROUPED, sunap: SUM_SUNAP }).view)
    expect(reply.view.days?.every((day) => day.sunap !== undefined)).toBe(true)
    expect(monthIn(reply.view, '2026-09')?.dropoff).toBeDefined()

    const plain = hostUnderTest()
    bridgeMessages('s2', v4Json()).forEach((m) => plain.host.fromBridge(m))
    await plain.host.load(loadRequest('s2'))
    const [first] = plain.sent
    if (first?.type !== 'loaded') throw new Error('loaded가 아니다')
    expect(first.view).toEqual(loadJob(v4Json(), OPTS).view)
    expect(keysIn(first.view)).not.toContain('sunap')
    expect(keysIn(first.view)).not.toContain('dropoff')
  })

  it('AC-8018.4: 화면 입구 requestLoad → (구조화 복제) → Worker 입구로 이어도 같은 숫자다(묶음 이름·차례는 가지 않는다)', async () => {
    const received: StatsLoadRequest[] = []
    const worker = {
      onmessage: null as ((event: MessageEvent<StatsWorkerMessage>) => void) | null,
      onerror: null,
      onmessageerror: null,
      postMessage: (request: StatsLoadRequest) => {
        const copy = structuredClone(request)
        received.push(copy)
        void host.load(copy)
      },
    }
    const host = createStatsHost((message) => worker.onmessage?.({ data: structuredClone(message) } as MessageEvent<StatsWorkerMessage>))
    bridgeMessages('s1', v4Json()).forEach((m) => host.fromBridge(m))
    const block = { ...SUM_SUNAP.block, name: '가짜 블록', sortOrder: 0 }
    const pt = { ...SUM_SUNAP.pt, name: '가짜 물리치료', sortOrder: 1 }
    const view = await requestLoad(worker as unknown as WorkerLike, { streamId: 's1', ...GROUPED, sunap: { block, pt } })
    expect(received.at(-1)?.sunap).toEqual(SUM_SUNAP)
    expect(JSON.stringify(received)).not.toContain('가짜')
    expect(view).toEqual(loadJob(v4Json(), { ...GROUPED, sunap: SUM_SUNAP }).view)
  })
})

describe('AC-8018.5 새 열쇠에는 차트번호·생년월일·주소·접수 시각·진료의 코드·처방 코드가 없다', () => {
  it('AC-8018.5: 날 sunap은 숫자 아홉 칸, 달 dropoff는 자료 끝 날·묶음 열쇠·숫자뿐이다', () => {
    const cases: [string, typeof GROUPED][] = [
      [v4Json(), GROUPED],
      [v5Json(), GROUPED],
      [monthsJson(), MONTHS_OPTS],
    ]
    for (const [text, opts] of cases) {
      const { view } = loadJob(text, { ...opts, sunap: SUM_SUNAP })
      const added = [...(view.days ?? []).map((day) => day.sunap), ...(view.months ?? []).flatMap((month) => (month.dropoff ? [month.dropoff] : []))]
      expect(added.length).toBeGreaterThan(0)
      const json = JSON.stringify(added)
      for (const word of [...CHARTS, ...DOCTOR_CODES, ...RECEIPT_TIMES, '19800505', '1980-05-05', '수원시', '매탄동', 'MM042', 'B4001', '표층열치료', '2026-09-01']) {
        expect(json).not.toContain(word)
      }
      for (const key of [...SECTIONS_FORBIDDEN_KEYS, ...SPLIT_FORBIDDEN_KEYS]) expect(keysIn(added)).not.toContain(key)
      expect(valuesIn(added).every((value) => value === TODAY || value === SUM_HEAT.id || value === SUM_BLOOD.id)).toBe(true)
      for (const day of view.days ?? []) expect(Object.values(day.sunap!).every((value) => Number.isSafeInteger(value))).toBe(true)
    }
  })
})

// ── 원장님별 진료(room-rx REQ-9903): 도우미 0.17.0의 v6 답 = v5 답 + pays + 맨 끝 doses[[차트번호, 진료일, 처방 코드, 양]] ──
// 위 V3_EXTRA 접수 줄: 김가상(D9001) = 1번 9/1·3번 9/2·5번 9/3·1번 10/5, 이가상(D9002) = 2번 9/1·4번 9/2·6번 11/1.
// 양: 1번 9/1 MM042 1.5 · 3번 9/2 B4001 2 · 1번 10/5 MM042 0.25 · 2번 9/1 MM042 3. 양·금액·묶음 열쇠·줄 이름은 모두 지어낸 값이다
const RX_PAYS = [[CHARTS[0], '20260901', 35_000]]
const RX_DOSES = [
  [CHARTS[0], '20260901', 'MM042', 1.5],
  [CHARTS[2], '20260902', 'B4001', 2],
  [CHARTS[0], '20261005', 'MM042', 0.25],
  [CHARTS[1], '20260901', 'MM042', 3],
]
const v6Json = (over: Record<string, unknown> = {}) => v5Json({ v: 6, pays: RX_PAYS, doses: RX_DOSES, ...over })
const RX_HEAT = { id: 't00000000000000e1', codes: ['MM042'] }
const RX_BLOOD = { id: 't00000000000000e2', codes: ['B4001'] }
const RX_OPTS = { ...OPTS, groups: [RX_HEAT, RX_BLOOD] }
const RX_LINES: DoctorLines = {
  fresh: [{ name: '열치료 신환', codes: ['MM042'] }],
  dose: [
    { name: '열치료 양', codes: ['MM042'] },
    { name: '혈액 양', codes: ['B4001'] },
  ],
}
const NO_LINES: DoctorLines = { fresh: [], dose: [] }

// 같은 메모리로 셈 함수를 바로 부른 값(AC-9903.3의 기대값)
function directRx(bit: BitMemory, span: { from: string; to: string }, lines: DoctorLines) {
  return doctorRx({
    from: span.from,
    to: span.to,
    end: bit.range.to,
    rows: bit.consumption,
    visits: bit.extra!.visits,
    days: bit.patientDays,
    doctors: bit.extra!.doctors,
    groups: bit.groups,
    doses: bit.doses,
    lines,
  })
}

function rxIn(view: BitSectionsView) {
  const rx = readyIn(view).doctorRx
  if (rx?.kind !== 'ready') throw new Error('원장님별 진료가 없다')
  return rx
}

describe('AC-9903.1 loadJob: v6 답의 양 줄은 Worker 메모리(BitMemory.doses)에만 환자 번호로 남는다', () => {
  it('AC-9903.1: v6 답이면 bit.v = 6이고 doses는 진료 줄과 같은 환자 번호·YYYY-MM-DD·코드·양이다. 차트번호 글자가 없다', () => {
    const { bit } = loadJob(v6Json(), RX_OPTS)
    expect(bit.v).toBe(6)
    const [one, two, three] = bit.consumption.map((row) => row.patient)
    expect(bit.doses).toEqual([
      { p: one, d: '2026-09-01', code: 'MM042', qty: 1.5 },
      { p: three, d: '2026-09-02', code: 'B4001', qty: 2 },
      { p: one, d: '2026-10-05', code: 'MM042', qty: 0.25 },
      { p: two, d: '2026-09-01', code: 'MM042', qty: 3 },
    ])
    const json = JSON.stringify(bit.doses)
    for (const id of CHARTS) expect(json).not.toContain(id)
  })

  it('AC-9903.1: 화면에 가는 loaded 답은 pays 있는 v5 답과 같다(양 줄은 실리지 않는다)', () => {
    const { view } = loadJob(v6Json(), RX_OPTS)
    expect(view).toEqual(loadJob(v5Json({ pays: RX_PAYS }), RX_OPTS).view)
    expect(keysIn(view)).not.toContain('doses')
  })

  it('AC-9903.1: v2~v5 답이면 doses = null이다', () => {
    for (const text of [helperJson(), v3Json(), v4Json(), v5Json(), v5Json({ pays: RX_PAYS })]) {
      expect(loadJob(text, RX_OPTS).bit.doses).toBeNull()
    }
  })

  it('AC-9903.1: 양 줄은 진료 줄과 같은 때 남고 바뀐다(keep: false는 그대로, 실패한 불러오기도 그대로, 새 불러오기는 바꾼다)', async () => {
    const { host, sent } = hostUnderTest()
    const loadText = async (id: string, text: string, over: Partial<StatsLoadRequest> = {}) => {
      bridgeMessages(id, text).forEach((m) => host.fromBridge(m))
      await host.load(loadRequest(id, { groups: RX_OPTS.groups, ...over }))
    }
    const ask = (id: string) => host.sections({ ...sectionsRequest(id, WHOLE), lines: RX_LINES })
    await loadText('s1', v6Json())
    ask('b1')
    await loadText('s2', v5Json({ pays: RX_PAYS }), { keep: false })
    ask('b2')
    await loadText('s3', v6Json({ doses: [[CHARTS[0], '20260901', 'MM042', -1]] }))
    ask('b3')
    await loadText('s4', v5Json({ pays: RX_PAYS }))
    ask('b4')
    expect(sent.map((m) => m.type)).toEqual(['loaded', 'sections-result', 'loaded', 'sections-result', 'failed', 'sections-result', 'loaded', 'sections-result'])
    const views = sent.flatMap((m) => (m.type === 'sections-result' ? [m.view] : []))
    expect(rxIn(views[0]!).hasDose).toBe(true)
    expect(views[1]).toEqual(views[0])
    expect(views[2]).toEqual(views[0])
    expect(rxIn(views[3]!).hasDose).toBe(false)
    expect(rxIn(views[3]!).dose.every((row) => row.q.sum.every((q) => q === null))).toBe(true)
  })
})

describe('AC-9903.3 sectionsJob: 불러온 묶음이 있고 v3 이상 답이면 ready 보기에 doctorRx', () => {
  it('AC-9903.3: doctorRx = 고른 기간·불러온 끝 날·메모리의 진료 줄·접수 줄·접수 날·원장님 이름·묶음·양·물은 줄로 센 doctorRx 결과다', () => {
    const { bit } = loadJob(v6Json(), RX_OPTS)
    for (const span of [WHOLE, OCTOBER_ON, SEPTEMBER, { from: '2026-09-02', to: '2026-09-02' }]) {
      expect(readyIn(sectionsJob(bit, { ...span, lines: RX_LINES })).doctorRx).toEqual(directRx(bit, span, RX_LINES))
    }
    // 손으로 센 값: 김가상 4건 · 이가상 3건. 열치료 양 = 김가상 1.5 + 0.25, 이가상 3 · 혈액 양 = 김가상 2
    const rx = rxIn(sectionsJob(bit, { ...WHOLE, lines: RX_LINES }))
    expect(rx.doctors).toEqual(['김가상', '이가상'])
    expect(rx.hasDose).toBe(true)
    expect(rx.dose.map((row) => [row.line, row.n.sum, row.q.sum])).toEqual([
      [0, [3, 3], [1.75, 3]],
      [1, [1, 0], [2, 0]],
    ])
    expect(rx.fresh.map((row) => row.line)).toEqual([null, 0])
    expect(rx.bases.map((base) => base.key)).toEqual([RX_HEAT.id, RX_BLOOD.id])
  })

  it('AC-9903.3: v3·v4·v5 답(양 없음)도 묶음이 있으면 doctorRx가 있고 양은 없다(hasDose false)', () => {
    for (const text of [v3Json(), v4Json(), v5Json(), v5Json({ pays: RX_PAYS })]) {
      const { bit } = loadJob(text, RX_OPTS)
      const view = readyIn(sectionsJob(bit, { ...WHOLE, lines: RX_LINES }))
      expect(view.doctorRx).toEqual(directRx(bit, WHOLE, RX_LINES))
      expect(rxIn(view).hasDose).toBe(false)
    }
  })

  it('AC-9903.3: 줄을 주지 않거나 null이면 빈 줄로 센다(신환 줄은 모든 신환 하나, 총투여량 줄 없음)', () => {
    const { bit } = loadJob(v6Json(), RX_OPTS)
    const expected = directRx(bit, WHOLE, NO_LINES)
    expect(readyIn(sectionsJob(bit, WHOLE)).doctorRx).toEqual(expected)
    expect(readyIn(sectionsJob(bit, { ...WHOLE, lines: null })).doctorRx).toEqual(expected)
    expect(readyIn(sectionsJob(bit, { ...WHOLE, lines: NO_LINES })).doctorRx).toEqual(expected)
    expect(rxIn(sectionsJob(bit, WHOLE)).fresh.map((row) => row.line)).toEqual([null])
    expect(rxIn(sectionsJob(bit, WHOLE)).dose).toEqual([])
  })

  it('AC-9903.3: 그 기간 원장님이 한 분이면 doctorRx는 one이다', () => {
    const { bit } = loadJob(v6Json(), RX_OPTS)
    expect(readyIn(sectionsJob(bit, { from: '2026-09-03', to: '2026-10-31', lines: RX_LINES })).doctorRx).toEqual({ kind: 'one' })
  })

  it('AC-9903.3: 묶음 없이 불러왔으면 doctorRx 열쇠가 없다(줄을 물어도). v2 답은 old-helper, 불러온 적 없음·범위 밖은 none 그대로다', () => {
    for (const opts of [OPTS, { ...OPTS, groups: [] }]) {
      expect('doctorRx' in readyIn(sectionsJob(loadJob(v6Json(), opts).bit, { ...WHOLE, lines: RX_LINES }))).toBe(false)
    }
    expect(sectionsJob(loadJob(helperJson(), RX_OPTS).bit, { ...WHOLE, lines: RX_LINES })).toEqual({ kind: 'old-helper' })
    expect(sectionsJob(null, { ...WHOLE, lines: RX_LINES })).toEqual({ kind: 'none' })
    expect(sectionsJob(loadJob(v6Json(), RX_OPTS).bit, { from: '2026-08-31', to: TODAY, lines: RX_LINES })).toEqual({ kind: 'none' })
  })

  it('AC-9903.3: 지금 열쇠의 값은 바뀌지 않는다 — doctorRx를 빼면 v6 답 + 줄과 pays 있는 v5 답(줄 없음)의 보기가 같고, 묶음 없는 보기와도 dropoff·doctorRx 말고 같다', () => {
    const v6 = loadJob(v6Json(), RX_OPTS).bit
    const v5 = loadJob(v5Json({ pays: RX_PAYS }), RX_OPTS).bit
    const plain = loadJob(v6Json(), OPTS).bit
    const without = (view: BitSectionsView, ...keys: string[]) => {
      const rest: Record<string, unknown> = { ...readyIn(view) }
      for (const key of keys) delete rest[key]
      return rest
    }
    for (const span of [WHOLE, { ...OCTOBER_ON, previous: SEPTEMBER }]) {
      for (const sunap of [undefined, SUM_SUNAP]) {
        const asked = { ...span, ...(sunap ? { sunap } : {}) }
        const withLines = sectionsJob(v6, { ...asked, lines: RX_LINES })
        expect(without(withLines, 'doctorRx')).toEqual(without(sectionsJob(v5, asked), 'doctorRx'))
        expect(without(withLines, 'doctorRx', 'dropoff', 'values', 'period')).toEqual(
          without(sectionsJob(plain, asked), 'dropoff', 'values', 'period'),
        )
        expect(Object.keys(readyIn(withLines))).toContain('doctorRx')
      }
    }
  })
})

describe('AC-9903.2·AC-9903.4 Worker 일: 만든 줄을 실어 물으면 sections-result에 doctorRx가 실리고 환자 자료가 없다', () => {
  it('AC-9903.2: 화면 입구 requestSections → (구조화 복제) → Worker 입구로 이어도 같은 숫자다(줄은 이름·코드만 간다)', async () => {
    const received: StatsSectionsRequest[] = []
    const worker = {
      onmessage: null as ((event: MessageEvent<StatsWorkerMessage>) => void) | null,
      onerror: null,
      onmessageerror: null,
      postMessage: (request: StatsSectionsRequest) => {
        const copy = structuredClone(request)
        received.push(copy)
        host.sections(copy)
      },
    }
    const host = createStatsHost((message) => {
      queueMicrotask(() => worker.onmessage?.({ data: structuredClone(message) } as MessageEvent<StatsWorkerMessage>))
    })
    bridgeMessages('s1', v6Json()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1', { groups: RX_OPTS.groups }))
    const saved = {
      fresh: RX_LINES.fresh.map((line) => ({ ...line, id: 'u-fake-fresh', kind: 'fresh' })),
      dose: RX_LINES.dose.map((line, i) => ({ ...line, id: `u-fake-dose-${i}`, kind: 'dose' })),
    }
    const view = await requestSections(worker as unknown as WorkerLike, { ...WHOLE, lines: saved })
    expect(received.at(-1)?.lines).toEqual(RX_LINES)
    expect(JSON.stringify(received)).not.toContain('u-fake')
    expect(readyIn(view).doctorRx).toEqual(directRx(loadJob(v6Json(), RX_OPTS).bit, WHOLE, RX_LINES))
  })

  it('AC-9903.4: doctorRx가 실린 sections-result를 JSON으로 펴도 차트번호·생년월일·주소·접수 시각·진료의 코드·양 줄이 없다', async () => {
    const { host, sent } = hostUnderTest()
    bridgeMessages('s1', v6Json()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1', { groups: RX_OPTS.groups }))
    sent.length = 0
    host.sections({ ...sectionsRequest('b1', WHOLE), lines: RX_LINES })
    host.sections({ ...sectionsRequest('b2', { ...OCTOBER_ON, previous: SEPTEMBER }), lines: RX_LINES })
    expect(sent.map((m) => m.type)).toEqual(['sections-result', 'sections-result'])
    const rxs = sent.map((m) => (m.type === 'sections-result' ? rxIn(m.view) : null))
    const json = JSON.stringify(sent)
    for (const id of CHARTS) expect(json).not.toContain(id)
    for (const [, birth, area] of PEOPLE) {
      if (birth !== null) {
        expect(json).not.toContain(birth)
        expect(json).not.toContain(dashedDay(birth))
      }
      if (area !== null) expect(json).not.toContain(area)
    }
    for (const code of DOCTOR_CODES) expect(json).not.toContain(code)
    for (const time of RECEIPT_TIMES) expect(json).not.toContain(`"${time}"`)
    for (const key of [...SECTIONS_FORBIDDEN_KEYS, 'doses', 'qty', 'pays', 'patient', 'patientId', 'chartNo', 'memory']) {
      expect(keysIn(sent)).not.toContain(key)
    }
    // 지금 보기의 hours·doctors에는 표 줄 열쇠 rows가 있다. doctorRx에는 진료 줄(rows)·접수 줄(visits 배열이 아닌 숫자 칸만)이 없다
    for (const key of ['rows', 'consumption', 'patientDays', 'lines']) expect(keysIn(rxs)).not.toContain(key)
    // doctorRx의 글자는 원장님 이름·묶음 열쇠·처방 코드·달(YYYY-MM)과 'ready'뿐이다(환자별 날짜·줄 이름 없음)
    const allowed = new Set(['ready', '김가상', '이가상', RX_HEAT.id, RX_BLOOD.id, 'MM042', 'B4001'])
    expect(valuesIn(rxs).filter((text) => !allowed.has(text) && !/^\d{4}-\d{2}$/.test(text))).toEqual([])
  })
})

// ── 주차별 주사치료 현황(inj-week REQ-8401): 화면이 달 목록·묶음 열쇠로 물으면 Worker 메모리로 달마다 한 장을 센다 ──
// 불러온 범위 = 9/1 ~ 11/1 → 고를 수 있는 달 9·10·11월(11월은 1일만), 기본 달 = 다 든 마지막 달 10월. 주사 묶음은 위 RX_HEAT(MM042)·RX_BLOOD(B4001).
// v5·v6 신환 날 = 1번 9/1 · 3번 9/2 · 4번 9/2 · 6번 11/1. 2026-09-01은 화요일이다. 숫자는 모두 지어낸 값이다

// 같은 메모리로 셈 함수를 바로 부른 달 한 장(AC-8401.1·AC-8401.6의 기대값)
function directInj(bit: BitMemory, month: string, group = RX_HEAT) {
  return injWeekMonth({
    range: bit.range,
    month,
    rows: bit.consumption,
    visits: bit.extra!.visits,
    days: bit.patientDays,
    doctors: bit.extra!.doctors,
    doctorDays: bit.extra!.doctorDays,
    group,
  })
}

// 같은 메모리로 2장 셈 함수를 바로 부른 fates·fees(AC-8401.9·AC-8401.10의 기대값). 원장님 줄 차례 = 그 달 장의 원장님 차례
function directMore(bit: BitMemory, month: string, group = RX_HEAT) {
  return injWeekMore({
    range: bit.range,
    month,
    rows: bit.consumption,
    visits: bit.extra!.visits,
    days: bit.patientDays,
    doctors: bit.extra!.doctors,
    group,
    pays: bit.pays,
    order: directInj(bit, month, group).doctors.map((doctor) => doctor.name),
  })
}

// 장 하나의 기대값 = 그 달 + 앞 달 + 2장 숫자
const directPage = (bit: BitMemory, month: string, previous: InjWeekMonth | null) => ({
  month: directInj(bit, month),
  previous,
  ...directMore(bit, month),
})

function injReady(view: InjWeekView) {
  if (view.kind !== 'ready') throw new Error('주차별 주사치료 현황이 없다')
  return view
}

const injRequest = (streamId: string, months: string[] = [], group = RX_HEAT.id): StatsInjWeekRequest => ({
  type: 'inj-week',
  streamId,
  months,
  group,
})
const ZERO_CELL = { days: 0, fresh: 0, freshInj: 0, again: 0, againInj: 0, amount: 0, once: 0 }
// 불러온 범위만 바꾼 메모리(나눠 읽기로 남은 조각처럼). 진료 줄·접수 줄은 그대로다
const withRange = (bit: BitMemory, from: string, to: string): BitMemory => ({ ...bit, range: { from, to } })

describe('AC-8401.1 injWeekJob: 묻은 달마다 그 달을 센 장', () => {
  it('AC-8401.1: v3 이상 답 + 불러온 묶음이면 ready이고, 묻은 달마다 메모리의 진료 줄·접수 줄·접수 날·원장님·진료비 날 줄·불러온 범위·고른 묶음으로 센 장이 있다', () => {
    for (const text of [v3Json(), v4Json(), v5Json(), v6Json()]) {
      const { bit } = loadJob(text, RX_OPTS)
      for (const group of [RX_HEAT, RX_BLOOD]) {
        const view = injReady(injWeekJob(bit, { months: ['2026-10'], group: group.id }))
        expect(view.pages.map((page) => page.month)).toEqual([directInj(bit, '2026-10', group)])
      }
    }
  })

  it('AC-8401.1: 장에는 주차 칸(시작·끝 날, 불러왔나)·원장님마다 주차별 칸과 달 합·병원 합이 있다(손으로 센 9월, v6 답)', () => {
    const { bit } = loadJob(v6Json(), RX_OPTS)
    const [heat] = injReady(injWeekJob(bit, { months: ['2026-09'], group: RX_HEAT.id })).pages
    const september = heat!.month
    expect(september).toMatchObject({ month: '2026-09', from: '2026-09-01', to: '2026-09-30', last: '2026-09-30' })
    expect(september.weeks).toEqual([
      { from: '2026-09-01', to: '2026-09-05', loaded: true },
      { from: '2026-09-06', to: '2026-09-12', loaded: true },
      { from: '2026-09-13', to: '2026-09-19', loaded: true },
      { from: '2026-09-20', to: '2026-09-26', loaded: true },
      { from: '2026-09-27', to: '2026-09-30', loaded: true },
    ])
    // 김가상 = 1번 9/1 신환 주사 · 3번 9/2 신환(혈액만) · 5번 9/3 재진 주사, 이가상 = 2번 9/1 재진 주사 · 4번 9/2 신환 주사
    // 1회 신환(treat-week AC-1903.1): 1번 9/1은 다음 주사가 10/5(다음 달), 4번 9/2는 다시 안 옴 → 둘 다 once 1
    const kim = { days: 3, fresh: 2, freshInj: 1, again: 1, againInj: 1, amount: 120_000, once: 1 }
    const lee = { days: 2, fresh: 1, freshInj: 1, again: 1, againInj: 1, amount: 80_000, once: 1 }
    expect(september.doctors).toEqual([
      { name: '김가상', weeks: [kim, ZERO_CELL, ZERO_CELL, ZERO_CELL, ZERO_CELL], total: kim },
      { name: '이가상', weeks: [lee, ZERO_CELL, ZERO_CELL, ZERO_CELL, ZERO_CELL], total: lee },
    ])
    expect(september.total).toEqual({ days: 3, fresh: 3, freshInj: 2, again: 2, againInj: 2, amount: 200_000, once: 2 })
    // 고른 묶음으로 센다: 혈액 묶음이면 주사는 3번 9/2(김가상 신환)뿐이다
    const [blood] = injReady(injWeekJob(bit, { months: ['2026-09'], group: RX_BLOOD.id })).pages
    expect(blood!.month.doctors.map(({ name, total }) => [name, total.freshInj, total.againInj])).toEqual([
      ['김가상', 1, 0],
      ['이가상', 0, 0],
    ])
  })
})

describe('AC-8401.6 injWeekJob: 앞 달이 불러온 범위 안에 다 들면 previous', () => {
  it('AC-8401.6: 10월의 앞 달 9월·11월의 앞 달 10월은 범위 안이라 같은 모양으로 싣고, 9월의 앞 달 8월은 범위 밖이라 null이다', () => {
    const { bit } = loadJob(v6Json(), RX_OPTS)
    const view = injReady(injWeekJob(bit, { months: ['2026-09', '2026-10', '2026-11'], group: RX_HEAT.id }))
    expect(view.pages).toEqual([
      directPage(bit, '2026-09', null),
      directPage(bit, '2026-10', directInj(bit, '2026-09')),
      directPage(bit, '2026-11', directInj(bit, '2026-10')),
    ])
  })

  it('AC-8401.6: 앞 달을 하루라도 덜 불러왔으면(9/2부터) previous: null이다', () => {
    const { bit } = loadJob(v6Json(), RX_OPTS)
    const late = withRange(bit, '2026-09-02', TODAY)
    expect(injReady(injWeekJob(late, { months: ['2026-10'], group: RX_HEAT.id })).pages).toEqual([directPage(late, '2026-10', null)])
  })
})

describe('AC-8401.7 injWeekJob: 고를 수 있는 달·불러온 범위·기본 달', () => {
  it('AC-8401.7: 보기에 available(1일이 불러온 범위 안인 달, 오래된 차례)과 range(불러온 범위)를 싣는다', () => {
    const { bit } = loadJob(v6Json(), RX_OPTS)
    const view = injReady(injWeekJob(bit, { months: ['2026-10'], group: RX_HEAT.id }))
    expect(view.range).toEqual({ from: FROM, to: TODAY })
    expect(view.available).toEqual(['2026-09', '2026-10', '2026-11'])
    const late = injReady(injWeekJob(withRange(bit, '2026-09-02', TODAY), { months: [], group: RX_HEAT.id }))
    expect(late.range).toEqual({ from: '2026-09-02', to: TODAY })
    expect(late.available).toEqual(['2026-10', '2026-11'])
  })

  it('AC-8401.7: 달 목록이 비면 기본 달 하나(범위 안에 다 든 마지막 달 10월)로 센다', () => {
    const { bit } = loadJob(v6Json(), RX_OPTS)
    expect(injReady(injWeekJob(bit, { months: [], group: RX_HEAT.id })).pages).toEqual([
      directPage(bit, '2026-10', directInj(bit, '2026-09')),
    ])
  })

  it('AC-8401.7: 범위 안에 다 든 달이 없으면 기본 달은 available의 마지막 달이다', () => {
    const { bit } = loadJob(v6Json(), RX_OPTS)
    const part = withRange(bit, '2026-10-01', '2026-10-20')
    const view = injReady(injWeekJob(part, { months: [], group: RX_HEAT.id }))
    expect(view.available).toEqual(['2026-10'])
    expect(view.pages).toEqual([directPage(part, '2026-10', null)])
    expect(view.pages[0]!.month.to).toBe('2026-10-20')
  })

  it('AC-8401.7: available에 없는 달(범위 밖·1일을 못 불러온 달·달 모양이 아닌 글자)은 장을 만들지 않는다', () => {
    const { bit } = loadJob(v6Json(), RX_OPTS)
    const view = injReady(injWeekJob(bit, { months: ['2026-08', '2026-09', 'x', '2026-11', '2026-12'], group: RX_HEAT.id }))
    expect(view.pages.map((page) => page.month.month)).toEqual(['2026-09', '2026-11'])
    const late = withRange(bit, '2026-09-02', TODAY)
    expect(injReady(injWeekJob(late, { months: ['2026-09'], group: RX_HEAT.id })).pages).toEqual([])
  })

  it('AC-8401.7: available이 비면(1일부터 든 달이 없음) 달 목록이 있든 없든 장 없이 답한다', () => {
    const { bit } = loadJob(v6Json(), RX_OPTS)
    const none = withRange(bit, '2026-10-02', '2026-10-31')
    for (const months of [[], ['2026-10']]) {
      expect(injWeekJob(none, { months, group: RX_HEAT.id })).toEqual({
        kind: 'ready',
        range: { from: '2026-10-02', to: '2026-10-31' },
        available: [],
        pages: [],
      })
    }
  })
})

// ── 1회 신환(treat-week REQ-1903): Worker가 장을 셀 때 칸마다 once를 같이 센다 ──
// 위 v6 답에 두 날을 더한다: 1번이 9/15 이가상에게 MM042를 다시 받음, 4번이 9/20 B4001만 받음(지어낸 값)
const ONCE_ROWS = [...ROWS, [CHARTS[0], '20260915', 'MM042', '20260901'], [CHARTS[3], '20260920', 'B4001', '20260902']]
const ONCE_VISITS = [...V3_EXTRA.visits, [CHARTS[0], '20260915', '1010', '건강보험', 'D9002'], [CHARTS[3], '20260920', '1120', '차상위 1종', 'D9002']]
// 접수 날 줄(v5 꼴: 차트번호·날·접수 수·첫 내원일·90일초진·신환 표시)도 두 날을 더한다 — 둘 다 재진
const ONCE_DAYS = [...V5_LINES, [CHARTS[0], '20260915', 1, '20260901', 0, 0], [CHARTS[3], '20260920', 1, '20260902', 0, 0]]
const onceJson = () => v6Json({ rows: ONCE_ROWS, visits: ONCE_VISITS, patientDays: ONCE_DAYS })

// 장(그 달 + 앞 달)의 모든 칸
const injCellsOf = (month: InjWeekMonth) => [
  ...month.doctors.flatMap((row) => [...row.weeks.flatMap((c) => (c === null ? [] : [c])), row.total]),
  month.total,
]

describe('AC-1903.1·AC-1903.2·AC-1903.3 injWeekJob: 칸마다 1회 신환(once)', () => {
  it('AC-1903.1: 그 달 안 다음 날에 그 묶음을 다시 받은 신환은 1회가 아니다(다시 받은 날의 원장님은 보지 않음), 다른 처방으로만 온 신환은 1회다', () => {
    const { bit } = loadJob(onceJson(), RX_OPTS)
    const [heat] = injReady(injWeekJob(bit, { months: ['2026-09'], group: RX_HEAT.id })).pages
    const september = heat!.month
    const kim = september.doctors.find((row) => row.name === '김가상')!
    const lee = september.doctors.find((row) => row.name === '이가상')!
    // 김가상 1번 9/1 신환 주사 → 9/15 다시(이가상) → 1회 아님. 이가상 4번 9/2 신환 주사 → 9/20 혈액만 → 1회
    expect([kim.total.freshInj, kim.total.once]).toEqual([1, 0])
    expect([lee.total.freshInj, lee.total.once]).toEqual([1, 1])
    expect(kim.weeks.map((c) => c?.once)).toEqual([0, 0, 0, 0, 0])
    expect(lee.weeks.map((c) => c?.once)).toEqual([1, 0, 0, 0, 0])
    expect(september.total.once).toBe(1)
    // 혈액 묶음이면 3번 9/2 신환 혈액은 다시 안 받아 1회(4번 9/20 혈액은 재진). 이가상이 환자·날 넷으로 앞 줄이다
    const [blood] = injReady(injWeekJob(bit, { months: ['2026-09'], group: RX_BLOOD.id })).pages
    expect(blood!.month.doctors.map(({ name, total }) => [name, total.freshInj, total.once])).toEqual([
      ['이가상', 0, 0],
      ['김가상', 1, 1],
    ])
  })

  it('AC-1903.2: 말일까지 불러오지 않은 9월(9/10까지)은 그 뒤 다시 받음을 모른다 — 1번 9/1도 1회로 센다', () => {
    const { bit } = loadJob(onceJson(), RX_OPTS)
    const part = withRange(bit, FROM, '2026-09-10')
    const [page] = injReady(injWeekJob(part, { months: ['2026-09'], group: RX_HEAT.id })).pages
    expect([page!.month.to, page!.month.last]).toEqual(['2026-09-10', '2026-09-30'])
    expect(page!.month.doctors.map(({ name, total }) => [name, total.freshInj, total.once])).toEqual([
      ['김가상', 1, 1],
      ['이가상', 1, 1],
    ])
  })

  it('AC-1903.2: 앞 달 장(previous)도 같은 셈으로 once가 있다(10월 장의 앞 달 = 9월 장)', () => {
    const { bit } = loadJob(onceJson(), RX_OPTS)
    const [october] = injReady(injWeekJob(bit, { months: ['2026-10'], group: RX_HEAT.id })).pages
    const [september] = injReady(injWeekJob(bit, { months: ['2026-09'], group: RX_HEAT.id })).pages
    expect(october!.previous).toEqual(september!.month)
    expect(october!.previous!.total.once).toBe(1)
    expect(injCellsOf(october!.previous!).every((c) => typeof c.once === 'number')).toBe(true)
  })

  it('AC-1903.3: 모든 장·앞 달의 모든 칸에서 0 ≤ once ≤ freshInj, 병원 합 once = 원장님 합 once의 합', () => {
    for (const text of [v6Json(), onceJson()]) {
      const { bit } = loadJob(text, RX_OPTS)
      for (const group of [RX_HEAT, RX_BLOOD]) {
        const { pages } = injReady(injWeekJob(bit, { months: ['2026-09', '2026-10', '2026-11'], group: group.id }))
        for (const month of pages.flatMap((page) => (page.previous === null ? [page.month] : [page.month, page.previous]))) {
          for (const c of injCellsOf(month)) {
            expect(Number.isSafeInteger(c.once)).toBe(true)
            expect(c.once).toBeGreaterThanOrEqual(0)
            expect(c.once).toBeLessThanOrEqual(c.freshInj)
          }
          expect(month.total.once).toBe(month.doctors.reduce((sum, row) => sum + row.total.once!, 0))
        }
      }
    }
  })
})

describe('AC-8401.9·AC-8401.10 injWeekJob: 장마다 2장 숫자(신환 행방·주사한 날 진료비)', () => {
  const fate = (name: string, over: Partial<{ cohort: number; same: number; other: number; none: number; waiting: number }>) => ({
    name,
    cohort: 0,
    same: 0,
    other: 0,
    none: 0,
    waiting: 0,
    ...over,
  })
  const fee = (name: string, inj: [number, number], plain: [number, number]) => ({
    name,
    inj: { n: inj[0], amount: inj[1] },
    plain: { n: plain[0], amount: plain[1] },
  })

  it('AC-8401.9: 장마다 같은 메모리·고른 묶음·장의 원장님 차례로 센 fates를 싣는다(손으로 센 v6 답: 9월 신환 셋은 30일 안에 안 옴, 11/1 신환은 waiting)', () => {
    const { bit } = loadJob(v6Json(), RX_OPTS)
    const months = ['2026-09', '2026-10', '2026-11']
    const { pages } = injReady(injWeekJob(bit, { months, group: RX_HEAT.id }))
    expect(pages.map((page) => page.fates)).toEqual(months.map((month) => directMore(bit, month).fates))
    // 김가상 = 1번 9/1(다음 10/5, 34일 뒤)·3번 9/2(다시 안 옴), 이가상 = 4번 9/2(다시 안 옴) · 6번 11/1(11/1 + 30일 > 끝 날 11/1)
    expect(pages.map((page) => page.fates)).toEqual([
      [fate('김가상', { cohort: 2, none: 2 }), fate('이가상', { cohort: 1, none: 1 })],
      [],
      [fate('이가상', { waiting: 1 })],
    ])
    for (const { month, fates } of pages) {
      for (const row of fates) {
        expect(row.cohort + row.waiting).toBe(month.doctors.find((doctor) => doctor.name === row.name)!.total.fresh)
      }
    }
  })

  it('AC-8401.10: 금액 줄이 있는 답(v6)이면 fees = 환자·날 금액으로 센 주사한 날·안 한 날(1번 9/1 35,000원), 고른 묶음으로 가른다', () => {
    const { bit } = loadJob(v6Json(), RX_OPTS)
    const heat = injReady(injWeekJob(bit, { months: ['2026-09', '2026-10'], group: RX_HEAT.id })).pages
    expect(heat.map((page) => page.fees)).toEqual([directMore(bit, '2026-09').fees, directMore(bit, '2026-10').fees])
    expect(heat.map((page) => page.fees)).toEqual([[fee('김가상', [1, 35_000], [0, 0])], []])
    const [blood] = injReady(injWeekJob(bit, { months: ['2026-09'], group: RX_BLOOD.id })).pages
    expect(blood!.fees).toEqual([fee('김가상', [0, 0], [1, 35_000])])
  })

  it('AC-8401.10: 금액 줄이 없는 답(v3·v4·pays 없는 v5)이면 fees: null이고 fates는 그대로 싣는다', () => {
    for (const text of [v3Json(), v4Json(), v5Json()]) {
      const { bit } = loadJob(text, RX_OPTS)
      expect(bit.pays).toBeNull()
      const [page] = injReady(injWeekJob(bit, { months: ['2026-09'], group: RX_HEAT.id })).pages
      expect(page!.fees).toBeNull()
      expect(page!.fates).toEqual(directMore(bit, '2026-09').fates)
      expect(page!.fates.length).toBeGreaterThan(0)
    }
  })
})

// ── 신환 따라가기(treat-cohort REQ-2571): 장마다 그 달 cohort(원장님 이름·칸 열하나 수(cohort-revisit grpSpan · cohort-repeat firstBack·firstRepeat·firstGap 포함)·날짜 둘 — 센 끝 날·다음 달 말일)를 싣는다 ──
// v6 답 신환 표시 = 1번 9/1(김가상, MM042) · 3번 9/2(김가상, B4001) · 4번 9/2(이가상, MM042) · 6번 11/1(이가상, MM042).
// 1번은 10/5(MM042)에 다시 온다 — 9월 신환은 10/31까지 따라가므로 센다. 불러온 끝 날 = 11/1.
// 위 onceJson은 1번 9/15(이가상, MM042)·4번 9/20(이가상, B4001) 재진을 더한다. 숫자는 모두 지어낸 값이다
const cohortCell = (over: Partial<InjCohortCell> = {}): InjCohortCell => ({
  fresh: 0,
  back: 0,
  visits: 0,
  grpVisits: 0,
  grpFresh: 0,
  grpFirst: 0,
  span: 0,
  grpSpan: 0,
  firstBack: 0,
  firstRepeat: 0,
  firstGap: 0,
  ...over,
})
const COHORT_KEYS = ['to', 'last', 'doctors', 'total', 'name', 'cell', 'fresh', 'back', 'visits', 'grpVisits', 'grpFresh', 'grpFirst', 'span', 'grpSpan', 'firstBack', 'firstRepeat', 'firstGap']

describe('AC-2571.6 injWeekJob: 장마다 그 달 신환 따라가기(cohort)', () => {
  it('AC-2571.6·AC-2571.4: 장마다 같은 메모리·고른 묶음·장의 원장님 차례로 센 cohort를 싣는다(손으로 센 v6 답: 9월 1번은 다음 달 10/5에 다시 옴, 10월·11월은 11/1까지 집계 중)', () => {
    const { bit } = loadJob(v6Json(), RX_OPTS)
    const months = ['2026-09', '2026-10', '2026-11']
    const { pages } = injReady(injWeekJob(bit, { months, group: RX_HEAT.id }))
    expect(pages.map((page) => page.cohort)).toEqual(months.map((month) => directMore(bit, month).cohort))
    const lee = cohortCell({ fresh: 1, visits: 1, grpVisits: 1, grpFresh: 1, grpFirst: 1 })
    // 9월: 김가상 = 1번(9/1·10/5 둘 다 MM042, 34일 — 열 묶음 날 둘이라 grpSpan 34, 첫날 묶음 뒤 10/5 → firstGap 34) + 3번(9/2 B4001), 이가상 = 4번(9/2)
    expect(pages.map((page) => page.cohort)).toEqual([
      {
        to: '2026-10-31',
        last: '2026-10-31',
        doctors: [
          { name: '김가상', cell: cohortCell({ fresh: 2, back: 1, visits: 3, grpVisits: 2, grpFresh: 1, grpFirst: 1, span: 34, grpSpan: 34, firstBack: 1, firstRepeat: 1, firstGap: 34 }) },
          { name: '이가상', cell: lee },
        ],
        total: cohortCell({ fresh: 3, back: 1, visits: 4, grpVisits: 3, grpFresh: 2, grpFirst: 2, span: 34, grpSpan: 34, firstBack: 1, firstRepeat: 1, firstGap: 34 }),
      },
      { to: '2026-11-01', last: '2026-11-30', doctors: [], total: cohortCell() },
      { to: '2026-11-01', last: '2026-12-31', doctors: [{ name: '이가상', cell: lee }], total: lee },
    ])
  })

  it('AC-2571.6: 앞 달(previous)에는 cohort가 없다', () => {
    const { bit } = loadJob(v6Json(), RX_OPTS)
    const { pages } = injReady(injWeekJob(bit, { months: ['2026-09', '2026-10', '2026-11'], group: RX_HEAT.id }))
    expect(pages.filter((page) => page.previous !== null)).toHaveLength(2)
    for (const page of pages) {
      expect(page.cohort).toBeDefined()
      if (page.previous !== null) expect(page.previous).not.toHaveProperty('cohort')
    }
  })

  it('AC-2571.6: 다시 온 신환 — 뒤 내원 날 원장님(이가상)은 안 보고 첫날 원장님 줄에 센다, 고른 묶음으로 첫날·나중 전환을 가른다(onceJson 9월)', () => {
    const { bit } = loadJob(onceJson(), RX_OPTS)
    const [heat] = injReady(injWeekJob(bit, { months: ['2026-09'], group: RX_HEAT.id })).pages
    // 김가상 = 1번(9/1·9/15·10/5 모두 MM042, 34일 — 열 묶음 날 셋이라 grpSpan 34, 첫날 묶음 뒤 둘 · 9/15까지 firstGap 14) + 3번(9/2), 이가상 = 4번(9/2 MM042 · 9/20 B4001, 18일)
    expect(heat!.cohort).toEqual({
      to: '2026-10-31',
      last: '2026-10-31',
      doctors: [
        { name: '이가상', cell: cohortCell({ fresh: 1, back: 1, visits: 2, grpVisits: 1, grpFresh: 1, grpFirst: 1, span: 18 }) },
        { name: '김가상', cell: cohortCell({ fresh: 2, back: 1, visits: 4, grpVisits: 3, grpFresh: 1, grpFirst: 1, span: 34, grpSpan: 34, firstBack: 1, firstRepeat: 2, firstGap: 14 }) },
      ],
      total: cohortCell({ fresh: 3, back: 2, visits: 6, grpVisits: 4, grpFresh: 2, grpFirst: 2, span: 52, grpSpan: 34, firstBack: 1, firstRepeat: 2, firstGap: 14 }),
    })
    // 혈액 묶음: 김가상 3번 9/2 첫날 받음, 이가상 4번은 9/20 나중에 받음
    const [blood] = injReady(injWeekJob(bit, { months: ['2026-09'], group: RX_BLOOD.id })).pages
    expect(blood!.cohort).toEqual({
      to: '2026-10-31',
      last: '2026-10-31',
      doctors: [
        { name: '이가상', cell: cohortCell({ fresh: 1, back: 1, visits: 2, grpVisits: 1, grpFresh: 1, span: 18 }) },
        { name: '김가상', cell: cohortCell({ fresh: 2, back: 1, visits: 4, grpVisits: 1, grpFresh: 1, grpFirst: 1, span: 34 }) },
      ],
      total: cohortCell({ fresh: 3, back: 2, visits: 6, grpVisits: 2, grpFresh: 2, grpFirst: 1, span: 52 }),
    })
  })

  it('AC-2571.6·AC-2571.4: cohort에는 원장님 이름·수와 날짜 둘(last = 다음 달 말일, to = 불러온 끝 날과 last 가운데 이른 날 — 그 달을 덜 불러왔으면 month.to)만 있다(환자 번호·환자별 날짜 없음)', () => {
    for (const text of [v3Json(), v5Json(), v6Json(), onceJson()]) {
      const { bit } = loadJob(text, RX_OPTS)
      for (const group of [RX_HEAT, RX_BLOOD]) {
        for (const range of [bit.range, { from: FROM, to: '2026-09-10' }]) {
          const { pages } = injReady(injWeekJob({ ...bit, range }, { months: ['2026-09', '2026-10', '2026-11'], group: group.id }))
          expect(pages.length).toBeGreaterThan(0)
          for (const page of pages) {
            const cohort = page.cohort!
            expect(cohort.last).toBe(monthRange(addMonths(page.month.month, 1)).to)
            expect(cohort.to).toBe(compareYmd(range.to, cohort.last) < 0 ? range.to : cohort.last)
            if (compareYmd(page.month.to, page.month.last) < 0) expect(cohort.to).toBe(page.month.to)
            expect(keysIn(cohort).filter((key) => !COHORT_KEYS.includes(key))).toEqual([])
            const names = new Set(page.month.doctors.map((doctor) => doctor.name))
            expect(valuesIn(cohort).filter((value) => !names.has(value))).toEqual([cohort.to, cohort.last])
            const json = JSON.stringify(cohort)
            for (const id of CHARTS) expect(json).not.toContain(id)
            for (const row of [...cohort.doctors.map((doctor) => doctor.cell), cohort.total]) {
              expect(Object.values(row).every((n) => Number.isSafeInteger(n) && n >= 0)).toBe(true)
            }
          }
        }
      }
    }
  })
})

describe('AC-8401.8 injWeekJob: 메모리 없음·옛 판·묶음 없음', () => {
  it('AC-8401.8: 불러온 적이 없으면 none', () => {
    expect(injWeekJob(null, { months: ['2026-10'], group: RX_HEAT.id })).toEqual({ kind: 'none' })
    expect(injWeekJob(null, { months: [], group: 'x' })).toEqual({ kind: 'none' })
  })

  it('AC-8401.8: 옛 판(extra 없는 v2 답)이면 묶음이 있어도 old-helper', () => {
    const { bit } = loadJob(helperJson(), RX_OPTS)
    expect(injWeekJob(bit, { months: ['2026-10'], group: RX_HEAT.id })).toEqual({ kind: 'old-helper' })
    expect(injWeekJob(bit, { months: [], group: 'x' })).toEqual({ kind: 'old-helper' })
  })

  it('AC-8401.8: 고른 묶음 열쇠가 불러온 묶음에 없으면 no-group(묶음 없이 불러왔어도)', () => {
    expect(injWeekJob(loadJob(v6Json(), RX_OPTS).bit, { months: ['2026-10'], group: 't00000000000000ff' })).toEqual({ kind: 'no-group' })
    expect(injWeekJob(loadJob(v6Json(), RX_OPTS).bit, { months: [], group: '' })).toEqual({ kind: 'no-group' })
    for (const opts of [OPTS, { ...OPTS, groups: [] }]) {
      expect(injWeekJob(loadJob(v6Json(), opts).bit, { months: ['2026-10'], group: RX_HEAT.id })).toEqual({ kind: 'no-group' })
    }
  })
})

describe('AC-8401.1·AC-8401.8 Worker 일: inj-week', () => {
  async function loadedWith(id: string, text: string, over: Partial<StatsLoadRequest> = {}) {
    const hosted = hostUnderTest()
    bridgeMessages(id, text).forEach((m) => hosted.host.fromBridge(m))
    await hosted.host.load(loadRequest(id, over))
    hosted.sent.length = 0
    return hosted
  }

  it('AC-8401.8: 불러오기 전이면 none을 받은 번호로 돌려준다', () => {
    const { host, sent } = hostUnderTest()
    host.injWeek(injRequest('i1', ['2026-10']))
    expect(sent).toEqual([{ type: 'inj-week-result', streamId: 'i1', view: { kind: 'none' } }])
  })

  it('AC-8401.8: v2 답을 불러온 뒤면 old-helper, 묶음 없이 불러온 뒤면 no-group', async () => {
    const old = await loadedWith('s1', helperJson(), { groups: RX_OPTS.groups })
    old.host.injWeek(injRequest('i1'))
    expect(old.sent).toEqual([{ type: 'inj-week-result', streamId: 'i1', view: { kind: 'old-helper' } }])
    const plain = await loadedWith('s2', v6Json())
    plain.host.injWeek(injRequest('i2'))
    expect(plain.sent).toEqual([{ type: 'inj-week-result', streamId: 'i2', view: { kind: 'no-group' } }])
  })

  it('AC-8401.1: 묶음을 실어 불러온 뒤면 inj-week-result에 받은 번호와 injWeekJob 보기를 보낸다. 메모리를 바꾸지 않아 또 물어도 같다', async () => {
    const { host, sent } = await loadedWith('s1', v6Json(), { groups: RX_OPTS.groups })
    host.injWeek(injRequest('i1', ['2026-10']))
    host.injWeek(injRequest('i2', ['2026-09', '2026-10'], RX_BLOOD.id))
    host.injWeek(injRequest('i3', ['2026-10']))
    expect(sent.map((m) => [m.type, m.streamId])).toEqual([
      ['inj-week-result', 'i1'],
      ['inj-week-result', 'i2'],
      ['inj-week-result', 'i3'],
    ])
    const views = sent.map((m) => (m.type === 'inj-week-result' ? m.view : null))
    const bit = loadJob(v6Json(), RX_OPTS).bit
    expect(views[0]).toEqual(injWeekJob(bit, { months: ['2026-10'], group: RX_HEAT.id }))
    expect(views[1]).toEqual(injWeekJob(bit, { months: ['2026-09', '2026-10'], group: RX_BLOOD.id }))
    expect(views[2]).toEqual(views[0])
    expect(injReady(views[0]!).pages).toHaveLength(1)
  })

  it('AC-8401.8: 계산이 터져도 번호만 보낸다(예외 내용 없음)', async () => {
    const { host, sent } = await loadedWith('s1', v6Json(), { groups: RX_OPTS.groups })
    const leak = `차트 ${chart(1)}`
    const broken = {
      type: 'inj-week',
      streamId: 'i1',
      group: RX_HEAT.id,
      get months(): string[] {
        throw new Error(leak)
      },
    } as StatsInjWeekRequest
    host.injWeek(broken)
    expect(sent).toEqual([{ type: 'failed', streamId: 'i1', code: 'E-ANALYZE-FAILED' }])
  })

  it('AC-8401.1·AC-2571.6: inj-week-result를 JSON으로 펴도 차트번호·생년월일·주소·접수 시각·진료의 코드·환자 칸이 없다(원장님 이름·달·날짜 칸·숫자만)', async () => {
    const { host, sent } = await loadedWith('s1', v6Json(), { groups: RX_OPTS.groups })
    host.injWeek(injRequest('i1', ['2026-09', '2026-10', '2026-11']))
    host.injWeek(injRequest('i2'))
    expect(sent.map((m) => m.type)).toEqual(['inj-week-result', 'inj-week-result'])
    const json = JSON.stringify(sent)
    for (const id of CHARTS) expect(json).not.toContain(id)
    for (const [, birth, area] of PEOPLE) {
      if (birth !== null) {
        expect(json).not.toContain(birth)
        expect(json).not.toContain(dashedDay(birth))
      }
      if (area !== null) expect(json).not.toContain(area)
    }
    for (const code of [...DOCTOR_CODES, 'MM042', 'B4001']) expect(json).not.toContain(code)
    for (const time of RECEIPT_TIMES) expect(json).not.toContain(`"${time}"`)
    // 'visits'는 신환 따라가기 칸(cohort)의 수 칸(내원 날 합)으로만 있다 — 그 밖에는 접수 줄 같은 칸 이름이 없다
    const outside: unknown = JSON.parse(JSON.stringify(sent, (key, value: unknown) => (key === 'cohort' && typeof value === 'object' ? undefined : value)))
    for (const key of [...SECTIONS_FORBIDDEN_KEYS, 'patient', 'patientId', 'chartNo', 'rows', 'consumption', 'visits', 'pays', 'doses', 'memory']) {
      expect(keysIn(outside)).not.toContain(key)
    }
    const cohorts = sent.flatMap((m) => (m.type === 'inj-week-result' && m.view.kind === 'ready' ? m.view.pages.map((page) => page.cohort!) : []))
    expect(cohorts).toHaveLength(4)
    for (const cohort of cohorts) {
      expect(keysIn(cohort).filter((key) => !COHORT_KEYS.includes(key))).toEqual([])
      for (const c of [...cohort.doctors.map((row) => row.cell), cohort.total]) expect(Number.isSafeInteger(c.visits)).toBe(true)
    }
    const allowed = new Set(['inj-week-result', 'i1', 'i2', 'ready', '김가상', '이가상'])
    expect(valuesIn(sent).filter((text) => !allowed.has(text) && !/^\d{4}-\d{2}(-\d{2})?$/.test(text))).toEqual([])
  })

  it('AC-8401.1: 화면 입구 requestInjWeek → (구조화 복제) → Worker 입구로 이어도 같은 보기다(달 글자·묶음 열쇠만 간다)', async () => {
    const received: StatsInjWeekRequest[] = []
    const worker = {
      onmessage: null as ((event: MessageEvent<StatsWorkerMessage>) => void) | null,
      onerror: null,
      onmessageerror: null,
      postMessage: (request: StatsInjWeekRequest) => {
        const copy = structuredClone(request)
        received.push(copy)
        host.injWeek(copy)
      },
    }
    const host = createStatsHost((message) => {
      queueMicrotask(() => worker.onmessage?.({ data: structuredClone(message) } as MessageEvent<StatsWorkerMessage>))
    })
    bridgeMessages('s1', v6Json()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1', { groups: RX_OPTS.groups }))
    const asked = { months: ['2026-10', '2026-11'], group: RX_HEAT.id, name: '가짜 주사 묶음', codes: ['MM042'] }
    const view = await requestInjWeek(worker as unknown as WorkerLike, asked)
    expect(received).toHaveLength(1)
    expect(received[0]).toEqual({ type: 'inj-week', streamId: received[0]!.streamId, months: ['2026-10', '2026-11'], group: RX_HEAT.id })
    expect(JSON.stringify(received)).not.toContain('가짜')
    expect(view).toEqual(injWeekJob(loadJob(v6Json(), RX_OPTS).bit, { months: ['2026-10', '2026-11'], group: RX_HEAT.id }))
  })
})

describe('AC-8401.1 stats.worker.ts: inj-week를 일에 잇는다', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('AC-8401.1: 화면의 inj-week → inj-week-result', SLOW, async () => {
    const posted: StatsWorkerMessage[] = []
    const scope = {
      onmessage: null as ((event: { data: unknown; ports: readonly MessagePort[] }) => void) | null,
      postMessage: (message: StatsWorkerMessage) => posted.push(message),
    }
    vi.stubGlobal('self', scope)
    await import('../stats.worker')
    scope.onmessage?.({ data: injRequest('i1', ['2026-10']), ports: [] })
    expect(posted).toEqual([{ type: 'inj-week-result', streamId: 'i1', view: { kind: 'none' } }])
  })
})

// ── rx-month-once: 불러오기에 '그 달 1회 신환' 셈 요청(monthOnce)을 실으면 aggregate·toDayPayloads에 넘긴다 ──
// 고른 처방 열쇠·코드는 지어낸 값이다. toDayPayloads가 만드는 날 줄 모양(TASK-2)은 여기서 단정하지 않는다
const PICKS: PickSet = { key: 't0123456789abcdef', codes: ['B4001', 'MM042'] }
const aggregateCall = () => vi.mocked(aggregate).mock.lastCall
const toDayCall = () => vi.mocked(toDayPayloads).mock.lastCall

describe('AC-4301.3 loadJob: monthOnce가 있으면 aggregate에 고른 코드, toDayPayloads에 { lastDone, pickKey }', () => {
  it.each([
    ['오늘 진료 끝 꺼짐 → lastDone = 어제', {}, YESTERDAY],
    ['오늘 진료 끝 켬 → lastDone = 오늘', { closeToday: true }, TODAY],
    ['to가 어제보다 앞 → lastDone = to', { to: '2026-10-15' }, '2026-10-15'],
    ['to가 앞이면 오늘 진료 끝을 켜도 lastDone = to', { to: '2026-10-15', closeToday: true }, '2026-10-15'],
    ['to가 오늘보다 뒤 → lastDone = 어제', { to: '2026-11-05' }, YESTERDAY],
  ])('AC-4301.3: %s(저장할 덮은 기간 끝과 같은 날)', (_name, change, lastDone) => {
    const opts = { ...OPTS, ...change }
    const rows = ROWS.filter((row) => row[1] <= opts.to.replaceAll('-', ''))
    const { view } = loadJob(helperJson({ rows, days: [] }, opts.to), { ...opts, monthOnce: { picks: PICKS } })
    expect(toDayCall()).toEqual([expect.anything(), { lastDone, pickKey: PICKS.key }])
    expect(view.covered).toEqual({ from: FROM, to: lastDone })
  })

  it('AC-4301.3: aggregate 넷째 인자는 { picks: 고른 코드 }이고, 그 결과가 toDayPayloads로 간다', () => {
    loadJob(helperJson(), { ...OPTS, monthOnce: { picks: PICKS } })
    const call = aggregateCall()
    expect(call).toHaveLength(4)
    expect(call?.[3]).toEqual({ picks: PICKS.codes })
    expect(toDayCall()?.[0].aggregates).toBe(vi.mocked(aggregate).mock.results.at(-1)?.value)
  })

  it('AC-4301.3: picks가 null이면 aggregate에 { picks: [] }, toDayPayloads에 pickKey: null', () => {
    loadJob(helperJson(), { ...OPTS, monthOnce: { picks: null } })
    expect(aggregateCall()?.[3]).toEqual({ picks: [] })
    expect(toDayCall()).toEqual([expect.anything(), { lastDone: YESTERDAY, pickKey: null }])
  })

  it('AC-4301.3: monthOnce가 없으면 aggregate는 셋째 인자까지, toDayPayloads는 둘째 인자 없이 부른다(지금 그대로)', () => {
    loadJob(helperJson(), OPTS)
    expect(aggregateCall()).toHaveLength(3)
    expect(toDayCall()).toHaveLength(1)
    loadJob(v4Json(), { ...OPTS, groups: [{ id: 't00000000000000a1', codes: ['MM042'] }] })
    expect(aggregateCall()).toHaveLength(3)
    expect(toDayCall()).toHaveLength(1)
  })

  it('AC-4301.3: 품질이 incomplete여도 같은 인자로 부르고 날 줄은 그대로 null이다', () => {
    const summary = { visits: 7, patients: 6, newPatients: 5, noChart: 1, duplicate: 0, noFirst: 0 }
    const { view } = loadJob(helperJson({ summary }), { ...OPTS, monthOnce: { picks: PICKS } })
    expect(aggregateCall()?.[3]).toEqual({ picks: PICKS.codes })
    expect(view.days).toBeNull()
  })
})

describe('AC-4301.3 Worker 입구: load 메시지의 monthOnce를 그대로 loadJob에 넘긴다', () => {
  it.each([
    ['고른 처방 있음', { picks: PICKS }, PICKS.codes, PICKS.key],
    ['고른 처방 없음(null)', { picks: null }, [], null],
  ])('AC-4301.3·AC-2301.6: %s — aggregate(v4 답이라 doctorOf도)·toDayPayloads에 가고 loaded 답은 loadJob과 같다', async (_name, monthOnce, codes, pickKey) => {
    const { host, sent } = hostUnderTest()
    bridgeMessages('s1', v4Json()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1', { monthOnce }))
    expect(aggregateCall()?.[3]).toEqual({ picks: codes, doctorOf: expect.any(Function) })
    expect(toDayCall()).toEqual([expect.anything(), { lastDone: YESTERDAY, pickKey }])
    const [reply] = sent
    if (reply?.type !== 'loaded') throw new Error('loaded가 아니다')
    expect(reply.view).toEqual(loadJob(v4Json(), { ...OPTS, monthOnce }).view)
  })

  it('AC-4301.3: monthOnce가 없는 load는 지금처럼 부르고 답도 지금 그대로다', async () => {
    const { host, sent } = hostUnderTest()
    bridgeMessages('s1', v4Json()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1'))
    expect(aggregateCall()).toHaveLength(3)
    expect(toDayCall()).toHaveLength(1)
    const [reply] = sent
    if (reply?.type !== 'loaded') throw new Error('loaded가 아니다')
    expect(reply.view).toEqual(loadJob(v4Json(), OPTS).view)
  })
})

// b에만 있는 열쇠 아래의 끝 값을 [길, 값]으로(a와 b의 같은 자리를 따라 들어간다. 배열은 같은 차례끼리, 길에 차례는 적지 않는다)
function addedLeaves(a: unknown, b: unknown, path = ''): [string, unknown][] {
  const leaves = (value: unknown, at: string): [string, unknown][] =>
    value !== null && typeof value === 'object'
      ? Object.entries(value).flatMap(([key, inner]) => leaves(inner, Array.isArray(value) ? at : `${at}.${key}`))
      : [[at, value]]
  if (Array.isArray(b)) return b.flatMap((item, i) => addedLeaves(Array.isArray(a) ? a[i] : undefined, item, path))
  if (b === null || typeof b !== 'object') return []
  const base = (a !== null && typeof a === 'object' ? a : {}) as Record<string, unknown>
  return Object.entries(b).flatMap(([key, value]) => (key in base ? addedLeaves(base[key], value, `${path}.${key}`) : leaves(value, `${path}.${key}`)))
}

const isCount = (value: unknown) => Number.isInteger(value) && (value as number) >= 0

describe('AC-4301.4·AC-4301.5 화면 입구 requestLoad → (구조화 복제) → Worker 입구 → 답', () => {
  it('AC-4301.4·AC-4301.5·AC-2301.4: 고른 처방은 열쇠·코드만 가고, 날 줄에 더해진 것은 정수·날짜 하나·열쇠 글자 하나·원장님 이름뿐이며 환자 번호·차트번호·진료의 코드가 없다', async () => {
    const received: StatsLoadRequest[] = []
    const worker = {
      onmessage: null as ((event: MessageEvent<StatsWorkerMessage>) => void) | null,
      onerror: null,
      onmessageerror: null,
      postMessage: (request: StatsLoadRequest) => {
        const copy = structuredClone(request)
        received.push(copy)
        void host.load(copy)
      },
    }
    const host = createStatsHost((message) => worker.onmessage?.({ data: structuredClone(message) } as MessageEvent<StatsWorkerMessage>))
    bridgeMessages('s1', v4Json()).forEach((m) => host.fromBridge(m))
    const picks = { ...PICKS, name: '가짜 고르기', sortOrder: 2 }
    const view = await requestLoad(worker as unknown as WorkerLike, { streamId: 's1', ...OPTS, monthOnce: { picks } })
    expect(received.at(-1)?.monthOnce).toEqual({ picks: PICKS })
    expect(JSON.stringify(received)).not.toContain('가짜')
    expectNoPatientData(view)

    const plain = loadJob(v4Json(), OPTS).view
    const added = addedLeaves(plain, view)
    expect(added.length).toBeGreaterThan(0)
    for (const [path, value] of added) {
      if (path === '.days.monthOnceTo') expect(isYmd(value as string)).toBe(true)
      else if (path === '.days.pickOnce.key') expect(value).toBe(PICKS.key)
      // 원장님 몫(rx-once-doctor): 날 줄에 옮겨지면 이름은 V3_EXTRA 원장님 이름 또는 진료의 미지정뿐이다
      else if (path === '.days.rx.onceDoctors.name' || path === '.days.pickOnce.doctors.name') expect(['김가상', '이가상', NO_DOCTOR]).toContain(value)
      else {
        expect([path, isCount(value)]).toEqual([
          expect.stringMatching(/^\.days\.(rx\.(monthOnce|onceDoctors\.(newPatients|once))|pickOnce\.(newPatients|once|doctors\.(newPatients|once)))$/),
          true,
        ])
      }
    }
    // 더해진 열쇠를 지우면 monthOnce 없이 불러온 답과 같다(다른 칸은 바뀌지 않는다)
    const stripped = structuredClone(view)
    for (const day of stripped.days ?? []) {
      const extra = day as Record<string, unknown>
      delete extra.monthOnceTo
      delete extra.pickOnce
      for (const line of day.rx) {
        delete (line as Record<string, unknown>).monthOnce
        delete (line as Record<string, unknown>).onceDoctors
      }
    }
    expect(stripped).toEqual(plain)
  })
})

// ── rx-once-doctor: monthOnce가 있고 답에 접수 줄 진료의(extra, v3 이상)가 있으면 aggregate에 원장님 몫 찾기(doctorOf)도 넘긴다 ──
// 위 V3_EXTRA 접수 줄: 김가상(D9001) = 1번 9/1·3번 9/2·5번 9/3·1번 10/5, 이가상(D9002) = 2번 9/1·4번 9/2·6번 11/1
const lastAggregates = () => vi.mocked(aggregate).mock.results.at(-1)?.value as Aggregates
const doctorArg = () => {
  const doctorOf = aggregateCall()?.[3]?.doctorOf
  if (doctorOf === undefined) throw new Error('doctorOf가 없다')
  return doctorOf
}
// 접수 줄(bit.extra.visits)에서 그날 그 진료의에게 접수한 환자 번호
function patientOn(bit: BitMemory, day: string, doc: string): number {
  const line = bit.extra?.visits.find((visit) => visit.d === day && visit.doc === doc)
  if (line === undefined) throw new Error('접수 줄이 없다')
  return line.p
}

// 이 기능 전 loadJob이 helperData를 부르던 차례(진료 줄 → 접수 줄 → 진료 줄 메모리 → 접수 줄 진료의·사람 표 → 첫 내원일 → 금액 → 양) 그대로 같은 ids로 바꾼 값
function inOldOrder(text: string) {
  const data = parseStatsRows(text, { from: FROM, to: TODAY })
  const ids = createPatientIds()
  const consumption = toConsumptionRows(data, ids)
  const patientDays = toPatientDays(data, ids)
  const rows = toVisitRows(data, ids)
  const extra = toStatsExtra(data, ids)
  const first = extra === null ? new Map() : toFirstVisits(data, ids)
  return { consumption, patientDays, rows, extra, first, pays: toPatientPays(data, ids), doses: toDoseLines(data, ids) }
}

describe('AC-2301.6 loadJob: monthOnce가 있고 접수 줄 진료의(extra)가 있으면 aggregate 넷째 인자에 doctorOf', () => {
  it('AC-2301.6: v3 이상 답 + 고른 처방 → 넷째 인자 { picks: 고른 코드, doctorOf }, doctorOf는 그날 접수 줄 진료의 이름', () => {
    for (const text of [v3Json(), v4Json(), v5Json(), v6Json()]) {
      const { bit } = loadJob(text, { ...OPTS, monthOnce: { picks: PICKS } })
      expect(Object.keys(aggregateCall()?.[3] ?? {}).sort()).toEqual(['doctorOf', 'picks'])
      expect(aggregateCall()?.[3]?.picks).toEqual(PICKS.codes)
      const doctorOf = doctorArg()
      expect(doctorOf(patientOn(bit, '2026-09-01', 'D9001'), '2026-09-01')).toBe('김가상')
      expect(doctorOf(patientOn(bit, '2026-09-01', 'D9002'), '2026-09-01')).toBe('이가상')
      expect(doctorOf(patientOn(bit, '2026-11-01', 'D9002'), '2026-11-01')).toBe('이가상')
      expect(doctorOf(patientOn(bit, '2026-09-01', 'D9001'), '2026-09-02')).toBe(NO_DOCTOR) // 그날 접수 줄이 없다
    }
  })

  it('AC-2301.6: picks가 null이어도 extra가 있으면 { picks: [], doctorOf }', () => {
    const { bit } = loadJob(v3Json(), { ...OPTS, monthOnce: { picks: null } })
    expect(Object.keys(aggregateCall()?.[3] ?? {}).sort()).toEqual(['doctorOf', 'picks'])
    expect(aggregateCall()?.[3]?.picks).toEqual([])
    expect(doctorArg()(patientOn(bit, '2026-09-02', 'D9001'), '2026-09-02')).toBe('김가상')
  })

  it('AC-2301.6: v2 답(extra 없음)이면 doctorOf 없이 지금처럼 { picks }만', () => {
    for (const picks of [PICKS, null]) {
      loadJob(helperJson(), { ...OPTS, monthOnce: { picks } })
      expect(Object.keys(aggregateCall()?.[3] ?? {})).toEqual(['picks'])
      expect(aggregateCall()?.[3]?.picks).toEqual(picks?.codes ?? [])
    }
  })

  it('AC-2301.6: monthOnce가 없으면 v3 이상 답이어도 넷째 인자 없이 부른다', () => {
    for (const text of [v3Json(), v4Json(), v5Json(), v6Json()]) {
      loadJob(text, OPTS)
      expect(aggregateCall()).toHaveLength(3)
    }
  })

  it('AC-2301.6: toStatsExtra를 앞으로 옮겨도 memory·bit는 지금 차례로 바꾼 값과 같고(같은 환자 = 같은 번호), view의 달 줄·세 칸은 monthOnce와 상관없다', () => {
    for (const text of [helperJson(), v3Json(), v5Json(), v6Json()]) {
      const old = inOldOrder(text)
      const plain = loadJob(text, OPTS)
      for (const { memory, bit, view } of [plain, loadJob(text, { ...OPTS, monthOnce: { picks: PICKS } })]) {
        expect(memory.rows).toEqual(old.rows)
        expect(bit.consumption).toEqual(old.consumption)
        expect(bit.patientDays).toEqual(old.patientDays)
        expect(bit.extra).toEqual(old.extra)
        expect(bit.first).toEqual(old.first)
        expect(bit.pays).toEqual(old.pays)
        expect(bit.doses).toEqual(old.doses)
        expect(view.months).toEqual(plain.view.months)
        expect(view.sections).toEqual(plain.view.sections)
      }
    }
  })

  it('AC-2301.6: 실제 aggregate가 센 일 칸 — 신환 있는 처방 줄마다 onceDoctors, pickOnce.doctors(원장님 이름과 수만)', () => {
    loadJob(v3Json(), { ...OPTS, monthOnce: { picks: PICKS } })
    const agg = lastAggregates()
    const dayOf = (key: string) => {
      const bucket = agg.day.find((b) => b.key === key)
      if (bucket === undefined) throw new Error('일 칸이 없다')
      return bucket
    }
    const kim = { name: '김가상', newPatients: 1, once: 1 }
    const lee = { name: '이가상', newPatients: 1, once: 1 }
    // 9/1: 1번(김)·2번(이) MM042 신환. 1번은 10/5에 다시 오지만 다음 달이라 1회다
    expect(dayOf('2026-09-01').rx.map((line) => [line.code, line.onceDoctors])).toEqual([['MM042', [kim, lee]]])
    expect(dayOf('2026-09-01').pickOnce).toEqual({ newPatients: 2, once: 2, doctors: [kim, lee] })
    // 9/2: 3번(김) B4001 · 4번(이) MM042 신환 — 처방 줄은 따로, 합쳐서는 두 분 몫
    expect(dayOf('2026-09-02').rx.map((line) => [line.code, line.onceDoctors])).toEqual([
      ['B4001', [kim]],
      ['MM042', [lee]],
    ])
    expect(dayOf('2026-09-02').pickOnce).toEqual({ newPatients: 2, once: 2, doctors: [kim, lee] })
    // 9/3: 5번(김, 접수 시 모름) 신환
    expect(dayOf('2026-09-03').pickOnce?.doctors).toEqual([kim])
    // 10/5·11/1: 재진만 — 처방 줄에 열쇠가 없고 합쳐서는 빈 목록
    for (const key of ['2026-10-05', '2026-11-01']) {
      expect(dayOf(key).rx.every((line) => !('onceDoctors' in line))).toBe(true)
      expect(dayOf(key).pickOnce).toEqual({ newPatients: 0, once: 0, doctors: [] })
    }
    // 주·달 칸에는 없고, 결과에 차트번호·환자 번호 열쇠·진료의 코드가 없다
    for (const bucket of [...agg.week, ...agg.month]) {
      expect('pickOnce' in bucket).toBe(false)
      expect(bucket.rx.every((line) => !('onceDoctors' in line))).toBe(true)
    }
    expectNoPatientData(agg)
    expect(textsIn(agg).some((text) => text.startsWith('D900'))).toBe(false)
  })
})

// ── stats-board: Worker 'board' 일(spec stats-board AC-10007.1·AC-10024.1, design.md §4) ──
// 남긴 메모리(BitMemory)의 도우미 답 그대로 + 실은 묶음 + 화면이 준 예약으로 computeBoard를 부르고 합계만 보낸다(board.ts boardJob).
// 메모리를 바꾸지 않는다. 계산이 터지면 번호만 보낸다. 날짜·예약은 지어낸 값이다
describe('AC-10007.1 Worker 일: board', () => {
  const boardRequest = (streamId: string, over: Partial<StatsBoardRequest> = {}): StatsBoardRequest => ({
    type: 'board',
    streamId,
    from: OCTOBER_ON.from,
    to: OCTOBER_ON.to,
    previous: SEPTEMBER,
    today: TODAY,
    appts: [],
    ...over,
  })
  async function loadedWith(id: string, text: string, over: Partial<StatsLoadRequest> = {}) {
    const hosted = hostUnderTest()
    bridgeMessages(id, text).forEach((m) => hosted.host.fromBridge(m))
    await hosted.host.load(loadRequest(id, over))
    hosted.sent.length = 0
    return hosted
  }

  it('AC-10007.1: 불러오기 전이면 board-result totals null을 받은 번호로 돌려준다', () => {
    const { host, sent } = hostUnderTest()
    host.board(boardRequest('b1'))
    expect(sent).toEqual([{ type: 'board-result', streamId: 'b1', totals: null }])
  })

  it('AC-10007.1·AC-10024.1·AC-10026.2: 불러온 뒤면 board-result에 boardJob 합계를 보내고, 메모리를 바꾸지 않아 또 물어도 같다(금지 열쇠 없음 · visits 칸은 숫자)', async () => {
    const { host, sent } = await loadedWith('s1', v6Json(), { groups: RX_OPTS.groups })
    const memory = host.memory()
    host.board(boardRequest('b1'))
    host.board(boardRequest('b2', { previous: null }))
    host.board(boardRequest('b3'))
    expect(sent.map((m) => [m.type, m.streamId])).toEqual([
      ['board-result', 'b1'],
      ['board-result', 'b2'],
      ['board-result', 'b3'],
    ])
    const bit = loadJob(v6Json(), RX_OPTS).bit
    const totals = sent.map((m) => (m.type === 'board-result' ? m.totals : undefined))
    expect(totals[0]).toEqual(boardJob(bit, boardRequest('x')))
    expect(totals[1]).toEqual(boardJob(bit, boardRequest('x', { previous: null })))
    expect(totals[2]).toEqual(totals[0])
    expect(totals[0]).not.toBeNull()
    expect(host.memory()).toBe(memory)
    expectNoPatientInBoard(sent)
  })

  it('AC-10007.1: 계산이 터져도 번호만 보낸다(예외 내용 없음)', async () => {
    const { host, sent } = await loadedWith('s1', v6Json(), { groups: RX_OPTS.groups })
    const leak = `차트 ${chart(1)}`
    const broken = boardRequest('b1')
    Object.defineProperty(broken, 'appts', {
      get() {
        throw new Error(leak)
      },
    })
    host.board(broken)
    expect(sent).toEqual([{ type: 'failed', streamId: 'b1', code: 'E-ANALYZE-FAILED' }])
    expect(JSON.stringify(sent)).not.toContain(leak)
  })
})

describe('AC-10007.1 stats.worker.ts: board를 일에 잇는다', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('AC-10007.1: 화면의 board → board-result', SLOW, async () => {
    const posted: StatsWorkerMessage[] = []
    const scope = {
      onmessage: null as ((event: { data: unknown; ports: readonly MessagePort[] }) => void) | null,
      postMessage: (message: StatsWorkerMessage) => posted.push(message),
    }
    vi.stubGlobal('self', scope)
    await import('../stats.worker')
    const request: StatsBoardRequest = { type: 'board', streamId: 'b1', from: '2026-10-01', to: '2026-10-31', previous: null, today: TODAY, appts: [] }
    scope.onmessage?.({ data: request, ports: [] })
    expect(posted).toEqual([{ type: 'board-result', streamId: 'b1', totals: null }])
  })
})

// ── 의사랑 합치기(specs/uis-merge design.md §9, TASK-15) ──────────────────────
// 작은 가짜 꾸러미(testBooks): 처방 기록 이틀(11-02·03) · 환자별 수납 하루 · 처방 목록. 지금 비트 일(load · split · sections · board)은 위 시험이 그대로 본다
const uisBuffer = (bytes: Uint8Array): ArrayBuffer => bytes.slice().buffer as ArrayBuffer
const uisFiles = () => [bookBytes(rxlogRows()), bookBytes(paidRows()), bookBytes(codesRows())].map(uisBuffer)
const uisMergeRequest = (streamId: string, over: Partial<StatsUisMergeRequest> = {}): StatsUisMergeRequest => ({
  type: 'uis-merge',
  streamId,
  files: uisFiles(),
  today: BOOK_TODAY,
  closeToday: false,
  groups: [],
  ...over,
})
const UIS_RANGE = { from: '2026-11-02', to: '2026-11-03' }

describe('AC-11109.1 Worker 입구(createStatsHost): uis-merge · uis-hapbon', () => {
  it('AC-11109.1: uis-merge → 받은 번호로 uis-merged 하나. 합친 자료가 통계 메모리가 되어 처방별 나눔 · 보드가 그 범위로 답한다', () => {
    const { host, sent } = hostUnderTest()
    host.uisMerge(uisMergeRequest('u1'))
    expect(sent.map((m) => [m.type, m.streamId])).toEqual([['uis-merged', 'u1']])
    const [message] = sent
    if (message.type !== 'uis-merged') throw new Error(message.type)
    expect(message.reply.range).toStrictEqual(UIS_RANGE)
    expect(message.reply.view?.range).toStrictEqual(UIS_RANGE)
    expect(host.memory()?.range).toStrictEqual(UIS_RANGE)
    expect(host.uisStore().coverage().range).toStrictEqual(UIS_RANGE)

    host.split({ type: 'split', streamId: 's1', ...UIS_RANGE })
    const split = sent[1]
    expect(split.type === 'split-result' && split.view.kind).toBe('split')
    host.board({ type: 'board', streamId: 'b1', ...UIS_RANGE, previous: null, today: BOOK_TODAY, appts: [] })
    const board = sent[2]
    expect(board.type === 'board-result' && board.totals).not.toBeNull()
  })

  it('AC-11109.1: 비트 불러오기(load)가 오면 합친 의사랑 자료(창 메모리)를 비운다', async () => {
    const { host } = hostUnderTest()
    host.uisMerge(uisMergeRequest('u1'))
    expect(host.uisStore().coverage().range).not.toBeNull()
    bridgeMessages('s1', helperJson()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1'))
    expect(host.uisStore().coverage().range).toBeNull()
    expect(host.memory()?.range).toStrictEqual({ from: FROM, to: TODAY })
  })

  it('AC-11109.1: 의사랑 합치기는 비트 불러오기 답 · 메모리 셈을 바꾸지 않는다(합친 뒤 load도 지금과 같은 loaded)', async () => {
    const plain = hostUnderTest()
    bridgeMessages('s1', helperJson()).forEach((m) => plain.host.fromBridge(m))
    await plain.host.load(loadRequest('s1'))

    const mixed = hostUnderTest()
    mixed.host.uisMerge(uisMergeRequest('u1'))
    bridgeMessages('s1', helperJson()).forEach((m) => mixed.host.fromBridge(m))
    await mixed.host.load(loadRequest('s1'))
    expect(mixed.sent[1]).toStrictEqual(plain.sent[0])
    expect(mixed.host.memory()).toStrictEqual(plain.host.memory())
  })

  it('AC-11113.2: uis-hapbon → uis-hapbon-result(바이트 · 합친 범위 이름), 바이트는 transfer 목록으로 보낸다', () => {
    const transfers: Array<Transferable[] | undefined> = []
    const sent: StatsWorkerMessage[] = []
    const host = createStatsHost((message, transfer) => {
      sent.push(message)
      transfers.push(transfer)
    })
    host.uisMerge(uisMergeRequest('u1'))
    const hapbon: StatsUisHapbonRequest = { type: 'uis-hapbon', streamId: 'h1', today: BOOK_TODAY, nowHm: '09:30' }
    host.uisHapbon(hapbon)
    const reply = sent[1]
    if (reply.type !== 'uis-hapbon-result') throw new Error(reply.type)
    expect(reply.streamId).toBe('h1')
    expect(reply.fileName).toBe('의사랑합본_20261102-20261103.xlsx')
    expect(reply.bytes).toBeInstanceOf(ArrayBuffer)
    expect(transfers).toEqual([undefined, [reply.bytes]])
  })
})

describe('AC-11109.1 stats.worker.ts: uis-merge · uis-hapbon을 일에 잇는다', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('AC-11109.1·AC-11113.2: 화면의 uis-merge → uis-merged, uis-hapbon → uis-hapbon-result(바이트는 transfer)', SLOW, async () => {
    const posted: Array<{ message: StatsWorkerMessage; transfer: unknown }> = []
    const scope = {
      onmessage: null as ((event: { data: unknown; ports: readonly MessagePort[] }) => void) | null,
      postMessage: (message: StatsWorkerMessage, ...rest: unknown[]) => posted.push({ message, transfer: rest[0] }),
    }
    vi.stubGlobal('self', scope)
    await import('../stats.worker')
    scope.onmessage?.({ data: uisMergeRequest('u1'), ports: [] })
    expect(posted.map(({ message }) => [message.type, message.streamId])).toEqual([['uis-merged', 'u1']])
    expect(posted[0].transfer).toBeUndefined()
    scope.onmessage?.({ data: { type: 'uis-hapbon', streamId: 'h1', today: BOOK_TODAY, nowHm: '09:30' }, ports: [] })
    const { message, transfer } = posted[1]
    if (message.type !== 'uis-hapbon-result') throw new Error(message.type)
    expect(transfer).toEqual([message.bytes])
  })
})

// ── 시간 한도를 넘긴 합치기(uis-merge AC-11109.5) ──────────────────────────
// 화면이 시간 한도로 포기해도 Worker는 일을 끝낸다. 화면은 받은 답만 '합친 것'으로 알기 때문에, Worker도 화면이 받지 못한 합치기를
// 남겨 두면 안 된다: 화면이 uis-settle(took false)로 알리면 그 합치기 앞의 창 메모리 · 통계 메모리로 되돌린다

describe('AC-11109.5 화면이 받지 못한 합치기는 Worker 메모리에 남지 않는다(uis-settle)', () => {
  it('AC-11109.5: took false면 그 합치기 앞(마지막으로 받은 합치기)의 창 메모리 · 통계 메모리로 되돌리고, took true · 다른 번호는 그대로 둔다', () => {
    const { host } = hostUnderTest()
    host.uisMerge(uisMergeRequest('u1', { files: [uisBuffer(bookBytes(rxlogRows()))] }))
    host.uisSettle({ type: 'uis-settle', streamId: 'u1', took: true })
    const store = host.uisStore()
    const memory = host.memory()
    expect(memory?.range).toStrictEqual(UIS_RANGE)

    host.uisMerge(uisMergeRequest('u2'))
    expect(host.uisStore()).not.toBe(store)
    host.uisSettle({ type: 'uis-settle', streamId: 'u9', took: false }) // 다른 번호는 아무것도 바꾸지 않는다
    expect(host.memory()).not.toBe(memory)
    host.uisSettle({ type: 'uis-settle', streamId: 'u2', took: false })
    expect(host.uisStore()).toBe(store)
    expect(host.memory()).toBe(memory)
    host.uisSettle({ type: 'uis-settle', streamId: 'u1', took: false }) // 이미 받은 번호를 뒤늦게 물러도 그대로
    expect(host.uisStore()).toBe(store)
  })

  it('AC-11109.5: 비트 불러오기(load)가 온 뒤에는 앞 합치기를 되돌리지 않는다(비트 자료를 덮지 않음)', async () => {
    const { host } = hostUnderTest()
    host.uisMerge(uisMergeRequest('u1'))
    bridgeMessages('s1', helperJson()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1'))
    const loaded = host.memory()
    host.uisSettle({ type: 'uis-settle', streamId: 'u1', took: false })
    expect(host.memory()).toBe(loaded)
    expect(host.uisStore().coverage().range).toBeNull()
  })
})

describe('AC-11109.5 느린 PC: 시간 한도를 넘긴 뒤 같은 파일을 다시 넣는다(화면 입구 → stats.worker.ts → Worker 일)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  // 진짜 Worker 입구(stats.worker.ts) 앞에 선 가짜 Worker. 요청은 구조화 복제로 넘기고, slow면 Worker 답을 붙잡아 두었다가 late로 늦게 준다
  async function slowWorker() {
    let slow = false
    const held: StatsWorkerMessage[] = []
    const worker = {
      onmessage: null as ((event: MessageEvent<StatsWorkerMessage>) => void) | null,
      onerror: null,
      onmessageerror: null,
      postMessage: (request: unknown) => scope.onmessage?.({ data: structuredClone(request), ports: [] }),
    }
    const deliver = (message: StatsWorkerMessage) => worker.onmessage?.({ data: structuredClone(message) } as MessageEvent<StatsWorkerMessage>)
    const scope = {
      onmessage: null as ((event: { data: unknown; ports: readonly MessagePort[] }) => void) | null,
      postMessage: (message: StatsWorkerMessage) => (slow ? held.push(message) : queueMicrotask(() => deliver(message))),
    }
    vi.stubGlobal('self', scope)
    await import('../stats.worker')
    return {
      like: worker as unknown as WorkerLike,
      setSlow: (on: boolean) => (slow = on),
      late: () => held.splice(0).forEach(deliver),
    }
  }
  const smallFiles = () => [bookBytes(rxlogRows()), bookBytes(paidRows()), bookBytes(codesRows())].map((bytes, i) => new File([bytes], `가짜${i}.xls`))
  const ask = { today: BOOK_TODAY, closeToday: false }

  it('AC-11109.5: 시간 한도를 넘긴 합치기는 Worker에 남지 않고(그 사이 보드도 합친 자료 없음), 같은 파일을 다시 넣으면 저장 계획이 다시 나온다', SLOW, async () => {
    const reference = hostUnderTest()
    reference.host.uisMerge(uisMergeRequest('r1'))
    const fresh = reference.sent[0]
    if (fresh.type !== 'uis-merged') throw new Error(fresh.type)
    expect(fresh.reply.save.revenue.length).toBeGreaterThan(0)

    const w = await slowWorker()
    w.setSlow(true)
    const timedOut = await requestUisMerge(w.like, { files: smallFiles(), ...ask }, { timeoutMs: 1 }).then(
      () => null,
      (e: unknown) => e,
    )
    expect(timedOut).toBeInstanceOf(AnalyzeError)
    expect((timedOut as AnalyzeError).code).toBe('E-ANALYZE-TIMEOUT')
    w.setSlow(false)
    w.late() // 늦게 온 답은 화면이 받지 않는다

    // 화면은 합친 자료가 없다고 안다 — Worker 보드도 합친 자료 없이 답한다(반쯤 바뀐 메모리가 아님)
    expect(await requestBoard(w.like, { ...UIS_RANGE, today: BOOK_TODAY })).toBeNull()

    const again = await requestUisMerge(w.like, { files: smallFiles(), ...ask })
    expect(again.notices).toEqual([])
    expect(again.save).toStrictEqual(fresh.reply.save) // 같은 숫자라 건너뛰지 않고 저장 계획이 다시 나온다
    expect(again.coverage).toStrictEqual(fresh.reply.coverage)
    expect(await requestBoard(w.like, { ...UIS_RANGE, today: BOOK_TODAY })).not.toBeNull()
  })
})

// ── 우리 의원 경험(spec dx-course REQ-21803): 상병 줄이 든 답(v7)을 한 번 읽어 합계만 돌려준다. 코드 · 날짜 · 사람은 지어낸 값이다 ──
describe('AC-21803.1 · AC-21803.3 · AC-21803.4 load의 course: 상병마다 새로 오신 분의 12주', () => {
  const MANY = Array.from({ length: 21 }, (_, i) => chart(100 + i))
  // 스물한 분이 9월 1일에 M750으로 처음 오고, 앞 열 분은 9월 8일에 다시 와 MM042를 받는다
  const CAME = MANY.flatMap((who, i) => [[who, '20260901'], ...(i < 10 ? [[who, '20260908']] : [])] as [string, string][])
  const course = { from: FROM, to: '2026-09-30' }
  const groups = [{ id: 'heat', codes: ['MM042'] }]
  const v7Json = (over: Record<string, unknown> = {}) =>
    helperJson({
      v: 7,
      rows: CAME.filter(([, day]) => day === '20260908').map(([who, day]) => [who, day, 'MM042', '20260901']),
      patientDays: CAME.map(([who, day]) => [who, day, 1, '20260901', 0, day === '20260901' ? 1 : 0]),
      summary: { visits: 31, patients: 21, newPatients: 21, noChart: 0, duplicate: 0, noFirst: 0 },
      days: [['20260901', 21, 21, 21], ['20260908', 10, 10, 0]],
      visits: CAME.map(([who, day]) => [who, day, '0915', '건강보험', 'D9001']),
      people: MANY.map((who) => [who, '19800505', null]),
      doctors: [['D9001', '김가상']],
      doctorDays: [],
      pays: [],
      doses: [],
      sexes: MANY.map((who) => [who, 'M']),
      dx: CAME.map(([who, day]) => [who, day, 'M750', 1]),
      nonPays: [],
      ...over,
    })
  const line = (code: string) => ({ code, n: 21, visits: [11, 10], weeks: [11, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], gap: 7, rx: [{ id: 'heat', people: 10, days: 1 }] })
  async function loadText(host: ReturnType<typeof hostUnderTest>['host'], id: string, text: string, over: Partial<StatsLoadRequest>) {
    bridgeMessages(id, text).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest(id, over))
  }

  it('AC-21803.1, AC-21803.6: course를 실으면 그 기간에 시작한 분들의 합계가 답에 있다. 차트번호 · 날짜마다의 줄은 없다', async () => {
    const { host, sent } = hostUnderTest()
    await loadText(host, 's1', v7Json(), { keep: false, course, groups })
    const [reply] = sent
    if (reply?.type !== 'loaded') throw new Error('loaded가 아니다')
    expect(reply.view.course).toEqual({ span: course, dx: [line('M75'), line('M750')] })
    const text = JSON.stringify(reply.view.course)
    for (const who of MANY) expect(text).not.toContain(who)
  })

  it('AC-21803.3: 세는 읽기(keep: false)는 Worker가 들고 있던 숫자를 바꾸지 않고, course가 없으면 답에 열쇠가 없다', async () => {
    const { host, sent } = hostUnderTest()
    await loadText(host, 's1', v3Json(), {})
    const first = sent[0]
    expect(first?.type === 'loaded' && 'course' in first.view).toBe(false)
    const ask = () => {
      sent.length = 0
      host.split({ type: 'split', streamId: 'q', from: FROM, to: TODAY })
      host.sections(sectionsRequest('b', WHOLE))
      return structuredClone(sent)
    }
    const before = ask()
    await loadText(host, 's2', v7Json(), { keep: false, course, groups })
    expect(ask()).toEqual(before)
  })

  it('AC-21803.4: 상병 줄이 없는 옛 도우미 답이면 course는 null이다', async () => {
    const { host, sent } = hostUnderTest()
    await loadText(host, 's1', v5Json(), { keep: false, course, groups })
    const [reply] = sent
    expect(reply?.type === 'loaded' && reply.view.course).toBeNull()
  })
})

// ── 신환 1년(spec fresh-year REQ-21902 · REQ-21903): 여섯 달씩 네 번 읽은 답을 이어 세고 마지막에 합계만 준다. 사람 · 날짜 · 금액은 지어낸 값이다 ──
describe('AC-21902.8 · AC-21903.3 · AC-21903.4 load의 year: 나눠 읽어 이어 세기', () => {
  const MANY = Array.from({ length: 24 }, (_, i) => chart(500 + i))
  const span = { from: '2024-12', to: '2026-11' }
  const groups = [{ id: 'heat', codes: ['MM042'] }]
  const RANGES = [
    ['2024-12-01', '2025-05-31'],
    ['2025-06-01', '2025-11-30'],
    ['2025-12-01', '2026-05-31'],
    ['2026-06-01', '2026-11-30'],
  ] as const
  // 스물네 분이 2025-01-06에 처음 와 MM042를 받고 60,000원, 2025-07-01(177일째)에 10,000원, 2026-07-01에 1,000원
  const DAYS = ['20250106', '20250701', null, '20260701'] as const
  const PAID = [60_000, 10_000, 0, 1_000]
  const partJson = (part: number, over: Record<string, unknown> = {}) => {
    const [from, to] = RANGES[part]!
    const day = DAYS[part]!
    const came = day === null ? [] : MANY
    const fresh = part === 0 ? 24 : 0
    return helperJson(
      {
        v: 7,
        from,
        rows: part === 0 ? came.map((who) => [who, day, 'MM042', '20250106']) : [],
        patientDays: came.map((who) => [who, day, 1, '20250106', 0, part === 0 ? 1 : 0]),
        summary: { visits: came.length, patients: came.length, newPatients: fresh, noChart: 0, duplicate: 0, noFirst: 0 },
        days: day === null ? [] : [[day, 24, 24, fresh]],
        visits: came.map((who) => [who, day, '0915', '건강보험', 'D9001']),
        people: came.map((who) => [who, '19800505', null]),
        doctors: day === null ? [] : [['D9001', '김가상']],
        doctorDays: [],
        pays: came.map((who) => [who, day, PAID[part]]),
        doses: [],
        sexes: came.map((who) => [who, 'M']),
        dx: [],
        nonPays: [],
        ...over,
      },
      to,
    )
  }
  type Under = ReturnType<typeof hostUnderTest>
  async function loadPart({ host, sent }: Under, part: number, over: Partial<StatsLoadRequest> = {}, text = partJson(part)) {
    const id = `y${part}-${sent.length}`
    bridgeMessages(id, text).forEach((m) => host.fromBridge(m))
    const [from, to] = RANGES[part]!
    await host.load(loadRequest(id, { from, to, today: '2026-12-27', keep: false, groups, year: { ...span, part }, ...over }))
    const reply = sent.at(-1)!
    return reply.type === 'loaded' ? reply.view.year : reply.type === 'failed' ? reply.code : 'none'
  }

  it('AC-21902.8, AC-21903.6: 앞 세 조각은 more, 마지막 조각의 답에 스물네 달을 이어 센 합계만 있다', async () => {
    const under = hostUnderTest()
    for (const part of [0, 1, 2]) expect(await loadPart(under, part)).toBe('more')
    const year = await loadPart(under, 3)
    if (typeof year !== 'object' || year === null) throw new Error('합계가 아니다')
    expect(year.months[1]).toEqual({ month: '2025-01', n: 24, sums: [1_440_000, 1_440_000, 1_440_000, 1_680_000, 1_680_000], days: [24, 24, 24, 48, 48], once: 0 })
    expect(year.first).toEqual([{ id: 'heat', n: 24, sum: 1_680_000, days: 48, once: 0 }])
    expect(year.shares.find(({ month }) => month === '2026-07')).toEqual({ month: '2026-07', people: [0, 0, 24], sums: [0, 0, 24_000] })
    expect(year.top).toMatchObject({ people: 24, sum: 24_000 })
    // 네 번의 답 어디에도(다른 칸까지) 차트번호가 없다
    const text = JSON.stringify(under.sent)
    for (const who of MANY) expect(text).not.toContain(who)
  })

  it('AC-21903.4: 차트번호 없는 접수가 든 조각이나 끊긴 통로에서는 이어 세던 것을 그 자리에서 버린다', async () => {
    const under = hostUnderTest()
    const unsure = partJson(1, { summary: { visits: 25, patients: 24, newPatients: 0, noChart: 1, duplicate: 0, noFirst: 0 } })
    expect(await loadPart(under, 0)).toBe('more')
    await loadPart(under, 1, {}, unsure)
    const last = under.sent.at(-1)
    expect(last?.type === 'loaded' && last.view.quality).toBe('incomplete')
    expect(await loadPart(under, 2)).toBe('E-ANALYZE-FAILED')
    expect(await loadPart(under, 0)).toBe('more')
    under.host.fromBridge({ type: 'abort', id: 'cut', code: 'E-BRIDGE-DISCONNECTED' })
    expect(await loadPart(under, 1)).toBe('E-ANALYZE-FAILED')
  })

  it('AC-21903.4: 차례가 어긋나거나 기간이 다르면 실패하고, 이어 세던 것을 버린다. 처음부터 다시 세면 된다', async () => {
    const under = hostUnderTest()
    expect(await loadPart(under, 1)).toBe('E-ANALYZE-FAILED')
    expect(await loadPart(under, 0)).toBe('more')
    expect(await loadPart(under, 2)).toBe('E-ANALYZE-FAILED')
    expect(await loadPart(under, 1)).toBe('E-ANALYZE-FAILED')
    expect(await loadPart(under, 0)).toBe('more')
    expect(await loadPart(under, 1, { year: { from: '2024-11', to: '2026-10', part: 1 } })).toBe('E-ANALYZE-FAILED')
    // 다른 불러오기가 끼면 이어 세지 않는다
    expect(await loadPart(under, 0)).toBe('more')
    expect(await loadPart(under, 1, { year: undefined })).toBeUndefined()
    expect(await loadPart(under, 1)).toBe('E-ANALYZE-FAILED')
    const parts = []
    for (const part of [0, 1, 2, 3]) parts.push(await loadPart(under, part))
    expect(parts.slice(0, 3)).toEqual(['more', 'more', 'more'])
    expect(parts[3]).toMatchObject({ first: [{ n: 24, sum: 1_680_000 }] })
  })

  it('AC-21903.4: 금액 줄이 없는 옛 도우미 답이면 null이고 이어 세지 않는다', async () => {
    const under = hostUnderTest()
    expect(await loadPart(under, 0, {}, partJson(0, { v: 5, pays: undefined, doses: undefined, sexes: undefined, dx: undefined, nonPays: undefined }))).toBeNull()
    expect(await loadPart(under, 1)).toBe('E-ANALYZE-FAILED')
  })

  it('AC-21903.3: 세는 읽기는 Worker가 들고 있던 숫자를 바꾸지 않고, year가 없으면 답에 열쇠가 없다', async () => {
    const under = hostUnderTest()
    const { host, sent } = under
    bridgeMessages('s1', v3Json()).forEach((m) => host.fromBridge(m))
    await host.load(loadRequest('s1'))
    const first = sent[0]
    expect(first?.type === 'loaded' && 'year' in first.view).toBe(false)
    const ask = () => {
      sent.length = 0
      host.split({ type: 'split', streamId: 'q', from: FROM, to: TODAY })
      host.sections(sectionsRequest('b', WHOLE))
      return structuredClone(sent)
    }
    const before = ask()
    for (const part of [0, 1, 2, 3]) await loadPart(under, part)
    expect(ask()).toEqual(before)
  })
})
