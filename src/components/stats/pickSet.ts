import type { PickSet } from '@/types/monthOnce'
import { groupKey } from './treatmentView'
import { codeKey } from './view'

// 고른 처방 목록 → 고른 처방 묶음(spec rx-month-once AC-4302.5). React 없음.
// codes는 treatmentView codeList와 같은 규칙(codeKey·겹침 뺌·글자 차례), key는 판 2 열쇠 pickKeyOf(codes)다(spec rx-once-doctor AC-2303.2).
// 차례·대소문자·겹침이 달라도 같은 묶음이다. 이름 등 다른 칸은 싣지 않는다

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** 판 표시(spec rx-once-doctor AC-2303.1). 처방 코드에 없는 글자 '#'로 시작한다 */
export const PICK_KEY_MARK = '#BY-DOCTOR'

/**
 * 고른 처방 열쇠 판 2 = groupKey([...codes, PICK_KEY_MARK]). 이 기능 전 열쇠(코드만의 groupKey)와 달라
 * 저절로 올리기가 옛 열쇠로 저장한 끝난 달을 한 번 다시 센다(원장님 몫을 채우려고, spec rx-once-doctor AC-2303.3).
 * groupKey가 codeKey·겹침 뺌·글자 차례로 맞추므로 차례·대소문자·겹침이 달라도 같다
 */
export function pickKeyOf(codes: readonly string[]): string {
  return groupKey([...codes, PICK_KEY_MARK])
}

// 고른 처방이 없으면 null(합쳐서 숫자를 만들지 않는다)
export function pickSetOf(picks: readonly { code: string }[]): PickSet | null {
  if (picks.length === 0) return null
  const codes = [...new Set(picks.map((pick) => codeKey(pick.code)))].sort(compareText)
  return { key: pickKeyOf(codes), codes }
}
