'use client'

import { useMemo, type ReactNode } from 'react'
import { comparePeriod, type Span } from '@/components/admin/compare/stats/period'
import type { BoardData } from '@/components/stats/board/collect'
import { josa } from '@/lib/calendar/josa'
import { compareSame, pickMeasure, SAME_DIMS, type SameAsk, type SameMeasure, type SameParts } from '@/lib/consulting/meeting'
import { oneText } from '@/lib/consulting/metrics'
import { rangeText } from '@/lib/consulting/period'
import { DIM_NAMES, measureName, measureText, type Adjusted, type Dim } from '@/lib/consulting/standardize'
import type { Clinic } from '@/types/consulting'
import { spanFor } from '../BoardCards'
import { LIST } from '../analysis/common'
import { BasisTag, ChangeText, Segment } from '../parts/cards'
import { DataTable } from '../parts/DataTable'
import { Loading, Retry } from '../parts/LoadState'
import { PickSelect } from '../parts/pickers'
import { useClinicBoard } from '../useClinicBoard'
import { Slide } from './Slide'
import type { Deck, Look } from './useDeck'

// 같은 조건으로 비교 장(REQ-13214): 실제 값과, 조건 하나를 같게 맞춘 값을 바꿔 본다. 셈은 standardize.ts.
// 나이 · 보험 · 시간대와 원장님끼리는 통계 저장본이 있어야 해서 그것을 골랐을 때만 읽는다

type Same = Look['same']
const KINDS = [{ id: 'period', name: '기간끼리' }, { id: 'doctors', name: '원장님끼리' }] as const
const DIMS = (Object.keys(DIM_NAMES) as Dim[]).map((id) => ({ id, name: DIM_NAMES[id] }))
const WAYS = [{ id: 'real', name: '실제 값' }, { id: 'fit', name: '맞춘 값' }] as const
const partsOf = ({ slices }: BoardData): SameParts => ({ patients: slices.patients.totals, revenue: slices.revenue.bit, arrivals: slices.ops.visits })

export function SameSlide({ deck, onSame }: { deck: Deck; onSame: (same: Same) => void }) {
  const { doctors, draft } = deck
  const people = [...doctors].map(([key, name]) => ({ key, name }))
  const raw = draft.look.same
  const kind = people.length > 1 ? raw.kind : 'period'
  const a = people.find((p) => p.key === raw.a) ?? people[0]
  const b = people.find((p) => p.key === raw.b && p.key !== a?.key) ?? people.find((p) => p.key !== a?.key)
  const measure = pickMeasure(kind, raw.dim, raw.measure)
  const set = (patch: Partial<Same>) => onSame({ ...raw, kind, measure, ...patch })
  const select = (label: string, value: string, options: readonly { id: string; name: string }[], onPick: (id: string) => void) => <PickSelect label={label} value={value} options={options} onPick={onPick} />
  const names = people.map((p) => ({ id: p.key, name: `${p.name} 원장님` }))
  const result = (ask: SameAsk) => <Result ask={ask} dim={raw.dim} measure={measure} fitted={raw.fitted} />
  return (
    <Slide title="같은 조건으로 비교" desc="쉬는 날 수나 환자 구성이 달라서 생긴 차이를 지우고 다시 견줘요">
      <div data-board-noprint className="mb-5 flex flex-wrap items-center gap-3">
        {people.length > 1 ? <Segment label="무엇끼리" options={KINDS} value={kind} onPick={(id) => set({ kind: id, measure: pickMeasure(id, raw.dim, measure) })} /> : null}
        {kind === 'doctors' && a && b ? (
          <>
            {select('견줄 원장님', a.key, names, (key) => set({ a: key, b: key === b.key ? a.key : b.key }))}
            {select('비교할 원장님', b.key, names.filter((n) => n.id !== a.key), (key) => set({ a: a.key, b: key }))}
          </>
        ) : null}
        <Segment label="맞출 조건" options={DIMS} value={raw.dim} onPick={(dim) => set({ dim, measure: pickMeasure(kind, dim, measure) })} />
        {select('볼 숫자', measure, SAME_DIMS[kind][raw.dim].map((id) => ({ id, name: measureName(id) })), (id) => set({ measure: id as SameMeasure }))}
        <Segment label="보는 값" options={WAYS} value={raw.fitted ? 'fit' : 'real'} onPick={(id) => set({ fitted: id === 'fit' })} />
      </div>
      {kind === 'doctors' && a && b ? (
        <DoctorBoards deck={deck}>{(parts, text) => <Dated text={text}>{result({ kind, a: { key: a.key, name: `${a.name} 원장님` }, b: { key: b.key, name: `${b.name} 원장님` }, parts })}</Dated>}</DoctorBoards>
      ) : raw.dim === 'days' || raw.dim === 'weekday' ? (
        result({ kind: 'period', input: deck.input, now: deck.now, prev: deck.prev, nowName: '이번', prevName: '견준 때', parts: { now: NONE, prev: NONE } })
      ) : 'why' in deck.months ? (
        <p className="text-body text-st-ink-2">{deck.months.why}</p>
      ) : (
        <MonthBoards deck={deck} now={deck.months.pair.nowMonths.at(-1)!} prev={deck.months.pair.prevMonths.at(-1)!}>
          {(parts) => result({ kind: 'period', input: deck.input, now: deck.now, prev: deck.prev, nowName: '이번', prevName: '견준 때', parts })}
        </MonthBoards>
      )}
    </Slide>
  )
}

