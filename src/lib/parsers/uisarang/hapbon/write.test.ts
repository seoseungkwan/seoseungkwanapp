import * as XLSX from 'xlsx'
import { describe, expect, it } from 'vitest'
import { BIT_HEADER } from '../../../../../fixtures/make-fake-fixtures'
import { makeFakeUisarang, UIS_FAKE_TODAY, type UisFakeFile, type UisFakePeople } from '../../../../../fixtures/make-fake-uisarang'
import { parseBitFile } from '@/lib/parsers/bit/parseBit'
import { createPatientIds } from '@/lib/parsers/bit/patientIds'
import { readGrid } from '@/lib/parsers/common'
import { toRegion } from '@/lib/parsers/region'
import type { DateRange } from '@/types/dates'
import type { CodeRow, PaidRow, PersonRow, RxlogRow, UisMergedSnapshot, UisMergeRead, UisOwner } from '@/types/uisMerge'
import type { UisSpan } from '@/types/uisarang'
import { findRoles, squash, type Sheet } from '../cells'
import { CODES_HEAD, readCodes } from '../codes'
import { readIncome } from '../income'
import { columnIndex, READ_COLUMNS } from '../kind'
import { settleMergeBatch, type UisMergeFileIn } from '../merge/batch'
import { emptyUisStore } from '../merge/store'
import { derivePatientDays, toStatsRows } from '../merge/toStatsRows'
import { uisRevenueRow } from '../money'
import { readPaid } from '../paid'
import { readRx } from '../rx'
import { readRxlog } from '../rxlog'
import { PEOPLE_EXTRA_HEAD, readVisitPeopleMerge } from '../visitPatients'
import { readVisits } from '../visits'
import { readHapbon } from './read'
import { writeHapbon } from './write'

// 의사랑 합본 쓰기(specs/uis-merge design.md §7 · §7-1, TASK-9). 손으로 만든 snapshot과,
// TASK-2 가짜 한 달 원본 엑셀을 지금 파서로 읽어 창 메모리에 넣은 snapshot으로 합본을 만들고 다시 읽어 칸을 본다

const LOOSE = (drop: number): UisOwner => ({ source: 'loose', drop, made: null })
const NOV = { from: '2026-11-01', to: '2026-11-30' }
const MADE = '2026-12-01 09:30'
const TODAY = '2026-12-10'

function rx(chart: string, day: string, code: string, more: Partial<RxlogRow> = {}): RxlogRow {
  return { chart, day, code, name: null, doctor: null, first: null, room: null, patient: null, ...more }
}
function pay(chart: string, day: string, total: number, more: Partial<PaidRow> = {}): PaidRow {
  return { chart, day, insurance: null, total, covered: null, insurer: null, copay: null, noncovered: null, paid: null, cash: null, card: null, cashReceipt: null, ...more }
}
function person(chart: string, more: Partial<PersonRow> = {}): PersonRow {
  return { chart, day: null, birth: null, sex: null, area: null, insurance: null, room: null, isNew: false, ...more }
}
function byDay<T extends { day: string }>(rows: readonly T[]): Record<string, T[]> {
  const days: Record<string, T[]> = {}
  for (const row of rows) (days[row.day] ??= []).push(row)
  return days
}

const CODES: CodeRow[] = [
  { code: 'IN03', claimCode: 'KK010', name: '관절강내주사', type: '주사', price: 15_000, payKind: '급' },
  { code: 'PT01', claimCode: 'MM010', name: '물리치료 표층열', type: '물리', price: 3_000, payKind: '급' },
]
const TOP_ROW = uisRevenueRow(
  '2026-11-02',
  { total: 85_000, covered: 10_000, insurer: 7_000, copay: 3_000, noncovered: 60_000, paid: 38_000, cash: 18_000, card: 20_000 },
  2,
)

