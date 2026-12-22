import * as XLSX from 'xlsx'
import { describe, expect, it, vi } from 'vitest'
import { uisBook, type UisBookInput } from './book'

const PEOPLE = '나이대 · 성별 · 동네'
const SHEETS = ['날짜별 환자', '날짜별 매출', '처방별', '원장님별', PEOPLE, '안내']

function sample(): UisBookInput {
  return {
    month: '2026-11',
    made: '2026-12-01 09:30',
    days: [
      { day: '2026-11-13', visits: 8, fresh: 2 },
      { day: '2026-11-02', visits: 13, fresh: 3 },
      { day: '2026-11-07', visits: 6, fresh: 0 },
    ],
    sales: [
      { day: '2026-11-07', total: 45_000, covered: 36_000, uncovered: 9_000, cash: 0, card: 45_000 },
      { day: '2026-11-13', total: 62_000, covered: 50_000, uncovered: 12_000, cash: 7_000, card: 55_000 },
      { day: '2026-11-02', total: 93_000, covered: 61_000, uncovered: 32_000, cash: 20_000, card: 73_000 },
    ],
    rx: [{ code: 'RX01', name: '가상처방', qty: 7, amount: 21_000 }],
    doctors: [
      { room: '1진료실', visits: 17, fresh: 3, amount: 115_000 },
      { room: '2진료실', visits: 8, fresh: 2, amount: null },
      { room: '3진료실', visits: 2, fresh: 0, amount: 0 },
    ],
    people: {
      ages: [{ label: '20대', count: 3 }, { label: '30대', count: 8 }],
      sexes: [{ label: '남', count: 4 }, { label: '여', count: 7 }],
      towns: [{ label: '다섯동', count: 5 }, { label: '네명동', count: 4 }, { label: '두명동', count: 2 }],
    },
    gaps: ['11월 3일 환자별 수납', '11월 9일 처방량'],
  }
}

function readBook(input: UisBookInput): XLSX.WorkBook {
  const bytes = uisBook(input)
  expect(bytes).toBeInstanceOf(ArrayBuffer)
  return XLSX.read(bytes, { type: 'array', cellNF: true })
}

function rowsOf(book: XLSX.WorkBook, name: string): unknown[][] {
  return XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name], { header: 1, raw: true, defval: null, blankrows: false })
}

function dailyRows(book: XLSX.WorkBook, name: string): unknown[][] {
  const rows = rowsOf(book, name)
  const firstDay = rows.findIndex(([day]) => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day))
  return rows.slice(firstDay)
}

function allCells(book: XLSX.WorkBook): XLSX.CellObject[] {
  return book.SheetNames.flatMap((name) =>
    Object.entries(book.Sheets[name])
      .filter(([ref]) => !ref.startsWith('!'))
      .map(([, cell]) => cell as XLSX.CellObject),
  )
}

// 나이대 · 성별 · 동네가 어느 줄에서 시작하든, 같은 이름이 두 번 나오면 두 수가 모두 잡힌다.
function counts(rows: unknown[][], label: string): unknown[] {
  return rows.flatMap((row) => row.flatMap((value, i) => (value === label ? [row[i + 1]] : [])))
}

