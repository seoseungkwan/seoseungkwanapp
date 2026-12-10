import { describe, expect, it } from 'vitest'
import { readGrid } from '@/lib/parsers/common'
import type { DateRange } from '@/types/dates'
import type { Cell } from '@/types/parse'
import type { PaidRow } from '@/types/uisMerge'
import { makeFakeUisarang, UIS_FAKE_MONTH, UIS_FAKE_TODAY } from '../../../../fixtures/make-fake-uisarang'
import { squash } from './cells'
import { readLabels, spanOf } from './labels'
import { PAID_HEAD, readPaid } from './paid'
import { bookBytes, FAKE_TEXTS, gridRowOf, PAID_HEADER, PAID_LINES, paidRows, TODAY, type BookFormat, type PaidOptions, type Row } from './testBooks'

// 환자별 수납(일일수입통계 아래쪽 표) 읽기(specs/uis-merge design.md §2-2 · §2-3, TASK-4).
// 머리 줄 찾기 · 위 꼬리 기간 읽기는 TASK-11(readFile merge 모드) 일이라, 시험은 그 자리를 흉내 내 readPaid에 격자 · 머리 줄 · 기간 · 오늘을 준다

const DAY = '2026-11-02'
const ONE_DAY: DateRange = { from: DAY, to: DAY }

// testBooks PAID_LINES(2026-11-02): 880077 한 줄 · 000881 두 줄(급여 · 비급여)을 칸마다 더한 것
const ROW_77: PaidRow = {
  chart: '880077',
  day: DAY,
  insurance: '건강보험',
  total: 30_000,
  covered: 30_000,
  insurer: 21_000,
  copay: 9_000,
  noncovered: 0,
  paid: 9_000,
  cash: 9_000,
  card: 0,
  cashReceipt: 9_000,
}
const ROW_881: PaidRow = {
  chart: '000881',
  day: DAY,
  insurance: '건강보험',
  total: 82_900,
  covered: 12_900,
  insurer: 9_030,
  copay: 3_870,
  noncovered: 70_000,
  paid: 73_870,
  cash: 0,
  card: 73_870,
  cashReceipt: 0,
}

type Sheet = { grid: Cell[][]; at: number; span: DateRange | null }

/** 바이트 → 격자 · 머리 줄(차트번호 · 총진료비가 든 첫 줄) · 위 꼬리 [조회일] 기간 — readFile merge 모드가 할 일 */
function sheetOf(bytes: Uint8Array): Sheet {
  const grid = readGrid(bytes)
  if (!grid.ok) throw new Error(`읽지 못함: ${grid.code}`)
  const at = grid.value.findIndex((row) => {
    const names = row.map(squash)
    return names.includes('차트번호') && names.includes('총진료비')
  })
  if (at === -1) throw new Error('머리 줄 없음')
  return { grid: grid.value, at, span: spanOf(readLabels(grid.value, at)) }
}

const readBytes = (bytes: Uint8Array, today = TODAY) => {
  const { grid, at, span } = sheetOf(bytes)
  return readPaid(grid, at, span, today)
}
const read = (options: PaidOptions = {}, format: BookFormat = 'biff8', today = TODAY) => readBytes(bookBytes(paidRows(options), format), today)

function rowsOf(result: ReturnType<typeof readPaid>): PaidRow[] {
  if (!result.ok) throw new Error(`받지 못함: ${JSON.stringify(result)}`)
  return result.value.rows
}

/** 머리 줄 · 줄을 손으로 정한 표(위 꼬리 기간 글은 span이 있을 때만) */
function table(header: readonly (string | null)[], lines: readonly Row[], span: string | null = null): Uint8Array {
  const top: Row[] = [['일일수입통계']]
  if (span !== null) top.push([`[조 회 일] ${span}`])
  return bookBytes([...top, [], [...header], ...lines])
}

