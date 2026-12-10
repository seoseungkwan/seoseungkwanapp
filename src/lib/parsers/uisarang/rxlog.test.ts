import { describe, expect, it } from 'vitest'
import { readGrid } from '@/lib/parsers/common'
import type { Cell, Grid } from '@/types/parse'
import type { DateRange } from '@/types/dates'
import type { RxlogRow } from '@/types/uisMerge'
import { makeFakeUisarang, UIS_FAKE_MONTH, UIS_FAKE_TODAY } from '../../../../fixtures/make-fake-uisarang'
import { findRoles, squash } from './cells'
import { readRxlog, RXLOG_HEAD } from './rxlog'
import {
  bookBytes,
  FAKE_TEXTS,
  gridRowOf,
  lineOf,
  RXLOG_HEADER,
  RXLOG_LINES,
  rxlogRows,
  TODAY,
  type BookFormat,
  type Row,
} from './testBooks'

// 처방 기록(특정처방병명 기록) 읽기(specs/uis-merge design.md §2-2 · §2-3, TASK-3).
// 엑셀은 testBooks 꾸러미 · TASK-2 생성기로 메모리에서 만들고 readGrid로 읽은 격자를 넣는다(파일 하나 읽기 길과 같은 격자)

const TWO_DAYS: DateRange = { from: '2026-11-02', to: '2026-11-03' }

function gridOf(rows: readonly Row[], format: BookFormat = 'biff8'): Grid {
  const read = readGrid(bookBytes(rows, format))
  if (!read.ok) throw new Error(read.code)
  return read.value
}

/** 머리 줄 차례: 그 이름 칸이 든 첫 줄 */
function atOf(grid: Grid, name: string): number {
  const at = grid.findIndex((row) => row.some((cell) => squash(cell) === squash(name)))
  if (at === -1) throw new Error(`머리 줄 없음: ${name}`)
  return at
}

function readRows(rows: readonly Row[], period: DateRange | null = TWO_DAYS, head = '사용자코드', today = TODAY) {
  const grid = gridOf(rows)
  return readRxlog(grid, atOf(grid, head), period, today)
}

function rowsOf(result: ReturnType<typeof readRxlog>): RxlogRow[] {
  if (!result.ok) throw new Error(`받지 않음: ${result.code}`)
  return result.value.rows
}

/** 머리 칸 이름 → 값으로 처방 기록 표(위 꼬리 · 머리 줄 · 몸통) */
function tableOf(header: readonly (string | null)[], lines: ReadonlyArray<Readonly<Record<string, Cell>>>, top: Row[] = [['특정처방병명 기록'], ['[기 간] 2026-11-02 ~ 2026-11-03'], []]): Row[] {
  return [...top, [...header], ...lines.map((values) => lineOf(header, values))]
}

const EXPECTED: readonly RxlogRow[] = [
  { chart: '880077', day: '2026-11-02', code: 'PT01', name: '물리치료 표층열', doctor: '원장 A', first: true, room: '원장 A', patient: '홍길동' },
  { chart: '880077', day: '2026-11-02', code: 'IN03', name: '관절강내주사', doctor: '원장 A', first: true, room: '원장 A', patient: '홍길동' },
  { chart: '000881', day: '2026-11-02', code: 'MT30', name: '도수치료 30분', doctor: '원장 B', first: false, room: '원장 B', patient: '김가짜' },
  { chart: '880079', day: '2026-11-03', code: 'ES1', name: '체외충격파 1000타', doctor: '원장 B', first: null, room: '원장 B', patient: '이가명' },
  { chart: '880077', day: '2026-11-03', code: 'PT01', name: '물리치료 표층열', doctor: '원장 A', first: false, room: '원장 A', patient: '홍길동' },
]

