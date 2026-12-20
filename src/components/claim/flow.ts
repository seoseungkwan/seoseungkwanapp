import type { MemoHeadline } from './memo/headline'

export const STEP_LABELS = {
  dates: '날짜 고르기',
  result: '점검 결과',
  memo: '메모 확인',
  input: '비트에 입력',
  inputResult: '입력 결과',
} as const

export type FlowStep = keyof typeof STEP_LABELS
export type ClaimHeadline = { kind: Exclude<FlowStep, 'memo'> } | MemoHeadline
