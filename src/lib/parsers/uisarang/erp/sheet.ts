import type { Cell, Grid } from '@/types/parse'
import type { UisKind } from '@/types/uisarang'
import { bodyRows } from '../cells'
import type { HeaderHit } from '../kind'

// ERP 읽기가 찾는 칸(specs/erp-tab design.md 4절, 본 의사랑판 design 5-3) [환자 자료 구역].
// 대시보드 읽기(READ_COLUMNS)와 달리 칸이 없거나 둘이어도 파일을 거절하지 않고 그 칸만 빈칸으로 보고 columns에 적는다

/** 종류마다 찾는 칸. 여기 없는 칸(이름 · 전화 · 주소 · 보험구분 …)은 꺼낼 길이 없다 */
const COLUMNS = {
  income: ['보험구분', '총진료비', '급여총액', '청구액', '진료수납액', '비급여', '초진수', '재진수', '인원계', '현금수납액', '카드수납액'],
  rx: ['코드', '처방명칭', '총투여량', '총액'],
  visits: ['내원일', '인원수', '신규환자'],
  visitPatients: ['차트번호', '주민등록번호', '신규환자'],
  rsv: ['예약일', '예약건수', '이행건수'],
  rsvPatients: ['예약일', '차트번호', '방문여부'],
} as const satisfies Record<UisKind, readonly string[]>

export type ErpColumn = (typeof COLUMNS)[UisKind][number]

/** rows = 자료 줄(되풀이 머리 줄 · 빈 줄 뺌) · columns = 못 찾은 칸 이름 · cell = 줄의 그 칸(못 찾은 칸은 늘 null) */
export type ErpSheet = { rows: Cell[][]; columns: string[]; cell: (row: readonly Cell[], name: ErpColumn) => Cell }

export function erpSheetOf(grid: Grid, { kind, at, header }: HeaderHit): ErpSheet {
  const col: Partial<Record<string, number>> = {}
  const columns: string[] = []
  for (const name of COLUMNS[kind]) {
    const found = header.indexOf(name)
    if (found === -1 || header.indexOf(name, found + 1) !== -1) columns.push(name)
    else col[name] = found
  }
  const rows = [...bodyRows({ grid, at, header, col: {} })].map(({ row }) => row)
  const cell: ErpSheet['cell'] = (row, name) => {
    const c = col[name]
    return c === undefined ? null : (row[c] ?? null)
  }
  return { rows, columns, cell }
}