describe('RXLOG_HEAD — 종류 표에 넣을 역할 후보 · 없어야 하는 칸', () => {
  it('AC-11103.1: 역할 후보는 명세 표 그대로, 알아보는 데 꼭 있는 역할은 차트 · 코드, 없어야 하는 칸은 외래/입원 · 총액', () => {
    expect(RXLOG_HEAD.roles).toEqual({
      chart: ['차트번호', '차트'],
      code: ['사용자코드', '처방코드', '코드'],
      day: ['내원일', '진료일', '처방일', '처방일자', '일자'],
      name: ['처방명', '처방명칭', '명칭'],
      doctor: ['진료의', '주치의', '진료의사'],
      first: ['초/재진', '초재진', '초재진구분'],
      room: ['진료실'],
      patient: ['수진자명', '성명', '환자명'],
    })
    expect(RXLOG_HEAD.need).toEqual(['chart', 'code'])
    expect(RXLOG_HEAD.not).toEqual(['외래/입원', '총액'])
  })

  it('AC-11103.1: 가짜 처방 기록 머리 줄에서 모든 역할 칸을 하나씩 찾는다', () => {
    const hits = findRoles(RXLOG_HEADER, RXLOG_HEAD.roles)
    expect(Object.values(hits).every((hit) => typeof hit === 'number')).toBe(true)
  })
})

describe('AC-11103.1 처방 기록 줄 읽기', () => {
  it('AC-11103.1: 줄마다 (차트번호, 내원일, 사용자코드)와 처방명 · 진료의 · 초/재진 · 진료실 · 수진자명을 읽는다', () => {
    const result = readRows(rxlogRows())
    expect(result).toEqual({ ok: true, value: { kind: 'rxlog', covered: TWO_DAYS, rows: EXPECTED } })
  })

  it('AC-11103.1: HTML로 저장한 엑셀(의사랑 엑셀출력 꼴)도 같다', () => {
    const grid = gridOf(rxlogRows(), 'html')
    expect(rowsOf(readRxlog(grid, atOf(grid, '사용자코드'), TWO_DAYS, TODAY))).toEqual(EXPECTED)
  })

  const DEFAULTS: Readonly<Record<keyof typeof RXLOG_HEAD.roles, string>> = {
    day: '내원일',
    chart: '차트번호',
    patient: '수진자명',
    code: '사용자코드',
    name: '처방명',
    doctor: '진료의',
    first: '초/재진',
    room: '진료실',
  }
  const ROLE_VALUES: Readonly<Record<keyof typeof RXLOG_HEAD.roles, Cell>> = {
    day: '2026-11-02',
    chart: '880077',
    patient: '홍길동',
    code: 'PT01',
    name: '물리치료 표층열',
    doctor: '원장 A',
    first: '초진',
    room: '제1진료실',
  }
  const EXPECTED_ROLE: RxlogRow = { chart: '880077', day: '2026-11-02', code: 'PT01', name: '물리치료 표층열', doctor: '원장 A', first: true, room: '제1진료실', patient: '홍길동' }
  const CANDIDATES = (Object.keys(RXLOG_HEAD.roles) as Array<keyof typeof RXLOG_HEAD.roles>).flatMap((role) =>
    RXLOG_HEAD.roles[role].map((name) => [role, name] as const),
  )

  it.each(CANDIDATES)('AC-11103.1: 역할 %s의 칸 이름이 %s여도 읽는다', (role, name) => {
    const names = { ...DEFAULTS, [role]: name }
    const header = Object.values(names)
    const values = Object.fromEntries((Object.keys(names) as Array<keyof typeof names>).map((r) => [names[r], ROLE_VALUES[r]]))
    expect(rowsOf(readRows(tableOf(header, [values]), TWO_DAYS, names.code))).toEqual([EXPECTED_ROLE])
  })

  it('AC-11103.1: 칸 이름 비교는 빈칸을 뺀다(squash)', () => {
    const header = [' 내 원 일 ', '차 트 번 호', '사용자 코드', '처 방 명', '진료 의', '초 / 재진', '진 료 실', '수진자 명']
    const rows = tableOf(header, [
      { ' 내 원 일 ': '2026-11-02', '차 트 번 호': '880077', '사용자 코드': 'PT01', '처 방 명': '물리치료 표층열', '진료 의': '원장 A', '초 / 재진': '초진', '진 료 실': '제1진료실', '수진자 명': '홍길동' },
    ])
    expect(rowsOf(readRows(rows, TWO_DAYS, '사용자코드'))).toEqual([EXPECTED_ROLE])
  })

  it('AC-11103.1: 있으면 읽는 칸이 없으면 null이다', () => {
    const rows = tableOf(['내원일', '차트번호', '사용자코드'], [{ 내원일: '2026-11-02', 차트번호: '880077', 사용자코드: 'PT01' }])
    expect(rowsOf(readRows(rows))).toEqual([
      { chart: '880077', day: '2026-11-02', code: 'PT01', name: null, doctor: null, first: null, room: null, patient: null },
    ])
  })

  it('AC-11103.1: 있으면 읽는 칸이 빈칸이면 null, 숫자 칸은 글자로', () => {
    const rows = tableOf(RXLOG_HEADER, [{ 내원일: '2026-11-02', 차트번호: '880077', 사용자코드: 1001, 처방명: '  ', 진료의: null, 진료실: 2 }])
    expect(rowsOf(readRows(rows))).toEqual([
      { chart: '880077', day: '2026-11-02', code: '1001', name: null, doctor: null, first: null, room: '2', patient: null },
    ])
  })
})

