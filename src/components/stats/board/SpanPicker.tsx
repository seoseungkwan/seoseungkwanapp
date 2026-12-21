'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  calendarMonth,
  setA,
  setB,
  sidesOf,
  sideValue,
  spanCalendar,
  stepValue,
  unitWord,
  type CalCell,
  type Side,
  type SpanClock,
  type SpanUnit,
  type ViewPick,
} from './viewPick'

// 보는 쪽 · 비교할 쪽 하나 고르기(spec stats-compare AC-12603.3, 시안 index.html .step · .pop · .cal): ◀ [긴 이름 ▾] ▶와 달력.
// 어느 날을 고를 수 있는지 · 앞뒤로 어디로 가는지는 viewPick의 순수 함수가 정하고 여기서는 그리기만 한다.
// 달력은 고르거나 Esc면 닫히고 초점이 날짜 단추로 돌아간다. 바깥을 누르면 닫히기만 한다(누른 곳의 초점을 뺏지 않는다)
// 한 해(stats-restore AC-17704.1 · AC-17704.2, 시안 ④ ◀ 2026년 ▶): 보는 해는 ◀ ▶ · 2020년 ~ 올해 해 칸, 비교할 해는 늘 앞 해라 ◀ ▶ · 고르기가 막혀 있다

const SIDE_WORD: Record<Side, string> = { a: '보는', b: '비교할' }
const WEEK_HEAD = ['월', '화', '수', '목', '금', '토', '일']

const RING = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
const BOX = 'inline-flex h-8 items-stretch overflow-clip rounded-control border border-line-strong bg-surface'
const ARROW = `inline-flex w-7.5 cursor-pointer items-center justify-center text-ink-2 not-disabled:hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-35 ${RING}`
const NOW = `inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-x border-line pr-2 pl-3 text-small font-semibold disabled:cursor-default ${RING}`
const POP = 'absolute top-full left-0 z-30 mt-1 w-69 rounded-float border border-line bg-surface p-3 shadow-float'
const NAV = 'inline-grid size-7 cursor-pointer place-items-center rounded-control text-ink-2 not-disabled:hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-accent'
const DAY = 'h-8 rounded-control text-center text-small leading-8'
const PICK = 'cursor-pointer disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-accent'

const Icon = ({ path }: { path: string }) => (
  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={path} />
  </svg>
)
const LEFT = 'm10 4-4 4 4 4'
const RIGHT = 'm6 4 4 4-4 4'
const DOWN = 'm4.5 6.5 3.5 3.5 3.5-3.5'

// 칸 색: 보는 쪽 파랑 · 비교할 쪽 회색 · 못 고르거나 흐린 날 옅게
function tone(mark: Side | null, faint: boolean, out: boolean): string {
  if (mark === 'a') return 'bg-accent font-semibold text-surface'
  if (mark === 'b') return 'bg-st-line-2 font-semibold text-st-ink'
  return faint ? 'text-chart-prev' : out ? 'text-st-muted' : 'text-st-ink'
}

const pressed = (cell: CalCell) => (cell.mark === null ? undefined : 'date')

type Props = {
  view: ViewPick
  unit: SpanUnit
  side: Side
  clock: SpanClock
  onView: (view: ViewPick) => void
}

export function SpanPicker({ view, unit, side, clock, onView }: Props) {
  const [shown, setShown] = useState<string | null>(null) // 달력을 열었으면 보이는 달
  const root = useRef<HTMLSpanElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const open = shown !== null
  const name = `${SIDE_WORD[side]} ${unitWord(unit)}`
  const value = sideValue(view, unit, side, clock)
  const not = side === 'b' ? sideValue(view, unit, 'a', clock) : null
  const { long } = sidesOf(view, unit, clock)[side]
  const fixed = unit === 'year' && side === 'b' // 비교할 해는 고르지 않는다

  const set = (next: string) => onView(side === 'a' ? setA(view, unit, next, clock) : setB(view, unit, next, clock))
  const close = () => {
    setShown(null)
    button.current?.focus()
  }

  // 단위를 바꾸면 이 부품이 새로 그려지고(화면이 단위마다 key를 준다) 달력은 닫힌 채다
  useEffect(() => {
    if (!open) return
    const away = (event: MouseEvent) => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true) setShown(null)
    }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])

  const arrow = (dir: -1 | 1): ReactNode => {
    const to = fixed ? null : stepValue(unit, value, dir, not, clock)
    return (
      <button type="button" className={ARROW} aria-label={`${name} 하나 ${dir < 0 ? '앞으로' : '뒤로'}`} disabled={to === null} onClick={() => to !== null && (setShown(null), set(to))}>
        <Icon path={dir < 0 ? LEFT : RIGHT} />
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
      <span className={BOX}>
        {arrow(-1)}
        <button
          ref={button}
          type="button"
          className={`${NOW} ${open ? 'bg-accent-soft text-accent-strong' : fixed ? 'text-st-ink' : 'text-st-ink hover:bg-canvas'}`}
          aria-haspopup={fixed ? undefined : 'dialog'}
          aria-expanded={fixed ? undefined : open}
          aria-label={`${name} 고르기, 지금 ${long}`}
          disabled={fixed}
          onClick={() => setShown(open ? null : calendarMonth(view, unit, side, clock))}
        >
          {long}
          {fixed ? null : <Icon path={DOWN} />}
        </button>
        {arrow(1)}
      </span>
      {shown === null ? null : (
        <Calendar
          view={view}
          unit={unit}
          side={side}
          clock={clock}
          shown={shown}
          name={name}
          onShown={setShown}
          onPick={(next) => {
            set(next)
            close()
          }}
        />
      )}
    </span>
  )
}

