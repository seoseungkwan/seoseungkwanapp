'use client'

import { useMemo, useState, type ReactNode } from 'react'
import type { BoardCtx, BoardItem, CardModel, GroupPicks, ItemId, RxPick } from '@/types/statsBoard'
import { BoardCard } from './BoardCard'
import type { BoardData, BoardRxGroup } from './collect'
import { Delta } from './Delta'
import { longNumber, numParts } from './format'
import { howOf } from './howText'
import { useDaysContext } from './days/context'
import { OnceAddon } from './days/OnceAddon'
import { cardModel } from './models'
import { rxPickOfRow } from './RxBanner'
import type { CardHooks, CardMode, RenderCard, RenderValue } from './StatsBoard'

// 카드 잇기(spec stats-board TASK-21, design.md §4): registry 항목 + 모으기 결과(BoardData) + MODELS(cardModel) → BoardCard.
// 통계 탭(StatsBoard)은 renderCard(item, ctx, 'stats', hooks), 보고 미리 보기(ReportTab)는 renderCard(item, ctx, 'preview')로 부른다.
// 카드 거르기(ctx)는 카드 자리(CardSlot)가 쥔다 — 카드마다 처방 고르기를 바꾸면 그 카드만 다시 센다. 전체 처방 거르기가 바뀌면
// StatsBoard가 카드 열쇠를 바꿔 새 자리로 다시 그린다. 흐린 카드(dim)는 거르기 없는 모델(base)을 흐리게 그린다(AC-10005.3).
// 표 줄 누르기(onRow)는 묶음 줄 = 묶음 열쇠 그대로, 코드 줄 = 'code:' + 코드라 RxPick으로 바꿔 전체 처방 거르기(hooks.onRxPick)로 넘긴다.
// 72 알림 줄 누르기는 hooks.onJump(그 줄 카드 id)를 카드 틀 → 특수 부품으로 넘긴다(AC-10027.5, 통계 탭만).
// 92 [?] 글의 '{n}곳'은 받은 병원 수로 채우고, 의사랑 병원은 의사랑 셈 방법 글이다(howOf). 보고에 넣기 · 빼기는 보고 고르기(useReport toggle) 하나를 쓴다.
// 원장님 체크 칸에서 뺀 원장님(ctx.skip)은 카드 자리가 쥔 ctx가 아니라 늘 지금 받은 ctx 값으로 모델을 그린다(AC-10044.9 — 체크를 바꾸면 그 자리에서 다시 그림)
// 원장님 탭 묶음 고르기(ctx.picks, AC-10053.11)도 skip처럼 늘 지금 받은 값이다 — 카드 열쇠는 그대로라 카드 안 탭 · `묶음 고르기` 창이 남는다.
// `묶음 고르기`(hooks.onPick)는 통계 탭 카드(mode stats · hooks 있음)에만 넘긴다 — 보는 중(readOnly · 보고에 넣기 없음)에도 고른다(AC-10053.10 · AC-10053.13)
// 32 · 52 덧칸(stats-restore REQ-17707, design.md §7): 날 줄 문맥 · 처방 전체 · 모델 ok · 통계 탭이면 카드 바로 아래 OnceAddon(고른 처방 1회 신환).
// 카드 모델에는 넣지 않는다 — 보고 미리 보기 · 받는 HTML · 의원 비교 · 컨설팅 · MediAi는 문맥이 없어 덧칸이 없다(AC-17707.4)

export type CardEnv = {
  data: BoardData
  /** 보고에 고른 항목(useReport state.items) */
  items: readonly ItemId[]
  /** 보고에 넣기 · 빼기(useReport toggle). 없으면(관리자 보는 중) 카드에 그 메뉴가 없다 */
  onReport?: (id: ItemId) => void
  readOnly: boolean
  onToast: (text: string) => void
}

const ALL_RX: RxPick = { kind: 'all' }
const CODE = 'code:'

/** 표 줄 열쇠 → 처방 고르기: 묶음 열쇠 그대로(그 의원 묶음에 있을 때) · 'group:' + 열쇠 · 'code:' + 코드. 모르는 열쇠는 null */
export function rxPickOf(key: string, groups: readonly BoardRxGroup[]): RxPick | null {
  if (key === '') return null
  if (groups.some((group) => group.key === key)) return { kind: 'group', key }
  return rxPickOfRow(key)
}

/** 진료·처방 모으기의 코드 이름표('code:' + 대문자 코드 → 이름)에서 코드만 남긴다(BoardCard 처방 고르기 · 꼬리표 이름) */
export function codeNamesOf(data: BoardData): Record<string, string> {
  const names: Record<string, string> = {}
  for (const [key, name] of Object.entries(data.slices.rx.names)) if (key.startsWith(CODE)) names[key.slice(CODE.length)] = name
  return names
}