describe('AC-11103.2 같은 (차트번호, 내원일, 사용자코드) · 차트번호 · 내원일 글자', () => {
  it('AC-11103.2: 같은 (차트번호, 내원일, 사용자코드) 여러 줄은 한 줄(먼저 나온 줄)이다', () => {
    expect(RXLOG_LINES).toHaveLength(6)
    const rows = rowsOf(readRows(rxlogRows()))
    expect(rows).toHaveLength(5)
    const twice = tableOf(RXLOG_HEADER, [
      { 내원일: '2026-11-02', 차트번호: '880077', 사용자코드: 'PT01', 처방명: '앞 줄', '초/재진': '초진' },
      { 내원일: '20261102', 차트번호: ' 880077 ', 사용자코드: ' PT01 ', 처방명: '뒤 줄', '초/재진': '재진' },
    ])
    expect(rowsOf(readRows(twice))).toEqual([
      { chart: '880077', day: '2026-11-02', code: 'PT01', name: '앞 줄', doctor: null, first: true, room: null, patient: null },
    ])
  })

  it('AC-11103.2: 차트번호는 글자 그대로(앞 0 지킴, 앞뒤 빈칸만 뺌), 숫자 칸은 정수 글자로', () => {
    const rows = tableOf(RXLOG_HEADER, [
      { 내원일: '2026-11-02', 차트번호: '000881', 사용자코드: 'A' },
      { 내원일: '2026-11-02', 차트번호: '  000882 ', 사용자코드: 'A' },
      { 내원일: '2026-11-02', 차트번호: 880079, 사용자코드: 'A' },
      { 내원일: '2026-11-02', 차트번호: 'A-12', 사용자코드: 'A' },
    ])
    expect(rowsOf(readRows(rows)).map((row) => row.chart)).toEqual(['000881', '000882', '880079', 'A-12'])
  })

  it.each<[string, Cell]>([
    ['YYYY-MM-DD', '2026-11-02'],
    ['YYYYMMDD', '20261102'],
    ['YYYY.MM.DD', '2026.11.02'],
    ['YYYY/MM/DD', '2026/11/02'],
    ['엑셀 날짜 숫자', 46328],
    ['숫자 칸에 든 YYYYMMDD', 20261102],
  ])('AC-11103.2: 내원일 %s → 2026-11-02', (_, day) => {
    const rows = tableOf(RXLOG_HEADER, [{ 내원일: day, 차트번호: '880077', 사용자코드: 'PT01' }])
    expect(rowsOf(readRows(rows)).map((row) => row.day)).toEqual(['2026-11-02'])
  })
})

describe('AC-11103.3 초/재진', () => {
  it.each<[Cell, boolean | null]>([
    ['초진', true],
    [' 초진 ', true],
    ['초진(90일)', true],
    ['재진', false],
    ['재진 ', false],
    [null, null],
    ['', null],
    ['신환', null],
    [1, null],
  ])('AC-11103.3: 초/재진 칸 %j → %j', (visit, first) => {
    const rows = tableOf(RXLOG_HEADER, [{ 내원일: '2026-11-02', 차트번호: '880077', 사용자코드: 'PT01', '초/재진': visit }])
    expect(rowsOf(readRows(rows)).map((row) => row.first)).toEqual([first])
  })
})