/** 화면 글에서 0으로 보이는 차이 */
const isFlat = (gap: NonNullable<Adjusted['moved']>) => oneText(Math.abs(gap.value)) === '0'
const NONE: SameParts = { patients: null, revenue: null, arrivals: null }
const Dated = ({ text, children }: { text: string; children: ReactNode }) => (
  <>
    <p className="mb-3 text-small text-st-muted">{text}</p>
    {children}
  </>
)

/** 저장본 한 벌을 읽어 조각 셋으로. 읽는 중 · 실패면 그 자리에 말한다 */
function Board({ clinic, span, children }: { clinic: Clinic; span: Span; children: (parts: SameParts) => ReactNode }) {
  const clinics = useMemo(() => [clinic], [clinic])
  const stats = useClinicBoard(clinics, 'patients', span)
  const state = stats.byId[clinic.id]
  if (state?.kind === 'failed' || stats.status === 'missing') return <Retry onRetry={stats.retry} />
  if (state?.kind !== 'ready') return <Loading text="통계 저장본을 읽는 중이에요" />
  return <>{children(partsOf(state.data))}</>
}
function DoctorBoards({ deck: { input, now, today }, children }: { deck: Deck; children: (parts: SameParts, text: string) => ReactNode }) {
  const picked = useMemo(() => spanFor(now, today), [now, today])
  const text = `${rangeText(comparePeriod(picked.span, today).range)}${picked.exact ? '' : ' · 고른 기간 대신 저장된 기간이에요'}`
  return (
    <Board clinic={input.clinic} span={picked.span}>
      {(parts) => children(parts, text)}
    </Board>
  )
}
function MonthBoards({ deck: { input }, now, prev, children }: { deck: Deck; now: string; prev: string; children: (parts: { now: SameParts; prev: SameParts }) => ReactNode }) {
  const spans = useMemo(() => [now, prev].map((month): Span => ({ kind: 'month', month })), [now, prev])
  const name = (m: string) => `${m.slice(0, 4)}년 ${Number(m.slice(5))}월`
  return (
    <Dated text={`저장된 달끼리 견줘요: 이번 = ${name(now)}, 견준 때 = ${name(prev)}`}>
      <Board clinic={input.clinic} span={spans[0]}>
        {(a) => (
          <Board clinic={input.clinic} span={spans[1]}>
            {(b) => children({ now: a, prev: b })}
          </Board>
        )}
      </Board>
    </Dated>
  )
}

