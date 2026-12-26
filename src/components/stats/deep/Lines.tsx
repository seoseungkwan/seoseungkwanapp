'use client'

import { useMemo, useState } from 'react'
import type { DeepDay, Measure } from '@/lib/revenue/deep/days'
import { rollOf, shiftOf } from '@/lib/revenue/deep/shift'
import { dayText } from '@/lib/revenue/deep/talk'
import { useFitWidth } from '../board/viz/chartWidth'
import { DeepCard, levelName, levelText, MEASURES, measureText, monthText, NONE, NOTE, signedRate } from './parts'

// 언제부터 달라졌나 · 계절을 뺀 흐름(spec stats-deep REQ-20905): 선 하나씩. 마우스를 대면 그 점의 숫자가 그림 오른쪽 위 글로 나온다

/** PC 그림 폭. 폰 · 태블릿에서 칸이 더 좁으면 칸 폭으로 짠다(글자가 줄지 않게, phone-text AC-21704.10) */
const FULL = 600
const H = 190
const TOP = 24
const BOTTOM = 22
const SIDE = 6

type Point = { key: string; name: string; tick: string; value: number | null }
/** 달라진 때: at번째 점부터 뒤. before · after = 앞뒤 평균 */
type Mark = { at: number; name: string; before: number; after: number }

function LineChart({ label, points, zero, mark, text }: { label: string; points: readonly Point[]; zero: boolean; mark?: Mark; text: (value: number) => string }) {
  const [over, setOver] = useState<number | null>(null)
  const { width: W, ref } = useFitWidth(FULL)
  const real = points.flatMap(({ value }, i) => (value === null ? [] : [{ i, value }]))
  const max = Math.max(...real.map(({ value }) => value))
  const least = Math.min(...real.map(({ value }) => value))
  // 0부터가 아니면 위아래에 조금 틈을 둔다
  const room = (max - least || max || 1) * 0.15
  const [low, high] = zero ? [0, max || 1] : [least - room, max + room]
  const step = (W - SIDE * 2) / Math.max(1, points.length - 1)
  const x = (i: number) => SIDE + step * i
  const y = (value: number) => TOP + (H - TOP - BOTTOM) * (1 - (value - low) / (high - low))
  // 값이 없는 점에서 선을 끊는다
  const line = real.map(({ i, value }, k) => `${k > 0 && real[k - 1]!.i === i - 1 ? 'L' : 'M'}${x(i).toFixed(1)},${y(value).toFixed(1)}`).join('')
  const at = over ?? real[real.length - 1]!.i
  const shown = points[at]!
  const edge = mark === undefined ? 0 : x(mark.at) - step / 2
  const right = edge > W / 2
  return (
    <svg ref={ref} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="block h-auto w-full" onMouseLeave={() => setOver(null)}>
      <line x1={SIDE} x2={W - SIDE} y1={H - BOTTOM} y2={H - BOTTOM} className="text-st-line-2" stroke="currentColor" />
      {mark !== undefined && (
        <g strokeDasharray="4 4" strokeWidth="1.5">
          <line x1={SIDE} x2={edge} y1={y(mark.before)} y2={y(mark.before)} className="text-st-muted" stroke="currentColor" />
          <line x1={edge} x2={W - SIDE} y1={y(mark.after)} y2={y(mark.after)} className="text-st-muted" stroke="currentColor" />
          <line x1={edge} x2={edge} y1={TOP} y2={H - BOTTOM} className="text-st-warn-ink" stroke="currentColor" />
          <text x={right ? edge - 6 : edge + 6} y={H - BOTTOM - 8} textAnchor={right ? 'end' : 'start'} fontSize="12" className="font-semibold text-st-warn-ink" fill="currentColor">
            {mark.name}
          </text>
        </g>
      )}
      <path d={line} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" className="text-accent" />
      {points.map(({ key, tick }, i) =>
        tick === '' ? null : (
          <text key={key} x={x(i)} y={H - 5} textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'} fontSize="11" className="text-st-muted" fill="currentColor">
            {tick}
          </text>
        ),
      )}
      {shown.value !== null && <circle cx={x(at)} cy={y(shown.value)} r="4" className="text-accent" fill="currentColor" />}
      <text x={W - SIDE} y={12} textAnchor="end" fontSize="12" className="font-semibold text-st-ink" fill="currentColor">
        {`${shown.name} ${shown.value === null ? NONE : text(shown.value)}`}
      </text>
      {points.map(({ key }, i) => (
        <rect key={key} x={x(i) - step / 2} y={0} width={step} height={H} fill="transparent" onMouseEnter={() => setOver(i)} />
      ))}
    </svg>
  )
}

