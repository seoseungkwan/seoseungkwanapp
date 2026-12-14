import type { CashFixed, CashKind } from '@/types/cashbook'

// 장부 항목 이름 (spec cashbook REQ-13505, design.md 5절)

export const SALES_ITEM = '매출'
export const STAFF_ITEM = '직원 급여'
export const MATERIAL_ITEM = '재료비'
export const SMALL_ITEM = '자잘한 지출'
export const OFFICE_ITEM = '사무 · 생활용품'
export const REST_ITEM = '그 밖의 지출'

export const OUT_ITEMS: readonly string[] = [
  STAFF_ITEM,
  '원장님 급여',
  MATERIAL_ITEM,
  '월세',
  '세금 · 4대보험',
  '장비 리스',
  '광고비',
  '관리비',
  '청소 · 세무 외주비',
  '이자',
  SMALL_ITEM,
  '수리 · 집기',
  REST_ITEM,
]
export const IN_ITEMS: readonly string[] = ['그 밖의 수입', '이자 수입', '임대 수입']

/** 수납일지 지출 내용 → 항목(AC-13505.2) */
export const spendItem = (memo: string): string => (/약값|약품|주사약|재료|소모품/.test(memo) ? MATERIAL_ITEM : SMALL_ITEM)

/** 넣는 줄 · 고치는 창의 항목 고르기: 기본 이름 + (나간 돈만) 달마다 나가는 돈 이름, 겹침 없음 */
export const itemChoices = (kind: CashKind, fixed: readonly CashFixed[]): string[] =>
  kind === 'in' ? [...IN_ITEMS] : [...new Set([...OUT_ITEMS, ...fixed.map((f) => f.name)])]