function Result({ ask, dim, measure, fitted }: { ask: SameAsk; dim: Dim; measure: SameMeasure; fitted: boolean }) {
  const out = useMemo(() => compareSame(dim, measure, ask), [dim, measure, ask])
  if ('why' in out) return <p className="text-body text-st-ink-2">{out.why}.</p>
  return (
    <>
      <div className="grid grid-cols-2 not-print:max-md:grid-cols-1 gap-x-8 not-print:max-md:gap-y-5">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-small font-medium text-st-ink-2">
            {measureName(measure)} {fitted ? <BasisTag basis="adjusted" /> : <BasisTag basis="actual" />}
          </p>
          <dl className="mt-2 grid grid-cols-2 not-print:max-md:grid-cols-2 gap-x-6">
            <Big name={out.a.name} value={measureText(measure, fitted ? out.a.adj : out.a.raw)} sub={fitted ? `실제 ${measureText(measure, out.a.raw)}` : null} />
            <Big name={out.b.name} value={measureText(measure, fitted ? out.b.kept : out.b.raw)} sub={fitted && out.b.kept !== out.b.raw ? `실제 ${measureText(measure, out.b.raw)}` : null} />
          </dl>
          <p className="mt-3 flex flex-wrap items-baseline gap-x-2 text-body text-st-ink">
            {fitted ? `${DIM_NAMES[dim]}${josa(DIM_NAMES[dim], '을/를')} 맞춘 차이` : '실제 차이'}
            <Gap gap={fitted ? out.gapAdj : out.gapRaw} />
          </p>
          {fitted ? (
            <p className="text-small text-st-muted">
              {out.moved === null || isFlat(out.moved) ? `맞춰도 ${out.a.name} 값이 거의 그대로예요` : <>맞추니 {out.a.name} 값이 <Gap gap={out.moved} /> 달라졌어요</>}
            </p>
          ) : null}
        </div>
        <ul className={`${LIST} text-body text-st-ink-2`}>
          {out.sentences.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
      {out.rows.length > 0 ? <Cells out={out} measure={measure} /> : null}
    </>
  )
}

const Big = ({ name, value, sub }: { name: string; value: string; sub: string | null }) => (
  <div className="min-w-0">
    <dt className="text-small text-st-muted">{name}</dt>
    <dd className="text-st-22 leading-8 font-semibold text-st-ink tabular-nums">{value}</dd>
    {sub ? <dd className="text-caption text-st-muted">{sub}</dd> : null}
  </div>
)
const Gap = ({ gap }: { gap: Adjusted['gapRaw'] }) => (gap === null ? <span>–</span> : <ChangeText change={{ ...gap, good: null }} className="font-semibold" />)

function Cells({ out, measure }: { out: Adjusted; measure: SameMeasure }) {
  const rate = (side: Adjusted['rows'][number]['a']) => (side?.rate === null || side === null ? '–' : measureText(measure, side.rate))
  const share = (side: Adjusted['rows'][number]['a']) => (side === null ? '–' : `${oneText(side.share)}%`)
  return (
    <div className="mt-5">
      <DataTable
        caption={`${DIM_NAMES[out.dim]} 칸마다 견준 숫자`}
        head={[DIM_NAMES[out.dim], { name: `${out.a.name} 몫`, num: true }, { name: `${out.a.name} 값`, num: true }, { name: `${out.b.name} 몫`, num: true }, { name: `${out.b.name} 값`, num: true }, '썼나요']}
        rows={out.rows.map((r) => ({ key: r.key, cells: [r.label, share(r.a), rate(r.a), share(r.b), rate(r.b), r.used ? '썼어요' : `뺐어요 · ${r.why}`] }))}
      />
    </div>
  )
}
