'use client'

import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { NONE, periodTag } from '@/components/stats/board/format'
import { BOARD_GROUPS } from '@/components/stats/board/registry'
import { ds } from '@/components/ui/classes'
import type { BoardPeriod, ItemId } from '@/types/statsBoard'
import { ADDED, TEXT, foldLabel } from './texts'
import type { Cell, CompareHospital, HospitalHead, TableCell, TableRow } from './types'

// 의원 비교 '통계 나란히 보기' 표(spec compare-all REQ-12513, design.md §10, 시안 docs/mockups/compare-all .cx*). 줄 = 카드, 칸 = 의원.
// 표 둘: 눈에 보이는 머리 표(바로가기 아래에 붙음 · 화면 읽기에서는 숨김) + 본문 표(안 보이는 머리 줄에 의원 이름). 본문 표 칸만 옆으로 밀리고
// 머리 표는 scrollLeft를 따라간다. 이름 · 가운데값 칸은 왼쪽에 붙는다. 읽기 · 셈 없음 — 줄(buildRows) · 의원 차례 · 줄 세우기 상태는 부르는 쪽이 준다.
// 숫자 · 글 칸을 눌러도 펼쳐지지만 자판 길은 같은 일을 하는 왼쪽 화살표 단추다(의원이 많을 때 칸마다 멈추지 않게).
// 시안 크기 가운데 토큰 단계에 없는 것은 가장 가까운 단계를 쓴다(12.5 · 13.5px → 13px, 11 · 11.5px → 12px, 칸 안쪽 9·10px → 8px)

export type SideSort = { id: ItemId; dir: 'desc' | 'asc' }

// 너비(px): 이름 · 가운데값 · 의원마다 가장 좁은 너비(시안 --lab · --med · 139px)
const LABEL_WIDTH = 244
const MID_WIDTH = 112
const HOSPITAL_WIDTH = 139

const TABLE = 'w-full table-fixed border-separate border-spacing-0 text-small'
// 붙는 자리 170px = 바로가기 자리(앱 머리 묶음 117, shell/headerSize) + 바로가기 높이 53. 옆으로 미는 코드가 있어 clip이 아니라 hidden이다(clip은 scrollLeft가 먹지 않음)
const HEAD = 'sticky top-42.5 max-md:top-13.25 z-8 mt-2 border-b border-st-line-2 bg-surface'
const HEAD_SCROLL = 'overflow-x-hidden overflow-y-hidden'
// relative: 칸 안 화면 읽기 글(sr-only = absolute)이 이 칸에 갇혀야 페이지가 옆으로 늘어나지 않는다
const BODY_SCROLL = 'relative overflow-x-auto'

const LINE = 'border-b border-st-line'
const PAD = 'px-2 py-2'
const LABEL_STICK = 'sticky left-0 z-3 text-left font-normal'
const MID_STICK = 'sticky left-61 z-3 border-l border-r border-r-line-strong text-right'
const CELL = `${LINE} ${PAD} text-right align-middle group-hover:bg-st-canvas`
const WIDE_CELL = `${LINE} ${PAD} text-left align-middle text-st-muted group-hover:bg-st-canvas` // 의원 칸을 모두 이은 칸(펼쳐 보기 줄 · c92)
// 줄 세운 줄 · 내 의원 열의 옅은 바탕. 붙는 칸은 밑이 비치지 않게 꽉 찬 색이다
const TINT = 'bg-accent-soft/50'

const CHIP_TONE: Readonly<Record<NonNullable<HospitalHead['chip']>, string>> = {
  '내 의원': ds.chip.accent,
  '못 읽음': ds.chip.warning,
  '저장 안 됨': ds.chip.warning,
  의사랑: ds.chip.neutral,
  '도우미 옛 판': ds.chip.neutral,
}
// 날짜 칩('12/8까지'): 통계 화면의 옅은 노랑 — '아쉬운 쪽' 주황과 헷갈리지 않게
const UNTIL_CHIP = 'inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-control bg-warning-soft px-1.5 text-caption font-medium text-st-warn-ink'
const PERIOD_TAG = 'inline-block h-4.5 whitespace-nowrap rounded-full bg-warning-soft px-1.5 text-caption leading-4.5 font-medium text-st-warn-ink'
const END_TAG = 'h-4.5 flex-none whitespace-nowrap rounded-control px-1 text-caption leading-4.5 font-semibold'
const END_TONE: Readonly<Record<TableCell['tone'], string>> = {
  good: 'bg-positive-soft text-positive',
  bad: 'bg-negative-soft text-negative',
  flat: 'bg-st-h0 text-st-muted',
}

