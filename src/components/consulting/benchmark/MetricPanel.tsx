'use client'

import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import { shownOf, type Benchmark, type BenchNamed, type BenchRow, type Stat } from '@/lib/consulting/benchmark'
import { METRICS } from '@/lib/consulting/metrics'
import { Empty, Panel, SubTitle } from '../parts/cards'
import { ScreenTable } from '../parts/DataTable'

// 지표마다 이 의원 · 전체 평균 · 비슷한 의원 평균 · 상위 25% · 자리(AC-13216.2)와, 견줄 수 없는 지표의 까닭(AC-13216.3). 이름을 누르면 의원마다 값

/** 줄 위의 점 하나: 왼쪽 끝 = 맨 뒤, 오른쪽 끝 = 맨 앞. 값이 같은 의원(ties)이 있으면 그 자리들의 가운데. 옆 칸에 '몇 곳 중 몇 번째' 글이 늘 있어 그림은 꾸밈이다 */
function Spot({ rank, ties, of }: { rank: number; ties: number; of: number }) {
  const at = (place: number) => `${of > 1 ? ((of - place) / (of - 1)) * 100 : 50}%`
  return (
    <span aria-hidden="true" className="relative mx-2 block h-4 w-32">
      <span className="absolute inset-x-0 top-1/2 h-px bg-line-strong" />
      {of <= 30 ? Array.from({ length: of }, (_, i) => <span key={i} className="absolute top-1/2 h-1.5 w-px -translate-x-1/2 -translate-y-1/2 bg-line-strong" style={{ left: at(i + 1) }} />) : null}
      <span data-testid="spot" className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-accent" style={{ left: at(rank + ties / 2) }} />
    </span>
  )
}

const VERDICT = { strong: { name: '강점', look: ds.chip.positive }, weak: { name: '약점', look: ds.chip.negative } } as const

function Average({ row, stat, why }: { row: BenchRow; stat: Stat | null; why: string | null }) {
  if (stat === null) return <span title={why ?? undefined} className="text-st-muted">–</span>
  return (
    <span className="inline-flex flex-col items-end leading-tight">
      <span>{shownOf(row.metric, stat.value)}</span>
      <span className="text-caption text-st-muted">{stat.n}곳 평균</span>
    </span>
  )
}

