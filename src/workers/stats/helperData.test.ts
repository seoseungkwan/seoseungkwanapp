import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { aggregate } from '@/lib/analytics/aggregate'
import { addDays, addMonths, isYmd, monthOf } from '@/lib/analytics/dates'
import { createPatientIds } from '@/lib/parsers/bit'
import { findHeaderRow } from '@/lib/parsers/bit/header'
import { parseBitGrid } from '@/lib/parsers/bit/parseBit'
import { readGrid } from '@/lib/parsers/common'
import type { Aggregates } from '@/types/analysis'
import type { Cell } from '@/types/parse'
import { StatsDataError } from './assemble'
import {
  MAX_STATS_ROWS,
  parseStatsRows,
  toConsumptionRows,
  toDoseLines,
  toFirstVisits,
  toPatientDays,
  toPatientPays,
  toStatsExtra,
  toVisitRows,
} from './helperData'

const FROM = '2026-09-01'
const TO = '2026-11-01'
const REQ = { from: FROM, to: TO }
const BAD_REPLY = 'E-BRIDGE-BAD-REPLY'
const CHANGED = 'E-STATS-CHANGED'
const SLOW = { timeout: 60_000 }
const AMOUNT_LIMIT = 10 ** 14
const FAKE_DIR = fileURLToPath(new URL('../../../fixtures/fake-bit/', import.meta.url))

// 가짜 차트번호(9로 시작하는 6자리). 소스에 통째로 쓰지 않고 이어 만든다
const chart = (n: number) => '9' + String(n).padStart(5, '0')

type HelperRow = readonly [person: string, day: string, code: string, first: string | null]

// 진료 줄이 있는 환자·날마다 접수 한 건(처방 없는 접수가 없는 답)
function receptionsOf(rows: readonly HelperRow[]): [string, string, number, string | null][] {
  const lines = new Map<string, [string, string, number, string | null]>()
  for (const [person, day, , first] of rows) lines.set(`${person}|${day}`, [person, day, 1, first])
  return [...lines.values()]
}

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

const good = () => ({
  v: 2,
  from: FROM,
  to: TO,
  summary: { visits: 2, patients: 1, newPatients: 1, noChart: 0, duplicate: 0, noFirst: 0 },
  days: [
    ['20260901', 1, 1, 1],
    ['20260902', 1, 1, 0],
  ],
  patientDays: [
    [chart(1), '20260901', 1, '20260901'],
    [chart(1), '20260902', 1, '20260901'],
  ],
  codes: [['MM042', '표층열치료']],
  rows: [
    [chart(1), '20260901', 'MM042', '20260901'],
    [chart(1), '20260902', 'MM042', '20260901'],
  ],
  report: reportOf(TO),
})

const DROP = Symbol('drop')

// good()의 한 자리만 바꾼 JSON 글자
function changed(path: ReadonlyArray<string | number>, value: unknown): string {
  const draft = good() as unknown
  let at = draft as Record<string | number, unknown>
  for (const key of path.slice(0, -1)) at = at[key] as Record<string | number, unknown>
  const last = path[path.length - 1]
  if (value === DROP) Reflect.deleteProperty(at, last)
  else at[last] = value
  return JSON.stringify(draft)
}

function codeOf(run: () => unknown): string {
  try {
    run()
  } catch (e) {
    expect(e).toBeInstanceOf(StatsDataError)
    return (e as StatsDataError).code
  }
  throw new Error('거절해야 하는데 받았어요')
}

describe('AC-505.2 parseStatsRows: 정해 둔 모양만 받는다', () => {
  it('맞는 자료를 받는다', () => {
    const data = parseStatsRows(JSON.stringify(good()), REQ)
    expect(data.from).toBe(FROM)
    expect(data.to).toBe(TO)
    expect(data.rows).toHaveLength(2)
    expect(data.summary.visits).toBe(2)
    expect(data.report.daily).toHaveLength(2)
    expect(data.report.monthly[1].period).toBe('2026-10')
  })

  it.each<[string, ReadonlyArray<string | number>, unknown]>([
    ['첫 내원일 null + 기간 합계 noFirst', ['rows'], [[chart(1), '20260901', 'MM042', null]]],
    ['처방코드 40자', ['rows', 0, 2], 'M'.repeat(40)],
    ['첫 내원일이 기간보다 앞', ['rows'], [[chart(1), '20260901', 'MM042', '20200101']]],
    ['기간 끝날의 진료', ['rows'], [[chart(1), '20261101', 'MM042', '20261101']]],
    ['금액 확인 필요 + 사유', ['report', 'daily', 0, 'financeUnconfirmedReason'], 'unsupported_finance'],
    ['보고를 확정 못 한 벌', ['report', 'daily', 1], { ok: false, period: '2026-10-31', reason: 'invalid_aggregate' }],
    ['진료 줄 없음', ['rows'], []],
    ['처방 이름에 빈 글자', ['codes', 0], ['MM042', '']],
  ])('받는다: %s', (name, path, value) => {
    const draft = JSON.parse(changed(path, value)) as { summary: { noFirst: number }; rows: HelperRow[]; patientDays: unknown }
    if (name.includes('null')) draft.summary.noFirst = 1
    draft.patientDays = receptionsOf(draft.rows) // 진료 줄을 바꾼 자리는 접수 줄도 같이 맞춘다(어긋남은 아래 E-STATS-CHANGED에서 본다)
    expect(() => parseStatsRows(JSON.stringify(draft), REQ)).not.toThrow()
  })

  it.each<[string, ReadonlyArray<string | number>, unknown]>([
    ['맨 위 열쇠가 더 있음', ['extra'], 1],
    ['맨 위 열쇠가 없음', ['days'], DROP],
    ['버전이 1(옛 도우미)', ['v'], 1],
    ['버전이 3', ['v'], 3],
    ['기간 시작이 요청과 다름', ['from'], '2026-09-02'],
    ['기간 끝이 요청과 다름', ['to'], '2026-10-31'],
    ['합계 열쇠가 더 있음', ['summary', 'extra'], 0],
    ['합계 열쇠가 없음', ['summary', 'noFirst'], DROP],
    ['합계가 음수', ['summary', 'visits'], -1],
    ['합계가 소수', ['summary', 'visits'], 1.5],
    ['합계가 글자', ['summary', 'duplicate'], '0'],
    ['합계가 안전한 정수를 넘음', ['summary', 'patients'], Number.MAX_SAFE_INTEGER + 2],
    ['날짜별 칸이 모자람', ['days', 0], ['20260901', 1, 1]],
    ['날짜별 날짜 모양', ['days', 0, 0], '2026-09-01'],
    ['날짜별 없는 날', ['days', 0, 0], '20260230'],
    ['날짜별 기간 밖', ['days', 0, 0], '20260831'],
    ['날짜별 숫자가 음수', ['days', 0, 1], -1],
    ['처방 이름 칸이 더 있음', ['codes', 0], ['MM042', '이름', 'x']],
    ['처방 이름의 코드가 빔', ['codes', 0, 0], ''],
    ['처방 이름의 코드가 41자', ['codes', 0, 0], 'M'.repeat(41)],
    ['처방 이름이 null', ['codes', 0, 1], null],
    ['줄이 객체', ['rows', 0], { chart: chart(1) }],
    ['줄이 3칸', ['rows', 0], [chart(1), '20260901', 'MM042']],
    ['줄이 5칸', ['rows', 0], [chart(1), '20260901', 'MM042', '20260901', '가짜']],
    ['차트번호가 숫자', ['rows', 0, 0], Number(chart(1))],
    ['차트번호가 빔', ['rows', 0, 0], ''],
    ['차트번호가 공백뿐', ['rows', 0, 0], '   '],
    ['진료일 모양', ['rows', 0, 1], '2026-09-01'],
    ['진료일이 없는 날', ['rows', 0, 1], '20260230'],
    ['진료일이 null', ['rows', 0, 1], null],
    ['진료일이 기간 앞', ['rows', 0, 1], '20260831'],
    ['진료일이 기간 뒤', ['rows', 0, 1], '20261102'],
    ['처방코드가 빔', ['rows', 0, 2], ''],
    ['처방코드가 41자', ['rows', 0, 2], 'M'.repeat(41)],
    ['처방코드가 숫자', ['rows', 0, 2], 42],
    ['첫 내원일이 숫자', ['rows', 0, 3], 20260901],
    ['첫 내원일 모양', ['rows', 0, 3], '2026-09-01'],
    ['첫 내원일이 없는 날', ['rows', 0, 3], '20260230'],
    ['첫 내원일이 진료일보다 뒤', ['rows', 0, 3], '20260902'],
    ['한 환자의 첫 내원일이 둘', ['rows', 1, 3], '20260815'],
    ['한 환자의 첫 내원일이 null과 날짜', ['rows', 1, 3], null],
    ['보고 열쇠가 더 있음', ['report', 'extra'], []],
    ['일일이 한 벌', ['report', 'daily'], [okSet(TO)]],
    ['월말이 세 벌', ['report', 'monthly'], [okSet('2026-11'), okSet('2026-10'), okSet('2026-09')]],
    ['일일 기간이 to가 아님', ['report', 'daily', 0, 'period'], '2026-10-30'],
    ['일일 둘째 기간이 to-1이 아님', ['report', 'daily', 1, 'period'], TO],
    ['월말 기간이 to가 든 달이 아님', ['report', 'monthly', 0, 'period'], '2026-10'],
    ['월말 둘째 기간이 앞 달이 아님', ['report', 'monthly', 1, 'period'], '2026-09'],
    ['벌 열쇠가 더 있음', ['report', 'daily', 0, 'extra'], 1],
    ['벌 숫자 칸이 없음', ['report', 'daily', 0, 'cashAmount'], DROP],
    ['금액이 10^14를 넘음', ['report', 'daily', 0, 'totalAmount'], AMOUNT_LIMIT + 1],
    ['금액이 -10^14 아래', ['report', 'daily', 0, 'totalAmount'], -(AMOUNT_LIMIT + 1)],
    ['금액이 소수', ['report', 'monthly', 0, 'cardAmount'], 0.5],
    ['재진이 음수', ['report', 'monthly', 1, 'returnPatients'], -1],
    ['치료 열쇠가 없음', ['report', 'daily', 0, 'treatments', 'cryo'], DROP],
    ['치료 열쇠가 더 있음', ['report', 'daily', 0, 'treatments', 'extra'], 1],
    ['치료 숫자가 음수', ['report', 'daily', 0, 'treatments', 'manual'], -1],
    ['LA 건수가 음수', ['report', 'daily', 0, 'laCodes', 0, 'count'], -1],
    ['LA 코드가 빔', ['report', 'daily', 0, 'laCodes', 0, 'code'], ''],
    ['LA 열쇠가 더 있음', ['report', 'daily', 0, 'laCodes', 0, 'extra'], 1],
    ['확인 필요가 글자', ['report', 'daily', 0, 'financeUnconfirmed'], 'false'],
    ['확인 사유가 숫자', ['report', 'daily', 0, 'financeUnconfirmedReason'], 1],
    ['안내 글이 숫자', ['report', 'daily', 0, 'notes'], [1]],
    ['ok가 글자', ['report', 'daily', 0, 'ok'], 'true'],
    ['못 만든 벌에 숫자가 있음', ['report', 'daily', 1], { ok: false, period: '2026-10-31', reason: 'x', totalVisits: 1 }],
    ['못 만든 벌의 이유가 없음', ['report', 'daily', 1], { ok: false, period: '2026-10-31' }],
  ])('E-BRIDGE-BAD-REPLY: %s', (_name, path, value) => {
    expect(codeOf(() => parseStatsRows(changed(path, value), REQ))).toBe(BAD_REPLY)
  })

  it.each([
    ['JSON이 아님', '{"v":1,'],
    ['빈 글자', ''],
    ['null', 'null'],
    ['배열', '[]'],
    ['글자', '"x"'],
  ])('E-BRIDGE-BAD-REPLY: %s', (_name, text) => {
    expect(codeOf(() => parseStatsRows(text, REQ))).toBe(BAD_REPLY)
  })

  it('요청과 기간이 다르면 거절한다(자료는 그대로, 요청만 다름)', () => {
    const text = JSON.stringify(good())
    expect(codeOf(() => parseStatsRows(text, { from: FROM, to: '2026-10-31' }))).toBe(BAD_REPLY)
  })

  it('차트번호 앞뒤 공백은 같은 환자다: 첫 내원일이 다르면 거절한다', () => {
    const text = changed(['rows'], [
      [`${chart(1)} `, '20260901', 'MM042', '20260901'],
      [chart(1), '20260902', 'MM042', '20260815'],
    ])
    expect(codeOf(() => parseStatsRows(text, REQ))).toBe(BAD_REPLY)
  })

  it('줄 수는 700,000까지 받고 하나 넘으면 거절한다', SLOW, () => {
    expect(MAX_STATS_ROWS).toBe(700_000)
    const row = [chart(1), '20260901', 'MM042', '20260901']
    const full = parseStatsRows(changed(['rows'], Array(MAX_STATS_ROWS).fill(row)), REQ)
    expect(full.rows).toHaveLength(MAX_STATS_ROWS)
    expect(codeOf(() => parseStatsRows(changed(['rows'], Array(MAX_STATS_ROWS + 1).fill(row)), REQ))).toBe(BAD_REPLY)
  })

  it('오류에 자료가 섞이지 않는다', () => {
    const text = changed(['rows', 0, 1], chart(7))
    let error: unknown
    try {
      parseStatsRows(text, REQ)
    } catch (e) {
      error = e
    }
    expect(error).toBeInstanceOf(StatsDataError)
    expect((error as Error).message).toBe(BAD_REPLY)
    expect(String((error as Error).stack)).not.toContain(chart(7))
  })
})

