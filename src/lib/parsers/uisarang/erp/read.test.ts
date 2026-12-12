import { describe, expect, it } from 'vitest'
import type { ErpUisFile, ErpUisRead } from '@/types/erp'
import type { Cell } from '@/types/parse'
import { MAX_BYTES } from '../../common'
import { readUisFile } from '../readFile'
import {
  bookBytes,
  FAKE_TEXTS,
  INCOME_HEADER,
  incomeRows,
  lineOf,
  PATIENT_LINES,
  patientRows,
  RX_HEADER,
  RX_LINES,
  rxRows,
  TODAY,
  visitsRows,
  type PatientLine,
  type Row,
} from '../testBooks'
import { readErpFile } from './read'
import { DAY, dayPatientRows, dayRxRows, dayVisitsRows, ERP_RSV_HEADER, ERP_RSV_PATIENTS_HEADER, erpRsvPatientRows, erpRsvRows, type RsvPerson } from './testErpBooks'

// 의사랑 엑셀 하나 → 하루 합계 숫자(specs/erp-tab design.md 4절). 기대값은 의사랑판 C# 시험(UisIncome·UisRx·UisVisits·UisPatients)을 옮긴 것

const read = (rows: readonly Row[]): ErpUisFile => readErpFile(bookBytes(rows), TODAY)

function got<K extends ErpUisRead['kind']>(kind: K, rows: readonly Row[]): Extract<ErpUisRead, { kind: K }> {
  const file = read(rows)
  if (file.status !== 'read') throw new Error(`읽지 못함: ${JSON.stringify(file)}`)
  expect(file.read.kind).toBe(kind)
  return file.read as Extract<ErpUisRead, { kind: K }>
}
const refused = (code: string, kind: string | null, from: string | null = null, to: string | null = from) => ({
  status: 'refused',
  code,
  kind,
  span: from === null ? null : { from, to },
})

