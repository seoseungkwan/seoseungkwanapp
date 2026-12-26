'use client'

import { useMemo, useState } from 'react'
import { Viz } from '@/components/stats/board/viz/Viz'
import { longDate } from '@/components/stats/sections/parts'
import { changeOf, fmtMetric } from '@/lib/consulting/metrics'
import type { ClinicInput, TimeUnit } from '@/types/consulting'
import type { DateRange } from '@/types/dates'
import { ChangeText, Empty, Panel, Segment, SubTitle } from '../parts/cards'
import { ScreenTable } from '../parts/DataTable'
import { Loading, Retry } from '../parts/LoadState'
import type { LongState } from '../provider'
import { flowOf } from './calc'
import { Notes, PLAIN, toMan } from './common'

// 흐름(AC-13211.2): 일 · 주 · 월 · 연 단위 매출 · 내원과 작년 같은 때 선. 문을 안 연 칸 · 숫자가 없는 칸은 0으로 그리지 않고 비운다.
// 고른 기간이 짧으면 앞으로 더 길게 그려 흐름이 보이게 한다

const UNITS: readonly { id: TimeUnit; name: string }[] = [
  { id: 'day', name: '일' },
  { id: 'week', name: '주' },
  { id: 'month', name: '월' },
  { id: 'year', name: '연' },
]
const COUNT: Record<TimeUnit, string> = { day: '일이에요', week: '주예요', month: '달이에요', year: '년이에요' }
const LOOKS = [
  { id: 'chart', name: '그림' },
  { id: 'table', name: '표' },
] as const
const PAST = '작년 같은 때'

type Props = { input: ClinicInput; range: DateRange; same: boolean; long: LongState; onRetry: () => void }

export function FlowPanel({ input, range, same, long, onRetry }: Props) {
  const [unit, setUnit] = useState<TimeUnit>('day')
  const [look, setLook] = useState<'chart' | 'table'>('chart')
  const flow = useMemo(() => flowOf(input, range, unit, same), [input, range, unit, same])
  const { points } = flow
  const lead = same ? '하루 평균 ' : ''
  const ids = same ? (['revenuePerDay', 'visitsPerDay'] as const) : (['revenue', 'visits'] as const)
  /** 숫자가 빠진 칸의 합은 작년과 견주지 않는다(하루 평균으로 맞추면 견준다) */
  const holeIn = (p: (typeof points)[number]) => !same && p.now.missing + p.past.missing > 0
  const chart = (title: string, key: 'revenue' | 'visits') => {
    const of = (value: number | null) => (key === 'revenue' ? toMan(value) : value)
    const past = points.map((p) => of(p.past[key]))
    const series = [{ name: '이번', values: points.map((p) => of(p.now[key])) }, ...(past.some((v) => v !== null) ? [{ name: PAST, values: past }] : [])]
    return (
      <div className="min-w-0">
        <SubTitle>{title}</SubTitle>
        <div className="mt-2">
          <Viz viz={{ kind: 'lines', labels: points.map((p) => p.label), series, unit: key === 'revenue' ? '만원' : '명' }} size="M" ctx={PLAIN} mode="stats" readOnly narrow />
        </div>
      </div>
    )
  }
  return (
    <Panel
      title="흐름"
      desc={points.length > 0 ? `${points[0].name}부터 ${points.length}${COUNT[unit]}` : undefined}
      action={
        <>
          <Segment label="칸 단위" options={UNITS} value={unit} onPick={setUnit} />
          <Segment label="보는 모양" options={LOOKS} value={look} onPick={setLook} />
        </>
      }
    >
      {points.length === 0 ? (
        <Empty title="이 기간에 그릴 숫자가 없어요" text="기간을 더 최근으로 바꾸면 보여요." />
      ) : look === 'chart' ? (
        <div className="grid grid-cols-2 not-print:max-md:grid-cols-1 gap-x-8 gap-y-5">
          {chart(`${lead}매출(만 원)`, 'revenue')}
          {chart(`${lead}내원(명)`, 'visits')}
        </div>
      ) : (
        <ScreenTable
          caption={`${lead}매출과 내원 흐름`}
          head={['기간', ...[`${lead}매출`, '작년 매출', '매출 증감', `${lead}내원`, '작년 내원', '내원 증감', '문 연 날'].map((name) => ({ name, num: true }))]}
          rows={[...points].reverse().map((p) => ({
            key: p.key,
            cells: [
              p.name,
              fmtMetric(ids[0], p.now.revenue),
              fmtMetric(ids[0], p.past.revenue),
              <ChangeText key="won" change={holeIn(p) ? null : changeOf(ids[0], p.now.revenue, p.past.revenue)} />,
              fmtMetric(ids[1], p.now.visits),
              fmtMetric(ids[1], p.past.visits),
              <ChangeText key="people" change={holeIn(p) ? null : changeOf(ids[1], p.now.visits, p.past.visits)} />,
              `${p.now.openDays}일`,
            ],
          }))}
        />
      )}
      {long === 'loading' ? <Loading text="작년 숫자를 더 읽는 중이에요" /> : null}
      {long === 'failed' ? (
        <div className="mt-3">
          <p className="mb-2 text-small text-st-ink-2">작년 숫자를 다 읽지 못했어요. 작년 선이 짧게 보일 수 있어요.</p>
          <Retry onRetry={onRetry} />
        </div>
      ) : null}
      <Notes
        lines={[
          flow.ongoing && `마지막 칸은 ${longDate(range.to)}까지만 더했어요. ${PAST}도 같은 날까지예요.`,
          flow.holes > 0 && `숫자가 빠진 날이 든 칸이 ${flow.holes}개 있어요. 그 칸은 낮게 보이거나 비어 있어요.`,
          long !== 'loading' && points.every((p) => p.past.revenue === null && p.past.visits === null) && '작년 같은 때 숫자가 없어서 선을 하나만 그렸어요.',
        ]}
      />
    </Panel>
  )
}