describe('AC-505.2 접수 줄 patientDays의 모양', () => {
  it.each<[string, ReadonlyArray<string | number>, unknown]>([
    ['열쇠가 없음', ['patientDays'], DROP],
    ['배열이 아님', ['patientDays'], {}],
    ['null', ['patientDays'], null],
    ['줄이 객체', ['patientDays', 0], { chart: chart(1) }],
    ['줄이 3칸', ['patientDays', 0], [chart(1), '20260901', 1]],
    ['줄이 5칸', ['patientDays', 0], [chart(1), '20260901', 1, '20260901', '가짜']],
    ['차트번호가 숫자', ['patientDays', 0, 0], Number(chart(1))],
    ['차트번호가 빔', ['patientDays', 0, 0], ''],
    ['차트번호가 공백뿐', ['patientDays', 0, 0], '   '],
    ['진료일 모양', ['patientDays', 0, 1], '2026-09-01'],
    ['진료일이 없는 날', ['patientDays', 0, 1], '20260230'],
    ['진료일이 null', ['patientDays', 0, 1], null],
    ['진료일이 기간 앞', ['patientDays', 0, 1], '20260831'],
    ['진료일이 기간 뒤', ['patientDays', 0, 1], '20261102'],
    ['접수 건수 0', ['patientDays', 0, 2], 0],
    ['접수 건수가 음수', ['patientDays', 0, 2], -1],
    ['접수 건수가 소수', ['patientDays', 0, 2], 1.5],
    ['접수 건수가 글자', ['patientDays', 0, 2], '1'],
    ['접수 건수가 안전한 정수를 넘음', ['patientDays', 0, 2], Number.MAX_SAFE_INTEGER + 2],
    ['첫 내원일이 숫자', ['patientDays', 0, 3], 20260901],
    ['첫 내원일 모양', ['patientDays', 0, 3], '2026-09-01'],
    ['첫 내원일이 없는 날', ['patientDays', 0, 3], '20260230'],
    ['첫 내원일이 진료일보다 뒤', ['patientDays', 0, 3], '20260902'],
    ['같은 환자·날 두 줄', ['patientDays', 1, 1], '20260901'],
    ['앞뒤 공백만 다른 같은 환자·날 두 줄', ['patientDays', 1], [` ${chart(1)}`, '20260901', 1, '20260901']],
    ['한 배열 안에서 한 환자의 첫 내원일이 둘', ['patientDays', 1, 3], '20260815'],
    ['한 배열 안에서 한 환자의 첫 내원일이 null과 날짜', ['patientDays', 1, 3], null],
  ])('E-BRIDGE-BAD-REPLY이고 E-STATS-CHANGED가 아니다: %s', (_name, path, value) => {
    expect(codeOf(() => parseStatsRows(changed(path, value), REQ))).toBe(BAD_REPLY)
  })

  it('줄 수는 700,000까지 받고 하나 넘으면 거절한다', SLOW, () => {
    // 가짜 환자 100,000명(9로 시작하는 6자리) × 날 여덟, 환자·날마다 한 줄이라 줄 수 말고는 맞는 답이다
    const text = (count: number) =>
      JSON.stringify({
        ...good(),
        rows: [],
        patientDays: Array.from({ length: count }, (_, i) => [chart(i % 100_000), `2026090${1 + Math.floor(i / 100_000)}`, 1, '20260901']),
      })
    expect(parseStatsRows(text(MAX_STATS_ROWS), REQ).patientDays).toHaveLength(MAX_STATS_ROWS)
    expect(codeOf(() => parseStatsRows(text(MAX_STATS_ROWS + 1), REQ))).toBe(BAD_REPLY)
  })

  it('처방 없는 접수(patientDays에만 있는 환자·날)는 받아들인다', () => {
    const noRx = [
      [chart(1), '20260905', 1, '20260901'], // 진료 줄이 있는 환자의 처방 없는 날
      [chart(2), '20260903', 1, '20250101'], // 진료 줄이 아예 없는 환자
    ]
    const data = parseStatsRows(JSON.stringify({ ...good(), patientDays: [...good().patientDays, ...noRx] }), REQ)
    expect(data.patientDays).toHaveLength(4)
    expect(data.rows).toHaveLength(2)
  })

  it('같은 환자·날의 접수 여러 건은 한 줄의 건수로 받는다', () => {
    const data = parseStatsRows(changed(['patientDays', 0, 2], 2), REQ)
    expect(data.patientDays[0][2]).toBe(2)
  })

  it('차트번호 앞뒤 공백은 두 배열 사이에서도 같은 환자다', () => {
    const data = parseStatsRows(changed(['patientDays', 0, 0], ` ${chart(1)} `), REQ)
    expect(data.patientDays).toHaveLength(2)
  })

  it('days와는 대조하지 않는다: 날짜별 합계와 달라도 받는다', () => {
    expect(() => parseStatsRows(changed(['days'], [['20260905', 9, 9, 9]]), REQ)).not.toThrow()
    expect(() => parseStatsRows(changed(['days'], []), REQ)).not.toThrow()
  })

  // 첫 내원일이 더 이른 날이라 '첫 내원일 ≤ 진료일'로는 걸리지 않는다. 기간 첫날만 이 줄을 막는다
  it.each<[string, Record<string, unknown>]>([
    ['접수 줄', { rows: [], patientDays: [[chart(1), '20260831', 1, '20250101']] }],
    ['진료 줄', { rows: [[chart(1), '20260831', 'MM042', '20250101']], patientDays: [] }],
  ])('%s의 진료일이 기간 앞이면 첫 내원일이 더 일러도 E-BRIDGE-BAD-REPLY다', (_name, over) => {
    expect(codeOf(() => parseStatsRows(JSON.stringify({ ...good(), ...over }), REQ))).toBe(BAD_REPLY)
  })

  it('차트번호 앞뒤 공백이 rows에만 있어도 두 배열 사이에서 같은 환자다', () => {
    const rows = [
      [` ${chart(1)} `, '20260901', 'MM042', '20260901'],
      [chart(1), '20260902', 'MM042', '20260901'],
    ]
    const data = parseStatsRows(JSON.stringify({ ...good(), rows }), REQ)
    expect(data.rows).toHaveLength(2)
  })
})

describe('AC-505.2 두 배열이 어긋나면 E-STATS-CHANGED', () => {
  const answer = (over: Record<string, unknown>) => JSON.stringify({ ...good(), ...over })

  it.each<[string, Record<string, unknown>]>([
    ['rows의 환자가 patientDays에 없음', { patientDays: [[chart(2), '20260901', 1, '20260901']] }],
    ['rows의 환자는 있는데 그날이 patientDays에 없음', { patientDays: [[chart(1), '20260901', 1, '20260901']] }],
    ['patientDays가 비었음', { patientDays: [] }],
    [
      '두 배열에서 첫 내원일이 다름',
      {
        patientDays: [
          [chart(1), '20260901', 1, '20250101'],
          [chart(1), '20260902', 1, '20250101'],
        ],
      },
    ],
    [
      '첫 내원일이 rows는 날짜, patientDays는 null',
      {
        summary: { ...good().summary, noFirst: 1 },
        patientDays: [
          [chart(1), '20260901', 1, null],
          [chart(1), '20260902', 1, null],
        ],
      },
    ],
    [
      '첫 내원일이 rows는 null, patientDays는 날짜',
      {
        summary: { ...good().summary, noFirst: 1 },
        rows: [[chart(1), '20260901', 'MM042', null]],
      },
    ],
  ])('%s: E-STATS-CHANGED이고 E-BRIDGE-BAD-REPLY가 아니다', (_name, over) => {
    expect(codeOf(() => parseStatsRows(answer(over), REQ))).toBe(CHANGED)
  })

  it.each<[string, Record<string, unknown>]>([
    [
      '접수 줄 모양이 틀림',
      {
        patientDays: [
          [chart(1), '20260901', 0, '20260901'],
          [chart(2), '20260901', 1, '20260901'],
        ],
      },
    ],
    ['진료 줄 모양이 틀림', { rows: [[chart(1), '20260901', '', '20260901']], patientDays: [] }],
    ['보고 모양이 틀림', { patientDays: [], report: { ...reportOf(TO), daily: [] } }],
    ['합계 모양이 틀림', { patientDays: [], summary: { ...good().summary, noChart: -1 } }],
  ])('어긋난 데다 %s이면 모양을 먼저 봐서 E-BRIDGE-BAD-REPLY다', (_name, over) => {
    expect(codeOf(() => parseStatsRows(answer(over), REQ))).toBe(BAD_REPLY)
  })

  it('대조를 먼저 본다: 어긋난 답은 noFirst를 넘어도 E-STATS-CHANGED다', () => {
    // 첫 내원일 null인 환자가 하나인데 noFirst는 0이다. 이 답은 두 배열도 어긋난다
    const text = answer({ rows: [[chart(1), '20260901', 'MM042', null]] })
    expect(codeOf(() => parseStatsRows(text, REQ))).toBe(CHANGED)
  })

  it('오류에 자료가 섞이지 않는다', () => {
    let error: unknown
    try {
      parseStatsRows(answer({ patientDays: [] }), REQ)
    } catch (e) {
      error = e
    }
    expect(error).toBeInstanceOf(StatsDataError)
    expect((error as Error).message).toBe(CHANGED)
    expect(String((error as Error).stack)).not.toContain(chart(1))
  })
})

describe('AC-505.2 첫 내원일 null인 환자 수는 두 배열의 환자를 모두 세어 noFirst 이하', () => {
  const answer = (noFirst: number, rows: readonly HelperRow[], patientDays: readonly unknown[]) =>
    JSON.stringify({ ...good(), summary: { ...good().summary, noFirst }, rows, patientDays })
  const nullRow: HelperRow = [chart(1), '20260901', 'MM042', null]
  const nullDay = [chart(1), '20260901', 1, null]

  it('두 배열에 다 나온 환자는 한 명이다', () => {
    expect(() => parseStatsRows(answer(1, [nullRow], [nullDay, [chart(1), '20260902', 1, null]]), REQ)).not.toThrow()
    expect(codeOf(() => parseStatsRows(answer(0, [nullRow], [nullDay]), REQ))).toBe(BAD_REPLY)
  })

  it('patientDays에만 있는 환자도 센다', () => {
    const onlyDay = [chart(2), '20260903', 1, null]
    expect(() => parseStatsRows(answer(1, [], [onlyDay]), REQ)).not.toThrow()
    expect(codeOf(() => parseStatsRows(answer(0, [], [onlyDay]), REQ))).toBe(BAD_REPLY)
    expect(() => parseStatsRows(answer(2, [nullRow], [nullDay, onlyDay]), REQ)).not.toThrow()
    expect(codeOf(() => parseStatsRows(answer(1, [nullRow], [nullDay, onlyDay]), REQ))).toBe(BAD_REPLY)
  })

  it('앞뒤 공백만 다른 환자는 한 명이다', () => {
    const rows: HelperRow[] = [[` ${chart(1)} `, '20260901', 'MM042', null]]
    const patientDays = [
      [chart(1), '20260901', 1, null],
      [` ${chart(1)}`, '20260902', 1, null],
    ]
    expect(() => parseStatsRows(answer(1, rows, patientDays), REQ)).not.toThrow()
    expect(codeOf(() => parseStatsRows(answer(0, rows, patientDays), REQ))).toBe(BAD_REPLY)
  })

  it('줄 없는 환자도 합계에 들므로 합계가 더 커도 받는다', () => {
    expect(() => parseStatsRows(answer(5, [nullRow], [nullDay]), REQ)).not.toThrow()
  })
})

describe('AC-505.2 금액 6칸은 음수도 되고 절댓값 10^14까지, 건수는 0 이상', () => {
  const AMOUNTS = ['totalAmount', 'insurerAmount', 'noncoveredAmount', 'cashAmount', 'cardAmount', 'transferAmount'] as const

  it('음수 금액이 든 벌은 받아들이고 값은 그대로다. 진료 줄과 다른 벌도 그대로다', () => {
    const draft = good()
    AMOUNTS.forEach((field, i) => {
      draft.report.daily[0][field] = -(i + 1) * 1_000
    })
    const data = parseStatsRows(JSON.stringify(draft), REQ)
    expect(AMOUNTS.map((field) => (data.report.daily[0] as unknown as Record<string, number>)[field])).toEqual([
      -1_000, -2_000, -3_000, -4_000, -5_000, -6_000,
    ])
    expect(data.report.daily[0]).toEqual(draft.report.daily[0])
    expect(data.rows).toEqual(good().rows)
    expect(data.report.daily[1]).toEqual(good().report.daily[1])
    expect(data.report.monthly).toEqual(good().report.monthly)
  })

  it.each(AMOUNTS)('%s: 정확히 +10^14와 -10^14는 받는다', (field) => {
    for (const value of [AMOUNT_LIMIT, -AMOUNT_LIMIT]) {
      const data = parseStatsRows(changed(['report', 'monthly', 1, field], value), REQ)
      expect((data.report.monthly[1] as unknown as Record<string, number>)[field]).toBe(value)
    }
  })

  it.each(AMOUNTS)('%s: 10^14를 넘거나 정수가 아니면 거절한다', (field) => {
    for (const value of [AMOUNT_LIMIT + 1, -(AMOUNT_LIMIT + 1), -0.5, '-1', null]) {
      expect(codeOf(() => parseStatsRows(changed(['report', 'daily', 1, field], value), REQ))).toBe(BAD_REPLY)
    }
  })

  it.each(['totalVisits', 'newPatients', 'returnPatients'])('%s: 건수는 음수면 거절한다', (field) => {
    expect(codeOf(() => parseStatsRows(changed(['report', 'daily', 0, field], -1), REQ))).toBe(BAD_REPLY)
  })
})

describe('AC-505.3 toConsumptionRows: 도우미 줄 → ConsumptionRow', () => {
  const twoPatientRows: HelperRow[] = [
    [chart(1), '20260901', 'MM042', '20260901'],
    [chart(1), '20260902', 'B4001', '20260901'],
    [chart(2), '20260902', 'MM042', '20250101'],
    [chart(3), '20260903', 'MM042', null],
  ]
  const twoPatients = () =>
    parseStatsRows(
      JSON.stringify({
        ...good(),
        summary: { visits: 3, patients: 3, newPatients: 1, noChart: 0, duplicate: 0, noFirst: 1 },
        codes: [['MM042', '표층열치료']],
        rows: twoPatientRows,
        patientDays: receptionsOf(twoPatientRows),
      }),
      REQ,
    )

  it('첫 내원일 = 진료일이면 신환, 외래, 동네 없음, 유형 없음, 이름은 codes(없으면 코드), 번호는 PatientIds', () => {
    const ids = createPatientIds()
    const patientOne = ids.idOf(chart(1))
    const patientTwo = ids.idOf(chart(2))
    const patientThree = ids.idOf(chart(3))
    const base = { rxType: '', outpatient: true, region: null }
    expect(toConsumptionRows(twoPatients(), ids)).toEqual([
      { ...base, rxCode: 'MM042', rxName: '표층열치료', date: '2026-09-01', firstVisit: true, patient: patientOne },
      { ...base, rxCode: 'B4001', rxName: 'B4001', date: '2026-09-02', firstVisit: false, patient: patientOne },
      { ...base, rxCode: 'MM042', rxName: '표층열치료', date: '2026-09-02', firstVisit: false, patient: patientTwo },
      { ...base, rxCode: 'MM042', rxName: '표층열치료', date: '2026-09-03', firstVisit: false, patient: patientThree }, // 첫 내원 null = 신환 아님
    ])
  })

  it('처방 이름이 빈 글자면 코드를 이름으로 쓴다', () => {
    const data = parseStatsRows(changed(['codes', 0], ['MM042', '']), REQ)
    expect(toConsumptionRows(data, createPatientIds())[0].rxName).toBe('MM042')
  })

  it('바꾼 줄에 차트번호 글자가 없다', () => {
    expect(JSON.stringify(toConsumptionRows(twoPatients(), createPatientIds()))).not.toContain(chart(1))
  })

  it('toVisitRows: 메모리 번호·YYYY-MM-DD. 첫 내원일 없음은 빈 글자(어떤 날과도 같지 않고 어떤 기간 첫날보다 앞이라 신환이 아니다)', () => {
    const ids = createPatientIds()
    const patientOne = ids.idOf(chart(1))
    const patientThree = (ids.idOf(chart(2)), ids.idOf(chart(3)))
    const rows = toVisitRows(twoPatients(), ids)
    expect(rows[0]).toEqual({ p: patientOne, d: '2026-09-01', c: 'MM042', f: '2026-09-01' })
    expect(rows[3]).toEqual({ p: patientThree, d: '2026-09-03', c: 'MM042', f: '' })
    expect(JSON.stringify(rows)).not.toContain(chart(1))
  })
})