type Props = { days: readonly DeepDay[]; end: string; measure: Measure; gaps: boolean }
const nameOf = (measure: Measure) => MEASURES.find(({ id }) => id === measure)!.name
const BIG = 'text-body font-semibold break-keep text-st-ink'

export function ShiftCard({ days, end, measure, gaps }: Props) {
  const { weeks, found, why } = useMemo(() => shiftOf(days, end, measure, gaps), [days, end, measure, gaps])
  const points = weeks.map(({ start, value }, i): Point => {
    const month = Number(start.slice(5, 7))
    const turned = i > 0 && Number(weeks[i - 1]!.start.slice(5, 7)) !== month
    return { key: start, name: `${dayText(start)} 주`, tick: turned && month % 2 === 1 ? `${month}월` : '', value }
  })
  const mark = found === null ? undefined : { at: weeks.findIndex(({ start }) => start === found.week), name: `${dayText(found.week)} 주부터`, before: found.before, after: found.after }
  return (
    <DeepCard title="언제부터 달라졌나" desc={`최근 52주 · 주마다 ${levelName(measure)}${measure === 'fee' ? '' : ` ${nameOf(measure)}`}`}>
      <p className={BIG}>
        {found !== null
          ? `${dayText(found.week)} 주부터 ${levelName(measure)} ${levelText(found.before, measure)} → ${levelText(found.after, measure)}(${signedRate(found.pct)})`
          : why === 'none'
            ? '뚜렷하게 달라진 때가 없어요'
            : '12주가 모이면 보여요'}
      </p>
      {why !== 'short' && (
        <div className="mt-3">
          <LineChart label={`주마다 ${levelName(measure)} 선`} points={points} zero mark={mark} text={(value) => levelText(value, measure)} />
        </div>
      )}
      <p className={`mt-2 ${NOTE}`}>앞뒤가 10% 넘게 갈리고, 주마다 흔들리는 것보다 뚜렷할 때만 알려요.</p>
    </DeepCard>
  )
}

export function RollCard({ days, end, measure, gaps }: Props) {
  const { points, change } = useMemo(() => rollOf(days, end, measure, gaps), [days, end, measure, gaps])
  const shown = points.map(({ month, value }, i): Point => ({ key: month, name: `${monthText(month)}까지`, tick: i % 3 === 0 ? `${month.slice(2, 4)}.${Number(month.slice(5, 7))}` : '', value }))
  return (
    <DeepCard title="계절을 뺀 흐름" desc={measure === 'fee' ? '달마다 그달까지 12달을 묶은 한 번 평균 진료비' : `달마다 그달까지 12달 ${nameOf(measure)} 합`}>
      {change === null ? (
        <p className={BIG}>2년 치가 모이면 보여요</p>
      ) : (
        <>
          <p className={BIG}>{`${measureText(change.from, measure)} → ${measureText(change.to, measure)}${change.pct === null ? '' : `(${signedRate(change.pct)})`}`}</p>
          <div className="mt-3">
            <LineChart label="12달씩 묶은 흐름 선" points={shown} zero={false} text={(value) => measureText(value, measure)} />
          </div>
        </>
      )}
      <p className={`mt-2 ${NOTE}`}>
        늘 12달을 묶어서 계절이나 명절 때문에 오르내리는 것이 빠져요.
        {change !== null && ` ${monthText(change.fromMonth)}까지 12달과 ${monthText(change.toMonth)}까지 12달을 견줬어요.`}
      </p>
    </DeepCard>
  )
}
