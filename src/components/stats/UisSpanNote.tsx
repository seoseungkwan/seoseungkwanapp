'use client'

import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { monthDay } from '@/lib/erp/uisRuns'
import type { UisSavedSpan } from '@/lib/storage/uisSpans'
import type { DateRange } from '@/types/dates'

// 올리지 않은 기간을 골랐을 때(spec uis-helper AC-18113.2): 0으로 보이지 않게 알리고, 볼 수 있는 기간을 단추로 준다

const SHOWN = 8

function dayText(day: string, today: string): string {
  return day.slice(0, 4) === today.slice(0, 4) ? monthDay(day) : `${day.slice(0, 4)}년 ${monthDay(day)}`
}
/** '10월 1일 ~ 10월 20일' · 하루면 하나만 */
export function spanName({ from, to }: DateRange, today: string): string {
  return from === to ? dayText(from, today) : `${dayText(from, today)} ~ ${dayText(to, today)}`
}

type Props = {
  spans: readonly UisSavedSpan[]
  today: string
  /** 이 PC에서 바로 불러올 수 있음 */
  canPull: boolean
  onPick(span: DateRange): void
}

export function UisSpanNote({ spans, today, canPull, onPick }: Props) {
  return (
    <section aria-label="안 불러온 기간" className={`${ds.panel} mt-4 grid gap-2 px-5.5 py-4`}>
      <p className="flex items-center gap-2 text-body font-semibold text-ink">
        <Icon name="stop" className="shrink-0 text-warning" />
        이 기간은 아직 안 불러왔어요
      </p>
      <p className="text-body text-ink-2">
        {canPull ? '[자료 불러오기]를 누르면 이 기간 숫자가 채워져요.' : '의사랑 PC에서 이 기간을 불러오면 여기서도 보여요.'}
        {spans.length > 0 && ' 지금 볼 수 있는 기간은 아래와 같아요.'}
      </p>
      {spans.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {spans.slice(0, SHOWN).map(({ span }) => (
            <button key={`${span.from}~${span.to}`} type="button" className={ds.button.secondarySmall} onClick={() => onPick(span)}>
              {spanName(span, today)}
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