describe('AC-505.3 toPatientDays: 접수 줄 → PatientDay', () => {
  const lines = () =>
    parseStatsRows(
      JSON.stringify({
        ...good(),
        summary: { ...good().summary, noFirst: 1 },
        rows: [[chart(1), '20260901', 'MM042', '20260901']],
        patientDays: [
          [chart(1), '20260901', 2, '20260901'],
          [` ${chart(1)} `, '20260902', 1, '20260901'],
          [chart(2), '20260902', 3, '20250101'],
          [chart(3), '20260903', 1, null],
        ],
      }),
      REQ,
    )

  it('환자는 PatientIds 번호, 날짜는 YYYY-MM-DD, 건수는 그대로, 첫 내원일 = 진료일이면 firstVisit, null이면 아니다', () => {
    const ids = createPatientIds()
    const [one, two, three] = [ids.idOf(chart(1)), ids.idOf(chart(2)), ids.idOf(chart(3))]
    expect(toPatientDays(lines(), ids)).toEqual([
      { patient: one, date: '2026-09-01', receptions: 2, firstVisit: true },
      { patient: one, date: '2026-09-02', receptions: 1, firstVisit: false },
      { patient: two, date: '2026-09-02', receptions: 3, firstVisit: false },
      { patient: three, date: '2026-09-03', receptions: 1, firstVisit: false },
    ])
  })

  it('진료 줄과 같은 ids를 넘기면 같은 환자는 같은 번호다', () => {
    const ids = createPatientIds()
    const data = lines()
    expect(toPatientDays(data, ids)[0].patient).toBe(toConsumptionRows(data, ids)[0].patient)
  })

  it('바꾼 줄에 차트번호 글자가 없다', () => {
    expect(JSON.stringify(toPatientDays(lines(), createPatientIds()))).not.toContain(chart(1))
  })
})

describe('AC-505.4 접수 줄을 넘긴 aggregate의 주·달 totals는 일 칸의 합이다', () => {
  it('한 주·한 달에 여러 번 온 환자는 그 횟수만큼 든다', () => {
    const rows: HelperRow[] = [
      [chart(1), '20260901', 'MM042', '20260901'],
      [chart(1), '20260902', 'MM042', '20260901'],
      [chart(2), '20260902', 'MM042', '20250101'],
    ]
    const data = parseStatsRows(
      JSON.stringify({
        ...good(),
        rows,
        patientDays: [
          [chart(1), '20260901', 1, '20260901'],
          [chart(1), '20260902', 2, '20260901'],
          [chart(2), '20260902', 1, '20250101'],
        ],
      }),
      REQ,
    )
    const ids = createPatientIds()
    const { day, week, month } = aggregate(toConsumptionRows(data, ids), [], toPatientDays(data, ids))
    expect(day.map((bucket) => bucket.totals.patients)).toEqual([1, 3])
    expect(week.map((bucket) => bucket.totals)).toEqual([{ patients: 4, newPatients: 1, returning: 3, unknown: 0 }])
    expect(month.map((bucket) => bucket.totals)).toEqual([{ patients: 4, newPatients: 1, returning: 3, unknown: 0 }])
  })
})

// 동네만 뺀다(도우미 길에는 동네가 없다)
function withoutRegions(aggregates: Aggregates) {
  const strip = (buckets: Aggregates['day']) =>
    buckets.map((bucket) => ({
      ...bucket,
      regions: [],
      rx: bucket.rx.map((x) => ({ ...x, regions: [] })),
    }))
  return { day: strip(aggregates.day), week: strip(aggregates.week), month: strip(aggregates.month) }
}

// 가짜 파일 하나 → 같은 줄을 두 길로.
// 도우미 SQL은 외래만 읽고 신환·재진을 첫 내원일로 정하며 유형 칸을 읽지 않는다. 그래서 두 길에 넣는 줄을 이것으로 맞춘다:
// 입원 줄·초재진 값이 표에 없는 줄은 뺀다. 파일 길의 유형 칸(없어도 되는 칸)은 지운다
function sameLinesBothWays() {
  const read = readGrid(new Uint8Array(readFileSync(join(FAKE_DIR, 'fake-utf8.csv'))))
  if (!read.ok) throw new Error(read.code)
  const headerAt = findHeaderRow(read.value)
  const header = read.value[headerAt]
  const at = (name: string) => {
    const found = header.indexOf(name)
    if (found === -1) throw new Error(name)
    return found
  }
  const textOf = (row: readonly Cell[], name: string) => String(row[at(name)] ?? '').trim()
  const lines = read.value.slice(headerAt + 1).filter((row) => {
    const visit = textOf(row, '초재진구분')
    return isYmd(textOf(row, '처방일자')) && textOf(row, '외래/입원') === '외래' && (visit === '신환' || visit === '재진')
  })

  const withoutType = (row: Cell[]) => row.filter((_, i) => i !== at('유형'))
  const file = parseBitGrid(
    [...read.value.slice(0, headerAt), withoutType(header), ...lines.map(withoutType)],
    createPatientIds(),
  )
  if (!file.ok) throw new Error(file.code)

  const compact = (date: string) => date.replaceAll('-', '')
  // 신환 줄이 남은 환자는 그날이 첫 내원일, 없으면(옛 환자) 기간보다 앞날
  const firsts = new Map<string, string>()
  const codes = new Map<string, string>()
  const seen = new Set<string>()
  const rows: [string, string, string, string][] = []
  for (const row of lines) {
    if (textOf(row, '초재진구분') === '신환') firsts.set(textOf(row, '차트번호'), compact(textOf(row, '처방일자')))
    codes.set(textOf(row, '처방코드'), textOf(row, '처방명칭'))
  }
  for (const row of lines) {
    const [person, day, code] = [textOf(row, '차트번호'), compact(textOf(row, '처방일자')), textOf(row, '처방코드')]
    // SQL처럼 환자·날·코드 한 줄씩(SELECT DISTINCT)
    const key = `${person}|${day}|${code}`
    if (seen.has(key)) continue
    seen.add(key)
    rows.push([person, day, code, firsts.get(person) ?? '20250101'])
  }
  rows.sort((a, b) => (a.join('|') < b.join('|') ? -1 : 1)) // SQL의 ORDER BY처럼 환자 순

  const [from, to] = ['2026-09-01', '2026-10-24']
  const text = JSON.stringify({
    v: 2,
    from,
    to,
    summary: { visits: rows.length, patients: firsts.size, newPatients: firsts.size, noChart: 0, duplicate: 0, noFirst: 0 },
    days: [],
    patientDays: receptionsOf(rows), // 도우미 JSON은 환자·날마다 접수 한 건이고 처방 없는 접수가 없다
    codes: [...codes],
    rows,
    report: reportOf(to),
  })
  return { fileRows: file.value.rows, text, range: { from, to }, lineCount: lines.length }
}

describe('AC-505.3 파일 길과 도우미 길의 결과가 같다(동네 빼고)', () => {
  it('fixtures/fake-bit 가짜 파일 → parseBit → aggregate = 같은 줄의 도우미 JSON → toConsumptionRows·toPatientDays → aggregate(일·주·월)', SLOW, () => {
    const { fileRows, text, range, lineCount } = sameLinesBothWays()
    expect(lineCount).toBeGreaterThan(2000) // 빈 비교로 통과하지 않게
    const fromFile = aggregate(fileRows)
    const data = parseStatsRows(text, range)
    const ids = createPatientIds()
    const fromHelper = aggregate(toConsumptionRows(data, ids), [], toPatientDays(data, ids))

    expect(fromFile.day.length).toBeGreaterThan(30)
    expect(fromFile.month.reduce((sum, bucket) => sum + bucket.totals.newPatients, 0)).toBeGreaterThan(100)
    expect(fromFile.month.reduce((sum, bucket) => sum + bucket.totals.returning, 0)).toBeGreaterThan(100)
    expect(fromFile.month.reduce((sum, bucket) => sum + bucket.revisit.cohort, 0)).toBeGreaterThan(100)
    expect(withoutRegions(fromHelper)).toEqual(withoutRegions(fromFile))
  })
})

// ── v3 답(stats-bit-sections): v2 열쇠 그대로 + visits·people·doctors·doctorDays ──
// 접수 줄 [차트번호|null, 진료일, 접수 시각 HHmm|null, 보험 이름|null, 진료의 코드|null] · 사람 줄 [차트번호, 생년월일|null, 주소 앞부분|null]
// 원장님 줄 [코드, 이름|null] · 날·원장님 금액 [수납일, 진료의 코드, 총진료비]. 이름·주소·금액은 모두 지어낸 값이다

const goodV3 = () => ({
  ...good(),
  v: 3,
  visits: [
    [chart(1), '20260901', '0930', '건강보험', 'D01'],
    [chart(1), '20260902', null, null, null],
    [null, '20260902', '1405', '자동차보험', 'D01'],
  ],
  people: [[chart(1), '19800505', '경기 수원시 영통구 가람동']],
  doctors: [
    ['D01', '김가상'],
    ['D02', null],
  ],
  doctorDays: [
    ['20260901', 'D01', 120_000],
    ['20260902', 'D02', -5_000],
  ],
})

// goodV3()의 한 자리만 바꾼 JSON 글자
function changedV3(path: ReadonlyArray<string | number>, value: unknown): string {
  const draft = goodV3() as unknown
  let at = draft as Record<string | number, unknown>
  for (const key of path.slice(0, -1)) at = at[key] as Record<string | number, unknown>
  const last = path[path.length - 1]
  if (value === DROP) Reflect.deleteProperty(at, last)
  else at[last] = value
  return JSON.stringify(draft)
}

describe('AC-2702.1 v2 답(옛 도우미)은 지금처럼 받는다', () => {
  it('AC-2702.1: v2 답에는 새 자료가 없고 toStatsExtra는 null이다', () => {
    const data = parseStatsRows(JSON.stringify(good()), REQ)
    expect(data.v).toBe(2)
    expect(data.extra).toBeUndefined()
    expect(toStatsExtra(data, createPatientIds())).toBeNull()
  })

  it.each(['visits', 'people', 'doctors', 'doctorDays'] as const)('AC-2702.1: v2 답에 v3 열쇠(%s)가 있으면 모르는 열쇠라 E-BRIDGE-BAD-REPLY다', (key) => {
    expect(codeOf(() => parseStatsRows(JSON.stringify({ ...good(), [key]: goodV3()[key] }), REQ))).toBe(BAD_REPLY)
  })
})

describe('AC-2708.3 v3 답의 v2 열쇠는 v2 답과 같게 읽힌다', () => {
  it('AC-2708.3: v2 열쇠의 값과 진료 줄·접수 줄 바꾸기 결과가 v2 답과 같다', () => {
    const v2 = parseStatsRows(JSON.stringify(good()), REQ)
    const v3 = parseStatsRows(JSON.stringify(goodV3()), REQ)
    const { extra, v, ...rest } = v3
    expect(v).toBe(3)
    expect(extra).toBeDefined()
    expect({ v: 2, ...rest }).toEqual(v2)
    expect(toConsumptionRows(v3, createPatientIds())).toEqual(toConsumptionRows(v2, createPatientIds()))
    expect(toPatientDays(v3, createPatientIds())).toEqual(toPatientDays(v2, createPatientIds()))
    expect(toVisitRows(v3, createPatientIds())).toEqual(toVisitRows(v2, createPatientIds()))
  })
})