/** 11월: 처방 기록 · 환자별 수납(한 환자 하루 두 줄 · 수납만 온 내원) · 날 없는 환자 목록 한 달 · 날 합계(빈 날 포함) · 매출 합계 하루 · 처방량 한 달 · 처방 목록 */
function smallSnapshot(): UisMergedSnapshot {
  return {
    days: {
      rxlog: byDay([
        rx('000881', '2026-11-02', 'PT01', { name: '표층열', doctor: '원장 B', first: true, patient: '김가짜' }),
        rx('000881', '2026-11-02', 'IN03', { doctor: '원장 B', first: true, patient: '김가짜' }),
        rx('880077', '2026-11-02', 'MT30', { name: '도수치료 30분', doctor: '원장 A', first: true, patient: '홍길동' }),
        rx('880077', '2026-11-03', 'PT01', { doctor: '원장 A', first: false, patient: '홍길동' }),
      ]),
      paid: byDay([
        pay('000881', '2026-11-02', 30_000, {
          insurance: '건강보험', covered: 10_000, insurer: 7_000, copay: 3_000, noncovered: 20_000, paid: 23_000, cash: 3_000, card: 20_000, cashReceipt: 3_000,
        }),
        pay('880077', '2026-11-02', 50_000, { insurance: '건강보험', noncovered: 40_000, cash: 10_000 }),
        pay('880077', '2026-11-02', 5_000, { cash: 5_000, cashReceipt: 1_000 }),
        pay('880078', '2026-11-03', 5_000, { insurance: '의료급여' }),
      ]),
      daysum: { '2026-11-02': [{ day: '2026-11-02', patients: 2, newPatients: 1 }], '2026-11-04': [] },
      paysum: { '2026-11-02': [TOP_ROW] },
    },
    dayppl: [
      {
        span: NOV,
        owner: LOOSE(0),
        rows: [
          person('000881', { birth: '1985-05-05', sex: 'F', area: '서울특별시 강남구 역삼동', insurance: '건강보험', room: '원장 B', isNew: true }),
          person('880077', { birth: '1990-01-01', sex: 'M', area: '부산광역시 해운대구 우동', insurance: '건강보험', room: '원장 A' }),
          person('880078', { area: '경기도 성남시 분당구 정자동 178-1', room: '원장 A' }),
        ],
      },
    ],
    rxqty: [
      {
        ...NOV,
        owner: LOOSE(0),
        payload: {
          v: 1,
          rows: [
            { code: 'IN03', name: '관절강내주사', qty: 3, amount: 45_000 },
            { code: 'PT01', name: '물리치료 표층열', qty: 10, amount: 30_000 },
          ],
          total: 75_000,
        },
      },
    ],
    codes: CODES,
  }
}

// ── 다시 읽기 도움 ───────────────────────────────────────

const trimEnd = (row: unknown[]): unknown[] => {
  let end = row.length
  while (end > 0 && (row[end - 1] === null || row[end - 1] === undefined)) end--
  return row.slice(0, end)
}

function bookOf(bytes: ArrayBuffer): XLSX.WorkBook {
  return XLSX.read(bytes, { type: 'array', cellNF: true })
}

/** 장 하나의 줄(빈 줄 포함, 줄 끝 빈 칸은 뗌) */
function rowsOf(bytes: ArrayBuffer, name: string): unknown[][] {
  const sheet = bookOf(bytes).Sheets[name]
  if (sheet === undefined) throw new Error(`장 없음: ${name}`)
  return XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null, blankrows: true }).map(trimEnd)
}

/** 모든 장 모든 칸: [장 이름, 줄(0부터), 칸(0부터), 값] */
function allCells(bytes: ArrayBuffer): Array<[string, number, number, string | number]> {
  const book = bookOf(bytes)
  const cells: Array<[string, number, number, string | number]> = []
  for (const name of book.SheetNames) {
    const sheet = book.Sheets[name]
    for (const [ref, cell] of Object.entries(sheet)) {
      if (ref.startsWith('!')) continue
      const { r, c } = XLSX.utils.decode_cell(ref)
      cells.push([name, r, c, (cell as XLSX.CellObject).v as string | number])
    }
  }
  return cells
}

