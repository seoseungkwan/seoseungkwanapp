import type { CareRow, CashCare, CashCode, CashData, CashItem, CashUse } from '@/types/cashbook'
import { REVENUE_REST_CODE } from '@/types/revenue'
import { ratioOf } from './format'

// 치료별 재료비 셈 (spec cashbook REQ-13507, design.md 5절). 쓰는 수는 1/100 단위 정수로 바꿔 곱해 부동소수 오차가 없다

export type CareInput = Pick<CashData, 'groups' | 'cares' | 'recipes' | 'items' | 'goal'>

const QTY_MAX = 99
// 처방 코드 견주기 열쇠: 대소문자를 가리지 않는다(lib/revenue/treatments groupTreatments와 같은 규칙)
export const keyOf = (code: string) => code.toUpperCase()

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

type CareList = Pick<CashData, 'groups' | 'cares'>
/** 표에 보이는 치료 하나. codes = 세는 처방(다른 치료에 든 것은 빠져 있다), pay = 직접 적은 1건 받는 돈(null = 처방 금액대로) */
export type Care = { id: string; name: string; codes: string[]; pay: number | null }

/**
 * 치료 목록: 통계 치료 묶음 차례에 여기서 고친 것(cares)을 덮고, 여기서 추가한 치료를 뒤에 붙인다. gone = 지운 치료(다시 넣을 수 있는 것).
 * 처방 하나는 치료 한 곳에만 든다: 여기서 직접 고른 처방(codes)이 먼저고, 통계 묶음을 따라가는 치료끼리는 앞 묶음이 먼저다.
 * 이름이나 처방을 알 길이 없는 줄(덮던 통계 묶음이 사라짐)은 어디에도 없다
 */
export function caresOf({ groups, cares }: CareList): { list: Care[]; gone: CashCare[] } {
  const changed = new Map(cares.map((c) => [c.id, c]))
  const ordered = [...groups].sort((a, b) => a.sortOrder - b.sortOrder)
  const inGroups = new Set(groups.map((g) => g.id))
  const all = [
    ...ordered.map((g) => ({ name: g.name, codes: g.codes, own: changed.get(g.id) ?? followed(g.id) })),
    ...cares.filter((c) => !inGroups.has(c.id)).map((c) => ({ name: null, codes: null, own: c })),
  ].flatMap(({ name: groupName, codes: groupCodes, own }) => {
    const [name, codes] = [own.name ?? groupName, own.codes ?? groupCodes]
    return name === null || codes === null ? [] : [{ name, codes, own }]
  })
  const shown = all.filter(({ own }) => !own.hidden)
  const owner = new Map<string, string>()
  for (const { codes, own } of [...shown.filter((c) => c.own.codes !== null), ...shown.filter((c) => c.own.codes === null)])
    for (const code of codes) if (!owner.has(keyOf(code))) owner.set(keyOf(code), own.id)
  return {
    list: shown.map(({ name, codes, own }) => {
      const seen = new Set<string>()
      const mine = codes.filter((code) => owner.get(keyOf(code)) === own.id && !seen.has(keyOf(code)) && seen.add(keyOf(code)))
      return { id: own.id, name, codes: mine, pay: own.pay }
    }),
    gone: all.filter(({ own }) => own.hidden).map(({ own }) => own),
  }
}

/** 통계 묶음 그대로인 줄 */
const followed = (id: string): CashCare => ({ id, name: null, codes: null, pay: null, hidden: false })

/**
 * 치료를 고치거나 추가할 때 함께 저장할 줄들. 이번에 옮겨 온 처방을 직접 고른 처방으로 갖고 있던 다른 줄(지운 줄도)에서는 뺀다.
 * 통계 묶음과 같은 이름 · 처방은 적어 두지 않는다 → 묶음이 바뀌면 같이 바뀌고, 옮긴 처방을 되돌리면 두 치료 모두 제자리로 돌아간다
 */
