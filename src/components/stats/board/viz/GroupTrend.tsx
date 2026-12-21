'use client'

import { useState } from 'react'
import { ChartLegend, type LegendItem } from '@/components/charts/ChartLegend'
import { formatCount } from '@/components/charts/format'
import { RateLineChart, type RatePoint } from '@/components/charts/RateLineChart'
import { StackedBarChart, type BarBucket, type ChartTrend } from '@/components/charts/StackedBarChart'
import { rateText } from '@/components/stats/rxPickView'
import { DetailToggle, type DetailLabels, type DetailTable } from '@/components/stats/sections/DetailToggle'
import { PartialChip, TREND_SERIES } from '@/components/stats/sections/parts'
import { perDayText, trendFit, trendText, type ChartCell, type ChartMode, type TrendFit } from '@/components/stats/treatmentChart'
import { ds } from '@/components/ui/classes'
import type { BoardGrain, GroupChart, GroupChartCell } from '@/types/statsBoard'

// 42 묶음 그래프(stats-restore AC-17705.2 · AC-17705.3, 시안 docs/mockups/stats-restore #f5). 42 표(viz/Table)가 줄을 누르면 그 줄 아래에 그린다.
// 옛 처방별 추세 열린 칸(sections/TreatmentDetail)과 같은 짜임이다: 제목 · [건수]/[총환자 대비 %] · 요약 줄(합계 · 총환자 중 % · 하루 평균) · 범례 ·
// 막대(신환 · 재진 쌓음 + 회색 비교 막대 + 점선 추세선) 또는 꺾은선 · 추세 글 · 아래 글 · [숫자로 보기]/[접기] 숫자 표.
// 숫자는 모델이 준 칸(GroupChart, 저장된 날 줄 합)이고 추세 셈은 treatmentChart(trendFit · trendText · perDayText) 그대로다 — 칸을 ChartCell 모양으로 맞춰 넘긴다.
// 범례의 추세선은 선을 그었을 때만, 일부 기간은 빗금 칸이 있을 때만 있다. 폰 전용 모양은 없다(PC 화면 그대로)

const GRAIN_TITLE: Record<BoardGrain, string> = { day: '일별', week: '주별', month: '월별' }
const GRAIN_WORD: Record<BoardGrain, string> = { day: '날', week: '주', month: '달' }
// '…같은 차례 날이에요 · 주예요 · 달이에요'(받침에 따라)
const GRAIN_IS: Record<BoardGrain, string> = { day: '날이에요', week: '주예요', month: '달이에요' }
const FIRST_HEAD: Record<BoardGrain, string> = { day: '날짜', week: '주', month: '달' }
const MODES: { mode: ChartMode; name: string }[] = [
  { mode: 'count', name: '건수' },
  { mode: 'pct', name: '총환자 대비 %' },
]
const MODE_TITLE: Record<ChartMode, string> = { count: '건수', pct: '총환자 대비' }
const LABELS: DetailLabels = { closed: '숫자로 보기', open: '접기' }
const TREND_NOTE = '추세선은 쉬는 날(총환자 0명)과 빗금 칸을 빼고 그었어요.'
const CLOSED_NOTE = '막대가 없는 날은 쉰 날이에요.'
const TREND_MARK: LegendItem = { label: '추세선', mark: 'trend' }
const DENSE_OVER = 13
const NONE = '–'

const countOf = (cell: GroupChartCell) => cell.newCount + cell.returning

/** 모델 칸 → 추세 셈(treatmentChart)이 읽는 칸 모양. 날짜 칸(start · end)은 셈에 쓰지 않는다 */
function chartCell(cell: GroupChartCell): ChartCell {
  const count = countOf(cell)
  return {
    code: '',
    start: '',
    end: '',
    label: cell.label,
    partial: cell.partial,
    count,
    newCount: cell.newCount,
    returningCount: cell.returning,
    quantity: null,
    amount: null,
    covered: true,
    patients: cell.patients,
    pct: cell.patients > 0 ? (count / cell.patients) * 100 : null,
    comparison: cell.before,
  }
}

// 추세선 직선의 첫 · 끝 칸 값(그림 부품의 trend 모양)
function trendOf(fit: TrendFit | null): ChartTrend | null {
  if (fit === null) return null
  const at = (x: number) => ({ at: x, value: fit.slope * x + fit.intercept })
  return { from: at(fit.from), to: at(fit.to) }
}

// 아래 칸 이름: 달은 모두, 날 · 주는 칸이 일곱보다 많으면 날 7칸 · 주 3칸마다
function tickOf(label: string, i: number, cells: number, grain: BoardGrain): string {
  if (grain === 'month' || cells <= 7) return label
  return i % (grain === 'week' ? 3 : 7) === 0 ? label : ''
}

