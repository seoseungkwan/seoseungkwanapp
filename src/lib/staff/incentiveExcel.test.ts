import * as XLSX from 'xlsx'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CareKind, IncentiveEntry } from '@/types/staff'
import { downloadIncentiveExcel, incentiveBook, incentiveWorkbook, type IncentiveExcelInput } from './incentiveExcel'

// 인센티브 엑셀(spec incentive-items REQ-13807). incentiveBook은 순수 함수라 줄 글만 보고, 엑셀 통은 파일로 썼다 다시 읽어 칸을 본다.
// downloadIncentiveExcel은 writeFile만 흉내 낸다. 사람 · 금액은 지어낸 것이다

vi.mock('xlsx', async (importOriginal) => ({ ...(await importOriginal<typeof import('xlsx')>()), writeFile: vi.fn() }))

afterEach(() => {
  vi.mocked(XLSX.writeFile).mockClear()
})

const care = (group: string, itemId: string, name: string, price: number, percent: number | null, count: number | null): IncentiveEntry => ({
  ruleId: null,
  name,
  method: 'priced',
  unitAmount: price,
  percent,
  count,
  sales: null,
  itemId,
  group,
})
const rule = (method: 'per_case' | 'percent' | 'fixed', name: string, value: number, done: number | null): IncentiveEntry => ({
  ruleId: `r-${name}`,
  name,
  method,
  unitAmount: method === 'percent' ? null : value,
  percent: method === 'percent' ? value : null,
  count: method === 'per_case' ? done : null,
  sales: method === 'percent' ? done : null,
})

const KINDS: CareKind[] = [
  {
    id: 'shock',
    name: '충격파',
    staff: ['lee', 'park'],
    items: [
      { id: 's2', name: '2000타', price: 50_000, rates: { lee: 10, park: 8 } },
      { id: 'sv', name: '서비스', price: 0, rates: { lee: 0, park: 0 } },
    ],
  },
  {
    id: 'manual',
    name: '도수치료',
    staff: ['lee', 'choi'],
    items: [
      { id: 'm3', name: '30분', price: 80_000, rates: { lee: 10, choi: 7.5 } },
      { id: 'mt', name: '체험', price: 30_000, rates: { lee: 5 } },
    ],
  },
]

const INPUT: IncentiveExcelInput = {
  month: '2026-11',
  hospitalName: '○○정형외과',
  care: KINDS,
  people: [
    { staffId: 'choi', name: '최민준', job: '방사선사', incentives: [care('도수치료', 'm3', '30분', 80_000, 7.5, 3), care('도수치료', 'mt', '체험', 30_000, null, 2)] },
    { staffId: 'kim', name: '김하늘', job: '간호조무사', incentives: [rule('fixed', '고정 수당', 100_000, null)] },
    {
      staffId: 'lee',
      name: '이도윤',
      job: '물리치료사',
      incentives: [
        care('충격파', 's2', '2000타', 50_000, 10, 24),
        care('충격파', 'sv', '서비스', 0, 0, 5),
        care('도수치료', 'm3', '30분', 80_000, 10, 14),
        care('도수치료', 'mt', '체험', 30_000, 5, null),
        rule('per_case', '도수치료 급여', 5_000, 32),
      ],
    },
    { staffId: 'jung', name: '정유나', job: '원무', incentives: [] },
    {
      staffId: 'park',
      name: '박서연',
      job: '물리치료사',
      incentives: [care('충격파', 's2', '2000타', 50_000, 8, null), care('충격파', 'sv', '서비스', 0, 0, null), rule('percent', '도수치료 비급여', 10, 3_150_000)],
    },
  ],
}