describe('AC-11103.4 칸 모양 · 못 읽는 줄 · 건너뛰는 줄', () => {
  const line = { 내원일: '2026-11-02', 차트번호: '880077', 사용자코드: 'PT01' }

  it('AC-11103.4: 차트번호 · 코드 칸은 있는데 날 칸이 없으면 E-UIS-RXLOG-SHAPE(빠진 칸 이름)', () => {
    const rows = tableOf(['차트번호', '수진자명', '사용자코드', '처방명'], [{ 차트번호: '880077', 사용자코드: 'PT01' }])
    expect(readRows(rows)).toEqual({ ok: false, code: 'E-UIS-RXLOG-SHAPE', columns: ['내원일'] })
  })

  it.each<[string, (string | null)[], string, string[]]>([
    ['날 칸 둘(후보 둘)', ['내원일', '진료일', '차트번호', '사용자코드'], '사용자코드', ['내원일', '진료일']],
    ['차트 칸 둘(같은 이름)', ['내원일', '차트번호', '차트번호', '사용자코드'], '사용자코드', ['차트번호']],
    ['코드 칸 둘', ['내원일', '차트번호', '사용자코드', '처방코드'], '사용자코드', ['사용자코드', '처방코드']],
    ['있으면 읽는 역할도 칸 둘이면', ['내원일', '차트번호', '사용자코드', '처방명', '명칭'], '사용자코드', ['처방명', '명칭']],
    ['이름 칸 둘', ['내원일', '차트번호', '성명', '사용자코드', '환자명'], '사용자코드', ['성명', '환자명']],
  ])('AC-11103.4: 한 역할에 칸이 둘 이상이면 E-UIS-RXLOG-SHAPE — %s', (_, header, head, columns) => {
    const rows = tableOf(header, [line])
    expect(readRows(rows, TWO_DAYS, head)).toEqual({ ok: false, code: 'E-UIS-RXLOG-SHAPE', columns })
  })

  it('AC-11103.4: 차트 · 코드 칸이 없어도(알아보기 밖 길) E-UIS-RXLOG-SHAPE', () => {
    expect(readRows(tableOf(['내원일', '사용자코드'], [line]), TWO_DAYS, '사용자코드')).toEqual({ ok: false, code: 'E-UIS-RXLOG-SHAPE', columns: ['차트번호'] })
    expect(readRows(tableOf(['내원일', '차트번호'], [line]), TWO_DAYS, '차트번호')).toEqual({ ok: false, code: 'E-UIS-RXLOG-SHAPE', columns: ['사용자코드'] })
  })

  it.each<[string, Readonly<Record<string, Cell>>]>([
    ['날을 못 읽음', { 내원일: '어제', 차트번호: '880077', 사용자코드: 'PT01' }],
    ['없는 날', { 내원일: '2026-11-31', 차트번호: '880077', 사용자코드: 'PT01' }],
    ['날 빈칸', { 내원일: null, 차트번호: '880077', 사용자코드: 'PT01' }],
    ['차트번호 빈칸', { 내원일: '2026-11-02', 차트번호: '  ', 사용자코드: 'PT01' }],
    ['차트번호가 소수', { 내원일: '2026-11-02', 차트번호: 880.5, 사용자코드: 'PT01' }],
    ['코드 빈칸', { 내원일: '2026-11-02', 차트번호: '880077', 사용자코드: null, 처방명: '물리치료 표층열' }],
  ])('AC-11103.4: 날 · 차트 · 코드 가운데 하나를 못 읽는 줄은 E-UIS-ROW(빈 줄을 뺀 줄 번호) — %s', (_, bad) => {
    const lines = [line, line, line].map((l) => lineOf(RXLOG_HEADER, l))
    const body: Row[] = [lines[0], [], lineOf(RXLOG_HEADER, bad), lines[1]]
    const rows: Row[] = [['특정처방병명 기록'], ['[기 간] 2026-11-02 ~ 2026-11-03'], [], [...RXLOG_HEADER], ...body]
    expect(readRows(rows)).toEqual({ ok: false, code: 'E-UIS-ROW', row: gridRowOf(rows, 6) })
  })

  it('AC-11103.4: 빈 줄 · 다시 나온 머리 줄 · 합계 줄은 건너뛴다', () => {
    const rows = [
      ...rxlogRows({ repeatEvery: 2, blankEvery: 1 }),
      lineOf(RXLOG_HEADER, { 내원일: '합계', 사용자코드: 6 }),
      lineOf(RXLOG_HEADER, { 차트번호: '합 계', 처방명: '6건' }),
    ]
    expect(rowsOf(readRows(rows))).toEqual(EXPECTED)
  })

  it('AC-11103.4: 격자에 빈 줄이 남아 있어도(readGrid 밖 길) 건너뛰고, 줄 번호는 빈 줄을 뺀 차례다', () => {
    const header = [...RXLOG_HEADER]
    const grid: Grid = [['특정처방병명 기록'], header, [], [null, null], lineOf(header, line), [], lineOf(header, { ...line, 내원일: '어제' })]
    expect(readRxlog(grid, 1, TWO_DAYS, TODAY)).toEqual({ ok: false, code: 'E-UIS-ROW', row: 4 })
  })
})