const col = (name: string) => BIT_HEADER.indexOf(name)

// ── 가짜 한 달(TASK-2 생성기) → 지금 파서 → 창 메모리 ───────────────────

function must<T>(body: { ok: true; value: T } | { ok: false; code: string }): T {
  if (!body.ok) throw new Error(body.code)
  return body.value
}

function readFake(file: UisFakeFile): UisMergeRead | null {
  const out = readGrid(file.bytes)
  if (!out.ok) throw new Error(out.code)
  const grid = out.value
  const headerAt = (name: string) => grid.findIndex((row) => row.some((cell) => squash(cell) === name))
  const sheetAt = (at: number, index: Record<string, number>): Sheet => ({ grid, at, header: grid[at].map(squash), col: index })
  const rolesAt = (at: number, roles: Readonly<Record<string, readonly string[]>>): Record<string, number> =>
    Object.fromEntries(Object.entries(findRoles(grid[at], roles)).filter((entry): entry is [string, number] => typeof entry[1] === 'number'))
  const columnsAt = (at: number, names: readonly string[]): Record<string, number> => {
    const found = columnIndex(grid[at].map(squash), names)
    if (!found.ok) throw new Error(found.columns.join(','))
    return found.index
  }
  const span = file.span as DateRange
  const uisSpan: UisSpan = { from: span?.from, to: span?.to, unit: span?.from === span?.to ? 'day' : 'month' }
  switch (file.kind) {
    case 'rxlog':
      return must(readRxlog(grid, headerAt('차트번호'), span, UIS_FAKE_TODAY))
    case 'paid':
      return file.dated ? must(readPaid(grid, headerAt('차트번호'), span, UIS_FAKE_TODAY)) : null
    case 'dayppl': {
      const at = headerAt('차트번호')
      return must(readVisitPeopleMerge(sheetAt(at, { ...columnsAt(at, READ_COLUMNS.visitPatients), ...rolesAt(at, PEOPLE_EXTRA_HEAD.roles) }), span)).read
    }
    case 'codes': {
      const at = headerAt('사용자코드')
      return must(readCodes(sheetAt(at, rolesAt(at, CODES_HEAD.roles))))
    }
    case 'daysum': {
      const at = headerAt('인원수')
      const read = must(readVisits(sheetAt(at, columnsAt(at, READ_COLUMNS.visits)), uisSpan))
      if (read.kind !== 'visits') throw new Error(read.kind)
      return { kind: 'daysum', span: uisSpan, days: read.days }
    }
    case 'rxqty': {
      const at = headerAt('총액')
      const read = must(readRx(sheetAt(at, columnsAt(at, READ_COLUMNS.rx)), uisSpan))
      if (read.kind !== 'rx') throw new Error(read.kind)
      return { kind: 'rxqty', span: uisSpan, payload: read.payload }
    }
    case 'paysum': {
      const at = headerAt('진료수납액')
      const read = must(readIncome(sheetAt(at, columnsAt(at, READ_COLUMNS.income)), uisSpan))
      if (read.kind !== 'income') throw new Error(read.kind)
      return { kind: 'paysum', span: uisSpan, row: read.row }
    }
  }
}

function fakeMonth(): { snapshot: UisMergedSnapshot; people: UisFakePeople } {
  const month = makeFakeUisarang({ format: 'xlsx' })
  const files: UisMergeFileIn[] = month.files.flatMap((file) => {
    const read = readFake(file)
    return read === null ? [] : [{ status: 'read' as const, read }]
  })
  const { drop } = settleMergeBatch(files)
  return { snapshot: emptyUisStore().add(drop).snapshot(), people: month.people }
}

/** 쓰기 → 읽기 → 같은 번 정리 → 빈 창 메모리에 넣기 */
function roundTrip(snapshot: UisMergedSnapshot): UisMergedSnapshot {
  const { bytes } = writeHapbon(snapshot, { made: MADE, today: TODAY })
  const file = readHapbon(new Uint8Array(bytes), TODAY)
  if (file.status !== 'read') throw new Error(`${file.code} ${file.row ?? ''}`)
  return emptyUisStore().add(settleMergeBatch([file]).drop).snapshot()
}

