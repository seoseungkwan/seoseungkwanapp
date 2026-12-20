'use client'

import { Fragment, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ReadOnlyArea } from '@/components/shell/viewing'
import { BOARD_TABS, itemById, itemsOf } from '@/components/stats/board/registry'
import { EmptyNote, StatsCard } from '@/components/stats/sections/parts'
import { ds } from '@/components/ui/classes'
import { revenueDayValues } from '@/lib/revenue/summary'
import type { BoardTabId, ItemId } from '@/types/statsBoard'
import { sortHospitals } from './math'
import { OpenRow } from './OpenRow'
import { comparePeriod } from './period'
import { hospitalsIn, pickedHospitals, type ComparePick } from './Picks'
import { WHY_LONG } from './reasons'
import { buildRows, headsOf, openModels, whysOf } from './rows'
import { StatsTable, type SideSort } from './StatsTable'
import { ADDED, emptyPeriod, emptyRegion, sideDesc, sortedText, TEXT, type EmptyText } from './texts'
import type { CompareHospital, HospitalHead, HospitalState, TableRow } from './types'
import { useCompareStats } from './useCompareStats'

// 의원 비교 '통계 나란히 보기' 구역(spec compare-all REQ-12512 · REQ-12513 · REQ-12515, design.md §10~§12, 시안 docs/mockups/compare-all side()).
// 읽기는 useCompareStats, 셈은 buildRows, 그림은 StatsTable · OpenRow다. 여기는 탭 · 줄 세우기 · 펼친 줄을 들고 조각을 잇는다.
// 의원 차례는 여기 한 곳에서 정해 표와 펼친 줄에 같이 준다: 보통은 내 의원 먼저 + 이름 차례, 줄 세우면 그 카드 숫자 차례.
// 줄 세우기는 다른 탭을 누르면 풀리고(세운 카드가 그 탭에 없다), 의원 · 기간을 바꿔도 남아 그때 숫자로 다시 선다. 펼친 줄은 탭을 오가도 남는다

type Place = { hospital: CompareHospital; state: HospitalState }

const WAIT = { kind: 'wait' } as const
const LABEL = '통계 탭'
const PANEL = 'cmp-side-panel'
const tabDomId = (id: BoardTabId) => `cmp-side-tab-${id}`

// 시안 .stabs · .stab = 통계 탭 줄(StatsBoard TAB)과 같은 알약. 폰 전용 모양이 없다
const TABS = '-mx-2 flex flex-wrap gap-0.5'
const TAB =
  'group/tab inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-body transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
const TAB_ON = `${TAB} ${ds.tone.on}`
const TAB_IDLE = `${TAB} font-semibold text-st-ink-2 hover:bg-st-line`
const TAB_COUNT = 'text-caption font-medium text-st-muted group-aria-selected/tab:text-accent-strong'
// 시안 .bar: 탭 줄 아래 10px(8 + 안쪽 2), 높이 32px
const BAR = 'mt-2 flex min-h-8.5 flex-wrap items-center gap-x-4 gap-y-1.5 pt-0.5 text-small text-st-muted'
const LEGEND = 'inline-flex items-center gap-1.5 whitespace-nowrap'
const SWATCH = 'size-3 rounded-control'
// 시안 .sorted: 28px 알약, 안의 글자 단추는 밑줄
const SORTED = 'inline-flex h-7 items-center gap-2 whitespace-nowrap rounded-full bg-accent-soft pr-1 pl-3 text-small font-semibold text-accent-strong'
const UNSORT = `h-5.5 cursor-pointer rounded-full px-2 font-medium underline underline-offset-3 ${ds.focusRing}`
const TEXT_BUTTON = `h-7 cursor-pointer whitespace-nowrap rounded-control px-2 text-small font-medium text-accent-strong transition hover:bg-accent-soft ${ds.focusRing}`
const RETRY = `mt-2 inline-flex h-8 cursor-pointer items-center whitespace-nowrap rounded-control border border-line-strong bg-surface px-3 text-small font-medium text-ink transition hover:bg-canvas ${ds.focusRing}`
const NOTE = 'mt-3 text-small text-st-muted'

const LEGENDS = [
  { text: TEXT.bar.good, tone: 'bg-positive/25' },
  { text: TEXT.bar.bad, tone: 'bg-negative/25' },
  { text: TEXT.bar.flat, tone: 'bg-st-line-2' },
] as const

