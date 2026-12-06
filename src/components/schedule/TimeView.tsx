'use client'

import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { ds } from '@/components/ui/classes'
import { weekdayOf } from '@/lib/analytics/dates'
import { dayList, timedPlaces, weekLanes } from '@/lib/schedule/expand'
import { dayLabel, hm } from '@/lib/schedule/text'
import type { Occurrence } from '@/types/schedule'
import { AllDayBar, EmptyCard, TimeBlock } from './items'

// 일정 탭 주·일 보기(spec schedule REQ-10108, design.md 6절 TimeView, 승인 시안 ?s=week·day·add·empty timeHtml).
// 날짜 머리(`{D}` · `{요일}[ · 오늘]` · `일정 {n}`, 주 보기에서 누르면 그날 일 보기) → 하루 종일 줄(weekLanes 줄 제한 없음, 빈 칸 `+ 하루 종일`)
// → 시간 표 0~24시(1시간 60px = 1분 1px, 30분 옅은 선, 높이 600px 안에서만 위아래). 처음·다른 날·다른 보기로 옮기면 08:00이 맨 위.
// 겹치는 시간 일정은 timedPlaces대로 나란히(오른쪽 12px은 늘 비움), 오늘 열은 옅은 파랑 + 빨간 지금 선(지금 분은 화면이 1분마다 준다).
// 빈 시간 누름 = 그 30분 칸(0:00~23:30)부터 추가(onAdd), 마우스 올림 = `+ {HH:MM}` 점선 칸. 추가·고치기 칸이 열린 동안은 그 자리 파란 점선(draftBox).
// 빈 주 카드는 그 주를 아직 읽는 중(loading)이면 띄우지 않는다(화면이 앞 기간 일정을 펼쳐 넘기는 동안, AC-10106.3).
// 판은 최소 폭 900px, 감싸개가 옆으로 밀린다(폰도 PC 모양 그대로)

const WEEKDAY = ['', '월', '화', '수', '목', '금', '토', '일'] // weekdayOf: 1=월 … 7=일
const HOURS = Array.from({ length: 24 }, (_, i) => i * 60)
const SLOT_MIN = 30
const LAST_SLOT = 1410 // 23:30
const FIRST_TOP = 8 * 60 - 8 // 08:00 줄 글이 잘리지 않게 8px 위까지
const HOVER_PX = 58 // 1시간 − 2px
const MIN_DRAFT_PX = 18

/** 오른쪽 칸이 열린 동안 표에 보이는 자리(시간 일정만) */
export type DraftBox = { day: string; startMin: number; endMin: number; editing: boolean }

export type TimeViewProps = {
  mode: 'week' | 'day'
  /** 주 = 월~일 7일, 일 = 하루 */
  days: readonly string[]
  /** 한국 날짜 오늘 */
  today: string
  /** 한국 시각 지금(0시부터 분). null이면 지금 선 없음 */
  nowMin: number | null
  /** 보이는 기간의 회차 */
  occs: readonly Occurrence[]
  draftBox: DraftBox | null
  onOpen: (occ: Occurrence) => void
  onAdd: (day: string, startMin: number) => void
  onAddAllDay: (day: string) => void
  onGoDay: (day: string) => void
  /** 빈 주 카드의 [일정 추가] */
  onAddButton: () => void
  /** 그 주·날을 아직 읽는 중(occs는 앞 기간에서 읽은 일정) — 빈 주 카드를 띄우지 않는다 */
  loading?: boolean
}

// 누른 높이 → 30분에 맞춘 시각(표 밖이면 첫·마지막 칸)
function slotAt(event: MouseEvent<HTMLElement>): number {
  const top = event.currentTarget.getBoundingClientRect().top
  return Math.min(Math.max(Math.floor((event.clientY - top) / SLOT_MIN) * SLOT_MIN, 0), LAST_SLOT)
}

const onBlock = (event: MouseEvent<HTMLElement>) => event.target instanceof Element && event.target.closest('[data-block]') !== null

