import type { MemoHeadline } from './memo/headline'

export const STEP_LABELS = {
  dates: '날짜 고르기',
  result: '점검 결과',
  memo: '메모 확인',
  input: '비트에 입력',
  inputResult: '입력 결과',
} as const

export type FlowStep = keyof typeof STEP_LABELS
/** phone = 폰이 시킨 입력 중(specs/phone-memo AC-19109.5): "폰에서 넣는 중 · {done} / {total}명" */
export type ClaimHeadline = { kind: Exclude<FlowStep, 'memo'> } | MemoHeadline | { kind: 'phone'; done: number; total: number } | MorningHeadline
/** 저절로 한 점검(specs/claim-morning AC-20702.1 · AC-20703.1 · AC-20704.1). days = '어제' 또는 그 날짜 */
export type MorningHeadline = { kind: 'morning'; state: 'done' | 'run' | 'off'; days: string }
const MORNING_WORDS = { done: '점검이 끝났어요', run: '점검을 하고 있어요', off: '점검을 아직 못 했어요' } as const
export const morningTitle = ({ state, days }: MorningHeadline) => `${days} ${MORNING_WORDS[state]}`