describe('AC-2702.2 v3 새 열쇠 넷의 모양', () => {
  it('AC-2702.2: 맞는 v3 답은 받고 toStatsExtra가 메모리 번호·YYYY-MM-DD·접수 시로 바꾼다(차트번호 글자는 남지 않는다)', () => {
    const data = parseStatsRows(JSON.stringify(goodV3()), REQ)
    const ids = createPatientIds()
    const one = ids.idOf(chart(1))
    const extra = toStatsExtra(data, ids)
    if (extra === null) throw new Error('v3 자료가 없어요')
    expect(extra.visits).toEqual([
      { p: one, d: '2026-09-01', h: 9, ins: '건강보험', doc: 'D01' },
      { p: one, d: '2026-09-02', h: null, ins: null, doc: null },
      { p: -1, d: '2026-09-02', h: 14, ins: '자동차보험', doc: 'D01' },
    ])
    expect([...extra.people]).toEqual([[one, { birth: '1980-05-05', area: '경기 수원시 영통구 가람동' }]])
    expect([...extra.doctors]).toEqual([
      ['D01', '김가상'],
      ['D02', null],
    ])
    expect(extra.doctorDays).toEqual([
      { d: '2026-09-01', doc: 'D01', amount: 120_000 },
      { d: '2026-09-02', doc: 'D02', amount: -5_000 },
    ])
    expect(JSON.stringify({ visits: extra.visits, people: [...extra.people] })).not.toContain(chart(1))
  })

  it('AC-2702.2: 차트번호 앞뒤 공백은 같은 환자다(접수 줄·사람 줄·진료 줄이 같은 번호)', () => {
    const draft = goodV3()
    draft.visits[0][0] = ` ${chart(1)} `
    draft.people[0][0] = `${chart(1)} `
    const ids = createPatientIds()
    const data = parseStatsRows(JSON.stringify(draft), REQ)
    const extra = toStatsExtra(data, ids)
    const patient = toVisitRows(data, ids)[0].p
    expect(extra?.visits[0].p).toBe(patient)
    expect([...(extra?.people.keys() ?? [])]).toEqual([patient])
  })

  it.each<[string, ReadonlyArray<string | number>, unknown]>([
    ['접수 시각 0000', ['visits', 0, 2], '0000'],
    ['접수 시각 2359', ['visits', 0, 2], '2359'],
    ['보험 이름 빈 글자', ['visits', 0, 3], ''],
    ['보험 이름 100자', ['visits', 0, 3], '가'.repeat(100)],
    ['원장님 코드 40자', ['doctors', 2], ['D'.repeat(40), null]],
    ['생년월일 없음', ['people', 0, 1], null],
    ['주소 앞부분 없음', ['people', 0, 2], null],
    ['주소 앞부분 80자', ['people', 0, 2], '가'.repeat(80)],
    ['원장님 이름 40자', ['doctors', 0, 1], '가'.repeat(40)],
    ['접수 줄에 없는 환자의 사람 줄', ['people', 1], [chart(2), null, null]],
    ['금액 +10^14', ['doctorDays', 0, 2], AMOUNT_LIMIT],
    ['금액 -10^14', ['doctorDays', 0, 2], -AMOUNT_LIMIT],
    ['금액 0', ['doctorDays', 0, 2], 0],
    ['수납일 기간 끝날', ['doctorDays', 0, 0], '20261101'],
  ])('AC-2702.2: 받는다: %s', (_name, path, value) => {
    expect(() => parseStatsRows(changedV3(path, value), REQ)).not.toThrow()
  })

  it('AC-2702.2: 받는다: 새 열쇠 넷이 모두 빈 배열', () => {
    const text = JSON.stringify({ ...goodV3(), visits: [], people: [], doctors: [], doctorDays: [] })
    expect(toStatsExtra(parseStatsRows(text, REQ), createPatientIds())).toEqual({ visits: [], people: new Map(), doctors: new Map(), doctorDays: [] })
  })

  it('AC-2702.2: 접수 시각의 앞 두 자리가 접수 시다', () => {
    const extra = toStatsExtra(parseStatsRows(changedV3(['visits', 0, 2], '2359'), REQ), createPatientIds())
    expect(extra?.visits[0].h).toBe(23)
  })

  it.each<[string, ReadonlyArray<string | number>, unknown]>([
    ['새 열쇠 doctorDays가 없음', ['doctorDays'], DROP],
    ['새 열쇠 people이 없음', ['people'], DROP],
    ['모르는 열쇠가 더 있음', ['extra'], 1],
    ['접수 줄 목록이 배열이 아님', ['visits'], {}],
    ['접수 줄 목록이 null', ['visits'], null],
    ['접수 줄이 객체', ['visits', 0], { chart: chart(1) }],
    ['접수 줄이 4칸', ['visits', 0], [chart(1), '20260901', '0930', '건강보험']],
    ['접수 줄이 6칸', ['visits', 0], [chart(1), '20260901', '0930', '건강보험', 'D01', '가짜']],
    ['접수 줄 차트번호가 숫자', ['visits', 0, 0], Number(chart(1))],
    ['접수 줄 차트번호가 빔', ['visits', 0, 0], ''],
    ['접수 줄 차트번호가 공백뿐', ['visits', 0, 0], '   '],
    ['접수 줄 차트번호가 사람 줄에 없음', ['visits', 0, 0], chart(2)],
    ['접수 줄 진료일 모양', ['visits', 0, 1], '2026-09-01'],
    ['접수 줄 진료일이 없는 날', ['visits', 0, 1], '20260230'],
    ['접수 줄 진료일이 null', ['visits', 0, 1], null],
    ['접수 줄 진료일이 기간 앞', ['visits', 0, 1], '20260831'],
    ['접수 줄 진료일이 기간 뒤', ['visits', 0, 1], '20261102'],
    ['접수 시각이 세 자리', ['visits', 0, 2], '930'],
    ['접수 시각이 다섯 자리', ['visits', 0, 2], '09300'],
    ['접수 시각이 2400', ['visits', 0, 2], '2400'],
    ['접수 시각이 숫자', ['visits', 0, 2], 930],
    ['접수 시각에 쌍점', ['visits', 0, 2], '09:3'],
    ['접수 시각이 빈 글자', ['visits', 0, 2], ''],
    ['보험 이름이 숫자', ['visits', 0, 3], 1],
    ['보험 이름이 101자', ['visits', 0, 3], '가'.repeat(101)],
    ['접수 줄 진료의 코드가 원장님 줄에 없음', ['visits', 0, 4], 'D09'],
    ['접수 줄 진료의 코드가 빔', ['visits', 0, 4], ''],
    ['접수 줄 진료의 코드가 숫자', ['visits', 0, 4], 1],
    ['사람 줄 목록이 배열이 아님', ['people'], {}],
    ['사람 줄이 2칸', ['people', 0], [chart(1), '19800505']],
    ['사람 줄이 4칸', ['people', 0], [chart(1), '19800505', null, '가짜']],
    ['사람 줄 차트번호가 null', ['people', 0, 0], null],
    ['사람 줄 차트번호가 빔', ['people', 0, 0], ''],
    ['사람 줄 차트번호가 공백뿐', ['people', 0, 0], '  '],
    ['같은 환자 두 줄(앞뒤 공백만 다름)', ['people', 1], [` ${chart(1)}`, null, null]],
    ['생년월일 모양', ['people', 0, 1], '1980-05-05'],
    ['생년월일이 없는 날', ['people', 0, 1], '19800230'],
    ['생년월일이 숫자', ['people', 0, 1], 19800505],
    ['주소 앞부분이 81자', ['people', 0, 2], '가'.repeat(81)],
    ['주소 앞부분이 숫자', ['people', 0, 2], 1],
    ['원장님 줄 목록이 배열이 아님', ['doctors'], {}],
    ['원장님 줄이 1칸', ['doctors', 0], ['D01']],
    ['원장님 줄이 3칸', ['doctors', 0], ['D01', '김가상', '가짜']],
    ['원장님 코드가 빔', ['doctors', 1, 0], ''],
    ['원장님 코드가 41자', ['doctors', 1, 0], 'D'.repeat(41)],
    ['원장님 코드가 숫자', ['doctors', 1, 0], 2],
    ['원장님 이름이 41자', ['doctors', 0, 1], '가'.repeat(41)],
    ['원장님 이름이 숫자', ['doctors', 0, 1], 1],
    ['같은 원장님 코드 두 줄', ['doctors', 1, 0], 'D01'],
    ['금액 줄 목록이 배열이 아님', ['doctorDays'], {}],
    ['금액 줄이 2칸', ['doctorDays', 0], ['20260901', 'D01']],
    ['금액 줄이 4칸', ['doctorDays', 0], ['20260901', 'D01', 1, 2]],
    ['수납일 모양', ['doctorDays', 0, 0], '2026-09-01'],
    ['수납일이 없는 날', ['doctorDays', 0, 0], '20260931'],
    ['수납일이 기간 앞', ['doctorDays', 0, 0], '20260831'],
    ['수납일이 기간 뒤', ['doctorDays', 0, 0], '20261102'],
    ['금액 진료의 코드가 원장님 줄에 없음', ['doctorDays', 0, 1], 'D09'],
    ['금액 진료의 코드가 null', ['doctorDays', 0, 1], null],
    ['금액이 소수', ['doctorDays', 0, 2], 0.5],
    ['금액이 글자', ['doctorDays', 0, 2], '120000'],
    ['금액이 null', ['doctorDays', 0, 2], null],
    ['금액이 10^14를 넘음', ['doctorDays', 0, 2], AMOUNT_LIMIT + 1],
    ['금액이 -10^14 아래', ['doctorDays', 0, 2], -(AMOUNT_LIMIT + 1)],
  ])('AC-2702.2: E-BRIDGE-BAD-REPLY: %s', (_name, path, value) => {
    expect(codeOf(() => parseStatsRows(changedV3(path, value), REQ))).toBe(BAD_REPLY)
  })

  it('AC-2702.2: 새 열쇠 모양이 틀린 데다 두 배열이 어긋나도 모양을 먼저 봐서 E-BRIDGE-BAD-REPLY다', () => {
    const text = JSON.stringify({ ...goodV3(), patientDays: [], doctorDays: [['20260901', 'D09', 1]] })
    expect(codeOf(() => parseStatsRows(text, REQ))).toBe(BAD_REPLY)
  })

  it('AC-2702.2: 새 열쇠가 맞고 두 배열이 어긋나면 지금처럼 E-STATS-CHANGED다', () => {
    expect(codeOf(() => parseStatsRows(JSON.stringify({ ...goodV3(), patientDays: [] }), REQ))).toBe(CHANGED)
  })

  it('AC-2702.2: 접수 줄 수는 700,000까지 받고 하나 넘으면 거절한다', SLOW, () => {
    const line = [chart(1), '20260901', '0930', '건강보험', 'D01']
    const full = toStatsExtra(parseStatsRows(changedV3(['visits'], Array(MAX_STATS_ROWS).fill(line)), REQ), createPatientIds())
    expect(full?.visits).toHaveLength(MAX_STATS_ROWS)
    expect(codeOf(() => parseStatsRows(changedV3(['visits'], Array(MAX_STATS_ROWS + 1).fill(line)), REQ))).toBe(BAD_REPLY)
  })

  it('AC-2702.2: 오류에 자료가 섞이지 않는다', () => {
    let error: unknown
    try {
      parseStatsRows(changedV3(['visits', 0, 0], chart(7)), REQ)
    } catch (e) {
      error = e
    }
    expect(error).toBeInstanceOf(StatsDataError)
    expect((error as Error).message).toBe(BAD_REPLY)
    expect(String((error as Error).stack)).not.toContain(chart(7))
  })
})

describe('AC-2702.2 toFirstVisits: 접수 줄의 첫 내원일 표', () => {
  it('AC-2702.2: 환자 → 첫 내원일(YYYY-MM-DD)이고 첫 내원을 못 찾은 환자는 없다', () => {
    const data = parseStatsRows(
      JSON.stringify({
        ...goodV3(),
        summary: { ...good().summary, noFirst: 1 },
        patientDays: [...good().patientDays, [chart(3), '20260903', 1, null]],
      }),
      REQ,
    )
    const ids = createPatientIds()
    const one = ids.idOf(chart(1))
    expect([...toFirstVisits(data, ids)]).toEqual([[one, '2026-09-01']])
  })
})

// ── v4 답(first90): v3 열쇠 그대로 + 접수 줄 다섯째 칸(그 환자·날의 90일초진 접수 수) ──
// 1번 환자: 9/1 첫 내원(90일초진 0건), 9/2 다시 옴(그 접수 1건이 90일초진). 숫자는 모두 지어낸 값이다

const goodV4 = () => ({
  ...goodV3(),
  v: 4,
  patientDays: [
    [chart(1), '20260901', 1, '20260901', 0],
    [chart(1), '20260902', 1, '20260901', 1],
  ],
})

// goodV4()의 한 자리만 바꾼 JSON 글자
function changedV4(path: ReadonlyArray<string | number>, value: unknown): string {
  const draft = goodV4() as unknown
  let at = draft as Record<string | number, unknown>
  for (const key of path.slice(0, -1)) at = at[key] as Record<string | number, unknown>
  const last = path[path.length - 1]
  if (value === DROP) Reflect.deleteProperty(at, last)
  else at[last] = value
  return JSON.stringify(draft)
}

describe('AC-4402.1 parseStatsRows: v2·v3 접수 줄은 네 칸, v4는 다섯 칸', () => {
  it('AC-4402.1: 맞는 v4 답(v3 열쇠 그대로, 접수 줄 다섯 칸)을 받는다', () => {
    const data = parseStatsRows(JSON.stringify(goodV4()), REQ)
    expect(data.v).toBe(4)
    expect(data.patientDays).toEqual(goodV4().patientDays)
    expect(data.extra).toBeDefined()
  })

  it('AC-4402.1: v2·v3 답의 네 칸 접수 줄은 지금처럼 받는다', () => {
    expect(parseStatsRows(JSON.stringify(good()), REQ).patientDays).toEqual(good().patientDays)
    expect(parseStatsRows(JSON.stringify(goodV3()), REQ).patientDays).toEqual(goodV3().patientDays)
  })

  it.each<[string, ReadonlyArray<string | number>, unknown]>([
    ['다섯째 칸 0', ['patientDays', 1, 4], 0],
    ['다섯째 칸 = 접수 수', ['patientDays', 1], [chart(1), '20260902', 2, '20260901', 2]],
    ['첫 내원일 줄의 다섯째 칸(웹이 신환 쪽으로 센다)', ['patientDays', 0, 4], 1],
  ])('AC-4402.1: 받는다: %s', (_name, path, value) => {
    expect(() => parseStatsRows(changedV4(path, value), REQ)).not.toThrow()
  })

  it.each<[string, ReadonlyArray<string | number>, unknown]>([
    ['v4인데 접수 줄이 네 칸', ['patientDays', 1], [chart(1), '20260902', 1, '20260901']],
    ['v4인데 접수 줄이 여섯 칸', ['patientDays', 1], [chart(1), '20260902', 1, '20260901', 0, 0]],
    ['다섯째 칸이 음수', ['patientDays', 1, 4], -1],
    ['다섯째 칸이 소수', ['patientDays', 1, 4], 0.5],
    ['다섯째 칸이 글자', ['patientDays', 1, 4], '1'],
    ['다섯째 칸이 null', ['patientDays', 1, 4], null],
    ['다섯째 칸이 접수 수보다 큼', ['patientDays', 1, 4], 2],
    ['v4인데 v3 새 열쇠가 없음', ['visits'], DROP],
  ])('AC-4402.1: E-BRIDGE-BAD-REPLY: %s', (_name, path, value) => {
    expect(codeOf(() => parseStatsRows(changedV4(path, value), REQ))).toBe(BAD_REPLY)
  })

  it('AC-4402.1: v3 답에 다섯 칸 접수 줄이 있으면 거절한다', () => {
    expect(codeOf(() => parseStatsRows(changedV3(['patientDays'], goodV4().patientDays), REQ))).toBe(BAD_REPLY)
  })

  it('AC-4402.1: v2 답에 다섯 칸 접수 줄이 있으면 거절한다', () => {
    expect(codeOf(() => parseStatsRows(changed(['patientDays'], goodV4().patientDays), REQ))).toBe(BAD_REPLY)
  })

  it('AC-4402.1·AC-6202.5: 판이 5인데 접수 줄이 다섯 칸이면 거절한다(v5는 여섯 칸)', () => {
    expect(codeOf(() => parseStatsRows(changedV4(['v'], 5), REQ))).toBe(BAD_REPLY)
  })

  it('AC-4402.1: v4 답의 진료 줄·세 칸·첫 내원일은 v3 답과 같게 읽힌다', () => {
    const v3 = parseStatsRows(JSON.stringify(goodV3()), REQ)
    const v4 = parseStatsRows(JSON.stringify(goodV4()), REQ)
    expect(toConsumptionRows(v4, createPatientIds())).toEqual(toConsumptionRows(v3, createPatientIds()))
    expect(toVisitRows(v4, createPatientIds())).toEqual(toVisitRows(v3, createPatientIds()))
    expect(toStatsExtra(v4, createPatientIds())).toEqual(toStatsExtra(v3, createPatientIds()))
    expect(toFirstVisits(v4, createPatientIds())).toEqual(toFirstVisits(v3, createPatientIds()))
  })

  it('AC-4402.1: toPatientDays — v4 줄에만 first90을 싣고, v2·v3 줄에는 열쇠가 없다', () => {
    const ids = createPatientIds()
    const one = ids.idOf(chart(1))
    expect(toPatientDays(parseStatsRows(JSON.stringify(goodV4()), REQ), ids)).toEqual([
      { patient: one, date: '2026-09-01', receptions: 1, firstVisit: true, first90: 0 },
      { patient: one, date: '2026-09-02', receptions: 1, firstVisit: false, first90: 1 },
    ])
    for (const reply of [good(), goodV3()]) {
      const lines = toPatientDays(parseStatsRows(JSON.stringify(reply), REQ), createPatientIds())
      expect(lines).toHaveLength(2)
      for (const line of lines) expect(Object.keys(line).sort()).toEqual(['date', 'firstVisit', 'patient', 'receptions'])
    }
  })

  it('AC-4402.1: 오류에 자료가 섞이지 않는다', () => {
    let error: unknown
    try {
      parseStatsRows(changedV4(['patientDays', 1, 4], chart(7)), REQ)
    } catch (e) {
      error = e
    }
    expect(error).toBeInstanceOf(StatsDataError)
    expect((error as Error).message).toBe(BAD_REPLY)
    expect(String((error as Error).stack)).not.toContain(chart(7))
  })
})

