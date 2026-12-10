import { beforeAll, describe, expect, it } from 'vitest'
import { AGE_BANDS, NO_BIRTH } from '@/lib/analytics/patientMix'
import { readGrid } from '@/lib/parsers/common'
import { toRegion } from '@/lib/parsers/region'
import { validateUisAgePayload } from '@/lib/payload/uisarang'
import type { DateRange } from '@/types/dates'
import type { Cell } from '@/types/parse'
import type { UisAgePayload, UisFileResult } from '@/types/uisarang'
import type { PersonRow } from '@/types/uisMerge'
import { makeFakeUisarang, UIS_FAKE_MONTH, UIS_FAKE_TODAY, type UisFakeMonth } from '../../../../fixtures/make-fake-uisarang'
import { findRoles, type Sheet } from './cells'
import { columnIndex, findHeader, READ_COLUMNS } from './kind'
import { readLabels, spanOf } from './labels'
import { readUisFile } from './readFile'
import {
  bookBytes,
  FAKE_TEXTS,
  gridRowOf,
  PATIENT_LINES,
  PATIENTS_DATED_HEADER,
  PATIENTS_HEADER,
  patientRows,
  TODAY,
  type PatientLine,
  type PatientsOptions,
  type Row,
} from './testBooks'
import { AGE_ROWS, ageBandOf, PEOPLE_EXTRA_HEAD, readVisitPeopleMerge } from './visitPatients'

// 내원일별 아래쪽 표 → 그날 나이대 수(design.md §4-4). 환자 글자는 모두 지어낸 것이다

const DAY = '2026-11-03'
const BANDS = [...AGE_BANDS, NO_BIRTH]
// testBooks PATIENT_LINES 열일곱 줄(그날 만 나이): 9 · 11·19 · 20·21 · 36 · 41 · 50 · 60 · 70 · 81·126·226 · 없음 넷
const PAYLOAD: UisAgePayload = {
  v: 1,
  patients: 17,
  newPatients: 3,
  bands: [1, 2, 2, 1, 1, 1, 1, 1, 3, 4],
  newBands: [0, 1, 0, 1, 0, 0, 0, 0, 1, 0],
}

function payloadOf(result: UisFileResult): UisAgePayload {
  if (result.status !== 'read' || result.read.kind !== 'visitPatients') throw new Error(`받지 못함: ${JSON.stringify(result)}`)
  return result.read.payload
}
const read = (options: PatientsOptions = {}) => readUisFile(bookBytes(patientRows(options)), TODAY)
const ages = (options: PatientsOptions = {}) => payloadOf(read(options))
const one = (rrn: PatientLine['rrn'], isNew = false): PatientLine => ({ chart: '880100', rrn, isNew })
const bandOf = (payload: UisAgePayload) => BANDS[payload.bands.findIndex((n) => n > 0)]

describe('AC-8806.1 차트번호가 1~12자리 숫자인 줄 = 환자 줄 · 신규환자 칸 신규 = 신환', () => {
  it('AC-8806.1: 열일곱 줄', () => {
    expect(PATIENT_LINES).toHaveLength(PAYLOAD.patients)
    expect(read()).toStrictEqual({ status: 'read', read: { kind: 'visitPatients', span: { from: DAY, to: DAY, unit: 'day' }, payload: PAYLOAD } })
  })

  it('AC-8806.1: 차트번호가 숫자 칸이어도 · 앞 0이 있어도 환자 줄', () => {
    expect(ages({ lines: [{ chart: 880101, rrn: null }, { chart: '000123', rrn: null, isNew: true }, { chart: '1', rrn: null }] })).toMatchObject({ patients: 3, newPatients: 1 })
  })

  it('AC-8806.1: 차트번호가 숫자 1~12자리가 아닌 줄(합계·쪽·13자리·글자)은 세지 않는다', () => {
    const lines: PatientLine[] = [one('900101-1234567'), { chart: '1234567890123', rrn: null }, { chart: '가1234', rrn: null }, { chart: '합계', rrn: null }, { chart: null, rrn: '900101-1234567' }, { chart: '12.5', rrn: null }]
    expect(ages({ lines })).toMatchObject({ patients: 1 })
  })

  it('AC-8806.1: 신규환자 칸은 빈칸을 빼고 신규일 때만', () => {
    const payload = ages({ lines: [{ chart: '1', rrn: null, newText: ' 신 규 ' }, { chart: '2', rrn: null, newText: '재진' }, { chart: '3', rrn: null, newText: '신규아님' }] })
    expect(payload).toMatchObject({ patients: 3, newPatients: 1 })
  })

  it('AC-8806.1: 환자 줄이 없으면 E-UIS-ROW', () => {
    expect(read({ lines: [] })).toStrictEqual({ status: 'refused', code: 'E-UIS-ROW', kind: 'visitPatients', span: { from: DAY, to: DAY } })
  })
})

