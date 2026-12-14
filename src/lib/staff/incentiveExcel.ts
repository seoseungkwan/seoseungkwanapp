import * as XLSX from 'xlsx'
import type { CareKind, IncentiveEntry, IncentiveMethod } from '@/types/staff'
import { careTables } from './care'
import { incentiveAmount } from './pay'

// 인센티브 [엑셀로 받기](incentive-items REQ-13807, design.md 6절). incentiveBook은 순수 함수(줄 글만), 엑셀 통 · 내려받기는 SheetJS xlsx.
// 첫 시트는 화면과 같은 표(종류마다 건수 → 사람별 합계), 둘째 시트는 항목마다 가격 · % · 건수 · 금액이다.
// 한 달 안에서도 사람마다 그때 가격이 다를 수 있어 가격은 첫 시트 머리가 아니라 둘째 시트 줄마다 적는다

export type IncentiveExcelPerson = { staffId: string; name: string; job: string; incentives: readonly IncentiveEntry[] }
export type IncentiveExcelInput = { month: string; hospitalName: string; people: readonly IncentiveExcelPerson[]; care: readonly CareKind[] }
type Cell = string | number | null
export type IncentiveBook = { fileName: string; sheets: { name: string; rows: Cell[][] }[] }

const METHOD: Record<Exclude<IncentiveMethod, 'priced'>, string> = { per_case: '건당 정액', percent: '매출의 %', fixed: '고정 수당' }
const DETAIL_HEAD = ['이름', '직종', '구분', '항목', '가격 · 단가 (원)', '%', '건수', '매출 (원)', '인센티브 (원)']
const PERCENT_HEAD = '%'
const NUMBER_FORMAT = '#,##0'

const sumOf = (entries: readonly IncentiveEntry[]) => entries.reduce((sum, entry) => sum + incentiveAmount(entry), 0)
const add = (numbers: readonly number[]) => numbers.reduce((sum, n) => sum + n, 0)

/** 종류마다 건수 표(화면 CareTables와 같은 차례 · 숫자). 안 적은 건수는 빈 칸 */
function kindRows(people: readonly IncentiveExcelPerson[], care: readonly CareKind[]): { groups: string[]; rows: Cell[][] } {
  const tables = careTables(people, care)
  const rows = tables.flatMap((table): Cell[][] => {
    const lines = table.rows.flatMap((row) => {
      const person = people.find((p) => p.staffId === row.staffId)
      if (person === undefined) return []
      return [{ person, entries: row.cells.map((index) => (index === null ? null : person.incentives[index])) }]
    })
    const won = lines.map(({ entries }) => sumOf(entries.filter((entry) => entry !== null)))
    return [
      [table.group],
      ['이름', '직종', ...table.items.map((item) => `${item.name} (건)`), '인센티브 (원)'],
      ...lines.map(({ person, entries }, i): Cell[] => [person.name, person.job, ...entries.map((entry) => entry?.count ?? null), won[i]]),
      ['합계', null, ...table.items.map((_, i) => add(lines.map(({ entries }) => entries[i]?.count ?? 0))), add(won)],
      [],
    ]
  })
  return { groups: tables.map((table) => table.group), rows }
}

/** 파일 이름과 시트 둘의 줄(AC-13807.1 · 13807.2). 인센티브가 없는 사람은 빠진다 */
export function incentiveBook(input: IncentiveExcelInput): IncentiveBook {
  const { month, hospitalName, care } = input
  const people = input.people.filter((person) => person.incentives.length > 0)
  const monthNumber = Number(month.slice(5, 7))
  const kinds = kindRows(people, care)
  const sums = people.map(({ incentives }) => [
    ...kinds.groups.map((group) => sumOf(incentives.filter((entry) => entry.method === 'priced' && entry.group === group))),
    sumOf(incentives.filter((entry) => entry.method !== 'priced')),
    sumOf(incentives),
  ])
  const width = kinds.groups.length + 2
  const total = add(people.map(({ incentives }) => sumOf(incentives)))
  return {
    fileName: `${month} 인센티브 (${hospitalName}).xlsx`,
    sheets: [
      {
        name: `${monthNumber}월 인센티브`,
        rows: [
          [`${month.slice(0, 4)}년 ${monthNumber}월 인센티브 · ${hospitalName} · 금액 단위 원`],
          [],
          ...kinds.rows,
          ['사람별 합계'],
          ['이름', '직종', ...kinds.groups, '그 밖 (건당 · 매출의 % · 고정)', '합계 (원)'],
          ...people.map((person, i): Cell[] => [person.name, person.job, ...sums[i]]),
          ['합계', null, ...Array.from({ length: width }, (_, c) => add(sums.map((row) => row[c])))],
        ],
      },
      {
        name: '계산 내역',
        rows: [
          DETAIL_HEAD,
          ...people.flatMap((person) =>
            person.incentives.map((entry): Cell[] => [
              person.name,
              person.job,
              entry.method === 'priced' ? (entry.group ?? '') : METHOD[entry.method],
              entry.name,
              entry.unitAmount,
              entry.percent,
              entry.count,
              entry.sales,
              incentiveAmount(entry),
            ]),
          ),
          ['합계', null, null, null, null, null, null, null, total],
        ],
      },
    ],
  }
}

/** 글 너비(반각 글자 수). 한글은 두 글자 폭 */
const widthOf = (value: Cell) => [...(typeof value === 'number' ? value.toLocaleString('en-US') : (value ?? ''))].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0x2e80 ? 2 : 1), 0)

/** 엑셀 통: 숫자 칸은 천 단위 쉼표 모양(%는 소수가 보이게 그대로), 글자는 글자 칸 그대로(aoa_to_sheet는 '='로 시작해도 셈으로 바꾸지 않는다) */
export function incentiveWorkbook(book: IncentiveBook): XLSX.WorkBook {
  const file = XLSX.utils.book_new()
  for (const { name, rows } of book.sheets) {
    const sheet = XLSX.utils.aoa_to_sheet(rows)
    const percentAt = rows[0].indexOf(PERCENT_HEAD)
    rows.forEach((row, r) =>
      row.forEach((value, c) => {
        if (typeof value === 'number' && c !== percentAt) (sheet[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject).z = NUMBER_FORMAT
      }),
    )
    const wide = rows.filter((row) => row.length > 1) // 제목 · 안내 줄(칸 하나)은 옆 빈 칸으로 이어져 보인다
    const columns = Math.max(...wide.map((row) => row.length))
    sheet['!cols'] = Array.from({ length: columns }, (_, c) => ({ wch: Math.max(...wide.map((row) => widthOf(row[c] ?? null))) + 2 }))
    XLSX.utils.book_append_sheet(file, sheet, name)
  }
  return file
}

/** [엑셀로 받기](AC-13807.4): 그 PC에 내려받는다. 서버로 보내지 않는다 */
export function downloadIncentiveExcel(book: IncentiveBook): void {
  XLSX.writeFile(incentiveWorkbook(book), book.fileName)
}
