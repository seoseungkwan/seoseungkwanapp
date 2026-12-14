import { describe, expect, it } from 'vitest'
import {
  fakeRows,
  ptInput,
  PT_DOCTORS,
  PT_GROUP_DEFS,
  PT_LINES,
  PT_LOADED,
  PT_PEOPLE,
  PT_PREV,
  PT_RANGE,
  PT_ROWS,
  type FakeLine,
  type FakePerson,
} from '@/components/stats/board/fixtures/patients'
import { addDays, weekdayOf } from '@/lib/analytics/dates'
import { periodValue } from '@/lib/analytics/patientValue'
import { createPatientIds } from '@/lib/parsers/bit/patientIds'
import { validateBoardTotals } from '@/lib/payload/board'
import { toConsumptionRows, toPatientDays, toPatientPays } from '@/workers/stats/helperData'
import { computePatients, insuranceKind, patientBuckets, type PatientsCut, type PatientsTotals } from './patients'

// 환자 탭 새 합계 셈(spec stats-board REQ-10012, design.md §3, 환자 자료 구역). 시험 자료는 모두 지어낸 값이다(fixtures/patients.ts).
// 기대값은 시험 자료 줄(PT_LINES)에서 이 파일이 따로 센다 — 셈 파일과 같은 코드를 쓰지 않는다

const inRange = (day: string, { from, to }: { from: string; to: string }) => day >= from && day <= to
const dayKey = (line: FakeLine) => `${line.chart}|${line.day}`

function totals(): PatientsTotals {
  const got = computePatients(ptInput(PT_ROWS, PT_RANGE, PT_PREV))
  if (got === null) throw new Error('합계가 없어요')
  return got
}

// 기간 안 줄로 [접수 건, 환자 명, 신환 명, 90일초진 건](신환 날의 90일초진 접수는 신환 쪽이다)
function counts(lines: readonly FakeLine[]): [number, number, number, number] {
  const newDays = new Set(lines.filter((line) => line.isNew).map(dayKey))
  const people = new Set(lines.map((line) => line.chart))
  const newPeople = new Set(lines.filter((line) => newDays.has(dayKey(line))).map((line) => line.chart))
  const f90 = lines.filter((line) => line.f90 && !newDays.has(dayKey(line))).length
  return [lines.length, people.size, newPeople.size, f90]
}

// 환자·날마다 접수 원장님 = null 아닌 가장 작은 코드
function doctorOfDay(lines: readonly FakeLine[]): Map<string, string> {
  const byDay = new Map<string, string>()
  for (const line of lines) {
    if (line.doc == null) continue
    const seen = byDay.get(dayKey(line))
    if (seen === undefined || line.doc < seen) byDay.set(dayKey(line), line.doc)
  }
  return byDay
}

const NOW = PT_LINES.filter((line) => inRange(line.day, PT_RANGE))
const BEFORE = PT_LINES.filter((line) => inRange(line.day, PT_PREV))

