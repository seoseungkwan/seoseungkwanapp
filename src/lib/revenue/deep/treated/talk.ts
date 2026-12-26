import { compare } from '../../summary'
import { spanText } from '../daily/book'
import { one } from '../sum'
import { two } from '../who/people'
import { AGAINST_NAMES, figuresOf, treatedShown, type Pair, type TreatedItem, type TreatedView } from './book'
import { treatedRow } from './grid'
import { REASON_NAMES, reasonRow } from './reasons'

// 고른 치료 하나로 원장님께 보고할 내용(spec stats-deep-people REQ-21408): 다른 칸과 같은 셈으로 만든 사실 문장. 셀 수 없으면 그 문장이 없다

const count = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${count(Math.abs(n))}건`
const moved = (n: number) => (n > 0 ? '늘었어요' : '줄었어요')

/** 앞 숫자와 견준 말. 모르면 빈 글 */
function versus(now: number, ago: number | null, when: string): string {
  if (ago === null) return ''
  if (ago === 0) return ` ${when}에는 받은 분이 없었어요.`
  if (now === ago) return ` ${when}과 같아요.`
  const { rate } = compare(now, ago)!
  return one(rate) === '0.0' ? ` ${when}(${count(ago)}분)과 거의 같아요.` : ` ${when} ${count(ago)}분보다 ${one(rate)}% ${moved(rate)}.`
}

export function talkTreated({ book }: TreatedView, item: TreatedItem, pair: Pair): string[] {
  const { month, other, against } = pair
  const [now, ago] = [figuresOf(month, item), figuresOf(other, item)]
  const [name, when] = [spanText([month.month]), AGAINST_NAMES[against]]
  if (now.people === null) return []
  if (now.people === 0) return [`${item.name}: ${name}에는 받은 분이 없어요.`]

  const lines = [`${item.name}: ${name}에 ${count(now.people)}분이 받았어요.${versus(now.people, ago.people, when)}`]
  if (now.per100 !== null) lines.push(`그 달 온 환자 100명 가운데 ${one(now.per100)}명이에요.${!ago.people ? '' : ` ${when}은 ${one(ago.per100!)}명이에요.`}`)
  if (now.count !== null && ago.count !== null) {
    const { diff, parts } = reasonRow(pair, item)
    const why = parts === null ? '' : ` 나눠 보면 ${REASON_NAMES.map((reason, i) => `${reason} 때문에 ${signed(parts[i]!)}`).join(', ')}이에요.`
    if (ago.count === 0) lines.push(`건수는 ${count(now.count)}건이에요. ${when}에는 없었어요.`)
    else if (diff === 0) lines.push(`건수는 ${when}과 같은 ${count(now.count)}건이에요.`)
    else lines.push(`건수는 ${when} ${count(ago.count)}건에서 ${count(now.count)}건으로 ${count(Math.abs(diff!))}건 ${moved(diff!)}.${why}`)
  }
  lines.push(`${now.each === null ? '' : `받은 분은 그 달에 평균 ${two(now.each)}건씩 받았고, `}두 번 이상 받은 분은 ${one(now.again!)}%예요.`)
  if (now.fresh100 !== null) lines.push(`신환으로 온 날 받은 분은 신환 100명 가운데 ${one(now.fresh100)}명이에요.${ago.fresh100 === null ? '' : ` ${when}은 ${one(ago.fresh100)}명이에요.`}`)
  const { peaks, among, values } = treatedRow(treatedShown(book), 'people', item, (one) => figuresOf(one, item).people)
  if (peaks.length > 0) lines.push(`숫자를 아는 끝난 ${among}달 가운데 받은 분이 가장 많은 달은 ${peaks.map((peak) => spanText([peak])).join(' · ')}(${count(Math.max(...values.flatMap((value) => value ?? [])))}분)이에요.`)
  return lines
}