describe('AC-11406.1 readErpFile — 여섯 종류에서 정한 칸만 읽는다', () => {
  it('AC-11406.1: 일일수입통계 → 합계 줄 하나의 열 칸', () => {
    expect(read(incomeRows({ span: DAY }))).toEqual({
      status: 'read',
      read: {
        kind: 'income', date: DAY, total: 1_364_000, covered: 1_114_000, insurer: 812_340, received: 551_660, noncovered: 250_000,
        first: 6, again: 40, heads: 46, cash: 151_660, card: 400_000, columns: [],
      },
    })
  })

  it('AC-11406.1: 파일 형식(옛 엑셀 · 새 엑셀 · HTML · CSV)이 달라도 같다', () => {
    const want = read(incomeRows({ span: DAY }))
    for (const format of ['xlsx', 'html', 'csv'] as const) expect(readErpFile(bookBytes(incomeRows({ span: DAY }), format), TODAY)).toEqual(want)
  })

  it('AC-11406.1: 조회일은 `하루 ~ 같은 하루` · 점/빗금 · 엑셀 날짜 숫자도 된다', () => {
    for (const span of [`${DAY} ~ ${DAY}`, '2026.11.23', '2026/11/23', 46349]) {
      expect(read(incomeRows({ span }))).toMatchObject({ status: 'read', read: { date: DAY } })
    }
  })

  it('AC-11406.1: 보험구분 줄은 더하지 않고 합계 줄 값 그대로(합계 줄이 가운데여도, 글자에 빈칸이 있어도)', () => {
    const rows = [...incomeRows({ span: DAY, total: { 보험구분: ' 합 계 ', 총진료비: 50, 급여총액: 40 } }), lineOf(INCOME_HEADER, { 보험구분: '일반', 총진료비: 7_000 })]
    expect(got('income', rows)).toMatchObject({ total: 50, covered: 40 })
  })

  it('AC-11406.1: 원 미만은 버리고(음수도 0 쪽으로) 쉼표 글자는 숫자로, 빈칸 · 숫자 아닌 글자는 0이 아니라 null', () => {
    const total: Record<string, Cell> = {
      총진료비: 1234.9, 급여총액: '1,000.99', 청구액: -10.7, 진료수납액: null, 비급여: '-', 초진수: '12,345', 재진수: 3, 인원계: 0, 현금수납액: ' ', 카드수납액: 2.5,
    }
    expect(got('income', incomeRows({ span: DAY, total }))).toEqual({
      kind: 'income', date: DAY, total: 1234, covered: 1000, insurer: -10, received: null, noncovered: null, first: 12_345, again: 3, heads: 0, cash: null, card: 2, columns: [],
    })
  })

  it('AC-11406.1: 합계 줄 총진료비가 비면(합친 칸) 바로 아래 줄 같은 칸, 비지 않았는데 숫자가 아니면 null', () => {
    const merged = (total: Cell, below?: Cell) =>
      got('income', incomeRows({ span: DAY, total: { 총진료비: total }, ...(below === undefined ? {} : { below: { 총진료비: below, 급여총액: 5 } }) })).total
    expect(merged(null, 5_182_300)).toBe(5_182_300)
    expect(merged(null, '5,182,300')).toBe(5_182_300)
    expect(merged(null, 77.8)).toBe(77)
    expect(merged(300, 999)).toBe(300)
    expect(merged(null, null)).toBeNull()
    expect(merged(null, '-')).toBeNull()
    expect(merged(null)).toBeNull()
    expect(merged('-', 500)).toBeNull()
  })

  it('AC-11406.1: 합계 줄이 없거나 둘이면 E-UIS-TOTAL', () => {
    expect(read(incomeRows({ span: DAY, noTotal: true }))).toEqual(refused('E-UIS-TOTAL', 'income', DAY))
    expect(read([...incomeRows({ span: DAY }), lineOf(INCOME_HEADER, { 보험구분: '합계', 총진료비: 1 })])).toEqual(refused('E-UIS-TOTAL', 'income', DAY))
  })

  it('AC-11406.1: 찾는 칸이 없거나 둘이면 파일을 거절하지 않고 그 값만 null, 칸 이름은 columns(찾는 차례)', () => {
    const header = [...INCOME_HEADER.filter((name) => name !== '카드수납액'), '청구액']
    const rows: Row[] = [['일일수입통계'], [`[조 회 일] ${DAY}`], header, lineOf(header, { 보험구분: '합계', 총진료비: 100, 급여총액: 70, 청구액: 60, 진료수납액: 50 })]
    expect(got('income', rows)).toMatchObject({ total: 100, covered: 70, received: 50, insurer: null, card: null, columns: ['청구액', '카드수납액'] })
  })

  it('AC-11406.1: 기간별처방통계 → 코드마다 총투여량 · 총액 합, 합계 줄 총액', () => {
    expect(got('rx', dayRxRows())).toEqual({
      kind: 'rx',
      date: DAY,
      rows: [
        { code: 'CARM', name: '카름정', qty: 120.75, amount: 36_450 },
        { code: 'CRYO 대관절', name: '냉동치료 대관절', qty: 15, amount: 225_000 },
        { code: 'ESWT 1부위', name: '체외충격파 1부위', qty: 8, amount: 400_000 },
        { code: 'MM010 100/100', name: '근이완 주사', qty: 0.333, amount: 12_345 },
      ],
      sum: 673_795,
      columns: [],
    })
  })

  it('AC-11406.1: 쪽마다 되풀이한 머리 줄 · 빈 줄이 있어도 같다', () => {
    expect(read(rxRows({ span: DAY, repeatEvery: 2, blankEvery: 1 }))).toEqual(read(dayRxRows()))
  })

  it('AC-11406.1: 코드는 앞뒤 빈칸을 떼고 가운데 빈칸은 하나, 대문자로 합친다 · 이름은 처음 나온 비지 않은 이름', () => {
    const { rows } = got(
      'rx',
      dayRxRows([
        { code: ' ab  12 ', name: ' ', qty: 1, amount: 100 },
        { code: 'AB 12', name: ' 가 ', qty: 2, amount: 200 },
        { code: 'Ab\t12', name: '나', qty: 3, amount: 300 },
        { code: 'ab　12', name: '다', qty: 4, amount: 400 },
        { code: 12345, name: null, qty: 2, amount: 100 },
        { code: '12345', name: null, qty: 1, amount: 50 },
      ]),
    )
    expect(rows).toEqual([
      { code: 'AB 12', name: '가', qty: 10, amount: 1000 },
      { code: '12345', name: null, qty: 3, amount: 150 },
    ])
  })

  it('AC-11406.1: 총액은 줄마다 원 미만을 버린 뒤 더하고, 소수 총투여량은 오차 없이 더한다', () => {
    const { rows, sum } = got(
      'rx',
      dayRxRows(
        [
          { code: 'T1', name: '가', qty: 0.1, amount: 0.9 },
          { code: 'T1', name: '가', qty: 0.2, amount: 0.9 },
          { code: 'T2', name: '가', qty: 0.25, amount: 100.5 },
          { code: 'T2', name: '가', qty: 0.75, amount: 200.7 },
          { code: 'T3', name: '가', qty: '1,000', amount: '12,345.9' },
        ],
        350.7,
      ),
    )
    expect(rows.map(({ code, qty, amount }) => [code, qty, amount])).toEqual([
      ['T1', 0.3, 0],
      ['T2', 1, 300],
      ['T3', 1000, 12_345],
    ])
    expect(sum).toBe(350)
  })

  it('AC-11406.1: 빈칸 · 숫자 아닌 글자는 그 줄 몫만 더하지 않고, 코드 칸이 빈 줄은 건너뛴다', () => {
    const { rows } = got(
      'rx',
      dayRxRows(
        [
          { code: 'Q1', name: '가', qty: null, amount: '-' },
          { code: 'Q1', name: '가', qty: 2, amount: 100 },
          { code: null, name: '이어진 이름', qty: 5, amount: 500 },
          { code: '  ', name: '빈칸 코드', qty: 6, amount: 600 },
        ],
        100,
      ),
    )
    expect(rows).toEqual([{ code: 'Q1', name: '가', qty: 2, amount: 100 }])
  })

  it('AC-11406.1: 합계 글자는 코드 칸 · 처방명칭 칸 어느 쪽이어도, 합계 줄이 없거나 둘이면 sum은 null(파일은 받음)', () => {
    expect(got('rx', rxRows({ span: DAY, totalBy: 'name' })).sum).toBe(673_795)
    expect(got('rx', dayRxRows(RX_LINES, 'none')).sum).toBeNull()
    expect(got('rx', [...dayRxRows(), lineOf(RX_HEADER, { 처방명칭: '합 계', 총액: 999 })]).sum).toBeNull()
  })

  it('AC-11406.1: 총투여량 칸이 없으면 columns에 들고 총액은 읽는다 · 코드 칸이 둘이면 줄이 없다', () => {
    const noQty = ['코드', '처방명칭', '총액']
    expect(got('rx', [[`[조 회 일] ${DAY}`], noQty, ['A1', '가', 100], ['합계', null, 100]])).toEqual({
      kind: 'rx', date: DAY, rows: [{ code: 'A1', name: '가', qty: 0, amount: 100 }], sum: 100, columns: ['총투여량'],
    })
    const twoCodes = ['코드', '처방명칭', '총투여량', '총액', '코드']
    expect(got('rx', [[`[조 회 일] ${DAY}`], twoCodes, ['A1', '가', 1, 100, 'A1'], [null, '합계', 1, 999]])).toEqual({
      kind: 'rx', date: DAY, rows: [], sum: 999, columns: ['코드'],
    })
  })

  it('AC-11406.1: 내원일별 위쪽 표 → 합계 줄, 없으면 그날 줄 하나', () => {
    expect(got('visits', dayVisitsRows())).toEqual({ kind: 'visits', date: DAY, people: 97, fresh: 7, columns: [] })
    expect(got('visits', visitsRows({ span: DAY, lines: [[DAY, 50, 5]], total: [60, 6] }))).toMatchObject({ people: 60, fresh: 6 })
    for (const day of [DAY, '2026.11.23', '2026/11/23', ` ${DAY} `, 46349]) {
      const rows = visitsRows({ span: DAY, lines: [['2026-11-22', 10, 1], [day, 20, 2], ['2026-11-24', 30, 3]], total: 'none' })
      expect(got('visits', rows)).toMatchObject({ people: 20, fresh: 2, columns: [] })
    }
  })

  it('AC-11406.1: 합계 줄도 그날 줄도 하나로 못 정하면 값은 null이고 columns에 합계', () => {
    const none = { people: null, fresh: null, columns: ['합계'] }
    expect(got('visits', visitsRows({ span: DAY, lines: [['2026-11-22', 10, 1]], total: 'none' }))).toMatchObject(none)
    expect(got('visits', visitsRows({ span: DAY, lines: [[DAY, 10, 1], [DAY, 20, 2]], total: 'none' }))).toMatchObject(none)
    expect(got('visits', visitsRows({ span: DAY, lines: [[DAY, 10, 1], ['합계', 10, 1]], total: [10, 1] }))).toMatchObject(none)
  })

  it('AC-11406.1: 인원 칸은 0 이상 정수만 — 쉼표 글자는 되고 빈칸 · 글자 · 소수 · 음수는 null(columns에는 없음)', () => {
    expect(got('visits', dayVisitsRows('1,234', 7))).toMatchObject({ people: 1234, fresh: 7 })
    for (const bad of [null, '많음', 97.5, -1, '-3']) expect(got('visits', dayVisitsRows(bad, bad))).toMatchObject({ people: null, fresh: null, columns: [] })
  })

  it('AC-11406.1: 예약환자통계 위쪽 표 → 예약건수 · 이행건수, 이행건수 칸이 없으면 그 값만 null', () => {
    expect(got('rsv', erpRsvRows())).toEqual({ kind: 'rsv', date: DAY, total: 32, visited: 25, columns: [] })
    expect(got('rsv', erpRsvRows({ lines: [['2026-11-22', 10, 8], ['2026.11.23', 20, 15]] }))).toMatchObject({ total: 20, visited: 15 })
    expect(got('rsv', erpRsvRows({ header: ERP_RSV_HEADER.filter((name) => name !== '이행건수') }))).toEqual({
      kind: 'rsv', date: DAY, total: 32, visited: null, columns: ['이행건수'],
    })
    expect(got('rsv', erpRsvRows({ lines: [['합계', 1, 1], ['합계', 1, 1]] }))).toMatchObject({ total: null, visited: null, columns: ['합계'] })
  })
})

