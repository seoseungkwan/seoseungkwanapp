import type { CareRow, CashCode, CashData, CashItem, CashUse } from '@/types/cashbook'
import { REVENUE_REST_CODE } from '@/types/revenue'
import { ratioOf } from './format'

// 치료별 재료비 셈 (spec cashbook REQ-13507, design.md 5절). 쓰는 수는 1/100 단위 정수로 바꿔 곱해 부동소수 오차가 없다

export type CareInput = Pick<CashData, 'groups' | 'recipes' | 'items' | 'goal'>

const QTY_MAX = 99
// 묶음 견주기 열쇠: 대소문자를 가리지 않는다(lib/revenue/treatments groupTreatments와 같은 규칙)
const keyOf = (code: string) => code.toUpperCase()

/** 재료 하나의 값(원 미만 버림). 재고 물품의 단가가 없거나 물품이 없으면 null */
export function useCost(use: CashUse, items: readonly CashItem[]): number | null {
  const price = use.src === 'own' ? use.price : (items.find((i) => i.id === use.itemId)?.price ?? null)
  if (price === null) return null
  const scaled = price * Math.round(use.qty * 100)
  return (scaled - (scaled % 100)) / 100
}

/** 1건 재료값. 단가를 아는 것만 더하고, 아는 단가가 하나도 없으면 null이다. 재료가 없으면 0 */
export function oneCost(uses: readonly CashUse[], items: readonly CashItem[]): { one: number | null; priceMissing: boolean } {
  const costs = uses.map((use) => useCost(use, items))
  const known = costs.filter((c) => c !== null)
  return { one: uses.length > 0 && known.length === 0 ? null : known.reduce((sum, c) => sum + c, 0), priceMissing: known.length < costs.length }
}

/**
 * 치료 표 줄. 비율 높은 차례, 비율을 모르는 줄은 뒤, 재료를 안 적은 줄(uses === null)은 맨 뒤다. 건수가 0인 묶음은 없다.
 * 금액을 모르는 처방이 섞이면(amountMissing) 받은 돈이 모자라 비율 · 남는 돈은 모름이다. over는 보이는 비율이 목표보다 클 때다
 */
export function careRows(codes: readonly CashCode[], { groups, recipes, items, goal }: CareInput): CareRow[] {
  const ordered = [...groups].sort((a, b) => a.sortOrder - b.sortOrder)
  const firstGroup = new Map<string, string>()
  for (const g of ordered) for (const code of g.codes) if (!firstGroup.has(keyOf(code))) firstGroup.set(keyOf(code), g.id)
  const codesOf = new Map<string, CashCode[]>()
  for (const row of codes) {
    const id = row.code === REVENUE_REST_CODE ? undefined : firstGroup.get(keyOf(row.code))
    if (id !== undefined) codesOf.set(id, [...(codesOf.get(id) ?? []), row])
  }

  const rows = ordered.flatMap((g): CareRow[] => {
    const own = codesOf.get(g.id) ?? []
    const count = own.reduce((sum, c) => sum + c.count, 0)
    if (count <= 0) return []
    const amount = own.reduce((sum, c) => sum + (c.amount ?? 0), 0)
    const amountMissing = own.some((c) => c.amount === null)
    const uses = recipes.find((r) => r.groupId === g.id)?.uses ?? null
    const { one, priceMissing } = uses === null ? { one: null, priceMissing: false } : oneCost(uses, items)
    const cost = one === null ? null : one * count
    let ratio = cost === null || amountMissing ? null : ratioOf(cost, amount)
    if (uses?.length === 0) ratio = 0
    const rest = cost === null || amountMissing ? null : amount - cost
    return [{ groupId: g.id, name: g.name, count, amount, amountMissing, uses, one, priceMissing, cost, ratio, over: ratio !== null && ratio > goal * 10, rest }]
  })
  const place = (r: CareRow) => (r.uses === null ? 2 : r.ratio === null ? 1 : 0)
  return rows.sort((a, b) => place(a) - place(b) || (b.ratio ?? 0) - (a.ratio ?? 0)) // 안정 정렬이라 같으면 묶음 차례
}

/** 위 세 칸: 산 재료비 · 치료에 들어간 재료값 합(모르는 줄은 빼고) · 둘의 차이. material = monthSum().material */
export function careTotals(rows: readonly Pick<CareRow, 'cost'>[], material: number | null): { bought: number | null; used: number; gap: number | null } {
  const used = rows.reduce((sum, r) => sum + (r.cost ?? 0), 0)
  return { bought: material, used, gap: material === null ? null : material - used }
}

/** '쓰는 수' 칸 글 → 0.01~99(소수 둘째 자리 아래 버림, 99 넘으면 99). 0이거나 숫자가 아니면 null(앞 값을 그대로 둔다) */
export function cleanQty(text: string): number | null {
  const m = /^(\d*)(?:\.(\d*))?$/.exec(text.trim())
  if (m === null) return null
  const hundredths = Number(m[1] || 0) * 100 + Number((m[2] ?? '').slice(0, 2).padEnd(2, '0'))
  return hundredths === 0 ? null : Math.min(hundredths, QTY_MAX * 100) / 100
}
