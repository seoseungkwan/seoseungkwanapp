import { addMonths, monthRange } from '@/lib/analytics/dates'
import type { CashFixed, CashFixedInput, CashStep } from '@/types/cashbook'

// 달마다 나가는 돈 셈 (spec cashbook REQ-13504, design.md 5절). 받은 값은 바꾸지 않고 새 값을 준다. 달은 'YYYY-MM' 글자 순서가 곧 차례다

/** 더하기 · 고치기 창에서 적는 것. from = 언제부터 */
export type FixedEdit = { name: string; payDay: number; memo: string; from: string; amount: number }
/** 표 한 줄. step = 지금 단계(아직 시작 전이면 처음 단계), next = 그다음에 바뀔 단계 */
export type ActiveFixed = { fixed: CashFixed; step: CashStep; next: CashStep | null }

/** 그 달 이전 마지막 단계. 처음 단계 전이면 null(끝난 달은 보지 않는다 — 금액은 fixedAmount) */
export const stepAt = (fixed: CashFixed, month: string): CashStep | null => fixed.steps.filter((s) => s.from <= month).at(-1) ?? null

/** 그 달 장부에 들어가는 금액. 처음 단계 전 달과 끝난 달 뒤는 null */
export const fixedAmount = (fixed: CashFixed, month: string): number | null =>
  fixed.until !== null && month > fixed.until ? null : (stepAt(fixed, month)?.amount ?? null)

/** 그 달 나가는 날. 말일이거나 그 달에 없는 날이면 그 달 마지막 날 */
export function payDate(payDay: number, month: string): string {
  const last = monthRange(month).to
  return payDay >= Number(last.slice(8)) ? last : `${month}-${String(payDay).padStart(2, '0')}`
}

export const payDayText = (payDay: number): string => (payDay === 31 ? '말일' : `${payDay}일`)

/** 표에 보일 항목: 끝나지 않은 것만, 받은 차례대로 */
export function activeFixed(list: readonly CashFixed[], thisMonth: string): ActiveFixed[] {
  return list
    .filter((fixed) => fixed.until === null || fixed.until >= thisMonth)
    .map((fixed) => {
      const step = stepAt(fixed, thisMonth) ?? fixed.steps[0]
      return { fixed, step, next: fixed.steps.find((s) => s.from > step.from) ?? null }
    })
}

/** [항목 더하기]에서 저장할 값 */
export const newFixed = ({ name, payDay, memo, from, amount }: FixedEdit): CashFixedInput => ({ name, payDay, memo, until: null, steps: [{ from, amount }] })

/**
 * [고치기](AC-13504.3 · 13504.5). stepFrom = 고치던 단계의 from, input.from = 고른 달.
 * 같으면 그 단계 금액만, 뒤면 단계를 더하고(같은 달 단계는 바꿈), 앞이면 고른 달 ~ 고치던 단계를 지우고 고른 달 단계를 넣는다.
 * 금액도 달도 그대로면 단계를 건드리지 않는다. 이웃 단계 금액이 같으면 합친다
 */
export function editFixed(fixed: CashFixed, stepFrom: string, input: FixedEdit): CashFixed {
  const { name, payDay, memo, from, amount } = input
  if (from === stepFrom && fixed.steps.some((s) => s.from === from && s.amount === amount)) return { ...fixed, name, payDay, memo }
  const kept = fixed.steps.filter((s) => (from < stepFrom ? s.from < from || s.from > stepFrom : s.from !== from))
  const steps = [...kept, { from, amount }]
    .sort((a, b) => (a.from < b.from ? -1 : 1))
    .filter((s, i, all) => i === 0 || s.amount !== all[i - 1].amount)
  return { ...fixed, name, payDay, memo, steps }
}

/** [지우기](AC-13504.4): 지난달까지만 들어가게 끝낸다. 지난달까지 들어간 적이 없으면 'delete'(줄을 지운다) */
export function endFixed(fixed: CashFixed, thisMonth: string): { fixed: CashFixed } | 'delete' {
  const lastMonth = addMonths(thisMonth, -1)
  if (stepAt(fixed, lastMonth) === null) return 'delete'
  return { fixed: { ...fixed, until: fixed.until !== null && fixed.until < lastMonth ? fixed.until : lastMonth } }
}
