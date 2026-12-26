'use client'

import type { ReactNode } from 'react'
import { shownOf, type BenchCore, type BenchRow } from '@/lib/consulting/benchmark'
import { wonShort } from '@/lib/consulting/metrics'
import { BasisTag, Panel, SubTitle } from '../parts/cards'

// 강점 · 약점 · 개선 여지(AC-13216.4). 여지 = 비슷한 의원 상위 25% 자리까지의 차이를 한 달 금액으로 어림한 것(추정). 재방문에는 금액을 매기지 않는다

const ITEM = 'border-b border-st-line py-3 first:pt-0 last:border-b-0 last:pb-0'

export function StrengthPanel({ core }: { core: BenchCore }) {
  const rowsOf = (ids: readonly string[]) => ids.flatMap((id) => core.rows.find((r) => r.id === id) ?? [])
  return (
    <Panel title="강점과 약점" desc="비슷한 의원 평균과 3% 안쪽이면 강점도 약점도 아니에요">
      <div className="grid grid-cols-3 not-print:max-md:grid-cols-1 gap-8">
        <Column title="강점" none="비슷한 의원보다 뚜렷이 앞선 지표가 아직 없어요" rows={rowsOf(core.strong)}>
          {(r) => r.text}
        </Column>
        <Column title="약점" none="비슷한 의원보다 뚜렷이 뒤처진 지표가 없어요" rows={rowsOf(core.weak)}>
          {(r) => r.text}
        </Column>
        <Column title="개선 여지가 큰 것" tag={<BasisTag basis="estimate" />} none="금액으로 어림할 만한 차이가 없어요" rows={rowsOf(core.room)}>
          {(r) => (
            <>
              <span className="font-semibold text-st-ink">{r.name}</span> {shownOf(r.metric, r.mine!)} → 상위 25% 자리 {shownOf(r.metric, r.top25!)}
              <span className="mt-1 block font-semibold text-st-ink tabular-nums">한 달 {wonShort(r.gapWon!)}쯤</span>
            </>
          )}
        </Column>
      </div>
      <p className="mt-4 text-small text-st-muted">{core.notes[0]}. 여지는 꼭 그만큼 늘어난다는 뜻이 아니라 어디부터 살펴볼지 정하는 데 써요.</p>
    </Panel>
  )
}

function Column({ title, tag, none, rows, children }: { title: string; tag?: ReactNode; none: string; rows: readonly BenchRow[]; children: (row: BenchRow) => ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-3 flex items-center gap-2">
        <SubTitle>{title}</SubTitle>
        {rows.length > 0 ? tag : null}
      </div>
      <ul aria-label={title} className="list-none text-small text-st-ink-2">
        {rows.length === 0 ? <li className="text-st-muted">{none}</li> : rows.map((r) => <li key={r.id} className={ITEM}>{children(r)}</li>)}
      </ul>
    </div>
  )
}
