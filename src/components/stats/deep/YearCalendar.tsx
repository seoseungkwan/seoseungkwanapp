'use client'

import { useMemo, useState } from 'react'
import { calendarOf, type CalendarCell, type CalendarLevel } from '@/lib/revenue/deep/calendar'
import type { DeepDay, Measure } from '@/lib/revenue/deep/days'
import { dayText, weekdayText } from '@/lib/revenue/deep/talk'
import { dayLines, DeepCard, fullDay, MEASURES, measureText, NOTE } from './parts'

// 1년 달력(spec stats-deep REQ-20904): 한 칸이 하루(세로 월~일, 가로 53주). 색이 진할수록 많은 날. 마우스를 대면 그날 숫자가 오른쪽 위 글과 title로 나온다

const LEVEL: Readonly<Record<CalendarLevel, string>> = {
  0: 'border border-line-strong bg-st-h0',
  1: 'bg-st-h1',
  2: 'bg-st-h2',
  3: 'bg-st-h3',
  4: 'bg-st-h4',
  5: 'bg-st-h5',
}
const SQUARE = 'aspect-square rounded-tag'
const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일'] as const
const WEEK_GRID = 'grid grow auto-cols-fr grid-flow-col gap-0.5'

const classOf = ({ kind, level }: CalendarCell) =>
  kind === 'work' ? `${SQUARE} ${LEVEL[level]}` : kind === 'off' ? `${SQUARE} bg-st-h0` : kind === 'none' ? `${SQUARE} border border-dashed border-line-strong` : SQUARE

function linesOf({ day, kind, data }: CalendarCell): string[] {
  const head = `${fullDay(day)}(${weekdayText(day)})`
  if (kind === 'none') return [head, '저장된 숫자가 없는 날']
  return [head, ...(data === null ? ['쉰 날'] : dayLines(data))]
}

export function YearCalendar({ days, end, measure, gaps }: { days: readonly DeepDay[]; end: string; measure: Measure; gaps: boolean }) {
  const { weeks, steps } = useMemo(() => calendarOf(days, end, measure, gaps), [days, end, measure, gaps])
  const [over, setOver] = useState<CalendarCell | null>(null)
  const name = MEASURES.find(({ id }) => id === measure)!.name
  const hasNone = weeks.some(({ cells }) => cells.some(({ kind }) => kind === 'none'))
  return (
    <DeepCard title="1년 달력" desc={`하루 ${name} · 색이 밝을수록 많은 날`} action={<span className="text-small tabular-nums text-st-ink-2">{over === null ? '칸에 마우스를 대면 그날 숫자가 나와요' : linesOf(over).join(' · ')}</span>}>
      <div className="overflow-x-auto">
        <div className="min-w-[860px]" onMouseLeave={() => setOver(null)}>
          <div aria-hidden="true" className="flex gap-2 pb-1">
            <span className="w-4 shrink-0" />
            <div className={WEEK_GRID}>
              {weeks.map(({ start, cells }) => {
                const first = cells.find(({ day }) => day.endsWith('-01'))
                return (
                  <span key={start} className="h-4 w-0 text-caption whitespace-nowrap text-st-muted">
                    {first === undefined ? '' : `${Number(first.day.slice(5, 7))}월`}
                  </span>
                )
              })}
            </div>
          </div>
          <div className="flex gap-2">
            <div aria-hidden="true" className="grid w-4 shrink-0 grid-rows-7 gap-0.5 text-caption text-st-muted">
              {WEEKDAYS.map((weekday) => (
                <span key={weekday} className="flex items-center">
                  {weekday}
                </span>
              ))}
            </div>
            <div className={`${WEEK_GRID} grid-rows-7`}>
              {weeks.flatMap(({ cells }) =>
                cells.map((one) =>
                  one.kind === 'future' ? (
                    <span key={one.day} className={SQUARE} />
                  ) : (
                    <span key={one.day} title={linesOf(one).join('\n')} onMouseEnter={() => setOver(one)} className={classOf(one)} />
                  ),
                ),
              )}
            </div>
          </div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
        {steps.length > 0 && (
          <ul aria-label="색의 뜻" className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${NOTE}`}>
            {([1, 2, 3, 4, 5] as const).map((level) => (
              <li key={level} className="flex items-center gap-1.5 tabular-nums">
                <span aria-hidden="true" className={`size-3 rounded-tag ${LEVEL[level]}`} />
                {level === 1 ? `${measureText(steps[0]!, measure)} 아래` : `${measureText(steps[level - 2]!, measure)}부터`}
              </li>
            ))}
            <li className="flex items-center gap-1.5">
              <span aria-hidden="true" className="size-3 rounded-tag bg-st-h0" />쉰 날
            </li>
            {hasNone && (
              <li className="flex items-center gap-1.5">
                <span aria-hidden="true" className="size-3 rounded-tag border border-dashed border-line-strong" />
                저장된 숫자가 없는 날
              </li>
            )}
          </ul>
        )}
        <span className={`ml-auto ${NOTE}`}>{`${dayText(weeks[0]!.start)}부터 53주`}</span>
      </div>
    </DeepCard>
  )
}
