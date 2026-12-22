'use client'

import { useMemo, type CSSProperties } from 'react'
import { ds } from '@/components/ui/classes'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import { NO_DOCTOR } from '@/lib/analytics/doctorStats'
import type { BoardCtx, BoardItem, BoardTabId, CardModel, Delta, ItemId, SummaryCell, Viz } from '@/types/statsBoard'
import type { BoardData } from './collect'
import { deltaView, pctChange } from './format'
import { cardModel } from './models'
import { splitCells } from './models/revenue'
import { rxSummaryCell } from './models/rx'
import { pairValue, salesGap } from './pairCard'
import { BOARD_TABS, SUMMARY_CELLS, cellName, itemById } from './registry'
import type { RenderValue, ValueParts } from './StatsBoard'
import { yearAgoOf } from './yearAgo'

// 탭 위 4칸(spec stats-board AC-10002.7 → 떨어진 숫자 카드 넷 ui-mockb AC-17205.3, 시안 B .stats-cards · notes.md '탭마다 위 4칸').
// 숫자는 따로 셈하지 않고 그 칸 카드 모델(cardModel)을 다시 읽는다 → 카드와 위 칸 숫자가 다르게 나오지 않는다.
// pick 'num' = 모델 num(없으면 한 줄 글), 그 밖 = 모델이 내놓는 stat4 칸 이름(그림 · 다른 그림 · 카드 안 탭 어디든).
// docN · grpN 칸은 그 병원 N번째 원장님 · 처방 묶음 이름의 stat4 칸도 찾는다. 큰 숫자 · 변화 모양은 카드 틀이 renderValue로 준다.
// 진료·처방 탭 칸(46 '치료 받은 내원' · 45 grpN)은 카드 그림에 stat4가 없어 그 모델 파일의 rxSummaryCell로 읽는다.
// 원장님 탭(카드 50 doc1~doc4)은 그 병원 원장님 수보다 뒤 차례 칸을 그리지 않고(적어도 1칸) 남은 칸이 줄을 나눈다(AC-10032.2).
// 원장님 체크 칸에서 뺀 원장님(ctx.skip)은 지운 목록으로 docN 칸 이름 · 값 · 칸 수를 정한다(AC-10044.4).
// 보이는 원장님(뺀 분 · 진료의 미지정 지움)이 다섯 분 이상이면 카드 50 원장님 매출 칸 가운데 큰 세 분 + '그 밖 {k}분 매출'(AC-10052.3)
// 하루 · 한 주 · 한 달로 볼 때(data.base, spec stats-compare AC-12608.5)는 카드와 같은 ▲▼다: 큰 숫자는 짝지은 카드 그대로, stat4 · 묶음 칸은 짝짓기 전
// 카드에서 읽어(두 줄 막대로 바뀐 카드는 stat4가 없다) 비교할 쪽 자료의 같은 칸과 견준다. 쉰 날이면 ▲▼가 없고, 기간이 정해진 카드는 그대로다
// 요약 탭에서 한 달을 바로 앞과 견줄 때(stats-restore AC-17701.1)는 칸마다 둘째 줄 '작년 같은 때보다 ▲ +n.n%' — 그 칸 카드를 cmp 'yoy'로 한 번 더 만든 % 하나

export const DIM_WHY: Readonly<Record<'rx' | 'doc', string>> = { rx: '처방별로 나눌 수 없는 항목', doc: '원장님별로 나눌 수 없는 항목' }

type Stat4Cell = Extract<Viz, { kind: 'stat4' }>['cells'][number]

function stat4Cells(viz: Viz | null): Stat4Cell[] {
  if (viz === null) return []
  if (viz.kind === 'stat4') return viz.cells
  if (viz.kind === 'tabs') return viz.tabs.flatMap((tab) => stat4Cells(tab.viz))
  return []
}

/** 모델에서 위 칸 값 하나. alias = docN · grpN의 그 병원 이름. 없으면 null */
export function pickValue(model: CardModel, pick: string, alias: string | null): ValueParts | null {
  if (model.kind !== 'ok') return null
  if (pick === 'num') {
    if (model.num === null && model.phrase === null) return null
    return { num: model.num, phrase: model.num === null ? model.phrase : null, delta: model.delta }
  }
  const cells = [...stat4Cells(model.viz), ...stat4Cells(model.alt)]
  const cell = cells.find((one) => one.label === pick) ?? (alias === null ? undefined : cells.find((one) => one.label === alias))
  return cell === undefined ? null : { num: cell.num, phrase: null, delta: cell.delta }
}

