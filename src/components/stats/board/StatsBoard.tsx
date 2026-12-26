'use client'

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { UNDER_HEADER } from '@/components/shell/headerSize'
import { ds } from '@/components/ui/classes'
import type { BoardCtx, BoardItem, BoardTabId, BoardViewId, Delta, GroupPicks, ItemId, Num, OnGroupPick, RxPick } from '@/types/statsBoard'
import { BoardToc, type TocGroup } from './BoardToc'
import type { BoardData } from './collect'
import { DoctorCheckRow } from './DoctorCheckRow'
import { foldAll, readFold, toggleFold, writeFold } from './fold'
import { GroupBlock, cardDomId } from './GroupBlock'
import { periodText } from './periods'
import { BOARD_TABS, DEEP_TAB, REPORT_TAB, groupsOf, itemById, itemsOf } from './registry'
import { RxBanner, rxName, rxNotice, sameRx } from './RxBanner'
import { SummaryRow } from './SummaryRow'

// 통계 탭 틀(spec stats-board REQ-10002 · AC-10005.2, design.md §8, 시안 index.html stabs · statsHTML).
// 붙는 탭 줄(관점 7 + 보고 · 오른쪽 기간 글) → 관점 탭: 묶음 차례(BoardToc) + 탭 머리 + 위 4칸(SummaryRow) + 처방 띠(RxBanner)
// + 첫 묶음 앞 자리(lead) + 묶음들(GroupBlock) / 보고 탭: 받은 보고 화면(report).
// 카드는 renderCard(item, ctx, 'stats', hooks)로 받는다(카드 틀은 TASK-6, 잇기는 TASK-21). 고른 탭은 화면이 쥔다(view · onView).
// 처방 거르기(통계 탭 전체)는 여기가 쥔다: 카드의 처방별 한눈에 줄 누르기가 hooks.onRxPick으로 온다. 원장님 거르기 · 작년 비교는 받는 HTML만이라 늘 전체 · 지난 기간이다.
// 묶음 접기는 이 기기 저장소에 기억한다(fold.ts). 위 4칸 · 알림 줄 누르기는 hooks.onJump로 그 카드 탭을 고르고 접힌 묶음을 펴서 그 자리로 간다.
// 원장님 체크 칸(REQ-10044, design.md §28): 화면이 docs(이름 · 뺀 목록 · 바꾸기, 상태는 useDocSkip)를 주면 탭 줄 바로 아래(모든 탭 · 보고 탭)에
// 체크 줄을 그리고 ctx에 skip을 싣는다 — 뺀 이름이 없으면 skip 칸을 넣지 않는다(지금 ctx 모양 그대로).
// 원장님 한 분(병원 자료 data.slices.people?.single === true, AC-10052.1 · design.md §32 '화면'): 원장님 탭은 원장님별 Block(c51, 병원 전체 줄 — stats-restore AC-17706.4) · 목표(c60)만 그리고
// 위 칸 자리에 안내 카드를 둔다. 탭 줄 숫자 · 탭 머리 수 · 묶음 차례 · 묶음(카드가 있는 것만)은 그린 카드로 센다. 체크로는 정하지 않는다(AC-10052.2)
// 원장님 탭 묶음 고르기(REQ-10053, design.md §33 '잇기'): 화면이 groupPick(고른 묶음 picks · 바꾸기 onPick, 상태는 useGroupPick)을 주면 카드 칸이 하나라도
// 있을 때만 ctx에 picks를 싣고(없거나 빈 객체면 지금 ctx 모양 그대로 — skip과 같은 방식) hooks.onPick으로 카드 안 `묶음 고르기`에 잇는다

// 깊이 보기 탭(spec stats-deep REQ-20901): 화면이 deep 칸을 주면 보고 앞에 탭이 하나 더 있다. 고른 기간과 상관없는 칸이라 체크 줄이 없고 오른쪽 글이 다르다

export type CardMode = 'stats' | 'preview'
/** 카드가 통계 탭 틀에 알리는 길: 처방별 한눈에 줄 누르기(onRxPick) · 다른 카드로 가기(onJump) · 원장님 탭 묶음 고르기(onPick, groupPick을 받았을 때만) */
export type CardHooks = { onRxPick: (pick: RxPick) => void; onJump: (item: ItemId) => void; onPick?: OnGroupPick }
/** 카드 하나 그리기. 통계 탭은 (item, ctx, 'stats', hooks), 보고 미리 보기는 (item, ctx, 'preview') */
export type RenderCard = (item: BoardItem, ctx: BoardCtx, mode?: CardMode, hooks?: CardHooks) => ReactNode
/** 위 4칸 · 접힌 묶음 줄의 값 하나(큰 숫자 또는 한 줄 글 + 변화) */
export type ValueParts = { num: Num | null; phrase: string | null; delta: Delta }
/** 값 모양(큰 숫자 · 변화 글)은 카드 틀(TASK-6 format · Delta)이 준다 — 증감 모양을 한 곳에만 두려고 */
export type RenderValue = (value: ValueParts, place: 'summary' | 'fold') => ReactNode