describe('AC-11406.2 받지 않는 파일 — 지금 오류 번호', () => {
  const books = {
    income: (span: string | null) => incomeRows({ span }),
    rx: (span: string | null) => dayRxRows(undefined, 'auto', span),
    visits: (span: string | null) => dayVisitsRows(97, 7, span),
    visitPatients: (span: string | null) => dayPatientRows(undefined, span),
    rsv: (span: string | null) => erpRsvRows({ span }),
    rsvPatients: (span: string | null) => erpRsvPatientRows({ span, people: [{ day: '내일', chart: '880077' }] }),
  } as const
  const KINDS = Object.keys(books) as Array<keyof typeof books>

  it.each(KINDS)('AC-11406.2: %s — 하루가 아니면 E-UIS-ONE-DAY(조회일을 함께)', (kind) => {
    expect(read(books[kind]('2026-11-16 ~ 2026-11-22'))).toEqual(refused('E-UIS-ONE-DAY', kind, '2026-11-16', '2026-11-22'))
  })
  it.each(KINDS)('AC-11406.2: %s — 조회일이 없거나 못 읽으면 E-UIS-DATE', (kind) => {
    expect(read(books[kind](null))).toEqual(refused('E-UIS-DATE', kind))
    expect(read(books[kind]('못 읽는 글자'))).toEqual(refused('E-UIS-DATE', kind))
  })
  it.each(KINDS)('AC-11406.2: %s — 오늘 뒤면 E-UIS-FUTURE, 오늘은 받는다', (kind) => {
    expect(read(books[kind]('2026-11-28'))).toEqual(refused('E-UIS-FUTURE', kind, '2026-11-28'))
    expect(read(books[kind](TODAY))).toMatchObject({ status: 'read', read: { date: TODAY } })
  })

  it('AC-11406.2: 외/입 구분이 전체가 아니면 E-UIS-FILTER(빈 값 · 전체는 됨)', () => {
    expect(read(incomeRows({ span: DAY, filter: '외래' }))).toEqual(refused('E-UIS-FILTER', 'income', DAY))
    expect(read(rxRows({ span: DAY, filter: '입원' }))).toEqual(refused('E-UIS-FILTER', 'rx', DAY))
    expect(read(incomeRows({ span: DAY, filter: '' })).status).toBe('read')
    expect(read(incomeRows({ span: DAY, filter: null })).status).toBe('read')
  })

  it('AC-11406.2: 여럿이 틀리면 조회일 → 조건 → 줄 차례로 첫 까닭', () => {
    expect(read(incomeRows({ span: '2026-11-16 ~ 2026-11-22', filter: '외래', noTotal: true }))).toMatchObject({ code: 'E-UIS-ONE-DAY' })
    expect(read(incomeRows({ span: DAY, filter: '외래', noTotal: true }))).toMatchObject({ code: 'E-UIS-FILTER' })
  })

  it('AC-11406.2: 모르는 엑셀 · 깨진 파일 · 빈 파일 · 50MB 넘는 파일', () => {
    expect(read([['이름', '금액'], ['가', 1]])).toEqual(refused('E-UIS-KIND', null))
    const brokenZip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    const brokenOle = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...Array<number>(504).fill(0)])
    for (const broken of [brokenZip, brokenOle]) expect(readErpFile(broken, TODAY)).toEqual(refused('E-UIS-UNREADABLE', null))
    expect(readErpFile(new Uint8Array(), TODAY)).toEqual(refused('E-UIS-KIND', null))
    expect(readErpFile(new Uint8Array(MAX_BYTES + 1), TODAY)).toEqual(refused('E-UIS-TOO-BIG', null))
  })
})