/** 위 칸이 차례로 세는 원장님: 병원 원장님 가운데 뺀 원장님(ctx.skip)을 지운 목록 */
function shownDoctors(data: BoardData, ctx: BoardCtx): readonly { code: string; name: string }[] {
  const skip = ctx.skip ?? []
  return skip.length === 0 ? data.clinic.doctors : data.clinic.doctors.filter((doctor) => !skip.includes(doctor.name))
}

/** docN → N번째 원장님 이름(뺀 원장님 지운 목록), grpN → N번째 처방 묶음 이름 */
function aliasOf(pick: string, data: BoardData, doctors: readonly { name: string }[]): string | null {
  const doc = /^doc(\d)$/.exec(pick)
  if (doc !== null) return doctors[Number(doc[1]) - 1]?.name ?? null
  const grp = /^grp(\d)$/.exec(pick)
  if (grp !== null) return data.clinic.groups[Number(grp[1]) - 1]?.name ?? null
  return null
}

/** 둘째 줄(작년 같은 때보다): 글 · 늘고 준 뜻 */
type YearLine = { text: string; tone: Tone }
type Shown = { item: ItemId; name: string; value: ValueParts | null; dim: 'rx' | 'doc' | null; spark: number[]; year: YearLine | null }

// 원장님 다섯 분부터 위 칸(AC-10052.3): 카드 50 원장님 매출 칸(만원)에서 큰 세 분 + 그 밖 k분
const DOC_CARD: ItemId = 'c50'
const MANY_DOCTORS = 5
const TOP_DOCTORS = 3

/** 그 밖 칸 변화 = 칸 변화의 합(abs 합, 비율 = abs 합 ÷ |앞 기간 합| × 100의 소수 첫째 자리 0 쪽 버림). 변화 없는 칸이 하나라도 있으면 null */
function sumDelta(cells: readonly Stat4Cell[]): Delta {
  let abs = 0
  let prev = 0
  for (const cell of cells) {
    if (cell.delta === null) return null
    abs += cell.delta.abs
    prev += cell.num.value - cell.delta.abs
  }
  const pct = prev === 0 ? null : Math.trunc((abs * 1000) / Math.abs(prev)) / 10 || 0
  return { abs, pct, unit: '만원', rate: false, better: 'up' }
}

/** 값 큰 차례(같으면 병원 원장님 차례) 매출 칸 있는 분 → 매출 칸 없는 분(병원 차례, –) 앞 세 칸 + 나머지 합 칸 */
function topCells(model: CardModel, doctors: readonly string[], deltaOf: (cell: Stat4Cell) => Delta): { name: string; value: ValueParts | null }[] {
  const byName = new Map<string, Stat4Cell>()
  if (model.kind === 'ok') {
    for (const cell of [...stat4Cells(model.viz), ...stat4Cells(model.alt)]) {
      if (doctors.includes(cell.label) && !byName.has(cell.label)) byName.set(cell.label, { ...cell, delta: deltaOf(cell) })
    }
  }
  const valueOf = (name: string) => byName.get(name)?.num.value ?? 0
  const ranked = [...doctors.filter((name) => byName.has(name)).sort((a, b) => valueOf(b) - valueOf(a)), ...doctors.filter((name) => !byName.has(name))]
  const rest = ranked.slice(TOP_DOCTORS).flatMap((name) => byName.get(name) ?? [])
  return [
    ...ranked.slice(0, TOP_DOCTORS).map((name) => {
      const cell = byName.get(name)
      return { name: `${name} 매출`, value: cell === undefined ? null : { num: cell.num, phrase: null, delta: cell.delta } }
    }),
    {
      name: `그 밖 ${ranked.length - TOP_DOCTORS}분 매출`,
      value: rest.length === 0 ? null : { num: { value: rest.reduce((sum, cell) => sum + cell.num.value, 0), unit: '만원', digits: 0 }, phrase: null, delta: sumDelta(rest) },
    },
  ]
}

