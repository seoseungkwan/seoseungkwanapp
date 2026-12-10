import { beforeAll, describe, expect, it } from 'vitest'
import { readGrid } from '@/lib/parsers/common'
import type { Cell } from '@/types/parse'
import type { CodeRow } from '@/types/uisMerge'
import { makeFakeUisarang, UIS_FAKE_TODAY, type UisFakeMonth } from '../../../../fixtures/make-fake-uisarang'
import { findRoles, squash, type Sheet } from './cells'
import { CODES_HEAD, readCodes } from './codes'
import { readUisFile } from './readFile'
import { bookBytes, CODE_LINES, CODES_HEADER, codesRows, gridRowOf, lineOf, RX_HEADER, TODAY, type CodeLine, type Row } from './testBooks'

// 처방 목록(기초자료 › 출력 › 처방) 읽기(specs/uis-merge design.md §2-2 · §2-3, TASK-5). 처방 이름·코드는 지어낸 것이다

const ROLES = CODES_HEAD.roles

/** 종류 알아보기(TASK-11)가 하는 일을 흉내: 꼭 있는 역할이 모두 한 칸씩인 첫 줄 → 역할 → 칸 번호 */
function sheetOf(rows: readonly Row[]): Sheet {
  const grid = readGrid(bookBytes(rows))
  if (!grid.ok) throw new Error(grid.code)
  const at = grid.value.findIndex((row) => CODES_HEAD.need.every((role) => typeof findRoles(row, ROLES)[role] === 'number'))
  if (at === -1) throw new Error('머리 줄 없음')
  const col = Object.fromEntries(Object.entries(findRoles(grid.value[at], ROLES)).filter(([, hit]) => typeof hit === 'number')) as Record<string, number>
  return { grid: grid.value, at, header: grid.value[at].map(squash), col }
}

const rowOf = (l: CodeLine): CodeRow => ({
  code: String(l.code),
  claimCode: l.claim === null || l.claim === undefined ? null : String(l.claim),
  name: String(l.name),
  type: l.type === null || l.type === undefined ? null : String(l.type),
  price: typeof l.price === 'number' ? l.price : null,
  payKind: l.payKind === null || l.payKind === undefined ? null : String(l.payKind),
})

const read = (rows: readonly Row[]) => readCodes(sheetOf(rows))
const rowsOf = (rows: readonly Row[]): CodeRow[] => {
  const body = read(rows)
  if (!body.ok) throw new Error(`받지 못함: ${JSON.stringify(body)}`)
  return body.value.rows
}

/** 머리 줄을 바꿔 쓴 처방 목록(칸 이름 후보 시험) */
function rowsWith(header: readonly (string | null)[], lines: ReadonlyArray<Readonly<Record<string, Cell>>>): Row[] {
  return [['처방'], [], [...header], ...lines.map((values) => lineOf(header, values))]
}

describe('AC-11105.1 처방 목록 머리 줄 역할 (CODES_HEAD)', () => {
  it('AC-11105.1: 역할마다 이름 후보 · 꼭 있는 역할 셋 · 없어야 하는 칸 셋', () => {
    expect(CODES_HEAD).toStrictEqual({
      roles: {
        code: ['사용자코드', '코드'],
        claim: ['청구코드', '보험코드', 'EDI코드'],
        name: ['명칭', '처방명칭', '처방명'],
        type: ['구분', '유형'],
        price: ['단가'],
        payKind: ['급비', '급/비', '급여구분'],
      },
      need: ['code', 'claim', 'name'],
      not: ['차트번호', '총액', '총투여량'],
    })
  })

  it('AC-11105.1: 처방 목록 머리 줄은 역할 여섯이 모두 한 칸씩 맞고 없어야 하는 칸이 없다', () => {
    expect(findRoles(CODES_HEADER, ROLES)).toStrictEqual({ code: 0, claim: 1, name: 2, type: 3, price: 4, payKind: 5 })
    expect(CODES_HEADER.some((name) => (CODES_HEAD.not as readonly string[]).includes(name))).toBe(false)
  })

  it('AC-11105.1: 기간별처방통계 머리 줄(코드 · 청구코드 · 처방명칭)은 총투여량 · 총액이 있어 처방 목록이 아니다', () => {
    const hits = findRoles(RX_HEADER, ROLES)
    expect(CODES_HEAD.need.every((role) => typeof hits[role] === 'number')).toBe(true)
    expect(RX_HEADER.filter((name) => name !== null && (CODES_HEAD.not as readonly string[]).includes(name))).toStrictEqual(['총투여량', '총액'])
  })
})

