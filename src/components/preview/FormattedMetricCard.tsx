'use client'

import type { ComponentProps } from 'react'
import { formatCount } from '@/components/charts/format'
import { useCountUp } from '@/components/ui/CountUp'
import { MetricCard } from '@/components/ui/MetricCard'

type Props = Omit<ComponentProps<typeof MetricCard>, 'value' | 'format'> & {
  value: string | number
  tone?: string
  /** 좁은 칸에서도 숫자가 칸 밖으로 나오지 않게 맞춘다(phone-text AC-21701.4): 폰은 한 단계 작게, 긴 금액은 작게 + '억' 뒤에서만 줄바꿈 */
  fit?: boolean
}

const LONG = 9
/** 아홉 글자 이상인 금액(26억 4,632만 원) */
export const longMetric = (value: string | number) => typeof value === 'string' && value.length >= LONG

/** '26억 4,632만 원'은 '억' 뒤에서만 줄이 바뀐다. 억이 없으면 한 줄 */
function inParts(text: string) {
  const cut = text.indexOf('억 ') + 1
  if (cut === 0) return <span className="whitespace-nowrap">{text}</span>
  return (
    <>
      <span className="whitespace-nowrap">{text.slice(0, cut)}</span> <span className="whitespace-nowrap">{text.slice(cut + 1)}</span>
    </>
  )
}

// 원·일·%와 결측 기호까지 이미 표시 글로 받은 값은 다시 숫자로 풀지 않는다.
// MetricCard의 글을 받는 자리에서 값과 단위를 한 번만 읽도록 하고, 정수는 공용 세기 효과를 쓴다.
export function FormattedMetricCard({ value, unit, tone = '', fit = false, ...props }: Props) {
  const count = useCountUp(typeof value === 'number' ? value : 0)
  const text = typeof value === 'number' ? formatCount(count) : value
  const long = fit && longMetric(value)
  const size = !fit ? 'text-metric' : long ? 'text-heading whitespace-normal not-print:max-md:text-title' : 'text-metric not-print:max-md:text-title'
  return (
    <MetricCard
      {...props}
      value={0}
      format={() => ''}
      unit={
        <>
          <span className={`${size} font-semibold tabular-nums ${tone}`}>{long ? inParts(String(text)) : text}</span>
          {unit}
        </>
      }
    />
  )
}
