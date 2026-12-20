import type { CSSProperties } from 'react'
import type { Viz } from '@/types/statsBoard'
import { fmtNumber } from '../format'
import { Legend, PREV_BG, seriesAt, textWidth } from './Charts'

// 두 줄 막대(stats-compare REQ-12609, design.md §9, 시안 stats-compare의 pair · lines): 위 줄 = 비교할 쪽(회색) · 아래 줄 = 보는 쪽(파랑).
// 모델이 주는 rows는 늘 [비교할 쪽, 보는 쪽] 차례다. 눈금은 두 값을 함께 보고, 값이 없으면(null) 빈 막대에 모델이 준 글(–)이다.
// 작은 카드는 줄마다 이름 ↔ 값 글 아래 얇은 막대(높이 54px), wide(하루의 신환 · 90일초진 · 재진)는 카드 폭으로 이름 | 막대 · 값 글이고 보는 쪽을 종류별 색으로 나눈다.
// 이름 · 값이 보이는 글이라 화면 읽기도 그대로 읽는다(AC-12609.6). 막대 채움은 다른 가로 막대처럼 .gw + 차례 --i

type Pair = Extract<Viz, { kind: 'pair' }>

const fin = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v)
const order = (i: number, extra: CSSProperties) => ({ '--i': i, ...extra }) as CSSProperties
/** 좁은 카드(안쪽 130px쯤)라 다른 해의 하루는 요일을 뺀다: '2025년 12/11 (목)' → '2025년 12/11' */
const thin = (name: string) => (/^\d{4}년/.test(name) ? name.replace(/ \(.\)$/, '') : name)
// 그래도 좁은 카드(1024 너비, 안쪽 130px) 한 줄에 안 들어가는 글(작년 이름 + 네 자리 만원 · 억)은, 카드가 좁을 때만(12rem 미만) 두 줄 모두 값이 막대 옆으로 내려간다.
// 두 줄이 한 격자의 칸을 같이 써서(subgrid) 어느 모양이든 막대 바탕 폭이 같다
const ONE_LINE = 130
const TIGHT = { name: ' @max-[12rem]:col-span-2', text: ' @max-[12rem]:order-last', bar: ' @max-[12rem]:col-span-1 @max-[12rem]:mt-0 @max-[12rem]:self-center' }
const ROOMY = { name: '', text: '', bar: '' }

export function PairBars({ viz }: { viz: Pair }) {
  const last = viz.rows.length - 1
  const top = Math.max(0, ...viz.rows.map((row) => (fin(row.value) ? row.value : 0))) || 1
  // 0보다 크면 아무리 작아도 2%는 보인다
  const widthOf = (value: number | null) => (fin(value) && value > 0 ? `${Math.max(2, (value / top) * 100).toFixed(1)}%` : '0%')
  if (viz.rows.length === 0) return null
  if (viz.wide === true) return <WideBars viz={viz} last={last} widthOf={widthOf} />
  const at = viz.rows.some((row) => textWidth(thin(row.name), 12) + textWidth(row.text, 12) > ONE_LINE) ? TIGHT : ROOMY
  return (
    <div className="@container">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-1.5">
        {viz.rows.map((row, i) => (
          <div
            key={i}
            title={`${row.name} · ${row.text}`}
            className={`col-span-2 grid grid-cols-subgrid items-baseline text-caption whitespace-nowrap ${i === last ? 'text-st-ink-2' : 'text-st-muted'}`}
          >
            <span className={at.name.trim()}>{thin(row.name)}</span>
            <b className={`text-right font-semibold ${i === last ? 'text-st-ink' : 'text-st-ink-2'}${at.text}`}>{row.text}</b>
            <span className={`col-span-2 mt-0.5 block h-1.5 overflow-clip rounded-full bg-st-h0${at.bar}`}>
              <span data-stretch="" className={`gw block h-full rounded-full ${i === last ? 'bg-accent' : PREV_BG}`} style={order(i, { width: widthOf(row.value) })} />
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

// 막대 길이의 바탕 폭은 오른쪽 값 글 자리(pr-24)를 뺀 나머지라, 글이 길어도 두 막대의 비율이 바뀌지 않는다
function WideBars({ viz, last, widthOf }: { viz: Pair; last: number; widthOf: (value: number | null) => string }) {
  const names = viz.legend ?? []
  const lead = viz.rows.slice(0, last).filter((row) => fin(row.value)).map((row) => ({ name: row.name, bg: PREV_BG }))
  return (
    <div>
      {names.length > 0 ? <Legend names={names} lead={lead} /> : null}
      <div className="grid gap-3 pt-2 pb-1">
        {viz.rows.map((row, i) => {
          const parts = (row.parts ?? []).flatMap((value, k) => (fin(value) && value > 0 ? [{ value, k }] : []))
          const split = parts.map(({ value, k }) => `${names[k] ?? ''} ${fmtNumber(value)}`.trim()).join(' · ')
          const fills = parts.length > 0 ? parts.map(({ value, k }) => ({ value, bg: seriesAt(k).bg })) : [{ value: 1, bg: i === last ? 'bg-accent' : PREV_BG }]
          return (
            <div
              key={i}
              title={[`${row.name} · ${row.text}`, split].filter((line) => line !== '').join('\n')}
              className={`grid grid-cols-[112px_minmax(0,1fr)] items-center gap-3 text-caption whitespace-nowrap ${i === last ? 'font-semibold text-st-ink' : 'text-st-muted'}`}
            >
              <span>{row.name}</span>
              <span className="flex items-center gap-2 pr-24">
                <span data-stretch="" className="gw flex h-5.5 flex-none" style={order(i, { width: widthOf(row.value) })}>
                  {fills.map(({ value, bg }, k) => (
                    <span key={k} className={`block h-full ${bg}`} style={{ flex: `${value} 0 0` }} />
                  ))}
                </span>
                <span>{row.text}</span>
                {split !== '' ? <span className="sr-only">{split}</span> : null}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