export function editCare({ groups, cares }: CareList, { id, name, codes, pay }: Care): CashCare[] {
  const had = new Set((caresOf({ groups, cares }).list.find((c) => c.id === id)?.codes ?? []).map(keyOf))
  const moved = new Set(codes.map(keyOf).filter((code) => !had.has(code)))
  const stays = (code: string) => !moved.has(keyOf(code))
  const losers = cares.flatMap((c) => (c.id === id || c.codes === null || c.codes.every(stays) ? [] : [{ ...c, codes: c.codes.filter(stays) }]))
  const mine: CashCare = { id, name: groups.find((g) => g.id === id)?.name === name ? null : name, codes, pay, hidden: false }

  // 하나씩 '묶음을 따라가기'로 바꿔 본다. 세는 처방이 같을 때만 바꾸므로 다른 치료의 처방은 달라지지 않는다
  const saved = [mine, ...losers]
  const rest = cares.filter((c) => !saved.some((s) => s.id === c.id))
  saved.forEach((line, at) => {
    const follow: CashCare = { ...line, codes: null }
    const all = [...rest, ...saved.filter((s) => s !== line), { ...follow, hidden: false }]
    const counted = caresOf({ groups, cares: all }).list.find((c) => c.id === line.id)?.codes
    if (counted !== undefined && sameCodes(counted, line.codes ?? [])) saved[at] = follow
  })
  return saved
}

const sameCodes = (a: readonly string[], b: readonly string[]) => {
  const [left, right] = [new Set(a.map(keyOf)), new Set(b.map(keyOf))]
  return left.size === right.size && [...left].every((code) => right.has(code))
}

/** 치료를 지울 때 저장할 줄: 고친 것은 그대로 두고 숨긴다(다시 넣으면 지우기 전 그대로) */
export const hideCare = ({ cares }: Pick<CashData, 'cares'>, id: string): CashCare => ({ ...(cares.find((c) => c.id === id) ?? followed(id)), hidden: true })

/**
 * 치료 표 줄. 비율 높은 차례, 비율을 모르는 줄은 뒤, 재료를 안 적은 줄(uses === null)은 그 뒤다. 건수가 0인 치료는 withEmpty일 때만 맨 뒤에 있다.
 * 받은 돈은 1건 받는 돈(pay)을 적었으면 pay × 건수, 아니면 처방 금액 합이다. 금액을 모르는 처방이 섞이거나(amountMissing) 재료값은 있는데 받은 돈이
 * 0원이면(비트의 0원 표시 처방) 비율 · 남는 돈은 모름이다. over는 보이는 비율이 목표보다 클 때다
 */
export function careRows(codes: readonly CashCode[], { groups, cares, recipes, items, goal }: CareInput, { withEmpty = false } = {}): CareRow[] {
  const { list } = caresOf({ groups, cares })
  const ownerOf = new Map(list.flatMap((c) => c.codes.map((code) => [keyOf(code), c.id])))
  const codesOf = new Map<string, CashCode[]>()
  for (const row of codes) {
    const id = row.code === REVENUE_REST_CODE ? undefined : ownerOf.get(keyOf(row.code))
    if (id !== undefined) codesOf.set(id, [...(codesOf.get(id) ?? []), row])
  }

  const rows = list.flatMap(({ id, name, codes: counted, pay }): CareRow[] => {
    const own = codesOf.get(id) ?? []
    const count = own.reduce((sum, c) => sum + c.count, 0)
    if (count <= 0 && !withEmpty) return []
    const amount = pay === null ? own.reduce((sum, c) => sum + (c.amount ?? 0), 0) : pay * count
    const amountMissing = pay === null && own.some((c) => c.amount === null)
    const uses = recipes.find((r) => r.groupId === id)?.uses ?? null
    const { one, priceMissing } = uses === null ? { one: null, priceMissing: false } : oneCost(uses, items)
    const cost = one === null ? null : one * count
    const unknown = cost === null || amountMissing || (amount <= 0 && cost > 0)
    let ratio = unknown ? null : ratioOf(cost, amount)
    if (pay !== null && one !== null) ratio = ratioOf(one, pay) // 건수가 0이어도 1건끼리 견준다
    if (uses?.length === 0) ratio = 0
    return [{ groupId: id, name, codes: counted, pay, count, amount, amountMissing, uses, one, priceMissing, cost, ratio, over: ratio !== null && ratio > goal * 10, rest: unknown ? null : amount - cost }]
  })
  const place = (r: CareRow) => (r.count <= 0 ? 3 : r.uses === null ? 2 : r.ratio === null ? 1 : 0)
  return rows.sort((a, b) => place(a) - place(b) || (place(a) === 3 ? 0 : (b.ratio ?? 0) - (a.ratio ?? 0))) // 안정 정렬이라 같으면 치료 차례
}

/** 재료값은 아는데 처방 금액이 0원이라 비율을 모르는 줄 */
export const noPay = (r: CareRow) => r.count > 0 && r.amount <= 0 && !r.amountMissing && (r.cost ?? 0) > 0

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
