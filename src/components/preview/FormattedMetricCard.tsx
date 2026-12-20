'use client'

import type { ComponentProps } from 'react'
import { formatCount } from '@/components/charts/format'
import { useCountUp } from '@/components/ui/CountUp'
import { MetricCard } from '@/components/ui/MetricCard'

type Props = Omit<ComponentProps<typeof MetricCard>, 'value' | 'format'> & {
  value: string | number
  tone?: string
}

// 원·일·%와 결측 기호까지 이미 표시 글로 받은 값은 다시 숫자로 풀지 않는다.
// MetricCard의 글을 받는 자리에서 값과 단위를 한 번만 읽도록 하고, 정수는 공용 세기 효과를 쓴다.
export function FormattedMetricCard({ value, unit, tone = '', ...props }: Props) {
  const count = useCountUp(typeof value === 'number' ? value : 0)
  const text = typeof value === 'number' ? formatCount(count) : value
  return (
    <MetricCard
      {...props}
      value={0}
      format={() => ''}
      unit={
        <>
          <span className={`text-metric font-semibold tabular-nums ${tone}`}>{text}</span>
          {unit}
        </>
      }
    />
  )
}
