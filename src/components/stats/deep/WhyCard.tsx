'use client'

import { useState } from 'react'
import { truncatedOne } from '@/components/charts/format'
import { formatWon } from '@/components/revenue/money'
import { addMonths, monthOf, monthRange } from '@/lib/analytics/dates'
import { matchRange, monthPart, type DeepDay } from '@/lib/revenue/deep/days'
import { sumDeep } from '@/lib/revenue/deep/sum'
import { whyOf, type WhyPart } from '@/lib/revenue/deep/why'
import type { DateRange } from '@/types/dates'
import { DeepCard, monthText, NOTE, Seg, SELECT, signedWon } from './parts'

// 매출이 달라진 까닭(spec stats-deep REQ-20906): 네 몫을 가운데 0에서 좌우로 뻗는 막대로. 합이 실제 차이와 1원까지 같다

const AGAINST = [
  { id: 'year', name: '작년 같은 달', back: 12 },
  { id: 'month', name: '지난달', back: 1 },
] as const

const periodText = ({ from, to }: DateRange) => (to === monthRange(monthOf(from)).to ? monthText(monthOf(from)) : `${monthText(monthOf(from))} 1~${Number(to.slice(8))}일`)

function changeText({ id, from, to }: WhyPart): string {
  if (id === 'days') return `${from}일 → ${to}일`
  if (id === 'fee') return `${formatWon(Math.floor(from))} → ${formatWon(Math.floor(to))}`
  const unit = id === 'fresh' ? '명' : '건'
  return `하루 ${truncatedOne(from)}${unit} → ${truncatedOne(to)}${unit}`
}

function Part({ part, max }: { part: WhyPart; max: number }) {
  const width = `${max === 0 ? 0 : ((Math.abs(part.won) / max) * 100).toFixed(1)}%`
  return (
    <li className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)_minmax(0,8.5rem)] items-center gap-3 py-2">
      <span className="min-w-0">
        <span className="block text-body font-semibold text-st-ink">{part.name}</span>
        <span className="block text-small tabular-nums text-st-muted">{changeText(part)}</span>
      </span>
      <span aria-hidden="true" className="grid h-3 grid-cols-2">
        <span className="flex justify-end border-r border-st-line-2">{part.won < 0 && <span className="h-3 rounded-tag bg-negative" style={{ width }} />}</span>
        <span className="flex">{part.won > 0 && <span className="h-3 rounded-tag bg-positive" style={{ width }} />}</span>
      </span>
      <span className="text-right text-body font-semibold tabular-nums text-st-ink">{signedWon(part.won)}</span>
    </li>
  )
}

export function WhyCard({ days, end, gaps, months }: { days: readonly DeepDay[]; end: string; gaps: boolean; months: readonly string[] }) {
  const [picked, setPicked] = useState<string | null>(null)
  const [against, setAgainst] = useState<(typeof AGAINST)[number]['id']>('year')
  const month = picked !== null && months.includes(picked) ? picked : monthOf(end)
  const range = monthPart(month, end)
  const before = matchRange(month, addMonths(month, -AGAINST.find(({ id }) => id === against)!.back), end)
  const now = sumDeep(days, range, gaps)
  const view = whyOf(now, sumDeep(days, before, gaps))
  return (
    <DeepCard
      title="매출이 달라진 까닭"
      action={
        <span className="flex items-center gap-2">
          <select aria-label="달" value={month} onChange={(event) => setPicked(event.target.value)} className={SELECT}>
            {months.map((one) => (
              <option key={one} value={one}>
                {monthText(one)}
              </option>
            ))}
          </select>
          <Seg label="견줄 때" items={AGAINST} value={against} onPick={setAgainst} />
        </span>
      }
    >
      {'why' in view ? (
        <p className="text-body text-st-ink-2">{view.why}</p>
      ) : (
        <>
          <p className="text-body font-semibold break-keep text-st-ink">{`${periodText(range)} 매출 ${formatWon(now.revenue!)}, ${periodText(before)}보다 ${signedWon(view.total)}`}</p>
          <ul className="mt-2 list-none">
            {view.parts.map((part) => (
              <Part key={part.id} part={part} max={Math.max(...view.parts.map(({ won }) => Math.abs(won)))} />
            ))}
          </ul>
          <p className={`mt-2 ${NOTE}`}>{`네 가지를 더하면 ${signedWon(view.total)}, 실제 차이와 같아요`}</p>
        </>
      )}
    </DeepCard>
  )
}