describe('AC-11104.1 환자별 수납 머리 칸(PAID_HEAD)', () => {
  it('AC-11104.1: 꼭 있는 역할은 차트번호 · 총진료비, 날 칸 이름 후보 다섯, 없어야 하는 칸은 없다', () => {
    expect(PAID_HEAD.need).toStrictEqual(['chart', 'total'])
    expect(PAID_HEAD.roles.chart).toStrictEqual(['차트번호'])
    expect(PAID_HEAD.roles.total).toStrictEqual(['총진료비'])
    expect(PAID_HEAD.roles.day).toStrictEqual(['일자', '수납일', '내원일', '진료일', '날짜'])
    expect(PAID_HEAD.not).toStrictEqual([])
  })

  it('AC-11104.1: 있으면 읽는 칸은 보험구분과 금액 아홉 칸', () => {
    const { chart, total, day, ...rest } = PAID_HEAD.roles
    expect([chart, total, day].every((names) => names.length > 0)).toBe(true)
    expect(Object.values(rest).flat()).toStrictEqual([
      '보험구분', '급여총액', '청구액', '본인부담금', '비급여', '진료수납액', '현금수납액', '카드수납액', '현금영수증수납액',
    ])
  })
})

describe('AC-11104.1 줄마다 차트번호 · 날 · 보험구분 · 금액', () => {
  it('AC-11104.1: 날 칸 있는 하루 파일 → 종류 paid · 덮는 날 = 위 기간 글 · (차트, 날)마다 한 줄', () => {
    expect(read()).toStrictEqual({ ok: true, value: { kind: 'paid', covered: ONE_DAY, rows: [ROW_77, ROW_881] } })
  })

  it.each(['xlsx', 'html'] as const)('AC-11104.1: %s 형식도 같다', (format) => {
    expect(rowsOf(read({}, format))).toStrictEqual([ROW_77, ROW_881])
  })

  it('AC-11104.1: 금액은 쉼표 · 빈칸을 떼고 원 미만을 버린 정수', () => {
    const lines = [{ ...PAID_LINES[0], total: '30,000.9', covered: ' 30 000 ', insurer: 21_000.7, copay: '9000.2', cash: -9_000.5 }]
    expect(rowsOf(read({ lines }))).toStrictEqual([{ ...ROW_77, total: 30_000, covered: 30_000, insurer: 21_000, copay: 9_000, cash: -9_000 }])
  })

  it('AC-11104.1: 차트번호는 글자 그대로(앞 0 지킴 · 앞뒤 빈칸만 뺌), 숫자 칸은 정수 글자', () => {
    const lines = [
      { ...PAID_LINES[0], chart: ' 007 7 ' },
      { ...PAID_LINES[0], chart: 880_079 },
      { ...PAID_LINES[0], chart: '000881' },
    ]
    expect(rowsOf(read({ lines })).map((r) => r.chart)).toStrictEqual(['007 7', '880079', '000881'])
  })

  it('AC-11104.1: 보험구분 · 금액 칸이 없으면 null(총진료비는 꼭 있음)', () => {
    const bytes = table(['일자', '차트번호', '총진료비'], [[DAY, '880077', 30_000]])
    expect(rowsOf(readBytes(bytes))).toStrictEqual([
      { chart: '880077', day: DAY, insurance: null, total: 30_000, covered: null, insurer: null, copay: null, noncovered: null, paid: null, cash: null, card: null, cashReceipt: null },
    ])
  })

  it('AC-11104.1: 칸은 있는데 빈칸이면 그 금액은 null · 보험구분 빈칸도 null', () => {
    const lines = [{ ...PAID_LINES[0], insurance: '  ', noncovered: null, cashReceipt: '' }]
    expect(rowsOf(read({ lines }))).toStrictEqual([{ ...ROW_77, insurance: null, noncovered: null, cashReceipt: null }])
  })

  it.each(['일자', '수납일', '내원일', '진료일', '날짜', ' 내 원 일 '])('AC-11104.1: 날 칸 이름 %s', (name) => {
    const bytes = table([name, '차트번호', '총진료비'], [[DAY, '880077', 30_000]])
    expect(rowsOf(readBytes(bytes)).map((r) => [r.chart, r.day])).toStrictEqual([['880077', DAY]])
  })

  it('AC-11104.1: 날 글자 YYYYMMDD · YYYY.MM.DD · YYYY/MM/DD · 엑셀 날짜 숫자 · 숫자 YYYYMMDD', () => {
    const serial = (Date.UTC(2026, 10, 3) - Date.UTC(1899, 11, 30)) / 86_400_000
    const lines: Row[] = [
      ['20261101', 'a', 1],
      ['2026.11.02', 'b', 1],
      ['2026/11/02 09:30', 'c', 1],
      [serial, 'd', 1],
      [20_261_104, 'e', 1],
    ]
    const result = readBytes(table(['일자', '차트번호', '총진료비'], lines))
    expect(rowsOf(result).map((r) => [r.chart, r.day])).toStrictEqual([
      ['a', '2026-11-01'],
      ['b', '2026-11-02'],
      ['c', '2026-11-02'],
      ['d', '2026-11-03'],
      ['e', '2026-11-04'],
    ])
  })

  it('AC-11104.1: 수진자명 칸은 읽지 않는다(결과에 이름 글자가 없음)', () => {
    const json = JSON.stringify(read())
    for (const text of FAKE_TEXTS.filter((t) => /[가-힣]/.test(t) && t !== '건강보험')) expect(json).not.toContain(text)
  })

  it('AC-11104.1: 한 역할에 칸이 둘(후보 둘 · 같은 이름 두 칸)이면 E-UIS-KIND, columns = 겹친 칸 이름', () => {
    const both = table(['일자', '내원일', '차트번호', '총진료비'], [[DAY, DAY, '880077', 1]], DAY)
    expect(readBytes(both)).toStrictEqual({ ok: false, code: 'E-UIS-KIND', columns: ['일자', '내원일'] })
    const twice = table(['일자', '차트번호', '보험구분', '총진료비', '보험구분'], [[DAY, '880077', '건강보험', 1, '건강보험']], DAY)
    expect(readBytes(twice)).toStrictEqual({ ok: false, code: 'E-UIS-KIND', columns: ['보험구분', '보험구분'] })
  })
})