describe('AC-10012.1 환자 탭 합계: 거르기 칸마다 내원 · 환자 · 신환 · 90일초진', () => {
  it('AC-10012.1: 전체 칸 now · prev는 기간 안 접수 건 · 환자 명 · 신환 명 · 90일초진 건이다', () => {
    const got = totals()
    expect(got.v).toBe(1)
    expect(got.range).toEqual(PT_RANGE)
    expect(got.all.now).toEqual(counts(NOW))
    expect(got.all.prev).toEqual(counts(BEFORE))
  })

  it('AC-10012.1: 비교 기간이 불러온 범위 밖이면 prev는 null이다', () => {
    const got = computePatients(ptInput(PT_ROWS, PT_RANGE, { from: '2026-09-01', to: '2026-10-04' }))
    expect(got?.all.prev).toBeNull()
  })

  it('AC-10012.1: 원장님 칸은 그날 접수 원장님(가장 작은 코드)의 환자·날만 세고, 처방 칸은 그날 그 묶음·코드를 받은 환자·날만 센다', () => {
    const got = totals()
    const doctorOn = doctorOfDay(NOW)
    for (const { code } of PT_DOCTORS) {
      const mine = NOW.filter((line) => doctorOn.get(dayKey(line)) === code)
      expect(got.byDoc[`d:${code}`]?.now, code).toEqual(counts(mine))
    }
    const [physio] = PT_GROUP_DEFS
    const codesOn = new Map<string, Set<string>>()
    for (const line of NOW) {
      const set = codesOn.get(dayKey(line)) ?? new Set<string>()
      for (const code of line.codes ?? []) set.add(code)
      codesOn.set(dayKey(line), set)
    }
    const physioLines = NOW.filter((line) => physio.codes.some((code) => codesOn.get(dayKey(line))?.has(code)))
    expect(got.byRx[physio.id]?.now).toEqual(counts(physioLines))
    const drugLines = NOW.filter((line) => codesOn.get(dayKey(line))?.has('645300120'))
    expect(got.byRx['code:645300120']?.now).toEqual(counts(drugLines))
    const both = NOW.filter((line) => doctorOn.get(dayKey(line)) === 'D1' && physioLines.includes(line))
    expect(got.byDocRx['d:D1']?.[physio.id]?.now).toEqual(counts(both))
  })

  it("AC-10012.1·AC-10026.1: 처방 칸 열쇠는 묶음 열쇠와 묶음에 든 코드(code: 앞말)이고 원장님 열쇠는 'd:' + 코드, 원장님 × 처방은 묶음만이다", () => {
    const got = totals()
    const codes = [...new Set(PT_GROUP_DEFS.flatMap((group) => group.codes))]
    expect(Object.keys(got.byRx).sort()).toEqual([...PT_GROUP_DEFS.map((group) => group.id), ...codes.map((code) => `code:${code}`)].sort())
    expect(Object.keys(got.byDoc).sort()).toEqual(['d:D1', 'd:D2'])
    expect(Object.keys(got.byDocRx['d:D1'] ?? {}).sort()).toEqual(PT_GROUP_DEFS.map((group) => group.id).sort())
    expect(got.byRx['code:645300120']?.mix).toBeNull()
    expect(got.byRx[PT_GROUP_DEFS[0].id]?.split).toBeNull()
    expect(got.byDoc['d:D1']?.split).not.toBeNull()
    expect(Object.keys(got.doc.byDoc).sort()).toEqual(['d:D1', 'd:D2'])
  })

  it('AC-10012.1: 신환 1명당 매출(value)은 periodValue와 같은 대상 · 금액 · 내원이다', () => {
    const got = totals()
    const ids = createPatientIds()
    const days = toPatientDays(PT_ROWS, ids)
    const rows = toConsumptionRows(PT_ROWS, ids)
    const pays = toPatientPays(PT_ROWS, ids) ?? []
    const want = periodValue({ days, rows, pays, groups: PT_GROUP_DEFS, span: PT_RANGE })
    const [n, sum, visitDays] = got.all.value ?? [0, 0, 0]
    expect(n).toBe(want.n)
    expect(Math.trunc(sum / n)).toBe(want.average)
    expect(Math.trunc((visitDays * 10) / n) / 10).toBe(want.times)
  })

  it('AC-10012.1: 일별 내원 칸(series)은 칸마다 [신환, 90일초진, 재진]이고 세 줄 합이 접수 건이다', () => {
    const got = totals()
    const buckets = patientBuckets(PT_RANGE)
    expect(got.bucket).toBe('day')
    expect(got.buckets).toEqual(buckets.labels)
    expect(got.all.series).toHaveLength(buckets.labels.length)
    const sum = got.all.series.reduce((total, [n, f, r]) => total + n + f + r, 0)
    expect(sum).toBe(got.all.now[0])
    expect(got.all.series.reduce((total, [n]) => total + n, 0)).toBe(got.all.now[2])
  })

  it('AC-10012.1: 칸은 31일 이하 날 · 92일 이하 주(월요일 시작) · 그 밖 달이다', () => {
    expect(patientBuckets({ from: '2026-11-05', to: '2026-12-04' })).toMatchObject({ bucket: 'day' })
    expect(patientBuckets({ from: '2026-11-05', to: '2026-12-04' }).labels.slice(0, 2)).toEqual(['11/5', '11/6'])
    const weeks = patientBuckets({ from: '2026-09-06', to: '2026-12-04' })
    expect(weeks.bucket).toBe('week')
    expect(weeks.labels[0]).toBe('9/6') // 9/6(일)이 든 주는 기간 첫날부터
    expect(weeks.labels[1]).toBe('9/7') // 다음 월요일
    expect(weeks.indexOf('2026-09-13')).toBe(1)
    expect(weeks.indexOf('2026-09-14')).toBe(2)
    const months = patientBuckets({ from: '2025-12-01', to: '2026-12-04' })
    expect(months.bucket).toBe('month')
    expect(months.labels).toEqual(['12월', '1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'])
    expect(months.indexOf('2026-01-31')).toBe(1)
    expect(months.indexOf('2026-12-05')).toBe(-1)
  })

  it("AC-10026.1: 숫자만 5자리 넘는 원장님 코드도 빠지지 않고 'd:' 열쇠로 나뉘며 저장본 검사가 board 줄을 버리지 않는다", () => {
    const people: FakePerson[] = [{ chart: 'A1', birth: null, area: null, sex: 'F' }]
    const lines: FakeLine[] = [{ chart: 'A1', day: '2026-11-10', doc: '123456', codes: ['PT01'] }]
    const got = computePatients(ptInput(fakeRows(people, lines, PT_LOADED), PT_RANGE, PT_PREV))
    expect(Object.keys(got?.byDoc ?? {})).toEqual(['d:123456'])
    expect(got?.byDoc['d:123456']?.now[0]).toBe(1)
    expect(Object.keys(got?.doc.byDoc ?? {})).toEqual(['d:123456'])
    const board = validateBoardTotals(JSON.parse(JSON.stringify({ v: 1, summary: null, revenue: null, patients: got, retention: null, rx: null, people: null, ops: null })))
    expect(board?.patients?.byDoc['d:123456']?.now[0]).toBe(1)
  })

  it('AC-10012.1: 줄 차례가 달라도(접수 줄 · 사람 표 · 성별을 거꾸로) 같은 환자는 같은 번호로 이어져 합계가 같다', () => {
    const extra = PT_ROWS.extra!
    const flipped = {
      ...PT_ROWS,
      extra: { ...extra, visits: [...extra.visits].reverse(), people: [...extra.people].reverse(), sexes: [...(extra.sexes ?? [])].reverse(), pays: [...(extra.pays ?? [])].reverse() },
    }
    expect(computePatients(ptInput(flipped, PT_RANGE, PT_PREV))).toEqual(totals())
  })

  it('AC-10012.1: 도우미 v2 답(접수 줄 · 사람 표 없음)이면 셀 수 없어 null이다', () => {
    const { extra, ...v2 } = PT_ROWS
    expect(extra).toBeDefined()
    expect(computePatients(ptInput({ ...v2, v: 2 }, PT_RANGE, PT_PREV))).toBeNull()
  })
})

