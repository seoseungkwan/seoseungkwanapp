'use client'

import type { ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { addMonths, monthRange } from '@/lib/analytics/dates'
import { exactText } from '@/lib/consulting/benchmark'
import { doctorTable, type DoctorCell, type Scope } from '@/lib/consulting/meeting'
import { changeOf, fairChange, isTotal, lastWholeMonth, METRICS, metricOf, unfair, type Change } from '@/lib/consulting/metrics'
import { compareRangeOf, rangeText } from '@/lib/consulting/period'
import type { ClinicInput, MetricId, Value } from '@/types/consulting'
import type { DateRange } from '@/types/dates'
import { BasisTag, ChangeText } from '../parts/cards'
import { DataTable } from '../parts/DataTable'
import { MonthBars, Slide } from './Slide'
import type { Deck, MonthSide } from './useDeck'

// 핵심 숫자 장(AC-13213.1 · AC-13213.2): 숫자를 누르면 그 자리에서 열두 달 그림과 견줄 표가 열린다.
// 원장님을 고르거나 빼면 의원 전체 숫자 대신 그분들 합(달 저장본)을 보인다

const WHOLE: readonly MetricId[] = ['revenue', 'revenuePerDay', 'visitsPerDay', 'freshPerDay', 'backPerDay', 'perVisit', 'revisit30', 'laborRatio']
const PART: readonly MetricId[] = ['revenue', 'visits', 'fresh', 'visitsPerDay', 'perVisit', 'revisit30']
const MONTHS = 12
const MAN = 10_000
const PLAIN_PART: Partial<Record<MetricId, string>> = { visitsPerDay: '진료한 날 하루 내원' }

/** 원장님 합의 지표 하나 */
export function cellValue(cell: DoctorCell | null, id: MetricId): number | null {
  if (cell === null) return null
  switch (id) {
    case 'revenue':
      return cell.amount
    case 'visits':
      return cell.visits
    case 'fresh':
      return cell.fresh
    case 'visitsPerDay':
      return cell.visitsPerDay
    case 'perVisit':
      return cell.perVisit
    case 'revisit30':
      return cell.revisit?.rate ?? null
    default:
      return null
  }
}
const chartOf = (id: MetricId, value: number | null) => (value === null ? null : METRICS[id].unit === '원' && id !== 'perVisit' ? Math.trunc(value / MAN) : value)
const chartUnit = (id: MetricId) => (METRICS[id].unit === '원' && id !== 'perVisit' ? '만원' : METRICS[id].unit)
const show = (id: MetricId, value: number | null) => (value === null ? '–' : exactText(id, value))

type Picked = { id: MetricId; name: string; value: number | null; before: number | null; change: Change | null; /** 견주지 않은 까닭 */ gap?: string | null; why?: string; basis?: 'actual' | 'adjusted' | 'estimate' }

export function NumbersSlide({ deck, onLook }: { deck: Deck; onLook: (metric: MetricId | null) => void }) {
  const { draft, input, now, prev, months } = deck
  const scoped = draft.scope.mode !== 'all' && draft.scope.keys.length > 0
  const side = scoped && !('why' in months) ? months : null
  const cells: Picked[] = side
    ? PART.map((id) => [id, cellValue(side.doctors.total.now, id), cellValue(side.doctors.total.prev, id)] as const).map(([id, value, before]) => ({ id, name: PLAIN_PART[id] ?? METRICS[id].name, value, before, change: changeOf(id, value, before), why: id === 'revisit30' ? '30일이 지난 신환이 10명은 있어야 세요' : '금액을 모르는 원장님이 있어요', basis: 'actual' }))
    : WHOLE.map((id) => {
        const [a, b] = [metricOf(id, input, now), metricOf(id, input, prev)]
        return { id, name: METRICS[id].name, value: a.value, before: b.value, change: fairChange(id, a, b), gap: isTotal(id) ? null : unfair(id, a, b), ...(a.value === null ? { why: a.why } : { basis: a.basis }) }
      })
  const open = cells.find((c) => c.id === draft.look.metric)
  const holes = side ? null : unfair('revenue', metricOf('revenue', input, now), metricOf('revenue', input, prev))
  return (
    <Slide
      title="핵심 숫자"
      desc={side ? `${whoText(deck, side)} · ${side.nowText}, 견준 때 ${side.prevText}` : `${deck.nowText} · 견준 때 ${deck.prevText}${scoped ? ' · 원장님별 숫자가 없어 의원 전체예요' : ''}`}
    >
      <div className={`grid gap-x-6 gap-y-3 ${side ? 'grid-cols-3 not-print:max-md:grid-cols-2' : 'grid-cols-4 not-print:max-md:grid-cols-2'}`}>
        {cells.map((c) => (
          <NumberCell key={c.id} cell={c} open={open?.id === c.id} onToggle={() => onLook(open?.id === c.id ? null : c.id)} />
        ))}
      </div>
      {holes ? <p className="mt-4 text-small text-st-ink-2">{holes}. 하루 평균으로 견준 것을 봐 주세요.</p> : null}
      {open ? side ? <PartDetail deck={deck} side={side} open={open} /> : <WholeDetail input={input} now={now} prev={prev} open={open} /> : <p data-board-noprint className="mt-4 text-caption text-st-muted">숫자를 누르면 열두 달 흐름과 표가 열려요</p>}
    </Slide>
  )
}

export function whoText({ draft, doctors }: Pick<Deck, 'draft' | 'doctors'>, side: MonthSide): string {
  const names = draft.scope.keys.map((key) => doctors.get(key)).filter(Boolean).join(' · ')
  return draft.scope.mode === 'skip' ? `${names} 원장님을 뺀 ${side.doctors.rows.filter((r) => r.now).length}분 합` : `${names} 원장님`
}

// 인쇄(body.board-print)는 표 밖 단추를 숨긴다 → 숫자는 단추 밖에 두고 단추는 칸을 덮는 투명한 자리로만 쓴다
function NumberCell({ cell, open, onToggle }: { cell: Picked; open: boolean; onToggle: () => void }) {
  return (
    <div className={`relative -mx-3 min-w-0 rounded-st-sm px-3 py-2 ${open ? 'bg-accent-soft' : 'hover:bg-st-canvas'}`}>
      <div className="flex flex-wrap items-center gap-x-1.5 text-small font-medium text-st-ink-2">
        {cell.name}
        {cell.basis && cell.basis !== 'actual' ? <BasisTag basis={cell.basis} /> : null}
      </div>
      <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <span className="text-st-22 leading-8 font-semibold text-st-ink tabular-nums">{show(cell.id, cell.value)}</span>
        <ChangeText change={cell.change} className="text-small font-semibold" />
      </p>
      <p className="text-caption text-st-muted">{cell.value === null ? cell.why : cell.before === null ? '견준 때 숫자가 없어요' : `견준 때 ${show(cell.id, cell.before)}${cell.gap ? ` · ${cell.gap}` : ''}`}</p>
      <button type="button" aria-label={`${cell.name} 자세히`} aria-expanded={open} onClick={onToggle} className={`absolute inset-0 cursor-pointer rounded-st-sm ${ds.focusRing}`} />
    </div>
  )
}

const lastMonths = (today: string) => Array.from({ length: MONTHS }, (_, i) => addMonths(lastWholeMonth(today), i - MONTHS + 1))

function WholeDetail({ input, now, prev, open }: { input: ClinicInput; now: DateRange; prev: DateRange; open: Picked }) {
  const months = lastMonths(input.today)
  const at = (range: DateRange): Value => (range.from < input.series.from ? { value: null, why: '' } : metricOf(open.id, input, range))
  const yoy = compareRangeOf(now, { kind: 'yoy' }, input.today)
  const lines: [string, DateRange][] = [['이번', now], ['견준 때', prev], ...(yoy.from === prev.from && yoy.to === prev.to ? [] : ([['작년 같은 때', yoy]] as [string, DateRange][]))]
  return (
    <Detail name={open.name} plain={METRICS[open.id].plain}>
      <MonthBars title={`${open.name} 열두 달`} months={months} values={months.map((m) => chartOf(open.id, at(monthRange(m)).value))} unit={chartUnit(open.id)} />
      <DataTable
        caption={`${open.name} 견주기`}
        head={['때', '기간', { name: open.name, num: true }, { name: '이번과의 차이', num: true }]}
        rows={lines.map(([name, range]) => {
          const value = at(range)
          return { key: name, cells: [name, rangeText(range), show(open.id, value.value), name === '이번' ? '' : <ChangeText key="c" change={fairChange(open.id, at(now), value)} />] }
        })}
      />
    </Detail>
  )
}

const scopedAt = (input: ClinicInput, month: string, scope: Scope): DoctorCell | null => {
  const board = input.months.find((m) => m.month === month && m.full)
  return board ? doctorTable(board, board, scope).total.now : null
}

function PartDetail({ deck: { input, draft }, side, open }: { deck: Deck; side: MonthSide; open: Picked }) {
  const months = lastMonths(input.today)
  return (
    <Detail name={open.name} plain={open.id === 'visitsPerDay' ? '내원을 원장님이 진료한 날 수로 나눈 값이에요' : METRICS[open.id].plain}>
      <MonthBars title={`${open.name} 열두 달`} months={months} values={months.map((m) => chartOf(open.id, cellValue(scopedAt(input, m, draft.scope), open.id)))} unit={chartUnit(open.id)} />
      <DataTable
        caption={`원장님별 ${open.name}`}
        head={['원장님', { name: side.nowText, num: true }, { name: side.prevText, num: true }, { name: '차이', num: true }]}
        rows={side.doctors.rows.map((r) => {
          const [a, b] = [cellValue(r.now, open.id), cellValue(r.prev, open.id)]
          return { key: r.key, cells: [r.name, show(open.id, a), show(open.id, b), <ChangeText key="c" change={changeOf(open.id, a, b)} />] }
        })}
      />
    </Detail>
  )
}

export function Detail({ name, plain, children }: { name: string; plain?: string; children: ReactNode }) {
  return (
    <section aria-label={`${name} 자세히`} className="mt-5 border-t border-st-line pt-5">
      {plain ? <p className="mb-3 text-small text-st-ink-2">{plain}</p> : null}
      <div className="grid gap-5">{children}</div>
    </section>
  )
}
