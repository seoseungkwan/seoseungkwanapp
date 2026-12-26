'use client'

import { useMemo, useState } from 'react'
import type { LeverId, LeverValues } from '@/lib/consulting/levers'
import { baselineOf, DEFAULT_CASES, parseScenario, simulate, withTyped, type Baseline, type CaseRates, type Typed } from '@/lib/consulting/simulate'
import type { ClinicInput } from '@/types/consulting'
import { Empty, Panel } from '../parts/cards'
import { GoLink } from '../parts/GoLink'
import { ClinicGate, LoadState } from '../parts/LoadState'
import { ClinicPicker } from '../parts/pickers'
import { LeverList } from './LeverList'
import { NowCard } from './NowCard'
import { ResultCard } from './ResultCard'
import { SavedCard } from './SavedCard'

// 컨설팅 › 경영 시뮬레이터(specs/consulting REQ-13215, design.md §11): 지금 값(최근 다 찬 세 달 평균) → 가정 열여덟 가지 → 세 경우의 결과 → 저장하고 나란히 견주기.
// 셈은 모두 lib/consulting/simulate.ts. 켠 가정과 넣어 본 비용은 이 화면에만 있고 [저장]을 눌러야 남는다. 의원을 바꾸면 처음으로 돌아간다

export function SimulatorScreen({ today }: { /** 오늘(한국 날짜 YYYY-MM-DD) */ today: string }) {
  return (
    <LoadState>
      <div className="flex flex-wrap items-center gap-3">
        <ClinicPicker />
      </div>
      <ClinicGate>{(input) => <Simulator key={input.clinic.id} input={input} today={today} />}</ClinicGate>
    </LoadState>
  )
}

function Simulator({ input, today }: { input: ClinicInput; today: string }) {
  const found = useMemo(() => baselineOf(input), [input])
  if ('why' in found)
    return (
      <Panel title="아직 셈할 수 없어요">
        <Empty
          title={found.why}
          text="그 의원에서 매출 탭을 열어 지난달까지 불러오면 여기에서 볼 수 있어요."
          action={
            <GoLink href="/consulting/analysis" clinicId={input.clinic.id}>
              이 의원 숫자 보기
            </GoLink>
          }
        />
      </Panel>
    )
  return <Ready input={input} today={today} baseline={found} />
}

function Ready({ input, today, baseline }: { input: ClinicInput; today: string; baseline: Baseline }) {
  const [levers, setLevers] = useState<LeverValues>({})
  const [cases, setCases] = useState<CaseRates>(DEFAULT_CASES)
  const [typed, setTyped] = useState<Typed>({})
  const filled = useMemo(() => withTyped(baseline, typed), [baseline, typed])
  const result = useMemo(() => simulate(filled, levers, cases), [filled, levers, cases])
  const set = (id: LeverId, values: Record<string, number> | null) =>
    setLevers((now) => {
      const next = { ...now }
      if (values === null) delete next[id]
      else next[id] = values
      return next
    })
  const open = (body: unknown) => {
    const state = parseScenario(body)
    if (state === null) return false
    setLevers(state.levers)
    setCases(state.cases)
    setTyped(state.typed)
    return true
  }
  return (
    <>
      <NowCard input={input} today={today} baseline={filled} result={result} typed={typed} onType={setTyped} />
      <div className="grid grid-cols-5 not-print:max-md:grid-cols-1 items-start not-print:max-md:items-stretch gap-4">
        <div className="col-span-2 not-print:max-md:col-span-1 min-w-0">
          <LeverList levers={levers} onSet={set} onClear={() => setLevers({})} />
        </div>
        {/* 결과 칸은 앱 머리 묶음(117px, shell/headerSize) 아래 24px = 141px에 붙는다 */}
        <div className="sticky top-35.25 not-print:max-md:static col-span-3 not-print:max-md:col-span-1 flex min-w-0 flex-col gap-4">
          <ResultCard result={result} cases={cases} onCases={setCases} levers={levers} />
          <SavedCard clinicId={input.clinic.id} state={{ levers, cases, typed }} baseline={baseline} onOpen={open} />
        </div>
      </div>
    </>
  )
}
