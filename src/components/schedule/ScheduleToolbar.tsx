import { PageHeadline } from '@/components/ui/PageHeadline'
import { periodLabel } from '@/lib/schedule/text'
import type { ScheduleView } from '@/types/schedule'
import { LeftIcon, PlusIcon, RightIcon } from './icons'
import { look } from './items'

// 일정 탭 도구 줄(spec schedule AC-10106.2, design.md 6절 ScheduleToolbar, 승인 시안 toolbarHtml — 예약 도구 줄과 같은 차례).
// [오늘] [‹] [›] 기간 h1 | [일|주|월] [일정 추가]. props·콜백만 받는다: 기간 옮기기·보기 바꾸기·추가 칸 열기는 화면(ScheduleScreen)이 한다
// 기간 h1은 머리말(ui-glow AC-17114.2, PageHeadline page)이고 eyebrow '내 일정 · {일|주|월} 보기'. 도구와 그 차례는 그대로다

const UNIT: Record<ScheduleView, string> = { day: '날', week: '주', month: '달' }
// 머리말 eyebrow의 보기 이름(ui-glow design.md §10 — 가운뎃점 묶음은 전각 빈칸 · 가운뎃점 · 전각 빈칸)
const VIEW_WORD: Record<ScheduleView, string> = { day: '일', week: '주', month: '월' }
const DOT = '\u3000\u00B7\u3000'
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
  const tools = (
    <>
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
    </>
  )
  return (
    <div className="flex items-end gap-3">
      <div className="flex shrink-0 items-center gap-1.5">
        <button type="button" className={look.button} onClick={onToday}>
          오늘
        </button>
        <button type="button" aria-label={`이전 ${UNIT[view]}`} className={look.iconButton} onClick={() => onStep(-1)}>
          <LeftIcon />
        </button>
        <button type="button" aria-label={`다음 ${UNIT[view]}`} className={look.iconButton} onClick={() => onStep(1)}>
          <RightIcon />
        </button>
      </div>
      <PageHeadline size="page" eyebrow={`내 일정${DOT}${VIEW_WORD[view]} 보기`} aside={tools} className="min-w-0 flex-1">
        {periodLabel(view, anchor)}
      </PageHeadline>
    </div>
  )
}
