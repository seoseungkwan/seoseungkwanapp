'use client'

import { useMemo, useState } from 'react'
import { formatCount } from '@/components/charts/format'
import type { TreatedView } from '@/lib/revenue/deep/treated/book'
import { gridTsv, measureText, treatedGrid, type TreatedMeasure } from '@/lib/revenue/deep/treated/grid'
import { lackName } from '@/lib/revenue/deep/who/book'
import { CopyTable } from '../CopyTable'
import { moreText, NumberTable } from '../daily/NumberTable'
import { DeepCard, NONE, NOTE, Seg } from '../parts'
import { shortMonth } from './text'

// 치료받은 분 성적표(spec stats-deep-people REQ-21407): 치료마다 한 줄, 새 달부터 13달. 볼 달 · 견줄 때와 상관없다

const MEASURES: readonly { id: TreatedMeasure; name: string }[] = [
  { id: 'people', name: '받은 분' },
  { id: 'per100', name: '환자 100명 가운데' },
  { id: 'fresh100', name: '신환 100명 가운데' },
  { id: 'each', name: '한 분당 건수' },
  { id: 'again', name: '두 번 이상 받은 %' },
]
const ABOUT: Readonly<Record<TreatedMeasure, string>> = {
  people: '그 달에 한 번이라도 받은 서로 다른 분이에요.',
  per100: '그 달에 온 환자 100명 가운데 몇 분이 받았는지예요. 환자가 많은 달과 적은 달을 고르게 견줄 수 있어요.',
  fresh100: '신환으로 온 그날 받은 분이 신환 100명 가운데 몇 분인지예요.',
  each: '그 달 처방 건수를 받은 분으로 나눴어요. 받은 분이 없는 달은 –예요.',
  again: '받은 분 가운데 그 달에 이틀 이상 받은 분의 비율이에요.',
}

export function TreatedGridCard({ view, onToast }: { view: TreatedView; onToast: (text: string) => void }) {
  const [measure, setMeasure] = useState<TreatedMeasure>('people')
  const grid = useMemo(() => treatedGrid(view, measure), [view, measure])
  const { months, head, rows, more } = grid
  const text = (value: number | null) => (value === null ? NONE : measure === 'people' ? formatCount(value) : measureText(value, measure))
  return (
    <DeepCard
      title="치료받은 분 성적표"
      desc="최근 13달 · 파란 숫자는 가장 높은 달"
      action={
        <span className="flex flex-wrap items-center justify-end gap-2">
          <Seg label="성적표 숫자" items={MEASURES} value={measure} onPick={setMeasure} />
          <CopyTable text={() => gridTsv(grid)} onToast={onToast} />
        </span>
      }
    >
      <NumberTable
        columns={months.map((month) => ({ key: month.month, name: shortMonth(month.month), notes: month.state === 'ok' ? [] : [{ text: lackName(month)!, warn: true }] }))}
        rows={[...(head === null ? [] : [{ ...head, base: true }]), ...rows].map(({ key, name, values, peaks, ...row }) => ({
          key,
          name,
          base: 'base' in row,
          cells: values.map((value, i) => ({ text: text(value), mark: peaks.includes(months[i]!.month) ? ('high' as const) : null })),
        }))}
      />
      <p className={`mt-3 ${NOTE}`}>{`${ABOUT[measure]}${moreText(more)}`}</p>
    </DeepCard>
  )
}
