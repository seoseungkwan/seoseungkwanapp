'use client'

import type { ReactNode } from 'react'
import { changeOf, fmtMetric, METRICS, metricOf } from '@/lib/consulting/metrics'
import type { Sum } from '@/lib/consulting/period'
import type { ClinicInput, MetricId } from '@/types/consulting'
import { Kpi, KpiRow, Panel } from '../parts/cards'
import { sameDays } from './calc'
import { fullWon, Notes } from './common'

// 한눈에(AC-13211.1): 매출 · 문 연 날 · 하루 평균 내원 · 1회 진료비 · 신환 · 재진을 견준 때와 함께.
// 하루 평균으로 맞추면 매출 · 신환 · 재진을 '하루 평균 × 견준 때의 문 연 날'로 바꿔 쉬는 날 수가 다른 것을 지운다(보정).
// 1회 진료비는 만 원 아래도 중요해 원까지 다 적는다

const IDS = ['revenue', 'openDays', 'visitsPerDay', 'perVisit', 'fresh', 'back'] as const
const isAdded = (id: MetricId): id is 'revenue' | 'fresh' | 'back' => id === 'revenue' || id === 'fresh' || id === 'back'
const textOf = (id: MetricId, value: number) => (id === 'perVisit' ? fullWon(value) : fmtMetric(id, value))

type Props = { input: ClinicInput; now: Sum; prev: Sum | null; prevWhy: string | null; same: boolean; label: string }

export function GlancePanel({ input, now, prev, prevWhy, same, label }: Props) {
  const cell = (id: (typeof IDS)[number]): ReactNode => {
    const metric = METRICS[id]
    const real = metricOf(id, input, now.range, now)
    const past = prev === null ? null : metricOf(id, input, prev.range, prev)
    const before = past === null || past.value === null ? null : past.value
    const common = { label: metric.name, help: metric.plain }
    if (real.value === null) return <Kpi key={id} {...common} value={null} why={real.why} />
    const was = before === null ? null : `견준 값 ${textOf(id, before)}`
    if (same && isAdded(id)) {
      const fitted = sameDays(id, now, prev)
      if (fitted === null) return <Kpi key={id} {...common} value={null} why="견줄 때의 문 연 날을 몰라서 맞출 수 없어요" />
      return (
        <Kpi
          key={id}
          {...common}
          value={textOf(id, fitted.value)}
          basis="adjusted"
          change={changeOf(id, fitted.value, before)}
          sub={[was, `문 연 날 ${fitted.days}일로 맞춤`, `실제 ${textOf(id, real.value)}`].filter(Boolean).join(' · ')}
        />
      )
    }
    return <Kpi key={id} {...common} value={textOf(id, real.value)} basis="actual" change={changeOf(id, real.value, before)} sub={was ?? undefined} />
  }
  return (
    <Panel title="한눈에" desc={label}>
      <KpiRow cols={3}>{IDS.map(cell)}</KpiRow>
      <Notes
        lines={[
          prevWhy,
          now.missing > 0 && `이 기간에 숫자가 빠진 날이 ${now.missing}일 있어요. 그만큼 매출과 내원이 낮게 보여요.`,
          prev !== null && prev.missing > 0 && `견줄 기간에 숫자가 빠진 날이 ${prev.missing}일 있어요.${same ? '' : ' ‘하루 평균으로 맞춤’으로 견주는 것이 더 맞아요.'}`,
          now.roughDays > 0 && `매출 가운데 ${now.roughDays}일은 참고 금액이에요. 미납과 할인을 빼지 못한 값이에요.`,
          same && '맞춘 값은 하루 평균에 견준 때의 문 연 날 수를 곱한 값이에요. 문 연 날 · 하루 평균 내원 · 1회 진료비는 맞추지 않아도 그대로 견줄 수 있어요.',
        ]}
      />
    </Panel>
  )
}
