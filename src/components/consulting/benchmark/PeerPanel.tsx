'use client'

import type { Benchmark, PeerItem, TraitId } from '@/lib/consulting/benchmark'
import { ds } from '@/components/ui/classes'
import { Empty, Panel } from '../parts/cards'
import { ScreenTable } from '../parts/DataTable'
import type { Ages } from './useAges'

// 비슷한 의원(AC-13216.1): 첫 줄은 이 의원, 아래는 가까운 차례. 칸마다 그 의원 값과 이 의원과 얼마나 비슷한지. 관리자만 보는 칸(의원 이름)

const TRAITS: readonly (readonly [TraitId, string])[] = [
  ['revenue', '한 달 매출'], ['visits', '한 달 내원'], ['doctors', '원장님 수'], ['staff', '직원 수'], ['hours', '주 진료시간'], ['region', '지역'], ['district', '상권'], ['ages', '나이 구성'],
]
const LEVELS: Record<PeerItem['level'], string> = { same: '거의 같아요', near: '비슷해요', far: '달라요' }

type Props = { name: string; bench: Benchmark; ages: Ages; onAges: () => void; nameOf: (id: string) => string }

export function PeerPanel({ name, bench: { core, named }, ages, onAges, nameOf }: Props) {
  const { peers, out } = named
  const known = TRAITS.filter(([id]) => peers.some((p) => p.items.some((i) => i.id === id)))
  // 나이 구성을 모른다는 글은 core.notes에 따로 있다
  const unknown = TRAITS.filter(([id]) => id !== 'ages' && !known.some(([k]) => k === id)).map(([, label]) => label)
  const mine = (id: TraitId) => peers.flatMap((p) => p.items.find((i) => i.id === id)?.mine ?? [])[0] ?? '모름'
  const lines = [
    peers.length > 0 && unknown.length > 0 ? `모르는 항목(${unknown.join(' · ')})은 빼고 골랐어요.` : null,
    ...core.notes.slice(1).map((note) => `${note}.`),
    ages.missed.length > 0 ? `${ages.missed.map(nameOf).join(' · ')} 나이 구성을 읽지 못했어요. 그 의원은 나이를 빼고 견줬어요.` : null,
    ages.state === 'failed' ? '나이 구성을 읽지 못했어요. 나이를 빼고 견줬어요.' : null,
  ].filter((line) => line !== null)
  return (
    <Panel
      title="비슷한 의원"
      desc={`${core.rangeText} · 다른 의원 ${core.clinics}곳 가운데 가까운 ${core.peers}곳`}
      action={
        ages.state === 'ready' ? null : (
          <button type="button" aria-busy={ages.state === 'loading' || undefined} onClick={ages.state === 'off' ? onAges : ages.state === 'failed' ? ages.retry : undefined} className={ds.button.secondarySmall}>
            {ages.state === 'loading' ? '나이 구성을 읽는 중이에요' : ages.state === 'failed' ? '나이 구성 다시 읽기' : '나이 구성까지 넣기'}
          </button>
        )
      }
    >
      {peers.length === 0 ? (
        <Empty title="비슷하다고 할 의원이 아직 없어요" text="함께 아는 항목이 네 가지는 있어야 비슷한지 볼 수 있어요. 업무관리의 의원 정보에서 원장님 수 · 상권을 적어 주세요." />
      ) : (
        <ScreenTable
          caption="비슷한 의원과 비슷한 정도"
          head={['의원', { name: '비슷한 정도', num: true }, ...known.map(([, label]) => ({ name: label }))]}
          rows={[
            { key: 'me', picked: true, cells: [<b key="name" className="font-semibold">{name}(이 의원)</b>, '–', ...known.map(([id]) => mine(id))] },
            ...peers.map((p) => ({
              key: p.id,
              cells: [
                p.name,
                `${p.alike}점`,
                ...known.map(([id]) => {
                  const item = p.items.find((i) => i.id === id)
                  if (item === undefined) return <span key={id} className="text-st-muted">모름</span>
                  return (
                    <span key={id} className="inline-flex flex-col leading-tight">
                      <span className="tabular-nums">{item.theirs}</span>
                      <span className={`text-caption ${item.level === 'far' ? 'text-st-ink-2' : 'text-st-muted'}`}>{LEVELS[item.level]}</span>
                    </span>
                  )
                }),
              ],
            })),
          ]}
        />
      )}
      <div className="mt-3 grid gap-1 text-small text-st-muted">
        {peers.length > 0 ? <p>100점은 아는 항목이 모두 같다는 뜻이에요. 매출 · 내원은 몇 배 차이인지로, 나머지는 의원들이 흩어진 정도에 견줘 셈했어요.</p> : null}
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      {out.length > 0 ? (
        <div className="mt-4 border-t border-st-line pt-4">
          <p className="text-small font-semibold text-st-ink">고를 때 빠진 의원 {out.length}곳</p>
          <ul className="mt-2 grid list-none gap-1 text-small text-st-ink-2">
            {out.map((o) => (
              <li key={o.id}>
                {o.name} · {o.why}
                {o.whole ? ' 전체 평균에는 들어가요.' : ''}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Panel>
  )
}