export function TimeView({ mode, days, today, nowMin, occs, draftBox, onOpen, onAdd, onAddAllDay, onGoDay, onAddButton, loading = false }: TimeViewProps) {
  const [hover, setHover] = useState<{ day: string; start: number } | null>(null)
  const body = useRef<HTMLDivElement>(null)
  const firstDay = days[0] ?? today
  const lastDay = days[days.length - 1] ?? today

  // 처음 그릴 때와 다른 날·보기로 옮길 때만 08:00으로(칸·지금 선이 바뀔 때는 그대로)
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = FIRST_TOP
  }, [mode, firstDay])

  const byKey = new Map(occs.map((occ) => [occ.key, occ]))
  const allDay = occs.filter((occ) => occ.event.allDay && occ.day <= lastDay && occ.endDay >= firstDay)
  const lastCol = days.length - 1
  const hasAny = occs.some((occ) => occ.day <= lastDay && occ.endDay >= firstDay)

  function column(day: string) {
    const isToday = day === today
    const places = timedPlaces(occs, day)
    const timed = occs.filter((occ) => !occ.event.allDay && occ.day === day)
    const draftHere = draftBox?.day === day ? draftBox : null
    const hovered = draftBox === null && hover?.day === day ? hover : null
    return (
      <div
        key={day}
        data-col={day}
        className={`relative min-w-0 flex-1 cursor-pointer border-l border-line ${isToday ? 'bg-accent-soft/40' : ''}`}
        onClick={(event) => {
          if (!onBlock(event)) onAdd(day, slotAt(event))
        }}
        onMouseMove={(event) => {
          if (onBlock(event)) {
            setHover(null)
            return
          }
          const start = slotAt(event)
          setHover((prev) => (prev?.day === day && prev.start === start ? prev : { day, start }))
        }}
        onMouseLeave={() => setHover(null)}
      >
        {timed.map((occ) => {
          const place = places.get(occ.key)
          return place ? <TimeBlock key={occ.key} occ={occ} place={place} mode={mode} onOpen={onOpen} /> : null
        })}
        {isToday && nowMin !== null ? (
          <div
            data-now
            title={`지금 ${hm(nowMin)}`}
            className="pointer-events-none absolute -left-px right-0 z-6 h-0 border-t-2 border-negative"
            style={{ top: nowMin }}
          >
            <span className="absolute -top-1.5 -left-1.25 size-2.5 rounded-full bg-negative" />
          </div>
        ) : null}
        {draftHere ? (
          <div
            data-draft
            className="pointer-events-none absolute inset-x-0.5 z-7 overflow-clip rounded-control border-2 border-dashed border-accent bg-accent-soft px-1.5 py-0.5 text-caption font-semibold text-accent-strong"
            style={{ top: draftHere.startMin, height: Math.max(draftHere.endMin - draftHere.startMin - 1, MIN_DRAFT_PX) }}
          >
            {draftHere.editing ? '고치는 중' : '새 일정'} {hm(draftHere.startMin)}–{hm(draftHere.endMin)}
          </div>
        ) : null}
        {hovered ? (
          <div
            data-hover
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0.5 z-3 rounded-control border border-dashed border-accent bg-accent-soft/60 px-1.5 py-0.5 text-caption font-semibold text-accent-strong"
            style={{ top: hovered.start, height: HOVER_PX }}
          >
            + {hm(hovered.start)}
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div className="min-w-0 overflow-x-auto">
      <section aria-label={mode === 'day' ? '일 보기' : '주 보기'} className="relative min-w-225 overflow-clip rounded-control border border-line bg-surface">
        <div data-day-head className="flex overflow-y-hidden border-b border-line [scrollbar-gutter:stable]">
          <div className="w-13 shrink-0" />
          {days.map((day) => {
            const isToday = day === today
            const count = dayList(occs, day).length
            return (
              <button
                key={day}
                type="button"
                aria-label={`${dayLabel(day)}${isToday ? ' 오늘' : ''} 일정 ${count}`}
                tabIndex={mode === 'day' ? -1 : undefined}
                onClick={() => onGoDay(day)}
                className={`flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 border-l border-line px-2 py-1.5 text-left hover:bg-canvas ${ds.focusRing}`}
              >
                <span
                  className={
                    isToday
                      ? 'grid size-7.5 place-items-center rounded-full bg-accent text-lead leading-none font-semibold text-surface'
                      : `text-title font-semibold ${weekdayOf(day) === 7 ? 'text-muted' : 'text-ink'}`
                  }
                >
                  {Number(day.slice(8, 10))}
                </span>
                <span className={`whitespace-nowrap text-small ${isToday ? 'font-semibold text-accent-strong' : 'font-medium text-muted'}`}>
                  {WEEKDAY[weekdayOf(day)]}
                  {isToday ? ' · 오늘' : ''}
                </span>
                {count > 0 ? <span className="ml-auto whitespace-nowrap text-caption text-muted">일정 {count}</span> : null}
              </button>
            )
          })}
        </div>

        <div className="flex overflow-y-hidden border-b border-line-strong [scrollbar-gutter:stable]">
          <div data-allday-label className="w-13 shrink-0 pt-1.25 pr-2 text-right text-caption leading-3.5 text-muted">
            하루
            <br />
            종일
          </div>
          <div className="relative min-w-0 flex-1">
            <div className="absolute inset-0 flex">
              {days.map((day) => (
                <button
                  key={day}
                  type="button"
                  aria-label={`${dayLabel(day)} 하루 종일 일정 추가`}
                  onClick={() => onAddAllDay(day)}
                  className="group flex min-w-0 flex-1 cursor-pointer items-end border-l border-line p-1 text-left hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                >
                  <span className="invisible px-1 py-0.5 text-caption text-accent group-hover:visible group-focus-visible:visible">+ 하루 종일</span>
                </button>
              ))}
            </div>
            <div
              className="pointer-events-none relative grid min-h-8.5 auto-rows-[24px] py-1.25"
              style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}
            >
              {weekLanes(allDay, firstDay).placed.map((place) => {
                const occ = byKey.get(place.key)
                if (!occ || place.s > lastCol) return null
                const end = Math.min(place.e, lastCol)
                return (
                  <AllDayBar
                    key={place.key}
                    occ={occ}
                    size="row"
                    range
                    cutLeft={place.cutLeft}
                    cutRight={occ.endDay > lastDay}
                    style={{ gridColumn: `${place.s + 1} / ${end + 2}`, gridRow: place.lane + 1 }}
                    onOpen={onOpen}
                  />
                )
              })}
            </div>
          </div>
        </div>

        <div ref={body} data-time-body className="relative h-150 overflow-y-auto [scrollbar-gutter:stable]">
          <div data-time-inner className="relative flex h-360">
            <div className="relative w-13 shrink-0">
              {HOURS.map((min) => (
                <span
                  key={min}
                  data-hour
                  className={`absolute right-1.5 text-caption text-muted ${min === 0 ? 'top-0.5' : '-translate-y-1/2'}`}
                  style={min === 0 ? undefined : { top: min }}
                >
                  {hm(min)}
                </span>
              ))}
            </div>
            <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 left-13">
              {HOURS.map((min) => (
                <div key={min}>
                  <div className="absolute inset-x-0 h-0 border-t border-line" style={{ top: min }} />
                  <div className="absolute inset-x-0 h-0 border-t border-line/50" style={{ top: min + SLOT_MIN }} />
                </div>
              ))}
            </div>
            {days.map(column)}
          </div>
        </div>

        {mode === 'week' && !hasAny && !loading ? (
          <EmptyCard title="이 주 일정이 아직 없어요" help="빈 칸을 누르면 그 시간으로 일정을 넣어요." at="week" onAdd={onAddButton} />
        ) : null}
      </section>
    </div>
  )
}
