import { addMonths, monthOf, monthRange, weekdayOf } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import { rankOf } from './calendar'
import { matchRange, monthPart, yearOf, type DeepDay } from './days'
import { shiftOf } from './shift'
import { changeOf, known, one, sumDeep } from './sum'
import { whyOf, type WhyPart } from './why'

// 원장님께 보고할 내용(spec stats-deep REQ-20909): 다른 칸과 같은 셈으로 만든 사실 문장. 권하는 말 · 앞일을 짐작하는 말은 쓰지 않는다. 셀 수 없으면 그 문장이 없다

const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일'] as const
const count = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

export const dayText = (day: string) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8))}일`
export const weekdayText = (day: string) => WEEKDAYS[weekdayOf(day) - 1]!

/** 끝난 달 '11월' · 덜 끝난 달 '12월 1~24일' */
export function partText({ from, to }: DateRange): string {
  const month = `${Number(from.slice(5, 7))}월`
  if (to === monthRange(monthOf(from)).to) return month
  return to === from ? `${month} 1일` : `${month} 1~${Number(to.slice(8))}일`
}

export const against = (rate: number, before: string) =>
  one(rate) === '0.0' ? `작년 같은 때(${before})와 거의 같아요.` : `작년 같은 때 ${before}보다 ${one(rate)}% ${rate > 0 ? '늘었어요' : '줄었어요'}.`

function partValue({ id, from, to }: WhyPart, won: (n: number) => string): string {
  if (id === 'days') return `${from}일에서 ${to}일로`
  if (id === 'fee') return `${won(Math.floor(from))}에서 ${won(Math.floor(to))}으로`
  const unit = id === 'fresh' ? '명' : '건'
  return `하루 ${one(from)}${unit}에서 ${one(to)}${unit}으로`
}

type TalkInput = { days: readonly DeepDay[]; end: string; gaps: boolean; won: (n: number) => string }

export function talkOf({ days, end, gaps, won }: TalkInput): string[] {
  const month = monthOf(end)
  const range = monthPart(month, end)
  const now = sumDeep(days, range, gaps)
  const ago = sumDeep(days, matchRange(month, addMonths(month, -12), end), gaps)
  const lines: string[] = []

  if (known(now, 'revenue') && now.revenue !== null) {
    const rate = changeOf(now, ago, 'revenue')
    lines.push(`${partText(range)} 매출은 ${won(now.revenue)}이에요.${rate === null ? '' : ` ${against(rate, won(ago.revenue!))}`}`)
    const why = whyOf(now, ago)
    if (!('why' in why) && why.total !== 0) {
      const up = why.total > 0
      const big = why.parts.reduce((best, part) => ((up ? part.won - best.won : best.won - part.won) > 0 ? part : best))
      const name = `${big.name}${big.id === 'fee' ? '예요' : '이에요'}`
      lines.push(`매출이 ${up ? '늘어난' : '줄어든'} 가장 큰 까닭은 ${name}. ${partValue(big, won)} ${up ? '늘었고' : '줄었고'}, 그 몫이 ${won(Math.abs(big.won))}이에요.`)
    }
  }
  if (known(now, 'fresh') && now.fresh !== null) {
    const rate = changeOf(now, ago, 'fresh')
    lines.push(`${partText(range)} 신환은 ${count(now.fresh)}명이에요.${rate === null ? '' : ` ${against(rate, `${count(ago.fresh!)}명`)}`}`)
  }
  const { found } = shiftOf(days, end, 'visits', gaps)
  if (found) {
    const pct = `${found.pct < 0 ? '−' : '+'}${one(found.pct)}%`
    lines.push(`하루 평균 내원은 ${dayText(found.week)} 주부터 달라졌어요. 그 앞 ${one(found.before)}건에서 ${one(found.after)}건이 됐어요(${pct}).`)
  }
  const best = rankOf(days, yearOf(end), 'visits', 1).top[0]
  if (best) lines.push(`최근 1년에 내원이 가장 많았던 날은 ${dayText(best.day.day)}(${weekdayText(best.day.day)}) ${count(best.value)}건이에요.`)
  return lines
}
