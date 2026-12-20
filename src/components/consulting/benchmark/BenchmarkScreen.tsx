'use client'

import { useMemo, useState } from 'react'
import { benchmark, sharedCases } from '@/lib/consulting/benchmark'
import type { Clinic, ClinicInput } from '@/types/consulting'
import { Panel, Segment } from '../parts/cards'
import { ClinicGate, LoadState } from '../parts/LoadState'
import { ClinicPicker } from '../parts/pickers'
import { useConsulting } from '../provider'
import { CasesPanel } from './CasesPanel'
import { MetricPanel } from './MetricPanel'
import { OwnerView } from './OwnerView'
import { PeerPanel } from './PeerPanel'
import { RoadmapPanel } from './RoadmapPanel'
import { StrengthPanel } from './StrengthPanel'
import { useAges, type Ages } from './useAges'

// 컨설팅 › 의원 벤치마킹(specs/consulting REQ-13216 · AC-13221.4, design.md §12): 비슷한 의원 → 지표마다 자리 → 강점 · 약점 → 로드맵 → 이름 없는 사례.
// 셈은 lib/consulting/benchmark.ts · roadmap.ts가 한다. [원장님께 보일 모양]을 켜면 의원 이름이 든 것(의원 고르기 · 못 읽은 의원 안내 · 관리자 칸)을 아예 그리지 않는다

const VIEWS = [
  { id: 'me', name: '내가 볼 모양' },
  { id: 'owner', name: '원장님께 보일 모양' },
] as const
type View = (typeof VIEWS)[number]['id']

export function BenchmarkScreen({ today }: { /** 오늘(한국 날짜 YYYY-MM-DD) */ today: string }) {
  const { picked } = useConsulting()
  const [view, setView] = useState<View>('me')
  const [wantAges, setWantAges] = useState(false)
  const ages = useAges(wantAges)
  const owner = view === 'owner'
  const body = (
    <>
      <div className="flex flex-wrap items-center gap-3">
        {owner ? <p className="text-st-18 leading-7 font-semibold text-st-ink">{picked?.name}</p> : <ClinicPicker />}
        <span className="ml-auto">
          <Segment tabs label="보는 모양" options={VIEWS} value={view} onPick={setView} />
        </span>
      </div>
      <ClinicGate>{(input) => <Bench input={input} today={today} owner={owner} ages={ages} onAges={() => setWantAges(true)} />}</ClinicGate>
    </>
  )
  return owner ? body : <LoadState>{body}</LoadState>
}

/** 숫자를 못 읽은 의원도 이름은 지워야 한다 → 이름만 든 빈 자료 */
const onlyName = (clinic: Clinic, today: string): ClinicInput => ({ clinic, series: { id: clinic.id, from: today, to: today, days: [], appts: [], covers: [], lastDay: null }, facts: null, months: [], info: null, costs: [], today })

function Bench({ input, today, owner, ages, onAges }: { input: ClinicInput; today: string; owner: boolean; ages: Ages; onAges: () => void }) {
  const { clinics, inputs, notes } = useConsulting()
  const all = useMemo(() => Object.values(inputs), [inputs])
  const mixes = ages.ages
  const result = useMemo(() => benchmark(input, all, { ages: mixes }), [input, all, mixes])
  const ready = 'why' in result ? null : result
  const why = 'why' in result ? result.why : null
  const cases = useMemo(
    () => (ready === null ? [] : sharedCases(notes.tasks, clinics.map((c) => inputs[c.id] ?? onlyName(c, today)), ready.named.peers)),
    [ready, notes.tasks, clinics, inputs, today],
  )
  const { name } = input.clinic
  if (owner) return <OwnerView name={name} core={ready?.core ?? null} why={why} cases={cases} />
  return (
    <>
      {ready === null ? (
        <Panel title="아직 견줄 수 없어요">
          <p className="text-body text-st-ink-2">{why}. 숫자가 모이면 저절로 견줘요. 아래 로드맵은 이상 신호와 남은 과제로 짰어요.</p>
        </Panel>
      ) : (
        <>
          <PeerPanel name={name} bench={ready} ages={ages} onAges={onAges} nameOf={(id) => clinics.find((c) => c.id === id)?.name ?? ''} />
          <MetricPanel key={input.clinic.id} name={name} bench={ready} />
          <StrengthPanel core={ready.core} />
        </>
      )}
      <RoadmapPanel clinicId={input.clinic.id} bench={ready?.core ?? null} />
      {ready === null ? null : <CasesPanel cases={cases} />}
    </>
  )
}
