'use client'

import { useMemo } from 'react'
import { ds } from '@/components/ui/classes'
import type { BoardCtx, BoardGroup, BoardItem, ItemId, RxPick } from '@/types/statsBoard'
import type { BoardData } from './collect'
import { cardModel } from './models'
import { pack, type PackKind } from './pack'
import type { CardHooks, RenderCard, RenderValue, ValueParts } from './StatsBoard'
import { pickValue } from './SummaryRow'

// 묶음 한 칸(spec stats-board AC-10002.2 · AC-10002.4 · AC-10002.6, 시안 index.html groupHTML · .grp · .gkey).
// 펼침: 제목 줄(`{묶음 이름}` · `카드 {n}개` · [접기]) → 카드(renderCard, 줄 짓기 pack). 접힘: 앞 카드 셋의 핵심 숫자 + `외 {n}개` 한 줄.
// 카드 자리 · 묶음 제목에 id를 둬 차례 · 위 4칸 누르기가 찾아간다. 카드 자리는 처방 거르기가 바뀌면 새로 그린다(카드 안 처방 고르기를 처방 전체로 되돌림)

/** 묶음 제목 자리 id(차례가 찾아감) */
export const groupDomId = (id: string) => `board-group-${id}`
/** 카드 자리 id(위 4칸 누르기 · 알림 줄 누르기가 찾아감) */
export const cardDomId = (id: ItemId) => `board-card-${id}`

const KEY_CARDS = 3
const ROW_COLS: Readonly<Record<PackKind, string>> = { s3: 'grid-cols-3', s4: 'grid-cols-4', m2: 'grid-cols-2', full: 'grid-cols-1' }
// 앱 머리 묶음(117px, shell/headerSize) + 작은 탭 줄 54px + 여백 24px = 195px 아래로 멈춘다(시안 scroll-margin-top 180px은 옛 머리 102 기준 — 그 차 78px 그대로).
// 다른 의원 보는 중 띠(45px)가 있으면 그만큼 더(240px).
// 1024px 미만은 작은 탭 줄이 두 줄(+25px)이라 그만큼 더 내리고, 폰은 앱 머리가 안 붙어 탭 줄 88 + 여백 16(phone-text AC-21704.12)
const SCROLL_MARGIN = 'scroll-mt-48.75 not-print:max-lg:scroll-mt-55 not-print:max-md:scroll-mt-26 group-has-[[data-view-band]]/app:scroll-mt-60'
// 묶음 [접기] · [펼치기]: 시안 B 글 링크(ds.link, ui-mockb design.md §5 · gap 3-3)
const FOLD_BUTTON = `ml-auto ${ds.link}`

export const rxKeyOf = (rx: RxPick) => (rx.kind === 'all' ? 'all' : rx.kind === 'group' ? `group:${rx.key}` : `code:${rx.code}`)

/** 핵심 숫자 거르기: 그 카드가 따를 수 없는 거르기는 전체로 센다(시안 keyLine — 접힌 줄은 흐리게 하지 않는다) */
export function keyCtx(item: BoardItem, ctx: BoardCtx): BoardCtx {
  return { ...ctx, rx: item.rx ? ctx.rx : { kind: 'all' }, doc: item.doc ? ctx.doc : null }
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={open ? 'rotate-180 transition' : 'transition'}>
      <path d="m4 6 4 4 4-4" />
    </svg>
  )
}

type Props = {
  group: BoardGroup
  items: readonly BoardItem[]
  folded: boolean
  onFold: () => void
  data: BoardData
  ctx: BoardCtx
  renderCard: RenderCard
  renderValue: RenderValue
  hooks: CardHooks
}

function KeyLine({ group, items, data, ctx, renderValue }: Pick<Props, 'group' | 'items' | 'data' | 'ctx' | 'renderValue'>) {
  const keys = useMemo(
    () =>
      items.slice(0, KEY_CARDS).map((item): { item: BoardItem; value: ValueParts | null } => ({
        item,
        value: pickValue(cardModel(item, data, keyCtx(item, ctx)), 'num', null),
      })),
    [items, data, ctx],
  )
  const rest = items.length - keys.length
  const LI = 'whitespace-nowrap border-l border-st-line px-4 first:border-l-0 first:pl-0'
  return (
    <ul aria-label={`${group.name} 핵심 숫자`} className="flex flex-wrap items-baseline gap-y-1.5 rounded-st bg-surface px-4 py-3 text-small text-st-ink-2 shadow-st-card">
      {keys.map(({ item, value }) => (
        <li key={item.id} className={LI}>
          {item.title}
          {value === null ? null : <> {renderValue(value, 'fold')}</>}
        </li>
      ))}
      {rest > 0 ? <li className={`${LI} text-st-muted`}>외 {rest}개</li> : null}
    </ul>
  )
}

export function GroupBlock({ group, items, folded, onFold, data, ctx, renderCard, renderValue, hooks }: Props) {
  const headingId = groupDomId(group.id)
  const rxKey = rxKeyOf(ctx.rx)
  return (
    <section aria-labelledby={headingId} className="mt-8">
      <div className="mb-3 flex min-h-8 items-center gap-3">
        <h2 id={headingId} className={`text-st-17 font-semibold text-st-ink ${SCROLL_MARGIN}`}>
          {group.name}
        </h2>
        <span className="text-caption text-st-muted">카드 {items.length}개</span>
        <button type="button" aria-expanded={!folded} onClick={onFold} className={FOLD_BUTTON}>
          {folded ? '펼치기' : '접기'}
          <Chevron open={!folded} />
        </button>
      </div>
      {folded ? (
        <KeyLine group={group} items={items} data={data} ctx={ctx} renderValue={renderValue} />
      ) : (
        <div className="flex flex-col gap-4">
          {pack(items).map((row) => (
            // 폰(768px 미만, mobile-ui AC-18703.3)은 줄 짓기 모양과 상관없이 한 열
            <div key={row.items.map((item) => item.id).join(',')} className={`grid gap-4 ${ROW_COLS[row.kind]} max-md:grid-cols-1`}>
              {row.items.map((item) => (
                <div key={`${item.id}|${rxKey}`} id={cardDomId(item.id)} className={`grid min-w-0 ${SCROLL_MARGIN}`}>
                  {renderCard(item, ctx, 'stats', hooks)}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