/** 고른 기간에 저장된 숫자가 하나라도 있나: 저장본 · 내원한 날 · 매출 날 · 마감한 날 · 예약 날. 뒤 둘은 그 자료를 읽는 탭에서만 온다 */
function hasNumbers(state: HospitalState): boolean {
  if (state.kind !== 'ready') return false
  if (state.saved === 'ready') return true
  const { period, days, revenue, sunap, calendar } = state.src
  const { from, to } = period.range
  const inside = (day: string) => day >= from && day <= to
  return (
    (days ?? []).some((one) => inside(one.day)) ||
    revenueDayValues(revenue?.days ?? []).some((one) => inside(one.day)) ||
    (Array.isArray(sunap?.closed) && sunap.closed.some((one) => inside(one.day))) ||
    (Array.isArray(calendar?.rows) && calendar.rows.some((one) => inside(one.day)))
  )
}

const hasLate = (rows: readonly TableRow[]) => rows.some((row) => row.cells.some(({ cell }) => (cell.kind === 'num' || cell.kind === 'text') && cell.late))

/** 보일 의원 차례. 세운 카드가 지금 탭에 없으면 처음 차례 */
function orderOf(places: readonly Place[], rows: readonly TableRow[], sort: SideSort | null): CompareHospital[] {
  const row = sort === null ? undefined : rows.find((one) => one.spec.id === sort.id)
  if (sort === null || row === undefined) return places.map((one) => one.hospital)
  const cells = new Map(row.cells.map((one) => [one.hospitalId, one.cell]))
  return sortHospitals(places.map(({ hospital }) => ({ hospital, cell: cells.get(hospital.id) ?? WAIT })), sort.dir).map((one) => one.hospital)
}

// 키 → 옮겨 갈 탭 차례(끝에서 돈다). 다른 키는 undefined
function nextIndex(key: string, at: number, count: number): number | undefined {
  if (key === 'ArrowRight') return (at + 1) % count
  if (key === 'ArrowLeft') return (at + count - 1) % count
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return undefined
}

type Props = {
  /** 승인된 의원 모두(지역을 거르기 전) */
  hospitals: readonly CompareHospital[]
  /** 고르기 카드(Picks)가 고른 것 — 옛 세 표와 같은 값을 준다 */
  pick: ComparePick
  /** 한국 날짜 'YYYY-MM-DD' */
  today: string
}

