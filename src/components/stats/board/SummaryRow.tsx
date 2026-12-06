'use client'

import { useMemo } from 'react'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import { NO_DOCTOR } from '@/lib/analytics/doctorStats'
import type { BoardCtx, BoardTabId, CardModel, Delta, ItemId, SummaryCell, Viz } from '@/types/statsBoard'
import type { BoardData } from './collect'
import { cardModel } from './models'
import { rxSummaryCell } from './models/rx'
import { BOARD_TABS, SUMMARY_CELLS, cellName, itemById } from './registry'
import type { RenderValue, ValueParts } from './StatsBoard'

// 탭 위 4칸(spec stats-board AC-10002.7, 시안 index.html .sumrow · notes.md '탭마다 위 4칸').
// 숫자는 따로 셈하지 않고 그 칸 카드 모델(cardModel)을 다시 읽는다 → 카드와 위 칸 숫자가 다르게 나오지 않는다.
// pick 'num' = 모델 num(없으면 한 줄 글), 그 밖 = 모델이 내놓는 stat4 칸 이름(그림 · 다른 그림 · 카드 안 탭 어디든).
// docN · grpN 칸은 그 병원 N번째 원장님 · 처방 묶음 이름의 stat4 칸도 찾는다. 큰 숫자 · 변화 모양은 카드 틀이 renderValue로 준다.
// 진료·처방 탭 칸(46 '치료 받은 내원' · 45 grpN)은 카드 그림에 stat4가 없어 그 모델 파일의 rxSummaryCell로 읽는다.
// 원장님 탭(카드 50 doc1~doc4)은 그 병원 원장님 수보다 뒤 차례 칸을 그리지 않고(적어도 1칸) 남은 칸이 줄을 나눈다(AC-10032.2).
// 원장님 체크 칸에서 뺀 원장님(ctx.skip)은 지운 목록으로 docN 칸 이름 · 값 · 칸 수를 정한다(AC-10044.4).
// 보이는 원장님(뺀 분 · 진료의 미지정 지움)이 다섯 분 이상이면 카드 50 원장님 매출 칸 가운데 큰 세 분 + '그 밖 {k}분 매출'(AC-10052.3)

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

type Shown = { item: ItemId; name: string; value: ValueParts | null; dim: 'rx' | 'doc' | null }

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
function topCells(model: CardModel, doctors: readonly string[]): { name: string; value: ValueParts | null }[] {
  const byName = new Map<string, Stat4Cell>()
  if (model.kind === 'ok') {
    for (const cell of [...stat4Cells(model.viz), ...stat4Cells(model.alt)]) {
      if (doctors.includes(cell.label) && !byName.has(cell.label)) byName.set(cell.label, cell)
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

function cellsOf(tab: BoardTabId, data: BoardData, ctx: BoardCtx): Shown[] {
  const models = new Map<ItemId, { model: CardModel; dim: 'rx' | 'doc' | null }>()
  const modelOf = (id: ItemId) => {
    const known = models.get(id)
    if (known !== undefined) return known
    const item = itemById(id)
    let found: { model: CardModel; dim: 'rx' | 'doc' | null } = { model: { kind: 'empty', note: { title: '', text: '' } }, dim: null }
    if (item !== undefined) {
      const model = cardModel(item, data, ctx)
      // 거르기를 못 따르는 카드는 숨기지 않고 처방 · 원장님 전체 값을 흐리게(카드와 같은 규칙)
      found = model.kind === 'dim' ? { model: cardModel(item, data, { ...ctx, rx: { kind: 'all' }, doc: null }), dim: model.why } : { model, dim: null }
    }
    models.set(id, found)
    return found
  }
  const month = `${Number(addMonths(monthOf(data.period.today), -1).slice(5, 7))}월`
  const doctors = shownDoctors(data, ctx)
  if (tab === 'people') {
    const named = [...new Set(doctors.map((one) => one.name))].filter((name) => name !== NO_DOCTOR)
    if (named.length >= MANY_DOCTORS) {
      const { model, dim } = modelOf(DOC_CARD)
      return topCells(model, named).map((cell) => ({ item: DOC_CARD, ...cell, dim }))
    }
  }
  const names = { doctors: doctors.map((one) => one.name), groups: data.clinic.groups.map((one) => one.name), month }
  return shownCells(tab, doctors.length).map((cell) => {
    const { model, dim } = modelOf(cell.item)
    if (tab === 'rx') {
      // 카드가 빈 자리(불러오지 않음 등)면 칸도 –. 흐린 칸은 카드와 같이 처방 · 원장님 전체 값
      const value = model.kind !== 'ok' ? null : rxSummaryCell(data, dim === null ? ctx : { ...ctx, rx: { kind: 'all' }, doc: null }, cell.pick)
      return { item: cell.item, name: cellName(cell, names), value: value === null ? null : { num: value.num, phrase: null, delta: value.delta }, dim }
    }
    return { item: cell.item, name: cellName(cell, names), value: pickValue(model, cell.pick, aliasOf(cell.pick, data, doctors)), dim }
  })
}

const CELL =
  'relative min-w-0 cursor-pointer rounded-st px-5 py-4 text-left transition hover:bg-st-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
// 칸 사이 세로 줄(시안 .scell + .scell::before)
const DIVIDER = "before:absolute before:top-3.5 before:bottom-3.5 before:left-0 before:w-px before:bg-st-line before:content-['']"
// 칸 수만큼 줄을 나눈다(원장님 탭은 원장님 수에 따라 1~4칸)
const COLS = ['grid-cols-1', 'grid-cols-2', 'grid-cols-3', 'grid-cols-4'] as const

type Props = { tab: BoardTabId; data: BoardData; ctx: BoardCtx; renderValue: RenderValue; onJump: (item: ItemId) => void }

export function SummaryRow({ tab, data, ctx, renderValue, onJump }: Props) {
  const cells = useMemo(() => cellsOf(tab, data, ctx), [tab, data, ctx])
  const tabName = BOARD_TABS.find((one) => one.id === tab)?.name ?? ''
  return (
    <div role="group" aria-label={`${tabName} 위 ${cells.length}칸`} className={`grid ${COLS[cells.length - 1] ?? 'grid-cols-4'} rounded-st bg-surface shadow-st-card`}>
      {cells.map((cell, i) => (
        <button
          key={`${cell.item}:${i}`}
          type="button"
          title={cell.dim === null ? undefined : DIM_WHY[cell.dim]}
          onClick={() => onJump(cell.item)}
          className={`${CELL}${i > 0 ? ` ${DIVIDER}` : ''}${cell.dim === null ? '' : ' opacity-40'}`}
        >
          <span className="block text-small font-medium text-st-ink-2">{cell.name}</span>
          <span className="mt-0.5 block whitespace-nowrap">
            {cell.value === null ? <span className="text-st-22 font-semibold text-st-muted">–</span> : renderValue(cell.value, 'summary')}
          </span>
        </button>
      ))}
    </div>
  )
}