describe('AC-8806.2 주민등록번호 앞 일곱 자 → 그날 만 나이 10살 띠', () => {
  it.each([
    ['900101-1234567', '30대'], // 1990-01-01 → 36
    ['161104-4123456', '10세 미만'], // 2016-11-04 → 9(생일 전날)
    ['151103-3123456', '10대'], // 2015-11-03 → 11(생일 날)
    ['061104-4123456', '10대'], // 2006-11-04 → 19
    ['051103-3123456', '20대'], // 2005-11-03 → 21
    ['560505-5123456', '70대'], // 5 → 1900년대
    ['010203-7123456', '20대'], // 7 → 2000년대
    ['760607-6123456', '50대'], // 6 → 1900년대
    ['450101-1******', '80세 이상'], // 뒤가 가려져도 앞 일곱 자로
    ['991231-9123456', '80세 이상'], // 9 → 1800년대
    ['000101-0123456', '80세 이상'], // 0 → 1800년대
    ['850505 2123456', '40대'], // 빈칸을 뗀다
    ['8505052123456', '40대'], // 붙여 쓴 13자리
    [9001011234567, '30대'], // 숫자 칸
    [null, NO_BIRTH],
    ['', NO_BIRTH],
    ['*******-*******', NO_BIRTH],
    ['901301-1234567', NO_BIRTH], // 없는 날
    ['270101-3123456', NO_BIRTH], // 그날 뒤 생일
    ['90010', NO_BIRTH],
  ] as const)('AC-8806.2: %j → %s', (rrn, band) => {
    const payload = ages({ lines: [one(rrn)] })
    expect(payload.patients).toBe(1)
    expect(bandOf(payload)).toBe(band)
  })

  it('AC-8806.2: 신환은 newBands의 같은 띠에도 센다', () => {
    expect(ages({ lines: [one('900101-1234567', true)] })).toStrictEqual({
      v: 1,
      patients: 1,
      newPatients: 1,
      bands: [0, 0, 0, 1, 0, 0, 0, 0, 0, 0],
      newBands: [0, 0, 0, 1, 0, 0, 0, 0, 0, 0],
    })
  })
})

describe('AC-11112.3 · AC-8806.2 나이대 규칙은 한 곳(ageBandOf) — 옛 칸 · 합치기 모드 · 합치기 저장 계획이 같은 함수를 쓴다', () => {
  it('AC-11112.3 · AC-8806.2: ageBandOf(생년월일, 그날) = 그날 만 나이 10살 띠 자리, 80살 넘으면 마지막 띠, 생년월일 없음 · 그날 뒤면 열째 칸', () => {
    expect(AGE_ROWS).toBe(BANDS.length)
    expect(ageBandOf(null, DAY)).toBe(AGE_BANDS.length)
    expect(ageBandOf('2026-11-04', DAY)).toBe(AGE_BANDS.length) // 그날 뒤 생년월일
    expect(ageBandOf(DAY, DAY)).toBe(0)
    expect(ageBandOf('2016-11-04', DAY)).toBe(0) // 만 9살(생일 하루 전)
    expect(ageBandOf('2016-11-03', DAY)).toBe(1) // 만 10살
    expect(ageBandOf('1986-11-03', DAY)).toBe(4) // 만 40살
    expect(ageBandOf('1945-11-03', DAY)).toBe(AGE_BANDS.length - 1) // 만 81살
    expect(ageBandOf('1800-01-01', DAY)).toBe(AGE_BANDS.length - 1)
  })
})