describe('AC-4402.2 v4 답 → aggregate: 첫 내원일이 아닌 줄의 90일초진만 first90', () => {
  it('AC-4402.2: 9/1은 첫 내원(first90 0), 9/2는 90일초진 1건이라 재진 0', () => {
    const data = parseStatsRows(JSON.stringify(goodV4()), REQ)
    const ids = createPatientIds()
    const { day, month } = aggregate(toConsumptionRows(data, ids), [], toPatientDays(data, ids))
    expect(day.map((bucket) => bucket.totals)).toEqual([
      { patients: 1, newPatients: 1, first90: 0, returning: 0, unknown: 0 },
      { patients: 1, newPatients: 0, first90: 1, returning: 0, unknown: 0 },
    ])
    expect(month.map((bucket) => bucket.totals)).toEqual([{ patients: 2, newPatients: 1, first90: 1, returning: 0, unknown: 0 }])
  })
})

// ── v5 답(new-mark): v4 열쇠·접수 줄 그대로 + 접수 줄 여섯째 칸(그 환자·날 센 접수 가운데 비트 내원 구분 '1' 신환 표시 수) ──
// 신환 날 = 여섯째 칸이 1 이상인 환자·날이다(첫 내원일 칸과 상관없다). 숫자는 모두 지어낸 값이다.
// goodV5()는 신환 표시가 첫 내원일(9/1)과 같은 날이라 v4 답(goodV4)과 같게 읽혀야 한다

const goodV5 = () => ({
  ...goodV3(),
  v: 5,
  patientDays: [
    [chart(1), '20260901', 1, '20260901', 0, 1],
    [chart(1), '20260902', 1, '20260901', 1, 0],
  ],
})

// goodV5()의 한 자리만 바꾼 JSON 글자
function changedV5(path: ReadonlyArray<string | number>, value: unknown): string {
  const draft = goodV5() as unknown
  let at = draft as Record<string | number, unknown>
  for (const key of path.slice(0, -1)) at = at[key] as Record<string | number, unknown>
  const last = path[path.length - 1]
  if (value === DROP) Reflect.deleteProperty(at, last)
  else at[last] = value
  return JSON.stringify(draft)
}

describe('AC-6202.5 parseStatsRows: v5 접수 줄은 여섯 칸', () => {
  it('AC-6202.5: 맞는 v5 답(v3 열쇠 그대로, 접수 줄 여섯 칸)을 받는다', () => {
    const data = parseStatsRows(JSON.stringify(goodV5()), REQ)
    expect(data.v).toBe(5)
    expect(data.patientDays).toEqual(goodV5().patientDays)
    expect(data.extra).toBeDefined()
  })

  it.each<[string, ReadonlyArray<string | number>, unknown]>([
    ['여섯째 칸 0', ['patientDays', 0, 5], 0],
    ['여섯째 칸 = 접수 수', ['patientDays', 1], [chart(1), '20260902', 2, '20260901', 0, 2]],
    ['첫 내원일이 아닌 날의 신환 표시', ['patientDays', 1, 5], 1],
    ['처방 없는 접수뿐인 환자의 신환 표시', ['patientDays', 2], [chart(2), '20260903', 1, '20260903', 0, 1]],
  ])('AC-6202.5: 받는다: %s', (_name, path, value) => {
    expect(() => parseStatsRows(changedV5(path, value), REQ)).not.toThrow()
  })

  it.each<[string, ReadonlyArray<string | number>, unknown]>([
    ['v5인데 접수 줄이 다섯 칸', ['patientDays', 1], [chart(1), '20260902', 1, '20260901', 1]],
    ['v5인데 접수 줄이 네 칸', ['patientDays', 1], [chart(1), '20260902', 1, '20260901']],
    ['v5인데 접수 줄이 일곱 칸', ['patientDays', 1], [chart(1), '20260902', 1, '20260901', 1, 0, 0]],
    ['여섯째 칸이 음수', ['patientDays', 1, 5], -1],
    ['여섯째 칸이 소수', ['patientDays', 1, 5], 0.5],
    ['여섯째 칸이 글자', ['patientDays', 1, 5], '1'],
    ['여섯째 칸이 null', ['patientDays', 1, 5], null],
    ['여섯째 칸이 참거짓', ['patientDays', 1, 5], true],
    ['여섯째 칸이 접수 수보다 큼', ['patientDays', 1, 5], 2],
    ['다섯째 칸이 접수 수보다 큼', ['patientDays', 1, 4], 2],
    ['v5인데 v3 새 열쇠가 없음', ['visits'], DROP],
    ['모르는 열쇠가 더 있음', ['extra'], 1],
  ])('AC-6202.5: E-BRIDGE-BAD-REPLY: %s', (_name, path, value) => {
    expect(codeOf(() => parseStatsRows(changedV5(path, value), REQ))).toBe(BAD_REPLY)
  })

  it('AC-6202.5: v2·v3·v4 답에 여섯 칸 접수 줄이 있으면 거절한다', () => {
    const six = goodV5().patientDays
    expect(codeOf(() => parseStatsRows(changed(['patientDays'], six), REQ))).toBe(BAD_REPLY)
    expect(codeOf(() => parseStatsRows(changedV3(['patientDays'], six), REQ))).toBe(BAD_REPLY)
    expect(codeOf(() => parseStatsRows(changedV4(['patientDays'], six), REQ))).toBe(BAD_REPLY)
  })

  it('AC-6202.5: 판이 6이면 거절한다', () => {
    expect(codeOf(() => parseStatsRows(changedV5(['v'], 6), REQ))).toBe(BAD_REPLY)
  })

  it('AC-6202.5: 모양이 맞고 두 배열이 어긋나면 지금처럼 E-STATS-CHANGED다', () => {
    expect(codeOf(() => parseStatsRows(JSON.stringify({ ...goodV5(), patientDays: [] }), REQ))).toBe(CHANGED)
  })

  it('AC-6202.5: 오류에 자료가 섞이지 않는다', () => {
    let error: unknown
    try {
      parseStatsRows(changedV5(['patientDays', 1, 5], chart(7)), REQ)
    } catch (e) {
      error = e
    }
    expect(error).toBeInstanceOf(StatsDataError)
    expect((error as Error).message).toBe(BAD_REPLY)
    expect(String((error as Error).stack)).not.toContain(chart(7))
  })
})

// 네 환자(모두 지어낸 값):
// 1번 — 9/1이 첫 내원일인데 신환 표시가 없고, 9/2(첫 내원일 아님)에 신환 표시 1건
// 2번 — 옛 환자(첫 내원 2025년)인데 9/2·9/3 두 날 다 신환 표시. 9/2에는 90일초진 접수도 1건 있다(신환 우선). 9/3 접수 줄 차트번호에는 앞뒤 공백
// 3번 — 첫 내원을 못 찾았고 신환 표시 없음
// 4번 — 처방 없는 접수뿐. 9/3이 첫 내원일인데 신환 표시 없이 90일초진 1건
const MARKED_ROWS: HelperRow[] = [
  [chart(1), '20260901', 'MM042', '20260901'],
  [chart(1), '20260902', 'MM042', '20260901'],
  [chart(2), '20260902', 'MM042', '20250101'],
  [chart(2), '20260903', 'B4001', '20250101'],
  [chart(3), '20260903', 'MM042', null],
]
const MARKED_DAYS = [
  [chart(1), '20260901', 1, '20260901', 0, 0],
  [chart(1), '20260902', 1, '20260901', 0, 1],
  [chart(2), '20260902', 2, '20250101', 1, 1],
  [` ${chart(2)} `, '20260903', 1, '20250101', 0, 1],
  [chart(3), '20260903', 1, null, 0, 0],
  [chart(4), '20260903', 2, '20260903', 1, 0],
]
const markedReply = (v: 4 | 5) => ({
  ...goodV3(),
  v,
  summary: { ...good().summary, noFirst: 1 },
  codes: [
    ['MM042', '표층열치료'],
    ['B4001', '일반혈액검사'],
  ],
  rows: MARKED_ROWS,
  patientDays: v === 5 ? MARKED_DAYS : MARKED_DAYS.map((line) => line.slice(0, 5)),
})
const marked = (v: 4 | 5 = 5) => parseStatsRows(JSON.stringify(markedReply(v)), REQ)

// 네 환자의 메모리 번호를 1~4번 차례로 먼저 정해 둔다
function fourIds() {
  const ids = createPatientIds()
  const [one, two, three, four] = [1, 2, 3, 4].map((n) => ids.idOf(chart(n)))
  return { ids, one, two, three, four }
}

describe('AC-6202.1·AC-6202.2·AC-6202.3·AC-6202.4 v5 답이면 신환 = 신환 날(첫 내원일과 상관없다)', () => {
  it('AC-6202.1: toPatientDays — v5면 firstVisit = 여섯째 칸이 1 이상, first90은 다섯째 칸 그대로(newMark 열쇠는 싣지 않는다)', () => {
    const { ids, one, two, three, four } = fourIds()
    expect(toPatientDays(marked(), ids)).toEqual([
      { patient: one, date: '2026-09-01', receptions: 1, firstVisit: false, first90: 0 },
      { patient: one, date: '2026-09-02', receptions: 1, firstVisit: true, first90: 0 },
      { patient: two, date: '2026-09-02', receptions: 2, firstVisit: true, first90: 1 },
      { patient: two, date: '2026-09-03', receptions: 1, firstVisit: true, first90: 0 },
      { patient: three, date: '2026-09-03', receptions: 1, firstVisit: false, first90: 0 },
      { patient: four, date: '2026-09-03', receptions: 2, firstVisit: false, first90: 1 },
    ])
  })

  it('AC-6202.1: aggregate 일 칸 — 신환 = 표시 줄 수, 90일초진 = 표시 없는 줄의 다섯째 칸 합, 재진 = 접수 − 신환 − 90일초진', () => {
    const data = marked()
    const ids = createPatientIds()
    const { day, month } = aggregate(toConsumptionRows(data, ids), [], toPatientDays(data, ids))
    expect(day.map((bucket) => [bucket.key, bucket.totals])).toEqual([
      ['2026-09-01', { patients: 1, newPatients: 0, first90: 0, returning: 1, unknown: 0 }],
      ['2026-09-02', { patients: 3, newPatients: 2, first90: 0, returning: 1, unknown: 0 }], // 2번의 90일초진 접수는 신환 쪽
      ['2026-09-03', { patients: 4, newPatients: 1, first90: 1, returning: 2, unknown: 0 }],
    ])
    expect(month.map((bucket) => bucket.totals)).toEqual([{ patients: 8, newPatients: 3, first90: 1, returning: 4, unknown: 0 }])
  })

  it('AC-6202.2: toConsumptionRows — 그 환자·날이 신환 날이면 신환, 아니면 재진(차트번호 앞뒤 공백은 같은 환자)', () => {
    const { ids } = fourIds()
    expect(toConsumptionRows(marked(), ids).map((row) => [row.date, row.rxCode, row.firstVisit])).toEqual([
      ['2026-09-01', 'MM042', false],
      ['2026-09-02', 'MM042', true],
      ['2026-09-02', 'MM042', true],
      ['2026-09-03', 'B4001', true],
      ['2026-09-03', 'MM042', false],
    ])
  })

  it('AC-6202.2·AC-6202.4: toVisitRows — 신환 날이면 f = 그날, 아니면 빈 글자(rxVisitSplit은 f = d만 신환으로 본다)', () => {
    const { ids, one, two, three } = fourIds()
    const rows = toVisitRows(marked(), ids)
    expect(rows).toEqual([
      { p: one, d: '2026-09-01', c: 'MM042', f: '' },
      { p: one, d: '2026-09-02', c: 'MM042', f: '2026-09-02' },
      { p: two, d: '2026-09-02', c: 'MM042', f: '2026-09-02' },
      { p: two, d: '2026-09-03', c: 'B4001', f: '2026-09-03' },
      { p: three, d: '2026-09-03', c: 'MM042', f: '' },
    ])
    expect(JSON.stringify(rows)).not.toContain(chart(1))
  })

  it('AC-6202.3: toFirstVisits — 환자 → 불러온 기간 안 가장 이른 신환 날, 신환 날이 없는 환자는 표에 없다', () => {
    const { ids, one, two } = fourIds()
    expect([...toFirstVisits(marked(), ids)]).toEqual([
      [one, '2026-09-02'],
      [two, '2026-09-02'],
    ])
  })

  it('AC-6202.3: toFirstVisits — 접수 줄 차례가 늦은 날부터여도 가장 이른 신환 날이다', () => {
    const reply = { ...markedReply(5), patientDays: [...MARKED_DAYS].reverse() }
    const { ids, one, two } = fourIds()
    expect(new Map(toFirstVisits(parseStatsRows(JSON.stringify(reply), REQ), ids))).toEqual(
      new Map([
        [one, '2026-09-02'],
        [two, '2026-09-02'],
      ]),
    )
  })

  it('AC-6202.1·AC-6202.2: 신환 표시가 첫 내원일과 같은 날뿐이면 v4 답과 같게 읽힌다', () => {
    const v4 = parseStatsRows(JSON.stringify(goodV4()), REQ)
    const v5 = parseStatsRows(JSON.stringify(goodV5()), REQ)
    expect(toPatientDays(v5, createPatientIds())).toEqual(toPatientDays(v4, createPatientIds()))
    expect(toConsumptionRows(v5, createPatientIds())).toEqual(toConsumptionRows(v4, createPatientIds()))
    // 진료 줄의 f는 v5에서 신환 날이 아니면 ''라 글자는 다르고, rxVisitSplit이 보는 'f = d'(신환 줄)만 같다
    const newRows = (rows: ReturnType<typeof toVisitRows>) => rows.map(({ p, d, c, f }) => ({ p, d, c, isNew: f === d }))
    expect(newRows(toVisitRows(v5, createPatientIds()))).toEqual(newRows(toVisitRows(v4, createPatientIds())))
    expect(toFirstVisits(v5, createPatientIds())).toEqual(toFirstVisits(v4, createPatientIds()))
    expect(toStatsExtra(v5, createPatientIds())).toEqual(toStatsExtra(v4, createPatientIds()))
  })
})

describe('AC-6202.6 v2·v3·v4 답(옛 도우미)은 지금처럼 첫 내원일 = 그날이 신환', () => {
  it('AC-6202.6: 같은 접수의 v4 답(여섯째 칸 없음)은 첫 내원일로 신환·첫 내원일 표를 정한다', () => {
    const { ids, one, two, three, four } = fourIds()
    const data = marked(4)
    expect(toPatientDays(data, ids).map((line) => [line.patient, line.date, line.firstVisit])).toEqual([
      [one, '2026-09-01', true],
      [one, '2026-09-02', false],
      [two, '2026-09-02', false],
      [two, '2026-09-03', false],
      [three, '2026-09-03', false],
      [four, '2026-09-03', true],
    ])
    expect(toConsumptionRows(data, ids).map((row) => row.firstVisit)).toEqual([true, false, false, false, false])
    expect(toVisitRows(data, ids).map((row) => row.f)).toEqual(['2026-09-01', '2026-09-01', '2025-01-01', '2025-01-01', ''])
    expect(new Map(toFirstVisits(data, ids))).toEqual(
      new Map([
        [one, '2026-09-01'],
        [two, '2025-01-01'],
        [four, '2026-09-03'],
      ]),
    )
  })
})

