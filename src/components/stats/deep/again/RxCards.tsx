'use client'

import { useMemo, useState } from 'react'
import { formatCount } from '@/components/charts/format'
import { canCompare, canCompareRx, rxLackOf, type AgainBook, type AgainPair } from '@/lib/revenue/deep/again/book'
import { againGrid, gridTsv, measureText, rxTsv, rxView, type AgainItem, type AgainMeasure } from '@/lib/revenue/deep/again/rx'
import { AGAINST_NAMES } from '@/lib/revenue/deep/treated/book'
import type { AgainWindow } from '@/types/payload'
import { CopyTable } from '../CopyTable'
import { moreText, NumberTable, type NumberColumn } from '../daily/NumberTable'
import { DeepCard, monthText, NONE, NOTE, Seg } from '../parts'
import { shortMonth } from '../treated/text'
import { gapCell, peopleCell, rateCell, timesCell } from './text'

// 처방 재방문 칸 둘(spec stats-deep-again): 처방을 시작한 분이 또 받았나(REQ-21506) · 또 받은 비율 성적표(REQ-21507)

type Shared = { items: readonly AgainItem[]; /** 묶음에 든 처방만 보는 중인가 */ grouped: boolean; onToast: (text: string) => void }

const Nobody = ({ grouped }: { grouped: boolean }) => <p className="text-body text-st-ink-2">{grouped ? '묶음에 든 처방을 시작한 분이 없어요. [모든 처방]을 눌러 보세요' : '시작한 분이 있는 처방이 없어요'}</p>

export function RxCard({ items, pair, grouped, onToast }: Shared & { pair: AgainPair }) {
  const view = useMemo(() => rxView(items, pair), [items, pair])
  const { rows, more } = view
  const { win } = pair
  const both = (name: string): NumberColumn[] => [pair.month.month, pair.otherMonth].map((month) => ({ key: `${name}-${month}`, name, notes: [{ text: shortMonth(month) }] }))
  const mixed = [...rows, ...more].some(({ now, ago }) => now.starts === null || (ago.starts === null && canCompareRx(pair)))
  const title = '처방을 시작한 분이 또 받았나'
  if (!pair.month.led)
    return (
      <DeepCard title={title}>
        <p className="text-body text-st-ink-2">{`${monthText(pair.month.month)}은 앞 달 숫자 없이 저장돼서 처방을 시작한 분을 셀 수 없어요. 통계에서 앞 달부터 다시 불러오면 보여요.`}</p>
      </DeepCard>
    )
  return (
    <DeepCard title={title} desc={`시작한 뒤 ${win}일 안에 같은 처방을 또 받은 분`} action={rows.length > 0 && <CopyTable text={() => rxTsv(view, pair)} onToast={onToast} />}>
      {rows.length === 0 ? (
        <Nobody grouped={grouped} />
      ) : (
        <NumberTable
          first="처방"
          columns={[...both('시작한 분'), ...both('또 받은 분'), ...both('또 받은 %'), { key: 'gap', name: '차이' }, ...both('한 분이 더 받은 횟수')]}
          rows={rows.map(({ key, name, now, ago, gap }) => ({
            key,
            name,
            cells: [peopleCell(now.starts), peopleCell(ago.starts), peopleCell(now.back), peopleCell(ago.back), rateCell(now.rate), rateCell(ago.rate), gapCell(gap), timesCell(now.each), timesCell(ago.each)],
          }))}
        />
      )}
      <p className={`mt-3 ${NOTE}`}>
        {`시작한 분은 앞 30일 동안 그 처방을 안 받다가 그 달에 받은 분이에요(신환 · 재진 모두). 다른 처방 코드로 바꿔 받으면 또 받은 것으로 세지 않아요.${mixed ? ' 처방 코드가 대문자 · 소문자로 섞여 저장된 처방은 이어서 셀 수 없어 –로 보여요.' : ''}${canCompare(pair) && !canCompareRx(pair) ? ` ${AGAINST_NAMES[pair.against]}(${monthText(pair.otherMonth)})은 앞 달 숫자 없이 저장돼서 견주지 않아요.` : ''}${moreText(more)}`}
      </p>
    </DeepCard>
  )
}

const MEASURES: readonly { id: AgainMeasure; name: string }[] = [
  { id: 'rate', name: '또 받은 %' },
  { id: 'starts', name: '시작한 분' },
  { id: 'each', name: '더 받은 횟수' },
]
const about = (measure: AgainMeasure, win: AgainWindow) => {
  if (measure === 'starts') return '앞 30일 동안 그 처방을 안 받다가 그 달에 받은 분이에요.'
  return measure === 'rate' ? `그 달에 시작한 분 가운데 ${win}일 안에 같은 처방을 또 받은 분의 비율이에요.` : `그 달에 시작한 분이 ${win}일 안에 같은 처방을 평균 몇 번 더 받았는지예요.`
}

export function AgainGridCard({ book, items, win, grouped, onToast }: Shared & { book: AgainBook; win: AgainWindow }) {
  const [measure, setMeasure] = useState<AgainMeasure>('rate')
  const grid = useMemo(() => againGrid(book, items, measure, win), [book, items, measure, win])
  const { months, rows, more } = grid
  const text = (value: number | null) => (value === null ? NONE : measure === 'starts' ? formatCount(value) : measureText(value, measure))
  return (
    <DeepCard
      title="또 받은 비율 성적표"
      desc="최근 13달 · 파란 숫자는 가장 높은 달"
      action={
        <span className="flex flex-wrap items-center justify-end gap-2">
          <Seg label="성적표 숫자" items={MEASURES} value={measure} onPick={setMeasure} />
          {rows.length > 0 && <CopyTable text={() => gridTsv(grid)} onToast={onToast} />}
        </span>
      }
    >
      {months.every((month) => rxLackOf(month, win) !== null) ? (
        <p className="text-body text-st-ink-2">아직 처방을 시작한 분을 셀 수 있는 달이 없어요</p>
      ) : rows.length === 0 ? (
        <Nobody grouped={grouped} />
      ) : (
        <NumberTable
          first="처방"
          columns={months.map((month) => ({ key: month.month, name: shortMonth(month.month), notes: rxLackOf(month, win) === null ? [] : [{ text: rxLackOf(month, win)!, warn: true }] }))}
          rows={rows.map(({ key, name, values, peaks }) => ({ key, name, cells: values.map((value, i) => ({ text: text(value), mark: peaks.includes(i) ? ('high' as const) : null })) }))}
        />
      )}
      <p className={`mt-3 ${NOTE}`}>{`${about(measure, win)}${moreText(more)}`}</p>
    </DeepCard>
  )
}