describe('AC-8806.3 저장 모양에는 숫자만', () => {
  it('AC-8806.3: 열쇠는 v·patients·newPatients·bands·newBands뿐 · 저장 모양 검사를 그대로 지난다', () => {
    const payload = ages()
    expect(Object.keys(payload).sort()).toEqual(['bands', 'newBands', 'newPatients', 'patients', 'v'])
    expect(payload.bands).toHaveLength(10)
    expect(validateUisAgePayload(payload)).toStrictEqual(payload)
  })

  it('AC-8806.3: 결과 어디에도 차트번호·이름·주민번호·전화·주소·보험구분·진료실 글자가 없다', () => {
    const json = JSON.stringify(read())
    for (const text of FAKE_TEXTS) expect(json).not.toContain(text)
  })
})

describe('AC-8806.4 주민번호 모양 값을 받는다(비트 길 E-PARSE-RRN과 다름)', () => {
  it('AC-8806.4: 주민번호가 든 파일도 read — 그 칸은 나이 띠로만 바뀐다', () => {
    const result = read({ lines: [one('900101-1234567'), one('8505052123456')] })
    expect(result.status).toBe('read')
    expect(JSON.stringify(result)).not.toMatch(/\d{6}-?\d{7}/)
  })
})

describe('AC-8802.6 쪽마다 되풀이되는 머리 줄·빈 줄은 건너뛴다', () => {
  it('AC-8802.6: 20줄마다 머리 줄 · 빈 줄 · 쪽 줄', () => {
    expect(ages({ repeatEvery: 5, blankEvery: 3, footer: [['쪽 1/1'], ['출력: 의사랑']] })).toStrictEqual(PAYLOAD)
  })
})

// ── 합치기 모드: 환자 목록 기간 덩어리(specs/uis-merge design.md §2-2 · §2-3 · §3-1, TASK-5) ──────────

const MONTH = { from: '2026-11-01', to: '2026-11-30' }
const MONTH_TEXT = '2026-11-01 ~ 2026-11-30'
const AREA = toRegion('서울시 가짜동 1-2')

/** 종류 알아보기(TASK-11)가 하는 일을 흉내: 지금 머리 줄 찾기 · 지금 읽는 칸 + 더 읽는 역할 · 위 꼬리 기간 글 */
function peopleSheet(rows: readonly Row[]): { sheet: Sheet; label: DateRange | null } {
  const grid = readGrid(bookBytes(rows))
  if (!grid.ok) throw new Error(grid.code)
  const hit = findHeader(grid.value)
  if (hit === null || hit.kind !== 'visitPatients') throw new Error('환자 목록 머리 줄 없음')
  const base = columnIndex(hit.header, READ_COLUMNS.visitPatients)
  if (!base.ok) throw new Error(`칸 없음: ${base.columns.join(',')}`)
  const extra = Object.entries(findRoles(hit.header, PEOPLE_EXTRA_HEAD.roles)).filter(([, at]) => typeof at === 'number')
  const col = { ...base.index, ...Object.fromEntries(extra) } as Record<string, number>
  return { sheet: { grid: grid.value, at: hit.at, header: hit.header, col }, label: spanOf(readLabels(grid.value, hit.at)) }
}

function mergeRows(rows: readonly Row[], label?: DateRange | null) {
  const got = peopleSheet(rows)
  return readVisitPeopleMerge(got.sheet, label === undefined ? got.label : label)
}
const merge = (options: PatientsOptions = {}, label?: DateRange | null) => mergeRows(patientRows(options), label)
function chunkOf(body: ReturnType<typeof merge>): { span: DateRange; rows: PersonRow[]; age: UisAgePayload | null } {
  if (!body.ok) throw new Error(`받지 못함: ${JSON.stringify(body)}`)
  expect(body.value.read.kind).toBe('dayppl')
  return { span: body.value.read.span, rows: body.value.read.rows, age: body.value.age }
}

const person = (chart: string, birth: string | null, sex: 'M' | 'F' | null, isNew = false, day: string | null = DAY): PersonRow => ({
  chart,
  day,
  birth,
  sex,
  area: AREA,
  insurance: '건강보험',
  room: '제1진료실',
  isNew,
})