describe('REQ-14703 처방 코드는 대소문자를 가리지 않는다', () => {
  type Rows = typeof PT_ROWS
  const recoded = (to: (code: string, i: number) => string): Rows => ({ ...PT_ROWS, rows: PT_ROWS.rows.map(([chart, day, code, first], i) => [chart, day, to(code, i), first]) })
  const of = (rows: Rows, groups = PT_GROUP_DEFS) => computePatients(ptInput(rows, PT_RANGE, PT_PREV, groups))!
  const lower = (code: string) => (code === 'PT01' ? 'pt01' : code)
  const KEY = 'code:PT01'

  it('AC-14703.1 · AC-14703.3: 자료와 묶음의 대소문자가 달라도 코드 하나의 수는 같고 열쇠는 묶음에 적힌 글자다', () => {
    const want = totals().byRx[KEY]!
    expect(want.now[0]).toBeGreaterThan(0)
    expect(of(recoded(lower)).byRx[KEY]).toEqual(want)
    expect(of(recoded((code, i) => (i % 2 === 0 ? lower(code) : code))).byRx[KEY]).toEqual(want)
    const small = of(PT_ROWS, PT_GROUP_DEFS.map((def) => ({ ...def, codes: def.codes.map(lower) })))
    expect(small.byRx['code:pt01']).toEqual(want)
    expect(small.byRx[KEY]).toBeUndefined()
  })

  it('AC-14703.1 · AC-14703.2: 한 날에 두 꼴이 함께 있어도 한 번만 세고 처방별 줄은 하나다', () => {
    const twice: Rows = { ...PT_ROWS, rows: PT_ROWS.rows.flatMap((row) => (row[2] === 'PT01' ? [row, [row[0], row[1], 'pt01', row[3]]] : [row])) }
    expect(of(twice)).toEqual(totals())
  })

  it('AC-14703.2: 기간 밖 옛 자료에만 소문자가 있으면 줄의 코드와 차례는 그대로다', () => {
    const old = (PT_RANGE.from < PT_PREV.from ? PT_RANGE.from : PT_PREV.from).replaceAll('-', '')
    const byDay = [...PT_ROWS.rows].sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)) // 옛 줄이 먼저 온다
    const rows: Rows = { ...PT_ROWS, rows: byDay.map(([chart, day, code, first]) => [chart, day, day < old ? code.toLowerCase() : code, first]) }
    expect(rows.rows.filter(([, , code]) => /^pt/i.test(code))[0]?.[2]).toMatch(/^pt/)
    expect(of(rows)).toEqual(of({ ...PT_ROWS, rows: byDay }))
  })

  it('AC-14703.2: 기간 안에 소문자뿐이면 그 글자로 적고 이름은 그대로 붙는다', () => {
    const want = totals().byDoc['d:D1']!.split!
    const got = of(recoded(lower)).byDoc['d:D1']!.split!
    expect(want.some(([key]) => key === KEY)).toBe(true)
    expect([...got].sort()).toEqual(want.map(([key, ...rest]) => [key === KEY ? 'code:pt01' : key, ...rest]).sort())
  })
})