describe('AC-11406.3 예약환자통계 아래쪽 표 — 날짜는 예약일 칸에서 먼저', () => {
  type Line = [day: Cell, chart: Cell, visit?: Cell]
  const people = (...list: Line[]): RsvPerson[] => list.map(([day, chart, visit]) => ({ day, chart, visit: visit ?? null }))
  const rsv = (span: string | null, ...list: Line[]) => read(erpRsvPatientRows({ span, people: people(...list) }))

  it('AC-11406.3: 줄 수 · 방문 · 서로 다른 차트번호 수(앞 0 · 빈칸 · 숫자 칸이 달라도 같은 사람)', () => {
    expect(read(erpRsvPatientRows())).toEqual({ status: 'read', read: { kind: 'rsvPatients', date: DAY, rows: 4, visited: 3, people: 3, columns: [] } })
    const list: Line[] = [
      [DAY, '9000001', '방문'],
      [DAY, 9000001, '미방문'],
      [DAY, ' 9000001 ', '방문'],
      [DAY, '09000001', '방문취소'],
      [DAY, '9000002', null],
      [DAY, '1', '방문'],
    ]
    expect(rsv(DAY, ...list)).toMatchObject({ read: { rows: 6, visited: 3, people: 3 } })
  })

  it('AC-11406.3: 예약일이 모두 같은 하루면 조회일이 기간이거나 없어도 그날로 받는다', () => {
    expect(rsv('2026-11-01 ~ 2026-11-26', [DAY, '1'], [`${DAY} 09:00`, '2'])).toMatchObject({ status: 'read', read: { date: DAY, rows: 2 } })
    expect(rsv(null, [DAY, '1'])).toMatchObject({ status: 'read', read: { date: DAY } })
  })

  it('AC-11406.3: 다른 날이 섞이면 E-UIS-ONE-DAY(처음 ~ 끝 날)', () => {
    expect(rsv(DAY, [DAY, '1'], ['2026-11-25 09:00', '2'], ['2026-11-22', '3'])).toEqual(refused('E-UIS-ONE-DAY', 'rsvPatients', '2026-11-22', '2026-11-25'))
  })

  it('AC-11406.3: 날짜를 못 찾은 줄은 판단에서 빼고, 어느 줄에서도 못 찾으면 조회일', () => {
    expect(rsv('2026-11-20', [DAY, '1'], ['내일', '2'], [null, '3'])).toMatchObject({ read: { date: DAY, rows: 3 } })
    expect(rsv(DAY, ['14:30', '1'], [null, '2'])).toMatchObject({ read: { date: DAY, rows: 2 } })
    expect(rsv(null, ['14:30', '1'])).toEqual(refused('E-UIS-DATE', 'rsvPatients'))
  })

  it('AC-11406.3: 연도 없는 예약일은 조회일의 해, 조회일이 없으면 오늘의 해', () => {
    expect(rsv('2025-12-01 ~ 2025-12-31', ['12/05 09:00', '1'])).toMatchObject({ read: { date: '2025-12-05' } })
    expect(rsv(null, ['11/05', '1'])).toMatchObject({ read: { date: '2026-11-05' } })
  })

  it('AC-11406.3: 차트번호 꼴이 아닌 줄(합계 · 글)은 날짜도 보지 않고 세지도 않는다, 환자 줄이 없으면 0', () => {
    const footer: Row[] = [['합계', '1건'], ['2026-11-30', '가짜'], ['출력 2026-11-30 10:12']]
    expect(read(erpRsvPatientRows({ people: people([DAY, '1', '방문']), footer }))).toMatchObject({ read: { date: DAY, rows: 1, visited: 1, people: 1 } })
    expect(rsv(DAY)).toMatchObject({ read: { date: DAY, rows: 0, visited: 0, people: 0 } })
  })

  it('AC-11406.3: 방문여부 칸이 둘이면 방문 0 · columns, 나머지 셈은 그대로', () => {
    const rows = erpRsvPatientRows({ header: [...ERP_RSV_PATIENTS_HEADER, '방문여부'] })
    expect(read(rows)).toMatchObject({ read: { rows: 4, visited: 0, people: 3, columns: ['방문여부'] } })
  })
})

