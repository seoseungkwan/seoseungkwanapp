import type { Cell, Grid } from '@/types/parse'
import type { UisPeopleBlob } from '@/types/uisPull'
import { bodyRows, findRoles, squash, textOf } from './cells'

// 환자별 아래쪽 표 → 차트번호 · 이름 · 전화(specs/uis-helper AC-18109.1) [환자 자료 구역]. 이 PC의 people 덩이에만 둔다.
// 주민등록번호 · 주소 칸은 찾지도 않는다

export type Contact = UisPeopleBlob['rows'][number]

const ROLES = { chart: ['차트번호'], name: ['수진자명'], mobile: ['휴대전화'], phone: ['전화번호'] } as const
const CHART = /^\d{1,12}$/
const PHONE = /^[0-9+()\s-]+$/
const MIN_DIGITS = 8

/** 전화 칸: 숫자가 여덟 자리 넘는 번호 글자만(가린 번호 · 설명 글은 없음으로) */
function phoneOf(cell: Cell | undefined): string | null {
  const text = textOf(cell)
  return PHONE.test(text) && text.replace(/\D/g, '').length >= MIN_DIGITS ? text : null
}

/** at = 머리 줄 차례. 휴대전화가 먼저, 없으면 전화번호. 차트번호나 이름 칸이 없으면 빈 목록 */
export function readContacts(grid: Grid, at: number): Contact[] {
  const { chart, name, mobile, phone } = findRoles(grid[at] ?? [], ROLES)
  if (typeof chart !== 'number' || typeof name !== 'number') return []
  const cellOf = (row: readonly Cell[], role: typeof mobile) => (typeof role === 'number' ? row[role] : null)
  const contacts: Contact[] = []
  for (const { row } of bodyRows({ grid, at, header: grid[at].map(squash), col: {} })) {
    const chartText = textOf(row[chart])
    const nameText = textOf(row[name])
    if (CHART.test(chartText) && nameText !== '') contacts.push([chartText, nameText, phoneOf(cellOf(row, mobile)) ?? phoneOf(cellOf(row, phone))])
  }
  return contacts
}