describe('AC-11103.5 덮는 날 · 오늘 뒤 · 날 없음', () => {
  const lines = [
    { 내원일: '2026-11-05', 차트번호: '880077', 사용자코드: 'PT01' },
    { 내원일: '2026-11-03', 차트번호: '880078', 사용자코드: 'PT01' },
    { 내원일: '2026-11-09', 차트번호: '880079', 사용자코드: 'PT01' },
  ]

  it('AC-11103.5: 위 꼬리 기간 글이 있으면 덮는 날은 그 기간이다(줄 날짜가 더 좁아도)', () => {
    const period = { from: '2026-11-01', to: '2026-11-15' }
    const result = readRows(tableOf(RXLOG_HEADER, lines), period)
    expect(result.ok ? result.value.covered : null).toEqual(period)
  })

  it('AC-11103.5: 기간 글이 없으면 줄 날짜의 처음 ~ 끝이다', () => {
    const result = readRows(tableOf(RXLOG_HEADER, lines, [['특정처방병명 기록'], []]), null)
    expect(result.ok ? result.value.covered : null).toEqual({ from: '2026-11-03', to: '2026-11-09' })
  })

  it('AC-11103.5: 기간 글이 있고 줄이 하나도 없으면 그 기간을 0줄로 덮는다', () => {
    const period = { from: '2026-11-02', to: '2026-11-02' }
    expect(readRows(tableOf(RXLOG_HEADER, []), period)).toEqual({ ok: true, value: { kind: 'rxlog', covered: period, rows: [] } })
  })

  it('AC-11103.5: 줄이 하나도 없고 기간 글도 없으면 E-UIS-DATE', () => {
    expect(readRows(tableOf(RXLOG_HEADER, []), null)).toEqual({ ok: false, code: 'E-UIS-DATE' })
    const onlyTotal = tableOf(RXLOG_HEADER, [{ 내원일: '합계', 사용자코드: 0 }])
    expect(readRows(onlyTotal, null)).toEqual({ ok: false, code: 'E-UIS-DATE' })
  })

  it('AC-11103.5: 기간 글 끝이 오늘 뒤면 E-UIS-FUTURE(그 기간과 함께), 오늘까지는 받는다', () => {
    const rows = tableOf(RXLOG_HEADER, [lines[0]])
    expect(readRows(rows, { from: '2026-11-01', to: '2026-11-28' }, '사용자코드', '2026-11-27')).toEqual({
      ok: false,
      code: 'E-UIS-FUTURE',
      span: { from: '2026-11-01', to: '2026-11-28' },
    })
    expect(readRows(rows, { from: '2026-11-01', to: '2026-11-27' }, '사용자코드', '2026-11-27').ok).toBe(true)
  })

  it('AC-11103.5: 기간 글이 없고 줄 날짜에 오늘 뒤 날이 있으면 E-UIS-FUTURE(줄 날짜 처음 ~ 끝과 함께)', () => {
    const rows = tableOf(RXLOG_HEADER, lines, [['특정처방병명 기록'], []])
    expect(readRows(rows, null, '사용자코드', '2026-11-08')).toEqual({ ok: false, code: 'E-UIS-FUTURE', span: { from: '2026-11-03', to: '2026-11-09' } })
    expect(readRows(rows, null, '사용자코드', '2026-11-09').ok).toBe(true)
  })

  it('AC-11103.5: 위 기간 글 밖 날의 줄은 덮는 날과 맞지 않아 E-UIS-ROW(그 줄 번호)', () => {
    const rows = tableOf(RXLOG_HEADER, lines)
    expect(readRows(rows, { from: '2026-11-01', to: '2026-11-07' })).toEqual({ ok: false, code: 'E-UIS-ROW', row: gridRowOf(rows, 6) })
  })
})