const FOCUS_INSIDE = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
// 자판으로 위로 올라갈 때 붙은 이름 줄(170px + 머리 칸 85px = 255px)에 가리지 않게
const UNDER_HEAD = 'scroll-mt-63.75'
const FOLD = `-mt-0.5 inline-grid size-6 flex-none cursor-pointer place-items-center rounded-control text-st-muted hover:bg-st-line hover:text-st-ink aria-expanded:bg-accent-soft aria-expanded:text-accent-strong ${FOCUS_INSIDE} ${UNDER_HEAD}`
const NAME = 'inline text-left text-small'
const NAME_BUTTON = `cursor-pointer rounded-control underline-offset-3 hover:text-accent-strong hover:underline ${ds.focusRing} ${UNDER_HEAD}`
const SMALL_BUTTON = `h-7 cursor-pointer whitespace-nowrap rounded-control px-2 text-small font-medium text-accent-strong hover:bg-accent-soft ${ds.focusRing} ${UNDER_HEAD}`
const SUB = 'block text-caption text-st-muted'

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

// 머리 칸 = 공용 표 머리(ds.table.th: 높이 · field 바탕 · ink-2 13px 500 · 아래 선) 그대로, 다만 한 줄로 막지 않는다(ui-mockb AC-17209.1).
// 244px 고정 칸의 안내 글과 139px 의원 이름은 넘치면 붙은 가운데값 칸 밑으로 들어가 가려지므로 제 칸 안에서 줄을 바꾼다(낱말 단위 — 앱 뿌리 keep-all).
// 가운데값 칸('가운데값')은 그대로 한 줄이다
const WRAP_TH = `${ds.table.th.replace('whitespace-nowrap ', '')} whitespace-normal`

/** 견주는 줄(가운데값 · 높음/낮음 · 줄 세우기가 있음): 숫자 카드이고 끝 묶음이 아니다 */
const isCompared = (row: TableRow) => row.spec.shape === 'num' && row.spec.tail !== true

// ── 의원 머리 ───────────────────────────────────────────

/** 의원 이름 옆 칩: 상태 칩 하나 + 날짜 칩(늦은 저장본). 펼친 의원 카드도 같이 쓴다 */
export function HospitalChips({ head }: { head: HospitalHead | undefined }) {
  if (head === undefined) return null
  return (
    <>
      {head.chip === null ? null : <span className={CHIP_TONE[head.chip]}>{head.chip}</span>}
      {head.until === null ? null : <span className={UNTIL_CHIP}>{head.until}</span>}
    </>
  )
}

/** 의원 이름 두 줄: '정형외과의원' 앞에서 끊는다. 그 밖의 이름은 그대로 */
function NameLines({ name }: { name: string }) {
  const cut = name.lastIndexOf('정형외과의원')
  if (cut <= 0 || cut + '정형외과의원'.length !== name.length) return <>{name}</>
  return (
    <>
      {name.slice(0, cut)}
      <br />
      {name.slice(cut)}
    </>
  )
}

function Columns({ count }: { count: number }) {
  return (
    <colgroup>
      <col style={{ width: `${LABEL_WIDTH}px` }} />
      <col style={{ width: `${MID_WIDTH}px` }} />
      {Array.from({ length: count }, (_, i) => (
        <col key={i} />
      ))}
    </colgroup>
  )
}

// ── 칸 ────────────────────────────────────────────────

type CellProps = {
  one: TableCell | undefined
  mine: boolean
  sorted: boolean
  /** 끝 묶음: 흐리게, 표시 없음 */
  faded: boolean
  /** 그 의원 머리의 날짜 칩 글(흐린 칸의 화면 읽기 글) */
  until: string | null
  onOpen: () => void
}

