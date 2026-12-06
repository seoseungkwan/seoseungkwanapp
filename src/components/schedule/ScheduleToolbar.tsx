import { periodLabel } from '@/lib/schedule/text'
import type { ScheduleView } from '@/types/schedule'
import { LeftIcon, PlusIcon, RightIcon } from './icons'
import { look } from './items'

// 일정 탭 도구 줄(spec schedule AC-10106.2, design.md 6절 ScheduleToolbar, 승인 시안 toolbarHtml — 예약 도구 줄과 같은 차례).
// [오늘] [‹] [›] 기간 h1 | [일|주|월] [일정 추가]. props·콜백만 받는다: 기간 옮기기·보기 바꾸기·추가 칸 열기는 화면(ScheduleScreen)이 한다

const UNIT: Record<ScheduleView, string> = { day: '날', week: '주', month: '달' }
const VIEWS: readonly [ScheduleView, string][] = [
  ['day', '일'],
  ['week', '주'],
  ['month', '월'],
]

export type ScheduleToolbarProps = {
  view: ScheduleView
  /** 보는 날(YYYY-MM-DD) */
  anchor: string
  onToday: () => void
  onStep: (dir: 1 | -1) => void
  onView: (view: ScheduleView) => void
  onAdd: () => void
}

export function ScheduleToolbar({ view, anchor, onToday, onStep, onView, onAdd }: ScheduleToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <div className="flex min-w-0 items-center gap-1.5">
        <button type="button" className={look.button} onClick={onToday}>
          오늘
        </button>
        <button type="button" aria-label={`이전 ${UNIT[view]}`} className={look.iconButton} onClick={() => onStep(-1)}>
          <LeftIcon />
        </button>
        <button type="button" aria-label={`다음 ${UNIT[view]}`} className={look.iconButton} onClick={() => onStep(1)}>
          <RightIcon />
        </button>
        <h1 className="ml-1.5 min-w-0 truncate text-title font-semibold text-ink">{periodLabel(view, anchor)}</h1>
      </div>
      <div className="flex min-w-0 items-center gap-2">
        <div role="group" aria-label="보기" className={look.segmentGroup}>
          {VIEWS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              className={`${look.segmentButton} ${view === value ? look.segmentOn : look.segmentOff}`}
              onClick={() => onView(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <button type="button" className={look.primary} onClick={onAdd}>
          <PlusIcon />
          일정 추가
        </button>
      </div>
    </div>
  )
}