describe('AC-13807.1: 첫 시트는 화면과 같은 표', () => {
  it('AC-13807.1: 파일 이름 · 안내 줄 · 종류마다 건수 표 · 사람별 합계가 화면 차례 · 화면 숫자 그대로다', () => {
    const book = incentiveBook(INPUT)
    expect(book.fileName).toBe('2026-11 인센티브 (○○정형외과).xlsx')
    expect(book.sheets.map((sheet) => sheet.name)).toEqual(['11월 인센티브', '계산 내역'])
    expect(book.sheets[0].rows).toEqual([
      ['2026년 11월 인센티브 · ○○정형외과 · 금액 단위 원'],
      [],
      ['충격파'],
      ['이름', '직종', '2000타 (건)', '서비스 (건)', '인센티브 (원)'],
      ['이도윤', '물리치료사', 24, 5, 120_000],
      ['박서연', '물리치료사', null, null, 0],
      ['합계', null, 24, 5, 120_000],
      [],
      ['도수치료'],
      ['이름', '직종', '30분 (건)', '체험 (건)', '인센티브 (원)'],
      ['최민준', '방사선사', 3, 2, 18_000],
      ['이도윤', '물리치료사', 14, null, 112_000],
      ['합계', null, 17, 2, 130_000],
      [],
      ['사람별 합계'],
      ['이름', '직종', '충격파', '도수치료', '그 밖 (건당 · 매출의 % · 고정)', '합계 (원)'],
      ['최민준', '방사선사', 0, 18_000, 0, 18_000],
      ['김하늘', '간호조무사', 0, 0, 100_000, 100_000],
      ['이도윤', '물리치료사', 120_000, 112_000, 160_000, 392_000],
      ['박서연', '물리치료사', 0, 0, 315_000, 315_000],
      ['합계', null, 120_000, 130_000, 575_000, 825_000],
    ])
  })

  it('AC-13807.1: 치료 항목이 없는 달은 사람별 합계 표만 있다', () => {
    const people = INPUT.people.filter((p) => p.staffId === 'kim')
    expect(incentiveBook({ ...INPUT, month: '2026-09', care: [], people }).sheets[0]).toEqual({
      name: '9월 인센티브',
      rows: [
        ['2026년 9월 인센티브 · ○○정형외과 · 금액 단위 원'],
        [],
        ['사람별 합계'],
        ['이름', '직종', '그 밖 (건당 · 매출의 % · 고정)', '합계 (원)'],
        ['김하늘', '간호조무사', 100_000, 100_000],
        ['합계', null, 100_000, 100_000],
      ],
    })
  })
})

describe('AC-13807.2: 둘째 시트는 계산 내역', () => {
  it('AC-13807.1·AC-13807.2: 사람마다 그때 가격 · 항목이 다른 달은 없는 칸은 비우고, 금액은 그 사람 줄 가격으로 센다', () => {
    const people = [
      { staffId: 'lee', name: '이도윤', job: '물리치료사', incentives: [care('충격파', 's2', '2000타', 50_000, 10, 2), care('충격파', 'old', '5000타', 110_000, 10, 1)] },
      { staffId: 'park', name: '박서연', job: '물리치료사', incentives: [care('충격파', 's2', '2000타', 60_000, 10, 3)] },
    ]
    const [first, detail] = incentiveBook({ ...INPUT, people }).sheets
    expect(first.rows.slice(3, 7)).toEqual([
      ['이름', '직종', '2000타 (건)', '5000타 (건)', '인센티브 (원)'],
      ['이도윤', '물리치료사', 2, 1, 21_000],
      ['박서연', '물리치료사', 3, null, 18_000],
      ['합계', null, 5, 1, 39_000],
    ])
    expect(detail.rows.slice(1, 4).map((row) => [row[0], row[3], row[4], row[8]])).toEqual([
      ['이도윤', '2000타', 50_000, 10_000],
      ['이도윤', '5000타', 110_000, 11_000],
      ['박서연', '2000타', 60_000, 18_000],
    ])
    expect([first.rows.at(-1)!.at(-1), detail.rows.at(-1)!.at(-1)]).toEqual([39_000, 39_000])
  })

  it('AC-13807.2: 사람마다 항목 하나가 한 줄이고 합계가 첫 시트와 같다', () => {
    expect(incentiveBook(INPUT).sheets[1].rows).toEqual([
      ['이름', '직종', '구분', '항목', '가격 · 단가 (원)', '%', '건수', '매출 (원)', '인센티브 (원)'],
      ['최민준', '방사선사', '도수치료', '30분', 80_000, 7.5, 3, null, 18_000],
      ['최민준', '방사선사', '도수치료', '체험', 30_000, null, 2, null, 0],
      ['김하늘', '간호조무사', '고정 수당', '고정 수당', 100_000, null, null, null, 100_000],
      ['이도윤', '물리치료사', '충격파', '2000타', 50_000, 10, 24, null, 120_000],
      ['이도윤', '물리치료사', '충격파', '서비스', 0, 0, 5, null, 0],
      ['이도윤', '물리치료사', '도수치료', '30분', 80_000, 10, 14, null, 112_000],
      ['이도윤', '물리치료사', '도수치료', '체험', 30_000, 5, null, null, 0],
      ['이도윤', '물리치료사', '건당 정액', '도수치료 급여', 5_000, null, 32, null, 160_000],
      ['박서연', '물리치료사', '충격파', '2000타', 50_000, 8, null, null, 0],
      ['박서연', '물리치료사', '충격파', '서비스', 0, 0, null, null, 0],
      ['박서연', '물리치료사', '매출의 %', '도수치료 비급여', null, 10, null, 3_150_000, 315_000],
      ['합계', null, null, null, null, null, null, null, 825_000],
    ])
  })
})