describe('AC-10012.2 25 신환 요일·시간대', () => {
  const people: FakePerson[] = ['N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'R1'].map((chart) => ({ chart, birth: null, area: null, sex: null }))
  const lines: FakeLine[] = [
    { chart: 'N1', day: '2026-11-09', time: '0830', isNew: true }, // 월 8시 → 9시 칸
    { chart: 'N2', day: '2026-11-10', time: '1015', isNew: true }, // 화 10시
    { chart: 'N3', day: '2026-11-14', time: '1840', isNew: true }, // 토 18시 → 17시 칸
    { chart: 'N4', day: '2026-11-11', time: '1400', isNew: true }, // 수: 같은 날 두 접수면 첫 접수(11시) 하나
    { chart: 'N4', day: '2026-11-11', time: '1100' },
    { chart: 'N4', day: '2026-11-18', time: '0900' }, // 다음 내원은 신환 날이 아니다
    { chart: 'N5', day: '2026-11-12', time: null, isNew: true }, // 접수 시각 모름
    { chart: 'N6', day: '2026-11-15', time: '1000', isNew: true }, // 일요일은 칸이 없다
    { chart: 'N7', day: '2026-10-20', time: '1000', isNew: true }, // 기간 밖
    { chart: 'R1', day: '2026-11-09', time: '0930' }, // 재진
  ]
  const got = computePatients(ptInput(fakeRows(people, lines, PT_LOADED), PT_RANGE, PT_PREV))

  it('AC-10012.2: 신환마다 첫 접수 하나의 요일(월~토) × 시(9~17시 칸, 밖은 가까운 칸)로 사람 수를 센다', () => {
    const heat = got?.all.heat ?? []
    expect(heat).toHaveLength(6)
    for (const row of heat) expect(row).toHaveLength(9)
    const cells: [number, number, number][] = []
    heat.forEach((row, day) => row.forEach((n, hour) => n > 0 && cells.push([day, hour, n])))
    expect(cells).toEqual([
      [0, 0, 1], // 월 9시
      [1, 1, 1], // 화 10시
      [2, 2, 1], // 수 11시
      [5, 8, 1], // 토 17시
    ])
    expect(got?.all.heatUnknown).toBe(1)
    expect(weekdayOf('2026-11-15')).toBe(7)
  })
})

describe('AC-10012.4 79 성별', () => {
  it('AC-10012.4: 보는 기간 환자(사람 수)를 여성 · 남성 · 모름으로, 신환도 따로 센다', () => {
    const got = totals()
    const sexOf = new Map(PT_PEOPLE.map((one) => [one.chart, one.sex]))
    const tally = (charts: Iterable<string>) => {
      const out: [number, number, number] = [0, 0, 0]
      for (const chart of charts) out[sexOf.get(chart) === 'F' ? 0 : sexOf.get(chart) === 'M' ? 1 : 2]++
      return out
    }
    const newDays = new Set(NOW.filter((line) => line.isNew).map(dayKey))
    expect(got.sexKnown).toBe(true)
    expect(got.all.sex?.all).toEqual(tally(new Set(NOW.map((line) => line.chart))))
    expect(got.all.sex?.new).toEqual(tally(new Set(NOW.filter((line) => newDays.has(dayKey(line))).map((line) => line.chart))))
    const doctorOn = doctorOfDay(NOW)
    expect(got.byDoc['d:D2']?.sex?.all).toEqual(tally(new Set(NOW.filter((line) => doctorOn.get(dayKey(line)) === 'D2').map((line) => line.chart))))
  })

  it('AC-10012.4: 0.18.0 미만 도우미 답(v6, 성별 줄 없음)이면 성별은 null이고 sexKnown은 거짓이다', () => {
    const v6 = fakeRows(PT_PEOPLE, PT_LINES, { ...PT_LOADED, v: 6 })
    const got = computePatients(ptInput(v6, PT_RANGE, PT_PREV))
    expect(got?.sexKnown).toBe(false)
    expect(got?.all.sex).toBeNull()
    expect(got?.byDoc['d:D1']?.sex).toBeNull()
  })
})

describe('AC-10012.5 80 · 83 · 81 · 82 · 84', () => {
  // 연령대 30대 5명 · 40대 4명(5명 미만 → 빠짐). 동네 중앙동 5명 · 남산동 4명.
  // 보는 기간 11/5–12/4, 30일 재방문 무리 = 온 뒤 30일이 지난 10/6–11/4에 온 환자(A1~A5, 그중 A5만 30일 안에 다시 안 옴)
  const people: FakePerson[] = [
    ...['A1', 'A2', 'A3', 'A4', 'A5'].map((chart) => ({ chart, birth: '1990-01-01', area: '경기 가나시 중앙동 12', sex: 'F' as const })),
    ...['B1', 'B2', 'B3', 'B4'].map((chart) => ({ chart, birth: '1980-06-01', area: '경기 가나시 남산동 3', sex: 'M' as const })),
  ]
  const physio = PT_GROUP_DEFS[0]
  const manual = PT_GROUP_DEFS[1]
  const P = [physio.codes[0]]
  const M = [manual.codes[0]]
  const lines: FakeLine[] = [
    { chart: 'A1', day: '2026-10-10', codes: P, pay: 3_000, ins: '건강보험', doc: 'D1' },
    { chart: 'A1', day: '2026-11-05', codes: P, pay: 10_000, ins: '건강보험', doc: 'D1' }, // 26일 뒤 다시 옴
    { chart: 'A1', day: '2026-11-20', codes: M, pay: 50_000, ins: '건강보험', doc: 'D1' },
    { chart: 'A2', day: '2026-10-20', codes: P, pay: 2_000, ins: '자동차보험', doc: 'D1' },
    { chart: 'A2', day: '2026-11-06', codes: P, pay: 20_000, ins: '자동차보험', doc: 'D1' }, // 17일 뒤
    { chart: 'A2', day: '2026-12-04', codes: P, pay: 20_000, ins: '자동차보험', doc: 'D1' },
    { chart: 'A3', day: '2026-10-25', codes: M, pay: 4_000, ins: '산재보험', doc: 'D2' },
    { chart: 'A3', day: '2026-11-07', codes: M, pay: 30_000, ins: '산재보험', doc: 'D2' }, // 13일 뒤
    { chart: 'A3', day: '2026-11-08', codes: M, pay: 30_000, ins: '산재보험', doc: 'D2' },
    { chart: 'A4', day: '2026-11-03', codes: P, pay: 5_000, ins: '의료급여 1종', doc: 'D2' },
    { chart: 'A4', day: '2026-11-10', codes: P, pay: 5_000, ins: '의료급여 1종', doc: 'D2' }, // 7일 뒤
    { chart: 'A5', day: '2026-10-06', codes: [], pay: 6_000, ins: '일반', doc: 'D2' },
    { chart: 'A5', day: '2026-11-25', codes: [], pay: 7_000, ins: '일반', doc: 'D2' }, // 50일 뒤 → 30일 안에 다시 안 옴
    ...['B1', 'B2', 'B3', 'B4'].map((chart) => ({ chart, day: '2026-11-05', codes: P, pay: 1_000, ins: '건강보험', doc: 'D1' })),
  ]
  const got = computePatients(ptInput(fakeRows(people, lines, PT_LOADED), PT_RANGE, PT_PREV))
  const doc = got?.doc.all

  it('AC-10012.5: 80 = 연령대 · 동네마다 [이름, 환자, 30일 무리, 다시 온 수, 기간 매출](5명 이상 묶음만)', () => {
    // 매출 = 보는 기간 안 수납 합: A1 60,000 · A2 40,000 · A3 60,000 · A4 5,000 · A5 7,000
    expect(doc?.revisit).toEqual({
      from: '2026-10-06',
      to: '2026-11-04',
      age: [['30대', 5, 5, 4, 172_000]],
      town: [['중앙동', 5, 5, 4, 172_000]],
    })
  })

  it('AC-10012.5: 80 무리 칸은 불러온 범위 첫날 앞으로 가지 않는다', () => {
    const short = computePatients(ptInput(fakeRows(people, lines, { from: '2026-10-20', to: PT_LOADED.to }), PT_RANGE, null))
    expect(short?.doc.all.revisit.from).toBe('2026-10-20')
  })

  it('AC-10012.5: 83 = 연령대마다 [이름, 환자, 내원(환자·날), 묶음마다 받은 날 수](5명 이상 줄만)', () => {
    expect(doc?.ageRx).toEqual([['30대', 5, 8, { [physio.id]: 4, [manual.id]: 3, [PT_GROUP_DEFS[2].id]: 0 }]])
  })

  it('AC-10012.5: 81 = 건강보험 · 자동차보험 · 산재 · 의료급여(+ 그 밖)마다 [이름, 환자, 내원, 매출]', () => {
    expect(insuranceKind('건강보험')).toBe('건강보험')
    expect(insuranceKind('자보')).toBe('자동차보험')
    expect(insuranceKind('산재보험')).toBe('산재')
    expect(insuranceKind('의료급여 2종')).toBe('의료급여')
    expect(insuranceKind('차상위 1종')).toBe('건강보험')
    expect(insuranceKind('일반')).toBe('그 밖')
    expect(insuranceKind(null)).toBe('그 밖')
    expect(doc?.insurance).toEqual([
      ['건강보험', 5, 6, 64_000],
      ['자동차보험', 1, 2, 40_000],
      ['산재', 1, 2, 60_000],
      ['의료급여', 1, 1, 5_000],
      ['그 밖', 1, 1, 7_000],
    ])
  })

  it('AC-10012.5: 82 = 자동차보험 [환자, 내원, 매출, 전체 매출]', () => {
    expect(doc?.auto).toEqual([1, 2, 40_000, 176_000])
  })

  it('AC-10012.5·AC-10026.2: 84 = 최근 12달(불러온 범위 안) 내원 날 수 1회 · 2–5회 · 6–20회 · 21회 넘게의 [사람, 매출](칸 이름 cells — rows는 환자 줄처럼 보여 바꿈)', () => {
    expect(doc?.tiers.from).toBe(PT_LOADED.from)
    expect(doc?.tiers.to).toBe(PT_RANGE.to)
    expect(doc?.tiers.cells).toEqual([
      [4, 4_000], // B1~B4
      [5, 63_000 + 42_000 + 64_000 + 10_000 + 13_000], // A1~A5
      [0, 0],
      [0, 0],
    ])
    expect(doc?.tiers.people).toBe(9)
    expect(doc?.tiers.amount).toBe(196_000)
  })

  it('AC-10012.5: 원장님 칸은 그 원장님 접수 날만 센다', () => {
    expect(got?.doc.byDoc['d:D2']?.insurance.find((row) => row[0] === '산재')).toEqual(['산재', 1, 2, 60_000])
    expect(got?.doc.byDoc['d:D1']?.insurance.find((row) => row[0] === '산재')).toEqual(['산재', 0, 0, 0])
  })

  it('AC-10012.5: 84 6–20회 · 21회 넘게도 센다', () => {
    const many: FakeLine[] = Array.from({ length: 25 }, (_, i) => ({ chart: 'B1', day: addDays('2026-10-01', i * 2), pay: 1_000 }))
    const six: FakeLine[] = Array.from({ length: 6 }, (_, i) => ({ chart: 'B2', day: addDays('2026-11-05', i), pay: 1_000 }))
    const tiers = computePatients(ptInput(fakeRows(people, [...many, ...six], PT_LOADED), PT_RANGE, PT_PREV))?.doc.all.tiers
    expect(tiers?.cells[2]).toEqual([1, 6_000])
    expect(tiers?.cells[3]).toEqual([1, 25_000])
  })

  it('AC-10012.5: 금액 줄이 없는 답이면 매출 칸은 null이다', () => {
    const noPay = computePatients(ptInput(fakeRows(people, lines, { ...PT_LOADED, pays: false }), PT_RANGE, PT_PREV))
    expect(noPay?.paysKnown).toBe(false)
    expect(noPay?.doc.all.insurance[0]?.[3]).toBeNull()
    expect(noPay?.doc.all.auto[2]).toBeNull()
    expect(noPay?.doc.all.tiers.amount).toBeNull()
    expect(noPay?.all.value).toBeNull()
  })
})

describe('stats-ins-town REQ-10601 81 · 82 비트 의료급여 이름', () => {
  it.each(['보호1종', '보호2종', '보호 1종', '행려', '행여'])('AC-10601.1: %s → 의료급여', (name) => {
    expect(insuranceKind(name)).toBe('의료급여')
  })

  it.each<[string | null, string]>([
    ['의료급여 2종', '의료급여'],
    ['의료보호', '의료급여'],
    ['건강보험', '건강보험'],
    ['국민건강보험', '건강보험'],
    ['자보-청구분', '자동차보험'],
    ['산재-공단분', '산재'],
    ['차상위 1종', '건강보험'],
    ['일반', '그 밖'],
    ['공상', '그 밖'],
    [null, '그 밖'],
  ])('AC-10601.2: %s → %s (지금과 같다)', (name, kind) => {
    expect(insuranceKind(name)).toBe(kind)
  })

  it('AC-10601.3: 보호1종 접수는 81 의료급여 줄에 들고 그 밖에는 없다(82 자보는 그대로)', () => {
    const people: FakePerson[] = [
      { chart: 'H1', birth: '1960-01-01', area: null, sex: 'F' },
      { chart: 'H2', birth: '1960-01-01', area: null, sex: 'M' },
      { chart: 'H3', birth: '1960-01-01', area: null, sex: 'M' },
    ]
    const lines: FakeLine[] = [
      { chart: 'H1', day: '2026-11-10', pay: 1_500, ins: '보호1종' },
      { chart: 'H1', day: '2026-11-17', pay: 1_500, ins: '보호1종' },
      { chart: 'H2', day: '2026-11-10', pay: 2_000, ins: '보호2종' },
      { chart: 'H3', day: '2026-11-11', pay: 30_000, ins: '자보-청구분' },
    ]
    const doc = computePatients(ptInput(fakeRows(people, lines, PT_LOADED), PT_RANGE, PT_PREV))?.doc.all
    expect(doc?.insurance).toEqual([
      ['건강보험', 0, 0, 0],
      ['자동차보험', 1, 1, 30_000],
      ['산재', 0, 0, 0],
      ['의료급여', 2, 3, 5_000],
    ])
    expect(doc?.auto).toEqual([1, 1, 30_000, 35_000])
  })
})

describe('stats-ins-town REQ-10602 80 동네 = 21 규칙', () => {
  // 사람마다 10/10(무리 칸 10/06–11/04)에 오고 11/05(26일 뒤, 보는 기간 첫날)에 다시 온다 → 무리 1 · 다시 옴 1 · 기간 매출 2,000
  const twice = (chart: string): FakeLine[] => [
    { chart, day: '2026-10-10', pay: 1_000, ins: '건강보험' },
    { chart, day: '2026-11-05', pay: 2_000, ins: '건강보험' },
  ]
  const at = (charts: string[], area: string): FakePerson[] => charts.map((chart) => ({ chart, birth: '1990-01-01', area, sex: 'F' }))
  const revisitOf = (people: FakePerson[]) =>
    computePatients(ptInput(fakeRows(people, people.flatMap((one) => twice(one.chart)), PT_LOADED), PT_RANGE, PT_PREV))?.doc.all.revisit
  // 같은 다라시 마바구 은행동을 시·도 꼴 셋으로 적은 5명
  const SAME = [
    ...at(['C1', 'C2', 'C3'], '경기도 다라시 마바구 은행동 1'),
    ...at(['C4'], '경기 다라시 마바구 은행동 2'),
    ...at(['C5'], '다라시 마바구 은행동 3'),
  ]

  it('AC-10602.1·AC-10602.2: 시·도 꼴이 달라도 한 줄, 시·구 없이 동부터 적은 주소는 동네 줄에 없고 연령 줄에는 든다', () => {
    const got = revisitOf([...SAME, ...at(['D1', 'D2', 'D3', 'D4', 'D5', 'D6'], '은행동 7')])
    expect(got?.town).toEqual([['은행동', 5, 5, 5, 10_000]])
    expect(got?.age).toEqual([['30대', 11, 11, 11, 22_000]])
    expect(got?.town.some(([label]) => label.includes('()'))).toBe(false)
  })

  it('AC-10602.3: 같은 동 이름이 다른 [구·시]에도 있으면 21과 같은 괄호 이름(1위 시 안의 구는 구 이름만, 다른 시는 시 이름)', () => {
    // 1위 시 = 다라시(은행동 5명 + 동 없는 도로명 주소 F1 = 6명) > 가가시 5명. F1을 빼고 세면 5 : 5 동점이라 이름 차례로 가가시가 1위가 되어
    // 이름이 '은행동 (다라시 마바구)'로 바뀐다 — 동 없는 주소도 1위 시를 정할 때 센다(AC-10602.3)
    const got = revisitOf([...SAME, ...at(['E1', 'E2', 'E3', 'E4', 'E5'], '경기 가가시 은행동 4'), ...at(['F1'], '경기 다라시 마바구 도로명로 5')])
    expect(got?.town).toEqual([
      ['은행동 (가가시)', 5, 5, 5, 10_000],
      ['은행동 (마바구)', 5, 5, 5, 10_000],
    ])
  })

  it('AC-10602.3: 5명이 안 돼 줄로 안 보이는 다른 시 같은 동도 괄호를 붙인다', () => {
    const got = revisitOf([...SAME, ...at(['G1'], '경기 자차시 은행동 9')])
    expect(got?.town).toEqual([['은행동 (마바구)', 5, 5, 5, 10_000]])
  })

  it('AC-10602.4: 나머지 규칙(5명 이상 · 무리 칸 · 다시 옴 · 1명당 매출 · 사람 많은 차례)은 그대로', () => {
    const got = revisitOf([...SAME, ...at(['K1', 'K2', 'K3', 'K4', 'K5', 'K6'], '경기 다라시 마바구 하늘동 8'), ...at(['L1', 'L2', 'L3', 'L4'], '경기 다라시 마바구 바다동 9')])
    expect(got?.from).toBe('2026-10-06')
    expect(got?.to).toBe('2026-11-04')
    expect(got?.town).toEqual([
      ['하늘동', 6, 6, 6, 12_000],
      ['은행동', 5, 5, 5, 10_000],
    ])
  })
})

describe('AC-10012.1 · AC-10007.2 합계에는 환자 자료가 없다', () => {
  it('AC-10007.2: 차트번호 · 생년월일 · 주소 글이 없고 board 몸 검사를 지난다', () => {
    const got = totals()
    const text = JSON.stringify(got)
    for (const one of PT_PEOPLE) {
      expect(text).not.toContain(`"${one.chart}"`)
      if (one.birth !== null) expect(text).not.toContain(one.birth)
      if (one.area !== null) expect(text).not.toContain(one.area)
    }
    const board = { v: 1, summary: null, revenue: null, patients: got, retention: null, rx: null, people: null, ops: null }
    expect(validateBoardTotals(board)).not.toBeNull()
  })

  it('AC-10007.2: 각 칸 숫자는 유한한 수다', () => {
    const cuts: PatientsCut[] = [totals().all, ...Object.values(totals().byRx), ...Object.values(totals().byDoc)]
    for (const cut of cuts) {
      for (const n of [...cut.now, ...cut.series.flat(), ...cut.heat.flat()]) expect(Number.isFinite(n)).toBe(true)
    }
  })
})