// ── 도우미 0.11.0의 v5 답(stats-insights AC-6106.1): goodV5() + 맨 끝 열쇠 pays[[차트번호, 수납일, 총진료비]] ──
// 환자·날마다 진료비 총액(원 단위 정수, 환불이 더 큰 날은 음수). 0원 줄은 도우미가 보내지 않는다. 금액은 모두 지어낸 값이다.
// 1번은 9/1·9/2 금액, 8번은 접수 줄·사람 줄에 없는 환자(미수입금만 낸 날 같은 것)다
const PAYS = [
  [chart(1), '20260901', 35_000],
  [chart(1), '20260902', -2_000],
  [chart(8), '20261101', 12_345],
]
const goodPays = () => ({ ...goodV5(), pays: PAYS.map((line) => [...line]) }) // 줄마다 새 배열(changedPays가 고쳐도 PAYS는 그대로)

// goodPays()의 한 자리만 바꾼 JSON 글자
function changedPays(path: ReadonlyArray<string | number>, value: unknown): string {
  const draft = goodPays() as unknown
  let at = draft as Record<string | number, unknown>
  for (const key of path.slice(0, -1)) at = at[key] as Record<string | number, unknown>
  const last = path[path.length - 1]
  if (value === DROP) Reflect.deleteProperty(at, last)
  else at[last] = value
  return JSON.stringify(draft)
}

describe('AC-6106.2 parseStatsRows: v3·v4·v5 답을 모두 받고 v5의 pays(환자·날 금액)만 메모리에 둔다', () => {
  it('AC-6106.2: pays가 있는 v5 답을 받고, pays 말고는 pays 없는 v5 답과 같게 읽힌다', () => {
    const data = parseStatsRows(JSON.stringify(goodPays()), REQ)
    expect(data.v).toBe(5)
    expect(data.extra?.pays).toEqual(PAYS)
    const without = parseStatsRows(JSON.stringify(goodV5()), REQ)
    const { extra, ...rest } = data
    const { extra: plainExtra, ...plainRest } = without
    expect(rest).toEqual(plainRest)
    const { pays, ...sameExtra } = extra!
    expect(pays).toBeDefined()
    expect(sameExtra).toEqual(plainExtra)
    expect(toStatsExtra(data, createPatientIds())).toEqual(toStatsExtra(without, createPatientIds()))
  })

  it('AC-6106.2: pays 없는 v5 답(도우미 0.11.0 전)과 v3·v4 답은 지금처럼 받고 금액 줄이 없다(toPatientPays = null)', () => {
    for (const reply of [goodV5(), goodV4(), goodV3()]) {
      const data = parseStatsRows(JSON.stringify(reply), REQ)
      expect(data.extra?.pays).toBeUndefined()
      expect(toPatientPays(data, createPatientIds())).toBeNull()
    }
    expect(toPatientPays(parseStatsRows(JSON.stringify(good()), REQ), createPatientIds())).toBeNull()
  })

  it('AC-6106.2: toPatientPays — 진료 줄·접수 줄과 같은 메모리 번호(차트번호 앞뒤 공백은 같은 환자)·YYYY-MM-DD·금액 그대로, 차트번호 글자는 남지 않는다', () => {
    const draft = goodPays()
    draft.pays = [[` ${chart(1)} `, '20260901', 35_000], ...PAYS.slice(1)]
    const data = parseStatsRows(JSON.stringify(draft), REQ)
    const ids = createPatientIds()
    const patient = toPatientDays(data, ids)[0]!.patient
    const pays = toPatientPays(data, ids)
    expect(pays).toEqual([
      { p: patient, d: '2026-09-01', amount: 35_000 },
      { p: patient, d: '2026-09-02', amount: -2_000 },
      { p: ids.idOf(chart(8)), d: '2026-11-01', amount: 12_345 },
    ])
    expect(JSON.stringify(pays)).not.toContain(chart(1))
    expect(JSON.stringify(pays)).not.toContain(chart(8))
  })

  it.each<[string, ReadonlyArray<string | number>, unknown]>([
    ['금액 줄 없음', ['pays'], []],
    ['환불이 더 큰 날(음수)', ['pays', 0, 2], -35_000],
    ['금액 0', ['pays', 0, 2], 0],
    ['금액 10^14', ['pays', 0, 2], AMOUNT_LIMIT],
    ['금액 −10^14', ['pays', 0, 2], -AMOUNT_LIMIT],
    ['기간 첫날·끝날', ['pays'], [[chart(1), '20260901', 1], [chart(1), '20261101', 1]]],
    ['접수 줄·사람 줄에 없는 차트번호', ['pays', 0, 0], chart(9)],
  ])('AC-6106.2: 받는다: %s', (_name, path, value) => {
    expect(() => parseStatsRows(changedPays(path, value), REQ)).not.toThrow()
  })

  it.each<[string, ReadonlyArray<string | number>, unknown]>([
    ['pays가 배열이 아님', ['pays'], { a: 1 }],
    ['pays가 null', ['pays'], null],
    ['줄이 배열이 아님', ['pays', 0], 'x'],
    ['줄이 두 칸', ['pays', 0], [chart(1), '20260901']],
    ['줄이 네 칸', ['pays', 0], [chart(1), '20260901', 1, 0]],
    ['차트번호가 숫자', ['pays', 0, 0], 900001],
    ['차트번호가 null', ['pays', 0, 0], null],
    ['차트번호가 빈 글자', ['pays', 0, 0], '  '],
    ['수납일 모양이 틀림', ['pays', 0, 1], '2026-09-01'],
    ['없는 날짜', ['pays', 0, 1], '20260231'],
    ['수납일이 기간 앞', ['pays', 0, 1], '20260831'],
    ['수납일이 기간 뒤', ['pays', 0, 1], '20261102'],
    ['금액이 소수', ['pays', 0, 2], 0.5],
    ['금액이 글자', ['pays', 0, 2], '35000'],
    ['금액이 null', ['pays', 0, 2], null],
    ['금액이 10^14를 넘음', ['pays', 0, 2], AMOUNT_LIMIT + 1],
    ['금액이 −10^14 아래', ['pays', 0, 2], -(AMOUNT_LIMIT + 1)],
  ])('AC-6106.2: E-BRIDGE-BAD-REPLY: %s', (_name, path, value) => {
    expect(codeOf(() => parseStatsRows(changedPays(path, value), REQ))).toBe(BAD_REPLY)
  })

  it('AC-6106.2: pays는 v5 답에만 있다 — v2·v3·v4 답에 pays가 있으면 모르는 열쇠라 거절한다', () => {
    expect(codeOf(() => parseStatsRows(JSON.stringify({ ...good(), pays: PAYS }), REQ))).toBe(BAD_REPLY)
    expect(codeOf(() => parseStatsRows(JSON.stringify({ ...goodV3(), pays: PAYS }), REQ))).toBe(BAD_REPLY)
    expect(codeOf(() => parseStatsRows(JSON.stringify({ ...goodV4(), pays: PAYS }), REQ))).toBe(BAD_REPLY)
  })

  it('AC-6106.2: pays 모양이 틀린 데다 두 배열이 어긋나도 모양을 먼저 봐서 E-BRIDGE-BAD-REPLY, 모양이 맞고 어긋나면 E-STATS-CHANGED다', () => {
    expect(codeOf(() => parseStatsRows(JSON.stringify({ ...goodPays(), patientDays: [], pays: [[chart(1), '20260901', 0.5]] }), REQ))).toBe(BAD_REPLY)
    expect(codeOf(() => parseStatsRows(JSON.stringify({ ...goodPays(), patientDays: [] }), REQ))).toBe(CHANGED)
  })

  it('AC-6106.2: 금액 줄 수는 다른 줄과 같이 700,000까지 받고 하나 넘으면 거절한다', SLOW, () => {
    const line = [chart(1), '20260901', 1_000]
    const full = parseStatsRows(changedPays(['pays'], Array(MAX_STATS_ROWS).fill(line)), REQ)
    expect(toPatientPays(full, createPatientIds())).toHaveLength(MAX_STATS_ROWS)
    expect(codeOf(() => parseStatsRows(changedPays(['pays'], Array(MAX_STATS_ROWS + 1).fill(line)), REQ))).toBe(BAD_REPLY)
  })

  it('AC-6106.2: 오류에 자료가 섞이지 않는다', () => {
    let error: unknown
    try {
      parseStatsRows(changedPays(['pays', 0, 2], `${chart(7)}원`), REQ)
    } catch (e) {
      error = e
    }
    expect(error).toBeInstanceOf(StatsDataError)
    expect((error as Error).message).toBe(BAD_REPLY)
    expect(String((error as Error).stack)).not.toContain(chart(7))
  })
})

// ── 도우미 0.17.0의 v6 답(room-rx AC-9903.1): v5 열쇠 + pays + 맨 끝 doses[[차트번호, 진료일, 처방 코드, 양]] ──
// 양 = 그 환자·날·코드의 Σ 투여량 × 일수(소수 셋째 자리). (차트번호, 진료일)은 진료 줄(rows)에 있어야 한다. 코드·양은 모두 지어낸 값이다
const DOSES = [
  [chart(1), '20260901', 'MM042', 2.5],
  [chart(1), '20260902', 'MM042', 1],
]
const goodV6 = () => ({ ...goodPays(), v: 6, doses: DOSES.map((line) => [...line]) }) // 줄마다 새 배열(changedV6가 고쳐도 DOSES는 그대로)

// goodV6()의 한 자리만 바꾼 JSON 글자
function changedV6(path: ReadonlyArray<string | number>, value: unknown): string {
  const draft = goodV6() as unknown
  let at = draft as Record<string | number, unknown>
  for (const key of path.slice(0, -1)) at = at[key] as Record<string | number, unknown>
  const last = path[path.length - 1]
  if (value === DROP) Reflect.deleteProperty(at, last)
  else at[last] = value
  return JSON.stringify(draft)
}