describe('AC-11104.2 같은 (차트번호, 날) 여러 줄', () => {
  it('AC-11104.2: 금액 칸마다 더하고 보험구분은 첫 줄 값', () => {
    const lines = [
      { ...PAID_LINES[1], insurance: '의료급여' },
      { ...PAID_LINES[2], insurance: '건강보험' },
    ]
    expect(rowsOf(read({ lines }))).toStrictEqual([{ ...ROW_881, insurance: '의료급여' }])
  })

  it('AC-11104.2: 한 줄만 빈칸인 금액은 다른 줄 값 · 모두 빈칸이면 null', () => {
    const lines = [
      { ...PAID_LINES[1], noncovered: null, cashReceipt: null },
      { ...PAID_LINES[2], cashReceipt: null },
    ]
    expect(rowsOf(read({ lines }))).toStrictEqual([{ ...ROW_881, cashReceipt: null }])
  })

  it('AC-11104.2: 날이 다르면 다른 줄 · 줄 차례는 처음 나온 차례', () => {
    const lines = [
      { ...PAID_LINES[0], day: '2026-11-03' },
      { ...PAID_LINES[0], day: '2026-11-02' },
      { ...PAID_LINES[0], day: '2026-11-03', total: 1 },
    ]
    const rows = rowsOf(read({ lines, span: '2026-11-02 ~ 2026-11-03' }))
    expect(rows.map((r) => [r.day, r.total])).toStrictEqual([
      ['2026-11-03', 30_001],
      ['2026-11-02', 30_000],
    ])
  })
})

