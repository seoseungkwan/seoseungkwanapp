import { mergePaidRows } from '@/lib/parsers/uisarang/paid'
import type { PaidRow, PersonRow } from '@/types/uisMerge'

// 하루짜리 아래쪽 표 맞추기(specs/uis-helper AC-18108.5). 순수 셈.
// tables = 받은 차례(그냥 받은 것, 위 줄 0 ~ 4번째를 눌러 받은 것). 맞는 표 하나 → 없으면 겹치지 않는 표들의 합이 맞을 때 그 합 → 못 정하면 null.
// null은 '못 받음'이다. 0명 · 0원으로 채우지 않고, 맞는 답이 둘이면 짐작하지 않는다

type Rule<R> = { fits: (rows: readonly R[]) => boolean; keyOf: (row: R) => string }

const setKey = (keys: readonly string[]) => JSON.stringify([...keys].sort())

function fitRows<R>(tables: readonly (readonly R[])[], { fits, keyOf }: Rule<R>): R[] | null {
  const one = tables.find((rows) => rows.length > 0 && fits(rows))
  if (one !== undefined) return [...one]

  // 빈 표와 똑같은 표(같은 줄을 두 번 누름)를 빼고, 줄이 하나도 겹치지 않는 표들만 합쳐 본다
  const parts = new Map<string, { rows: readonly R[]; keys: string[] }>()
  for (const rows of tables) {
    const keys = rows.map(keyOf)
    if (rows.length > 0) parts.set(setKey(keys), { rows, keys })
  }
  const list = [...parts.values()]
  const answers = new Map<string, R[]>()
  const walk = (at: number, rows: R[], keys: ReadonlySet<string>, used: number) => {
    if (used > 1 && fits(rows)) answers.set(setKey([...keys]), rows)
    for (let i = at; i < list.length; i++) {
      if (list[i].keys.some((key) => keys.has(key))) continue
      walk(i + 1, [...rows, ...list[i].rows], new Set([...keys, ...list[i].keys]), used + 1)
    }
  }
  walk(0, [], new Set(), 0)
  return answers.size === 1 ? [...answers.values()][0] : null
}

/** 환자 목록: 줄 수 = 위쪽 인원수, 신규 줄 수 = 위쪽 신규환자, 같은 차트번호가 두 번 없음 */
export function fitPeople(tables: readonly (readonly PersonRow[])[], want: { patients: number; newPatients: number }): PersonRow[] | null {
  return fitRows(tables, {
    keyOf: (row) => row.chart,
    fits: (rows) =>
      rows.length === want.patients && rows.filter((row) => row.isNew).length === want.newPatients && new Set(rows.map((row) => row.chart)).size === rows.length,
  })
}

/**
 * 환자별 수납: 총진료비 합 = 위쪽 합계 줄 총진료비(줄마다 원 미만을 버린 차이만 줄 수까지 봐 준다). 합계를 모르면 맞출 수 없다.
 * 여러 표를 합치면 같은 (차트, 날)은 한 줄로 더한다(보험마다 나뉜 같은 분)
 */
export function fitPaid(tables: readonly (readonly PaidRow[])[], total: number | null): PaidRow[] | null {
  if (total === null) return null
  const rows = fitRows(tables, {
    keyOf: (row: PaidRow) => JSON.stringify(row),
    fits: (list) => Math.abs(list.reduce((sum, row) => sum + row.total, 0) - total) <= list.length,
  })
  return rows === null ? null : mergePaidRows(rows)
}
