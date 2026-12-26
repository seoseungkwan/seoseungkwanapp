'use client'

import { useMemo, useState } from 'react'
import { formatCount, truncatedOne } from '@/components/charts/format'
import { formatWon } from '@/components/revenue/money'
import { ds } from '@/components/ui/classes'
import type { RxBook, RxUnit } from '@/lib/revenue/deep/rx/book'
import { cellOf, peakOf, rxTable, rxTsv, type RxMeasure, type RxRow, type RxTable as Table } from '@/lib/revenue/deep/rx/table'
import { copyText } from '../../uismerge/useUisMerge'
import { DeepCard, NONE, NOTE, Seg, TABLE_WRAP, TH_NUM } from '../parts'

// 처방 성적표(spec stats-deep-rx REQ-21104): 처방마다 한 줄, 새 달부터 13달. 최고 달은 굵은 파란 글자와 읽어 주는 글로 함께 알린다

const MEASURES: readonly { id: RxMeasure; name: string }[] = [
  { id: 'count', name: '건수' },
  { id: 'won', name: '금액' },
  { id: 'price', name: '한 건 값' },
  { id: 'per', name: '내원 100건당' },
]
const MAN = 10_000
const TAG = 'mt-0.5 block text-caption font-normal whitespace-nowrap'

/** 13달을 한 화면에 보이려고 짧게 쓴다: 금액은 만 원 아래를 버리고 원 단위는 마우스 글에 둔다 */
function textOf(value: number | null, measure: RxMeasure): string {
  if (value === null) return NONE
  if (measure === 'per') return truncatedOne(value)
  return measure === 'won' && value >= MAN ? `${formatCount(value / MAN)}만` : formatCount(value)
}
const isWon = (measure: RxMeasure) => measure === 'won' || measure === 'price'

function Line({ table, row, measure, strong = false }: { table: Table; row: RxRow; measure: RxMeasure; strong?: boolean }) {
  const best = peakOf(table, row, measure)
  return (
    <tr className={ds.table.row}>
      <th scope="row" className={`${ds.table.td} sticky left-0 z-1 bg-surface text-left font-semibold`}>
        <span title={row.name} className="block max-w-60 truncate">
          {row.name}
        </span>
      </th>
      {table.months.map(({ month }, i) => {
        const value = cellOf(table, row, i, measure)
        return (
          <td key={month} title={value !== null && isWon(measure) ? formatWon(value) : undefined} className={`${ds.table.tdNum} ${strong ? 'font-semibold' : ''}`}>
            {month === best ? (
              <span className="relative font-semibold text-accent-strong">
                {textOf(value, measure)}
                <span className="sr-only">최고</span>
              </span>
            ) : (
              textOf(value, measure)
            )}
          </td>
        )
      })}
    </tr>
  )
}

export function RxTable({ book, unit, onToast }: { book: RxBook; unit: RxUnit; onToast: (text: string) => void }) {
  const [measure, setMeasure] = useState<RxMeasure>('won')
  const table = useMemo(() => rxTable(book, unit), [book, unit])
  const what = unit.by === 'group' ? '묶음' : '처방'
  const copy = async () => {
    try {
      await copyText(rxTsv(table, measure))
      onToast('처방 성적표를 복사했어요. 엑셀에 붙여 넣으세요')
    } catch {
      onToast('복사하지 못했어요. 다시 눌러 주세요')
    }
  }
  return (
    <DeepCard
      title="처방 성적표"
      desc="최근 13달 · 파란 숫자는 끝난 달 가운데 가장 많은 달"
      action={
        <span className="flex flex-wrap items-center justify-end gap-2">
          <Seg label="성적표 숫자" items={MEASURES} value={measure} onPick={setMeasure} />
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
                {what}
              </th>
              {table.months.map(({ month, range, partial, lack }) => (
                <th key={month} scope="col" className={`${TH_NUM} py-1.5`}>
                  {`${month.slice(2, 4)}년 ${Number(month.slice(5))}월`}
                  {partial && <span className={`${TAG} text-st-warn-ink`}>{`${Number(range.to.slice(8))}일까지`}</span>}
                  {lack > 0 && <span className={`${TAG} text-st-muted`}>{`모르는 날 ${lack}일`}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <Line key={row.key} table={table} row={row} measure={measure} />
            ))}
            {table.rest !== null && <Line table={table} row={table.rest} measure={measure} />}
            <Line table={table} row={table.all} measure={measure} strong />
          </tbody>
        </table>
      </div>
      <p className={`mt-3 ${NOTE}`}>
        금액은 만 원 아래를 버려서 보여요(마우스를 대면 원 단위). 한 건 값은 금액을 건수로 나눈 값이에요. [표 복사]는 {what} 모두를 원 단위로 복사해요.
        {table.blind > 0 && ` 금액을 모르는 줄이 든 처방 ${table.blind}가지는 그 달 금액에서 뺐어요.`}
      </p>
    </DeepCard>
  )
}