describe('AC-11104.3 날 칸 · 덮는 날', () => {
  it('AC-11104.3: 날 칸이 없고 위 기간 글이 하루면 그 날이 모든 줄의 날', () => {
    expect(read({ dated: false })).toStrictEqual({ ok: true, value: { kind: 'paid', covered: ONE_DAY, rows: [ROW_77, ROW_881] } })
  })

  it('AC-11104.3: 날 칸이 없고 위 기간 글이 여러 날이면 E-UIS-DATE', () => {
    expect(read({ dated: false, span: '2026-11-01 ~ 2026-11-30' })).toStrictEqual({ ok: false, code: 'E-UIS-DATE' })
  })

  it('AC-11104.3: 날 칸도 기간 글도 없으면 E-UIS-DATE', () => {
    expect(read({ dated: false, span: null })).toStrictEqual({ ok: false, code: 'E-UIS-DATE' })
  })

  it('AC-11104.3: 날 칸이 있고 기간 글이 있으면 덮는 날 = 기간 글(줄이 없는 날도 덮음)', () => {
    const result = read({ span: '2026-11-01 ~ 2026-11-20' })
    expect(result).toStrictEqual({ ok: true, value: { kind: 'paid', covered: { from: '2026-11-01', to: '2026-11-20' }, rows: [ROW_77, ROW_881] } })
  })

  it('AC-11104.3: 날 칸이 있고 기간 글이 없으면 덮는 날 = 줄 날짜 처음~끝', () => {
    const lines = [
      { ...PAID_LINES[0], day: '2026-11-05' },
      { ...PAID_LINES[0], day: '2026-11-02' },
      { ...PAID_LINES[0], day: '2026-11-09' },
    ]
    const result = read({ lines, span: null })
    expect(result.ok && result.value.covered).toStrictEqual({ from: '2026-11-02', to: '2026-11-09' })
  })

  it('AC-11104.3: 날 칸이 있고 기간 글도 줄도 없으면 E-UIS-DATE · 기간 글만 있으면 빈 줄로 그 기간을 덮음', () => {
    expect(read({ lines: [], span: null, total: 'none' })).toStrictEqual({ ok: false, code: 'E-UIS-DATE' })
    expect(read({ lines: [], total: 'none' })).toStrictEqual({ ok: true, value: { kind: 'paid', covered: ONE_DAY, rows: [] } })
  })

  it('AC-11104.3: 기간 글 밖 날짜 줄은 E-UIS-ROW(빈 줄을 뺀 줄 번호)', () => {
    const lines = [PAID_LINES[0], { ...PAID_LINES[0], day: '2026-11-03' }]
    const rows = paidRows({ lines })
    expect(readBytes(bookBytes(rows))).toStrictEqual({ ok: false, code: 'E-UIS-ROW', row: gridRowOf(rows, rows.findIndex((r) => r[0] === '2026-11-03')) })
  })

  it('AC-11104.3: 오늘보다 뒤 날(기간 글 끝 · 줄 날짜)은 E-UIS-FUTURE', () => {
    expect(read({}, 'biff8', '2026-11-01')).toStrictEqual({ ok: false, code: 'E-UIS-FUTURE' })
    expect(read({ dated: false }, 'biff8', '2026-11-01')).toStrictEqual({ ok: false, code: 'E-UIS-FUTURE' })
    expect(read({ span: null }, 'biff8', '2026-11-01')).toStrictEqual({ ok: false, code: 'E-UIS-FUTURE' })
    expect(rowsOf(read({}, 'biff8', DAY))).toHaveLength(2)
  })
})

describe('AC-11104.4 건너뛰는 줄 · 못 읽는 줄', () => {
  it('AC-11104.4: 소계 · 합계 줄 · 되풀이 머리 줄 · 빈 줄은 건너뛴다', () => {
    const result = read({ subtotals: true, repeatEvery: 1, blankEvery: 1 })
    expect(rowsOf(result)).toStrictEqual([ROW_77, ROW_881])
  })

  it('AC-11104.4: 날 칸 없는 판의 합계 줄(차트번호 칸에 합계)도 건너뛴다', () => {
    expect(rowsOf(read({ dated: false }))).toStrictEqual([ROW_77, ROW_881])
  })

  it('AC-11104.4: 보험구분 칸에 합계 · 소계(빈칸 섞임)가 든 줄도 건너뛴다', () => {
    const lines = [...PAID_LINES, { chart: '880077', insurance: ' 소 계 ', total: 1 }, { chart: '880077', insurance: '합계', total: 2 }]
    expect(rowsOf(read({ lines, dated: false }))).toStrictEqual([ROW_77, ROW_881])
  })

  it('AC-11104.4: 차트번호가 빈 줄은 건너뛴다', () => {
    const lines = [...PAID_LINES, { chart: null, total: 5_000 }, { chart: '   ', total: 5_000 }]
    expect(rowsOf(read({ lines, dated: false }))).toStrictEqual([ROW_77, ROW_881])
  })

  it.each([
    ['총진료비 글자', { total: '3만' }],
    ['총진료비 빈칸', { total: null }],
    ['비급여 글자', { noncovered: '오류' }],
    ['현금 글자', { cash: '1.2.3' }],
    ['안전한 정수 밖', { card: 1e20 }],
  ])('AC-11104.4: 금액 %s → E-UIS-ROW(빈 줄을 뺀 줄 번호)', (_, change) => {
    const lines = [PAID_LINES[0], { ...PAID_LINES[1], ...change }, PAID_LINES[2]]
    const rows = paidRows({ lines, blankEvery: 1 })
    const at = rows.findIndex((r) => r[1] === '000881')
    expect(readBytes(bookBytes(rows))).toStrictEqual({ ok: false, code: 'E-UIS-ROW', row: gridRowOf(rows, at) })
  })

  it.each([
    ['못 읽는 날', { day: '11월 2일' }],
    ['날 빈칸', { day: null }],
  ])('AC-11104.4: %s → E-UIS-ROW', (_, change) => {
    const lines = [PAID_LINES[0], { ...PAID_LINES[1], ...change }]
    const rows = paidRows({ lines })
    const at = rows.findIndex((r) => r[1] === '000881')
    expect(readBytes(bookBytes(rows))).toStrictEqual({ ok: false, code: 'E-UIS-ROW', row: gridRowOf(rows, at) })
  })

  it('AC-11104.4: 차트번호가 정수가 아닌 숫자면 E-UIS-ROW', () => {
    const lines = [{ ...PAID_LINES[0], chart: 880.5 }]
    const rows = paidRows({ lines })
    expect(readBytes(bookBytes(rows))).toMatchObject({ ok: false, code: 'E-UIS-ROW' })
  })
})

