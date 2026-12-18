'use client'

import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import type { PlanCounts } from '@/types/patients'
import { AVG_HEADS, AVG_SPANS, avgMonths, avgTitle, planAverage, rowText, WEEKDAY_NAMES, type AvgRow, type AvgSpan } from './planAverage'
import { Segment } from './PlanSegment'
import { SMALL_TEXT_BUTTON } from './ReservationTool'

// 안 오심 평균(spec fu-late REQ-15803). 지난달까지 꽉 찬 달의 날마다 수로 한 달 · 한 주 · 요일별 하루 평균을 낸다.
// 환자 값은 없다: 날마다의 수(PlanCounts.months, 원장님을 골랐으면 그 원장님 것)만 쓴다. 다 읽기 전에는 평균 대신 읽는 중 · 오류 글이다

const READING = '평균을 내려고 비트에서 지난 기록을 읽는 중이에요'
const FAILED = '이 기간을 다 읽지 못했어요.'
const NOTE = '꽉 찬 달만 셌어요. 한 주는 월요일부터 일요일까지 다 든 주, 요일은 오실 분이 있던 날만 나눴어요. 안 오신 분은 아직 오실 수 있어서 최근 달일수록 조금 줄 수 있어요.'
const TH_NUM = ds.table.th.replace('text-left', 'text-right')

function AvgTable({ name, rows }: { name: string; rows: readonly (readonly [string, AvgRow])[] }) {
  return (
    <div className={`${ds.table.wrap} max-w-220`}>
      <table aria-label={name} className={ds.table.table}>
        <thead>
          <tr>
            <td className={ds.table.th} />
            {AVG_HEADS.map((head) => (
              <th key={head} scope="col" className={TH_NUM}>
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, row]) => (
            <tr key={label} className={ds.table.row}>
              <th scope="row" className={`${ds.table.td} text-left font-medium`}>
                {label}
              </th>
              {rowText(row).map((text, i) => (
                <td key={AVG_HEADS[i]} className={`${ds.table.tdNum} ${i >= 3 ? 'font-semibold' : ''}`}>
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

export function MissAverage({
  months,
  today,
  span,
  onSpan,
  reading,
  error,
  retry,
}: {
  months: PlanCounts['months']
  today: string
  span: AvgSpan
  onSpan(span: AvgSpan): void
  reading: PlanCounts['reading']
  /** 평균 달(과 그 뒤 달)을 못 읽은 번호 */
  error: string | null
  retry(): void
}) {
  const list = avgMonths(today, span)
  const result = planAverage(months, list)
  return (
    <section className="mt-4 min-w-0">
      <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2">
        <h3 className="text-subtitle font-semibold text-ink">{avgTitle(list)}</h3>
        <Segment<AvgSpan> label="기간" options={AVG_SPANS} value={span} onPick={onSpan} />
      </div>
      {result === null && error !== null && (
        <p role="alert" className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-ink-2">
          <Icon name="stop" size={14} className="shrink-0 text-negative" />
          <span>{FAILED}</span>
          <span className="text-caption text-ink-2">오류 번호 {error}</span>
          <button type="button" className={SMALL_TEXT_BUTTON} onClick={retry}>
            다시 읽기
          </button>
        </p>
      )}
      {result === null && error === null && (
        <p role="status" className="mt-3 text-small font-semibold text-ink">
          {READING}
          {reading !== null && reading.total > 0 && <span className="text-accent-strong">{` ${Math.min(reading.done + 1, reading.total)}/${reading.total}`}</span>}
        </p>
      )}
      {result !== null && (
        <>
          <div className="mt-3">
            <AvgTable
              name="한 달 · 한 주 평균"
              rows={[['한 달 평균', result.month] as const, ...(result.week ? [['한 주 평균', result.week] as const] : [])]}
            />
          </div>
          <h4 className="mt-6 text-body font-semibold text-ink">요일별 하루 평균</h4>
          <div className="mt-2">
            <AvgTable name="요일별 하루 평균" rows={result.weekdays.map(({ weekday, row }) => [WEEKDAY_NAMES[weekday - 1]!, row] as const)} />
          </div>
          <p className="mt-3 max-w-220 text-small text-muted">{NOTE}</p>
        </>
      )}
    </section>
  )
}
