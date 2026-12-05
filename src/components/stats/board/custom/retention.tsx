import { useId } from 'react'
import type { TableModel } from '@/types/statsBoard'
import type { CustomMap, CustomProps } from './index'

// 재방문·이탈 탭 특수 부품(spec stats-board design.md §1 Viz 'custom'). 36 환자 흐름표: 달마다 위로 계속 다니는 · 돌아온 · 새로 온,
// 아래로 끊긴 환자를 한 눈금으로 쌓는다. 집계 중인 마지막 달은 흐리게 + 빗금. 숫자는 막대 제목(마우스를 올리면)과 카드 표에 있다.
// 자료 모양이 틀리면 fallback 표를 그린다(받는 HTML도 그 표를 그린다)

type FlowData = { labels: string[]; stay: number[]; back: number[]; fresh: number[]; lost: number[]; partialLast: boolean }

const PARTS = [
  { key: 'stay', name: '계속 다니는', fill: 'fill-accent', dot: 'bg-accent' },
  { key: 'back', name: '돌아온', fill: 'fill-current text-st-ret', dot: 'bg-st-ret' },
  { key: 'fresh', name: '새로 온', fill: 'fill-current text-st-up', dot: 'bg-st-up' },
] as const
const LOST = { name: '끊긴', fill: 'fill-negative', dot: 'bg-negative' }

const COL = 48 // 달 한 칸 너비
const BAR = 26
const PLOT = 150 // 막대 높이(위 + 아래)
const TOP = 8
const LABEL = 20

const counts = (value: unknown, length: number): value is number[] =>
  Array.isArray(value) && value.length === length && value.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)

function isFlow(value: unknown): value is FlowData {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  const labels = v.labels
  if (!Array.isArray(labels) || labels.length === 0 || !labels.every((label) => typeof label === 'string')) return false
  return ['stay', 'back', 'fresh', 'lost'].every((key) => counts(v[key], labels.length)) && typeof v.partialLast === 'boolean'
}

function FallbackTable({ table }: { table: TableModel }) {
  return (
    <table className="w-full text-small tabular-nums">
      <thead>
        <tr>
          {table.head.map((head) => (
            <th key={head} className="px-2 py-1 text-left font-semibold text-muted">
              {head}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {table.rows.map((row, i) => (
          <tr key={i} className="border-t border-line">
            {row.map((value, j) => (
              <td key={j} className={`px-2 py-1 ${table.lefts.includes(j) ? 'text-left' : 'text-right'}`}>
                {value ?? '–'}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function FlowBars({ data, fallback }: CustomProps) {
  const hatch = `c36-hatch-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  if (!isFlow(data)) return <FallbackTable table={fallback} />
  const { labels, lost, partialLast } = data
  const up = labels.map((_, i) => data.stay[i]! + data.back[i]! + data.fresh[i]!)
  const maxUp = Math.max(1, ...up)
  const maxDown = Math.max(1, ...lost)
  const scale = PLOT / (maxUp + maxDown)
  const zero = TOP + maxUp * scale
  const width = labels.length * COL
  const height = TOP + PLOT + LABEL + 4
  return (
    <div className="flex flex-col gap-2">
      <svg role="img" aria-label="환자 흐름" viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" preserveAspectRatio="xMidYMid meet">
        <defs>
          <pattern id={hatch} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" className="stroke-surface" strokeWidth="2" />
          </pattern>
        </defs>
        <line x1="0" x2={width} y1={zero} y2={zero} className="stroke-line-strong" strokeWidth="1" />
        {labels.map((label, i) => {
          const x = i * COL + (COL - BAR) / 2
          const partial = partialLast && i === labels.length - 1
          let y = zero
          const segments = PARTS.map((part) => {
            const h = data[part.key][i]! * scale
            y -= h
            return { key: part.key, y, h, fill: part.fill }
          })
          const down = lost[i]! * scale
          return (
            <g key={label} data-month={label} data-partial={partial ? 'true' : undefined} opacity={partial ? 0.55 : 1}>
              <title>{`${label}: 새로 온 ${data.fresh[i]}명 · 돌아온 ${data.back[i]}명 · 계속 다니는 ${data.stay[i]}명 · 끊긴 ${lost[i]}명`}</title>
              {segments.map((s) => (
                <rect key={s.key} x={x} y={s.y} width={BAR} height={s.h} className={s.fill} />
              ))}
              <rect x={x} y={zero} width={BAR} height={down} className={LOST.fill} />
              {partial && <rect x={x} y={zero - up[i]! * scale} width={BAR} height={up[i]! * scale + down} fill={`url(#${hatch})`} />}
              <text x={i * COL + COL / 2} y={TOP + PLOT + LABEL} textAnchor="middle" className="fill-muted text-caption">
                {label}
              </text>
            </g>
          )
        })}
      </svg>
      <div className="flex flex-wrap gap-3 text-caption text-muted">
        {[...PARTS, LOST].map((part) => (
          <span key={part.name} className="inline-flex items-center gap-1">
            <i aria-hidden="true" className={`inline-block size-2 rounded-full ${part.dot}`} />
            <span>{part.name}</span>
          </span>
        ))}
      </div>
    </div>
  )
}

export const CUSTOM: CustomMap = { 'c36:flow': FlowBars }