describe('AC-11104 가짜 의사랑 한 달(TASK-2 생성기)', () => {
  const month = makeFakeUisarang()
  const paidFiles = month.files.filter((f) => f.kind === 'paid')
  const totalOf = (rows: readonly PaidRow[]) => rows.reduce((sum, r) => sum + r.total, 0)

  it('AC-11104.1 · AC-11104.2: 날 칸 있는 한 달 파일 → 내원마다 한 줄(하루 두 줄 수납은 합침) · 날마다 총진료비 = 정답', () => {
    const file = paidFiles.find((f) => f.dated === true)!
    const result = readBytes(file.bytes, UIS_FAKE_TODAY)
    expect(result.ok && result.value.covered).toStrictEqual({ ...UIS_FAKE_MONTH })
    const rows = rowsOf(result)
    expect(month.answer.counts.twoPayRows).toBeGreaterThan(0)
    expect(rows).toHaveLength(month.answer.counts.visits)
    for (const day of month.answer.days) expect([day.day, totalOf(rows.filter((r) => r.day === day.day))]).toStrictEqual([day.day, day.total])
    expect(rows.filter((r) => r.chart.startsWith('0')).length).toBeGreaterThan(0)
  })

  it('AC-11104.3: 날 칸 없는 하루 파일들 → 덮는 날 = 그 하루 · 총진료비 = 정답', () => {
    const daily = paidFiles.filter((f) => f.dated === false)
    expect(daily).toHaveLength(month.answer.days.length)
    for (const file of daily) {
      const result = readBytes(file.bytes, UIS_FAKE_TODAY)
      expect(result.ok && result.value.covered).toStrictEqual(file.span)
      const rows = rowsOf(result)
      expect(new Set(rows.map((r) => r.day))).toStrictEqual(new Set([file.span!.from]))
      expect(totalOf(rows)).toBe(month.answer.days.find((d) => d.day === file.span!.from)!.total)
    }
  })

  it('AC-11104.1: 결과에 이름 · 주민번호 · 전화 · 주소가 없다', () => {
    const json = JSON.stringify(paidFiles.map((f) => readBytes(f.bytes, UIS_FAKE_TODAY)))
    for (const text of [...month.people.names, ...month.people.rrns, ...month.people.phones, ...month.people.addresses]) expect(json).not.toContain(text)
  })
})

it('AC-11104.1: 머리 줄 이름은 testBooks PAID_HEADER 짐작과 맞는다', () => {
  expect(PAID_HEADER.filter((name) => Object.values(PAID_HEAD.roles).flat().includes(name))).toHaveLength(PAID_HEADER.length - 1) // 수진자명만 빠짐
})
