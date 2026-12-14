'use client'

import { useLayoutEffect, useRef } from 'react'
import { ds } from '@/components/ui/classes'

// 그래프 말풍선(specs/cashbook AC-13508.5, design.md §6, 시안 .tip). 부모(position: relative) 위쪽 4px에 뜨고 x에 가운데를 맞추되 부모 양 끝에서 넘치지 않는다.
// 같은 숫자를 막대 · 점의 aria-label이 이미 말하므로 초점을 받지 않고, 마우스를 가리지 않게 누름도 지나간다

const MARK = { in: 'bg-accent', out: 'bg-warning' } as const

type TipProps = {
  /** 부모 왼쪽에서 잰 가운데 자리(px) */
  x: number
  title: string
  /** tone을 주면 이름 앞에 그래프와 같은 색 네모: in = 들어온 돈, out = 나간 돈 */
  rows: readonly { name: string; value: string; tone?: 'in' | 'out' }[]
}

export function Tip({ x, title, rows }: TipProps) {
  const box = useRef<HTMLDivElement>(null)
  // 글 길이에 따라 폭이 달라져 그린 뒤 잰다. 화면에 보이기 전이라 흔들리지 않는다
  useLayoutEffect(() => {
    const el = box.current
    if (!el?.parentElement) return
    const room = el.parentElement.clientWidth - el.offsetWidth
    el.style.left = `${Math.max(0, Math.min(room, x - el.offsetWidth / 2))}px`
  })
  return (
    <div ref={box} role="tooltip" className={`pointer-events-none absolute top-1 left-0 z-20 grid min-w-44 gap-0.5 px-3 py-2 text-caption whitespace-nowrap ${ds.layer}`}>
      <p className="mb-0.5 font-semibold text-ink">{title}</p>
      {rows.map((row) => (
        <p key={row.name} className="flex justify-between gap-4 text-ink-2">
          <span className="inline-flex items-center gap-1.5">
            {row.tone ? <span aria-hidden="true" className={`size-2 rounded-[2px] ${MARK[row.tone]}`} /> : null}
            {row.name}
          </span>
          <span className="tabular-nums">{row.value}</span>
        </p>
      ))}
    </div>
  )
}