const ALL_RX: RxPick = { kind: 'all' }
const REDUCE_MOTION = '(prefers-reduced-motion: reduce)'
const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia(REDUCE_MOTION).matches
const tabDomId = (view: BoardViewId) => `board-tab-${view}`
const panelDomId = 'board-tabpanel'

// 탭 줄(시안 B .subtabs, ui-mockb AC-17205.5): 34px 알약(ds.tabs.pill) + 이름 옆 수, 아래 line-strong 선, 오른쪽 끝 기간 글.
// 앱 머리 묶음(117px, 보는 의원 띠가 있으면 162px — shell/headerSize UNDER_HEADER) 바로 아래 붙는다. z-9 = 머리 묶음(z-10) 아래.
// 본문 안쪽 감싸개에 좌우 여백이 없어(시안 .wrap · .subtabs, ui-mockb AC-17202.1) 본문 폭 그대로 두고 옆으로 넓히지 않는다 — 높이 54px(위 8 + 알약 34 + 아래 11 + 선 1)
const STRIP = `sticky ${UNDER_HEADER} z-9 mt-4.25 flex items-center gap-4 not-print:max-lg:flex-wrap not-print:max-lg:gap-y-1 border-b border-line-strong bg-st-canvas pt-2 pb-2.75`
const TAB = `${ds.tabs.pill.item} shrink-0 whitespace-nowrap`
// 고른 탭: 알약 글자색(ink-2) · 올림 바탕은 빼고 켜짐 색만(같은 속성 class 둘이면 글자 차례로 뒤 것이 이겨서)
const TAB_ON = `${TAB.replace(' text-ink-2', '').replace(' hover:bg-field', '')} ${ds.tabs.pill.on}`
// 보고 탭 앞 세로 줄(시안 .stab.rep::before)
const REPORT_TAB_EDGE =
  "relative ml-1.5 before:absolute before:top-2.25 before:bottom-2.25 before:-left-1.25 before:w-px before:bg-line-strong before:content-['']"

type Props = {
  view: BoardViewId
  onView: (view: BoardViewId) => void
  data: BoardData
  /** 보고에 고른 항목(보고 탭 수 = 고른 수) */
  items: readonly ItemId[]
  renderCard: RenderCard
  renderValue: RenderValue
  /** 보고 탭 안(보고 탭 화면 — TASK-9 ReportTab) */
  report: ReactNode
  /** 깊이 보기 탭 안(없으면 탭도 없음) */
  deep?: ReactNode
  /** 깊이 보기 칸 수(비트 병원은 처방 칸까지) */
  deepCount?: number
  /** 잠깐 뜨는 알림 하나(화면 알림과 같은 자리) */
  onNotice: (text: string) => void
  /** 관점 탭 첫 묶음 앞 자리(예: 의사랑 의원 엑셀 카드는 환자 탭 첫 묶음 앞) */
  lead?: Partial<Record<BoardTabId, ReactNode>>
  /** 원장님 체크 칸(없으면 줄 없음 · 아무도 빼지 않음) */
  docs?: { names: readonly string[]; skip: readonly string[]; onToggle: (name: string) => void }
  /** 원장님 탭 묶음 고르기(없으면 아무것도 고르지 않음 · 카드에 `묶음 고르기` 없음) */
  groupPick?: { picks: GroupPicks; onPick: OnGroupPick }
}

const DEEP_NOTE = '위에서 고른 기간과 상관없이 봐요'
const NO_SKIP: readonly string[] = []
const NO_PICKS: GroupPicks = {}
// 원장님 한 분이면 원장님 탭에 남기는 카드(나머지는 '원장님 한 분' 한 줄뿐이라 그리지 않음). 51은 병원 전체 Block 줄(stats-restore AC-17706.4)
const ONE_DOCTOR_KEEP: readonly ItemId[] = ['c60', 'c51']
const ONE_DOCTOR_NOTE = '원장님이 한 분이라 원장님별로 나눠 보는 카드는 접어 두었어요. 원장님이 두 분 이상이면 보여요.'

/** people 조각이 없거나 single이 참이 아니면 한 분이 아니다(시험 자료 · 받은 자료에 조각이 없을 수 있어서) */
const oneDoctor = (data: BoardData) => data.slices.people?.single === true

function shownItems(tab: BoardTabId, single: boolean): BoardItem[] {
  const items = itemsOf(tab)
  return tab === 'people' && single ? items.filter((item) => ONE_DOCTOR_KEEP.includes(item.id)) : items
}

