'use client'

import { useMemo } from 'react'
import { formatCount, truncatedOne } from '@/components/charts/format'
import { formatWon } from '@/components/revenue/money'
import { rankOf, type RankedDay } from '@/lib/revenue/deep/calendar'
import { yearOf, type DeepDay, type Measure } from '@/lib/revenue/deep/days'
import { crowdOf, thirdsOf } from '@/lib/revenue/deep/groups'
import { feeOf, nonPayRate, perDay } from '@/lib/revenue/deep/sum'
import { cell, dayLines, dayName, DeepCard, MEASURES, measureText, NOTE, RowsTable, wonCell } from './parts'

// 가장 많았던 날 · 적었던 날(REQ-20904) · 월초와 월말 · 붐비는 날과 한산한 날(REQ-20907, spec stats-deep). 모두 끝 날까지 최근 1년

function Ranked({ name, list, measure }: { name: string; list: readonly RankedDay[]; measure: Measure }) {
  return (
    <div className="min-w-0">
      <h3 className="text-st-15 leading-6 font-semibold text-st-ink">{name}</h3>
      <ol className="mt-1 list-none">
        {list.map(({ day, value }) => (
          <li key={day.day} title={dayLines(day).join('\n')} className="flex items-baseline justify-between gap-3 border-b border-st-line py-2 text-body last:border-b-0">
            <span className="text-st-ink-2">{dayName(day.day)}</span>
            <span className="font-semibold tabular-nums text-st-ink">{measureText(value, measure)}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

export function RankCard({ days, end, measure }: { days: readonly DeepDay[]; end: string; measure: Measure }) {
  const { top, bottom } = useMemo(() => rankOf(days, yearOf(end), measure, 5), [days, end, measure])
  return (
    <DeepCard title="가장 많았던 날 · 적었던 날" desc={`최근 1년 · 하루 ${MEASURES.find(({ id }) => id === measure)!.name}`}>
      <div className="grid grid-cols-2 gap-8">
        <Ranked name="많았던 날" list={top} measure={measure} />
        <Ranked name="적었던 날" list={bottom} measure={measure} />
      </div>
      <p className={`mt-2 ${NOTE}`}>쉰 날은 빼고 진료한 날만 견줘요. 적었던 날에는 반나절만 진료한 날도 들어 있어요.</p>
    </DeepCard>
  )
}

type GroupProps = { days: readonly DeepDay[]; end: string; money: boolean }

export function ThirdsCard({ days, end, money }: GroupProps) {
  const rows = useMemo(() => thirdsOf(days, yearOf(end)), [days, end])
  return (
    <DeepCard title="월초 · 중순 · 월말" desc="최근 1년 진료한 날">
      <RowsTable
        head={['때', '진료한 날', '하루 평균 내원', '하루 평균 신환', ...(money ? ['하루 평균 매출', '한 번 평균 진료비'] : [])]}
        rows={rows.map(({ name, text, sum }) => ({
          key: name,
          name: (
            <>
              {name} <span className="font-normal text-st-muted">{text}</span>
            </>
          ),
          cells: [
            { text: `${formatCount(sum.workDays)}일` },
            cell(perDay(sum, 'visits'), (n) => `${truncatedOne(n)}건`),
            cell(perDay(sum, 'fresh'), (n) => `${truncatedOne(n)}명`),
            ...(money ? [wonCell(perDay(sum, 'revenue')), cell(feeOf(sum), formatWon)] : []),
          ],
        }))}
      />
    </DeepCard>
  )
}

export function CrowdCard({ days, end, money }: GroupProps) {
  const rows = useMemo(() => crowdOf(days, yearOf(end)), [days, end])
  return (
    <DeepCard title="붐비는 날과 한산한 날" desc="최근 1년 진료한 날을 내원 수로 네 묶음">
      <RowsTable
        head={['묶음', '하루 내원', '날 수', '하루 평균 신환', ...(money ? ['하루 평균 매출', '한 번 평균 진료비', '비급여 비율'] : [])]}
        rows={rows.map(({ name, min, max, sum }) => ({
          key: name,
          name,
          cells: [
            { text: min === max ? `${formatCount(min)}건` : `${formatCount(min)}~${formatCount(max)}건` },
            { text: `${formatCount(sum.workDays)}일` },
            cell(perDay(sum, 'fresh'), (n) => `${truncatedOne(n)}명`),
            ...(money ? [wonCell(perDay(sum, 'revenue')), cell(feeOf(sum), formatWon), cell(nonPayRate(sum), (n) => `${truncatedOne(n)}%`)] : []),
          ],
        }))}
      />
      {money && <p className={`mt-3 ${NOTE}`}>환자가 몰리는 날에 한 번 평균 진료비나 비급여 비율이 어떻게 달라지는지 볼 수 있어요.</p>}
    </DeepCard>
  )
}
