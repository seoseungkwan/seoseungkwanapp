import type { ReactNode } from 'react'
import { Viz } from '@/components/stats/board/viz/Viz'
import type { NumUnit } from '@/types/statsBoard'
import { PLAIN } from '../analysis/common'

// 발표 장 하나의 틀과 열두 달 흐름 그림. 미리 보기 · 발표 화면 · A4가 같은 것을 그린다(data-board-card = 쪽 사이에서 안 잘림)

export type SlideDef = { id: string; name: string; node: ReactNode }

export function Slide({ title, desc, children }: { title: string; desc?: ReactNode; children: ReactNode }) {
  return (
    <section data-paper="" aria-label={title} data-board-card className="min-w-0 rounded-st bg-surface p-8 shadow-st-card">
      <h2 className="text-st-22 leading-8 font-semibold text-st-ink">{title}</h2>
      {desc ? <p className="mt-1 text-small text-st-muted">{desc}</p> : null}
      <div className="mt-5">{children}</div>
    </section>
  )
}

/** 달마다 한 값의 막대. 모르는 달은 비운다 */
export function MonthBars({ title, months, values, unit }: { title: string; months: readonly string[]; values: readonly (number | null)[]; unit: NumUnit }) {
  if (values.every((v) => v === null)) return <p className="text-small text-st-ink-2">{title}은 달마다 저장된 숫자가 없어요.</p>
  return (
    <div className="min-w-0">
      <h3 className="text-small font-medium text-st-ink-2">
        {title}
        {unit === '만원' ? <span className="text-st-muted"> (만 원)</span> : null}
      </h3>
      <Viz viz={{ kind: 'bars', labels: months.map((m) => `${Number(m.slice(5))}월`), values: [...values], unit, partialLast: false }} size="M" ctx={PLAIN} mode="stats" readOnly />
    </div>
  )
}
