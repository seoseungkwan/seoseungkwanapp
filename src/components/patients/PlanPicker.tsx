'use client'

import { useEffect, useRef, useState } from 'react'
import { Icon } from '@/components/common/Icon'
import { addDays, addMonths, eachDay, monthOf, weekStartOf } from '@/lib/analytics/dates'
import type { PlanCounts } from '@/types/patients'
import { isClosed, longName, markOf, monthTitle, planLimits, stepFrom, within, type PlanPick, type PlanSide } from './planCount'

// 보는 쪽 · 비교할 쪽 하나 고르기(spec plan-count AC-14907.3, 시안 .step · .pop): ◀ [긴 이름 ▾] ▶와 달력. 통계 탭 비교 고르기(SpanPicker)와 같은 모양이다.
// 어디로 갈 수 있는지는 planCount.ts가 정하고 여기서는 그리기만 한다. 누른 날을 그대로 알리고, 주 · 달로 맞추는 것도 planCount.ts다.
// 달력은 고르거나 Esc면 닫히고 초점이 날짜 단추로 돌아간다. 바깥을 누르면 닫히기만 한다

export const SIDE_WORD: Record<PlanSide, string> = { a: '보는', b: '비교할' }
export const UNIT_WORD: Record<PlanPick['unit'], string> = { day: '날', week: '주', month: '달' }
export const WEEK_HEAD = ['월', '화', '수', '목', '금', '토', '일']

// 색 네모(시안 .key). 늘 글자와 함께 쓴다
const SWATCH = { a: 'bg-accent', b: 'bg-chart-prev', visit: 'bg-cat-1', inject: 'bg-cat-2' }
export const Swatch = ({ of, small = false }: { of: keyof typeof SWATCH; small?: boolean }) => (
  <span aria-hidden="true" className={`inline-block shrink-0 ${small ? 'size-2' : 'size-2.5'} ${SWATCH[of]}`} />
)

const RING = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
const ARROW = `inline-flex w-7.5 cursor-pointer items-center justify-center text-ink-2 not-disabled:hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-40 ${RING}`
const NOW = `inline-flex min-w-47 cursor-pointer items-center gap-1.5 whitespace-nowrap border-x border-line pr-2 pl-3 text-small font-semibold ${RING}`
/** 아이콘만 있는 28px 단추(달력 머리의 앞뒤) */
export const NAV = `inline-grid size-7 cursor-pointer place-items-center rounded-control text-ink-2 not-disabled:hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-40 ${RING}`
const POP = 'absolute top-full left-0 z-30 mt-1 w-69 rounded-float border border-line bg-surface p-3 shadow-float'
const CELL = `h-7.5 cursor-pointer rounded-control text-center text-small leading-7.5 disabled:cursor-not-allowed ${RING}`

// 왼쪽 · 오른쪽 화살표는 아래 화살표(chev)를 돌린 것이다
export const ChevLeft = () => <Icon name="chev" className="rotate-90" />
export const ChevRight = () => <Icon name="chev" className="-rotate-90" />

type Props = {
  side: PlanSide
  pick: PlanPick
  today: string
  months: PlanCounts['months']
  /** 고른 쪽이 든 날 */
  onPick(day: string): void
}

/** 단위가 바뀌면 놓는 쪽이 key로 새로 그린다(달력은 닫힌 채) */
export function PlanPicker({ side, pick, today, months, onPick }: Props) {
  const [shown, setShown] = useState<string | null>(null) // 달력을 열었으면 보이는 달
  const root = useRef<HTMLSpanElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const open = shown !== null
  const { unit } = pick
  const name = `${SIDE_WORD[side]} ${UNIT_WORD[unit]}`
  const text = longName(unit, pick[side], today)

  useEffect(() => {
    if (!open) return
    const away = (event: MouseEvent) => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true) setShown(null)
    }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])

  const close = () => {
    setShown(null)
    opener.current?.focus()
  }
  const arrow = (dir: -1 | 1) => {
    const to = stepFrom(unit, pick[side], dir, today)
    return (
      <button
        type="button"
        className={ARROW}
        aria-label={`${name} 하나 ${dir < 0 ? '앞으로' : '뒤로'}`}
        disabled={to === null}
        onClick={() => {
          setShown(null)
          if (to !== null) onPick(to)
        }}
      >
        {dir < 0 ? <ChevLeft /> : <ChevRight />}
      </button>
    )
  }

  return (
    <span
      ref={root}
      className="relative inline-flex shrink-0"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return
        event.stopPropagation()
        close()
      }}
    >
      <span className="inline-flex h-8 items-stretch overflow-clip rounded-control border border-line-strong bg-surface">
        {arrow(-1)}
        <button
          ref={opener}
          type="button"
          className={`${NOW} ${open ? 'bg-accent-soft text-accent-strong' : 'text-ink hover:bg-canvas'}`}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={`${name} 고르기, 지금 ${text}`}
          onClick={() => setShown(open ? null : monthOf(pick[side]))}
        >
          <Swatch of={side} />
          {text}
          <Icon name="chev" className="ml-auto" />
        </button>
        {arrow(1)}
      </span>
      {shown !== null && (
        <Popup
          side={side}
          pick={pick}
          today={today}
          months={months}
          name={name}
          shown={shown}
          onShown={setShown}
          onPick={(day) => {
            onPick(day)
            close()
          }}
        />
      )}
    </span>
  )
}

