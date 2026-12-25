import { compare } from '../../summary'
import { one, rateOf } from '../sum'
import { avgOf, cut, isSure, statOf, tableText, type DailyBook, type DailyPeriod, type DailyRow, type DailySpan, type DailyView } from './book'

// 치료마다 하루 평균(spec stats-deep-daily REQ-21303)

export type AverageRow = {
  key: string
  name: string
  avg: number | null
  /** 작년 같은 때 하루 평균. 어느 쪽이든 모르는 날이 있으면 null */
  ago: number | null
  /** 달라진 %(소수 첫째 자리 버림) */
  rate: number | null
  best: { day: string; count: number } | null
  /** 하루 평균 ÷ 가장 많이 한 날 % */
  share: number | null
  /** 한 건도 없던 날 수. 하루도 모르면 null */
  zero: number | null
}
export type AverageView = { head: AverageRow; rows: readonly AverageRow[]; more: readonly AverageRow[] }

/** 그 기간을 빠짐없이 알 때만 하루 평균(내원을 모르는 날이 있어도 견주지 않는다) */
function sureAvg({ values }: DailyRow, span: DailySpan): number | null {
  const stat = statOf(values, span.at)
  return isSure(span) && stat.days === span.at.length ? avgOf(stat) : null
}

export function averageRow({ days }: DailyBook, row: DailyRow, period: DailyPeriod): AverageRow {
  const stat = statOf(row.values, period.at)
  const avg = avgOf(stat)
  const now = sureAvg(row, period)
  const ago = now === null ? null : sureAvg(row, period.before)
  const best = stat.best === null ? null : { day: days[stat.best]!.day, count: row.values[stat.best]! }
  return { key: row.key, name: row.name, avg, ago, rate: compare(now, ago)?.rate ?? null, best, share: rateOf(avg, best?.count ?? null), zero: stat.days === 0 ? null : stat.zero }
}

export function averageView({ book, rows, visits }: DailyView, period: DailyPeriod): AverageView {
  // 작년에 모르는 날이 있어 견주지 못해도, 아는 날에 한 번이라도 했으면 줄은 있다
  const list = rows.filter(({ values }) => [period, period.before].some(({ at }) => statOf(values, at).sum > 0))
  return { head: averageRow(book, visits, period), ...cut(list.map((row) => averageRow(book, row, period))) }
}

const signed = (rate: number) => `${rate < 0 ? '-' : ''}${one(rate)}`

/** 표 복사 글: 모든 치료. 모르는 칸은 빈칸 */
export function averageTsv({ head, rows, more }: AverageView): string {
  const text = (value: number | null, how: (n: number) => string = one) => (value === null ? '' : how(value))
  return tableText([
    ['치료', '하루 평균', '작년 같은 때', '달라진 %', '가장 많이 한 건수', '가장 많이 한 날', '하루 평균 ÷ 가장 많은 날 %', '한 건도 없던 날'],
    ...[head, ...rows, ...more].map(({ name, avg, ago, rate, best, share, zero }) => [name, text(avg), text(ago), text(rate, signed), text(best?.count ?? null, String), best?.day ?? '', text(share), text(zero, String)]),
  ])
}