/** 통계 탭이 그리는 그 탭 카드: 원장님 한 분이면 원장님 탭은 ONE_DOCTOR_KEEP만, 그 밖은 registry 차례 그대로 */
export function boardItems(tab: BoardTabId, data: BoardData): BoardItem[] {
  return shownItems(tab, oneDoctor(data))
}

export function StatsBoard({ view, onView, data, items, renderCard, renderValue, report, deep, deepCount = DEEP_TAB.count, onNotice, lead = {}, docs, groupPick }: Props) {
  const [rx, setRx] = useState<RxPick>(ALL_RX)
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set())
  const [jump, setJump] = useState<ItemId | null>(null)

  // 저장소는 그린 뒤 읽는다(서버 그림과 처음 그림이 같아야 해서). 접어 둔 것이 없으면 다시 그리지 않는다(카드 전부를 또 그리지 않으려고)
  useEffect(() => {
    const saved = readFold()
    if (saved.size > 0) setFolded(saved)
  }, [])

  const changeFold = useCallback((next: ReadonlySet<string>) => {
    setFolded(next)
    writeFold(next)
  }, [])

  // 줄이 보일 때(이름 둘 이상)만 뺀다
  const skip = docs !== undefined && docs.names.length > 1 ? docs.skip : NO_SKIP
  // 고른 묶음은 카드 칸이 하나라도 있을 때만 싣는다
  const picks = groupPick?.picks ?? NO_PICKS
  const ctx = useMemo<BoardCtx>(
    () => ({ doc: null, rx, cmp: 'prev', ...(skip.length === 0 ? {} : { skip }), ...(Object.keys(picks).length === 0 ? {} : { picks }) }),
    [rx, skip, picks],
  )

  const groups = data.clinic.groups
  const onRxPick = useCallback(
    (pick: RxPick) => {
      if (pick.kind === 'all' || sameRx(pick, rx)) {
        setRx(ALL_RX)
        return
      }
      setRx(pick)
      onNotice(rxNotice(rxName(pick, groups)))
    },
    [rx, groups, onNotice],
  )

  const onJump = useCallback(
    (id: ItemId) => {
      const item = itemById(id)
      if (item === undefined) return
      if (folded.has(item.group)) changeFold(toggleFold(folded, item.group))
      setJump(id)
      if (item.tab !== view) onView(item.tab)
    },
    [folded, changeFold, view, onView],
  )

  // 가려던 카드가 그려지면(탭이 바뀌고 묶음이 펴진 뒤) 그 자리로 간다
  useEffect(() => {
    if (jump === null) return
    const spot = document.getElementById(cardDomId(jump))
    if (spot === null) return
    if (typeof spot.scrollIntoView === 'function') spot.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' })
    setJump(null)
  }, [jump, view, folded])

  const onPick = groupPick?.onPick
  const hooks = useMemo<CardHooks>(() => (onPick === undefined ? { onRxPick, onJump } : { onRxPick, onJump, onPick }), [onRxPick, onJump, onPick])

  const tabs: { id: BoardViewId; name: string; count: number }[] = [
    ...BOARD_TABS.map((tab) => ({ id: tab.id, name: tab.name, count: boardItems(tab.id, data).length })),
    ...(deep === undefined ? [] : [{ ...DEEP_TAB, count: deepCount }]),
    { ...REPORT_TAB, count: items.length },
  ]
  const [nameOf, restOf] = splitPeriod(periodText(data.period), data.period.name)

  return (
    <div>
      <div className={STRIP}>
        {/* 탭 줄은 제 폭(자리가 모자랄 때만 줄어 옆으로 밀림), 기간 글은 남는 자리에서 낱말 단위로 두 줄까지 — 좁은 PC(1024px)에서 보고 탭이 잘리지 않게 */}
        <div role="tablist" aria-label="통계 탭" className="flex min-w-0 flex-[0_1_auto] gap-1.5 overflow-x-auto [scrollbar-width:none]">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={tabDomId(tab.id)}
              aria-selected={view === tab.id}
              aria-controls={panelDomId}
              onClick={() => onView(tab.id)}
              className={`${view === tab.id ? TAB_ON : TAB}${tab.id === REPORT_TAB.id ? ` ${REPORT_TAB_EDGE}` : ''}`}
            >
              {tab.name} <span className={ds.tabs.pill.count}>{tab.count}</span>
            </button>
          ))}
        </div>
        <span className="line-clamp-2 min-w-0 flex-[1_1_0%] text-right text-small break-keep text-muted not-print:max-lg:basis-full not-print:max-lg:text-left">
          {view === DEEP_TAB.id ? (
            DEEP_NOTE
          ) : (
            <>
              <b className="font-semibold text-ink-2">{nameOf}</b>
              {restOf}
            </>
          )}
        </span>
      </div>
      {docs === undefined || view === DEEP_TAB.id ? null : <DoctorCheckRow names={docs.names} skip={skip} onToggle={docs.onToggle} />}
      {view === REPORT_TAB.id || view === DEEP_TAB.id ? (
        <div role="tabpanel" id={panelDomId} aria-labelledby={tabDomId(view)} className="mt-5">
          {view === DEEP_TAB.id ? deep : report}
        </div>
      ) : (
        <TabBody
          key={view}
          tab={view}
          data={data}
          ctx={ctx}
          folded={folded}
          onFold={changeFold}
          renderCard={renderCard}
          renderValue={renderValue}
          hooks={hooks}
          lead={lead[view] ?? null}
          rxName={rx.kind === 'all' ? null : rxName(rx, groups)}
          onRxClear={() => setRx(ALL_RX)}
        />
      )}
    </div>
  )
}

