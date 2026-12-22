'use client'

import { Fragment } from 'react'
import { Delta } from '@/components/stats/board/Delta'
import { Viz } from '@/components/stats/board/viz/Viz'
import type { VizScale } from '@/components/stats/board/viz/scale'
import type { BoardCtx, BoardItem, CardModel, Viz as VizModel } from '@/types/statsBoard'
import { isDense, openDelta, openMinWidth, openMode, openScales, openSize, openViz } from './openViz'
import { HospitalChips } from './StatsTable'
import { ADDED, TEXT } from './texts'
import type { Cell, CompareHospital, HospitalHead, TableRow } from './types'

// 펼친 줄(spec compare-all REQ-12514, design.md §11, 시안 docs/mockups/compare-all .xw · .card): 카드 이름 · [?] 글 아래에 의원마다 카드 한 장,
// 숫자 없는 의원은 맨 아래에 까닭별로 이름만. 표 줄과 칸은 StatsTable이 그리고 여기는 그 안쪽이다 — 왼쪽에 붙고 너비가 표 칸의 보이는 너비(--cw)라
// 표를 옆으로 밀어도 제자리다. 그림은 통계 탭 Viz(거르기 · 고르기 손잡이 없음)이고 의원끼리 같은 눈금이다. 읽기 · 셈 없음 — 모델은 부르는 쪽이 준다

const CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }

const BOX = 'sticky left-0 border-l-3 border-accent px-4 pt-3 pb-4'
const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(266px,1fr))] gap-3'
const CARD = 'flex min-w-0 flex-col rounded-st border-2 bg-surface px-4 py-3 shadow-st-card'
const NOTE = 'mt-1 text-caption text-st-muted'
// 중간 크기 그림(폭 456)이 좁은 카드에서 절반 남짓으로 줄어든다 → 높이도 같이 줄이고(빈 자리 없음), 그림 안 글자는 읽히게 키운다.
// 세 목록을 나란히 놓는 특수 부품(c21)은 카드가 좁아 이름이 잘리므로 한 줄로 쌓는다
const VIZ = 'mt-2 min-w-0 [&_.grid-cols-3]:grid-cols-1 [&_svg]:h-auto [&_svg_text]:text-body'
const DENSE = '[&_svg_text.gf]:text-caption'

/** 큰 숫자 뒤의 단위(시안처럼 작게) */
const UNIT = /(만 원|원|명|건|%|분|가지|일)$/

function BigNumber({ text }: { text: string }) {
  const unit = UNIT.exec(text)?.[0] ?? ''
  return (
    <span data-part="num" className="text-heading-m font-semibold whitespace-nowrap text-st-ink">
      {text.slice(0, text.length - unit.length)}
      {unit === '' ? null : <small className="ml-px text-small text-st-ink-2">{unit}</small>}
    </span>
  )
}

type Place = { hospital: CompareHospital; head: HospitalHead | undefined; cell: Cell; model: CardModel | undefined }
const vizOf = ({ model }: Place): VizModel | null => (model?.kind === 'ok' && model.viz !== null ? openViz(model.viz) : null)

function CardViz({ viz, scale }: { viz: VizModel; scale: VizScale | null }) {
  const minWidth = openMinWidth(viz)
  const drawn = <Viz viz={viz} size={openSize(viz)} ctx={CTX} mode={openMode(viz)} readOnly scale={scale} narrow />
  return (
    <div data-part="viz" className={[VIZ, isDense(viz) ? DENSE : '', minWidth === null ? '' : 'overflow-x-auto'].filter(Boolean).join(' ')}>
      {minWidth === null ? drawn : <div style={{ minWidth }}>{drawn}</div>}
    </div>
  )
}

