'use client'

import { ownerBenchmark, type BenchCore, type SharedCase } from '@/lib/consulting/benchmark'
import { Empty, Panel, SubTitle } from '../parts/cards'
import { ScreenTable } from '../parts/DataTable'
import { CasesPanel } from './CasesPanel'

// 원장님께 보일 모양(AC-13216.5). ownerBenchmark가 준 것만 그린다: 비슷한 의원 몇 곳의 평균뿐이고 의원 이름 · 자리 · 금액 어림은 받지도 않는다

export function OwnerView({ name, core, why, cases }: { name: string; core: BenchCore | null; why: string | null; cases: readonly SharedCase[] }) {
  const view = core === null ? null : ownerBenchmark(core)
  return (
    <>
      <Panel title="비슷한 의원과 견준 우리 의원" desc={[name, view?.basis].filter(Boolean).join(' · ')}>
        {view === null || view.rows.length === 0 ? (
          <Empty title="견줄 숫자가 아직 모자라요" text={why ?? '비슷한 의원이 세 곳은 있어야 평균을 낼 수 있어요.'} />
        ) : (
          <div className="grid gap-5">
            <div className="grid grid-cols-2 not-print:max-md:grid-cols-1 gap-8">
              <Texts title="잘하고 있는 것" none="평균보다 뚜렷이 앞선 지표가 아직 없어요" list={view.good} />
              <Texts title="함께 살펴볼 것" none="평균보다 뚜렷이 뒤처진 지표가 없어요" list={view.check} />
            </div>
            <ScreenTable
              caption="우리 의원과 비슷한 의원 평균"
              head={['지표', { name: '우리 의원', num: true }, { name: '비슷한 의원 평균', num: true }]}
              rows={view.rows.map((r) => ({ key: r.id, cells: [r.name, <b key="mine" className="font-semibold">{r.mine}</b>, r.peer] }))}
            />
          </div>
        )}
      </Panel>
      <CasesPanel cases={cases} owner />
    </>
  )
}

function Texts({ title, none, list }: { title: string; none: string; list: readonly string[] }) {
  return (
    <div className="min-w-0">
      <SubTitle>{title}</SubTitle>
      <ul className="mt-2 grid list-none gap-2 text-body text-st-ink-2">{list.length === 0 ? <li className="text-st-muted">{none}</li> : list.map((text) => <li key={text}>{text}</li>)}</ul>
    </div>
  )
}
