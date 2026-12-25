'use client'

import { useMemo } from 'react'
import { formatCount, truncatedOne } from '@/components/charts/format'
import { averageTsv, averageView, type AverageRow } from '@/lib/revenue/deep/daily/average'
import type { DailyPeriod, DailyView } from '@/lib/revenue/deep/daily/book'
import { CopyTable } from '../CopyTable'
import { dayName, DeepCard, NONE, NOTE, signedRate } from '../parts'
import { moreText, NumberTable, type NumberCell } from './NumberTable'

// 치료마다 하루 평균(spec stats-deep-daily REQ-21303)

export type DailyCardProps = { view: DailyView; period: DailyPeriod; onToast: (text: string) => void }

const COLUMNS = [
  { key: 'avg', name: '하루 평균' },
  { key: 'ago', name: '작년 같은 때' },
  { key: 'rate', name: '달라진 %' },
  { key: 'best', name: '가장 많이 한 날' },
  { key: 'share', name: '하루 평균은 그 몇 %' },
  { key: 'zero', name: '한 건도 없던 날' },
]
const perDay = (value: number | null) => (value === null ? NONE : `${truncatedOne(value)}건`)
const rateText = (rate: number | null) => (rate === null ? NONE : `${rate === 0 ? '' : rate > 0 ? '▲ ' : '▼ '}${signedRate(rate)}`)

const cellsOf = ({ avg, ago, rate, best, share, zero }: AverageRow): NumberCell[] => [
  { text: <b className="font-semibold">{perDay(avg)}</b> },
  { text: perDay(ago) },
  { text: rateText(rate) },
  {
    text:
      best === null ? (
        NONE
      ) : (
        <>
          <b className="font-semibold">{`${formatCount(best.count)}건`}</b>
          <span className="ml-2 inline-block min-w-24 text-st-muted">{dayName(best.day)}</span>
        </>
      ),
  },
  { text: share === null ? NONE : `${truncatedOne(share)}%` },
  { text: zero === null ? NONE : `${formatCount(zero)}일` },
]

export function AverageCard({ view, period, onToast }: DailyCardProps) {
  const average = useMemo(() => averageView(view, period), [view, period])
  const { head, rows, more } = average
  return (
    <DeepCard title="치료마다 하루 평균" desc="처방 금액이 큰 차례" action={<CopyTable text={() => averageTsv(average)} onToast={onToast} />}>
      <NumberTable columns={COLUMNS} rows={[head, ...rows].map((row, i) => ({ key: row.key, name: row.name, base: i === 0, cells: cellsOf(row) }))} />
      <p className={`mt-3 ${NOTE}`}>{`하루 평균은 진료한 날 수로 나눴어요. '하루 평균은 그 몇 %'가 낮으면 가장 많이 한 날과 보통 날의 차이가 큰 치료예요.${moreText(more)}`}</p>
    </DeepCard>
  )
}
