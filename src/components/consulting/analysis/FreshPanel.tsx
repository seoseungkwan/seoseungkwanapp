'use client'

import { useMemo } from 'react'
import { comparePeriod } from '@/components/admin/compare/stats/period'
import { changeOf, METRICS, oneText } from '@/lib/consulting/metrics'
import { rangeText, type CohortSum, type Sum } from '@/lib/consulting/period'
import type { ClinicInput } from '@/types/consulting'
import { spanFor } from '../BoardCards'
import { Kpi, MetricRow, Panel, SubTitle } from '../parts/cards'
import { ScreenTable } from '../parts/DataTable'
import { Loading, Retry } from '../parts/LoadState'
import { useConsulting } from '../provider'
import { useClinicBoard } from '../useClinicBoard'
import { freshMonths, monthName } from './calc'
import { fullWon, Later, Notes } from './common'

// 신환의 값(AC-13211.6): 7 · 14 · 30일 안 재방문율(무리 크기와 함께)과 신환 1명당 누적 진료비(통계 저장본).
// 날수가 다 안 지난 신환은 세지 않는다 — 세면 비율이 실제보다 낮게 나온다

const WAYS = [
  { days: 7, id: 'revisit7' },
  { days: 14, id: 'revisit14' },
  { days: 30, id: 'revisit30' },
] as const
const FEW = 30 // 신환이 이보다 적으면 한두 분에 비율이 크게 흔들린다
const rateOf = ({ n, back }: CohortSum) => (n === 0 ? null : (back / n) * 100)
const MONTHS = 6

export function FreshPanel({ input, now, prev, label }: { input: ClinicInput; now: Sum; prev: Sum | null; label: string }) {
  const months = useMemo(() => freshMonths(input), [input])
  return (
    <Panel title="신환의 값" desc={`${label}에 처음 온 분이 다시 왔는지, 얼마나 진료받았는지 봐요`}>
      <MetricRow cols={3}>
        {WAYS.map(({ days, id }) => {
          const [one, before] = [now.cohort[days], prev?.cohort[days] ?? null]
          const value = rateOf(one)
          const was = before === null ? null : rateOf(before)
          const sub = [`신환 ${one.n}명 가운데 ${one.back}명`, one.n < FEW ? '수가 적어 참고만 해요' : null, was === null ? null : `견준 값 ${oneText(was)}%(${before?.n}명)`]
          return (
            <Kpi
              key={id}
              label={`${days}일 안 재방문율`}
              help={METRICS[id].plain}
              value={value === null ? null : `${oneText(value)}%`}
              why={`${days}일이 다 지난 신환이 이 기간에 없어요`}
              basis="actual"
              change={changeOf(id, value, was)}
              sub={sub.filter(Boolean).join(' · ')}
            />
          )
        })}
      </MetricRow>
      {months.length > 0 ? (
        <div className="mt-5">
          <SubTitle>달마다 신환과 재방문율</SubTitle>
          <ScreenTable
            caption="달마다 신환과 재방문율"
            head={['달', { name: '신환', num: true }, ...WAYS.map(({ days }) => ({ name: `${days}일 안`, num: true }))]}
            rows={[...months].reverse().map((m) => ({
              key: m.month,
              cells: [
                monthName(m.month),
                m.fresh === null ? '–' : `${oneText(m.fresh)}명`,
                ...WAYS.map(({ days }) => {
                  const rate = rateOf(m.back[days])
                  return rate === null ? '–' : `${oneText(rate)}%(${m.back[days].n}명 중)`
                }),
              ],
            }))}
          />
        </div>
      ) : null}
      <Notes lines={['그 날수가 다 지난 신환만 세요. 그래서 최근 며칠에 오신 분은 아직 들어 있지 않아요.']} />
      <div className="mt-5 border-t border-st-line pt-5">
        <SubTitle>신환 1명당 누적 진료비</SubTitle>
        <div className="mt-2">
          <Later label="누적 진료비 불러오기" text="통계 저장본을 이 칸을 볼 때만 읽어요">
            {() => <Worth input={input} />}
          </Later>
        </div>
      </div>
    </Panel>
  )
}

function Worth({ input }: { input: ClinicInput }) {
  const { today, period } = useConsulting()
  const { clinic } = input
  const { span, exact } = useMemo(() => spanFor(period.range, today), [period.range, today])
  const clinics = useMemo(() => [clinic], [clinic])
  const board = useClinicBoard(clinics, 'patients', span)
  const state = board.byId[clinic.id]
  if (state?.kind === 'failed') return <Retry onRetry={board.retry} />
  if (board.status === 'missing') return <p className="text-small text-st-ink-2">통계를 읽는 서버 함수가 아직 없어 셈하지 못해요.</p>
  if (state?.kind !== 'ready') return <Loading text="신환 진료비를 읽는 중이에요" />
  const { value, valueMonths } = state.data.slices.patients
  const range = rangeText(comparePeriod(span, today).range)
  const months = valueMonths.filter((m) => m.n > 0).slice(-MONTHS)
  if (value === null || value.n === 0)
    return <p className="text-body text-st-ink-2">{range}에 저장된 신환 진료비가 없어요. 그 의원에서 통계 탭을 한 번 열면 저장돼요.</p>
  return (
    <>
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-st-22 leading-8 font-semibold text-st-ink tabular-nums">{fullWon(value.average)}</span>
        <span className="text-small text-st-ink-2">{`신환 ${value.n}명 · 평균 ${value.times}번 내원${value.n < FEW ? ' · 수가 적어 참고만 해요' : ''}`}</span>
      </p>
      {months.length > 0 ? (
        <div className="mt-3">
          <ScreenTable
            caption="처음 온 달마다 그 달 안에 낸 신환 1명당 진료비"
            head={['처음 온 달', { name: '신환', num: true }, { name: '그 달 안에 낸 1명당 진료비', num: true }]}
            rows={[...months].reverse().map((m) => ({ key: m.month, cells: [monthName(m.month), `${m.n}명`, fullWon(m.average)] }))}
          />
        </div>
      ) : null}
      <Notes
        lines={[
          `큰 숫자는 ${range}에 처음 온 분이 그 기간 안에 낸 진료비를 모두 더해 사람 수로 나눈 값이에요. 기간 끝에 오신 분일수록 낮게 보여요.`,
          !exact && '저장된 기간으로만 셀 수 있어서 고른 기간과 달라요.',
        ]}
      />
    </>
  )
}