// ── 시험 ────────────────────────────────────────────────

describe('의사랑 합본 쓰기', () => {
  it('AC-11113.3: 장 이름·차례가 정해진 일곱 장이고 파일 이름은 합친 범위(날짜만)다', () => {
    const { bytes, fileName } = writeHapbon(smallSnapshot(), { made: MADE, today: TODAY })
    expect(bookOf(bytes).SheetNames).toEqual(['환자별 소모 통계', '내원', '환자', '처방 목록', '날 합계', '처방량', '합본 정보'])
    expect(fileName).toBe('의사랑합본_20261101-20261130.xlsx')
  })

  it('AC-11113.4: 첫 장은 제목 · 기간 줄 · 빈 줄 · 비트 23칸 머리 · (차트, 날, 코드)마다 한 줄이다', () => {
    const { bytes } = writeHapbon(smallSnapshot(), { made: MADE, today: TODAY })
    const rows = rowsOf(bytes, '환자별 소모 통계')
    expect(rows[0]).toEqual(['환자별 소모 통계'])
    expect(rows[1]).toEqual(['기간: 2026-11-01 ~ 2026-11-30'])
    expect(rows[2]).toEqual([])
    expect(rows[3]).toEqual([...BIT_HEADER])
    const body = rows.slice(4)
    expect(body.map((row) => [row[col('차트번호')], row[col('처방일자')], row[col('처방코드')]])).toEqual([
      ['000881', '2026-11-02', 'IN03'],
      ['000881', '2026-11-02', 'PT01'],
      ['880077', '2026-11-02', 'MT30'],
      ['880077', '2026-11-03', 'PT01'],
    ])
    const at = (row: unknown[], name: string) => row[col(name)] ?? null
    // 처방명칭: 처방 목록 명칭 → 처방 기록 처방명 · 유형/단가/급비는 처방 목록에서 · 성명 · 외래 · 동네 · 주치의 · 신환/30 초진/재진
    expect(body.map((row) => at(row, '처방명칭'))).toEqual(['관절강내주사', '물리치료 표층열', '도수치료 30분', '물리치료 표층열'])
    expect(body.map((row) => [at(row, '유형'), at(row, '단가'), at(row, '급/비')])).toEqual([
      ['주사', 15_000, '급'],
      ['물리', 3_000, '급'],
      [null, null, null],
      ['물리', 3_000, '급'],
    ])
    expect(body.map((row) => at(row, '성명'))).toEqual(['김가짜', '김가짜', '홍길동', '홍길동'])
    expect(body.map((row) => at(row, '외래/입원'))).toEqual(['외래', '외래', '외래', '외래'])
    expect(body.map((row) => at(row, '주소'))).toEqual(['서울특별시 강남구 역삼동', '서울특별시 강남구 역삼동', '부산광역시 해운대구 우동', '부산광역시 해운대구 우동'])
    expect(body.map((row) => at(row, '주치의'))).toEqual(['원장 B', '원장 B', '원장 A', '원장 A'])
    expect(body.map((row) => at(row, '초재진구분'))).toEqual(['신환', '신환', '30 초진', '재진'])
    for (const name of ['투여량', '투여일수', '총투여량', '금액', '주민번호', '전화번호', '휴대폰', '원내/원외', '이메일', '우편번호', '주상병']) {
      expect(body.map((row) => at(row, name)), name).toEqual([null, null, null, null])
    }
  })

  it('AC-11113.4: 지금 비트 파일 길(parseBitFile)이 첫 장을 오류 없이 읽고 신환 · 재진을 나눈다', () => {
    const { bytes } = writeHapbon(smallSnapshot(), { made: MADE, today: TODAY })
    const parsed = parseBitFile(new Uint8Array(bytes), createPatientIds())
    if (!parsed.ok) throw new Error(parsed.code)
    expect(parsed.value.rowCount).toBe(4)
    expect(parsed.value.period).toEqual(NOV)
    expect(parsed.value.rows.map((row) => row.firstVisit)).toEqual([true, true, false, false])
    expect(parsed.value.rows.map((row) => row.region)).toEqual(['서울특별시 강남구 역삼동', '서울특별시 강남구 역삼동', '부산광역시 해운대구 우동', '부산광역시 해운대구 우동'])
  })

  it('AC-11113.3: 내원 장은 (차트, 날)마다 보험구분 · 진료의 · 신환 · 90일초진 · 수납 합(없으면 빈칸) · 처방 기록 있음이다', () => {
    const { bytes } = writeHapbon(smallSnapshot(), { made: MADE, today: TODAY })
    const rows = rowsOf(bytes, '내원')
    expect(rows[0]).toEqual([
      '차트번호', '내원일', '보험구분', '진료의', '신환', '90일초진', '총진료비', '급여총액', '청구액', '본인부담금', '비급여', '진료수납액', '현금', '카드', '현금영수증', '처방 기록 있음',
    ])
    const full = (row: unknown[]) => Array.from({ length: 16 }, (_, i) => row[i] ?? null)
    expect(rows.slice(1).map(full)).toEqual([
      ['000881', '2026-11-02', '건강보험', '원장 B', 1, 0, 30_000, 10_000, 7_000, 3_000, 20_000, 23_000, 3_000, 20_000, 3_000, 1],
      ['880077', '2026-11-02', '건강보험', '원장 A', 0, 1, 55_000, null, null, null, 40_000, null, 15_000, null, 1_000, 1],
      ['880077', '2026-11-03', '건강보험', '원장 A', 0, 0, null, null, null, null, null, null, null, null, null, 1],
      ['880078', '2026-11-03', '의료급여', '원장 A', 0, 0, 5_000, null, null, null, null, null, null, null, null, 0],
    ])
  })

  it('AC-11113.3: 환자 장은 생년월일 · 성별 · 동네(toRegion) · 처음 온 날, 처방 목록 장은 처방 목록 그대로다', () => {
    const { bytes } = writeHapbon(smallSnapshot(), { made: MADE, today: TODAY })
    expect(rowsOf(bytes, '환자')).toEqual([
      ['차트번호', '생년월일', '성별', '동네', '처음 온 날'],
      ['000881', '1985-05-05', 'F', '서울특별시 강남구 역삼동', '2026-11-02'],
      ['880077', '1990-01-01', 'M', '부산광역시 해운대구 우동'],
      ['880078', null, null, '경기도 성남시 분당구 정자동'],
    ])
    expect(rowsOf(bytes, '처방 목록')).toEqual([
      ['사용자코드', '청구코드', '명칭', '구분', '단가', '급비'],
      ['IN03', 'KK010', '관절강내주사', '주사', 15_000, '급'],
      ['PT01', 'MM010', '물리치료 표층열', '물리', 3_000, '급'],
    ])
  })

  it('AC-11113.3: 날 합계 장은 날마다 합계 한 줄 — 인원은 날 합계, 돈은 매출 합계(위쪽 표) 아니면 환자별 수납 합', () => {
    const { bytes } = writeHapbon(smallSnapshot(), { made: MADE, today: TODAY })
    expect(rowsOf(bytes, '날 합계')).toEqual([
      ['날짜', '인원수', '신규환자', '보험구분', '총진료비', '급여총액', '청구액', '진료수납액', '본인부담금', '비급여', '현금', '카드', '현금영수증', '출처'],
      ['2026-11-02', 2, 1, '합계', 85_000, 10_000, 7_000, 38_000, 3_000, 60_000, 18_000, 20_000, null, '위쪽 표'],
      ['2026-11-03', null, null, '합계', 5_000, null, null, null, null, null, null, null, null, '환자별 수납 합'],
    ])
  })

  it('AC-11113.3: 처방량 장은 기간마다 코드 줄과 끝에 합계 줄, 합본 정보 장은 판 · 기간 · 만든 때 · 종류별 덮은 날이다', () => {
    const { bytes } = writeHapbon(smallSnapshot(), { made: MADE, today: TODAY })
    expect(rowsOf(bytes, '처방량')).toEqual([
      ['시작', '끝', '코드', '청구코드', '처방명칭', '총투여량', '총액'],
      ['2026-11-01', '2026-11-30', 'IN03', 'KK010', '관절강내주사', 3, 45_000],
      ['2026-11-01', '2026-11-30', 'PT01', 'MM010', '물리치료 표층열', 10, 30_000],
      ['2026-11-01', '2026-11-30', null, null, '합계', null, 75_000],
    ])
    expect(rowsOf(bytes, '합본 정보')).toEqual([
      ['의사랑 합본'],
      ['판', 1],
      ['기간', '2026-11-01', '2026-11-30'],
      ['만든 때', MADE],
      [],
      ['종류', '시작', '끝'],
      ['처방 기록', '2026-11-02', '2026-11-03'],
      ['환자별 수납', '2026-11-02', '2026-11-03'],
      ['환자 목록', '2026-11-01', '2026-11-30'],
      ['날 합계', '2026-11-02', '2026-11-02'],
      ['날 합계', '2026-11-04', '2026-11-04'],
      ['처방량', '2026-11-01', '2026-11-30'],
      ['매출 합계', '2026-11-02', '2026-11-02'],
    ])
  })

  it('AC-11113.5: 모든 글자 칸은 글자 서식(t s · z @)이고 숫자 칸만 t n — 차트번호 앞 0이 남는다', () => {
    const { bytes } = writeHapbon(smallSnapshot(), { made: MADE, today: TODAY })
    const book = bookOf(bytes)
    let texts = 0
    for (const name of book.SheetNames) {
      for (const [ref, raw] of Object.entries(book.Sheets[name])) {
        if (ref.startsWith('!')) continue
        const cell = raw as XLSX.CellObject
        expect(['s', 'n'], `${name} ${ref}`).toContain(cell.t)
        if (cell.t === 's') {
          texts += 1
          expect(cell.z, `${name} ${ref}`).toBe('@')
        }
      }
    }
    expect(texts).toBeGreaterThan(50)
    expect(rowsOf(bytes, '환자별 소모 통계')[4][col('차트번호')]).toBe('000881')
    expect(rowsOf(bytes, '내원')[1][0]).toBe('000881')
  })

  it('AC-11115.1: 동네 칸에 번지 · 우편번호 · 전화 · 메일 · 주민번호가 든 값이 와도 합본에는 toRegion 결과만 남는다', () => {
    const snapshot = smallSnapshot()
    snapshot.dayppl[0].rows[0] = person('000881', {
      birth: '1985-05-05',
      sex: 'F',
      area: '서울특별시 강남구 역삼동 123-45 101동 (06234) 010-1234-5678 hong@example.com 850505-2345678',
      isNew: true,
    })
    const { bytes } = writeHapbon(snapshot, { made: MADE, today: TODAY })
    for (const [sheet, r, c, value] of allCells(bytes)) {
      const text = String(value)
      for (const bad of ['123-45', '101동', '06234', '010-1234-5678', '@', '850505', '2345678']) {
        expect(text.includes(bad), `${sheet} ${r}:${c} ${bad}`).toBe(false)
      }
    }
    expect(rowsOf(bytes, '환자')[1][3]).toBe('서울특별시 강남구 역삼동')
  })
})