describe('의사랑 합계 엑셀', () => {
  it('AC-18111.1: 정해진 여섯 장을 차례로 쓰고 날짜별 두 장은 날짜순으로 정렬해 마지막에 열마다 합계를 낸다', () => {
    const book = readBook(sample())
    expect(book.SheetNames).toEqual(SHEETS)
    expect(dailyRows(book, '날짜별 환자')).toEqual([
      ['2026-11-02', 13, 3, 10],
      ['2026-11-07', 6, 0, 6],
      ['2026-11-13', 8, 2, 6],
      ['합계', 27, 5, 22],
    ])
    // 화면이 담는다고 알리는 '환자 수 · 신환 · 재진'(AC-18111.4)
    expect(rowsOf(book, '날짜별 환자')).toContainEqual(['날짜', '온 환자', '신환', '재진'])
    expect(dailyRows(book, '날짜별 매출')).toEqual([
      ['2026-11-02', 93_000, 61_000, 32_000, 20_000, 73_000],
      ['2026-11-07', 45_000, 36_000, 9_000, 0, 45_000],
      ['2026-11-13', 62_000, 50_000, 12_000, 7_000, 55_000],
      ['합계', 200_000, 147_000, 53_000, 27_000, 173_000],
    ])
  })

  it('AC-18111.1: 수량 · 인원 · 금액은 숫자이고 원장님 금액을 모르면 빈칸, 0원이면 숫자 0이다', () => {
    const book = readBook(sample())
    expect(rowsOf(book, '처방별')).toContainEqual(['RX01', '가상처방', 7, 21_000])
    const doctors = rowsOf(book, '원장님별')
    expect(doctors).toContainEqual(['1진료실', 17, 3, 115_000])
    expect(doctors).toContainEqual(['2진료실', 8, 2, null])
    expect(doctors).toContainEqual(['3진료실', 2, 0, 0])
    const people = rowsOf(book, PEOPLE)
    expect(counts(people, '20대')).toEqual([3])
    expect(counts(people, '30대')).toEqual([8])
    expect(counts(people, '남')).toEqual([4])
    expect(counts(people, '여')).toEqual([7])
    for (const cell of allCells(book)) {
      if (typeof cell.v === 'number') expect(cell.t).toBe('n')
    }
  })

  it('AC-18110.5: 모르는 금액은 0이 아니라 빈칸이고, 모르는 날이 든 칸은 합계도 빈칸이다(0원은 0)', () => {
    const input = sample()
    input.sales[0] = { ...input.sales[0], total: null, covered: null }
    const book = readBook(input)
    expect(dailyRows(book, '날짜별 매출')).toEqual([
      ['2026-11-02', 93_000, 61_000, 32_000, 20_000, 73_000],
      ['2026-11-07', null, null, 9_000, 0, 45_000],
      ['2026-11-13', 62_000, 50_000, 12_000, 7_000, 55_000],
      ['합계', null, null, 53_000, 27_000, 173_000],
    ])
  })

  it('AC-18110.5: 매출을 하나도 못 받은 달의 합계는 0원이 아니라 빈칸이다', () => {
    const book = readBook({ ...sample(), sales: [] })
    expect(rowsOf(book, '날짜별 매출').at(-1)).toEqual(['합계', null, null, null, null, null])
    expect(allCells({ ...book, SheetNames: ['날짜별 매출'] }).some((cell) => cell.t === 'n')).toBe(false)
  })

  it('AC-18111.1: 안내에 달 · 만든 때 · 환자 한 명씩 적힌 줄이 없다는 설명 · 못 받은 항목이 모두 있다', () => {
    const { month, made, gaps } = sample()
    const guide = rowsOf(readBook(sample()), '안내').flat().join(' ')
    expect(guide).toContain(month)
    expect(guide).toContain(made)
    expect(guide).toMatch(/환자.*(?:줄|행|기록|내역|명단).*(?:없|않|제외|미포함)/)
    for (const gap of gaps) expect(guide).toContain(gap)
  })

  it.each([0, 3, 8])('AC-18111.2: 5명은 남기고 4명과 2명은 그 밖 한 줄에 더한다 (기존 그 밖 %i명)', (other) => {
    const input = sample()
    if (other > 0) input.people.towns.push({ label: '그 밖', count: other })
    const book = readBook(input)
    const people = rowsOf(book, PEOPLE)
    expect(counts(people, '다섯동')).toEqual([5])
    expect(counts(people, '그 밖')).toEqual([other + 6])
    expect(allCells(book).map((cell) => cell.v).join('\n')).not.toMatch(/네명동|두명동/)
  })

  it('AC-18111.2: 그 밖에 동네 하나만 들어가고 합이 5명 미만이어도 어느 장에도 그 이름을 쓰지 않는다', () => {
    const input = sample()
    input.people.towns = [{ label: '큰동', count: 8 }, { label: '한곳동', count: 3 }]
    const book = readBook(input)
    const people = rowsOf(book, PEOPLE)
    expect(counts(people, '큰동')).toEqual([8])
    expect(counts(people, '그 밖')).toEqual([3])
    expect(allCells(book).map((cell) => cell.v).join('\n')).not.toContain('한곳동')
  })

  it('AC-18111.2: 집계에 끼워 넣은 환자 정보와 주민번호 · 전화번호 모양이 모든 장의 모든 칸에 없다', () => {
    const extra = {
      chart: '9876543', name: '가상환자', phone: '010-0000-0000', rrn: '000000-1000000',
      birth: '1900-01-02', address: '가상로 999번지',
    }
    const inject = <T extends object>(row: T) => ({ ...extra, ...row }) // 처방의 name은 그대로 둔다.
    const input = sample()
    const injected = inject({
      ...input,
      days: input.days.map(inject),
      sales: input.sales.map(inject),
      rx: input.rx.map(inject),
      doctors: input.doctors.map(inject),
      people: inject({
        ages: input.people.ages.map(inject),
        sexes: input.people.sexes.map(inject),
        towns: input.people.towns.map(inject),
      }),
    })
    const book = readBook(injected)
    expect(book.SheetNames).toEqual(SHEETS)
    for (const cell of allCells(book)) {
      const text = String(cell.v)
      expect(text).not.toMatch(/\d{6}[- ]?\d{7}/)
      expect(text).not.toMatch(/0\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}/)
      for (const value of Object.values(extra)) expect(text).not.toContain(value)
    }
    expect(book.Sheets).toEqual(readBook(sample()).Sheets)
  })

  it('AC-18111.2: = · + · - · @로 시작하는 처방명은 원문 그대로 글자 칸이고 수식이 없다', () => {
    const names = ['=1+2', '+3+4', '-5+6', '@SUM(A1:A2)']
    const input = sample()
    input.rx = names.map((name, i) => ({ code: 'RX' + i, name, qty: 1, amount: 1_000 }))
    const cells = allCells(readBook(input))
    for (const name of names) {
      expect(cells.find((cell) => cell.v === name)).toMatchObject({ t: 's', z: '@' })
    }
    for (const cell of cells) expect(cell.f).toBeUndefined()
  })

  it('AC-18111.1: 모든 목록이 빈 달도 여섯 장을 읽을 수 있다', () => {
    const book = readBook({
      month: '2026-11', made: '2026-12-01 09:30',
      days: [], sales: [], rx: [], doctors: [], people: { ages: [], sexes: [], towns: [] }, gaps: [],
    })
    expect(book.SheetNames).toEqual(SHEETS)
  })

  it('AC-18111.1: 만드는 시각이 달라도 같은 입력이면 바이트가 같다', () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2026-12-01T10:00:00+09:00'))
      const first = new Uint8Array(uisBook(sample()))
      vi.setSystemTime(new Date('2026-12-02T10:00:00+09:00'))
      expect(new Uint8Array(uisBook(sample()))).toEqual(first)
    } finally {
      vi.useRealTimers()
    }
  })
})
