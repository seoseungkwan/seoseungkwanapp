'use client'

import type { ReactNode } from 'react'
import { formatCount, truncatedOne } from '@/components/charts/format'
import { formatManWon, formatWon } from '@/components/revenue/money'
import { ds } from '@/components/ui/classes'
import { monthOf, monthRange } from '@/lib/analytics/dates'
import type { DeepDay, Measure } from '@/lib/revenue/deep/days'
import { dayText, weekdayText } from '@/lib/revenue/deep/talk'
import type { DateRange } from '@/types/dates'
import { StatsCard } from '../sections/parts'

// 깊이 보기 칸이 함께 쓰는 글 · 나눔 단추 · 표(spec stats-deep). 보이는 숫자는 버린다(반올림 없음), 큰 금액은 만 원 아래를 버리고 title에 원 단위 그대로 둔다

export const NONE = '–'
const MINUS = '−'
const BIG_WON = 1_000_000

export const NOTE = 'text-small text-st-muted'
export const SELECT =
  'h-8.75 cursor-pointer rounded-input border border-line-strong bg-field px-2.5 text-small font-medium text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40'
/** 표를 카드 안쪽 여백 밖까지 넓혀 끝 칸 24px과 맞춘다 */
export const TABLE_WRAP = `${ds.table.wrap} -mx-6 max-md:-mx-4`

export const TH_NUM = ds.table.th.replace('text-left', 'text-right')

/** 칸에 보이는 금액: 100만 원부터는 만 원 아래를 버린다 */
export const shortWon = (n: number) => (Math.abs(n) >= BIG_WON ? formatManWon(n) : formatWon(n))
/** 부호를 붙인 원 단위 금액 */
export const signedWon = (n: number) => `${n > 0 ? '+' : ''}${formatWon(n)}`
/** 부호를 붙인 %(소수 첫째 자리 버림) */
export function signedRate(rate: number): string {
  const text = truncatedOne(rate)
  return `${text === '0.0' ? '' : rate > 0 ? '+' : MINUS}${text}%`
}
export const monthText = (month: string) => `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월`
export const fullDay = (day: string) => `${day.slice(0, 4)}년 ${dayText(day)}`
/** 한 달 통째면 '2026년 11월', 덜 끝났으면 '2026년 12월 1~24일' */
export const periodText = ({ from, to }: DateRange) => (to === monthRange(monthOf(from)).to ? monthText(monthOf(from)) : `${monthText(monthOf(from))} 1~${Number(to.slice(8))}일`)
export const dayName = (day: string) => `${dayText(day)}(${weekdayText(day)})`

export const MEASURES: readonly { id: Measure; name: string }[] = [
  { id: 'visits', name: '내원' },
  { id: 'fresh', name: '신환' },
  { id: 'revenue', name: '매출' },
  { id: 'fee', name: '한 번 평균 진료비' },
]
/** 그 숫자의 이름 앞에 붙는 말: 한 번 평균 진료비는 하루 평균이 아니다 */
export const levelName = (measure: Measure) => (measure === 'fee' ? '한 번 평균 진료비' : '하루 평균')
const unitOf = (measure: Measure) => (measure === 'fresh' ? '명' : '건')
/** 하루 값 · 합 */
export const measureText = (value: number, measure: Measure) => (measure === 'visits' || measure === 'fresh' ? `${formatCount(value)}${unitOf(measure)}` : shortWon(value))
/** 하루 평균(건 · 명은 소수 첫째 자리까지) */
export const levelText = (value: number, measure: Measure) => (measure === 'visits' || measure === 'fresh' ? `${truncatedOne(value)}${unitOf(measure)}` : shortWon(Math.floor(value)))

/** 하루 한 줄 글(달력 마우스 글) */
export function dayLines({ work, visits, fresh, revenue }: DeepDay): string[] {
  if (!work) return ['쉰 날']
  const count = (value: number | null, unit: string) => (value === null ? '모름' : `${formatCount(value)}${unit}`)
  return [`내원 ${count(visits, '건')} · 신환 ${count(fresh, '명')}`, `매출 ${revenue === null ? '모름' : formatWon(revenue)}`]
}

/** 깊이 보기 칸 하나(통계 큰 카드 모양 그대로, 안은 한 덩어리) */
export function DeepCard({ title, desc, action, children }: { title: string; desc?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <StatsCard title={title} desc={desc} action={action}>
      <div>{children}</div>
    </StatsCard>
  )
}

export function Seg<T extends string>({ label, items, value, onPick }: { label: string; items: readonly { id: T; name: string }[]; value: T; onPick: (id: T) => void }) {
  return (
    <div role="group" aria-label={label} className={ds.seg.track}>
      {items.map(({ id, name }) => (
        <button key={id} type="button" aria-pressed={id === value} onClick={() => onPick(id)} className={`${ds.seg.item} ${id === value ? ds.seg.on : ds.seg.off}`}>
          {name}
        </button>
      ))}
    </div>
  )
}

export type Cell = { text: string; title?: string }
export const cell = (value: number | null, text: (n: number) => string, title?: (n: number) => string): Cell => (value === null ? { text: NONE } : { text: text(value), title: title?.(value) })
export const wonCell = (value: number | null): Cell => cell(value === null ? null : Math.floor(value), shortWon, formatWon)

/** 첫 칸이 줄 이름인 표 */
export function RowsTable({ head, rows, wrap = TABLE_WRAP }: { head: readonly string[]; rows: readonly { key: string; name: ReactNode; cells: readonly Cell[] }[]; wrap?: string }) {
  return (
    <div className={wrap}>
      <table className={ds.table.table}>
        <thead>
          <tr>
            {head.map((name, i) => (
              <th key={name} scope="col" className={i === 0 ? ds.table.th : TH_NUM}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className={ds.table.row}>
              <th scope="row" className={`${ds.table.td} text-left font-semibold`}>
                {row.name}
              </th>
              {row.cells.map(({ text, title }, i) => (
                <td key={head[i + 1]} title={title} className={ds.table.tdNum}>
                  {text}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
