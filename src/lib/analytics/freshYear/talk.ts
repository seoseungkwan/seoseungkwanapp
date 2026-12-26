import { addMonths } from '@/lib/analytics/dates'
import { spanText } from '@/lib/revenue/deep/daily/book'
import { one } from '@/lib/revenue/deep/sum'
import type { YearBody } from '@/types/freshYear'
import { MIN_FIRST } from './count'
import { HALF, STEPS } from './span'
import { firstRows, NO_GROUP, perOne, shareRows, topRows, yearFacts } from './view'

// 원장님께 보고할 내용(spec fresh-year REQ-21909): 다른 칸과 같은 셈으로 만든 사실 문장. 셀 수 없으면 그 문장이 없다

const count = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const NINETY = STEPS.indexOf(90)
const QUARTER = 3
const isShare = (share: number | null): share is number => share !== null && share >= 0 && share <= 100

type Won = (n: number) => string

function yearTalk(body: YearBody, won: Won): string[] {
  const facts = yearFacts(body)
  if (facts === null || facts.n < MIN_FIRST) return []
  const { n, from, to, steps, once } = facts
  const [day, ninety, year] = [steps[0]!, steps[NINETY]!, steps.at(-1)!]
  return [
    ...(year.won > 0 ? [`${spanText([to, from])}에 처음 오신 신환 ${count(n)}명은 1년 동안 한 분당 매출이 ${won(year.won)}이에요.${day.won > 0 ? ` 처음 온 날 매출은 ${won(day.won)}이에요.` : ''}`] : []),
    ...(ninety.won > 0 && isShare(ninety.share) ? [`그 1년 매출의 ${one(ninety.share)}%가 처음 온 날부터 90일 안에 나왔어요.`] : []),
    `처음 온 날 뒤로 1년 동안 다시 안 오신 신환은 ${count(once.people)}명(${one(once.share)}%)이에요.`,
  ]
}

/** 90일이 다 지난 최근 석 달과 한 해 앞 같은 석 달. 신환이 없는 달이 끼어 있으면 견주지 않는다 */
function quarterTalk({ months }: YearBody, won: Won): string[] {
  const end = months.findLastIndex(({ sums }) => sums[NINETY] !== null) + 1
  const of = (to: number) => {
    const list = months.slice(to - QUARTER, to)
    const n = list.reduce((sum, month) => sum + month.n, 0)
    return n < MIN_FIRST || list.some((month) => month.n === 0) ? null : perOne(list.reduce((sum, month) => sum + month.sums[NINETY]!, 0), n)
  }
  const [now, ago] = [of(end), of(end - HALF)]
  if (now === null || ago === null || now <= 0 || ago <= 0) return []
  const last = months[end - 1]!.month
  const head = `${spanText([last, addMonths(last, 1 - QUARTER)])} 신환의 90일 매출은 한 분당 ${won(now)}으로 한 해 앞 같은 석 달`
  if (now === ago) return [`${head}과 같아요.`]
  const gap = one(((now - ago) * 100) / ago)
  return [gap === '0.0' ? `${head} ${won(ago)}과 거의 같아요.` : `${head} ${won(ago)}보다 ${gap}% ${now > ago ? '많아요' : '적어요'}.`]
}

function whoTalk(body: YearBody): string[] {
  const shares = shareRows(body)[0]!.parts.map(({ share }) => share)
  const ten = topRows(body).find(({ name }) => name === '위 10%')
  return [
    ...(shares.every(isShare) ? [`최근 열두 달 매출의 ${one(shares[0]!)}%는 그 달 신환, ${one(shares[1]!)}%는 1년 안에 처음 오신 분, ${one(shares[2]!)}%는 그보다 먼저 오신 분에게서 나왔어요.`] : []),
    ...(ten === undefined ? [] : [`최근 열두 달 매출이 많은 위 10%(${count(ten.people)}명)에게서 그 매출의 ${one(ten.share)}%가 나왔어요.`]),
  ]
}

function firstTalk(body: YearBody, won: Won): string[] {
  const rows = firstRows(body).filter(({ name }) => name !== NO_GROUP)
  const most = Math.max(...rows.map((row) => row.won))
  if (rows.length < 2 || most <= 0) return []
  const top = rows.filter((row) => row.won === most)
  return [`처음 온 날 받은 치료로 나누면 ${top.map(({ name }) => name).join(' · ')} 신환의 1년 매출이 가장 커요(${top.length === 1 ? `${count(top[0]!.n)}명, ` : ''}한 분당 ${won(most)}).`]
}

export const talkYear = (body: YearBody, won: Won): string[] => [...yearTalk(body, won), ...quarterTalk(body, won), ...whoTalk(body), ...firstTalk(body, won)]
