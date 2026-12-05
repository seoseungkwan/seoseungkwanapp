import type { ItemSize, Viz } from '@/types/statsBoard'

// 쉬운 문장 그림(stats-board REQ-10035 AC-10035.1, design.md §20): 줄마다 앞 작은 점(좋음 positive · 나쁨 negative · 없음 muted, 꾸밈)과 13px 글,
// sub가 있으면 그 아래 12px 흐린 글, 줄 사이 10px. S 크기는 첫 줄 글만(sub 없음), 줄이 없으면 그리지 않는다. 받는 HTML · 보고 미리 보기도 이 부품이다

type Sentences = Extract<Viz, { kind: 'sentences' }>

const DOT = { good: 'bg-positive', bad: 'bg-negative', none: 'bg-st-muted' } as const

export function SentencesBlock({ viz, size }: { viz: Sentences; size: ItemSize }) {
  const rows = size === 'S' ? viz.rows.slice(0, 1) : viz.rows
  if (rows.length === 0) return null
  const small = size === 'S'
  return (
    // 줄 사이 10px = 간격 단계 2(8px) + 줄마다 위아래 1px(간격 단계에 10px이 없음)
    <div className="grid gap-2">
      {rows.map((row, i) => (
        <div key={`${i}:${row.text}`} data-testid="sentence-row" className="flex items-start gap-2 py-px">
          <span aria-hidden="true" data-part="dot" className={`mt-1.5 size-1.5 flex-none rounded-full ${DOT[row.tone ?? 'none']}`} />
          <div className="min-w-0">
            <p data-part="text" className="text-small text-st-ink-2 [overflow-wrap:anywhere]">
              {row.text}
            </p>
            {!small && row.sub !== null && row.sub !== '' ? <p className="mt-0.5 text-caption text-st-muted [overflow-wrap:anywhere]">{row.sub}</p> : null}
          </div>
        </div>
      ))}
    </div>
  )
}