function HospitalCard({ place, item, note, scale }: { place: Place; item: BoardItem; note: string; scale: VizScale | null }) {
  const { hospital, head, cell, model } = place
  const viz = vizOf(place)
  return (
    <article aria-label={hospital.name} className={`${CARD} ${hospital.own ? 'border-st-h2' : 'border-transparent'}`}>
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
        <h4 className="text-small font-semibold text-st-ink-2">{hospital.name}</h4>
        <HospitalChips head={head} />
      </div>
      {cell.kind === 'num' ? (
        <>
          <p data-part="note" className={NOTE}>
            {note}
          </p>
          <div title={cell.title ?? undefined} className="flex flex-wrap items-baseline gap-x-2">
            <BigNumber text={cell.text} />
            {model?.kind === 'ok' ? <Delta delta={openDelta(item, cell, model)} now={model.num?.value ?? null} className="text-small font-semibold" /> : null}
            {cell.small === null || cell.small === '' ? null : (
              <span data-part="small" className="text-small whitespace-nowrap text-st-ink-2">
                {cell.small}
              </span>
            )}
          </div>
        </>
      ) : cell.kind === 'text' ? (
        <>
          <p data-part="note" className={NOTE}>
            {note}
          </p>
          <p data-part="phrase" title={cell.title ?? undefined} className="mt-0.5 text-st-17 leading-6.5 font-semibold text-st-ink">
            {cell.big}
            {cell.small === null || cell.small === '' ? null : (
              <>
                {' '}
                <span className="text-body font-medium whitespace-nowrap text-st-ink-2">{cell.small}</span>
              </>
            )}
          </p>
        </>
      ) : null}
      {viz === null ? null : <CardViz viz={viz} scale={scale} />}
    </article>
  )
}

/** 카드가 없는 의원: 같은 글끼리 이름을 모은다(까닭 긴 글 · 읽는 중 · 못 읽음) */
function Blanks({ places }: { places: readonly Place[] }) {
  const groups = new Map<string, { names: string[]; waiting: boolean }>()
  for (const { hospital, cell } of places) {
    const text = cell.kind === 'none' ? cell.long : cell.kind === 'failed' ? ADDED.failedChip : ADDED.waiting
    const group = groups.get(text) ?? { names: [], waiting: cell.kind === 'wait' }
    group.names.push(hospital.name)
    groups.set(text, group)
  }
  return (
    <p data-part="why" className="mt-2 text-small text-st-muted">
      {[...groups].map(([text, { names, waiting }], i) => (
        <Fragment key={text}>
          {i === 0 ? null : <br />}
          <b className="font-semibold text-st-ink-2">{names.join(' · ')}</b>{' '}
          {waiting ? (
            <>
              <span aria-hidden="true">{text}</span>
              <span className="sr-only">{ADDED.waitingSr}</span>
            </>
          ) : (
            text
          )}
        </Fragment>
      ))}
    </p>
  )
}

const hasCard = ({ cell }: Place) => cell.kind === 'num' || cell.kind === 'text' || cell.kind === 'open'

export type OpenRowProps = {
  row: TableRow
  /** 의원 차례(표와 같은 차례). 칸 · 머리 · 모델은 의원 id로 찾는다 */
  hospitals: readonly CompareHospital[]
  heads: readonly HospitalHead[]
  /** 의원 id → 그 카드 모델(spec.view가 있으면 view가 낸 것). 아직 없거나 못 만든 의원은 뺀다 */
  models: Readonly<Record<string, CardModel | undefined>>
}

export function OpenRow({ row, hospitals, heads, models }: OpenRowProps) {
  const places = hospitals.map((hospital): Place => ({
    hospital,
    head: heads.find((one) => one.hospitalId === hospital.id),
    cell: row.cells.find((one) => one.hospitalId === hospital.id)?.cell ?? { kind: 'wait' },
    model: models[hospital.id],
  }))
  const shown = places.filter(hasCard)
  const blank = places.filter((one) => !hasCard(one))
  const { scales, same } = openScales(shown.map(vizOf))
  return (
    <div className={BOX} style={{ width: 'var(--cw, 100%)' }}>
      <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-small text-st-muted">
        <h3 className="text-body font-semibold text-st-ink">{row.item.title}</h3>
        <span>
          {row.how ?? row.item.how}
          {same ? TEXT.sameScale : null}
        </span>
      </div>
      {shown.length === 0 ? null : (
        <div data-part="cards" className={GRID}>
          {shown.map((place, i) => (
            <HospitalCard key={place.hospital.id} place={place} item={row.item} note={row.note} scale={scales[i] ?? null} />
          ))}
        </div>
      )}
      {blank.length === 0 ? null : <Blanks places={blank} />}
    </div>
  )
}