describe('AC-13807.3: 엑셀 칸', () => {
  const reread = (input: IncentiveExcelInput) =>
    XLSX.read(XLSX.write(incentiveWorkbook(incentiveBook(input)), { type: 'array', bookType: 'xlsx' }) as ArrayBuffer, { type: 'array', cellNF: true, cellFormula: true })

  it('AC-13807.3: 금액 · 건수는 천 단위 쉼표 숫자 칸, %는 소수가 그대로 보이는 숫자 칸이다', () => {
    const file = reread(INPUT)
    expect(file.SheetNames).toEqual(['11월 인센티브', '계산 내역'])
    const first = file.Sheets['11월 인센티브']
    expect(first['C5']).toMatchObject({ t: 'n', v: 24, z: '#,##0' })
    expect(first['E5']).toMatchObject({ t: 'n', v: 120_000, w: '120,000' })
    expect(first['C6']).toBeUndefined()
    const detail = file.Sheets['계산 내역']
    expect(detail['E2']).toMatchObject({ t: 'n', v: 80_000, w: '80,000' })
    expect(detail['F2']).toMatchObject({ t: 'n', v: 7.5, w: '7.5' })
    expect(detail['I13']).toMatchObject({ t: 'n', v: 825_000, w: '825,000' })
  })

  it('AC-13807.3: 칸 너비는 가장 긴 머리 · 값이 들어가고, 제목 · 안내 줄 때문에 넓어지지 않는다', () => {
    const wide = (text: string) => [...text].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0x2e80 ? 2 : 1), 0)
    const book = incentiveBook(INPUT)
    const file = incentiveWorkbook(book)
    for (const { name, rows } of book.sheets) {
      const widths = file.Sheets[name]['!cols']!.map((col) => col.wch!)
      for (const row of rows.filter((r) => r.length > 1)) row.forEach((value, c) => expect(widths[c], `${name} ${value}`).toBeGreaterThanOrEqual(wide(typeof value === 'number' ? value.toLocaleString('en-US') : (value ?? ''))))
    }
    expect(file.Sheets['11월 인센티브']['!cols']![0].wch).toBeLessThan(wide(book.sheets[0].rows[0][0] as string))
  })

  it('AC-13807.3: 이름이 =로 시작해도 글자 칸이고 셈이 되지 않는다', () => {
    const people = [{ staffId: 'x', name: '=1+1', job: '원무', incentives: [rule('fixed', '고정 수당', 1_000, null)] }]
    const cell = reread({ ...INPUT, people, care: [] }).Sheets['계산 내역']['A2'] as XLSX.CellObject
    expect(cell).toMatchObject({ t: 's', v: '=1+1' })
    expect(cell.f).toBeUndefined()
  })
})

describe('AC-13807.4: 내려받기', () => {
  it('AC-13807.4: 그달 이름으로 파일 하나를 그 PC에 쓴다', () => {
    downloadIncentiveExcel(incentiveBook(INPUT))
    expect(vi.mocked(XLSX.writeFile)).toHaveBeenCalledTimes(1)
    const [book, name] = vi.mocked(XLSX.writeFile).mock.calls[0]
    expect(name).toBe('2026-11 인센티브 (○○정형외과).xlsx')
    expect(book.SheetNames).toEqual(['11월 인센티브', '계산 내역'])
  })
})
