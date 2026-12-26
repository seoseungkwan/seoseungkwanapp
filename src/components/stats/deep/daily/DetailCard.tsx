'use client'

import { useMemo } from 'react'
import { formatCount } from '@/components/charts/format'
import { spanText, type DailyPeriod, type DailyRow, type DailyView } from '@/lib/revenue/deep/daily/book'
import { detailOf } from '@/lib/revenue/deep/daily/spread'
import { dayName, DeepCard } from '../parts'

// 하루에 몇 건 했나(spec stats-deep-daily REQ-21307): 고른 치료 하나의 하루 건수가 어떻게 퍼져 있는지와 가장 많이 한 다섯 날

const HEAD = 'text-st-15 leading-6 font-semibold text-st-ink'

export function DetailCard({ view, row, period }: { view: DailyView; row: DailyRow; period: DailyPeriod }) {
  const { bins, top } = useMemo(() => detailOf(view, row.key, period), [view, row.key, period])
  const most = Math.max(1, ...bins.map(({ days }) => days))
  return (
    <DeepCard title="하루에 몇 건 했나" desc={`${row.name} · ${spanText(period.months)}`}>
      <div className="grid grid-cols-2 gap-8">
        <div className="min-w-0">
          <h3 className={HEAD}>하루 건수마다 날 수</h3>
          <ul className="mt-2 flex list-none flex-col gap-2">
            {bins.map(({ from, to, days }) => (
              <li key={from} className="flex items-center gap-3 text-body tabular-nums">
                <span className="w-18 shrink-0 text-st-ink-2">{from === to ? `${formatCount(from)}건` : `${formatCount(from)}~${formatCount(to)}건`}</span>
                <span aria-hidden="true" className="block h-2.5 min-w-0 grow rounded-tag bg-st-h0">
                  <span className={`block h-2.5 rounded-tag ${from === 0 ? 'bg-st-muted' : 'bg-accent'}`} style={{ width: `${((days / most) * 100).toFixed(1)}%` }} />
                </span>
                <span className="w-10 shrink-0 text-right font-semibold text-st-ink">{`${formatCount(days)}일`}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="min-w-0">
          <h3 className={HEAD}>가장 많이 한 날</h3>
          {top.length === 0 ? (
            <p className="mt-2 text-body text-st-ink-2">없어요</p>
          ) : (
            <ol className="mt-1 list-none">
              {top.map(({ day, count, visits }) => (
                <li key={day} className="flex items-baseline justify-between gap-3 border-b border-st-line py-2 text-body tabular-nums not-print:max-md:flex-wrap not-print:max-md:gap-y-0 last:border-b-0">
                  <span className="whitespace-nowrap text-st-ink-2">{dayName(day)}</span>
                  <span className="text-right not-print:max-md:grow">
                    <b className="font-semibold text-st-ink">{`${formatCount(count)}건`}</b>
                    {visits !== null && <span className="ml-2 text-small whitespace-nowrap text-st-muted">{`내원 ${formatCount(visits)}건`}</span>}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </DeepCard>
  )
}