describe('AC-9903.1 parseStatsRows: v6 답(v5 열쇠 + pays + doses)을 받고 양 줄은 환자 번호로 둔다', () => {
  it('AC-9903.1: 맞는 v6 답을 받고, doses 말고는 pays가 있는 v5 답과 같게 읽힌다', () => {
    const data = parseStatsRows(JSON.stringify(goodV6()), REQ)
    expect(data.v).toBe(6)
    expect(data.extra?.doses).toEqual(DOSES)
    const v5 = parseStatsRows(JSON.stringify(goodPays()), REQ)
    const { v, extra, ...rest } = data
    const { v: v5v, extra: v5Extra, ...v5Rest } = v5
    expect([v, v5v]).toEqual([6, 5])
    expect(rest).toEqual(v5Rest)
    const { doses, ...sameExtra } = extra!
    expect(doses).toBeDefined()
    expect(sameExtra).toEqual(v5Extra)
    expect(toStatsExtra(data, createPatientIds())).toEqual(toStatsExtra(v5, createPatientIds()))
    expect(toPatientPays(data, createPatientIds())).toEqual(toPatientPays(v5, createPatientIds()))
  })

  it('AC-9903.1: v6 답의 신환은 v5처럼 신환 표시 날이다(진료 줄·접수 줄·첫 내원일 표가 v5 답과 같다)', () => {
    const v5Reply = { ...markedReply(5), pays: [] }
    const v6Reply = { ...v5Reply, v: 6, doses: [[chart(2), '20260902', 'MM042', 3]] }
    const v5 = parseStatsRows(JSON.stringify(v5Reply), REQ)
    const v6 = parseStatsRows(JSON.stringify(v6Reply), REQ)
    expect(v6.v).toBe(6)
    expect(toConsumptionRows(v6, fourIds().ids)).toEqual(toConsumptionRows(v5, fourIds().ids))
    expect(toPatientDays(v6, fourIds().ids)).toEqual(toPatientDays(v5, fourIds().ids))
    expect(toVisitRows(v6, fourIds().ids)).toEqual(toVisitRows(v5, fourIds().ids))
    expect([...toFirstVisits(v6, fourIds().ids)]).toEqual([...toFirstVisits(v5, fourIds().ids)])
  })

  it('AC-9903.1: toDoseLines — 진료 줄·접수 줄과 같은 환자 번호(차트번호 앞뒤 공백은 같은 환자)·YYYY-MM-DD·코드·양 그대로, 차트번호 글자는 남지 않는다', () => {
    const draft = goodV6()
    draft.doses = [
      [` ${chart(1)} `, '20260901', 'MM042', 2.5],
      [chart(1), '20260902', 'mm042', 0.125],
    ]
    const data = parseStatsRows(JSON.stringify(draft), REQ)
    const ids = createPatientIds()
    const patient = toConsumptionRows(data, ids)[0]!.patient
    const doses = toDoseLines(data, ids)
    expect(doses).toEqual([
      { p: patient, d: '2026-09-01', code: 'MM042', qty: 2.5 },
      { p: patient, d: '2026-09-02', code: 'mm042', qty: 0.125 },
    ])
    expect(toPatientDays(data, ids).every((line) => line.patient === patient)).toBe(true)
    expect(JSON.stringify(doses)).not.toContain(chart(1))
  })

  it('AC-9903.1: v2~v5 답(pays 있는 v5 포함)은 지금처럼 받고 양이 없다(toDoseLines = null)', () => {
    for (const reply of [good(), goodV3(), goodV4(), goodV5(), goodPays()]) {
      const data = parseStatsRows(JSON.stringify(reply), REQ)
      expect(data.extra?.doses).toBeUndefined()
      expect(toDoseLines(data, createPatientIds())).toBeNull()
    }
  })

  it.each<[string, ReadonlyArray<string | number>, unknown]>([
    ['양 줄 없음', ['doses'], []],
    ['양 0', ['doses', 0, 3], 0],
    ['소수 양', ['doses', 0, 3], 0.125],
    ['큰 양', ['doses', 0, 3], 123_456.789],
    ['차트번호 앞뒤 공백', ['doses', 0, 0], ` ${chart(1)} `],
    ['진료 줄에 없는 코드(같은 환자·날)', ['doses', 0, 2], 'ZZ999'],
    ['코드 40자', ['doses', 0, 2], 'A'.repeat(40)],
  ])('AC-9903.1: 받는다: %s', (_name, path, value) => {
    expect(() => parseStatsRows(changedV6(path, value), REQ)).not.toThrow()
  })

  it.each<[string, ReadonlyArray<string | number>, unknown]>([
    ['doses가 배열이 아님', ['doses'], { a: 1 }],
    ['doses가 null', ['doses'], null],
    ['doses가 없음', ['doses'], DROP],
    ['pays가 없음', ['pays'], DROP],
    ['줄이 배열이 아님', ['doses', 0], 'x'],
    ['줄이 세 칸', ['doses', 0], [chart(1), '20260901', 'MM042']],
    ['줄이 다섯 칸', ['doses', 0], [chart(1), '20260901', 'MM042', 1, 0]],
    ['차트번호가 숫자', ['doses', 0, 0], 900001],
    ['차트번호가 null', ['doses', 0, 0], null],
    ['차트번호가 빈 글자', ['doses', 0, 0], '  '],
    ['날짜 모양이 틀림', ['doses', 0, 1], '2026-09-01'],
    ['날짜가 숫자', ['doses', 0, 1], 20260901],
    ['없는 날짜', ['doses', 0, 1], '20260231'],
    ['코드가 숫자', ['doses', 0, 2], 42],
    ['코드가 null', ['doses', 0, 2], null],
    ['코드가 빈 글자', ['doses', 0, 2], ''],
    ['코드가 41자', ['doses', 0, 2], 'A'.repeat(41)],
    ['양이 글자', ['doses', 0, 3], '2.5'],
    ['양이 null', ['doses', 0, 3], null],
    ['양이 참·거짓', ['doses', 0, 3], true],
    ['양이 음수', ['doses', 0, 3], -0.5],
    ['진료 줄에 없는 환자', ['doses', 0, 0], chart(9)],
    ['금액 줄에만 있는 환자', ['doses', 0], [chart(8), '20261101', 'MM042', 1]],
    ['그 환자의 진료 줄이 없는 날(기간 안)', ['doses', 0, 1], '20260905'],
    ['기간 앞 날', ['doses', 0, 1], '20260831'],
    ['기간 뒤 날', ['doses', 0, 1], '20261102'],
    [
      '접수 줄이 다섯 칸',
      ['patientDays'],
      [
        [chart(1), '20260901', 1, '20260901', 0],
        [chart(1), '20260902', 1, '20260901', 1],
      ],
    ],
  ])('AC-9903.1: 불러오기 전체가 E-BRIDGE-BAD-REPLY: %s', (_name, path, value) => {
    expect(codeOf(() => parseStatsRows(changedV6(path, value), REQ))).toBe(BAD_REPLY)
  })

  it('AC-9903.1: 양이 유한하지 않으면(1e400 = Infinity) E-BRIDGE-BAD-REPLY다', () => {
    const text = changedV6(['doses', 0, 3], '__BIG__').replace('"__BIG__"', '1e400')
    expect(JSON.parse(text).doses[0][3]).toBe(Infinity)
    expect(codeOf(() => parseStatsRows(text, REQ))).toBe(BAD_REPLY)
  })

  it('AC-9903.1: 접수 줄에는 있지만 진료 줄은 없는(처방 없는 접수) 환자·날의 양 줄은 E-BRIDGE-BAD-REPLY다', () => {
    const draft = goodV6()
    const withReceipt = { ...draft, patientDays: [...draft.patientDays, [chart(1), '20260903', 1, '20260901', 1, 0]] }
    expect(() => parseStatsRows(JSON.stringify(withReceipt), REQ)).not.toThrow()
    const dosed = { ...withReceipt, doses: [...draft.doses, [chart(1), '20260903', 'MM042', 1]] }
    expect(codeOf(() => parseStatsRows(JSON.stringify(dosed), REQ))).toBe(BAD_REPLY)
  })

  it('AC-9903.1: doses는 v6 답부터 있다 — v2~v5 답에 doses가 있으면 모르는 열쇠라 거절한다(v7은 새 세 칸이 다 있어야 해서 v6 열쇠만으로는 거절)', () => {
    expect(codeOf(() => parseStatsRows(JSON.stringify({ ...good(), doses: DOSES }), REQ))).toBe(BAD_REPLY)
    expect(codeOf(() => parseStatsRows(JSON.stringify({ ...goodV3(), doses: DOSES }), REQ))).toBe(BAD_REPLY)
    expect(codeOf(() => parseStatsRows(JSON.stringify({ ...goodV4(), doses: DOSES }), REQ))).toBe(BAD_REPLY)
    expect(codeOf(() => parseStatsRows(JSON.stringify({ ...goodPays(), doses: DOSES }), REQ))).toBe(BAD_REPLY)
    expect(codeOf(() => parseStatsRows(JSON.stringify({ ...goodV6(), v: 7 }), REQ))).toBe(BAD_REPLY)
    expect(codeOf(() => parseStatsRows(changedV6(['extraKey'], 1), REQ))).toBe(BAD_REPLY)
  })

  it('AC-9903.1: 양 줄 모양이 틀린 데다 두 배열이 어긋나도 모양을 먼저 봐서 E-BRIDGE-BAD-REPLY, 양 줄이 맞고 어긋나면 E-STATS-CHANGED다', () => {
    expect(codeOf(() => parseStatsRows(JSON.stringify({ ...goodV6(), patientDays: [], doses: [[chart(1), '20260901', 'MM042', -1]] }), REQ))).toBe(BAD_REPLY)
    expect(codeOf(() => parseStatsRows(JSON.stringify({ ...goodV6(), patientDays: [] }), REQ))).toBe(CHANGED)
  })

  it('AC-9903.1: 양 줄 수는 다른 줄과 같이 700,000까지 받고 하나 넘으면 거절한다', SLOW, () => {
    const line = [chart(1), '20260901', 'MM042', 1]
    const full = parseStatsRows(changedV6(['doses'], Array(MAX_STATS_ROWS).fill(line)), REQ)
    expect(toDoseLines(full, createPatientIds())).toHaveLength(MAX_STATS_ROWS)
    expect(codeOf(() => parseStatsRows(changedV6(['doses'], Array(MAX_STATS_ROWS + 1).fill(line)), REQ))).toBe(BAD_REPLY)
  })

  it('AC-9903.1: 오류에 자료가 섞이지 않는다', () => {
    let error: unknown
    try {
      parseStatsRows(changedV6(['doses', 0], [chart(7), '20260901', 'MM042', 1]), REQ)
    } catch (e) {
      error = e
    }
    expect(error).toBeInstanceOf(StatsDataError)
    expect((error as Error).message).toBe(BAD_REPLY)
    expect(String((error as Error).stack)).not.toContain(chart(7))
  })
})

// ── 도우미 0.18.0의 v7 답(stats-board AC-10018.4): v6 열쇠 그대로 + 맨 끝 sexes · dx · nonPays ──
// sexes[[차트번호, 'M'|'F'|null]] = 기간 환자마다 한 줄, dx[[차트번호, 진료일, 상병 코드(대문자·점 없음), 주상병 1|0]] = 내원마다,
// nonPays[[차트번호, 수납일, 비급여 금액]] = pays와 같은 환자·날 묶음. 차트번호는 접수 줄(patientDays)에 있는 환자다. 코드·금액은 모두 지어낸 값이다
const SEXES = [[chart(1), 'M']]
const DX = [
  [chart(1), '20260901', 'M171', 1],
  [chart(1), '20260901', 'M2556', 0],
  [chart(1), '20260902', 'S835', 1],
]
const NON_PAYS = [
  [chart(1), '20260901', 5_000],
  [chart(1), '20260903', -100],
]
const goodV7 = () => ({
  ...goodV6(),
  v: 7,
  sexes: SEXES.map((line) => [...line]),
  dx: DX.map((line) => [...line]),
  nonPays: NON_PAYS.map((line) => [...line]),
}) // 줄마다 새 배열(changedV7이 고쳐도 위 상수는 그대로)

// goodV7()의 한 자리만 바꾼 JSON 글자
function changedV7(path: ReadonlyArray<string | number>, value: unknown): string {
  const draft = goodV7() as unknown
  let at = draft as Record<string | number, unknown>
  for (const key of path.slice(0, -1)) at = at[key] as Record<string | number, unknown>
  const last = path[path.length - 1]
  if (value === DROP) Reflect.deleteProperty(at, last)
  else at[last] = value
  return JSON.stringify(draft)
}

describe('AC-10018.4 parseStatsRows: v6 답과 v7 답(v6 열쇠 + sexes · dx · nonPays)을 둘 다 받는다', () => {
  it('AC-10018.4: 맞는 v7 답을 받고 새 세 칸은 extra 아래에 그대로 있으며, 새 칸 말고는 v6 답과 같게 읽힌다', () => {
    const data = parseStatsRows(JSON.stringify(goodV7()), REQ)
    expect(data.v).toBe(7)
    expect(data.extra?.sexes).toEqual(SEXES)
    expect(data.extra?.dx).toEqual(DX)
    expect(data.extra?.nonPays).toEqual(NON_PAYS)
    const v6 = parseStatsRows(JSON.stringify(goodV6()), REQ)
    const { v, extra, ...rest } = data
    const { v: v6v, extra: v6Extra, ...v6Rest } = v6
    expect([v, v6v]).toEqual([7, 6])
    expect(rest).toEqual(v6Rest)
    const { sexes, dx, nonPays, ...sameExtra } = extra!
    expect([sexes, dx, nonPays].every((list) => Array.isArray(list))).toBe(true)
    expect(sameExtra).toEqual(v6Extra)
    const ids = () => createPatientIds()
    expect(toStatsExtra(data, ids())).toEqual(toStatsExtra(v6, ids()))
    expect(toPatientPays(data, ids())).toEqual(toPatientPays(v6, ids()))
    expect(toDoseLines(data, ids())).toEqual(toDoseLines(v6, ids()))
    expect(toConsumptionRows(data, ids())).toEqual(toConsumptionRows(v6, ids()))
    expect(toPatientDays(data, ids())).toEqual(toPatientDays(v6, ids()))
  })

  it('AC-10018.4: v6 답(도우미 0.17.0)과 v2~v5 답은 지금처럼 받고 새 세 칸이 없다(카드는 업데이트 안내)', () => {
    for (const reply of [goodV6(), goodPays(), goodV5(), goodV4(), goodV3(), good()]) {
      const data = parseStatsRows(JSON.stringify(reply), REQ)
      expect(data.extra?.sexes).toBeUndefined()
      expect(data.extra?.dx).toBeUndefined()
      expect(data.extra?.nonPays).toBeUndefined()
    }
  })

  it('AC-10018.4: 앞뒤 공백만 다른 차트번호는 같은 환자이고, 처방 없는 접수(접수 줄에만 있는 환자·날)의 상병도 받는다', () => {
    const draft = goodV7()
    const withReceipt = {
      ...draft,
      patientDays: [...draft.patientDays, [chart(1), '20260905', 1, '20260901', 0, 0]],
      sexes: [[` ${chart(1)} `, 'F']],
      dx: [...draft.dx, [`${chart(1)} `, '20260905', 'M545', 1]],
      nonPays: [[` ${chart(1)}`, '20260905', 3_000]],
    }
    const data = parseStatsRows(JSON.stringify(withReceipt), REQ)
    expect(data.extra?.dx).toHaveLength(4)
    expect(data.extra?.sexes).toEqual([[` ${chart(1)} `, 'F']])
  })

  it.each<[string, ReadonlyArray<string | number>, unknown]>([
    ['성별 줄 없음', ['sexes'], []],
    ['상병 줄 없음', ['dx'], []],
    ['비급여 줄 없음', ['nonPays'], []],
    ['성별 F', ['sexes', 0, 1], 'F'],
    ['성별 모름(null)', ['sexes', 0, 1], null],
    ['같은 환자·날 상병 여럿(주상병 둘)', ['dx', 1, 3], 1],
    ['상병 코드 40자', ['dx', 0, 2], 'A'.repeat(40)],
    ['숫자만인 상병 코드', ['dx', 0, 2], '0001'],
    ['비급여 0원', ['nonPays', 0, 2], 0],
    ['비급여 음수(환불)', ['nonPays', 0, 2], -35_000],
    ['비급여 10^14', ['nonPays', 0, 2], AMOUNT_LIMIT],
    ['비급여 수납일이 기간 끝날', ['nonPays', 0, 1], '20261101'],
    ['비급여 수납일이 그 환자 접수 없는 날(기간 안)', ['nonPays', 0, 1], '20261015'],
  ])('AC-10018.4: 받는다: %s', (_name, path, value) => {
    expect(() => parseStatsRows(changedV7(path, value), REQ)).not.toThrow()
  })

  it.each<[string, ReadonlyArray<string | number>, unknown]>([
    // 열쇠: v7은 v6 열쇠 + 세 칸이 정확히 다 있어야 한다
    ['sexes가 없음', ['sexes'], DROP],
    ['dx가 없음', ['dx'], DROP],
    ['nonPays가 없음', ['nonPays'], DROP],
    ['doses가 없음', ['doses'], DROP],
    ['pays가 없음', ['pays'], DROP],
    ['모르는 열쇠(대기 시각)', ['waits'], []],
    ['모르는 열쇠', ['extraKey'], 1],
    // sexes
    ['sexes가 배열이 아님', ['sexes'], { a: 1 }],
    ['sexes가 null', ['sexes'], null],
    ['성별 줄이 배열이 아님', ['sexes', 0], 'x'],
    ['성별 줄이 한 칸', ['sexes', 0], [chart(1)]],
    ['성별 줄이 세 칸', ['sexes', 0], [chart(1), 'M', 0]],
    ['성별 차트번호가 숫자', ['sexes', 0, 0], 900001],
    ['성별 차트번호가 빈 글자', ['sexes', 0, 0], '  '],
    ['성별 차트번호가 접수 줄에 없음', ['sexes', 0, 0], chart(9)],
    ['같은 환자 성별 두 줄', ['sexes'], [[chart(1), 'M'], [` ${chart(1)}`, 'F']]],
    ['성별이 소문자', ['sexes', 0, 1], 'm'],
    ['성별이 다른 글자', ['sexes', 0, 1], 'X'],
    ['성별이 빈 글자', ['sexes', 0, 1], ''],
    ['성별이 숫자', ['sexes', 0, 1], 1],
    // dx
    ['dx가 배열이 아님', ['dx'], { a: 1 }],
    ['dx가 null', ['dx'], null],
    ['상병 줄이 배열이 아님', ['dx', 0], 'x'],
    ['상병 줄이 세 칸', ['dx', 0], [chart(1), '20260901', 'M171']],
    ['상병 줄이 다섯 칸', ['dx', 0], [chart(1), '20260901', 'M171', 1, 0]],
    ['상병 차트번호가 숫자', ['dx', 0, 0], 900001],
    ['상병 차트번호가 null', ['dx', 0, 0], null],
    ['상병 차트번호가 접수 줄에 없음', ['dx', 0, 0], chart(9)],
    ['상병 날이 그 환자 접수 없는 날(기간 안)', ['dx', 0, 1], '20260905'],
    ['상병 날 모양이 틀림', ['dx', 0, 1], '2026-09-01'],
    ['상병 날이 기간 앞', ['dx', 0, 1], '20260831'],
    ['상병 코드가 빈 글자', ['dx', 0, 2], ''],
    ['상병 코드가 41자', ['dx', 0, 2], 'A'.repeat(41)],
    ['상병 코드에 점', ['dx', 0, 2], 'M17.1'],
    ['상병 코드가 소문자', ['dx', 0, 2], 'm171'],
    ['상병 코드가 숫자', ['dx', 0, 2], 171],
    ['주상병이 2', ['dx', 0, 3], 2],
    ['주상병이 참·거짓', ['dx', 0, 3], true],
    ['주상병이 글자', ['dx', 0, 3], '1'],
    ['주상병이 null', ['dx', 0, 3], null],
    // nonPays
    ['nonPays가 배열이 아님', ['nonPays'], { a: 1 }],
    ['nonPays가 null', ['nonPays'], null],
    ['비급여 줄이 두 칸', ['nonPays', 0], [chart(1), '20260901']],
    ['비급여 줄이 네 칸', ['nonPays', 0], [chart(1), '20260901', 1, 0]],
    ['비급여 차트번호가 빈 글자', ['nonPays', 0, 0], '  '],
    ['비급여 차트번호가 접수 줄에 없음(금액 줄에만 있는 환자)', ['nonPays', 0, 0], chart(8)],
    ['비급여 수납일이 기간 뒤', ['nonPays', 0, 1], '20261102'],
    ['비급여 수납일 없는 날짜', ['nonPays', 0, 1], '20260231'],
    ['비급여 금액이 소수', ['nonPays', 0, 2], 0.5],
    ['비급여 금액이 글자', ['nonPays', 0, 2], '5000'],
    ['비급여 금액이 null', ['nonPays', 0, 2], null],
    ['비급여 금액이 10^14를 넘음', ['nonPays', 0, 2], AMOUNT_LIMIT + 1],
  ])('AC-10018.4: 불러오기 전체가 E-BRIDGE-BAD-REPLY: %s', (_name, path, value) => {
    expect(codeOf(() => parseStatsRows(changedV7(path, value), REQ))).toBe(BAD_REPLY)
  })

  it('AC-10018.4: sexes · dx · nonPays는 v7 답에만 있다 — v2~v6 답에 있으면 모르는 열쇠라 거절하고, v8은 모르는 판이다', () => {
    for (const key of ['sexes', 'dx', 'nonPays'] as const) {
      const value = { sexes: SEXES, dx: DX, nonPays: NON_PAYS }[key]
      for (const reply of [good(), goodV3(), goodV4(), goodV5(), goodPays(), goodV6()]) {
        expect(codeOf(() => parseStatsRows(JSON.stringify({ ...reply, [key]: value }), REQ))).toBe(BAD_REPLY)
      }
    }
    expect(codeOf(() => parseStatsRows(JSON.stringify({ ...goodV6(), sexes: SEXES, dx: DX, nonPays: NON_PAYS }), REQ))).toBe(BAD_REPLY)
    expect(codeOf(() => parseStatsRows(JSON.stringify({ ...goodV7(), v: 8 }), REQ))).toBe(BAD_REPLY)
  })

  it('AC-10018.4: 새 칸 모양이 틀린 데다 두 배열이 어긋나도 모양을 먼저 봐서 E-BRIDGE-BAD-REPLY, 모양이 맞고 진료 줄과 접수 줄만 어긋나면 E-STATS-CHANGED다', () => {
    const noReceipts = { ...goodV7(), patientDays: [], sexes: [], dx: [], nonPays: [] }
    expect(codeOf(() => parseStatsRows(JSON.stringify({ ...noReceipts, nonPays: [[chart(1), '20260901', 0.5]] }), REQ))).toBe(BAD_REPLY)
    expect(codeOf(() => parseStatsRows(JSON.stringify(noReceipts), REQ))).toBe(CHANGED)
  })

  it('AC-10018.4: 새 줄 수는 다른 줄과 같이 700,000까지 받고 하나 넘으면 거절한다', SLOW, () => {
    const lines: [string, unknown[]][] = [
      ['dx', [chart(1), '20260901', 'M171', 0]],
      ['nonPays', [chart(1), '20260901', 1_000]],
    ]
    for (const [key, line] of lines) {
      const full = parseStatsRows(changedV7([key], Array(MAX_STATS_ROWS).fill(line)), REQ)
      expect((full.extra as unknown as Record<string, unknown[]>)[key]).toHaveLength(MAX_STATS_ROWS)
      expect(codeOf(() => parseStatsRows(changedV7([key], Array(MAX_STATS_ROWS + 1).fill(line)), REQ))).toBe(BAD_REPLY)
    }
    expect(codeOf(() => parseStatsRows(changedV7(['sexes'], Array(MAX_STATS_ROWS + 1).fill([chart(1), 'M'])), REQ))).toBe(BAD_REPLY)
  })

  it('AC-10018.4: 오류에 자료가 섞이지 않는다', () => {
    for (const text of [changedV7(['sexes', 0], [chart(7), 'M']), changedV7(['dx', 0, 2], `${chart(7)}.1`), changedV7(['nonPays', 0, 2], `${chart(7)}원`)]) {
      let error: unknown
      try {
        parseStatsRows(text, REQ)
      } catch (e) {
        error = e
      }
      expect(error).toBeInstanceOf(StatsDataError)
      expect((error as Error).message).toBe(BAD_REPLY)
      expect(String((error as Error).stack)).not.toContain(chart(7))
    }
  })
})

