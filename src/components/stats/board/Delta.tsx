import type { Delta as DeltaValue } from '@/types/statsBoard'
import { deltaView } from './format'

// 증감 한 모양(stats-board AC-10004.3, design.md §8 'Delta: 하나만 남긴다'): ▲/▼ 화살표는 꾸밈(aria-hidden)이고 방향은 화면 읽기 글(숫자 뒤 '늘어남' · '줄어듦')로 준다.
// 좋아진 쪽 초록(positive) · 나빠진 쪽 주황(negative) · 같음 st-ink-2. 글자 크기 · 굵기는 놓는 자리가 className으로 준다
// now = 그 칸 큰 숫자 값 — 비율 변화는 '앞%→이번%'로 그린다(AC-10034.6)

const TONE = { good: 'text-positive', bad: 'text-negative', flat: 'text-st-ink-2' } as const

export function Delta({ delta, now, className }: { delta: DeltaValue; now?: number | null; className?: string }) {
  const view = deltaView(delta, now)
  if (view === null) return null
  const cls = [TONE[view.tone], 'whitespace-nowrap', className].filter(Boolean).join(' ')
  if (view.dir === 'flat') return <span className={cls}>{view.text}</span>
  return (
    <span className={cls}>
      <span aria-hidden="true">{view.arrow}</span>
      {view.text.slice(view.arrow.length)}
      <span className="sr-only">{view.sr}</span>
    </span>
  )
}