/** 원장님 탭 docN 칸은 그 병원 원장님이 N분 이상일 때만(원장님 목록이 비어도 첫 칸은 남긴다) */
function shownCells(tab: BoardTabId, doctorCount: number): readonly SummaryCell[] {
  const cells = SUMMARY_CELLS[tab]
  if (tab !== 'people') return cells
  const doctors = Math.max(doctorCount, 1)
  return cells.filter((cell) => {
    const doc = /^doc(\d)$/.exec(cell.pick)
    return doc === null || Number(doc[1]) <= doctors
  })
}

/** 카드 한 장: shown = 그 카드에 보이는 모델, now · was = 짝짓기 전 두 쪽 모델(비교할 쪽이 없으면 was는 null), use = 모델이 쓴 거르기 */
type Found = { shown: CardModel; now: CardModel; was: CardModel | null; use: BoardCtx; dim: 'rx' | 'doc' | null }
const NO_CARD: CardModel = { kind: 'empty', note: { title: '', text: '' } }

function findCard(item: BoardItem | undefined, data: BoardData, ctx: BoardCtx): Found {
  if (item === undefined) return { shown: NO_CARD, now: NO_CARD, was: null, use: ctx, dim: null }
  const first = cardModel(item, data, ctx)
  // 거르기를 못 따르는 카드는 숨기지 않고 처방 · 원장님 전체 값을 흐리게(카드와 같은 규칙)
  const dim = first.kind === 'dim' ? first.why : null
  const use: BoardCtx = dim === null ? ctx : { ...ctx, rx: { kind: 'all' }, doc: null }
  const shown = dim === null ? first : cardModel(item, data, use)
  if (data.base === undefined || item.period !== 'view') return { shown, now: shown, was: null, use, dim }
  return { shown, now: cardModel(item, { ...data, base: undefined }, use), was: data.base.data === null || salesGap(item, data, use) ? null : cardModel(item, data.base.data, use), use, dim }
}

/** 둘째 줄: 그 칸 카드를 작년 같은 때와 견준(cmp 'yoy') 짝짓기 전 모델의 비율 변화. 늘면 '▲ +n.n%' · 줄면 '▼ −n.n%' · 같으면 '– 0%', %가 없으면 null */
function yearLine(item: BoardItem | undefined, data: BoardData, ctx: BoardCtx): YearLine | null {
  const { now } = findCard(item, data, { ...ctx, cmp: 'yoy' })
  if (now.kind !== 'ok' || now.delta === null) return null
  const change = pctChange(now.delta.pct)
  if (change === null) return null
  if (change.dir === 'flat') return { text: `${change.text}%`, tone: 'flat' }
  return { text: `${change.arrow} ${change.text}`, tone: (change.dir === 'up') === (now.delta.better === 'up') ? 'good' : 'bad' }
}

/** 두 비교(바로 앞 + 작년 같은 때)를 함께 보는지: 한 달을 바로 앞과 · 원장님을 고르지 않고(AC-17701.1 · AC-17701.2) */
const twoWay = (data: BoardData, ctx: BoardCtx) => ctx.cmp === 'prev' && ctx.doc === null && yearAgoOf(data.period) !== null

// 3 급여·비급여·기타 그림이 두 비교 표면(AC-17701.3) stat4 칸이 없어 그 모델 파일의 같은 칸(splitCells)을 읽는다
const SPLIT_CARD: ItemId = 'c3'
function cellValue(model: CardModel, item: ItemId, pick: string, alias: string | null, from: BoardData, ctx: BoardCtx): ValueParts | null {
  const value = pickValue(model, pick, alias)
  if (value !== null || item !== SPLIT_CARD || model.kind !== 'ok' || model.viz?.kind !== 'table') return value
  const cell = splitCells(from, ctx).find((one) => one.label === pick)
  return cell === undefined ? null : { num: cell.num, phrase: null, delta: cell.delta }
}

/** 짝짓기 전 칸 값에 비교할 쪽 같은 칸과의 ▲▼를 붙인다(AC-12608.5) */
function versus(item: BoardItem | undefined, data: BoardData, now: ValueParts | null, was: ValueParts | null): ValueParts | null {
  if (now === null || item === undefined || data.base === undefined || item.period !== 'view') return now
  return data.base.lack === 'closed' ? { ...now, delta: null } : pairValue(now, was, item)
}

