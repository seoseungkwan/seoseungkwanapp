'use client'

import { useRef, useState } from 'react'
import { ds } from '@/components/ui/classes'
import { addDays, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { weekLanes } from '@/lib/schedule/expand'
import { dayLabel, viewRange } from '@/lib/schedule/text'
import type { Occurrence } from '@/types/schedule'
import { EmptyCard, MonthItem } from './items'
import { MorePopover } from './MorePopover'

// 일정 탭 월 보기(spec schedule REQ-10107, design.md 6절 MonthView, 승인 시안 ?s=month·more·empty monthHtml·weekRowHtml).
// 월요일 시작, 그달을 덮는 주 전부(12월 = 11월 30일 ~ 1월 3일 다섯 줄). 칸 높이 최소 124px, 한 칸에 3줄까지(weekLanes(…, 3)) 넘치면 `+N개 더` 판.
// 줄 차례는 byDay·weekLanes(하루 종일·긴 것 먼저 → 시작 시각), 여러 날 막대는 그 주 안에서 이어지고 주가 바뀌면 다음 줄에서 이어진다.
// 날짜 숫자 = 그날 일 보기(onGoDay), 칸 빈 곳 = 그날 추가(onAdd — 기본 시작은 화면이 정함), 일정 = 일정 보기(onOpen).
// 그달 날짜에 일정이 없으면 빈 달 카드(날짜 칸은 그대로 눌린다) — 단 그달을 아직 읽는 중(loading)이면 띄우지 않는다(화면이 앞 달 일정을 펼쳐 넘기는 동안, AC-10106.3). 판은 최소 폭 900px, 감싸개가 옆으로 밀린다(폰도 PC 모양 그대로)

const WEEK_HEAD = ['월', '화', '수', '목', '금', '토', '일']
const MONTH_LANES = 3

export type MonthViewProps = {
  /** 보는 날 — 그 날이 든 달을 그린다 */
  anchor: string
  /** 한국 날짜 오늘 */
  today: string
  /** 보이는 기간(viewRange('month'))의 회차 */
  occs: readonly Occurrence[]
  onOpen: (occ: Occurrence) => void
  onAdd: (day: string) => void
  onGoDay: (day: string) => void
  /** 빈 달 카드의 [일정 추가] */
  onAddButton: () => void
  /** 그달을 아직 읽는 중(occs는 앞 기간에서 읽은 일정) — 빈 달 카드를 띄우지 않는다 */
  loading?: boolean
}

export function MonthView({ anchor, today, occs, onOpen, onAdd, onGoDay, onAddButton, loading = false }: MonthViewProps) {
  const [popDay, setPopDay] = useState<string | null>(null)
  // 보는 날이 바뀌면(앞뒤·오늘) 열린 판을 닫는다(시안 step) — 그리는 동안 상태 맞추기
  const [popAnchor, setPopAnchor] = useState(anchor)
  if (popAnchor !== anchor) {
    setPopAnchor(anchor)
    setPopDay(null)
  }
  const frame = useRef<HTMLElement>(null)
  const { from, to } = viewRange('month', anchor)
  const month = monthRange(anchor.slice(0, 7))
  const weeks: string[] = []
  for (let week = from; week <= to; week = addDays(week, 7)) weeks.push(week)
  const byKey = new Map(occs.map((occ) => [occ.key, occ]))
  const inMonth = occs.some((occ) => occ.day <= month.to && occ.endDay >= month.from)
  const closePop = () => setPopDay(null)

  return (
    <div className="min-w-0 overflow-x-auto">
      <section ref={frame} aria-label="월 보기" className="relative min-w-225 overflow-clip rounded-control border border-line bg-surface">
        <div data-month-head className="grid grid-cols-7 border-b border-line-strong bg-canvas">
          {WEEK_HEAD.map((name) => (
            <span key={name} className="px-2 py-1.5 text-caption font-semibold text-muted">
              {name}
            </span>
          ))}
        </div>
        {weeks.map((week) => {
          const days = Array.from({ length: 7 }, (_, i) => addDays(week, i))
          const { placed, more } = weekLanes(occs, week, MONTH_LANES)
          return (
            <div
              key={week}
              data-week={week}
              className="relative grid min-h-31 grid-cols-7 grid-rows-[32px_repeat(3,22px)_minmax(26px,1fr)] border-b border-line last:border-b-0"
            >
              {days.map((day, i) => {
                const out = day < month.from || day > month.to
                return (
                  <button
                    key={`cell-${day}`}
                    type="button"
                    data-cell={day}
                    data-out={out ? 'true' : undefined}
                    aria-label={`${dayLabel(day)} 일정 추가`}
                    style={{ gridColumn: i + 1 }}
                    onClick={() => onAdd(day)}
                    className={`row-span-full min-w-0 cursor-pointer hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${i < 6 ? 'border-r border-line' : ''} ${out ? 'bg-canvas/60' : ''}`}
                  />
                )
              })}
              {days.map((day, i) => {
                const out = day < month.from || day > month.to
                const isToday = day === today
                const tone = isToday ? 'bg-accent text-surface' : out || weekdayOf(day) === 7 ? 'text-muted hover:bg-line' : 'text-ink hover:bg-line'
                return (
                  <button
                    key={`num-${day}`}
                    type="button"
                    aria-label={`${dayLabel(day)}${isToday ? ' 오늘' : ''} 일 보기`}
                    aria-current={isToday ? 'date' : undefined}
                    style={{ gridColumn: i + 1 }}
                    onClick={() => onGoDay(day)}
                    className={`z-1 row-start-1 mt-1.5 ml-1.5 inline-grid h-6 min-w-6 cursor-pointer place-items-center self-start justify-self-start rounded-full px-0.5 text-small font-semibold ${tone} ${ds.focusRing}`}
                  >
                    {Number(day.slice(8, 10))}
                  </button>
                )
              })}
              {placed.map((place) => {
                const occ = byKey.get(place.key)
                if (!occ) return null
                return (
                  <MonthItem
                    key={place.key}
                    occ={occ}
                    size="cell"
                    cutLeft={place.cutLeft}
                    cutRight={place.cutRight}
                    style={{ gridColumn: `${place.s + 1} / ${place.e + 2}`, gridRow: place.lane + 2 }}
                    onOpen={onOpen}
                  />
                )
              })}
              {more.map((hidden, i) => {
                if (hidden === 0) return null
                const day = days[i]
                const open = popDay === day
                return (
                  <button
                    key={`more-${day}`}
                    type="button"
                    data-more-day={day}
                    aria-expanded={open}
                    aria-label={`${dayLabel(day)} 일정 ${hidden}개 더 보기`}
                    style={{ gridColumn: i + 1, gridRow: MONTH_LANES + 2 }}
                    onClick={() => setPopDay((current) => (current === day ? null : day))}
                    className={`z-1 mx-1 h-5 cursor-pointer self-start justify-self-start rounded-control px-1 text-caption font-semibold whitespace-nowrap ${
                      open ? 'bg-line text-ink' : 'text-ink-2 hover:bg-line hover:text-ink'
                    } ${ds.focusRing}`}
                  >
                    +{hidden}개 더
                  </button>
                )
              })}
            </div>
          )
        })}
        {inMonth || loading ? null : (
          <EmptyCard title={`${Number(anchor.slice(5, 7))}월 일정이 아직 없어요`} help="날짜 칸을 누르면 그날로 일정을 넣어요." at="month" onAdd={onAddButton} />
        )}
        {popDay === null ? null : (
          <MorePopover day={popDay} occs={occs} frame={frame} onClose={closePop} onOpen={onOpen} onGoDay={onGoDay} onAdd={onAdd} />
        )}
      </section>
    </div>
  )
}