type Cell = { day: string; text: string; label: string; out: boolean; disabled: boolean }

function Popup({ side, pick, today, months, name, shown, onShown, onPick }: Props & { name: string; shown: string; onShown(month: string): void }) {
  const { unit } = pick
  const year = shown.slice(0, 4)
  const box = useRef<HTMLDivElement>(null)
  // 열면 고른 칸(없으면 첫 칸)으로 초점이 간다
  useEffect(() => {
    const cells = [...(box.current?.querySelectorAll<HTMLButtonElement>('button[data-side]:not(:disabled)') ?? [])]
    const now = cells.find((cell) => cell.dataset.side === side) ?? cells[0]
    now?.focus({ preventScroll: true })
  }, [side])

  // 앞뒤로 넘길 달(한 달을 고를 때는 해). 한도 밖이면 null
  const turn = (dir: -1 | 1): string | null => {
    if (unit !== 'month') {
      const month = addMonths(shown, dir)
      return within('month', `${month}-01`, today) ? month : null
    }
    const limits = planLimits(today)
    const to = `${Number(year) + dir}`
    return to >= limits.from.slice(0, 4) && to <= limits.to.slice(0, 4) ? `${to}-${shown.slice(5)}` : null
  }
  const nav = (dir: -1 | 1) => {
    const to = turn(dir)
    return (
      <button type="button" className={NAV} aria-label={`${dir < 0 ? '앞' : '다음'} ${unit === 'month' ? '해' : '달'}`} disabled={to === null} onClick={() => to !== null && onShown(to)}>
        {dir < 0 ? <ChevLeft /> : <ChevRight />}
      </button>
    )
  }

  const monthCells = (): Cell[] =>
    Array.from({ length: 12 }, (_, k) => {
      const month = `${year}-${String(k + 1).padStart(2, '0')}`
      const day = `${month}-01`
      return { day, text: `${k + 1}월`, label: monthTitle(month), out: false, disabled: !within('month', day, today) }
    })
  const dayCells = (): Cell[] => {
    const first = weekStartOf(`${shown}-01`)
    return eachDay({ from: first, to: addDays(first, 41) }).map((day) => ({
      day,
      text: `${Number(day.slice(8))}`,
      label: `${longName('day', day, today)}${unit === 'week' ? '이 든 주' : ''}`,
      out: monthOf(day) !== shown,
      // 하루는 쉬는 날을 고르지 않는다(예정이 있으면 고를 수 있다)
      disabled: unit === 'week' ? !within('week', weekStartOf(day), today) : !within('day', day, today) || isClosed(months, day),
    }))
  }
  const cells = unit === 'month' ? monthCells() : dayCells()

  return (
    <div ref={box} role="dialog" aria-label={`${name} 고르기`} className={POP}>
      <div className="mb-2 flex items-center justify-between text-body font-semibold text-ink">
        {nav(-1)}
        <span aria-live="polite">{unit === 'month' ? `${year}년` : monthTitle(shown)}</span>
        {nav(1)}
      </div>
      <div className={unit === 'month' ? 'grid grid-cols-4 gap-1' : 'grid grid-cols-7 gap-0.5'}>
        {unit !== 'month' &&
          WEEK_HEAD.map((weekday) => (
            <span key={weekday} className="text-center text-caption leading-5 text-muted">
              {weekday}
            </span>
          ))}
        {cells.map(({ day, text, label, out, disabled }) => {
          const mark = markOf(pick, day)
          const plain = `${out || disabled ? 'text-muted' : 'text-ink'} not-disabled:hover:bg-canvas`
          const tone = mark === 'a' ? 'bg-accent font-semibold text-surface' : mark === 'b' ? 'bg-line-strong font-semibold text-ink' : plain
          return (
            <button
              key={day}
              type="button"
              data-side={mark ?? ''}
              className={`${CELL} ${tone}`}
              aria-label={`${label}${mark === null ? '' : `, ${SIDE_WORD[mark]} ${UNIT_WORD[unit]}`}`}
              aria-current={mark === null ? undefined : 'date'}
              disabled={disabled}
              onClick={() => onPick(day)}
            >
              {text}
            </button>
          )
        })}
      </div>
    </div>
  )
}
