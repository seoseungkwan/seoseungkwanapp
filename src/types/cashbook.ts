// 수입지출 탭 타입과 한도 숫자 (specs/cashbook design.md 2절 · 6절, ADR-084). 셈(lib/cashbook) · 저장(lib/storage/cashbook.ts) · 화면이 같이 쓴다.
// 달은 'YYYY-MM', 날은 'YYYY-MM-DD', 금액은 원 단위 정수다. 환자 정보와 직원 이름은 담지 않는다.
// 한도 숫자는 supabase/migrations/20261214100000_cashbook.sql 제약과 같다(글자 수는 DB char_length처럼 코드포인트로 센다)

export const CASH_AMOUNT_MAX = 10_000_000_000
export const CASH_NAME_MAX = 30 // 항목 · 달마다 항목 이름
export const CASH_MEMO_MAX = 50
export const CASH_OWN_NAME_MAX = 40 // 직접 적은 재료 이름
export const CASH_PRICE_MAX = 100_000_000
export const CASH_USES_MAX = 50 // 치료 하나에 적는 재료 수
export const CASH_STEPS_MAX = 120
export const CASH_CARE_CODES_MAX = 1000 // 치료 하나에 세는 처방 수(통계 치료 묶음과 같다)
export const CASH_GOAL_DEFAULT = 30

export type CashKind = 'in' | 'out'
export type CashLine = { id: string; day: string; kind: CashKind; item: string; memo: string; amount: number }
export type CashLineInput = Omit<CashLine, 'id'>
/** 그 달('YYYY-MM')부터 다음 단계 앞 달까지 이 금액 */
export type CashStep = { from: string; amount: number }
/** payDay 1~31(31 = 말일). until = 마지막으로 들어가는 달, null이면 계속. steps는 from 오름차순, 하나 이상 */
export type CashFixed = { id: string; name: string; payDay: number; memo: string; until: string | null; steps: CashStep[] }
export type CashFixedInput = Omit<CashFixed, 'id'>
export type CashUse = { src: 'inv'; itemId: string; qty: number } | { src: 'own'; name: string; price: number; qty: number }
export type CashRecipe = { groupId: string; uses: CashUse[] }
export type CashSkip = { month: string; key: string }
export type CashDay = { date: string; total: number | null; roughTotal: number | null; noncovered: number | null; copay: number | null; insurer: number | null }
export type CashPay = { month: string; cost: number; count: number }
export type CashReceiptPart = { amount: number; lines: number }
export type CashReceipt = { id: string; day: string; vendor: string | null; material: CashReceiptPart; office: CashReceiptPart }
export type CashSpend = { id: string; day: string; kind: 'cash' | 'card' | 'etc' | 'parking'; memo: string; amount: number }
export type CashItem = { id: string; name: string; unit: string; price: number | null; hidden: boolean }
export type CashGroup = { id: string; name: string; codes: string[]; sortOrder: number }
/** name = 통계에 저장된 처방 이름. 모르면 없다 */
export type CashCode = { code: string; count: number; amount: number | null; name?: string }
/** 치료별 재료비에서 바꾼 치료. id = 통계 묶음 id면 그 묶음을 덮고, 아니면 여기서 추가한 치료다. null = 통계 묶음 그대로(pay null = 처방 금액대로). hidden = 표에서 지움 */
export type CashCare = { id: string; name: string | null; codes: string[] | null; pay: number | null; hidden: boolean }
export type CashData = {
  from: string; to: string // 읽은 첫 달 · 끝 달
  days: CashDay[]; pay: CashPay[]; receipts: CashReceipt[]; spends: CashSpend[]
  fixed: CashFixed[]; lines: CashLine[]; skips: CashSkip[]; recipes: CashRecipe[]
  items: CashItem[]; groups: CashGroup[]; cares: CashCare[]; goal: number
}
export type CashSource = 'sales' | 'staff' | 'inv' | 'sunap' | 'fixed' | 'own'
/** key: sales:날 · pay:달 · inv:입고id · inv:입고id:office · sunap:지출id · fix:항목id · own:줄id. 뺀 줄 표는 (달, key) */
export type BookRow = { key: string; day: string; kind: CashKind; item: string; text: string; amount: number; source: CashSource; skipped: boolean; lineId: string | null }
export type CostRow = { item: string; amount: number | null }
export type MonthSum = {
  month: string; current: boolean
  sales: number | null; salesUntil: string | null
  salesHole: { from: string; to: string } | null // 매출 줄이 없는 날이 나흘 넘게 이어진 첫 자리(AC-13506.7)
  split: { noncovered: number; copay: number; insurer: number; rest: number }
  other: number; income: number | null
  costs: CostRow[]; out: number; staffKnown: boolean
  material: number | null; left: number | null
  ratio: number | null // 0.1% 단위 정수(버림)
}
export type CareRow = {
  /** pay = 직접 적은 1건 받는 돈(없으면 null). 있으면 amount = pay × count이다. codes = 세는 처방 */
  groupId: string; name: string; codes: string[]; pay: number | null; count: number; amount: number; amountMissing: boolean
  uses: CashUse[] | null; one: number | null; priceMissing: boolean
  cost: number | null; ratio: number | null; over: boolean; rest: number | null
}

// 화면이 쥐는 것(useCashbook · useCareCodes가 만든다)
export type SaveResult = 'ok' | 'failed' | 'blocked'
export type CareCodes = { state: 'loading' | 'failed' | 'ready'; codes: CashCode[]; reload(): void }
export type Cashbook = {
  state: 'loading' | 'failed' | 'ready'; data: CashData | null; reload(): void
  saveLine(input: CashLineInput, id?: string): Promise<SaveResult>; deleteLine(id: string): Promise<SaveResult>
  saveFixed(input: CashFixedInput, id?: string): Promise<SaveResult>; deleteFixed(id: string): Promise<SaveResult>
  toggleSkip(skip: CashSkip, on: boolean): Promise<SaveResult>
  saveRecipe(recipe: CashRecipe): Promise<SaveResult>; saveGoal(goal: number): Promise<SaveResult>
  saveCares(cares: CashCare[]): Promise<SaveResult>
}
export type CashView = 'home' | 'book' | 'fixed' | 'care'
/** 화면 아래 가운데 쪽지 */
export type CashSay = (text: string, tone?: 'good' | 'bad') => void
