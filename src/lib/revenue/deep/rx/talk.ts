import { monthOf } from '@/lib/analytics/dates'
import { compare } from '../../summary'
import { monthPart } from '../days'
import { one, rateOf } from '../sum'
import { against, partText } from '../talk'
import { blindCodes, isOneRx, lackOf, linesIn, pool, type RxBook, type RxUnit } from './book'
import { moverRanges, moversOf, type Move } from './movers'
import { shareOf } from './share'
import { startedOf } from './turnover'

// 처방으로 원장님께 보고할 내용(spec stats-deep-rx REQ-21108): 다른 칸과 같은 셈으로 만든 사실 문장. 셀 수 없으면 그 문장이 없다

const NAMED = 3
const count = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

/** names = 처방 하나씩 볼 때의 이름(묶음으로 보아도 새로 시작한 처방은 처방 이름으로 말한다) */
type Input = { book: RxBook; unit: RxUnit; names: RxUnit; won: (n: number) => string }

export function talkRx({ book, unit, names, won }: Input): string[] {
  const month = monthOf(book.end)
  const range = monthPart(month, book.end)
  const lines: string[] = []
  if (lackOf(book, range) === 0) {
    const view = moversOf(book, moverRanges(month, 'year', book.end), unit)
    const known = 'lack' in view ? null : view
    // 이번 달 금액은 성적표의 '모두'와 같은 값이다. 금액을 모르는 처방이 있으면 뺀 채로 작년과 견주어 말하지 않는다
    const mine = linesIn(book, range)
    const total = pool(mine.values()).won
    const left = blindCodes([mine]).size
    const rate = known === null || known.blind > 0 || known.before <= 0 ? null : (compare(known.now, known.before)?.rate ?? null)
    lines.push(`${partText(range)} 처방 금액은 ${won(total)}이에요${left === 0 ? '' : `(금액을 모르는 처방 ${left}가지를 뺀 값)`}.${rate === null ? '' : ` ${against(rate, won(known!.before))}`}`)
    // 묶음에 없는 처방 · 합친 줄은 이름을 댈 수 있는 처방이 아니다
    const moves = known === null ? [] : known.moves.filter(({ key }) => key !== unit.aside && isOneRx(key))
    const what = unit.by === 'group' ? '묶음' : '처방'
    const say = (move: Move, word: '늘어난' | '줄어든', done: '늘었어요' | '줄었어요') =>
      `가장 많이 ${word} ${what} — ${unit.nameOf(move.key)}: ${count(move.from.count)}건에서 ${count(move.to.count)}건이 됐고 금액은 ${won(Math.abs(move.won))} ${done}.`
    const [up, down] = [moves[0], moves.at(-1)]
    if (up !== undefined && up.won > 0) lines.push(say(up, '늘어난', '늘었어요'))
    if (down !== undefined && down.won < 0) lines.push(say(down, '줄어든', '줄었어요'))
  }
  const started = startedOf(book)
  if (started !== null && started.length > 0) {
    const list = started.slice(0, NAMED).map(({ key }) => names.nameOf(key)).join(', ')
    lines.push(`최근 여섯 달에 새로 시작한 처방은 ${started.length}가지예요(${started.length === 1 ? '' : '금액이 큰 차례로 '}${list}).`)
  }
  const share = shareOf(book)
  // 금액을 모르는 처방이 든 12달의 비중은 말하지 않는다(칸에는 뺀 수를 적고 보인다)
  if (share !== null && share.now.blind === 0) {
    const five = (facts: NonNullable<typeof share>['now']) => one(rateOf(facts.tops.find(({ n }) => n === 5)!.won, facts.won) ?? 0)
    lines.push(`금액이 큰 처방 다섯 가지가 최근 12달 처방 금액의 ${five(share.now)}%예요.${share.before === null || share.before.blind > 0 ? '' : ` 그 앞 12달은 ${five(share.before)}%였어요.`}`)
  }
  return lines
}