describe('의사랑 합본 쓰기 · 가짜 한 달 원본 엑셀', () => {
  const { snapshot, people } = fakeMonth()
  const { bytes } = writeHapbon(snapshot, { made: MADE, today: UIS_FAKE_TODAY })
  const cells = allCells(bytes)

  it('AC-11115.1: 어느 장 어느 칸에도 주민번호 · 전화 · 메일 모양, 생성기의 주민번호 · 전화 · 번지 주소가 없다', () => {
    const rrnShape = /\d{6}-?[1-8]\d{6}/
    const phoneShape = /0\d{1,2}-\d{3,4}-\d{4}/
    const raw = new Set([...people.rrns, ...people.phones, ...people.addresses.filter((address) => toRegion(address) !== address)])
    expect(cells.length).toBeGreaterThan(10_000)
    for (const [sheet, r, c, value] of cells) {
      const text = String(value)
      expect(rrnShape.test(text), `${sheet} ${r}:${c}`).toBe(false)
      expect(phoneShape.test(text), `${sheet} ${r}:${c}`).toBe(false)
      expect(text.includes('@'), `${sheet} ${r}:${c}`).toBe(false)
      expect(raw.has(text), `${sheet} ${r}:${c}`).toBe(false)
    }
  })

  it('AC-11115.1: 주소 · 동네 칸은 toRegion 결과(시·도 시·군·구 동·읍·면)뿐이다', () => {
    const areas = [
      ...cells.filter(([sheet, r, c]) => sheet === '환자별 소모 통계' && r >= 4 && c === col('주소')),
      ...cells.filter(([sheet, r, c]) => sheet === '환자' && r >= 1 && c === 3),
    ]
    expect(areas.length).toBeGreaterThan(100)
    for (const [sheet, r, , value] of areas) expect(toRegion(String(value)), `${sheet} ${r}`).toBe(value)
  })

  it('AC-11115.1: 성명은 첫 장 성명 칸에만 있다', () => {
    const names = new Set(people.names)
    const found = cells.filter(([, , , value]) => names.has(String(value)))
    expect(found.length).toBeGreaterThan(100)
    for (const [sheet, r, c] of found) {
      expect(sheet).toBe('환자별 소모 통계')
      expect(c, `${r}`).toBe(col('성명'))
    }
  })

  it('AC-11114.3: 가짜 한 달 합본을 다시 읽으면 StatsRowsData · (차트, 날) 값 · 매출 합계 · 처방량이 같다', () => {
    const back = roundTrip(snapshot)
    expect(toStatsRows(back)).toEqual(toStatsRows(snapshot))
    expect(derivePatientDays(back)).toEqual(derivePatientDays(snapshot))
    expect(back.days.paysum).toEqual(snapshot.days.paysum)
    expect(back.days.daysum).toEqual(snapshot.days.daysum)
    expect(back.rxqty.map(({ from, to, payload }) => ({ from, to, payload }))).toEqual(snapshot.rxqty.map(({ from, to, payload }) => ({ from, to, payload })))
    expect(back.codes).toEqual(snapshot.codes)
  })
})