describe('AC-11105.1 처방 목록 → 코드마다 (사용자코드, 청구코드, 명칭, 구분, 단가, 급비)', () => {
  it('AC-11105.1: 줄 차례 그대로 · 빈 청구코드는 null · 날을 덮지 않는다(kind · rows뿐)', () => {
    const body = read(codesRows())
    expect(body).toStrictEqual({ ok: true, value: { kind: 'codes', rows: CODE_LINES.map(rowOf) } })
    if (body.ok) expect(Object.keys(body.value).sort()).toStrictEqual(['kind', 'rows'])
  })

  it.each<[string, readonly string[]]>([
    ['코드 · 보험코드 · 처방명칭 · 유형 · 급/비', ['코드', '보험코드', '처방명칭', '유형', '단가', '급/비']],
    ['사용자코드 · EDI코드 · 처방명 · 구분 · 급여구분', ['사용자코드', 'EDI코드', '처방명', '구분', '단가', '급여구분']],
    ['칸 이름 안 빈칸(사용자 코드 · 청구 코드)', ['사용자 코드', '청구 코드', '명 칭', '구 분', '단 가', '급 비']],
  ])('AC-11105.1: 이름 후보 %s도 같은 결과', (_, names) => {
    const lines = CODE_LINES.map((l) => Object.fromEntries(names.map((name, i) => [name, [l.code, l.claim ?? null, l.name, l.type ?? null, l.price ?? null, l.payKind ?? null][i]])))
    expect(rowsOf(rowsWith(names, lines))).toStrictEqual(CODE_LINES.map(rowOf))
  })

  it('AC-11105.1: 있으면 읽는 칸(구분 · 단가 · 급비)이 없으면 null', () => {
    const header = ['사용자코드', '청구코드', '명칭', '비고']
    const lines = [{ 사용자코드: 'PT01', 청구코드: 'MM042', 명칭: '물리치료 표층열', 비고: '가짜 메모' }]
    expect(rowsOf(rowsWith(header, lines))).toStrictEqual([{ code: 'PT01', claimCode: 'MM042', name: '물리치료 표층열', type: null, price: null, payKind: null }])
  })

  it('AC-11105.1: 같은 사용자코드가 둘이면 첫 줄(앞뒤 빈칸을 뗀 코드로 견줌)', () => {
    const lines: CodeLine[] = [
      { code: 'PT01', claim: 'MM042', name: '물리치료 표층열', price: 1_050 },
      { code: ' PT01 ', claim: 'MM999', name: '물리치료 다른 이름', price: 9_999 },
      { code: 'IN03', claim: 'LA201', name: '관절강내주사' },
    ]
    expect(rowsOf(codesRows({ lines })).map((r) => [r.code, r.claimCode, r.name, r.price])).toStrictEqual([
      ['PT01', 'MM042', '물리치료 표층열', 1_050],
      ['IN03', 'LA201', '관절강내주사', null],
    ])
  })

  it('AC-11105.1: 글자 칸은 앞뒤 빈칸을 떼고 빈 글자는 null · 코드 안 빈칸은 그대로', () => {
    const lines: CodeLine[] = [{ code: ' mm010 100/100 ', claim: '  ', name: ' 근이완 주사 ', type: '', payKind: ' 급여 ' }]
    expect(rowsOf(codesRows({ lines }))).toStrictEqual([{ code: 'mm010 100/100', claimCode: null, name: '근이완 주사', type: null, price: null, payKind: '급여' }])
  })

  it('AC-11105.1: 숫자로 읽힌 코드 · 청구코드는 정수 글자로', () => {
    const lines: CodeLine[] = [{ code: 1234, claim: 640001, name: '숫자 코드 약', price: 120 }]
    expect(rowsOf(codesRows({ lines }))).toMatchObject([{ code: '1234', claimCode: '640001' }])
  })

  it.each<[string, Cell, number | null]>([
    ['숫자', 1_050, 1_050],
    ['쉼표 글자', '1,050', 1_050],
    ['원 미만은 버림', 1_050.9, 1_050],
    ['빈칸', null, null],
    ['빈 글자', '  ', null],
  ])('AC-11105.1: 단가 %s → %j', (_, price, expected) => {
    expect(rowsOf(codesRows({ lines: [{ code: 'PT01', name: '물리치료 표층열', price }] }))[0].price).toBe(expected)
  })

  it('AC-11105.1: 단가를 숫자로 못 읽는 줄 → E-UIS-ROW(그 줄 번호)', () => {
    const rows = codesRows({ lines: [{ code: 'PT01', name: '물리치료 표층열', price: 1_050 }, { code: 'PT02', name: '물리치료 간섭파', price: '가짜값' }] })
    expect(read(rows)).toStrictEqual({ ok: false, code: 'E-UIS-ROW', row: gridRowOf(rows, rows.length - 1) })
  })

  it('AC-11105.1: 코드나 명칭이 빈 줄(분류 제목 · 쪽 표시)은 건너뛴다 · 되풀이 머리 줄 · 빈 줄도', () => {
    const rows = [
      ...codesRows({ repeatEvery: 2, blankEvery: 1 }),
      lineOf(CODES_HEADER, { 사용자코드: null, 명칭: '[물리치료]' }),
      lineOf(CODES_HEADER, { 사용자코드: '쪽 1/1' }),
    ]
    expect(rowsOf(rows)).toStrictEqual(CODE_LINES.map(rowOf))
  })

  it('AC-11105.1: 코드 줄이 하나도 없으면 E-UIS-ROW', () => {
    expect(read(codesRows({ lines: [] }))).toStrictEqual({ ok: false, code: 'E-UIS-ROW' })
  })
})

