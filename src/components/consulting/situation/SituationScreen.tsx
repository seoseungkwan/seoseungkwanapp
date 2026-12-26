'use client'

import { useMemo, type ReactNode } from 'react'
import { fmtMetric } from '@/lib/consulting/metrics'
import { fourWeeks, summaryOf, type SituationInput, type Total } from '@/lib/consulting/situation'
import { rangeText } from '@/lib/consulting/period'
import { STATUS_NAMES } from '@/lib/consulting/signals'
import type { HealthStatus, MetricId } from '@/types/consulting'
import { Kpi, MetricRow, Panel } from '../parts/cards'
import { LoadState } from '../parts/LoadState'
import { useConsulting } from '../provider'
import { Ahead } from './Ahead'
import { ClinicTable } from './ClinicTable'
import { CommonProblems } from './CommonProblems'
import { TodayCard } from './TodayCard'
import { Urgent } from './Urgent'

// 컨설팅 › 종합상황실(specs/consulting REQ-13210, design.md §16): 맨 위 숫자 → 먼저 볼 의원 · 함께 나타난 문제 · 오늘 할 일 → 의원 전체 표 → 앞으로.
// 셈은 lib/consulting/situation.ts가 하고 여기는 그리기만 한다. 제목(h1)과 왼쪽 메뉴는 ConsultingFrame이 그린다

export function SituationScreen({ today }: { /** 오늘(한국 날짜 YYYY-MM-DD) */ today: string }) {
  return (
    <LoadState>
      <Situation today={today} />
    </LoadState>
  )
}

const ORDER: readonly HealthStatus[] = ['danger', 'watch', 'ok', 'none']

function Situation({ today }: { today: string }) {
  const { clinics, inputs, health, notes, reading, notesFailed } = useConsulting()
  const data = useMemo((): SituationInput => ({ today, clinics, inputs, health, tasks: notes.tasks, visits: notes.visits }), [today, clinics, inputs, health, notes.tasks, notes.visits])
  const sum = useMemo(() => summaryOf(data), [data])
  const weeks = fourWeeks(today)
  // 기록을 아직 모르면 0건이라 하지 않는다
  const noted = !reading.notes && !notesFailed
  const why = notesFailed ? '기록을 읽지 못했어요' : '기록을 불러오는 중이에요'
  return (
    <>
      <Panel title="한눈에" desc={`최근 4주 ${rangeText(weeks.now)} · 그 앞 4주와 견줘요`}>
        <MetricRow cols={6}>
          <Kpi label="관리하는 의원" value={`${sum.total}곳`} sub={ORDER.filter((s) => sum.byStatus[s] > 0).map((s) => `${STATUS_NAMES[s]} ${sum.byStatus[s]}`).join(' · ')} />
          <TotalKpi label="최근 4주 매출" id="revenue" total={sum.revenue} sub={sum.counted < sum.total ? `숫자가 다 있는 ${sum.counted}곳 합계` : undefined} />
          <TotalKpi label="신환" id="fresh" total={sum.fresh} />
          <TotalKpi label="재진" id="back" total={sum.back} />
          <Kpi label="열린 과제" value={noted ? `${sum.openTasks}건` : null} why={why} />
          <Kpi label="늦은 과제" value={noted ? `${sum.lateTasks}건` : null} why={why} sub={sum.lateTasks > 0 ? '기한이 지났어요' : undefined} />
        </MetricRow>
      </Panel>
      <div className="grid grid-cols-3 not-print:max-lg:grid-cols-1 items-start not-print:max-lg:items-stretch gap-4">
        <div className="col-span-2 not-print:max-lg:col-span-1 flex min-w-0 flex-col gap-4">
          <Urgent />
          <CommonProblems />
        </div>
        <TodayCard data={data} noted={noted} why={why} />
      </div>
      <ClinicTable data={data} noted={noted} />
      <Ahead />
    </>
  )
}

function TotalKpi({ label, id, total, sub }: { label: string; id: MetricId; total: Total | null; sub?: ReactNode }) {
  return <Kpi label={label} value={total === null ? null : fmtMetric(id, total.now)} why="두 기간 숫자가 다 있는 의원이 아직 없어요" change={total?.change} sub={[total ? `견준 값 ${fmtMetric(id, total.prev)}` : null, sub].filter(Boolean).join(' · ')} />
}