export function MetricPanel({ name, bench: { core, named } }: { name: string; bench: Benchmark }) {
  const [open, setOpen] = useState<string | null>(null)
  const rows = core.rows.filter((r) => r.why === null)
  const picked = rows.find((r) => r.id === open)
  const tiesOf = (r: BenchRow) => (named.values[r.id] ?? []).filter((v) => v.value === r.mine).length
  return (
    <>
      <Panel title="지표마다 견주기" desc={`${core.rangeText} · 평균에는 이 의원이 들어가지 않아요 · 지표 이름을 누르면 의원마다 값이 나와요`}>
        {rows.length === 0 ? (
          <Empty title="견줄 수 있는 지표가 아직 없어요" text="같은 기준으로 잰 다른 의원이 세 곳은 있어야 평균과 자리를 낼 수 있어요. 까닭은 아래에 있어요." />
        ) : (
          <ScreenTable
            caption="지표마다 이 의원과 다른 의원 견주기"
            head={['지표', { name: '이 의원', num: true }, { name: '전체 평균', num: true }, { name: '비슷한 의원 평균', num: true }, { name: '상위 25%', num: true }, { name: '자리', num: true }, '어디쯤(오른쪽이 앞)']}
            rows={rows.map((r) => ({
              key: r.id,
              picked: r.id === open,
              cells: [
                <span key="name" className="flex items-center gap-2">
                  <button type="button" aria-expanded={r.id === open} onClick={() => setOpen((now) => (now === r.id ? null : r.id))} className={`cursor-pointer rounded-control font-medium text-accent underline-offset-3 hover:underline ${ds.focusRing}`}>
                    {r.name}
                  </button>
                  {r.verdict === 'strong' || r.verdict === 'weak' ? <span className={VERDICT[r.verdict].look}>{VERDICT[r.verdict].name}</span> : null}
                </span>,
                <b key="mine" className="font-semibold">{shownOf(r.metric, r.mine!)}</b>,
                <Average key="all" row={r} stat={r.all} why={null} />,
                <Average key="peer" row={r} stat={r.peer} why={r.peerWhy} />,
                r.top25 === null ? (
                  <span key="top" title={r.peerWhy ?? '높다고 좋거나 나쁜 지표가 아니라 상위를 정하지 않아요'} className="text-st-muted">–</span>
                ) : (
                  shownOf(r.metric, r.top25)
                ),
                <span key="rank" className="inline-flex flex-col items-end leading-tight">
                  <span>
                    {r.of}곳 중 {tiesOf(r) > 0 ? '공동 ' : ''}
                    {r.rank}번째
                  </span>
                  <span className="text-caption text-st-muted">{r.better === null ? '큰 쪽부터' : r.better === 'down' ? '낮은 쪽부터' : '높은 쪽부터'}</span>
                </span>,
                <Spot key="spot" rank={r.rank!} ties={tiesOf(r)} of={r.of} />,
              ],
            }))}
          />
        )}
        {picked ? <Detail name={name} row={picked} named={named} /> : null}
      </Panel>
      {core.cantCompare.length > 0 ? (
        <Panel title="견줄 수 없는 지표" desc="기준이 다르거나 자료가 모자란 지표는 억지로 견주지 않아요">
          <ScreenTable
            caption="견줄 수 없는 지표와 까닭"
            wrapText
            head={['지표', { name: '이 의원', num: true }, '견주기', '까닭']}
            rows={core.rows.filter((r) => r.why !== null).map((r) => ({
              key: r.id,
              cells: [
                <span key="name" className="whitespace-nowrap">{r.name}</span>,
                r.mine === null ? <span key="mine" className="text-st-muted">–</span> : shownOf(r.metric, r.mine),
                <span key="no" className={ds.chip.neutral}>견줄 수 없어요</span>,
                <span key="why" className="text-small text-st-ink-2">{r.why}</span>,
              ],
            }))}
          />
        </Panel>
      ) : null}
    </>
  )
}

function Detail({ name, row, named }: { name: string; row: BenchRow; named: BenchNamed }) {
  const list = [...(named.values[row.id] ?? [])]
  list.splice((row.rank ?? 1) - 1, 0, { id: 'me', name: `${name}(이 의원)`, value: row.mine ?? 0, peer: false })
  const skipped = named.skipped[row.id] ?? []
  return (
    <div className="mt-4 grid gap-3 border-t border-st-line pt-4">
      <SubTitle>{row.name}</SubTitle>
      <p className="text-body text-st-ink-2">{row.text}</p>
      {row.metric === null ? null : <p className="text-small text-st-muted">{METRICS[row.metric].plain}.</p>}
      {row.peerWhy === null ? null : <p className="text-small text-st-muted">{row.peerWhy}.</p>}
      <ScreenTable
        caption={`${row.name} 의원마다 값`}
        head={[{ name: '차례', num: true }, '의원', { name: '값', num: true }, '비슷한 의원']}
        rows={list.map((v, i) => ({ key: v.id, picked: v.id === 'me', cells: [i + 1, v.name, shownOf(row.metric, v.value), v.peer ? '비슷한 의원' : ''] }))}
      />
      {skipped.length > 0 ? (
        <div className="text-small text-st-ink-2">
          <p className="font-semibold text-st-ink">견주지 않은 의원 {skipped.length}곳</p>
          <ul className="mt-1 grid list-none gap-1">
            {skipped.map((s) => (
              <li key={s.id}>
                {s.name} · {s.why}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
