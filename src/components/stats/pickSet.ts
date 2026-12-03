import type { PickSet } from '@/types/monthOnce'
import { groupKey } from './treatmentView'
import { codeKey } from './view'

// 고른 처방 목록 → 고른 처방 묶음(spec rx-month-once AC-4302.5). React 없음.
// codes는 treatmentView codeList와 같은 규칙(codeKey·겹침 뺌·글자 차례), key는 빼는 처방·조건 없는 groupKey다.
// 차례·대소문자·겹침이 달라도 같은 묶음이다. 이름 등 다른 칸은 싣지 않는다

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// 고른 처방이 없으면 null(합쳐서 숫자를 만들지 않는다)
export function pickSetOf(picks: readonly { code: string }[]): PickSet | null {
  if (picks.length === 0) return null
  const codes = [...new Set(picks.map((pick) => codeKey(pick.code)))].sort(compareText)
  return { key: groupKey(codes), codes }
}
