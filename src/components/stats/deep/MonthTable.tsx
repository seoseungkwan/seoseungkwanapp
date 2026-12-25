'use client'

import { useState } from 'react'
import { formatCount, truncatedOne } from '@/components/charts/format'
import { formatWon } from '@/components/revenue/money'
import { ds } from '@/components/ui/classes'
import { BASE_COLUMNS, extremeOf, MONEY_COLUMNS, monthsTsv, type ColumnUnit, type MonthRow } from '@/lib/revenue/deep/months'
import { copyText } from '../uismerge/useUisMerge'
import { DeepCard, monthText, NONE, NOTE, Seg, shortWon, signedRate, TABLE_WRAP, TH_NUM } from './parts'

// 한눈에 성적표(spec stats-deep REQ-20903): 최근 13달을 한 줄씩. 최고 · 최저는 끝난 달끼리만 견주고 색과 글자로 함께 알린다

const VIEWS = [
  { id: 'base', name: '기본' },
  { id: 'money', name: '돈 종류' },
] as const
const TAG = 'ml-1.5 inline-flex h-5 items-center rounded-full px-1.5 text-caption whitespace-nowrap'
const PARTIAL = `${TAG} border border-dashed border-warning bg-warning-soft font-semibold text-st-warn-ink`
const LACK = `${TAG} bg-st-h0 font-medium text-st-muted`
const HIGH = `${TAG} bg-accent-soft font-semibold text-accent-strong`
const LOW = `${TAG} bg-st-h0 font-semibold text-st-ink-2`

function textOf(value: number | null, unit: ColumnUnit): string {
  if (value === null) return NONE
  if (unit === '원') return shortWon(value)
  if (unit === 'avg') return truncatedOne(value)
  if (unit === '%') return `${truncatedOne(value)}%`
  if (unit === 'change') return `${truncatedOne(value) === '0.0' ? '' : value > 0 ? '▲ ' : '▼ '}${signedRate(value)}`
  return `${formatCount(value)}${unit}`
}
const toneOf = (value: number | null, unit: ColumnUnit) => (unit !== 'change' || value === null || truncatedOne(value) === '0.0' ? '' : value > 0 ? 'text-positive' : 'text-negative')

/** 숫자가 빠진 달이면 까닭 한 마디 */
function lackOf({ sum }: MonthRow, money: boolean): string | null {
  if (sum.holes > 0) return `빠진 날 ${sum.holes}일`
  return money && sum.revenue !== null && sum.noRevenue > 0 ? `매출 모르는 날 ${sum.noRevenue}일` : null
}

export function MonthTable({ rows, money, onToast }: { rows: readonly MonthRow[]; money: boolean; onToast: (text: string) => void }) {
  const [view, setView] = useState<(typeof VIEWS)[number]['id']>('base')
  // 매출을 하나도 모르면 매출 칸은 빈 칸뿐이라 보이지 않는다
  const columns = !money ? BASE_COLUMNS.filter(({ needs }) => needs === 'visits') : view === 'base' ? BASE_COLUMNS : MONEY_COLUMNS
  const marks = columns.map((column) => extremeOf(rows, column))
  const copy = async () => {
    try {
      await copyText(monthsTsv(rows, columns))
      onToast('성적표를 복사했어요. 엑셀에 붙여 넣으세요')
    } catch {
      onToast('복사하지 못했어요. 다시 눌러 주세요')
    }
  }
  return (
    <DeepCard
      title="한눈에 성적표"
      desc="최근 13달 · 최고와 최저는 끝난 달끼리 견줘요"
      action={
        <span className="flex items-center gap-2">
          {money && <Seg label="성적표 칸" items={VIEWS} value={view} onPick={setView} />}
          <button type="button" onClick={copy} className={ds.button.compact}>
            표 복사
          </button>
        </span>
      }
    >
      <div className={TABLE_WRAP}>
        <table className={ds.table.table}>
          <thead>
            <tr>
              <th scope="col" className={`${ds.table.th} sticky left-0 z-1`}>
                달
              </th>
              {columns.map(({ name }) => (
                <th key={name} scope="col" className={TH_NUM}>
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const lack = lackOf(row, money)
              return (
                <tr key={row.month} className={ds.table.row}>
                  <th scope="row" className={`${ds.table.td} sticky left-0 z-1 bg-surface text-left font-semibold`}>
                    {monthText(row.month)}
                    {row.partial && <span className={PARTIAL}>{`${Number(row.lastDay.slice(8))}일까지`}</span>}
                    {lack !== null && <span className={LACK}>{lack}</span>}
                  </th>
                  {columns.map((column, i) => {
                    const value = column.of(row)
                    const { high, low } = marks[i]!
                    return (
                      <td key={column.name} title={column.unit === '원' && value !== null ? formatWon(value) : undefined} className={ds.table.tdNum}>
                        <span className={toneOf(value, column.unit)}>{textOf(value, column.unit)}</span>
                        {high === row.month && <span className={HIGH}>최고</span>}
                        {low === row.month && <span className={LOW}>최저</span>}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className={`mt-3 ${NOTE}`}>신환 1명당 내원은 그 달 내원을 신환으로 나눈 수예요. 작년보다는 작년 같은 달(덜 끝난 달은 같은 날까지)과 견줘요.</p>
    </DeepCard>
  )
}