export function GroupTrend({ chart, name }: { chart: GroupChart; name: string }) {
  const [mode, setMode] = useState<ChartMode>('count')
  const pct = mode === 'pct'
  const { grain } = chart
  const cells = chart.cells.map(chartCell)
  const fit = trendFit(cells, mode)
  const trend = trendOf(fit)
  const dense = cells.length > DENSE_OVER
  const count = cells.reduce((sum, cell) => sum + cell.count, 0)
  const patients = cells.reduce((sum, cell) => sum + cell.patients, 0)
  const perDay = perDayText(count, chart.openDays)
  const word = GRAIN_WORD[grain]
  const caption = `${name} ${GRAIN_TITLE[grain]} 건수`

  const buckets: BarBucket[] = chart.cells.map((cell, i) => ({
    key: `${i}`,
    label: tickOf(cell.label, i, cells.length, grain),
    rangeLabel: cell.long,
    state: cell.partial ? 'partial' : 'complete',
    values: [cell.newCount, cell.returning],
    comparison: cell.before,
  }))
  const points: RatePoint[] = chart.cells.map((cell, i) => ({
    key: `${i}`,
    label: tickOf(cell.label, i, cells.length, grain),
    rangeLabel: cell.long,
    value: cells[i]!.pct,
    partial: cell.partial,
  }))
  const trendMark = trend === null ? [] : [TREND_MARK]
  const legend: LegendItem[] = pct
    ? [{ label: '총환자 대비 %', mark: 'line' }, ...trendMark]
    : [
        { label: '신환', mark: 'accent' },
        { label: '재진', mark: 'chart-3' },
        { label: '비교 기간', mark: 'prev' },
        ...(chart.cells.some((cell) => cell.partial) ? [{ label: '일부 기간', mark: 'hatch' } satisfies LegendItem] : []),
        ...trendMark,
      ]
  const note = pct
    ? `총환자 대비 = 그 ${word}의 ${name} 건수 ÷ 그 ${word}의 총환자예요. ${TREND_NOTE}`
    : `${TREND_NOTE} 회색 막대는 ${chart.prevName} 같은 차례 ${GRAIN_IS[grain]}.${grain === 'day' ? ` ${CLOSED_NOTE}` : ''}`
  const table: DetailTable = {
    caption,
    columns: [FIRST_HEAD[grain], '건수', '총환자', '총환자 대비', '신환', '재진', chart.prevName],
    rows: chart.cells.map((cell, i) => [
      <>
        {cell.long}
        {cell.partial && <PartialChip />}
      </>,
      <span key="count" className="font-semibold">
        {`${formatCount(cells[i]!.count)}건`}
      </span>,
      `${formatCount(cell.patients)}명`,
      rateText(cells[i]!.count, cell.patients),
      formatCount(cell.newCount),
      formatCount(cell.returning),
      cell.before === null ? NONE : `${formatCount(cell.before)}건`,
    ]),
  }

  return (
    <div role="region" aria-label={`${name} 그래프`} className="[&_th]:bg-st-canvas">
      <DetailToggle table={table} labels={LABELS}>
        {({ button, panel }) => (
          <>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <p className="min-w-0 text-body font-semibold text-st-ink wrap-anywhere">{`${name} · ${GRAIN_TITLE[grain]} ${MODE_TITLE[mode]}`}</p>
              <div role="group" aria-label="그래프 모양" className={ds.segment.group}>
                {MODES.map((choice) => (
                  <button
                    key={choice.mode}
                    type="button"
                    aria-pressed={choice.mode === mode}
                    onClick={() => setMode(choice.mode)}
                    className={`${ds.segment.button} ${choice.mode === mode ? ds.segment.on : ds.segment.off}`}
                  >
                    {choice.name}
                  </button>
                ))}
              </div>
            </div>
            <p data-testid="group-trend-sum" className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-small text-st-ink-2 tabular-nums">
              <span>
                {`${chart.name} 합계 `}
                <span className="font-semibold text-st-ink">{`${formatCount(count)}건`}</span>
              </span>
              <span>
                {`총환자 ${formatCount(patients)}명 중 `}
                <span className="font-semibold text-st-ink">{rateText(count, patients)}</span>
              </span>
              <span>
                {'하루 평균 '}
                <span className="font-semibold text-st-ink">{perDay === NONE ? NONE : `${perDay}건`}</span>
                {` (진료한 날 ${formatCount(chart.openDays)}일)`}
              </span>
            </p>
            <div className="mt-2">
              <ChartLegend items={legend} />
            </div>
            <div className={`mt-2 ${ds.chartNoSideScroll}`}>
              {pct ? (
                <RateLineChart title={`${name} ${GRAIN_TITLE[grain]} 총환자 대비`} points={points} trend={trend} dense={dense} />
              ) : (
                <StackedBarChart title={caption} unit="건" series={TREND_SERIES} buckets={buckets} compact dense={dense} trend={trend} />
              )}
            </div>
            <p className="mt-3 border-l-2 border-st-ink pl-3 text-small text-st-ink">{trendText(fit, cells, mode, grain)}</p>
            <p className="mt-2 text-small text-st-muted">{note}</p>
            <div className="mt-2">{button}</div>
            {panel}
          </>
        )}
      </DetailToggle>
    </div>
  )
}