describe('AC-11406.4 내원일별 아래쪽 표 — 만 나이 10살 띠 열과 신규 · 그 밖', () => {
  const patients = (lines: readonly PatientLine[], span = DAY) => got('visitPatients', dayPatientRows(lines, span))
  const one = (rrn: Cell, isNew = false): PatientLine => ({ chart: '9000001', rrn, isNew })
  const bandsOf = (lines: readonly PatientLine[], span?: string) => {
    const { bands } = patients(lines, span)
    expect(bands).toHaveLength(10)
    return { fresh: bands.map((b) => b.fresh), rest: bands.map((b) => b.rest) }
  }
  const at = (...slots: number[]) => Array.from({ length: 10 }, (_, i) => slots.filter((s) => s === i).length)

  it('AC-11406.4: 가짜 하루 열일곱 명 → 줄 수 · 신규 수 · 띠 · 나이 못 셈', () => {
    const facts = got('visitPatients', patientRows({ span: '2026-11-03', repeatEvery: 5, blankEvery: 7, footer: [['합계', '17명']] }))
    expect(facts).toMatchObject({ kind: 'visitPatients', date: '2026-11-03', rows: PATIENT_LINES.length, fresh: 3, noAge: 4, columns: [] })
    expect(facts.bands.map((b) => b.fresh)).toEqual([0, 1, 0, 1, 0, 0, 0, 0, 0, 1])
    expect(facts.bands.map((b) => b.rest)).toEqual([1, 1, 2, 0, 1, 1, 1, 1, 1, 1])
    expect(facts.bands.reduce((s, b) => s + b.fresh + b.rest, 0) + facts.noAge).toBe(facts.rows)
  })

  it('AC-11406.4: 9살 · 10살 · 0살 · 89살 · 90살 · 99살 · 100살 넘음 — 마지막 띠는 90살부터 모두', () => {
    expect(bandsOf([one('170101-3******', true), one('160101-4******', true), one('261123-3******')])).toEqual({ fresh: at(0, 1), rest: at(0) })
    expect(bandsOf([one('370101-1******'), one('360101-1******'), one('270101-1******'), one('260101-2******', true), one('991231-9******')])).toEqual({
      fresh: at(9),
      rest: at(8, 9, 9, 9),
    })
  })

  it('AC-11406.4: 그날로 만 나이를 센다(생일 전날 39살 · 당일 40살)', () => {
    const lines = [one('861124-1******'), one('861123-2******')]
    expect(bandsOf(lines).rest).toEqual(at(3, 4))
    expect(bandsOf(lines, '2026-11-22').rest).toEqual(at(3, 3))
    expect(bandsOf(lines, '2026-11-24').rest).toEqual(at(4, 4))
  })

  it.each([
    ['800101-1******', 4],
    ['800101-2******', 4],
    ['800101-5******', 4],
    ['800101-6******', 4],
    ['100101-3******', 1],
    ['100101-4******', 1],
    ['100101-7******', 1],
    ['100101-8******', 1],
    ['990101-9******', 9],
    ['990101-0******', 9],
    ['8001011******', 4],
    [' 800101 - 1 ****** ', 4],
    ['80-01-01-1-***', 4],
  ])('AC-11406.4: 주민번호 앞 일곱 자 %j → 띠 %i', (rrn, band) => {
    expect(bandsOf([one(rrn)]).rest).toEqual(at(band))
  })

  it.each([null, '가짜-1******', '800230-1******', '801301-1******', '261231-4******', '800101', '800101-*******', '80O101-1******', '８００１０１-1******', '', '-', 8001011])(
    'AC-11406.4: 나이를 셀 수 없으면 noAge(%j)',
    (rrn) => {
      expect(patients([one(rrn, true), one('800101-1******')])).toMatchObject({ rows: 2, fresh: 1, noAge: 1 })
    },
  )

  it('AC-11406.4: 환자 줄 = 차트번호가 숫자 1~12자리인 줄만', () => {
    const rrn = '800101-1******'
    const yes: Cell[] = ['1', '123456789012', 9000001, 999_999_999_999, ' 9000002 ']
    const no: Cell[] = ['1234567890123', 1_000_000_000_000, 'A9000003', '9000-004', '9000 005', 9000006.5, -9000007, '-9000008', null]
    const facts = patients([...yes.map((chart) => ({ chart, rrn })), ...no.map((chart) => ({ chart, rrn, isNew: true }))])
    expect(facts).toMatchObject({ rows: 5, fresh: 0, noAge: 0 })
    expect(facts.bands[4]).toEqual({ fresh: 0, rest: 5 })
  })

  it('AC-11406.4: 신규환자 칸이 `신규`(빈칸 뺌)인 줄만 신규, 그 밖은 모두 그 밖', () => {
    const texts: Cell[] = ['신규', ' 신 규 ', null, '재진', '신규아님', 1]
    const facts = patients(texts.map((newText) => ({ chart: '1', rrn: '800101-1******', newText })))
    expect(facts).toMatchObject({ rows: 6, fresh: 2 })
    expect(facts.bands[4]).toEqual({ fresh: 2, rest: 4 })
  })

  it('AC-11406.4: 주민등록번호 칸이 둘이면 모두 noAge · columns, 환자 줄이 없으면 0과 열 칸', () => {
    const header = ['차트번호', '주민등록번호', '신규환자', '주민등록번호']
    const rows: Row[] = [[`[조 회 일] ${DAY}`], header, ['1', '800101-1******', '신규', '800101-1******'], ['2', '800101-1******', null, '800101-1******']]
    expect(got('visitPatients', rows)).toMatchObject({ rows: 2, fresh: 1, noAge: 2, columns: ['주민등록번호'] })
    const none = patients([])
    expect(none).toMatchObject({ rows: 0, fresh: 0, noAge: 0 })
    expect(none.bands).toEqual(Array.from({ length: 10 }, () => ({ fresh: 0, rest: 0 })))
  })
})

