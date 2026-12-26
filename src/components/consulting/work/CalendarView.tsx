'use client'

import { useState, type ReactNode } from 'react'
import { dateWithWeekday, dayNumber, yearMonth } from '@/components/stats/sections/parts'
import { ds } from '@/components/ui/classes'
import { addDays, addMonths, eachDay, monthOf, monthRange, weekStartOf } from '@/lib/analytics/dates'
import { HOLIDAYS } from '@/lib/analytics/holidays'
import { agendaOf, dayText, PRIORITY_NAMES, VISIT_KIND_NAMES, type AgendaItem } from '@/lib/consulting/timeline'
import type { ConsultTask, Visit } from '@/types/consulting'
import { Panel, SubTitle } from '../parts/cards'
import { useConsulting } from '../provider'
import { TITLE_BUTTON } from './cells'

// 모든 의원의 달력(spec consulting AC-13217.4): 방문 · 다음 방문 예정 · 과제 기한을 의원 이름과 함께. 날을 누르면 오른쪽에 그날 줄이 모두 나온다.
// 색만으로 나누지 않는다 — 줄마다 '방문 · 예정 · 다음 · 기한 · 늦음 · 끝냄 · 취소' 말이 붙는다

const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일']
const CELL_MAX = 3 // 한 칸에 보이는 줄. 넘으면 '외 n개'

type Tone = 'plan' | 'done' | 'due' | 'late' | 'off'
const LINE: Record<Tone, string> = { plan: 'bg-accent-soft text-accent-strong', done: 'bg-st-canvas text-st-ink-2', due: 'bg-warning-soft text-warning', late: 'bg-negative-soft text-negative', off: 'text-st-muted line-through' }
const ON_PICKED = { ...LINE, plan: 'bg-surface text-accent-strong' } // 고른 날 바탕(accent-soft) 위에서도 보이게
const CHIP: Record<Tone, string> = { plan: ds.chip.accent, done: ds.chip.neutral, due: ds.chip.warning, late: ds.chip.negative, off: ds.chip.neutral }

function look(item: AgendaItem): { label: string; text: string; tone: Tone } {
  if (item.kind === 'due') {
    const { title, status } = item.task
    return status === 'done' ? { label: '끝냄', text: title, tone: 'done' } : item.late ? { label: '늦음', text: title, tone: 'late' } : { label: '기한', text: title, tone: 'due' }
  }
  if (item.kind === 'next') return { label: item.late ? '지난 예정' : '다음', text: '다음 방문 예정', tone: item.late ? 'late' : 'plan' }
  const { title, status, kind } = item.visit
  if (status === 'canceled') return { label: '취소', text: title, tone: 'off' }
  if (status === 'done') return { label: VISIT_KIND_NAMES[kind], text: title, tone: 'done' }
  return { label: item.late ? '지난 예정' : '예정', text: title, tone: item.late ? 'late' : 'plan' }
}

type Act = { onVisit: (visit: Visit) => void; onTask: (task: ConsultTask) => void; /** 그 날로 새 방문 */ onNewVisit: (day: string, clinicId?: string) => void; onNewTask: (due: string) => void; onBrief: (clinicId: string) => void }

