// 인센티브 치료 항목 셈(spec incentive-items REQ-13802, design.md 2절). 순수 함수 — 네트워크·저장소·React를 쓰지 않는다.
// 병원에 하나인 항목 표(치료 종류 → 항목 이름 · 가격 · 사람마다 %)를 급여 줄에 복사해 둔 것이 '치료 줄'(방식 priced)이다.
// 급여 줄은 그때 값을 그대로 들고 있어(ADR-039) 표를 고쳐도 앞 달 금액이 바뀌지 않는다
import type { CareItem, CareKind, IncentiveEntry } from '@/types/staff'

const KINDS_MAX = 10
const ITEMS_MAX = 20
const NAME_MAX = 20
const ID_MAX = 40 // 급여 줄 검사(storage/staff.ts ITEM_ID_MAX)와 같다
const PRICE_MAX = 100_000_000
const BYTES_MAX = 50_000 // DB는 60,000(글자로 바꿀 때 빈칸이 조금 붙는다)

const BAD_LIST = '항목 목록이 맞지 않아요. 화면을 새로 고쳐 주세요.'

const isName = (name: unknown): name is string => typeof name === 'string' && name !== '' && name.trim() === name && [...name].length <= NAME_MAX
const isId = (id: unknown): id is string => typeof id === 'string' && id !== '' && id.length <= ID_MAX
const isRate = (rate: unknown): rate is number =>
  typeof rate === 'number' && rate >= 0 && rate <= 100 && Math.abs(rate * 100 - Math.round(rate * 100)) < 1e-6
const isPrice = (price: unknown): price is number => typeof price === 'number' && Number.isInteger(price) && price >= 0 && price <= PRICE_MAX
const repeated = (texts: readonly string[]) => new Set(texts).size !== texts.length

/** 항목 표 검사(AC-13802.5). 처음 걸린 까닭 하나, 문제가 없으면 null */
export function checkCare(kinds: readonly CareKind[]): string | null {
  const items = kinds.flatMap((kind) => kind.items)
  if (kinds.length > KINDS_MAX) return '치료 종류는 10개까지 둘 수 있어요.'
  if (kinds.some((kind) => kind.items.length > ITEMS_MAX)) return '항목은 종류마다 20개까지 둘 수 있어요.'
  if (!kinds.every((kind) => isName(kind.name))) return '치료 종류 이름은 1~20자로 적어 주세요.'
  if (!items.every((item) => isName(item.name))) return '항목 이름은 1~20자로 적어 주세요.'
  if (repeated(kinds.map((kind) => kind.name))) return '같은 이름의 치료 종류가 있어요.'
  if (kinds.some((kind) => repeated(kind.items.map((item) => item.name)))) return '같은 이름의 항목이 있어요.'
  if (!items.every((item) => isPrice(item.price))) return '가격은 0 이상 1억 원 이하 숫자로 적어 주세요.'
  if (!items.every((item) => Object.values(item.rates).every(isRate))) return '%는 0~100, 소수 둘째 자리까지 적어 주세요.'
  const ids = [...kinds, ...items].map((one) => one.id)
  if (!ids.every(isId) || repeated(ids) || kinds.some((kind) => !kind.staff.every(isId) || repeated(kind.staff))) return BAD_LIST
  if (new TextEncoder().encode(JSON.stringify(kinds)).length > BYTES_MAX) return '항목이 너무 많아 저장할 수 없어요. 안 쓰는 항목을 삭제해 주세요.'
  return null
}

/** 표에 없는 새 id(종류 · 항목이 함께 쓴다) */
export function newCareId(kinds: readonly CareKind[]): string {
  const used = new Set(kinds.flatMap((kind) => [kind.id, ...kind.items.map((item) => item.id)]))
  for (;;) {
    const id = `c${Math.random().toString(36).slice(2, 10)}`
    if (id.length > 4 && !used.has(id)) return id
  }
}

/** [충격파 · 도수치료로 시작하기]가 넣는 처음 표(AC-13805.5). 부를 때마다 새로 만든다 */
export function careStart(): CareKind[] {
  const item = (id: string, name: string): CareItem => ({ id, name, price: 0, rates: {} })
  return [
    { id: 'shock', name: '충격파', staff: [], items: [item('shock-2000', '2000타'), item('shock-3000', '3000타'), item('shock-4000', '4000타'), item('shock-service', '서비스')] },
    { id: 'manual', name: '도수치료', staff: [], items: [] },
  ]
}

const isCare = (entry: IncentiveEntry) => entry.method === 'priced'