describe('AC-11406.6 결과에는 숫자 · 날짜 · 처방 코드 · 처방명 · 칸 이름만', () => {
  it('AC-11406.6: 여섯 종류와 받지 않은 파일의 결과 글에 지어낸 환자 글자가 하나도 없다', () => {
    const files = [
      incomeRows({ span: DAY }),
      dayRxRows(),
      dayVisitsRows(),
      dayPatientRows(),
      erpRsvRows(),
      erpRsvPatientRows(),
      erpRsvPatientRows({ people: [{ day: DAY, chart: '880077' }, { day: '2026-11-25', chart: '880078' }] }),
      [['홍길동', '900101-1234567', '010-0000-0000']],
    ].map(read)
    expect(files.map((f) => (f.status === 'read' ? f.read.kind : 'refused'))).toEqual(['income', 'rx', 'visits', 'visitPatients', 'rsv', 'rsvPatients', 'refused', 'refused'])
    const json = JSON.stringify(files)
    for (const text of FAKE_TEXTS) expect(json).not.toContain(text)
  })

  it('AC-11406.6: 환자별 표 결과의 열쇠는 정한 것뿐이다(차트번호 · 주민번호가 실릴 자리가 없다)', () => {
    expect(Object.keys(got('visitPatients', dayPatientRows())).sort()).toEqual(['bands', 'columns', 'date', 'fresh', 'kind', 'noAge', 'rows'])
    expect(Object.keys(got('rsvPatients', erpRsvPatientRows())).sort()).toEqual(['columns', 'date', 'kind', 'people', 'rows', 'visited'])
  })

  it('AC-11406.6: 처방명칭이 전화 · 주민번호 모양이면 이름만 비우고, 처방 코드가 그 모양이면 파일을 받지 않는다', () => {
    expect(got('rx', dayRxRows([{ code: 'A1', name: '010-1234-5678', qty: 1, amount: 10 }])).rows).toEqual([{ code: 'A1', name: null, qty: 1, amount: 10 }])
    expect(read(dayRxRows([{ code: '900101-1234567', name: '가', qty: 1, amount: 10 }]))).toEqual(refused('E-UIS-ROW', 'rx', DAY))
  })
})

describe('AC-11406.7 지금 의사랑 읽기는 그대로', () => {
  it('AC-11406.7: 같은 엑셀을 지금 읽기로 읽은 결과가 ERP 읽기 앞뒤로 같고, 예약환자통계는 여전히 건너뛴다', () => {
    const books = [incomeRows(), rxRows(), visitsRows(), patientRows(), erpRsvRows(), erpRsvPatientRows()].map((rows) => bookBytes(rows))
    const before = books.map((bytes) => readUisFile(bytes, TODAY))
    for (const bytes of books) readErpFile(bytes, TODAY)
    expect(books.map((bytes) => readUisFile(bytes, TODAY))).toEqual(before)
    expect(before.map((r) => r.status)).toEqual(['read', 'read', 'read', 'read', 'skipped', 'skipped'])
  })
})