function cellsOf(tab: BoardTabId, data: BoardData, ctx: BoardCtx): Shown[] {
  const cards = new Map<ItemId, Found>()
  const cardOf = (id: ItemId) => {
    const found = cards.get(id) ?? findCard(itemById(id), data, ctx)
    cards.set(id, found)
    return found
  }
  const month = `${Number(addMonths(monthOf(data.period.today), -1).slice(5, 7))}월`
  const doctors = shownDoctors(data, ctx)
  if (tab === 'people') {
    const named = [...new Set(doctors.map((one) => one.name))].filter((name) => name !== NO_DOCTOR)
    if (named.length >= MANY_DOCTORS) {
      const { now, was, dim } = cardOf(DOC_CARD)
      const deltaOf = ({ label, num, delta }: Stat4Cell) =>
        versus(itemById(DOC_CARD), data, { num, phrase: null, delta }, was === null ? null : pickValue(was, label, null))?.delta ?? null
      return topCells(now, named, deltaOf).map((cell) => ({ item: DOC_CARD, ...cell, dim, spark: [], year: null }))
    }
  }
  const names = { doctors: doctors.map((one) => one.name), groups: data.clinic.groups.map((one) => one.name), month }
  const withYear = tab === 'summary' && twoWay(data, ctx)
  return shownCells(tab, doctors.length).map((cell) => {
    const item = itemById(cell.item)
    const { shown, now, was, use, dim } = cardOf(cell.item)
    const name = cellName(cell, names)
    if (tab === 'rx') {
      // 카드가 빈 자리(불러오지 않음 등)면 칸도 –. 흐린 칸은 카드와 같이 처방 · 원장님 전체 값
      const read = (model: CardModel | null, from: BoardData | null | undefined): ValueParts | null => {
        const value = model?.kind !== 'ok' || !from ? null : rxSummaryCell(from, use, cell.pick)
        return value === null ? null : { num: value.num, phrase: null, delta: value.delta }
      }
      return { item: cell.item, name, value: versus(item, data, read(shown, data), read(was, data.base?.data)), dim, spark: [], year: null }
    }
    if (cell.pick === 'num') return { item: cell.item, name, value: pickValue(shown, cell.pick, null), dim, spark: sparkOf(shown), year: withYear ? yearLine(item, data, ctx) : null }
    const alias = aliasOf(cell.pick, data, doctors)
    const before = was === null || !data.base?.data ? null : cellValue(was, cell.item, cell.pick, alias, data.base.data, use)
    return { item: cell.item, name, value: versus(item, data, cellValue(now, cell.item, cell.pick, alias, data, use), before), dim, spark: [], year: null }
  })
}

// 떨어진 숫자 카드 넷(ui-mockb AC-17205.3, 시안 B .stats-cards · .metric): 사이 14px 격자, 카드마다 숫자 카드 모양(ds.metric.card) · 마우스 빛(data-track) ·
// 등장(data-rise, 160 + i·94ms) · 늘고 준 뜻 테두리(좋아짐 positive · 나빠짐 negative · 그 밖 plain) · 작은 선(그 칸 카드 그림의 값, 두 점 이상일 때만).
// 카드는 지금처럼 누르는 단추(그 카드로 가기)이고 이름 · 값 글 · 흐림(거르기를 못 따르는 칸)은 그대로다
const CARD = `${ds.metric.card} cursor-pointer text-left transition hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent`
// 칸 수만큼 줄을 나눈다(원장님 탭은 원장님 수에 따라 1~4칸). 폰(768px 미만, mobile-ui AC-18703.2)은 2칸 이상이면 2열, 1칸은 한 열 그대로
const COLS = ['grid-cols-1', 'grid-cols-2 max-md:grid-cols-2', 'grid-cols-3 max-md:grid-cols-2', 'grid-cols-4 max-md:grid-cols-2'] as const
const RISE_MS = 160
const RISE_STEP_MS = 94

type Tone = 'good' | 'bad' | 'flat'
const FRAME: Record<Tone, string> = { good: ds.edge.positive, bad: ds.edge.negative, flat: ds.metric.plain }
const SPARK: Record<Tone, string> = { good: 'stroke-positive', bad: 'stroke-negative', flat: 'stroke-accent' }
// 둘째 줄 % 색(Delta와 같은 뜻 색, 시안 stats-restore .tile .yoy)
const YEAR_TONE: Record<Tone, string> = { good: 'text-positive', bad: 'text-negative', flat: 'text-st-ink-2' }

