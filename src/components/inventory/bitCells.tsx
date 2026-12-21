import { formatCount } from '@/components/charts/format'
import { addDays } from '@/lib/analytics/dates'
import { BIT_READ_DAYS, formatQty, itemOuts, leftQty, listRange, type BitOuts } from '@/lib/inventory/bitUse'
import { loadBitDays, loadBitUse } from '@/lib/storage/inventoryBit'
import type { InvItem } from '@/types/inventory'

// 목록 · 챙길 것 · 세기의 비트 처방 칸 (spec inv-bit-out REQ-17703 AC-17703.4 · REQ-17704 AC-17704.1~.4, design.md §5-2 · §6, 시안 new-list · new-count).
// 비트 모양 = 이어진 물품(비트 코드 있고 숨기지 않음)이 하나라도 있을 때. 아니면 readBitOuts가 null이고 부르는 화면은 지금 그대로 그린다.
// 못 읽으면(함수 없음 포함) 비트 모양이어도 물품마다 null → 비트 처방 '–', 남았을 수량 = 지금 수량(AC-17703.4)

const MINUS = '\u2212'
const DASH = '\u2013'

/**
 * 비트 모양이면 이어진 물품의 가장 이른 마지막 세기 다음 날 ~ 오늘을 읽어 물품마다 비트 처방을 준다. 비트 모양이 아니면 null(읽지 않음).
 * 마지막 올라온 날은 소모량 도구와 같이 400일에서 찾는다(방금 다 센 날에도 'M월 D일까지'가 맞게)
 */
export async function readBitOuts(items: readonly InvItem[], today: string): Promise<BitOuts | null> {
  const span = listRange(items, today)
  if (span === null) return null
  try {
    const [use, days] = await Promise.all([loadBitUse(span), loadBitDays({ from: addDays(today, -(BIT_READ_DAYS - 1)), to: today })])
    return days === 'failed' ? itemOuts(items, 'failed') : itemOuts(items, use, days)
  } catch {
    return itemOuts(items, 'failed')
  }
}

/** 그 물품 비트 처방(못 읽음 · 이어지지 않음 · 세기 날 없음은 null) */
export const outOf = (bit: BitOuts, item: Pick<InvItem, 'id'>) => bit.outs.get(item.id) ?? null

/** '11월 20일' */
const monthDay = (ymd: string) => `${Number(ymd.slice(5, 7))}월 ${Number(ymd.slice(8, 10))}일`

/** 목록 설명 끝 마디: 남았을 수량 식(마지막 올라온 날까지, 없으면 아직 안 올라옴) */
export function leftFormula(lastUp: string | null): string {
  const until = lastUp === null ? '아직 안 올라옴' : `${monthDay(lastUp)}까지`
  return `남았을 수량 = 마지막 세기 + 그 뒤 들어온 것 ${MINUS} 그 뒤 비트 처방 총투여량(${until}, 원외처방 뺌)`
}

/** 챙길 것 수량 마디: '남았을 수량 약 2개 · 비트 처방 2개 뺌', 뺀 것이 없으면 '남았을 수량 3통' */
export function leftText(item: Pick<InvItem, 'qty' | 'unit'>, out: number | null): string {
  const left = `${formatCount(leftQty(item.qty, out))}${item.unit}`
  return out !== null && out > 0 ? `남았을 수량 약 ${left} · 비트 처방 ${formatQty(out)}${item.unit} 뺌` : `남았을 수량 ${left}`
}

const Unit = ({ unit }: { unit: string }) => <span className="ml-0.5 text-caption text-muted">{unit}</span>

/** 비트 처방 칸 안: '−3.4병'(단위는 작은 흐린 글), 0이면 '0', 없으면 흐린 '–' */
export function OutValue({ out, unit }: { out: number | null; unit: string }) {
  if (out === null) return <span className="text-muted">{DASH}</span>
  if (out === 0) return <>0</>
  return (
    <>
      {`${MINUS}${formatQty(out)}`}
      <Unit unit={unit} />
    </>
  )
}

/** 남았을 수량 칸 안: 숫자는 굵게, 비트 처방이 0보다 크면 '약 ' */
export function LeftValue({ qty, out, unit }: { qty: number; out: number | null; unit: string }) {
  const left = leftQty(qty, out)
  const about = out !== null && out > 0
  return (
    <>
      <span className={`font-semibold ${left < 0 ? 'text-negative' : ''}`.trim()}>{`${about ? '약 ' : ''}${formatCount(left)}`}</span>
      <Unit unit={unit} />
    </>
  )
}
