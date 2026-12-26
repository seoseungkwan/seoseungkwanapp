import { spanText } from '../daily/book'
import { one } from '../sum'
import { AGAINST_NAMES } from '../treated/book'
import { freshIn, shareOf, type AgainBook, type AgainPair, type FreshLine } from './book'
import { PART_NAMES, splitBack, weekdayView, type WeekdayLine } from './fresh'
import { rxView, type AgainItem, type RxRow } from './rx'

// 원장님께 보고할 내용(spec stats-deep-again REQ-21508): 다른 칸과 같은 셈으로 만든 사실 문장. 셀 수 없으면 그 문장이 없다

const count = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${count(Math.abs(n))}명`
/** 12명(40.0%). 신환이 적어 비율을 안 보이면 12명 */
const people = (n: number, { fresh }: FreshLine) => `${count(n)}명${shareOf(n, fresh) === null ? '' : `(${one(shareOf(n, fresh)!)}%)`}`

function versus(ago: FreshLine | null, when: string): string {
  if (ago === null) return ''
  return ago.fresh === 0 ? ` ${when}에는 신환이 없었어요.` : ` ${when}은 ${count(ago.fresh)}명 가운데 ${people(ago.back, ago)}이에요.`
}

function whyLine(now: FreshLine, ago: FreshLine | null, when: string): string[] {
  const { diff, parts } = splitBack(now, ago)
  if (diff === null || parts === null) return []
  if (diff === 0) return [`다시 온 신환은 ${when}과 같은 ${count(now.back)}명이에요.`]
  return [
    `다시 온 신환은 ${when} ${count(ago!.back)}명에서 ${count(now.back)}명으로 ${count(Math.abs(diff))}명 ${diff > 0 ? '늘었어요' : '줄었어요'}. 나눠 보면 ${PART_NAMES.map((name, i) => `${name} 때문에 ${signed(parts[i]!)}`).join(', ')}이에요.`,
  ]
}

function weekdayTalk(book: AgainBook, { win }: AgainPair): string[] {
  const { months, wanted, rows } = weekdayView(book, win)
  const named = (mark: WeekdayLine['mark']) => {
    const list = rows.filter((row) => row.mark === mark)
    return list.length === 0 ? null : `${list.map(({ name }) => name).join(' · ')}(${one(list[0]!.rate!)}%)`
  }
  const [high, low] = [named('high'), named('low')]
  return high === null || low === null ? [] : [`처음 온 요일로 보면, ${spanText(months)}에 처음 온 분이 다시 온 비율은 ${high}이 가장 높고 ${low}이 가장 낮아요.${months.length < wanted ? ` 그 가운데 숫자를 아는 ${months.length}달로 셌어요.` : ''}`]
}

function rxTalk(items: readonly AgainItem[], pair: AgainPair, grouped: boolean): string[] {
  const { rows, more } = rxView(items, pair)
  const known = [...rows, ...more].filter((row): row is RxRow & { gap: number } => row.gap !== null)
  const line = (edge: number, word: string) => {
    if (edge === 0) return []
    const list = known.filter(({ gap }) => gap === edge).map(({ name, now, ago }) => `${name} ${one(ago.rate!)}% → ${one(now.rate!)}%`)
    return [`또 받은 비율이 ${AGAINST_NAMES[pair.against]}보다 가장 많이 ${word} 처방${grouped ? '(묶음에 든 처방 가운데)' : ''}: ${list.join(', ')}`]
  }
  const gaps = known.map(({ gap }) => gap)
  return [...line(Math.max(0, ...gaps), '오른'), ...line(Math.min(0, ...gaps), '내린')]
}

/** grouped = items가 묶음에 든 처방만인가 */
export function talkAgain(book: AgainBook, items: readonly AgainItem[], pair: AgainPair, grouped = false): string[] {
  const { month, other, against, win } = pair
  const [now, ago] = [freshIn(month, win), freshIn(other, win)]
  const [name, when] = [spanText([month.month]), AGAINST_NAMES[against]]
  if (now === null) return []
  const fresh =
    now.fresh === 0
      ? [`${name}에는 신환이 없어요.`]
      : [
          `${name} 신환 ${count(now.fresh)}명 가운데 ${people(now.back, now)}이 ${win}일 안에 다시 왔어요.${versus(ago, when)}`,
          ...whyLine(now, ago, when),
          ...(win === 7 ? [] : [`7일 안에 다시 온 분은 ${people(now.by[0], now)}이에요.`]),
        ]
  return [...fresh, ...weekdayTalk(book, pair), ...rxTalk(items, pair, grouped)]
}
