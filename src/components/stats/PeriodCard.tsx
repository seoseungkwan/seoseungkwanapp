'use client'

import { useId, type DragEvent, type ReactNode } from 'react'
import { monthRange } from '@/lib/analytics/dates'
import type { StatsChoice } from './periodPick'
import { PERIOD_BUTTON, PERIOD_GROUP, PERIOD_OFF, PERIOD_ON, PeriodPicker } from './PeriodPicker'
import { dayNumber, monthNumber } from './sections/parts'
import { PERIOD_NAME, type CompareRange, type StatsPeriod, type StatsRange } from './view'

// 기간 카드 (stats-tabs REQ-9105 AC-9105.1·9105.2·9105.9, design.md §5 'PeriodCard.tsx', 시안 docs/mockups/stats-tabs notes.md §4).
// 흰 카드 하나: 첫 줄 = 작은 글 '보는 기간' · 빠른 단추 넷 | 기간 골라 보기(이름 없이), 둘째 줄 = 왼쪽 기간 글·비교 글 · 오른쪽 불러오기 칸(load),
// 셋째 줄(가는 선 아래) = 안내 줄(hints). load·hints는 화면이 넣는다(보는 중·의사랑은 없음). 카드 어디에 파일을 놓아도 onFiles가 받는다(지금 불러오기 상자 전체가 받듯).
// 빠른 단추·기간 글·비교 글은 지금 통계 화면의 것을 옮겼다(글 그대로). PC 화면만 만든다(폰 전용 모양 없음)

const PERIODS: StatsPeriod[] = ['7d', '30d', '90d', '12m']
const UNIT_NAME = { day: '일별', week: '주별', month: '월별' } as const

// 카드: 통계 카드와 같은 흰 바탕·모서리·그림자(시안 .pbox 16px 24px)
const CARD = 'mt-4 rounded-st bg-surface px-6 py-4 shadow-st-card'
const ROW2 = 'mt-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-3'
const HINT_ROW = 'mt-3 border-t border-st-line pt-3'

// 기간 글 뒤. 빠른 단추는 지금 글(' (어제까지)'·' (11월은 13일까지)'), 고른 기간은 ' · 일별'이고 끝나지 않은 달·해는 ' (어제까지)'(오늘 끝이면 ' (오늘까지)') (AC-1703.4)
function rangeSuffix(range: StatsRange, choice: StatsChoice, todayDone: boolean): string {
  const today = range.load.to
  if (typeof choice === 'string') return range.grain === 'month' ? ` (${monthNumber(today)}월은 ${dayNumber(today)}일까지)` : ' (어제까지)'
  const unit = UNIT_NAME[choice.kind === 'year' ? 'month' : choice.unit]
  const end = choice.kind === 'month' ? monthRange(choice.month).to : choice.kind === 'year' ? `${choice.year}-12-31` : range.current.to
  return range.current.to === end ? ` · ${unit}` : ` · ${unit} (${todayDone ? '오늘까지' : '어제까지'})`
}

// 비교 글. 빠른 단추·해는 하나, 달·직접 날짜는 바로 전 · 작년 같은 기간 둘이다
const compareText = (range: StatsRange) =>
  [range.previous, ...(range.lastYear === null ? [] : [range.lastYear])].map((span: CompareRange) => `${span.label} (${span.why})`).join(' · ')

function RangeText({ range, choice, todayDone }: { range: StatsRange; choice: StatsChoice; todayDone: boolean }) {
  return (
    <div className="min-w-0 text-small text-muted">
      <p>
        <span className="font-semibold text-ink">{range.label}</span>
        {rangeSuffix(range, choice, todayDone)}
      </p>
      <p>비교: {compareText(range)}</p>
    </div>
  )
}

type Props = {
  choice: StatsChoice
  onChoose(choice: StatsChoice): void
  range: StatsRange
  lastDay: string
  todayDone: boolean
  load?: ReactNode // 둘째 줄 오른쪽(LoadControls). 없으면 없음(보는 중·의사랑)
  hints?: ReactNode // 셋째 줄(LoadHints). 없으면(undefined·null·false) 가는 선도 없음
  onFiles?(files: File[]): void // 카드 전체 끌어다 놓기. 없으면 받지 않음. 일이 있는 동안 막는 것은 화면의 일 하나 규칙(runJob)이 맡는다
}

export function PeriodCard({ choice, onChoose, range, lastDay, todayDone, load, hints, onFiles }: Props) {
  const captionId = useId()

  // 카드 어디에 놓아도 브라우저가 파일을 열지 않게 막고, 파일이 있으면 넘긴다. onFiles가 없으면(보는 중·의사랑) 놓기를 듣지 않는다
  const dropping =
    onFiles === undefined
      ? {}
      : {
          onDragOver: (event: DragEvent) => event.preventDefault(),
          onDrop: (event: DragEvent) => {
            event.preventDefault()
            const files = Array.from(event.dataTransfer?.files ?? [])
            if (files.length > 0) onFiles(files)
          },
        }

  return (
    <section aria-label="보는 기간과 불러오기" className={CARD} {...dropping}>
      <p id={captionId} className="mb-1.5 text-caption text-muted">
        보는 기간
      </p>
      <div role="group" aria-labelledby={captionId} className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="기간" className={PERIOD_GROUP}>
          {PERIODS.map((item) => (
            <button key={item} type="button" aria-pressed={item === choice} onClick={() => onChoose(item)} className={`${PERIOD_BUTTON} ${item === choice ? PERIOD_ON : PERIOD_OFF}`}>
              {PERIOD_NAME[item]}
            </button>
          ))}
        </div>
        <span aria-hidden="true" className="mx-2 h-6 w-px bg-line" />
        <PeriodPicker caption={false} choice={choice} lastDay={lastDay} todayDone={todayDone} onChoose={onChoose} />
      </div>
      <div className={ROW2}>
        <RangeText range={range} choice={choice} todayDone={todayDone} />
        {load}
      </div>
      {hints !== undefined && hints !== null && hints !== false && <div className={HINT_ROW}>{hints}</div>}
    </section>
  )
}
