'use client'

import { useState, type KeyboardEvent } from 'react'
import { ds } from '@/components/ui/classes'
import { textProblem } from '../parts/fields'
import { blank, dayProblem, FIRST_DAY, LAST_DAY } from './form'

// 표 안에서 바로 고치는 칸(spec consulting AC-13217.2). 고르기는 바꾸는 즉시, 글과 날은 칸을 떠나거나 Enter를 누를 때 저장하고 Esc는 되돌린다

const CELL = 'h-8 min-w-0 rounded-control border border-line-strong bg-surface px-2 text-small text-ink tabular-nums not-disabled:hover:border-muted focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent focus-visible:outline-none aria-invalid:border-negative'
/** 목록에서 기록을 여는 제목 단추 */
export const TITLE_BUTTON = `min-w-0 cursor-pointer rounded-control text-left font-medium text-st-ink underline-offset-3 hover:text-accent hover:underline ${ds.focusRing}`

export function CellSelect<T extends string>({ label, value, options, onPick, className = '' }: { label: string; value: T; options: readonly { id: T; name: string }[]; onPick: (value: T) => void; className?: string }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onPick(e.target.value as T)} className={`${CELL} cursor-pointer ${className}`}>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  )
}

/** Enter = 저장(칸을 떠남), Esc = 되돌림. 한글을 맞추는 중의 Enter는 그대로 둔다 */
const keys = (undo: () => void) => (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.nativeEvent.isComposing) return
  if (e.key === 'Enter') e.currentTarget.blur()
  else if (e.key === 'Escape') undo()
}

export function CellText({ label, value, max, onSave }: { label: string; value: string | null; max: number; onSave: (value: string | null) => void }) {
  const [typing, setTyping] = useState<string | null>(null)
  const problem = typing === null ? null : textProblem(typing)
  const leave = () => {
    if (typing === null || problem !== null) return
    setTyping(null)
    if (blank(typing) !== value) onSave(blank(typing))
  }
  return (
    <span className="inline-grid">
      <input type="text" aria-label={label} aria-invalid={problem !== null || undefined} value={typing ?? value ?? ''} maxLength={max} placeholder="–" onChange={(e) => setTyping(e.target.value)} onBlur={leave} onKeyDown={keys(() => setTyping(null))} className={`${CELL} w-28`} />
      {problem !== null ? (
        <span role="alert" className={ds.fieldError}>
          {problem}
        </span>
      ) : null}
    </span>
  )
}

export function CellDate({ label, value, onSave }: { label: string; value: string | null; onSave: (value: string | null) => void }) {
  const [typing, setTyping] = useState<string | null>(null)
  const leave = (input: HTMLInputElement) => {
    if (typing === null) return
    setTyping(null)
    const next = typing || null
    // 덜 적은 날이나 못 쓰는 해는 저장하지 않고 전 값으로 돌아간다
    if (input.validity.badInput || dayProblem(next) !== null || next === value) return
    onSave(next)
  }
  return <input type="date" aria-label={label} value={typing ?? value ?? ''} min={FIRST_DAY} max={LAST_DAY} onChange={(e) => setTyping(e.target.value)} onBlur={(e) => leave(e.currentTarget)} onKeyDown={keys(() => setTyping(null))} className={`${CELL} w-36`} />
}