type SlotProps = { item: BoardItem; start: BoardCtx; mode: CardMode; hooks?: CardHooks; env: CardEnv; codeNames: Readonly<Record<string, string>> }

/** 쥔 ctx에 지금 받은 skip을 얹는다(skip이 없으면 skip 칸 없이) */
function withSkip(ctx: BoardCtx, skip: readonly string[] | undefined): BoardCtx {
  if (skip !== undefined && skip.length > 0) return { ...ctx, skip }
  if (ctx.skip === undefined) return ctx
  const rest = { ...ctx }
  delete rest.skip
  return rest
}

/** 쥔 ctx에 지금 받은 고른 묶음을 얹는다(카드 칸이 없으면 picks 칸 없이 — withSkip과 같은 꼴) */
function withPicks(ctx: BoardCtx, picks: GroupPicks | undefined): BoardCtx {
  if (picks !== undefined && Object.keys(picks).length > 0) return { ...ctx, picks }
  if (ctx.picks === undefined) return ctx
  const rest = { ...ctx }
  delete rest.picks
  return rest
}

function CardSlot({ item, start, mode, hooks, env, codeNames }: SlotProps) {
  const [held, setCtx] = useState(start)
  const { data } = env
  const ctx = useMemo(() => withPicks(withSkip(held, start.skip), start.picks), [held, start.skip, start.picks])
  const model = useMemo(() => cardModel(item, data, ctx), [item, data, ctx])
  const base = useMemo((): CardModel | undefined => (model.kind === 'dim' ? cardModel(item, data, { ...ctx, rx: ALL_RX, doc: null }) : undefined), [model, item, data, ctx])
  const how = howOf(item, data)
  const stats = mode === 'stats'
  const groups = data.clinic.groups
  const days = useDaysContext()
  const addon = stats && days !== null && ctx.rx.kind === 'all' && model.kind === 'ok' ? ADDONS[item.id] : undefined
  const doctorOrder = useMemo(() => data.clinic.doctors.map((doctor) => doctor.name), [data.clinic.doctors])
  const onRow =
    stats && hooks !== undefined
      ? (key: string) => {
          const pick = rxPickOf(key, groups)
          if (pick !== null) hooks.onRxPick(pick)
        }
      : undefined
  const card = (
    <BoardCard
      item={item}
      model={model}
      mode={mode}
      ctx={ctx}
      period={data.period}
      groups={groups}
      codeNames={codeNames}
      base={base}
      how={how}
      inReport={env.items.includes(item.id)}
      readOnly={env.readOnly || !stats || env.onReport === undefined}
      onCtx={stats ? setCtx : undefined}
      onReport={stats && env.onReport !== undefined ? (id) => env.onReport?.(id) : undefined}
      onRow={onRow}
      onJump={stats && hooks !== undefined ? hooks.onJump : undefined}
      onPick={stats && hooks !== undefined ? hooks.onPick : undefined}
      onToast={env.onToast}
    />
  )
  if (addon === undefined || days === null) return card
  return (
    <>
      {card}
      <OnceAddon kind={addon} input={days.input} order={doctorOrder} skip={ctx.skip} />
    </>
  )
}

/** 덧칸이 붙는 카드(32 달마다 · 52 원장님별) */
const ADDONS: Partial<Record<string, 'month' | 'doctors'>> = { c32: 'month', c52: 'doctors' }

/** 통계 탭 · 보고 미리 보기 카드 그리기(같은 자료면 같은 함수를 쓰도록 부르는 쪽이 useMemo로 쥔다) */
export function makeRenderCard(env: CardEnv): RenderCard {
  const codeNames = codeNamesOf(env.data)
  return function renderBoardCard(item, ctx, mode = 'stats', hooks) {
    return <CardSlot item={item} start={ctx} mode={mode} hooks={hooks} env={env} codeNames={codeNames} />
  }
}

/** 위 4칸 · 접힌 묶음 줄 값: 카드 틀 숫자 모양(numParts)과 증감(Delta) 하나로 */
export const renderValue: RenderValue = (value, place): ReactNode => {
  const summary = place === 'summary'
  const num = value.num === null ? null : numParts(value.num)
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2">
      {num !== null ? (
        <span className={summary ? `text-heading font-semibold text-st-ink${longNumber(num.text) ? ' not-print:max-lg:text-title' : ''}` : 'font-semibold text-st-ink'}>
          {num.text}
          {num.unit !== '' ? <small className="ml-0.5 text-small font-semibold text-st-ink-2">{num.unit}</small> : null}
        </span>
      ) : value.phrase !== null ? (
        <span className={summary ? 'text-body font-semibold text-st-ink' : 'font-semibold text-st-ink'}>{value.phrase}</span>
      ) : null}
      <Delta delta={value.delta} now={value.num?.value ?? null} className={summary ? 'text-small font-semibold' : 'text-caption font-semibold'} />
    </span>
  )
}
