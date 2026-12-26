'use client'

import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import { yearMonth } from '@/components/stats/sections/parts'
import { monthOf } from '@/lib/analytics/dates'
import { josa } from '@/lib/calendar/josa'
import { COST_NAMES } from '@/lib/consulting/forecast'
import { costAt, costMonth, oneText, wonShort } from '@/lib/consulting/metrics'
import type { Baseline, CostFrom, SimResult, Typed } from '@/lib/consulting/simulate'
import { COST_KEYS, type ClinicInput, type CostKey } from '@/types/consulting'
import { Kpi, MetricRow, Panel, SubTitle } from '../parts/cards'
import { NumberField, useSave } from '../parts/fields'
import { Loading } from '../parts/LoadState'
import { useConsulting, useNotesState } from '../provider'

// 지금 값(AC-13215.1 · AC-13215.5): 최근 다 찬 달들의 한 달 평균. 실제 = 매출 탭 · 직원 탭에서 온 값, 넣은 값 = 사람이 적은 비용, 모름 = 빈칸.
// 모르는 비용은 0으로 치지 않는다 → 이익과 손익분기를 비우고 여기서 바로 넣게 한다. [비용으로 저장]은 업무관리의 의원 비용(다 찬 지난달부터)에 남긴다.
// 적어 둔 비용을 아직 못 읽었으면 모름이라 하지 않고 넣기 · 저장도 열지 않는다(있는 줄을 빈 칸으로 덮지 않게)

const MOST = 1_000_000_000
const FROM: Record<CostFrom, { name: string; look: string }> = {
  actual: { name: '실제', look: ds.chip.neutral },
  typed: { name: '넣은 값', look: ds.chip.accent },
  missing: { name: '모름', look: ds.chip.warning },
}
export const FromTag = ({ from }: { from: CostFrom }) => <span className={FROM[from].look}>{FROM[from].name}</span>

const monthsText = (months: readonly string[]) => months.map((m) => `${Number(m.slice(5))}월`).join(' · ')