/** PATIENT_LINES 열일곱 줄을 읽은 것(날 = 그날) */
const PEOPLE: readonly PersonRow[] = [
  person('880077', '1990-01-01', 'M', true),
  person('880078', '2016-11-04', 'F'),
  person('880079', '2015-11-03', 'M', true), // 숫자 칸 → 정수 글자
  person('000881', '1945-01-01', 'M'), // 앞 0 그대로 · 뒤가 가려져도 앞 일곱 자로
  person('880080', '1985-05-05', 'F'),
  person('880081', null, null),
  person('880082', null, 'M'), // 없는 날 → 생년월일 없음, 성별은 일곱째 자리
  person('880083', '2027-01-01', 'M'), // 그날 뒤 생년월일은 그대로(나이 셈이 모름으로 센다)
  person('880084', '1800-01-01', 'F'),
  person('880085', '1899-12-31', 'M', true),
  person('880086', '2005-11-03', 'M'),
  person('880087', '2006-11-04', 'F'),
  person('880088', null, null),
  person('880089', '1956-05-05', 'M'),
  person('880090', '2001-02-03', 'M'),
  person('880091', '1976-06-07', 'F'),
  person('880092', '1966-07-08', 'F'),
]

describe('AC-11105.3 환자 목록 더 읽는 역할 (PEOPLE_EXTRA_HEAD)', () => {
  it('AC-11105.3: 보험구분 · 진료실 · 주소 · 날(내원일 · 진료일 · 일자) — 꼭 있는 칸 · 없어야 하는 칸은 지금 그대로(더하지 않음)', () => {
    expect(PEOPLE_EXTRA_HEAD).toStrictEqual({
      roles: { insurance: ['보험구분'], room: ['진료실'], address: ['주소'], day: ['내원일', '진료일', '일자'] },
      need: [],
      not: [],
    })
  })

  it('AC-11105.3: 날 칸 없는 판 · 있는 판 머리 줄에서 역할 자리', () => {
    expect(findRoles(PATIENTS_HEADER, PEOPLE_EXTRA_HEAD.roles)).toStrictEqual({ insurance: 2, room: 3, address: 6, day: null })
    expect(findRoles(PATIENTS_DATED_HEADER, PEOPLE_EXTRA_HEAD.roles)).toStrictEqual({ insurance: 3, room: 4, address: 7, day: 0 })
  })
})