describe('AC-11103.6 수진자명은 줄의 patient 칸에만', () => {
  const NAMES = FAKE_TEXTS.filter((text) => ['홍길동', '김가짜', '이가명'].includes(text))

  it('AC-11103.6: 읽은 답에서 patient 칸을 빼면 지어낸 이름이 어디에도 없다', () => {
    const result = readRows(rxlogRows())
    const rows = rowsOf(result)
    expect(new Set(rows.map((row) => row.patient))).toEqual(new Set(NAMES))
    const without = JSON.stringify({ ...result, value: { ...(result.ok ? result.value : {}), rows: rows.map((row) => ({ ...row, patient: null })) } })
    for (const name of NAMES) expect(without).not.toContain(name)
  })

  it('AC-11103.6: 받지 않은 답(칸 모양 · 못 읽는 줄 · 오늘 뒤 · 날 없음)에는 환자 글자가 없다', () => {
    const named = { 내원일: '어제', 차트번호: '880077', 사용자코드: 'PT01', 수진자명: '홍길동' }
    const answers = [
      readRows(tableOf(['차트번호', '수진자명', '사용자코드'], [named])),
      readRows(tableOf(RXLOG_HEADER, [named])),
      readRows(tableOf(RXLOG_HEADER, [{ ...named, 내원일: '2026-12-01' }], [['특정처방병명 기록'], []]), null),
      readRows(tableOf(RXLOG_HEADER, []), null),
    ]
    expect(answers.map((a) => (a.ok ? 'ok' : a.code))).toEqual(['E-UIS-RXLOG-SHAPE', 'E-UIS-ROW', 'E-UIS-FUTURE', 'E-UIS-DATE'])
    const text = JSON.stringify(answers)
    for (const fake of ['홍길동', '880077', 'PT01']) expect(text).not.toContain(fake)
  })
})

describe('가짜 의사랑 한 달(TASK-2 생성기)의 처방 기록', () => {
  it('AC-11103.1 · AC-11103.2: 한 달 파일을 모두 읽고, 같은 줄은 하나로 · 앞 0 차트번호 · 초/재진 빈칸을 지킨다', () => {
    const month = makeFakeUisarang()
    const file = month.files.find((f) => f.kind === 'rxlog')
    if (file === undefined || file.span === null) throw new Error('처방 기록 파일 없음')
    const read = readGrid(file.bytes)
    if (!read.ok) throw new Error(read.code)
    const result = readRxlog(read.value, atOf(read.value, '사용자코드'), file.span, UIS_FAKE_TODAY)
    const rows = rowsOf(result)
    const { counts, rx } = month.answer
    expect(result.ok ? result.value.covered : null).toEqual(UIS_FAKE_MONTH)
    expect(counts.dupRxlog).toBeGreaterThan(0)
    expect(rows).toHaveLength(counts.rxRows)
    expect(new Set(rows.map((row) => `${row.chart}|${row.day}|${row.code}`)).size).toBe(counts.rxRows)
    expect([...new Set(rows.map((row) => row.code))].sort()).toEqual(rx.map((r) => r.code).sort())
    expect(rows.some((row) => row.chart.startsWith('0'))).toBe(counts.zeroCharts > 0)
    expect(new Set(rows.filter((row) => row.first === null).map((row) => `${row.chart}|${row.day}`)).size).toBe(counts.blankVisit)
    expect(rows.every((row) => row.day >= UIS_FAKE_MONTH.from && row.day <= UIS_FAKE_MONTH.to)).toBe(true)
  })
})
