'use client'

import { useMemo, useState } from 'react'
import { formatCount, truncatedOne } from '@/components/charts/format'
import type { DailyView } from '@/lib/revenue/deep/daily/book'
import { dailyGrid, gridTsv, type GridMeasure } from '@/lib/revenue/deep/daily/grid'
import { CopyTable } from '../CopyTable'
import { DeepCard, NONE, NOTE, Seg } from '../parts'
import { moreText, NumberTable } from './NumberTable'

// 하루 치료량 성적표(spec stats-deep-daily REQ-21306): 치료마다 한 줄, 새 달부터 13달. 볼 기간과 상관없다

const MEASURES: readonly { id: GridMeasure; name: string }[] = [
  { id: 'avg', name: '하루 평균' },
  { id: 'best', name: '가장 많은 날' },
  { id: 'zero', name: '한 건도 없던 날' },
]
const ABOUT: Readonly<Record<GridMeasure, string>> = {
  avg: '그 달에 진료한 날 수로 나눠서, 쉬는 날이 많은 달도 고르게 견줄 수 있어요.',
  best: '그 달에 가장 많이 한 날의 건수예요.',
  zero: '진료했는데 그 치료가 한 건도 없던 날 수예요.',
}

export function DailyGridCard({ view, onToast }: { view: DailyView; onToast: (text: string) => void }) {
  const [measure, setMeasure] = useState<GridMeasure>('avg')
  const grid = useMemo(() => dailyGrid(view, measure), [view, measure])
  const { months, head, rows, more } = grid
  const text = (value: number | null) => (value === null ? NONE : measure === 'avg' ? truncatedOne(value) : formatCount(value))
  return (
    <DeepCard
      title="하루 치료량 성적표"
      desc={measure === 'zero' ? '최근 13달' : '최근 13달 · 파란 숫자는 끝난 달 가운데 가장 높은 달'}
      action={
        <span className="flex flex-wrap items-center justify-end gap-2">
          <Seg label="성적표 숫자" items={MEASURES} value={measure} onPick={setMeasure} />
          <CopyTable text={() => gridTsv(grid)} onToast={onToast} />
        </span>
      }
    >
      <NumberTable
        columns={months.map(({ month, partial, until, lack }) => ({
          key: month,
          name: `${month.slice(2, 4)}년 ${Number(month.slice(5))}월`,
          notes: [...(partial ? [{ text: `${until}일까지`, warn: true }] : []), ...(lack > 0 ? [{ text: `모르는 날 ${lack}일` }] : [])],
        }))}
        rows={[...(head === null ? [] : [{ ...head, base: true }]), ...rows].map(({ values, peak, ...row }) => ({
          ...row,
          cells: values.map((value, i) => ({ text: text(value), mark: months[i]!.month === peak ? 'high' : null })),
        }))}
      />
      <p className={`mt-3 ${NOTE}`}>{`${ABOUT[measure]}${moreText(more)}`}</p>
    </DeepCard>
  )
}