describe('AC-11105.3 환자 목록 → 기간 덩어리 하나(덮는 기간 + 줄들)', () => {
  it('AC-11105.3: 하루 조회일 · 날 칸 없음 → 그 날이 줄마다 날 · 주민번호 → 생년월일·성별 · 주소 → 동네 · 보험구분 · 진료실 · 신규', () => {
    const chunk = chunkOf(merge())
    expect(chunk.span).toStrictEqual({ from: DAY, to: DAY })
    expect(chunk.rows).toStrictEqual(PEOPLE)
  })

  it('AC-11105.3: 하루 덩어리면 지금 나이대 셈(age)도 함께 — 옛 길 결과와 한 글자도 같다', () => {
    expect(chunkOf(merge()).age).toStrictEqual(PAYLOAD)
    expect(chunkOf(merge()).age).toStrictEqual(payloadOf(read()))
  })

  it('AC-11105.3: 한 달 조회일 · 날 칸 없음 → 한 달 덩어리 하나, 줄 날은 null, age 없음(하루만 받기를 하지 않음)', () => {
    const chunk = chunkOf(merge({ span: MONTH_TEXT }))
    expect(chunk.span).toStrictEqual(MONTH)
    expect(chunk.rows).toStrictEqual(PEOPLE.map((p) => ({ ...p, day: null })))
    expect(chunk.age).toBeNull()
  })

  it('AC-11105.3: 아무 기간이나(한 주 · 사흘 · 여러 달) 받는다', () => {
    for (const [text, span] of [
      ['2026-11-02 ~ 2026-11-08', { from: '2026-11-02', to: '2026-11-08' }],
      ['2026-11-03 ~ 2026-11-05', { from: '2026-11-03', to: '2026-11-05' }],
      ['2026-09-01 ~ 2026-11-30', { from: '2026-09-01', to: '2026-11-30' }],
    ] as const) {
      expect(chunkOf(merge({ span: text })).span).toStrictEqual(span)
    }
  })

  it('AC-11105.3: 같은 차트가 여러 줄이어도 줄마다 그대로 둔다(파일 차례)', () => {
    const lines: PatientLine[] = [{ chart: '880077', rrn: null, isNew: true }, { chart: '880078', rrn: null }, { chart: '880077', rrn: null }]
    expect(chunkOf(merge({ span: MONTH_TEXT, lines })).rows.map((p) => [p.chart, p.isNew])).toStrictEqual([
      ['880077', true],
      ['880078', false],
      ['880077', false],
    ])
  })

  it('AC-11105.3: 날 칸 있는 판 · 한 달 조회일 → 줄마다 그 칸 날(글자 모양 넷 · 엑셀 날짜 숫자)', () => {
    const days: Cell[] = ['2026-11-03', '20261104', '2026.11.05', '2026/11/06', 46329]
    const lines = days.map((day, i): PatientLine => ({ chart: `88010${i}`, rrn: null, day }))
    const chunk = chunkOf(merge({ dated: true, span: MONTH_TEXT, lines }))
    expect(chunk.span).toStrictEqual(MONTH)
    expect(chunk.rows.map((p) => [p.chart, p.day])).toStrictEqual([
      ['880100', '2026-11-03'],
      ['880101', '2026-11-04'],
      ['880102', '2026-11-05'],
      ['880103', '2026-11-06'],
      ['880104', '2026-11-03'],
    ])
    expect(chunk.age).toBeNull()
  })

  it('AC-11105.3: 날 칸 있는 판 · 위 기간 글 없음 → 덮는 기간 = 줄 날짜 처음 ~ 끝', () => {
    const lines: PatientLine[] = [
      { chart: '880100', rrn: null, day: '2026-11-09' },
      { chart: '880101', rrn: null, day: '2026-11-02' },
      { chart: '880102', rrn: null, day: '2026-11-05' },
    ]
    expect(chunkOf(merge({ dated: true, span: null, lines })).span).toStrictEqual({ from: '2026-11-02', to: '2026-11-09' })
  })

  it('AC-11105.3: 날 칸 있는 판 · 하루 조회일 → age는 옛 길(같은 바이트)과 같다', () => {
    const rows = patientRows({ dated: true, lines: PATIENT_LINES.map((p) => ({ ...p, day: DAY })) })
    const chunk = chunkOf(mergeRows(rows))
    expect(chunk.rows).toStrictEqual(PEOPLE)
    expect(chunk.age).toStrictEqual(PAYLOAD)
    expect(readUisFile(bookBytes(rows), TODAY)).toStrictEqual({ status: 'read', read: { kind: 'visitPatients', span: { from: DAY, to: DAY, unit: 'day' }, payload: PAYLOAD } })
  })

  it('AC-11105.3: 날 칸 있는 판에서 환자 줄의 날이 기간 밖이거나 못 읽으면 → E-UIS-ROW(그 줄 번호)', () => {
    for (const day of ['2026-12-01', '2026-10-31', '날짜아님', null] as const) {
      const lines: PatientLine[] = [{ chart: '880100', rrn: null, day: '2026-11-03' }, { chart: '880101', rrn: null, day }]
      const rows = patientRows({ dated: true, span: MONTH_TEXT, lines })
      expect(mergeRows(rows)).toStrictEqual({ ok: false, code: 'E-UIS-ROW', row: gridRowOf(rows, rows.length - 1) })
    }
  })

  it('AC-11105.3: 날 칸도 기간 글도 없으면 덮을 날을 몰라 받지 않는다(E-UIS-ROW — 종류 읽기가 먼저 E-UIS-DATE로 막는 길)', () => {
    expect(merge({ span: null })).toStrictEqual({ ok: false, code: 'E-UIS-ROW' })
  })

  it.each([
    ['900101-1234567', '1990-01-01', 'M'],
    ['161104-4123456', '2016-11-04', 'F'],
    ['560505-5123456', '1956-05-05', 'M'], // 5 → 1900년대
    ['760607-6123456', '1976-06-07', 'F'], // 6 → 1900년대
    ['010203-7123456', '2001-02-03', 'M'], // 7 → 2000년대
    ['020304-8123456', '2002-03-04', 'F'], // 8 → 2000년대
    ['991231-9123456', '1899-12-31', 'M'], // 9 → 1800년대
    ['000101-0123456', '1800-01-01', 'F'], // 0 → 1800년대
    ['450101-1******', '1945-01-01', 'M'], // 뒤가 가려져도
    ['850505 2123456', '1985-05-05', 'F'], // 빈칸을 뗀다
    ['8505052123456', '1985-05-05', 'F'], // 붙여 쓴 13자리
    [9001011234567, '1990-01-01', 'M'], // 숫자 칸
    ['240229-3123456', '2024-02-29', 'M'], // 윤날
    ['230229-3123456', null, 'M'], // 없는 날 → 생년월일만 없음
    ['*******-*******', null, null],
    ['90010', null, null],
    ['', null, null],
    [null, null, null],
  ] as const)('AC-11105.3: 주민등록번호 %j → 생년월일 %j · 성별 %j', (rrn, birth, sex) => {
    const [row] = chunkOf(merge({ lines: [{ chart: '880100', rrn }] })).rows
    expect([row.birth, row.sex]).toStrictEqual([birth, sex])
  })

  it('AC-11105.3: 주소 → toRegion 동네(번지 버림) · 빈 칸 글자는 null', () => {
    const lines: PatientLine[] = [
      { chart: '1', rrn: null, address: '경상남도 가짜시 가상동 12-3', insurance: ' 의료급여 ', room: ' 원장 B ' },
      { chart: '2', rrn: null, address: '경상남도 가짜시 가짜대로 101', insurance: null, room: '' },
      { chart: '3', rrn: null, address: null },
      { chart: '4', rrn: null, address: '12-3' },
    ]
    expect(chunkOf(merge({ lines })).rows.map((p) => [p.area, p.insurance, p.room])).toStrictEqual([
      ['경상남도 가짜시 가상동', '의료급여', '원장 B'],
      ['경상남도 가짜시', null, null],
      [null, '건강보험', '제1진료실'],
      [null, '건강보험', '제1진료실'],
    ])
  })

  it('AC-11105.3: 보험구분 · 진료실 · 주소 · 주민등록번호 칸이 없는 판은 그 값이 null', () => {
    const header = ['차트번호', '수진자명', '신규환자']
    const rows: Row[] = [['내원일별환자현황'], [`[조 회 일] ${DAY}`], [], header, ['880100', '홍길동', '신규'], ['880101', '김가짜', null]]
    const grid = readGrid(bookBytes(rows))
    if (!grid.ok) throw new Error(grid.code)
    const sheet: Sheet = { grid: grid.value, at: 2, header: header.map((name) => name), col: { 차트번호: 0, 신규환자: 2 } }
    const body = readVisitPeopleMerge(sheet, { from: DAY, to: DAY })
    expect(chunkOf(body).rows).toStrictEqual([
      { chart: '880100', day: DAY, birth: null, sex: null, area: null, insurance: null, room: null, isNew: true },
      { chart: '880101', day: DAY, birth: null, sex: null, area: null, insurance: null, room: null, isNew: false },
    ])
  })

  it('AC-11105.3: 신규환자 칸은 빈칸을 빼고 신규일 때만 참', () => {
    const lines: PatientLine[] = [{ chart: '1', rrn: null, newText: ' 신 규 ' }, { chart: '2', rrn: null, newText: '재진' }, { chart: '3', rrn: null, newText: '신규아님' }, { chart: '4', rrn: null }]
    expect(chunkOf(merge({ lines })).rows.map((p) => p.isNew)).toStrictEqual([true, false, false, false])
  })

  it('AC-11105.3: 차트번호가 숫자 1~12자리가 아닌 줄(합계 · 쪽 · 13자리 · 글자 · 빈칸 · 소수)은 건너뛴다 · 되풀이 머리 줄 · 빈 줄도', () => {
    const lines: PatientLine[] = [one('900101-1234567'), { chart: '1234567890123', rrn: null }, { chart: '가1234', rrn: null }, { chart: '합계', rrn: null }, { chart: null, rrn: '900101-1234567' }, { chart: '12.5', rrn: null }]
    expect(chunkOf(merge({ lines })).rows.map((p) => p.chart)).toStrictEqual(['880100'])
    expect(chunkOf(merge({ repeatEvery: 5, blankEvery: 3, footer: [['쪽 1/1'], ['출력: 의사랑']] })).rows).toStrictEqual(PEOPLE)
  })

  it('AC-11105.3: 환자 줄이 없으면 E-UIS-ROW', () => {
    expect(merge({ lines: [] })).toStrictEqual({ ok: false, code: 'E-UIS-ROW' })
    expect(merge({ span: MONTH_TEXT, lines: [{ chart: '합계', rrn: null }] })).toStrictEqual({ ok: false, code: 'E-UIS-ROW' })
  })

  it('AC-11105.3: 주민번호 · 주소 원문 · 전화 · 휴대전화 · 수진자명은 읽은 자리에서 버린다(결과에 없음)', () => {
    const json = JSON.stringify(merge())
    for (const text of ['900101-1234567', '1234567', '010-0000-0000', '010-1111-2222', '서울시 가짜동 1-2', '홍길동', '김가짜', '이가명']) expect(json).not.toContain(text)
    expect(Object.keys(chunkOf(merge()).rows[0]).sort()).toStrictEqual(['area', 'birth', 'chart', 'day', 'insurance', 'isNew', 'room', 'sex'])
  })
})

