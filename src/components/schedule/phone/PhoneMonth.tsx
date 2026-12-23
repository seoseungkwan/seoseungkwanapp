import { ds } from '@/components/ui/classes'
import { addDays, monthRange } from '@/lib/analytics/dates'
import { dayList } from '@/lib/schedule/expand'
import { colorVars, dayLabel, hm, periodLabel, rangeText, step, viewRange } from '@/lib/schedule/text'
import type { Occurrence } from '@/types/schedule'
import { LeftIcon, PlusIcon, RightIcon } from '../icons'

// 폰 내 일정 (specs/phone-app REQ-19310, design.md 7절, 승인 시안 docs/mockups/phone-app/3-schedule.png).
// 머리([‹] 달 [›] · [오늘]) → 한 달(날마다 점, 옆으로 밀지 않음) → 고른 날의 일정 → 오른쪽 아래 [일정 추가].
// 폰에서만 그리므로 폭 앞말 클래스가 없다. 읽기 · 칸 · 저장은 ScheduleScreen이 한다

const WEEK_HEAD = ['월', '화', '수', '목', '금', '토', '일']
const DOTS = 3
const ICON_BUTTON = `grid size-11 cursor-pointer place-items-center rounded-control text-ink-2 active:bg-line ${ds.focusRing}`

/** 12월 7일 월요일 */
const longDay = (day: string) => dayLabel(day).replace(/\((.)\)$/, '$1요일')

function rowTime({ event, day, endDay, span }: Occurrence): string {
  if (event.allDay) return span > 1 ? `${rangeText(day, endDay)} 하루 종일` : '하루 종일'
  return `${hm(event.startMin ?? 0)} – ${hm(event.endMin ?? 0)}`
}

/** 도구 줄 자리(달 옮기기 · 오늘 · 떠 있는 일정 추가). 읽는 중이거나 실패한 달에서도 쓰게 달력과 따로 둔다 */
export function PhoneMonthHead({ picked, today, onPick, onAdd }: { picked: string; today: string; onPick(day: string): void; onAdd(day: string): void }) {
  const move = (dir: 1 | -1) => {
    const first = step('month', picked, dir)
    onPick(first.slice(0, 7) === today.slice(0, 7) ? today : first)
  }
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="-ml-2 flex min-w-0 items-center">
        <button type="button" aria-label="이전 달" className={ICON_BUTTON} onClick={() => move(-1)}>
          <LeftIcon />
        </button>
        <h1 className="px-1 text-card-title font-semibold whitespace-nowrap text-ink">{periodLabel('month', picked)}</h1>
        <button type="button" aria-label="다음 달" className={ICON_BUTTON} onClick={() => move(1)}>
          <RightIcon />
        </button>
      </div>
      <button
        type="button"
        className={`h-11 cursor-pointer rounded-full border border-line-strong px-4 text-body font-semibold text-ink active:bg-line ${ds.focusRing}`}
        onClick={() => onPick(today)}
      >
        오늘
      </button>
      <button
        type="button"
        aria-label="일정 추가"
        onClick={() => onAdd(picked)}
        className={`fixed right-4 bottom-[calc(var(--phone-bar)+16px)] z-10 grid size-14 cursor-pointer place-items-center rounded-card bg-action text-on-action shadow-float ${ds.focusRing}`}
      >
        <PlusIcon />
      </button>
    </div>
  )
}

export type PhoneMonthProps = {
  /** 고른 날 — 그 날이 든 달을 그린다 */
  picked: string
  today: string
  occs: readonly Occurrence[]
  /** 그달을 아직 읽는 중(occs는 앞 기간에서 읽은 일정) */
  loading: boolean
  onPick(day: string): void
  onOpen(occ: Occurrence): void
}

export function PhoneMonth({ picked, today, occs, loading, onPick, onOpen }: PhoneMonthProps) {
  const { from, to } = viewRange('month', picked)
  const month = monthRange(picked.slice(0, 7))
  const days: string[] = []
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day)
  const list = dayList(occs, picked)

  return (
    <div data-phone-month="" className="min-w-0 pb-24">
      <div aria-hidden="true" className="grid grid-cols-7">
        {WEEK_HEAD.map((name) => (
          <span key={name} className="py-1.5 text-center text-caption text-muted">
            {name}
          </span>
        ))}
      </div>
      <div role="group" aria-label={periodLabel('month', picked)} className="grid grid-cols-7">
        {days.map((day) => {
          const count = dayList(occs, day).length
          const isPicked = day === picked
          const isToday = day === today
          const out = day < month.from || day > month.to
          const tone = isPicked ? 'bg-accent font-semibold text-surface' : isToday ? 'font-semibold text-accent' : out ? 'text-muted' : 'text-ink'
          return (
            <button
              key={day}
              type="button"
              data-day={day}
              aria-pressed={isPicked}
              aria-current={isToday ? 'date' : undefined}
              aria-label={`${dayLabel(day)}${isToday ? ' 오늘' : ''}${loading ? '' : `, 일정 ${count === 0 ? '없음' : `${count}개`}`}`}
              onClick={() => onPick(day)}
              className={`flex min-h-13 min-w-0 cursor-pointer flex-col items-center rounded-control pt-1 ${ds.focusRing}`}
            >
              <span className={`grid size-8 place-items-center rounded-full text-lead tabular-nums ${tone}`}>{Number(day.slice(8, 10))}</span>
              <span className="mt-1 flex h-1.5 gap-0.75">
                {Array.from({ length: Math.min(count, DOTS) }, (_, i) => (
                  <span key={i} data-dot="" className={`size-1.25 rounded-full ${out ? 'bg-muted' : 'bg-accent'}`} />
                ))}
              </span>
            </button>
          )
        })}
      </div>

      <section aria-label={`${longDay(picked)} 일정`} className="mt-5">
        <h2 className="text-lead font-semibold text-ink">
          {longDay(picked)}
          {list.length > 0 && <span className="text-accent tabular-nums">{` ${list.length}`}</span>}
        </h2>
        {list.length > 0 ? (
          <ul className={`mt-2.5 list-none divide-y divide-line ${ds.panel}`}>
            {list.map((occ) => (
              <li key={occ.key}>
                <button
                  type="button"
                  onClick={() => onOpen(occ)}
                  className="flex min-h-15 w-full cursor-pointer items-center gap-3 px-4 py-2 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent active:bg-canvas"
                >
                  <span aria-hidden="true" className="h-9 w-1 shrink-0 rounded-full" style={{ background: colorVars(occ.event.color).borderLeftColor }} />
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-body font-semibold text-ink">{occ.event.title}</b>
                    <small className="block text-small text-muted tabular-nums">{rowTime(occ)}</small>
                  </span>
                  <span aria-hidden="true" className="shrink-0 text-muted">
                    <RightIcon />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          !loading && <p className="mt-2.5 text-body text-muted">이날은 일정이 없어요.</p>
        )}
      </section>
    </div>
  )
}