describe('AC-11113.2 · AC-11109.4 합본 기간 = 창 메모리 합친 범위(한 함수)', () => {
  it('AC-11113.2 · AC-11109.4: 11월 처방 기록 + 12월 처방량만 → 합본 이름 · 합본 정보 기간 = coverage().range = 11-01 ~ 12-31', () => {
    const store = emptyUisStore().add(
      settleMergeBatch([
        { status: 'read', read: { kind: 'rxlog', covered: NOV, rows: [rx('880077', '2026-11-02', 'PT01')] } },
        {
          status: 'read',
          read: { kind: 'rxqty', span: { from: '2026-12-01', to: '2026-12-31', unit: 'month' }, payload: { v: 1, rows: [{ code: 'PT01', name: '물리치료', qty: 3, amount: 9_000 }], total: 9_000 } },
        },
      ]).drop,
    )
    const range = store.coverage().range
    const { bytes, fileName } = writeHapbon(store.snapshot(), { made: MADE, today: '2027-01-15' })
    expect(fileName).toBe(`의사랑합본_${range?.from.replaceAll('-', '')}-${range?.to.replaceAll('-', '')}.xlsx`)
    expect(fileName).toBe('의사랑합본_20261101-20261231.xlsx')
    expect(rowsOf(bytes, '합본 정보')[2]).toEqual(['기간', range?.from, range?.to])
  })
})
