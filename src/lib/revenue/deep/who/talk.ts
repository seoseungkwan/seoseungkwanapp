import { addMonths } from '@/lib/analytics/dates'
import { compare } from '../../summary'
import { one } from '../sum'
import { against } from '../talk'
import { findMonth, type WhoBook } from './book'
import { timeGrid, type TimeAxis } from './grid'
import { ageMoves, perPerson, two, type AgeMove } from './people'

// 환자로 원장님께 보고할 내용(spec stats-deep-who REQ-21208): 마지막으로 끝난 달을 다른 칸과 같은 셈으로 말한 사실 문장. 셀 수 없으면 그 문장이 없다

const count = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const NO_AGE = '생년월일 없음'

/** 그 달 하루 평균이 가장 큰 줄(같으면 앞 줄) */
function busiest(book: WhoBook, axis: TimeAxis): { name: string; value: number } | null {
  let best: { name: string; value: number } | null = null
  for (const { name, values } of timeGrid(book, axis, 'day').rows) {
    const value = values[0] ?? null
    if (value !== null && value > (best?.value ?? 0)) best = { name, value }
  }
  return best
}

export function talkWho(book: WhoBook, won: (n: number) => string): string[] {
  const last = book.months[0]
  if (last === undefined || last.state !== 'ok') return []
  const now = perPerson(last)
  const ago = perPerson(findMonth(book, addMonths(last.month, -12)))
  const lines: string[] = []
  const versus = (mine: number, before: number | null, text: (n: number) => string) => (before === null || before <= 0 ? '' : ` ${against(compare(mine, before)!.rate, text(before))}`)
  lines.push(`${Number(last.month.slice(5))}월에 다녀간 환자는 ${count(now.people!)}명이에요.${versus(now.people!, ago.people, (n) => `${count(n)}명`)}`)
  lines.push(`환자 한 분이 한 달에 평균 ${two(now.times!)}번 왔어요.${ago.times === null ? '' : ` 작년 같은 달은 ${two(ago.times)}번이에요.`}`)
  if (now.won !== null) lines.push(`환자 한 분당 매출은 ${won(now.won)}이에요.${versus(now.won, ago.won, won)}`)
  const moves = ageMoves(book, last.month, 'year')
  if (!('lack' in moves)) {
    const rows = moves.rows.filter(({ name }) => name !== NO_AGE)
    const say = (word: string, pick: (a: AgeMove, b: AgeMove) => boolean) => {
      const top = rows.reduce<AgeMove | null>((best, row) => (best === null || pick(row, best) ? row : best), null)
      if (top !== null && pick(top, { ...top, to: top.from })) lines.push(`작년 같은 달보다 가장 많이 ${word} 나이대 — ${top.name}: ${count(top.from)}명에서 ${count(top.to)}명이 됐어요.`)
    }
    say('늘어난', (a, b) => a.to - a.from > b.to - b.from)
    say('줄어든', (a, b) => a.to - a.from < b.to - b.from)
  }
  const [weekday, hour] = [busiest(book, 'weekday'), busiest(book, 'hour')]
  if (weekday !== null && hour !== null) lines.push(`하루 평균 접수가 가장 많은 요일은 ${weekday.name}(${one(weekday.value)}건)이고, 가장 많은 시간은 ${hour.name}(${one(hour.value)}건)예요.`)
  return lines
}