function HospitalCell({ one, mine, sorted, faded, until, onOpen }: CellProps) {
  const cell: Cell = one?.cell ?? { kind: 'wait' }
  const base = cx(CELL, (mine || sorted) && TINT)
  switch (cell.kind) {
    case 'num':
    case 'text': {
      const end = cell.kind === 'num' && !faded && !cell.late ? (one?.end ?? null) : null
      const weight = cell.late ? 'font-normal' : end !== null ? 'font-semibold' : 'font-medium'
      return (
        <td title={cell.title ?? undefined} onClick={onOpen} className={cx(base, faded || cell.late ? 'text-st-muted' : 'text-st-ink')}>
          {cell.kind === 'num' ? (
            <div className="flex items-center justify-end gap-1.5">
              {end === null ? null : <span className={`${END_TAG} ${END_TONE[one!.tone]}`}>{TEXT.end[end]}</span>}
              <span className={`whitespace-nowrap ${weight}`}>{cell.text}</span>
            </div>
          ) : (
            <span className={`block text-balance ${weight}`}>{cell.big}</span>
          )}
          {cell.small === null || cell.small === '' ? null : <span className={`${SUB} text-balance`}>{cell.small}</span>}
          {cell.late && until !== null ? <span className="sr-only">{until}</span> : null}
        </td>
      )
    }
    case 'none':
      return (
        <td title={cell.long} className={cx(base, 'text-st-muted')}>
          {NONE}
          <small className={SUB}>{cell.why}</small>
        </td>
      )
    case 'failed':
      return (
        <td className={cx(base, 'text-st-muted')}>
          <span aria-hidden="true">{ADDED.failedCell}</span>
          <span className="sr-only">{ADDED.failedChip}</span>
        </td>
      )
    case 'wait':
      return (
        <td className={cx(base, 'text-st-muted')}>
          <span aria-hidden="true">{ADDED.waiting}</span>
          <span className="sr-only">{ADDED.waitingSr}</span>
        </td>
      )
    case 'open':
      return <td className={base} />
  }
}

// ── 줄 ────────────────────────────────────────────────

/** 카드 이름. 줄 세우는 중이면 마지막 낱말 뒤에 화살표(낱말과 떨어지지 않게) */
function TitleText({ title, dir }: { title: string; dir: SideSort['dir'] | null }) {
  if (dir === null) return <>{title}</>
  const cut = title.lastIndexOf(' ') + 1
  return (
    <>
      {title.slice(0, cut)}
      <span className="whitespace-nowrap">
        {title.slice(cut)}
        <Icon name="arrowDown" size={12} className={`ml-0.5 inline-block align-[-1px] ${dir === 'asc' ? 'rotate-180' : ''}`} />
      </span>
    </>
  )
}

type RowProps = {
  row: TableRow
  hospitals: readonly CompareHospital[]
  untilOf: ReadonlyMap<string, string | null>
  period: BoardPeriod
  sort: SideSort | null
  open: boolean
  onSort: (next: SideSort) => void
  onOpen: (id: ItemId) => void
  renderOpen: (row: TableRow) => ReactNode
}