// ── 도우미 0.20.0의 v8 답(new-stay REQ-10902): v7 열쇠 그대로 + 맨 끝 stays ──
// stays[[차트번호, 진료일, 접수 시각 HHmm | null, 머문 분 | null]] = 내원마다 한 줄. (차트번호, 진료일)은 접수 줄(patientDays)에 있다.
// 머문 분 null = 수납 기록이 없거나 다른 날 수납했거나 시각이 이상한 내원. 시각·분은 모두 지어낸 값이다
const STAYS = [
  [chart(1), '20260901', '0930', 43],
  [chart(1), '20260901', '1415', 0], // 같은 환자·날 두 번째 내원(건마다 한 줄)
  [chart(1), '20260902', null, null],
]
const goodV8 = () => ({ ...goodV7(), v: 8, stays: STAYS.map((line) => [...line]) }) // 줄마다 새 배열(changedV8이 고쳐도 STAYS는 그대로)

// goodV8()의 한 자리만 바꾼 JSON 글자
function changedV8(path: ReadonlyArray<string | number>, value: unknown): string {
  const draft = goodV8() as unknown
  let at = draft as Record<string | number, unknown>
  for (const key of path.slice(0, -1)) at = at[key] as Record<string | number, unknown>
  const last = path[path.length - 1]
  if (value === DROP) Reflect.deleteProperty(at, last)
  else at[last] = value
  return JSON.stringify(draft)
}

describe('AC-10902.1·AC-10902.2·AC-10902.3 parseStatsRows: v8 답(v7 열쇠 + stays)을 받고 v7 답도 그대로 받는다', () => {
  it('AC-10902.1: 맞는 v8 답을 받고 머문 시간 줄은 extra.stays에 그대로 있으며, 새 칸 말고는 v7 답과 같게 읽힌다', () => {
    const data = parseStatsRows(JSON.stringify(goodV8()), REQ)
    expect(data.v).toBe(8)
    expect(data.extra?.stays).toEqual(STAYS)
    const v7 = parseStatsRows(JSON.stringify(goodV7()), REQ)
    const { v, extra, ...rest } = data
    const { v: v7v, extra: v7Extra, ...v7Rest } = v7
    expect([v, v7v]).toEqual([8, 7])
    expect(rest).toEqual(v7Rest)
    const { stays, ...sameExtra } = extra!
    expect(Array.isArray(stays)).toBe(true)
    expect(sameExtra).toEqual(v7Extra)
    const ids = () => createPatientIds()
    expect(toStatsExtra(data, ids())).toEqual(toStatsExtra(v7, ids()))
    expect(toPatientDays(data, ids())).toEqual(toPatientDays(v7, ids()))
    expect(toConsumptionRows(data, ids())).toEqual(toConsumptionRows(v7, ids()))
    expect(toFirstVisits(data, ids())).toEqual(toFirstVisits(v7, ids()))
  })

  it('AC-10902.3: v7 답(도우미 0.18.x·0.19.0)과 v2~v6 답은 지금처럼 받고 머문 시간 줄은 모름(열쇠 없음)이다', () => {
    for (const reply of [goodV7(), goodV6(), goodPays(), goodV5(), goodV4(), goodV3(), good()]) {
      const data = parseStatsRows(JSON.stringify(reply), REQ)
      expect(data.extra === undefined || !Object.hasOwn(data.extra, 'stays')).toBe(true)
      expect(data.extra?.stays).toBeUndefined()
    }
  })

  it('AC-10902.3: v8인데 stays가 없거나, v7 이하 답에 stays가 있으면 모르는 열쇠라 거절한다. v9는 모르는 판이다', () => {
    expect(codeOf(() => parseStatsRows(changedV8(['stays'], DROP), REQ))).toBe(BAD_REPLY)
    for (const reply of [goodV7(), goodV6(), goodPays(), goodV5(), goodV4(), goodV3(), good()]) {
      expect(codeOf(() => parseStatsRows(JSON.stringify({ ...reply, stays: STAYS }), REQ))).toBe(BAD_REPLY)
    }
    expect(codeOf(() => parseStatsRows(JSON.stringify({ ...goodV8(), v: 9 }), REQ))).toBe(BAD_REPLY)
  })

  it('AC-10902.2: 앞뒤 공백만 다른 차트번호는 같은 환자이고, 처방 없는 접수(접수 줄에만 있는 환자·날)의 내원도 받는다', () => {
    const draft = goodV8()
    const withReceipt = {
      ...draft,
      patientDays: [...draft.patientDays, [chart(1), '20260905', 1, '20260901', 0, 0]],
      stays: [...draft.stays, [` ${chart(1)} `, '20260905', '1000', 12]],
    }
    const data = parseStatsRows(JSON.stringify(withReceipt), REQ)
    expect(data.extra?.stays).toHaveLength(4)
    expect(data.extra?.stays?.[3]).toEqual([` ${chart(1)} `, '20260905', '1000', 12])
  })

  it.each<[string, ReadonlyArray<string | number>, unknown]>([
    ['머문 시간 줄 없음(기간에 내원 없음)', ['stays'], []],
    ['머문 분 0', ['stays', 0, 3], 0],
    ['머문 분 1439', ['stays', 0, 3], 1439],
    ['머문 분 모름(null)', ['stays', 0, 3], null],
    ['접수 시각 모름(null)', ['stays', 0, 2], null],
    ['접수 시각 0000', ['stays', 0, 2], '0000'],
    ['접수 시각 2359', ['stays', 0, 2], '2359'],
    ['접수 시각은 있고 머문 분만 모름', ['stays', 2], [chart(1), '20260902', '0800', null]],
  ])('AC-10902.1: 받는다: %s', (_name, path, value) => {
    expect(() => parseStatsRows(changedV8(path, value), REQ)).not.toThrow()
  })

  it.each<[string, ReadonlyArray<string | number>, unknown]>([
    // 열쇠: v8은 v7 열쇠 + stays가 정확히 다 있어야 한다
    ['sexes가 없음', ['sexes'], DROP],
    ['dx가 없음', ['dx'], DROP],
    ['nonPays가 없음', ['nonPays'], DROP],
    ['pays가 없음', ['pays'], DROP],
    ['모르는 열쇠', ['waits'], []],
    // 목록
    ['stays가 배열이 아님', ['stays'], { a: 1 }],
    ['stays가 null', ['stays'], null],
    ['줄이 배열이 아님', ['stays', 0], 'x'],
    ['줄이 세 칸', ['stays', 0], [chart(1), '20260901', '0930']],
    ['줄이 다섯 칸', ['stays', 0], [chart(1), '20260901', '0930', 43, 0]],
    // 차트번호
    ['차트번호가 숫자', ['stays', 0, 0], 900001],
    ['차트번호가 null', ['stays', 0, 0], null],
    ['차트번호가 빈 글자', ['stays', 0, 0], '  '],
    ['차트번호가 접수 줄에 없음', ['stays', 0, 0], chart(9)],
    // 진료일
    ['진료일이 그 환자 접수 없는 날(기간 안)', ['stays', 0, 1], '20260905'],
    ['진료일 모양이 틀림', ['stays', 0, 1], '2026-09-01'],
    ['진료일이 기간 앞', ['stays', 0, 1], '20260831'],
    ['진료일이 없는 날짜', ['stays', 0, 1], '20260931'],
    ['진료일이 숫자', ['stays', 0, 1], 20260901],
    // 접수 시각
    ['접수 시각이 세 자', ['stays', 0, 2], '930'],
    ['접수 시각에 쌍점', ['stays', 0, 2], '09:30'],
    ['접수 시각이 다섯 자', ['stays', 0, 2], '09300'],
    ['접수 시각이 숫자', ['stays', 0, 2], 930],
    ['접수 시각이 빈 글자', ['stays', 0, 2], ''],
    // 머문 분
    ['머문 분이 음수', ['stays', 0, 3], -1],
    ['머문 분이 1440(하루)', ['stays', 0, 3], 1440],
    ['머문 분이 소수', ['stays', 0, 3], 1.5],
    ['머문 분이 글자', ['stays', 0, 3], '43'],
    ['머문 분이 참·거짓', ['stays', 0, 3], true],
  ])('AC-10902.1·AC-10902.2: 불러오기 전체가 E-BRIDGE-BAD-REPLY: %s', (_name, path, value) => {
    expect(codeOf(() => parseStatsRows(changedV8(path, value), REQ))).toBe(BAD_REPLY)
  })

  it('AC-10902.1: 머문 시간 줄 수는 다른 줄과 같이 700,000까지 받고 하나 넘으면 거절한다', SLOW, () => {
    const line = [chart(1), '20260901', '0930', 43]
    const full = parseStatsRows(changedV8(['stays'], Array(MAX_STATS_ROWS).fill(line)), REQ)
    expect(full.extra?.stays).toHaveLength(MAX_STATS_ROWS)
    expect(codeOf(() => parseStatsRows(changedV8(['stays'], Array(MAX_STATS_ROWS + 1).fill(line)), REQ))).toBe(BAD_REPLY)
  })

  it('AC-10902.1: 머문 시간 줄 모양이 틀린 데다 두 배열이 어긋나도 모양을 먼저 봐서 E-BRIDGE-BAD-REPLY다', () => {
    const noReceipts = { ...goodV8(), patientDays: [], sexes: [], dx: [], nonPays: [], stays: [] }
    expect(codeOf(() => parseStatsRows(JSON.stringify({ ...noReceipts, stays: [[chart(1), '20260901', '0930', -1]] }), REQ))).toBe(BAD_REPLY)
    expect(codeOf(() => parseStatsRows(JSON.stringify(noReceipts), REQ))).toBe(CHANGED)
  })

  it('AC-10902.1: 오류에 자료가 섞이지 않는다', () => {
    for (const text of [changedV8(['stays', 0, 0], chart(7)), changedV8(['stays', 0, 2], `${chart(7)}`), changedV8(['stays', 0, 3], `${chart(7)}분`)]) {
      let error: unknown
      try {
        parseStatsRows(text, REQ)
      } catch (e) {
        error = e
      }
      expect(error).toBeInstanceOf(StatsDataError)
      expect((error as Error).message).toBe(BAD_REPLY)
      expect(String((error as Error).stack)).not.toContain(chart(7))
    }
  })
})
