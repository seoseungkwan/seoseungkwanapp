import { one } from '../sum'
import { against, dayText, weekdayText } from '../talk'
import { averageRow } from './average'
import { spanText, type DailyPeriod, type DailyView } from './book'
import { gridMonths, gridRow } from './grid'
import { crowdView, weekdayView } from './spread'

// 고른 치료 하나로 원장님께 보고할 내용(spec stats-deep-daily REQ-21308): 다른 칸과 같은 셈으로 만든 사실 문장. 셀 수 없으면 그 문장이 없다

const count = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

export function talkDaily(view: DailyView, key: string, period: DailyPeriod): string[] {
  const row = view.rows.find((one) => one.key === key)
  if (row === undefined) return []
  const { avg, ago, rate, best, share, zero } = averageRow(view.book, row, period)
  const span = spanText(period.months)
  if (avg === null) return []
  if (best === null) return [`${row.name}: ${span}에는 한 건도 없었어요${period.lack === 0 ? '' : `(모르는 날 ${period.lack}일은 뺐어요)`}.`]

  const lack = period.lack === 0 ? '' : `(모르는 날 ${period.lack}일을 뺀 값)`
  const lines = [
    `${row.name}: ${span} 하루 평균 ${one(avg)}건이에요${lack}.${rate === null ? '' : ` ${against(rate, `${one(ago!)}건`)}`}`,
    `가장 많이 한 날은 ${dayText(best.day)}(${weekdayText(best.day)}) ${count(best.count)}건이에요. 하루 평균은 그 ${one(share!)}%예요.`,
  ]
  const { columns, rows, more } = weekdayView(view, period, 'avg')
  const week = [...rows, ...more].find((one) => one.key === key)
  if (week !== undefined && week.high.length > 0) {
    const say = (list: readonly number[]) => `${list.map((i) => columns[i]!.name).join(' · ')}요일(${one(week.values[list[0]!]!)}건)`
    lines.push(`하루 평균이 가장 많은 요일은 ${say(week.high)}, 가장 적은 요일은 ${say(week.low)}이에요.`)
  }
  const crowd = crowdView(view, period)
  const mine = crowd === null ? undefined : [...crowd.rows, ...crowd.more].find((one) => one.key === key)
  if (crowd !== null && crowd.head.times !== null && mine !== undefined && mine.times !== null)
    lines.push(`환자가 몰리는 날은 한산한 날보다 내원이 ${one(crowd.head.times)}배, 이 치료는 ${one(mine.times)}배예요.`)
  if (zero !== null && zero > 0) lines.push(`진료한 ${period.at.length}일 가운데 한 건도 없던 날은 ${zero}일이에요.`)
  const months = gridMonths(view)
  const { peak, among, values } = gridRow(row, months, 'avg')
  if (peak !== null) lines.push(`빠짐없이 저장된 끝난 ${among}달 가운데 하루 평균이 가장 높은 달은 ${spanText([peak])}(${one(values[months.findIndex(({ month }) => month === peak)]!)}건)이에요.`)
  return lines
}