function CardRow({ row, hospitals, untilOf, period, sort, open, onSort, onOpen, renderOpen }: RowProps) {
  const id = useId()
  const { item, spec } = row
  const skip = spec.shape === 'skip'
  const tail = spec.tail === true
  const compared = isCompared(row)
  const dir = compared && sort?.id === spec.id ? sort.dir : null
  const opened = open && !skip
  const toggle = () => onOpen(spec.id)
  const tag = periodTag(item.period, period)
  const cells = new Map(row.cells.map((one) => [one.hospitalId, one]))
  const sticky = dir === null ? null : 'bg-accent-soft'

  const nameClass = `${NAME} ${tail ? 'font-medium text-st-muted' : dir === null ? 'font-semibold text-st-ink' : 'font-semibold text-accent-strong'}`
  const name = skip ? (
    <span className={nameClass}>{item.title}</span>
  ) : compared ? (
    <button type="button" title={TEXT.sortHint} onClick={() => onSort({ id: spec.id, dir: dir === 'desc' ? 'asc' : 'desc' })} className={`${nameClass} ${NAME_BUTTON}`}>
      <TitleText title={item.title} dir={dir} />
    </button>
  ) : (
    <button type="button" aria-expanded={opened} onClick={toggle} className={`${nameClass} ${NAME_BUTTON}`}>
      {item.title}
    </button>
  )

  return (
    <>
      <tr className="group">
        <th
          scope="row"
          aria-labelledby={`${id}-name`}
          aria-sort={dir === null ? undefined : dir === 'desc' ? 'descending' : 'ascending'}
          className={cx(LINE, LABEL_STICK, 'py-2 pr-2 pl-0 align-middle group-hover:bg-st-canvas', sticky ?? 'bg-surface')}
        >
          <div className="flex items-start gap-1">
            {skip ? (
              <span className="size-6 flex-none" />
            ) : (
              <button type="button" aria-label={foldLabel(item.title, opened)} aria-expanded={opened} aria-controls={opened ? `${id}-open` : undefined} onClick={toggle} className={FOLD}>
                <Icon name="chev" className={`transition ${opened ? '' : '-rotate-90'}`} />
              </button>
            )}
            <div id={`${id}-name`} className="min-w-0">
              {name}
              {tag.fixed ? (
                <>
                  {' '}
                  <span className={PERIOD_TAG}>{tag.text}</span>
                </>
              ) : null}
              {row.note === '' ? null : (
                <>
                  {' '}
                  <span className={`${SUB} mt-px`}>{row.note}</span>
                </>
              )}
            </div>
          </div>
        </th>
        <td className={cx(LINE, PAD, MID_STICK, 'align-middle group-hover:bg-st-canvas', sticky ?? 'bg-canvas', tail ? 'text-st-muted' : 'text-st-ink-2')}>
          {compared ? (row.mid ?? NONE) : null}
        </td>
        {skip ? (
          <td colSpan={hospitals.length} className={WIDE_CELL}>
            {TEXT.c92}
          </td>
        ) : spec.shape === 'open' ? (
          <td colSpan={hospitals.length} className={WIDE_CELL}>
            <button type="button" aria-expanded={opened} onClick={toggle} className={SMALL_BUTTON}>
              {opened ? TEXT.open.hide : TEXT.open.show}
            </button>{' '}
            {TEXT.open.note}
          </td>
        ) : (
          hospitals.map((hospital) => (
            <HospitalCell
              key={hospital.id}
              one={cells.get(hospital.id)}
              mine={hospital.own}
              sorted={dir !== null}
              faded={tail}
              until={untilOf.get(hospital.id) ?? null}
              onOpen={toggle}
            />
          ))
        )}
      </tr>
      {opened ? (
        <tr id={`${id}-open`}>
          <td colSpan={hospitals.length + 2} className={`${LINE} bg-st-canvas p-0 text-left`}>
            {renderOpen(row)}
          </td>
        </tr>
      ) : null}
    </>
  )
}

// ── 표 ────────────────────────────────────────────────

type Group = { key: string; name: string; rows: TableRow[] }

/** 줄 차례 그대로 통계 탭 묶음끼리, 끝 묶음(c101 · c92)은 맨 뒤에 따로 */
function groupRows(rows: readonly TableRow[]): Group[] {
  const groups: Group[] = []
  for (const row of rows.filter((one) => one.spec.tail !== true)) {
    const last = groups.at(-1)
    if (last?.key === row.item.group) last.rows.push(row)
    else groups.push({ key: row.item.group, name: BOARD_GROUPS.find((one) => one.id === row.item.group)?.name ?? '', rows: [row] })
  }
  const tail = rows.filter((one) => one.spec.tail === true)
  return tail.length === 0 ? groups : [...groups, { key: 'tail', name: TEXT.tail, rows: tail }]
}

export type StatsTableProps = {
  /** 고른 탭 이름(표 이름에 씀) */
  tab: string
  rows: readonly TableRow[]
  heads: readonly HospitalHead[]
  /** 의원 칸 차례(줄 세운 뒤 차례). 줄마다 칸은 의원 id로 찾는다 */
  hospitals: readonly CompareHospital[]
  /** 보는 기간(comparePeriod) — 기간이 정해진 카드의 노란 꼬리표 글 */
  period: BoardPeriod
  sort: SideSort | null
  /** 펼친 카드 번호 */
  open: ReadonlySet<ItemId>
  /** 숫자 카드 이름을 누름: 처음은 높은 차례, 같은 카드를 다시 누르면 거꾸로 */
  onSort: (next: SideSort) => void
  /** 펼치기 · 접기 */
  onOpen: (id: ItemId) => void
  renderOpen: (row: TableRow) => ReactNode
}