export function CalendarView({ clinicId, ...act }: { clinicId: string | null } & Act) {
  const { clinics, notes, today } = useConsulting()
  const [month, setMonth] = useState(monthOf(today))
  const [day, setDay] = useState(today)
  const { from, to } = monthRange(month)
  const range = { from: weekStartOf(from), to: addDays(weekStartOf(to), 6) }
  const items = agendaOf(notes, range, today, clinicId)
  const name = (id: string) => clinics.find((c) => c.id === id)?.name ?? '–'
  const open = (item: AgendaItem) => (item.kind === 'due' ? act.onTask(item.task) : act.onVisit(item.visit))
  const go = (next: string) => {
    setMonth(next)
    setDay(next === monthOf(today) ? today : `${next}-01`)
  }
  const dayItems = items.filter((i) => i.day === day)
  return (
    <div className="flex items-start gap-4 not-print:max-lg:flex-col not-print:max-lg:items-stretch">
      <div className="min-w-0 flex-1">
        <Panel
          title={yearMonth(`${month}-01`)}
          action={
            <>
              <button type="button" onClick={() => go(addMonths(month, -1))} className={ds.button.secondarySmall}>
                앞 달
              </button>
              <button type="button" disabled={month === monthOf(today) && day === today} onClick={() => go(monthOf(today))} className={ds.button.secondarySmall}>
                이번 달
              </button>
              <button type="button" onClick={() => go(addMonths(month, 1))} className={ds.button.secondarySmall}>
                다음 달
              </button>
            </>
          }
        >
          <div role="group" aria-label={`${yearMonth(`${month}-01`)} 달력`} className="not-print:max-md:relative not-print:max-md:overflow-x-auto">
            <div className="not-print:max-md:min-w-160">
              <div aria-hidden="true" className="grid grid-cols-7 pb-1 text-caption font-medium text-st-muted">
                {WEEKDAYS.map((w) => (
                  <span key={w} className="px-2">
                    {w}
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {eachDay(range).map((d) => (
                  <DayCell key={d} day={d} inMonth={monthOf(d) === month} today={d === today} picked={d === day} onPick={() => setDay(d)} items={items.filter((i) => i.day === d)} name={clinicId === null ? name : null} fullName={name} onOpen={open} />
                ))}
              </div>
            </div>
          </div>
        </Panel>
      </div>
      <section aria-label={dateWithWeekday(day)} className="w-80 shrink-0 rounded-st bg-surface px-5 py-5 shadow-st-card not-print:max-lg:w-full">
        <SubTitle>{`${dateWithWeekday(day)}${day === today ? ' 오늘' : ''}`}</SubTitle>
        {dayItems.length === 0 ? (
          <p className="mt-3 text-small text-st-muted">적힌 일이 없어요.</p>
        ) : (
          <ul className="list-none mt-2 divide-y divide-line">
            {dayItems.map((item) => (
              <DayLine key={item.key} item={item} clinic={name(item.clinicId)} today={today} onOpen={() => open(item)} {...act} />
            ))}
          </ul>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => act.onNewVisit(day)} className={ds.button.secondarySmall}>
            이 날로 방문 적기
          </button>
          <button type="button" onClick={() => act.onNewTask(day)} className={ds.button.ghostSmall}>
            이 날까지 과제 적기
          </button>
        </div>
      </section>
    </div>
  )
}

function DayCell({ day, inMonth, today, picked, onPick, items, name, fullName, onOpen }: { day: string; inMonth: boolean; today: boolean; picked: boolean; onPick: () => void; items: AgendaItem[]; /** 줄에 쓸 의원 이름(한 의원만 볼 때는 null) */ name: ((id: string) => string) | null; fullName: (id: string) => string; onOpen: (item: AgendaItem) => void }) {
  const holiday = HOLIDAYS.includes(day)
  // 넘칠 때는 '외 n개' 줄 자리를 하나 남긴다
  const shown = items.length > CELL_MAX ? items.slice(0, CELL_MAX - 1) : items
  return (
    <div className="relative min-h-26 min-w-0 border-t border-st-line p-1">
      <button type="button" aria-pressed={picked} aria-label={`${dateWithWeekday(day)}${today ? ' 오늘' : ''}${holiday ? ' 공휴일' : ''}${items.length > 0 ? ` 일 ${items.length}개` : ''}`} onClick={onPick} className={`absolute inset-0 cursor-pointer rounded-control ${picked ? 'bg-accent-soft' : 'hover:bg-st-canvas'} ${ds.focusRing}`} />
      <div className="pointer-events-none relative grid gap-0.5">
        <p aria-hidden="true" className={`flex items-center gap-1 px-1 text-small tabular-nums ${inMonth ? 'text-st-ink' : 'text-st-muted'}`}>
          <span className={today ? 'inline-grid size-5 place-items-center rounded-full bg-accent-strong text-caption font-semibold text-surface' : ''}>{dayNumber(day)}</span>
          {holiday ? <span className="text-caption text-negative">공휴일</span> : null}
        </p>
        {shown.map((item) => {
          const { label, text, tone } = look(item)
          const clinic = fullName(item.clinicId)
          return (
            <button key={item.key} type="button" title={`${label} · ${clinic} · ${text}`} onClick={() => onOpen(item)} className={`pointer-events-auto h-5 min-w-0 cursor-pointer truncate rounded-control px-1 text-left text-caption ${(picked ? ON_PICKED : LINE)[tone]} ${ds.focusRing}`}>
              <span className="font-semibold">{label}</span> {name === null ? text : name(item.clinicId)}
            </button>
          )
        })}
        {items.length > shown.length ? <p aria-hidden="true" className="px-1 text-caption text-st-muted">{`외 ${items.length - shown.length}개`}</p> : null}
      </div>
    </div>
  )
}

function DayLine({ item, clinic, today, onOpen, onNewVisit, onBrief }: { item: AgendaItem; clinic: string; today: string; onOpen: () => void } & Act) {
  const { label, text, tone } = look(item)
  const coming = item.kind === 'next' || (item.kind === 'visit' && item.visit.status === 'planned')
  const sub: ReactNode[] =
    item.kind === 'due'
      ? [clinic, item.task.owner, `중요도 ${PRIORITY_NAMES[item.task.priority]}`]
      : item.kind === 'next'
        ? [`${dayText(item.visit.day, today)} 방문 때 정한 다음 방문`]
        : [clinic, VISIT_KIND_NAMES[item.visit.kind], item.visit.attendee]
  return (
    <li className="py-3">
      <div className="flex items-start gap-2">
        <span className={CHIP[tone]}>{label}</span>
        <button type="button" onClick={onOpen} className={`${TITLE_BUTTON} text-body wrap-anywhere`}>
          {item.kind === 'next' ? clinic : text}
        </button>
      </div>
      <p className="mt-1 text-caption text-st-muted">{sub.filter(Boolean).join(' · ')}</p>
      {coming ? (
        <div className="mt-1 flex flex-wrap gap-1">
          <button type="button" onClick={() => onBrief(item.clinicId)} className={ds.button.ghostSmall}>
            방문 전 한 장 보기
          </button>
          {item.kind === 'next' ? (
            <button type="button" onClick={() => onNewVisit(item.day, item.clinicId)} className={ds.button.ghostSmall}>
              이 방문 적기
            </button>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}