function Calendar({ view, unit, side, clock, shown, name, onShown, onPick }: Omit<Props, 'onView'> & { shown: string; name: string; onShown: (month: string) => void; onPick: (value: string) => void }) {
  const { title, prev, next, rows } = spanCalendar(view, unit, side, shown, clock)
  const word = unitWord(unit)
  const step = unit === 'month' ? '해' : '달'
  const box = useRef<HTMLDivElement>(null)
  // 열면 고른 칸(없으면 첫 칸)으로 초점이 간다
  useEffect(() => {
    const cells = box.current?.querySelectorAll<HTMLButtonElement>('button[data-cell]:not(:disabled)') ?? []
    const list = [...cells]
    const now = list.find((cell) => cell.dataset.cell === side) ?? list[0]
    now?.focus({ preventScroll: true })
  }, [side])
  // 한 해 칸은 2020년 ~ 올해를 한 번에 보여 넘기기가 없다
  const nav = unit !== 'year'
  return (
    <div ref={box} role="dialog" aria-label={`${name} 고르기`} className={POP}>
      <div className={`mb-2 flex items-center text-body font-semibold text-st-ink ${nav ? 'justify-between' : 'justify-center'}`}>
        {nav ? (
          <button type="button" className={NAV} aria-label={`앞 ${step}`} disabled={prev === null} onClick={() => prev !== null && onShown(prev)}>
            <Icon path={LEFT} />
          </button>
        ) : null}
        <span aria-live="polite">{title}</span>
        {nav ? (
          <button type="button" className={NAV} aria-label={`뒤 ${step}`} disabled={next === null} onClick={() => next !== null && onShown(next)}>
            <Icon path={RIGHT} />
          </button>
        ) : null}
      </div>
      {unit === 'month' || unit === 'year' ? (
        <div className="grid grid-cols-4 gap-1">
          {rows[0]!.days.map((cell) => (
            <DayButton key={cell.value} cell={cell} onPick={onPick} tall />
          ))}
        </div>
      ) : (
        <div className="grid gap-0.5">
          <div className="grid grid-cols-7">
            {WEEK_HEAD.map((day) => (
              <span key={day} className="text-center text-caption leading-5 text-st-muted">
                {day}
              </span>
            ))}
          </div>
          {rows.map(({ week, days }) =>
            week === null ? (
              <div key={days[0]!.value} className="grid grid-cols-7">
                {days.map((cell) => (
                  <DayButton key={cell.value} cell={cell} onPick={onPick} />
                ))}
              </div>
            ) : (
              <button
                key={week.value}
                type="button"
                data-cell={week.mark ?? ''}
                className={`grid w-full grid-cols-7 rounded-control ${PICK} ${week.mark === null ? 'not-disabled:hover:bg-st-h0' : tone(week.mark, false, false)}`}
                aria-label={week.label}
                aria-current={pressed(week)}
                disabled={week.disabled}
                onClick={() => onPick(week.value)}
              >
                {days.map((day) => (
                  <span key={day.value} className={`${DAY} ${week.mark === null ? tone(null, day.off || week.disabled, day.out) : ''}`}>
                    {day.text}
                  </span>
                ))}
              </button>
            ),
          )}
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 border-t border-st-line pt-2 text-caption text-st-muted">
        <Key tone="bg-accent" text={`보는 ${word}`} />
        <Key tone="bg-st-line-2" text={`비교할 ${word}`} />
        {unit === 'day' ? <span>흐린 날은 쉰 날이에요</span> : unit === 'week' ? <span>흐린 날은 쉰 날 · 아직 안 온 날이에요</span> : null}
      </div>
    </div>
  )
}

function DayButton({ cell, onPick, tall = false }: { cell: CalCell; onPick: (value: string) => void; tall?: boolean }) {
  const size = tall ? 'h-9 rounded-control text-center text-small leading-9' : DAY
  return (
    <button
      type="button"
      data-cell={cell.mark ?? ''}
      className={`${size} ${PICK} ${tone(cell.mark, cell.off || cell.disabled, cell.out)} ${cell.mark === null ? 'not-disabled:hover:bg-st-h0' : ''}`}
      aria-label={cell.label}
      aria-current={pressed(cell)}
      disabled={cell.disabled}
      onClick={() => onPick(cell.value)}
    >
      {cell.text}
    </button>
  )
}

function Key({ tone: color, text }: { tone: string; text: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <i aria-hidden="true" className={`size-2.5 ${color}`} />
      {text}
    </span>
  )
}
