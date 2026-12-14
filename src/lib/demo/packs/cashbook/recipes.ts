import type { CashRecipe, CashUse } from '@/types/cashbook'
import type { Row } from '../../types'

// 치료마다 한 건에 들어가는 재료(cashbook_recipes). 치료 묶음은 통계 묶음의 표(stats_rx_groups)를, 재고 물품은 재고 표(inventory_items)를
// 보고 잇는다 → 그쪽 id를 여기 적어 두지 않는다. 모르는 처방뿐인 묶음은 '재료를 아직 안 적은 치료'로 둔다(체험하는 사람이 적어 본다)

type Need = {
  name: string
  price: number
  qty: number
  /** 재고 물품의 비트 코드이거나 이름에 든 말. 맞는 물품이 있으면 재고에서 고른 재료가 된다 */
  find: string
}
const need = (name: string, price: number, qty: number, find: string): Need => ({ name, price, qty, find })

const lidocaine = (qty: number) => need('리도카인주 2%', 480, qty, 'A15')
const contrast = (qty: number) => need('이오헥솔주(조영제)', 8_900, qty, 'A41')
const syringe = (qty: number) => need('일회용 주사기', 130, qty, '주사기')
const GLOVE = need('멸균 장갑', 650, 1, '장갑')
const PREP = need('소독 세트', 900, 1, '소독')
const COVER = need('멸균 방수포', 700, 1, '방수포')

/** 처방 코드(대문자) → 그 치료 한 건의 재료 */
const RECIPES: readonly { codes: readonly string[]; needs: readonly Need[] }[] = [
  { codes: ['LA358', 'LA354', 'LA247', 'LA274'], needs: [lidocaine(2), need('덱사메타손주 5mg', 190, 1, 'A19'), contrast(0.2), syringe(2), GLOVE, PREP, COVER] },
  { codes: ['KK090', 'A49'], needs: [need('히알루론산나트륨주 20mg', 14_575, 0.5, 'A49'), syringe(1), GLOVE, PREP] },
  { codes: ['MM410'], needs: [need('생리식염수', 1_100, 1, '식염수'), lidocaine(2), need('트리암시놀론주 40mg', 1_720, 1, 'A21'), contrast(0.3), syringe(3), GLOVE, PREP, COVER] },
  { codes: ['KK061', 'KK062'], needs: [lidocaine(1), need('트리암시놀론주 40mg', 1_720, 0.5, 'A21'), syringe(1), need('알코올솜', 30, 2, '알코올')] },
  { codes: ['ESWT'], needs: [need('충격파 젤', 350, 1, '젤'), need('일회용 시트', 60, 1, '시트')] },
  { codes: ['MM020', 'MM080', 'MM015', 'MM010', 'MM070', 'MM051', 'MM052', 'MM101'], needs: [need('전극 패드', 90, 1, '패드'), need('일회용 시트', 60, 1, '시트')] },
  { codes: ['도수', 'G4502', 'G4102', 'G3302', 'G7202', 'G6202', 'G6402', 'G7402', 'G7502'], needs: [] }, // 재료가 안 드는 치료
]

function useOf({ name, price, qty, find }: Need, items: readonly Row[]): CashUse {
  const item = items.find((row) => row.hidden !== true && (row.bit_code === find || String(row.name).includes(find)))
  // 상자째 값이 적힌 물품이면 한 건 값이 부풀므로 잇지 않는다
  const fits = typeof item?.unit_price === 'number' && item.unit_price > 0 && item.unit_price <= price * 3
  return fits ? { src: 'inv', itemId: String(item.id), qty } : { src: 'own', name, price, qty }
}

export function recipeRows(groups: readonly Row[], items: readonly Row[], savedAt: string): Row[] {
  return groups.flatMap((group): Row[] => {
    const codes = (Array.isArray(group.codes) ? (group.codes as unknown[]) : []).map((code) => String(code).toUpperCase())
    const known = codes.flatMap((code) => RECIPES.find((recipe) => recipe.codes.includes(code)) ?? [])[0]
    if (known === undefined) return []
    const uses: CashRecipe['uses'] = known.needs.map((one) => useOf(one, items))
    return [{ group_id: group.id, uses, updated_at: savedAt }]
  })
}
