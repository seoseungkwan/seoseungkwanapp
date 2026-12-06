'use client'

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { useEscape } from '@/components/library/dialogBits'
import { ds } from '@/components/ui/classes'
import { dayList } from '@/lib/schedule/expand'
import { dayLabel } from '@/lib/schedule/text'
import type { Occurrence } from '@/types/schedule'
import { CloseIcon, PlusIcon } from './icons'
import { look, MonthItem } from './items'

// 월 보기 `+N개 더` 판(spec schedule AC-10107.3, design.md 6절 MorePopover, 승인 시안 ?s=more popHtml).
// 폭 288px, 누른 날 칸 위에 뜬다(판 밖으로 나가지 않게 맞춤). 그날 일정 모두(dayList = byDay 차례),
// [닫기]·판 밖 누름·Esc로 닫히고 [이날 크게 보기] = 그날 일 보기, [이날 일정 추가] = 그날 추가 칸, 일정 = 일정 보기(모두 판을 닫고 부른다).
// `+N개 더` 단추(data-more-day) 누름은 판 밖 누름으로 보지 않는다 — 그 단추가 열고 닫기를 맡는다

export type MorePopoverProps = {
  day: string
  occs: readonly Occurrence[]
  /** 월 보기 판(자리를 잴 바탕). 안에 data-cell="{day}" 칸이 있다 */
  frame: RefObject<HTMLElement | null>
  onClose: () => void
  onOpen: (occ: Occurrence) => void
  onGoDay: (day: string) => void
  onAdd: (day: string) => void
}

export function MorePopover({ day, occs, frame, onClose, onOpen, onGoDay, onAdd }: MorePopoverProps) {
  const box = useRef<HTMLDivElement>(null)
  const latestClose = useRef(onClose)
  useEffect(() => {
    latestClose.current = onClose
  })
  useEscape(onClose, false)

  // 판 밖 누름(시안 document click — 키보드 Enter도 같다). 누른 칸의 일은 그 칸이 그대로 한다
  useEffect(() => {
    const onOutside = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Element) || box.current?.contains(target) || target.closest('[data-more-day]')) return
      latestClose.current()
    }
    document.addEventListener('click', onOutside)
    return () => document.removeEventListener('click', onOutside)
  }, [])

  // 그 날 칸 가운데 위에 띄우고 판 안으로 맞춘다(시안 afterRender)
  useLayoutEffect(() => {
    const root = frame.current
    const pop = box.current
    const cell = root?.querySelector<HTMLElement>(`[data-cell="${day}"]`)
    if (!root || !pop || !cell) return
    const r = root.getBoundingClientRect()
    const c = cell.getBoundingClientRect()
    const left = Math.min(Math.max(2, c.left - r.left + c.width / 2 - pop.offsetWidth / 2), r.width - pop.offsetWidth - 2)
    const top = Math.max(8, Math.min(c.top - r.top + 2, r.height - pop.offsetHeight - 8))
    pop.style.left = `${left}px`
    pop.style.top = `${top}px`
  }, [day, frame])

  const run = (next: () => void) => {
    onClose()
    next()
  }

  return (
    <div ref={box} role="dialog" aria-label={`${dayLabel(day)} 일정`} className={`absolute z-20 grid w-72 gap-1 py-2 pr-2 pl-3 ${ds.layer}`}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-body font-semibold text-ink">{dayLabel(day)}</h3>
        <button type="button" aria-label="닫기" className={look.closeButton} onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      <ul className="-ml-2 grid list-none gap-0.5">
        {dayList(occs, day).map((occ) => (
          <li key={occ.key}>
            <MonthItem occ={occ} size="pop" onOpen={(picked) => run(() => onOpen(picked))} />
          </li>
        ))}
      </ul>
      <div className="mt-1 flex justify-between gap-2 border-t border-line pt-1.5">
        <button type="button" className={look.textButton} onClick={() => run(() => onGoDay(day))}>
          이날 크게 보기
        </button>
        <button type="button" className={look.textButton} onClick={() => run(() => onAdd(day))}>
          <PlusIcon />
          이날 일정 추가
        </button>
      </div>
    </div>
  )
}