export function StatsSection({ hospitals, pick, today }: Props) {
  const { region, span } = pick
  const [tab, setTab] = useState<BoardTabId>('summary')
  const [sort, setSort] = useState<SideSort | null>(null)
  const [open, setOpen] = useState<ReadonlySet<ItemId>>(() => new Set())
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])

  const picked = useMemo(() => pickedHospitals(hospitals, pick), [hospitals, pick])
  const { status, byId, failed, retry } = useCompareStats({ hospitals: picked, tab, span, today })
  const period = useMemo(() => comparePeriod(span, today), [span, today])
  const places = useMemo(() => picked.map((hospital): Place => ({ hospital, state: byId[hospital.id] ?? WAIT })), [picked, byId])
  const rows = useMemo(() => buildRows({ tab, list: places, span, today }), [tab, places, span, today])
  const heads = useMemo(() => headsOf({ rows, list: places, span, today }), [rows, places, span, today])
  const order = useMemo(() => orderOf(places, rows, sort), [places, rows, sort])

  const pickTab = (next: BoardTabId) => {
    if (next === tab) return
    setTab(next)
    setSort(null)
  }
  // 바로 고르고 초점도 옮긴다(통계 탭 줄과 같은 로빙 tabindex)
  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = nextIndex(event.key, BOARD_TABS.findIndex((one) => one.id === tab), BOARD_TABS.length)
    if (next === undefined) return
    event.preventDefault()
    pickTab(BOARD_TABS[next]!.id)
    tabRefs.current[next]?.focus()
  }
  // 누르면 사라지는 단추([원래대로] · [모두 접기] · [다시 불러오기])를 누른 뒤 자판 초점을 잃지 않게 고른 탭으로 옮긴다
  const focusTab = () => tabRefs.current[BOARD_TABS.findIndex((one) => one.id === tab)]?.focus({ preventScroll: true })

  const toggle = (id: ItemId) =>
    setOpen((before) => {
      const next = new Set(before)
      if (!next.delete(id)) next.add(id)
      return next
    })

  if (status === 'missing') {
    return (
      <Frame period={period.name}>
        <EmptyNote title={ADDED.missing.title}>{ADDED.missing.text}</EmptyNote>
      </Frame>
    )
  }

  const empty = emptyOf()
  function emptyOf(): EmptyText | null {
    if (hospitalsIn(hospitals, region).length === 0) return emptyRegion(region)
    if (places.length === 0) return [TEXT.emptyPick.title, TEXT.emptyPick.text]
    // 다 읽은 뒤에만 안다. 못 읽은 의원이 있으면 저장이 없다고 말하지 않는다
    return places.every(({ state }) => state.kind === 'ready' && !hasNumbers(state)) ? emptyPeriod(period.name) : null
  }

  return (
    <Frame period={period.name}>
      <div role="tablist" aria-label={LABEL} onKeyDown={onTabKey} className={TABS}>
        {BOARD_TABS.map(({ id, name }, i) => (
          <button
            key={id}
            ref={(el) => {
              tabRefs.current[i] = el
            }}
            type="button"
            role="tab"
            id={tabDomId(id)}
            aria-controls={PANEL}
            aria-selected={id === tab}
            tabIndex={id === tab ? 0 : -1}
            onClick={() => pickTab(id)}
            className={id === tab ? TAB_ON : TAB_IDLE}
          >
            {name} <span className={TAB_COUNT}>{itemsOf(id).length}</span>
          </button>
        ))}
      </div>
      <div role="tabpanel" id={PANEL} aria-labelledby={tabDomId(tab)}>
        {empty !== null ? (
          <EmptyNote title={empty[0]}>{empty[1]}</EmptyNote>
        ) : (
          <>
            {failed.length > 0 && (
              <div className="mt-3">
                <p className="mb-1 break-all text-small font-medium text-ink">{failed.map((one) => one.name).join(' · ')}</p>
                <ErrorCard code="E-COMPARE-READ" />
                <button
                  type="button"
                  onClick={() => {
                    retry()
                    focusTab()
                  }}
                  className={RETRY}
                >
                  {ADDED.retry}
                </button>
              </div>
            )}
            <div className={BAR}>
              <span>{TEXT.bar.note}</span>
              {LEGENDS.map(({ text, tone }) => (
                <span key={text} className={LEGEND}>
                  <i aria-hidden="true" className={`${SWATCH} ${tone}`} />
                  {text}
                </span>
              ))}
              <span className="flex-1" />
              {sort !== null && (
                <span className={SORTED}>
                  {sortedText(itemById(sort.id)!.title, sort.dir)}
                  <button
                    type="button"
                    onClick={() => {
                      setSort(null)
                      focusTab()
                    }}
                    className={UNSORT}
                  >
                    {TEXT.bar.unsort}
                  </button>
                </span>
              )}
              {rows.some((row) => open.has(row.spec.id)) && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(new Set())
                    focusTab()
                  }}
                  className={TEXT_BUTTON}
                >
                  {TEXT.bar.closeAll}
                </button>
              )}
            </div>
            <StatsTable
              tab={BOARD_TABS.find((one) => one.id === tab)!.name}
              rows={rows}
              heads={heads}
              hospitals={order}
              period={period}
              sort={sort}
              open={open}
              onSort={setSort}
              onOpen={toggle}
              renderOpen={(row) => <Opened row={row} places={places} hospitals={order} heads={heads} />}
            />
            <Note rows={rows} />
          </>
        )}
      </div>
    </Frame>
  )
}

/** 카드 틀(통계 탭 큰 카드). 안을 div 하나로 감싼다 — 큰 카드는 바로 아래 칸마다 선을 긋는다. 이 구역은 읽기만이다 */
function Frame({ period, children }: { period: string; children: ReactNode }) {
  return (
    <ReadOnlyArea>
      <StatsCard id="cmp-side" title={TEXT.section.side} desc={sideDesc(period)}>
        <div>{children}</div>
      </StatsCard>
    </ReadOnlyArea>
  )
}

type OpenedProps = { row: TableRow; places: readonly Place[]; hospitals: readonly CompareHospital[]; heads: readonly HospitalHead[] }

/** 펼친 줄 하나. 카드 모델은 펼쳤을 때만 만들고, 줄을 다시 세울 때는 다시 만들지 않는다 */
function Opened({ row, places, hospitals, heads }: OpenedProps) {
  const { id } = row.spec
  const models = useMemo(() => openModels({ id, list: places }), [id, places])
  return <OpenRow row={row} hospitals={hospitals} heads={heads} models={models} />
}

/** 표 아래 글: 가운데값 → (빈칸이 있으면) – 풀이 → (흐린 칸이 있으면) 흐린 숫자 풀이 → 나온 까닭마다 한 줄 */
function Note({ rows }: { rows: readonly TableRow[] }) {
  const whys = whysOf(rows)
  return (
    <p className={NOTE}>
      {TEXT.midNote}
      {whys.length > 0 && TEXT.blankNote}
      {hasLate(rows) && ADDED.lateNote}
      {whys.map((why) => (
        <Fragment key={why}>
          <br />
          <b className="font-semibold text-st-ink-2">{why}</b> {WHY_LONG[why]}
        </Fragment>
      ))}
    </p>
  )
}