export function StatsTable({ tab, rows, heads, hospitals, period, sort, open, onSort, onOpen, renderOpen }: StatsTableProps) {
  const headRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const minWidth = `${LABEL_WIDTH + MID_WIDTH + hospitals.length * HOSPITAL_WIDTH}px`
  const headOf = new Map(heads.map((one) => [one.hospitalId, one]))
  const untilOf = new Map(heads.map((one) => [one.hospitalId, one.until]))

  // 표 칸의 보이는 너비 → --cw. 펼친 내용(OpenRow)이 표를 옆으로 밀어도 이 너비로 제자리에 있다
  useEffect(() => {
    const box = bodyRef.current
    if (box === null) return
    const fit = () => box.style.setProperty('--cw', `${box.clientWidth}px`)
    fit()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit)
    observer?.observe(box)
    return () => observer?.disconnect()
  }, [])

  return (
    <div>
      <div className={HEAD}>
        <div ref={headRef} className={HEAD_SCROLL}>
          <table aria-hidden="true" className={TABLE} style={{ minWidth }}>
            <Columns count={hospitals.length} />
            <thead>
              <tr>
                <th scope="col" className={`${WRAP_TH} sticky left-0 z-3 align-bottom`}>
                  {TEXT.head.hint}
                </th>
                <th scope="col" className={`${ds.table.th.replace(' text-left', '')} ${MID_STICK} align-bottom`}>
                  {TEXT.head.mid}
                </th>
                {hospitals.map((hospital) => {
                  const head = headOf.get(hospital.id)
                  return (
                    <th key={hospital.id} scope="col" title={head?.title ?? undefined} className={`${WRAP_TH.replace('text-left', 'text-right')} align-bottom`}>
                      <span className="block font-semibold text-st-ink">
                        <NameLines name={hospital.name} />
                      </span>
                      <span className="mt-0.5 flex min-h-5 flex-wrap items-center justify-end gap-x-1.5 gap-y-0.5 text-caption text-st-muted">
                        {hospital.own ? null : hospital.region}
                        <HospitalChips head={head} />
                      </span>
                    </th>
                  )
                })}
              </tr>
            </thead>
          </table>
        </div>
      </div>
      <div
        ref={bodyRef}
        onScroll={(event) => {
          if (headRef.current !== null) headRef.current.scrollLeft = event.currentTarget.scrollLeft
        }}
        className={BODY_SCROLL}
      >
        <table aria-label={`${TEXT.section.side} · ${tab}`} className={TABLE} style={{ minWidth }}>
          <Columns count={hospitals.length} />
          {/* 안 보이는 머리 줄: thead째 숨기면(absolute) 칸과 이음이 끊길 수 있어 높이 0 줄에 글만 숨긴다 */}
          <thead>
            <tr>
              {[TEXT.head.hint, TEXT.head.mid, ...hospitals.map((one) => one.name)].map((name, i) => (
                <th key={i < 2 ? name : hospitals[i - 2]!.id} scope="col" className="h-0 p-0 leading-none">
                  <span className="sr-only">{name}</span>
                </th>
              ))}
            </tr>
          </thead>
          {groupRows(rows).map((group) => (
            <tbody key={group.key}>
              <tr>
                <th scope="rowgroup" colSpan={hospitals.length + 2} className={`${LINE} h-8 bg-st-canvas p-0 text-left`}>
                  <div className="sticky left-0 inline-flex items-baseline gap-2 px-3 font-semibold text-st-ink-2">
                    {group.name}
                    <span className="text-caption font-normal text-st-muted">{group.rows.length}</span>
                  </div>
                </th>
              </tr>
              {group.rows.map((row) => (
                <CardRow
                  key={row.spec.id}
                  row={row}
                  hospitals={hospitals}
                  untilOf={untilOf}
                  period={period}
                  sort={sort}
                  open={open.has(row.spec.id)}
                  onSort={onSort}
                  onOpen={onOpen}
                  renderOpen={renderOpen}
                />
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  )
}