// 탭 줄 오른쪽 글에서 기간 이름만 굵게(시안 .plabel b)
function splitPeriod(text: string, name: string): [string, string] {
  return text.startsWith(name) ? [name, text.slice(name.length)] : ['', text]
}

type BodyProps = {
  tab: BoardTabId
  data: BoardData
  ctx: BoardCtx
  folded: ReadonlySet<string>
  onFold: (next: ReadonlySet<string>) => void
  renderCard: RenderCard
  renderValue: RenderValue
  hooks: CardHooks
  lead: ReactNode
  rxName: string | null
  onRxClear: () => void
}

function TabBody({ tab, data, ctx, folded, onFold, renderCard, renderValue, hooks, lead, rxName: picked, onRxClear }: BodyProps) {
  const tabName = BOARD_TABS.find((one) => one.id === tab)?.name ?? ''
  const single = oneDoctor(data)
  const items = useMemo(() => shownItems(tab, single), [tab, single])
  // 카드가 하나도 없는 묶음은 묶음 칸 · 차례에서 빠진다(원장님 한 분이면 진료·치료)
  const groups = useMemo(() => groupsOf(tab).filter((group) => items.some((item) => item.group === group.id)), [tab, items])
  const byGroup = useMemo(() => new Map(groups.map((group) => [group.id, items.filter((item) => item.group === group.id)])), [groups, items])
  const toc = useMemo<TocGroup[]>(() => groups.map((group) => ({ id: group.id, name: group.name, count: byGroup.get(group.id)?.length ?? 0 })), [groups, byGroup])
  const ids = groups.map((group) => group.id)
  const allFolded = ids.length > 0 && ids.every((id) => folded.has(id))

  return (
    <div role="tabpanel" id={panelDomId} aria-labelledby={tabDomId(tab)} className="mt-4 min-w-0">
      {/* 요약 줄(시안 .summary-nav, AC-17205.2): 왼쪽 탭 이름 + 수 / 오른쪽 묶음 링크 모두 + [모두 접기] — 옆 막대 없음 */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="flex items-baseline gap-3">
          <h2 className="text-title font-semibold text-ink">{tabName}</h2>
          <span className="text-small text-muted">
            카드 {items.length}개 · 묶음 {groups.length}개
          </span>
        </div>
        <BoardToc tabName={tabName} groups={toc} allFolded={allFolded} onFoldAll={() => onFold(foldAll(folded, ids, !allFolded))} />
      </div>
      {tab === 'people' && single ? <OneDoctorNote /> : <SummaryRow tab={tab} data={data} ctx={ctx} renderValue={renderValue} onJump={hooks.onJump} />}
      {picked === null ? null : <RxBanner name={picked} onClear={onRxClear} />}
      {lead === null ? null : <div className="mt-8">{lead}</div>}
      {groups.map((group) => (
        <GroupBlock
          key={group.id}
          group={group}
          items={byGroup.get(group.id) ?? []}
          folded={folded.has(group.id)}
          onFold={() => onFold(toggleFold(folded, group.id))}
          data={data}
          ctx={ctx}
          renderCard={renderCard}
          renderValue={renderValue}
          hooks={hooks}
        />
      ))}
    </div>
  )
}

// 원장님 한 분 안내 카드(시안 board-many-doctors .onebox — 정보 아이콘 + 글, 보드 카드 바탕 · 모서리 · 그림자)
function OneDoctorNote() {
  return (
    <div className="flex items-center gap-2 rounded-st bg-surface px-4 py-3 text-small text-st-ink-2 shadow-st-card">
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        className="shrink-0 text-st-muted"
      >
        <circle cx="8" cy="8" r="6.25" />
        <path d="M8 7.2v3.8" />
        <circle cx="8" cy="5" r=".55" fill="currentColor" />
      </svg>
      <span>{ONE_DOCTOR_NOTE}</span>
    </div>
  )
}
