import { addDays, addMonths, addMonthsToDay, compareYmd, diffDays, isYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import { EXPECT_DAYS, expectWindows } from '@/lib/patients/expect'
import { askedOf, KEEP_MONTHS, type RecallHistory, type RecallRule } from '@/lib/patients/recall'
import type { PatientsRange } from '@/types/patients'

// 도우미에 나눠 물을 기간 정하기(AC-604.2) [환자 자료 구역]. 오늘은 인자로만 받는다

export type Range = PatientsRange

export const FOLLOWUP_DAYS = 30 // spec patients-fu-30days: 오늘 포함 30일(조각 한도 안이라 조각 하나)
export const MAX_PIECE_DAYS = 31

const firstOfMonth = (ymd: string) => monthRange(monthOf(ymd)).from

// 오늘 포함 FOLLOWUP_DAYS일을 31일 이하 조각으로, 오래된 것부터
export function followupPlan(today: string): Range[] {
  const plan: Range[] = []
  let from = addDays(today, 1 - FOLLOWUP_DAYS)
  while (compareYmd(from, today) <= 0) {
    const end = addDays(from, MAX_PIECE_DAYS - 1)
    const to = compareYmd(end, today) < 0 ? end : today
    plan.push({ from, to })
    from = addDays(to, 1)
  }
  return plan
}

export const PAST_FOLLOWUP = 2 // 명단을 보인 뒤 더 읽을 지난 조각(AC-14905.1). 최근 30일과 이으면 92일

// 최근 30일 바로 앞의 k번째 31일(k = 1, 2, …). 명단과 예정 인원이 같은 조각을 쓰게 끝 날이 늘 같은 자리다
export function pastPiece(today: string, k: number): Range {
  const to = addDays(today, -FOLLOWUP_DAYS - MAX_PIECE_DAYS * (k - 1))
  return { from: addDays(to, 1 - MAX_PIECE_DAYS), to }
}

// 그 달들의 예정 인원을 세려면 있어야 하는 조각(AC-14906.5), 오래된 것부터. 최근 30일과 pastPiece의 자리 그대로라 이미 읽은 것을 다시 쓴다
export function expectPieces(months: readonly string[], today: string): Range[] {
  const windows = months.flatMap((month) => expectWindows(month, today))
  if (!windows.length) return []
  const oldest = windows.map(({ from }) => from).sort()[0]
  const pieces = [...followupPlan(today)]
  for (let k = 1; compareYmd(pieces[0].from, oldest) > 0; k++) pieces.unshift(pastPiece(today, k))
  return pieces.filter((piece) => windows.some(({ from, to }) => piece.from <= to && piece.to >= from))
}

// 물을 수 있는 달: 이번 달의 36달 앞 ~ 12달 뒤(spec plan-count design.md 7). 그 밖은 읽지 않는다
const firstExpect = (today: string) => addMonths(monthOf(today), -36)
export const canExpect = (month: string, today: string) => month >= firstExpect(today) && month <= addMonths(monthOf(today), 12)

// 뒤에서 더 읽는 조각으로 받을 수 있는 기간: 최근 30일이나 pastPiece의 자리이고, 물을 수 있는 달에 드는 것
export function isPastPiece({ from, to }: Range, today: string): boolean {
  if (!isYmd(from) || !isYmd(to)) return false
  const k = (diffDays(to, today) - FOLLOWUP_DAYS) / MAX_PIECE_DAYS + 1
  const piece = to === today ? followupPlan(today)[0] : Number.isInteger(k) && k >= 1 ? pastPiece(today, k) : null
  return piece !== null && piece.from === from && compareYmd(to, addDays(`${firstExpect(today)}-01`, -EXPECT_DAYS)) >= 0
}

// 처음 읽을 달의 1일: 켠 규칙 중 가장 긴 간격 + 1개월 전 달. 켠 규칙이 없으면 null
function firstRead(rules: readonly RecallRule[], today: string): string | null {
  const months = rules.filter((rule) => rule.enabled).map((rule) => rule.months)
  return months.length ? firstOfMonth(addMonthsToDay(today, -(Math.max(...months) + 1))) : null
}

// 이어 읽을 달의 1일: 마지막으로 읽은 날이 든 달(다시 읽어 정정을 반영한다, 원본 ingest와 같은 뜻).
// PC 시계가 바뀌어 오늘보다 뒤면 오늘이 든 달, 쌓아 두는 36개월보다 앞이면 그 달까지만(앞은 ingest가 어차피 지운다)
function nextRead(readThrough: string, today: string): string {
  const oldest = firstOfMonth(addMonthsToDay(today, -KEEP_MONTHS))
  const latest = compareYmd(readThrough, today) > 0 ? today : readThrough
  const start = firstOfMonth(latest)
  return compareYmd(start, oldest) < 0 ? oldest : start
}

// 이어 읽어도 되는지(AC-14904.3): 규칙의 코드를 모두 모았고, 처음 읽을 달부터 모았다
function isCovered(history: RecallHistory, rules: readonly RecallRule[], first: string | null): boolean {
  const asked = askedOf(history)
  if (!asked || (first !== null && asked.from > first)) return false
  return rules.every((rule) => rule.codes.every((code) => asked.codes.includes(code)))
}

// 달 조각(1일~말일, 마지막은 오늘까지). 정한 코드가 없으면 읽지 않는다(빈 코드로 합치면 그 달의 기록이 지워진다).
// 코드가 늘었거나 더 앞부터 봐야 하면 처음부터 다시 읽는다
export function recallPlan(history: RecallHistory, rules: readonly RecallRule[], today: string): Range[] {
  if (!rules.some((rule) => rule.codes.length)) return []
  const first = firstRead(rules, today)
  let from = history.readThrough !== null && isCovered(history, rules, first) ? nextRead(history.readThrough, today) : first
  const plan: Range[] = []
  while (from !== null && compareYmd(from, today) <= 0) {
    const end = monthRange(monthOf(from)).to
    plan.push({ from, to: compareYmd(end, today) < 0 ? end : today })
    from = addDays(end, 1)
  }
  return plan
}