describe('AC-11105.1 가짜 한 달치(TASK-2 생성기)의 처방 목록', () => {
  let month: UisFakeMonth
  beforeAll(() => {
    month = makeFakeUisarang()
  }, 120_000)

  it('AC-11105.1: 처방 목록 파일 = 처방 목록에 올린 코드마다 한 줄 · 처방 목록에 없는 새 코드는 없다', () => {
    const file = month.files.find((f) => f.kind === 'codes')!
    const rows = rowsOf(file.rows)
    const listed = file.rows.slice(file.rows.findIndex((row) => row[0] === '사용자코드') + 1).map((row) => String(row[0]))
    expect(rows.map((r) => r.code)).toStrictEqual(listed)
    expect(new Set(rows.map((r) => r.code)).size).toBe(rows.length)
    for (const code of month.answer.notInCodes) expect(rows.map((r) => r.code)).not.toContain(code)
    expect(rows.every((r) => r.name !== '' && r.type !== null && r.price !== null && (r.payKind === '급여' || r.payKind === '비급여'))).toBe(true)
  })
})

describe('AC-11105.4 옛 모양(대시보드 칸)은 처방 목록을 모른다', () => {
  it('AC-11105.4: 옛 readUisFile은 처방 목록 파일을 지금처럼 E-UIS-KIND로 받지 않는다', () => {
    expect(readUisFile(bookBytes(codesRows()), TODAY)).toStrictEqual({ status: 'refused', code: 'E-UIS-KIND', kind: null, span: null })
  })

  it('AC-11105.4: 가짜 한 달치 처방 목록 파일도 옛 길은 E-UIS-KIND', () => {
    const file = makeFakeUisarang().files.find((f) => f.kind === 'codes')!
    expect(readUisFile(file.bytes, UIS_FAKE_TODAY)).toStrictEqual({ status: 'refused', code: 'E-UIS-KIND', kind: null, span: null })
  }, 120_000)
})
