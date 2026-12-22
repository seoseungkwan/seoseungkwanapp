import { formatCount } from '@/components/charts/format'
import { addDays } from '@/lib/analytics/dates'
import { BIT_READ_DAYS, countDayOf, formatQty, isLinked, itemOuts, leftQty, listRange, type BitOuts } from '@/lib/inventory/bitUse'
import type { InvItem } from '@/types/inventory'
import { BIT_SOURCE, type RxSource } from './rxSource'

// 목록 · 챙길 것 · 세기의 비트 처방 칸 (spec inv-bit-out REQ-17703 AC-17703.4 · REQ-17704 AC-17704.1~.4, design.md §5-2 · §6, 시안 new-list · new-count).
// 비트 모양 = 이어진 물품(비트 코드 있고 숨기지 않음)이 하나라도 있을 때. 아니면 readBitOuts가 null이고 부르는 화면은 지금 그대로 그린다.
// 못 읽으면(함수 없음 포함) 비트 모양이어도 물품마다 null → 비트 처방 '–', 남았을 수량 = 지금 수량(AC-17703.4)
// 의사랑 병원은 같은 칸을 이 PC 자료로 채운다(spec uis-helper AC-18115.5). 자료가 빠진 날이 끼면 '–'나 지금 수량이 아니라 '모름'이다

const MINUS = '\u2212'
const DASH = '\u2013'
export const UNKNOWN = '모름'

/**
 * 비트 모양이면 이어진 물품의 가장 이른 마지막 세기 다음 날 ~ 오늘을 읽어 물품마다 비트 처방을 준다. 비트 모양이 아니면 null(읽지 않음).
 * 마지막 올라온 날은 소모량 도구와 같이 400일에서 찾는다(방금 다 센 날에도 'M월 D일까지'가 맞게)
 */
export async function readBitOuts(items: readonly InvItem[], today: string, source: RxSource = BIT_SOURCE): Promise<BitOuts | null> {
  const span = source.off === null ? listRange(items, today) : null
  if (span === null) return null
  try {
    const [use, days] = await Promise.all([source.use(span, linkedCodes(items)), source.days({ from: addDays(today, -(BIT_READ_DAYS - 1)), to: today })])
    return days === 'failed' ? itemOuts(items, 'failed') : itemOuts(items, use, days)
  } catch {
    return itemOuts(items, 'failed')
  }
}

/** 물품에 이은 코드들 */
export const linkedCodes = (items: readonly InvItem[]): string[] => items.flatMap((item) => (isLinked(item) && item.bitCode !== null ? [item.bitCode] : []))

/** 못 보는 까닭 글(이어진 물품이 있을 때만). 볼 수 있으면 null */
export const offNote = ({ off }: RxSource, items: readonly InvItem[]): string | null => (items.some(isLinked) ? off : null)

/** 의사랑: 이어졌고 센 적도 있는데 나간 양을 모르는 물품 */
export const isUnknown = (bit: BitOuts, item: InvItem, source: RxSource): boolean =>
  source.emr === 'uis' && isLinked(item) && countDayOf(item.lastCountedAt) !== null && outOf(bit, item) === null

/** 그 물품 비트 처방(못 읽음 · 이어지지 않음 · 세기 날 없음은 null) */
export const outOf = (bit: BitOuts, item: Pick<InvItem, 'id'>) => bit.outs.get(item.id) ?? null

/** '11월 20일' */
const monthDay = (ymd: string) => `${Number(ymd.slice(5, 7))}월 ${Number(ymd.slice(8, 10))}일`

/** 목록 설명 끝 마디: 남았을 수량 식(마지막 올라온 날까지, 없으면 아직 안 올라옴) */
export function leftFormula(lastUp: string | null, source: RxSource = BIT_SOURCE): string {
  if (source.emr === 'uis') {
    return `남았을 수량 = 마지막 세기 + 그 뒤 들어온 것 ${MINUS} 그 뒤 처방으로 나간 양(${lastUp === null ? '아직 안 불러옴' : `${monthDay(lastUp)}까지 불러옴`})`
  }
  const until = lastUp === null ? '아직 안 올라옴' : `${monthDay(lastUp)}까지`
  return `남았을 수량 = 마지막 세기 + 그 뒤 들어온 것 ${MINUS} 그 뒤 비트 처방 총투여량(${until}, 원외처방 뺌)`
}

/** 챙길 것 수량 마디: '남았을 수량 약 2개 · 비트 처방 2개 뺌', 뺀 것이 없으면 '남았을 수량 3통' */
export function leftText(item: Pick<InvItem, 'qty' | 'unit'>, out: number | null, source: RxSource = BIT_SOURCE, unknown = false): string {
  if (unknown) return `지금 수량 ${formatCount(item.qty)}${item.unit} · ${source.head} ${UNKNOWN}`
  const left = `${formatCount(leftQty(item.qty, out))}${item.unit}`
  return out !== null && out > 0 ? `남았을 수량 약 ${left} · ${source.head} ${formatQty(out)}${item.unit} 뺌` : `남았을 수량 ${left}`
}

const Unit = ({ unit }: { unit: string }) => <span className="ml-0.5 text-caption text-muted">{unit}</span>

/** 비트 처방 칸 안: '−3.4병'(단위는 작은 흐린 글), 0이면 '0', 없으면 흐린 '–' */
export function OutValue({ out, unit, unknown = false }: { out: number | null; unit: string; unknown?: boolean }) {
  if (unknown) return <span className="text-muted">{UNKNOWN}</span>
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
export function LeftValue({ qty, out, unit, unknown = false }: { qty: number; out: number | null; unit: string; unknown?: boolean }) {
  if (unknown) return <span className="text-muted">{UNKNOWN}</span>
  const left = leftQty(qty, out)
  const about = out !== null && out > 0
  return (
    <>
      <span className={`font-semibold ${left < 0 ? 'text-negative' : ''}`.trim()}>{`${about ? '약 ' : ''}${formatCount(left)}`}</span>
      <Unit unit={unit} />
    </>
  )
}
