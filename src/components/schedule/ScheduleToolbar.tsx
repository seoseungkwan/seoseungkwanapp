import type { CSSProperties } from 'react'
import { periodLabel } from '@/lib/schedule/text'
import type { ScheduleView } from '@/types/schedule'
import { LeftIcon, PlusIcon, RightIcon } from './icons'
import { look } from './items'

// 일정 탭 도구 줄(spec schedule AC-10106.2, design.md 6절 ScheduleToolbar — 예약 도구 줄과 같은 모양).
// 시안 B(ui-mockb AC-17206.5, 예약 머리와 같음): eyebrow '내 일정 · {일|주|월} 보기'(data-type 타자) → 32px 기간 h1 바로 옆 [‹] [›] [오늘] | 오른쪽 [일|주|월] [일정 추가].
// 뿌리 data-rise · 글자 · 색은 PageHeadline과 같은 이름(PageHeadline은 제목 옆 칸이 없어 여기서 짓는다 — components/calendar는 쓰지 않는다).
// props·콜백만 받는다: 기간 옮기기·보기 바꾸기·추가 칸 열기는 화면(ScheduleScreen)이 한다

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

// 머리말 eyebrow 타자 단계 수(PageHeadline과 같은 셈: 글자 수 + 2, 적어도 4)
const typeChars = (label: string) => ({ '--chars': Math.max(4, [...label].length + 2) }) as CSSProperties

export function ScheduleToolbar({ view, anchor, onToday, onStep, onView, onAdd }: ScheduleToolbarProps) {
  const eyebrow = `내 일정${DOT}${VIEW_WORD[view]} 보기`
  return (
    <div data-rise="0" className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <p
          data-type=""
          style={typeChars(eyebrow)}
          className="relative mb-1.5 flex w-fit items-center gap-3 whitespace-nowrap pr-1.5 text-small font-semibold text-accent before:h-0.5 before:w-5.5 before:shrink-0 before:bg-current"
        >
          {eyebrow}
        </p>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <h1 className="mr-2.5 text-headline-page font-semibold text-ink">{periodLabel(view, anchor)}</h1>
          <button type="button" aria-label={`이전 ${UNIT[view]}`} className={look.iconButton} onClick={() => onStep(-1)}>
            <LeftIcon />
          </button>
          <button type="button" aria-label={`다음 ${UNIT[view]}`} className={look.iconButton} onClick={() => onStep(1)}>
            <RightIcon />
          </button>
          <button type="button" className={look.compact} onClick={onToday}>
            오늘
          </button>
        </div>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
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
        <button type="button" data-sheen="" className={look.primary} onClick={onAdd}>
          <PlusIcon />
          일정 추가
        </button>
      </div>
    </div>
  )
}
