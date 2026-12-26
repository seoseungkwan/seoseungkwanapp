'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { addDays } from '@/lib/analytics/dates'
import { compareRangeOf, quickRanges, rangeText } from '@/lib/consulting/period'
import type { Compare } from '@/types/consulting'
import { useConsulting } from '../provider'
import { StatusBadge } from './cards'

// 의원 고르기(찾기 + 상태)와 기간 고르기(빠른 단추 · 직접 · 견줄 때). 고른 것은 틀(provider)이 쥐어 화면을 옮겨도 남는다(spec consulting AC-13209.1 · AC-13206.1)

const BACK_DAYS = 799 // 읽을 수 있는 가장 먼 날

export function ClinicPicker() {
  const { clinics, health, picked, pick, failed } = useConsulting()
  const [open, setOpen] = useState(false)
  const [find, setFind] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const listId = useId()
  useEffect(() => {
    if (!open) return
    const away = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])
  if (picked === null) return null
  const word = find.trim()
  const shown = clinics.filter((c) => `${c.name} ${c.region}`.includes(word))
  const close = () => {
    setOpen(false)
    setFind('')
    button.current?.focus()
  }
  const choose = (id: string) => {
    pick(id)
    close()
  }
  const badge = (id: string) => (failed.includes(id) ? <span className={ds.chip.negative}>못 읽음</span> : health[id] ? <StatusBadge status={health[id].status} /> : null)
  return (
    <div ref={box} className="relative" onKeyDown={(e) => e.key === 'Escape' && open && close()}>
      <button ref={button} type="button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((now) => !now)} className={`${ds.button.secondary} min-w-56`}>
        <span className="flex flex-1 items-center gap-2">
          <span className="font-semibold">{picked.name}</span>
          {badge(picked.id)}
        </span>
        <Icon name="chev" className="shrink-0" />
      </button>
      {open ? (
        <div className={`absolute top-full left-0 z-20 mt-1 w-80 not-print:max-md:max-w-[calc(100vw-32px)] p-2 ${ds.layer}`}>
          <input
            type="search"
            autoFocus
            aria-label="의원 찾기"
            placeholder="의원 이름 · 지역으로 찾기"
            value={find}
            onChange={(e) => setFind(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && shown[0]) choose(shown[0].id)
            }}
            className={ds.input}
          />
          <ul role="listbox" id={listId} aria-label="의원" className="mt-2 list-none max-h-80 overflow-y-auto">
            {shown.map((c) => (
              <li key={c.id} role="option" aria-selected={c.id === picked.id} tabIndex={0} onClick={() => choose(c.id)} onKeyDown={(e) => e.key === 'Enter' && choose(c.id)} className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-control px-3 text-body hover:bg-canvas ${ds.focusRing} ${c.id === picked.id ? 'font-semibold text-accent-strong' : 'text-ink'}`}>
                <span className="min-w-0 flex-1">{c.name}</span>
                <span className="text-caption text-muted">{c.region}</span>
                {badge(c.id)}
              </li>
            ))}
          </ul>
          {shown.length === 0 ? <p className="px-3 py-2 text-small text-muted">찾는 의원이 없어요</p> : null}
        </div>
      ) : null}
    </div>
  )
}

const COMPARES = [
  { id: 'prev', name: '바로 앞 기간과' },
  { id: 'yoy', name: '작년 같은 때와' },
  { id: 'custom', name: '직접 고른 때와' },
] as const

/** 화면 위 줄에 두는 고르기 칸(글 폭만큼) */
export function PickSelect({ label, value, options, onPick }: { label: string; value: string; options: readonly { id: string; name: string }[]; onPick: (id: string) => void }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onPick(e.target.value)} className={`${DATE} max-w-60 cursor-pointer`}>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  )
}

const DATE = 'h-9 rounded-control border border-line-strong bg-surface px-2 text-small text-ink tabular-nums not-disabled:hover:border-muted focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent focus-visible:outline-none'

export function PeriodPicker({ compare = true }: { compare?: boolean }) {
  const { today, period, setPeriod } = useConsulting()
  const { range } = period
  const min = addDays(today, -BACK_DAYS)
  const max = addDays(today, -1)
  // 뒤집힌 날짜는 같은 하루로 맞춘다
  const edit = (side: 'from' | 'to', day: string, now: { from: string; to: string }) => {
    if (day < min || day > max) return null
    const next = { ...now, [side]: day }
    return next.from <= next.to ? next : { from: day, to: day }
  }
  const inputs = (now: { from: string; to: string }, names: [string, string], set: (next: { from: string; to: string }) => void) => (
    <span className="inline-flex items-center gap-1">
      {(['from', 'to'] as const).map((side, i) => (
        <span key={side} className="inline-flex items-center gap-1">
          {i === 1 ? <span aria-hidden="true">~</span> : null}
          <input
            type="date"
            aria-label={names[i]}
            min={min}
            max={max}
            value={now[side]}
            onChange={(e) => {
              const next = edit(side, e.target.value, now)
              if (next) set(next)
            }}
            className={DATE}
          />
        </span>
      ))}
    </span>
  )
  const setCompare = (kind: Compare['kind']) => setPeriod({ range, compare: kind === 'custom' ? { kind, range: compareRangeOf(range, { kind: 'prev' }, today) } : { kind } })
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-small text-st-ink-2">
      <div role="group" aria-label="기간" className="inline-flex shrink-0 not-print:max-md:shrink not-print:max-md:flex-wrap overflow-clip rounded-control border border-line-strong bg-surface">
        {quickRanges(today).map((q) => {
          const on = q.range.from === range.from && q.range.to === range.to
          return (
            <button key={q.id} type="button" aria-pressed={on} onClick={() => setPeriod({ ...period, range: q.range })} className={`${ds.segment.button} whitespace-nowrap ${on ? ds.segment.on : ds.segment.off}`}>
              {q.name}
            </button>
          )
        })}
      </div>
      {inputs(range, ['첫날', '끝날'], (next) => setPeriod({ ...period, range: next }))}
      {compare ? (
        <span className="inline-flex flex-wrap items-center gap-2">
          <select aria-label="견줄 때" value={period.compare.kind} onChange={(e) => setCompare(e.target.value as Compare['kind'])} className={`${DATE} cursor-pointer`}>
            {COMPARES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {period.compare.kind === 'custom' ? (
            inputs(period.compare.range, ['견줄 첫날', '견줄 끝날'], (next) => setPeriod({ range, compare: { kind: 'custom', range: next } }))
          ) : (
            <span className="text-st-muted tabular-nums">{rangeText(compareRangeOf(range, period.compare, today))}</span>
          )}
        </span>
      ) : null}
    </div>
  )
}
