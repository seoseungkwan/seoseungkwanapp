import type { Cell } from '@/types/parse'
import type { CodeRow, UisMergeRead } from '@/types/uisMerge'
import { badRow, bodyRows, numberOf, ok, textOf, won, type Body, type Sheet } from './cells'

// 처방 목록(기초자료 › 출력 › 처방) → 코드마다 한 줄(specs/uis-merge design.md §2-2 · §2-3, TASK-5) [환자 자료 구역].
// 의원이 정한 처방 코드·이름·단가만 있는 표라 환자 글자가 없다. 날을 덮지 않는다(창 메모리에서 통째로 바뀜, design.md §3-1)

/**
 * 머리 줄 역할(design.md §2-2 표, 칸 이름은 squash로 견줌 — `findRoles`). need = 꼭 있는 역할, 그 밖은 있으면 읽는다.
 * not = 있으면 처방 목록이 아닌 칸(기간별처방통계 `총투여량`·`총액`, 환자 줄 표 `차트번호`). 종류 알아보기(TASK-11)가 이 표로 정한다
 */
export const CODES_HEAD = {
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
} as const

export type CodesRole = keyof typeof CODES_HEAD.roles
export type CodesRead = Extract<UisMergeRead, { kind: 'codes' }>

/** 글자 칸: 앞뒤 빈칸을 떼고 빈 글자는 null(숫자로 읽힌 코드는 정수 글자) */
const textOrNull = (cell: Cell | undefined): string | null => {
  const text = textOf(cell)
  return text === '' ? null : text
}

/**
 * sheet.col = 역할(CodesRole) → 칸 자리. 꼭 있는 역할이 한 칸씩인지는 종류 알아보기가 먼저 본다.
 * 코드나 명칭이 빈 줄(분류 제목 · 쪽 표시)은 건너뛰고, 같은 사용자코드가 또 나오면 첫 줄만 둔다.
 * 단가를 숫자로 못 읽으면 그 줄 번호로 E-UIS-ROW, 코드 줄이 하나도 없으면 E-UIS-ROW
 */
export function readCodes(sheet: Sheet): Body<CodesRead> {
  const { col } = sheet
  const rows: CodeRow[] = []
  const seen = new Set<string>()
  for (const { row, n } of bodyRows(sheet)) {
    const code = textOf(row[col.code])
    const name = textOf(row[col.name])
    if (code === '' || name === '') continue
    const price = numberOf(row[col.price])
    if (Number.isNaN(price)) return badRow(n)
    if (seen.has(code)) continue // 같은 사용자코드는 첫 줄
    seen.add(code)
    rows.push({
      code,
      claimCode: textOrNull(row[col.claim]),
      name,
      type: textOrNull(row[col.type]),
      price: price === null ? null : won(price),
      payKind: textOrNull(row[col.payKind]),
    })
  }
  return rows.length === 0 ? badRow() : ok({ kind: 'codes', rows })
}
