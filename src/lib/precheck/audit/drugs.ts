import { compareYmd } from '@/lib/analytics/dates'
import { addQty } from '@/lib/audit/drugSheet'
import type { AuditDrugClass } from '@/types/audit'
import type { DateRange } from '@/types/dates'
import type { ClaimMonth, DrugInfoEntry, Tables } from '@/types/precheck'
import { compiled } from '../rules/compile'

// 청구한 주사약 더하기와 약 짝짓기(REQ-15305) [환자 자료 구역]

type DrugTables = Pick<Tables, 'rules' | 'drugInfo'>
/** 한 달에 청구한 약 하나. names는 병원 처방 이름(입고 엑셀의 이름만 있는 줄을 잇는 데 쓴다), unread는 수량을 못 읽은 줄 */
export type DrugUse = { key: string; names: string[]; cls: AuditDrugClass; qty: number; unread: number }

export const CLASSES: readonly AuditDrugClass[] = ['local_anesthetic', 'steroid_injection', 'contrast']
const NOT_INJECTED = /정(?![가-힣])|캡슐|크림|겔|연고|패[취치]/

export const squash = (name: string) => name.replace(/\s/g, '')

/** 13자리 표준코드 · 9자리 보험코드 → 9자리. 약 코드가 아니면 '' */
function nineOf(code: string): string {
  const digits = code.replace(/\D/g, '')
  return digits.length === 13 ? digits.slice(3, 12) : digits.length === 9 ? digits : ''
}

const memo = new WeakMap<object, Map<string, DrugInfoEntry | null>>()
/** 앞 8자리(포장 자리를 뗀 코드) → 성분 줄. 같은 앞자리에 성분 · 용량이 다른 약이 있으면 null */
function packsOf({ map }: Tables['drugInfo']) {
  let packs = memo.get(map)
  if (!packs) {
    packs = new Map()
    for (const [code, info] of Object.entries(map)) {
      const known = packs.get(code.slice(0, 8))
      packs.set(code.slice(0, 8), known === undefined || known?.[1] === info[1] ? info : null)
    }
    memo.set(map, packs)
  }
  return packs
}

const infoOf = (nine: string, { drugInfo }: DrugTables) => (Object.hasOwn(drugInfo.map, nine) ? drugInfo.map[nine] : (packsOf(drugInfo).get(nine.slice(0, 8)) ?? null))

/** 약의 열쇠. 포장 자리만 다른 코드는 성분 · 용량이 모두 같을 때만 한 약이다. 코드가 없으면 '' */
export function productKey(code: string, tables: DrugTables): string {
  const nine = nineOf(code)
  return packsOf(tables.drugInfo).get(nine.slice(0, 8)) ? nine.slice(0, 8) : nine
}

function classOfInfo([group, ingredient, name]: DrugInfoEntry): AuditDrugClass | null {
  if (ingredient[6] !== 'B') return null // 일곱째 글자 B = 주사
  if (group === '121') return 'local_anesthetic'
  if (group === '245') return /epinephrine/i.test(name) ? null : 'steroid_injection'
  return group === '721' ? 'contrast' : null
}

/** 약 표에 있으면 표로만, 없으면 이름으로. 세 갈래의 주사가 아니면 null */
export function drugClass(code: string, name: string, tables: DrugTables): AuditDrugClass | null {
  const info = infoOf(nineOf(code), tables)
  if (info) return classOfInfo(info)
  if (NOT_INJECTED.test(name)) return null
  const { CLASSES: words } = compiled(tables.rules)
  return CLASSES.find((cls) => words.get(cls)?.regex?.test(name)) ?? null
}

/** 약 하나: known은 약 표에 있는 코드(이름으로 잇지 않는다) */
export const drugOf = (code: string, name: string, tables: DrugTables) => ({
  key: productKey(code, tables) || `name:${squash(name)}`,
  cls: drugClass(code, name, tables),
  known: infoOf(nineOf(code), tables) !== null,
})

/** 고른 날짜의 급여 주사약을 약마다 더한다. 진료(visits)가 아니라 날마다 하나뿐인 처방 목록에서 더해 내원번호가 둘이어도 한 번이다 */
export function drugUses(month: ClaimMonth, visible: DateRange, tables: DrugTables): DrugUse[] {
  const catalog = new Map(month.catalog.codes.map((row) => [row.code.toUpperCase(), row]))
  const uses = new Map<string, DrugUse>()
  for (const days of month.rxByDay.values()) {
    for (const [date, lines] of days) {
      if (compareYmd(date, visible.from) < 0 || compareYmd(date, visible.to) > 0) continue
      for (const line of lines) {
        if (!line.benefit) continue
        const row = catalog.get(line.code.toUpperCase())
        const drug = drugOf(row?.standardCode || line.code, line.name, tables)
        // '관절조영술' 같은 시술 · 촬영은 이름에 조영이 들어도 약이 아니다
        if (!drug.cls || (!drug.known && row && row.kind !== 'drug' && row.kind !== 'unknown')) continue
        const use = uses.get(drug.key) ?? { key: drug.key, names: [], cls: drug.cls, qty: 0, unread: 0 }
        uses.set(drug.key, use)
        if (!use.names.includes(line.name)) use.names.push(line.name)
        if (line.qty === null) use.unread++
        else use.qty = addQty(use.qty, line.qty)
      }
    }
  }
  return [...uses.values()]
}
