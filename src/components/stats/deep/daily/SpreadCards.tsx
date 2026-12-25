'use client'

import { useMemo, useState } from 'react'
import { formatCount, truncatedOne } from '@/components/charts/format'
import { crowdRange, crowdTsv, crowdView, weekdayTsv, weekdayView, type WeekdayMeasure } from '@/lib/revenue/deep/daily/spread'
import { CopyTable } from '../CopyTable'
import { DeepCard, NONE, NOTE, Seg } from '../parts'
import type { DailyCardProps } from './AverageCard'
import { moreText, NumberTable } from './NumberTable'

// 요일마다 하루 평균(REQ-21304) · 환자가 몰리는 날에도 느나(REQ-21305, spec stats-deep-daily)

const MEASURES: readonly { id: WeekdayMeasure; name: string }[] = [
  { id: 'avg', name: '하루 평균' },
  { id: 'per', name: '내원 100건당' },
]

export function WeekdayCard({ view, period, onToast }: DailyCardProps) {
  const [measure, setMeasure] = useState<WeekdayMeasure>('avg')
  const grid = useMemo(() => weekdayView(view, period, measure), [view, period, measure])
  const { columns, head, rows, more } = grid
  return (
    <DeepCard
      title="요일마다 하루 평균"
      desc="파란 숫자는 가장 많은 요일, 노란 숫자는 가장 적은 요일"
      action={
        <span className="flex items-center gap-2">
          <Seg label="요일 숫자" items={MEASURES} value={measure} onPick={setMeasure} />
          <CopyTable text={() => weekdayTsv(grid)} onToast={onToast} />
        </span>
      }
    >
      <NumberTable
        columns={columns.map(({ name, days }) => ({ key: name, name, notes: [{ text: `${days}일` }] }))}
        rows={[...(head === null ? [] : [{ ...head, base: true }]), ...rows].map(({ values, high, low, ...row }) => ({
          ...row,
          cells: values.map((value, i) => ({ text: value === null ? NONE : truncatedOne(value), mark: high.includes(i) ? 'high' : low.includes(i) ? 'low' : null })),
        }))}
      />
      <p className={`mt-3 ${NOTE}`}>
        {measure === 'avg'
          ? '그 요일에 진료한 날 수로 나눴어요. 토요일처럼 반나절만 진료하는 요일은 [내원 100건당]으로 보면 환자 수에 견준 값이 나와요.'
          : '그 요일에 온 내원 100건 가운데 그 치료를 몇 건 했는지예요. 환자가 적은 요일도 고르게 견줄 수 있어요.'}
        {moreText(more)}
      </p>
    </DeepCard>
  )
}

const TITLE = '환자가 몰리는 날에도 느나'

export function CrowdCard({ view, period, onToast }: DailyCardProps) {
  const crowd = useMemo(() => crowdView(view, period), [view, period])
  if (crowd === null)
    return (
      <DeepCard title={TITLE}>
        <p className="text-body text-st-ink-2">진료한 날이 더 모이면 보여요</p>
      </DeepCard>
    )
  const { groups, head, rows, more } = crowd
  return (
    <DeepCard title={TITLE} desc="진료한 날을 내원 수로 네 묶음 · 하루 평균 건수" action={<CopyTable text={() => crowdTsv(crowd)} onToast={onToast} />}>
      <NumberTable
        columns={[...groups.map((group) => ({ key: group.name, name: group.name, notes: [{ text: `내원 ${crowdRange(group)} · ${formatCount(group.days)}일` }] })), { key: 'times', name: '붐비는 날은 한산한 날의' }]}
        rows={[head, ...rows].map(({ key, name, values, times }, i) => ({
          key,
          name,
          base: i === 0,
          cells: [...values.map((value) => ({ text: truncatedOne(value) })), { text: <b className="font-semibold">{times === null ? NONE : `${truncatedOne(times)}배`}</b> }],
        }))}
      />
      <p className={`mt-3 ${NOTE}`}>{`맨 위 내원보다 배수가 작으면, 환자가 몰리는 날에 그 치료는 환자만큼 늘지 않는 거예요. 한산한 날에는 반나절만 진료한 날도 들어 있어요.${moreText(more)}`}</p>
    </DeepCard>
  )
}