/**
 * 한 사람 급여 줄의 치료 줄을 항목 표로 다시 만든다(AC-13802.2): '하는 사람'에 든 종류의 항목만 표 차례대로, 가격과 그 사람 %는 표 값,
 * 적은 건수는 같은 항목 id 줄에서 그대로. 없어진 항목은 빠진다. 다른 방식 줄(건당 · 매출의 % · 고정)은 뒤에 그대로 남는다
 */
export function applyCare(entries: readonly IncentiveEntry[], kinds: readonly CareKind[], staffId: string): IncentiveEntry[] {
  const care = kinds
    .filter((kind) => kind.staff.includes(staffId))
    .flatMap((kind) =>
      kind.items.map((item): IncentiveEntry => {
        const old = entries.find((entry) => isCare(entry) && entry.itemId === item.id)
        return {
          ruleId: null,
          name: item.name,
          method: 'priced',
          unitAmount: item.price,
          percent: item.rates[staffId] ?? null,
          count: old?.count ?? null,
          sales: null,
          itemId: item.id,
          group: kind.name,
        }
      }),
    )
  return [...care, ...entries.filter((entry) => !isCare(entry))]
}

/** 급여 줄의 치료 줄이 지금 항목 표와 다른가(AC-13804.6). 건수와 다른 방식 줄은 보지 않는다 */
export function careDiffers(entries: readonly IncentiveEntry[], kinds: readonly CareKind[], staffId: string): boolean {
  const shape = (list: readonly IncentiveEntry[]) => JSON.stringify(list.filter(isCare).map((entry) => [entry.group, entry.itemId, entry.name, entry.unitAmount, entry.percent]))
  return shape(entries) !== shape(applyCare(entries, kinds, staffId))
}

/**
 * 항목 표를 고쳤을 때 그 사람 급여 줄(AC-13803.2): 고치기 앞 표들(before) 가운데 하나와 같던 줄만 새 표(next)를 따라간다.
 * 이미 다르던 줄은 지난 금액을 지키려고 그대로 둔 것이라 건수까지 그대로다 — 바꾸는 것은 사람이 [지금 항목으로 맞추기]로 한다
 */
export function followCare(entries: readonly IncentiveEntry[], before: readonly (readonly CareKind[])[], next: readonly CareKind[], staffId: string): IncentiveEntry[] {
  return before.some((kinds) => !careDiffers(entries, kinds, staffId)) ? applyCare(entries, next, staffId) : [...entries]
}

/** 종류 하나의 달 표. cells = 항목 차례대로 그 사람 줄 incentives의 몇 번째인지(없으면 null) */
export type CareTable = { group: string; items: { id: string; name: string; price: number }[]; rows: { staffId: string; cells: (number | null)[] }[] }

/**
 * 그달 급여 줄에 든 치료 줄로 종류마다 표를 만든다(AC-13804.1). 지금 표가 아니라 줄에 든 이름 · 가격을 쓴다(지난 달은 그때 값).
 * 차례는 지금 표를 따르고, 지금 표에 없는 종류 · 항목은 나온 차례대로 뒤에 둔다. 치료 줄이 없는 사람은 줄도 없다
 */
export function careTables(people: readonly { staffId: string; incentives: readonly IncentiveEntry[] }[], kinds: readonly CareKind[]): CareTable[] {
  const groups = new Map<string, Map<string, CareTable['items'][number]>>()
  for (const { incentives } of people) {
    for (const entry of incentives) {
      if (!isCare(entry) || entry.group === undefined || entry.itemId === undefined) continue
      const items = groups.get(entry.group) ?? new Map<string, CareTable['items'][number]>()
      groups.set(entry.group, items)
      if (!items.has(entry.itemId)) items.set(entry.itemId, { id: entry.itemId, name: entry.name, price: entry.unitAmount ?? 0 })
    }
  }
  const at = (index: number) => (index < 0 ? Number.MAX_SAFE_INTEGER : index)
  return [...groups]
    .map(([group, found]) => ({ group, found, order: at(kinds.findIndex((kind) => kind.name === group)) }))
    .sort((a, b) => a.order - b.order)
    .map(({ group, found }) => {
      const now = kinds.find((kind) => kind.name === group)?.items ?? []
      const items = [...found.values()].sort((a, b) => at(now.findIndex((item) => item.id === a.id)) - at(now.findIndex((item) => item.id === b.id)))
      const rows = people.flatMap(({ staffId, incentives }) => {
        const cells = items.map((item) => {
          const index = incentives.findIndex((entry) => isCare(entry) && entry.group === group && entry.itemId === item.id)
          return index < 0 ? null : index
        })
        return cells.every((cell) => cell === null) ? [] : [{ staffId, cells }]
      })
      return { group, items, rows }
    })
}