export function NowCard({ input, today, baseline, result, typed, onType }: { input: ClinicInput; today: string; baseline: Baseline; result: SimResult; typed: Typed; onType: (next: Typed) => void }) {
  const { save } = useConsulting()
  const { busy, error, save: run } = useSave()
  const book = useNotesState()
  const [from, setFrom] = useState<string | null>(null) // 방금 저장한 비용이 시작하는 달
  const { now, missing } = result
  const why = book === 'loading' ? '적어 둔 비용을 불러오는 중이에요' : book === 'failed' ? '적어 둔 비용을 읽지 못했어요' : missing.length > 0 ? `${missing.join(' · ')}${josa(missing.at(-1)!, '을/를')} 몰라서 아직 셈하지 않았어요` : undefined
  const knownOf = (key: CostKey) => (key === 'staffPay' ? baseline.labor : baseline.costs[key])
  const set = (key: CostKey, value: number | null) => {
    const next = { ...typed }
    if (value === null) delete next[key]
    else next[key] = value
    setFrom(null)
    onType(next)
  }
  // 사람이 만지던 칸은 채운 뒤에도 남는다(적는 도중 칸이 사라지지 않게)
  const asked = COST_KEYS.filter((key) => knownOf(key).won === null || typed[key] !== undefined)
  const keep = () => {
    const month = costMonth(input.costs, today)
    const last = costAt(input.costs, monthOf(today))
    const blank = Object.fromEntries(COST_KEYS.map((key) => [key, null])) as Record<CostKey, null>
    return run(() => save.cost({ ...blank, ...last, ...typed, id: input.clinic.id, month, note: last?.month === month ? last.note : null })).then((ok) => {
      if (!ok) return
      onType({})
      setFrom(month)
    })
  }
  return (
    <Panel title="지금" desc={`${monthsText(baseline.months)} 한 달 평균이에요. 모든 가정은 이 값에서 시작해요`}>
      <MetricRow cols={5}>
        <Kpi label="한 달 매출" value={wonShort(now.revenue)} basis="actual" sub={`한 달 ${oneText(baseline.openDays)}일 진료 · 하루 ${oneText(baseline.visits / baseline.openDays)}명`} />
        <Kpi label="한 달 비용" value={now.cost === null ? null : wonShort(now.cost)} why={why} sub="아래 비용을 모두 더했어요" />
        <Kpi label="한 달 이익" value={now.profit === null ? null : wonShort(now.profit)} why={why} help="매출에서 비용을 뺀 값이에요. 세금과 대출 원금은 넣지 않았어요" />
        <Kpi label="손익분기 매출" value={now.breakevenRevenue === null ? null : wonShort(now.breakevenRevenue)} why={why} help="이익이 0이 되는 한 달 매출이에요. 이보다 많아야 남아요" />
        <Kpi label="손익분기 하루 환자" value={now.breakevenVisitsPerDay === null ? null : `${now.breakevenVisitsPerDay.toLocaleString('ko-KR')}명`} why={why} help="지금 1회 진료비로 하루에 이만큼 와야 비용을 메워요" />
      </MetricRow>
      <div className="mt-5 border-t border-st-line pt-4">
        <SubTitle>한 달 비용</SubTitle>
        {book === 'loading' ? <Loading text="적어 둔 비용을 불러오는 중이에요" /> : null}
        {book === 'failed' ? <p className="mt-2 text-small text-st-ink-2">적어 둔 비용을 읽지 못했어요. 비어 있는 것이 아니에요. 위의 [다시 불러오기]를 눌러 주세요.</p> : null}
        {book === 'ready' ? (
          <>
            <dl className="mt-2 grid grid-cols-3 not-print:max-md:grid-cols-1 gap-x-8 gap-y-2">
              {COST_KEYS.map((key) => {
                const { won, from } = knownOf(key)
                return (
                  <div key={key} className="flex items-center justify-between gap-2 text-small">
                    <dt className="flex items-center gap-2 text-st-ink-2">
                      {COST_NAMES[key]}
                      <FromTag from={from} />
                    </dt>
                    <dd className="font-medium text-st-ink tabular-nums">{won === null ? '–' : wonShort(won)}</dd>
                  </div>
                )
              })}
            </dl>
            {baseline.noBurden ? <p className="mt-3 text-small text-st-ink-2">직원 급여에 회사 부담금이 빠져 있어요. 직원 탭의 급여에 적으면 이익이 더 맞아요.</p> : null}
            {from !== null ? (
              <p role="status" className="mt-3 text-small text-st-ink-2">
                저장했어요. {yearMonth(`${from}-01`)}부터 이 비용으로 셈해요. 업무관리에서 고칠 수 있어요.
              </p>
            ) : null}
            {asked.length > 0 ? (
              <div className="mt-4 border-t border-st-line pt-4">
                <p className="text-small text-st-ink-2">
                  {missing.length > 0 ? `${missing.join(' · ')}${josa(missing.at(-1)!, '을/를')} 몰라서 이익과 손익분기를 비워 뒀어요. 넣으면 바로 셈해요. 없는 비용은 0을 적어 주세요.` : '비용이 다 채워졌어요. 저장하면 다른 화면에서도 이 값을 써요.'}
                </p>
                <div className="mt-3 grid grid-cols-4 not-print:max-lg:grid-cols-2 not-print:max-md:grid-cols-1 gap-4">
                  {asked.map((key) => (
                    <NumberField key={key} label={COST_NAMES[key]} unit="원" max={MOST} value={typed[key] ?? null} onChange={(v) => set(key, v)} />
                  ))}
                </div>
                {error ? <div className="mt-3">{error}</div> : null}
                <button type="button" aria-busy={busy || undefined} disabled={Object.keys(typed).length === 0} onClick={() => void keep()} className={`${ds.button.secondary} mt-3`}>
                  이 의원 비용으로 저장
                </button>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </Panel>
  )
}