describe('AC-11105.3 가짜 한 달치(TASK-2 생성기)의 환자 목록 — 날 칸 없는 한 달 덩어리', () => {
  let month: UisFakeMonth
  beforeAll(() => {
    month = makeFakeUisarang()
  }, 120_000)
  const fileOf = () => month.files.find((f) => f.kind === 'dayppl')!

  it('AC-11105.3: 기간 덩어리 하나(한 달) · 환자마다 한 줄 · 줄 날은 모두 null', () => {
    const chunk = chunkOf(mergeRows(fileOf().rows))
    expect(chunk.span).toStrictEqual(UIS_FAKE_MONTH)
    expect(chunk.age).toBeNull()
    expect(chunk.rows).toHaveLength(month.answer.counts.patients)
    expect(chunk.rows.every((p) => p.day === null)).toBe(true)
    expect(chunk.rows.map((p) => p.chart).sort()).toStrictEqual([...month.people.charts].sort())
    expect(chunk.rows.filter((p) => p.chart.startsWith('0'))).toHaveLength(month.answer.counts.zeroCharts)
  })

  it('AC-11105.3: 신규 수 · 생년월일 · 성별 · 동네가 정답과 맞다', () => {
    const { rows } = chunkOf(mergeRows(fileOf().rows))
    expect(rows.filter((p) => p.isNew)).toHaveLength(month.answer.counts.newPatients)
    expect(rows.flatMap((p) => (p.birth === null ? [] : [p.birth])).sort()).toStrictEqual([...month.people.births].sort())
    expect(rows.filter((p) => p.birth === null)).toHaveLength(month.answer.counts.noBirth)
    expect(rows.filter((p) => p.sex !== null)).toHaveLength(month.people.births.length)
    const areas = new Set(rows.flatMap((p) => (p.area === null ? [] : [p.area])))
    expect([...areas].sort()).toStrictEqual(month.people.areas)
    expect(rows.every((p) => p.insurance !== null && p.room !== null)).toBe(true)
  })

  it('AC-11105.3: 결과에 지어낸 이름 · 주민번호 · 전화 · 주소 원문이 없다', () => {
    const json = JSON.stringify(mergeRows(fileOf().rows))
    for (const text of [...month.people.names, ...month.people.rrns, ...month.people.phones, ...month.people.addresses]) expect(json).not.toContain(text)
  })

  it('AC-11105.4: 옛 길(대시보드 칸)은 같은 한 달 환자 목록을 지금처럼 하루만 받기(E-UIS-ONE-DAY)로 막는다', () => {
    expect(readUisFile(fileOf().bytes, UIS_FAKE_TODAY)).toStrictEqual({ status: 'refused', code: 'E-UIS-ONE-DAY', kind: 'visitPatients', span: UIS_FAKE_MONTH })
  })
})

describe('AC-11105.4 옛 모양(대시보드 칸) 아래쪽 표 결과는 그대로', () => {
  it('AC-11105.4: 한 달 조회일은 지금처럼 E-UIS-ONE-DAY · 하루는 지금 나이대 결과', () => {
    expect(read({ span: MONTH_TEXT })).toStrictEqual({ status: 'refused', code: 'E-UIS-ONE-DAY', kind: 'visitPatients', span: MONTH })
    expect(read()).toStrictEqual({ status: 'read', read: { kind: 'visitPatients', span: { from: DAY, to: DAY, unit: 'day' }, payload: PAYLOAD } })
  })
})
