import type { CSSProperties, ReactNode } from 'react'
import { CountUp } from './CountUp'
import { ds } from './classes'

// 숫자 카드 (ui-mockb REQ-17201 AC-17201.7, design.md §4, 시안 .metric): 이름 · 값(0에서 한 번 세기) · 단위 · 늘고 준 꼬리표 · 보조 글 · 작은 선.
// 받은 값만 그린다 — 작은 선 자료가 없거나 두 점보다 적으면 작은 선을 그리지 않는다(지어낸 선 없음).
// 마우스 빛은 data-track(PointerGlow), 등장은 data-rise(늦게는 delay ms → --rise-delay), 대표 카드 바탕 빛은 data-featured(globals.css)
type Tone = 'positive' | 'negative' | 'attention' | 'neutral'

type MetricCardProps = {
  label: ReactNode
  value: number
  unit?: ReactNode
  sub?: ReactNode
  delta?: { text: ReactNode; tone: Tone }
  spark?: readonly number[]
  featured?: boolean
  edge?: 'positive' | 'negative' | 'attention'
  delay?: number
  format?: (value: number) => string
  className?: string
  /** 폰 좁은 카드(mobile-ui AC-18701.2): 켜면 768px 미만에서만 METRIC_COMPACT를 덧붙인다. 기본 거짓 = 지금 그대로(컨설팅 · 주소록 · 재고 · 직원) */
  compact?: boolean
}

/**
 * 폰 좁은 카드 덧붙임(mobile-ui REQ-18701 AC-18701.2, design.md §2). 모두 max-md:라 768px 이상 모양은 같다.
 * 이름 한 줄(ds.metric.label이 flex라 block이어야 말줄임) · 숫자 한 단계 작게(--text-metric → --text-heading) · 안 여백 16px ·
 * 작은 선은 떠 있지 않고 숫자 아래 제자리(온 폭)라 숫자와 겹치지 않는다. 대시보드 빈 칸 · 지난주 칸도 같은 값을 쓴다(DailySection)
 */
export const METRIC_COMPACT = {
  card: 'max-md:px-4 max-md:py-4',
  label: 'max-md:block max-md:truncate',
  number: 'max-md:text-heading',
  spark: 'max-md:static max-md:mt-2 max-md:block max-md:h-6 max-md:w-full',
} as const

const SPARK = 'absolute right-[11%] bottom-5.25 h-7.5 w-[36%] overflow-visible text-accent'
const withCompact = (base: string, add: string, compact: boolean) => (compact ? `${base} ${add}` : base)

const DELTA_CHIP: Record<Tone, string> = {
  positive: ds.chip.positive,
  negative: ds.chip.negative,
  attention: ds.chip.warning,
  neutral: ds.chip.neutral,
}

// 작은 선 점: 가로 600 · 세로 200 칸(시안 spark)에 위아래 1씩 여유를 두고 늘인다
function sparkPoints(values: readonly number[]): string {
  const lo = Math.min(...values) - 1
  const hi = Math.max(...values) + 1
  const last = values.length - 1
  return values.map((value, i) => `${Math.round((i / last) * 6000) / 10},${Math.round((200 - ((value - lo) / (hi - lo)) * 200) * 10) / 10}`).join(' ')
}

export function MetricCard({ label, value, unit, sub, delta, spark, featured = false, edge, delay, format, className = '', compact = false }: MetricCardProps) {
  const frame = featured ? ds.metric.featured : edge ? ds.edge[edge] : ds.metric.plain
  const style = delay === undefined ? undefined : ({ '--rise-delay': `${delay}ms` } as CSSProperties)
  const drawn = spark !== undefined && spark.length >= 2 && spark.every(Number.isFinite)

  return (
    <div data-track="" data-rise="" data-featured={featured ? '' : undefined} style={style} className={`${withCompact(ds.metric.card, METRIC_COMPACT.card, compact)} ${frame} ${className}`}>
      <p className={withCompact(ds.metric.label, METRIC_COMPACT.label, compact)}>{label}</p>
      <p data-number="" className={`${withCompact(ds.metric.number, METRIC_COMPACT.number, compact)} ${featured ? ds.metric.numberFeatured : ds.metric.numberPlain}`}>
        <CountUp value={value} format={format} />
        {unit !== undefined ? <small className={ds.metric.unit}>{unit}</small> : null}
        {delta ? <span className={`${DELTA_CHIP[delta.tone]} ml-2 align-middle`}>{delta.text}</span> : null}
      </p>
      {sub !== undefined ? <p className={ds.metric.sub}>{sub}</p> : null}
      {drawn ? (
        <svg aria-hidden="true" viewBox="0 0 600 200" preserveAspectRatio="none" className={withCompact(SPARK, METRIC_COMPACT.spark, compact)}>
          <polyline
            data-draw=""
            pathLength={1}
            points={sparkPoints(spark)}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            style={{ '--draw-at': `${(delay ?? 0) + 150}ms` } as CSSProperties}
          />
        </svg>
      ) : null}
    </div>
  )
}