function toneOf(value: ValueParts | null): Tone {
  if (value === null || value.delta === null) return 'flat'
  return deltaView(value.delta, value.num?.value ?? null)?.tone ?? 'flat'
}

/** 작은 선 값: 큰 숫자 칸(pick 'num')의 카드 그림이 그 숫자의 흐름일 때(작은 선 · 막대 · 한 줄 선)만 — 유한한 값만 */
function sparkOf(model: CardModel): number[] {
  if (model.kind !== 'ok' || model.viz === null) return []
  const viz = model.viz
  const values = viz.kind === 'spark' || viz.kind === 'bars' ? viz.values : viz.kind === 'lines' && viz.series.length === 1 ? viz.series[0]!.values : []
  return values.filter((one): one is number => typeof one === 'number' && Number.isFinite(one))
}

// 작은 선(시안 B spark · curve): 600×200 칸에 곡선(dx = 칸 사이 × .38), 위아래 1씩 여유. 칸 비율(3:1)이 그림과 같아 늘리지 않으므로 선 긋기가 토막 나지 않는다
function curve(values: readonly number[]): string {
  const lo = Math.min(...values) - 1
  const hi = Math.max(...values) + 1
  const x = (i: number) => (i * 600) / (values.length - 1)
  const y = (i: number) => ((hi - values[i]!) * 200) / (hi - lo)
  const r = (v: number) => Math.round(v * 10) / 10
  return values
    .map((_, i) => {
      if (i === 0) return `M0 ${r(y(0))}`
      const dx = (x(i) - x(i - 1)) * 0.38
      return `C${r(x(i - 1) + dx)} ${r(y(i - 1))} ${r(x(i) - dx)} ${r(y(i))} ${r(x(i))} ${r(y(i))}`
    })
    .join(' ')
}

function Spark({ values, tone, at }: { values: readonly number[]; tone: Tone; at: number }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 600 200" className="pointer-events-none absolute right-4.5 bottom-3.75 aspect-[3/1] w-[28%] overflow-visible">
      <path
        data-draw=""
        pathLength={1}
        d={curve(values)}
        fill="none"
        stroke="currentColor"
        strokeWidth="12"
        strokeLinecap="round"
        className={SPARK[tone]}
        style={{ '--draw-at': `${at + 150}ms` } as CSSProperties}
      />
    </svg>
  )
}

type Props = { tab: BoardTabId; data: BoardData; ctx: BoardCtx; renderValue: RenderValue; onJump: (item: ItemId) => void }

export function SummaryRow({ tab, data, ctx, renderValue, onJump }: Props) {
  const cells = useMemo(() => cellsOf(tab, data, ctx), [tab, data, ctx])
  const tabName = BOARD_TABS.find((one) => one.id === tab)?.name ?? ''
  return (
    <div role="group" aria-label={`${tabName} 위 ${cells.length}칸`} className={`grid ${COLS[cells.length - 1] ?? COLS[3]} gap-3.5`}>
      {cells.map((cell, i) => {
        const tone = toneOf(cell.value)
        const delay = RISE_MS + i * RISE_STEP_MS
        return (
          <button
            key={`${cell.item}:${i}`}
            type="button"
            data-track=""
            data-rise=""
            style={{ '--rise-delay': `${delay}ms` } as CSSProperties}
            title={cell.dim === null ? undefined : DIM_WHY[cell.dim]}
            onClick={() => onJump(cell.item)}
            className={`${CARD} ${FRAME[tone]}${cell.dim === null ? '' : ' opacity-40'}`}
          >
            <span className="block text-st-15 font-medium text-ink">{cell.name}</span>
            <span className="mt-1.75 mb-2 block whitespace-nowrap">
              {cell.value === null ? <span className="text-heading font-semibold text-muted">–</span> : renderValue(cell.value, 'summary')}
            </span>
            {cell.year === null ? null : (
              <span className="-mt-1 mb-1 flex items-center gap-1.5 text-small text-muted">
                작년 같은 때보다 <span className={`font-semibold whitespace-nowrap ${YEAR_TONE[cell.year.tone]}`}>{cell.year.text}</span>
              </span>
            )}
            {cell.spark.length >= 2 ? <Spark values={cell.spark} tone={tone} at={delay} /> : null}
          </button>
        )
      })}
    </div>
  )
}
