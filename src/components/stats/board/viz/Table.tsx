'use client'

import { Fragment, useState, type KeyboardEvent } from 'react'
import { ds } from '@/components/ui/classes'
import type { BoardCtx, GroupChart, TableModel } from '@/types/statsBoard'
import { cellNumber, cellText, isZeroRow, rxKey, type Cell } from '../format'
import { TERM_CLASS, termTip } from '../glossary'
import { GroupTrend } from './GroupTrend'

// 카드 표 그림(stats-board TASK-6, 시안 index.html .tbl · rxTableHTML): 처음 12줄 + `모두 보기 ({n})` ↔ `12줄만 보기`(AC-10049.4 — AC-10002.8의 10줄을 대신함),
// 머리 칸 누르기 줄 세우기(이름 칸은 가나다, 숫자 칸은 큰 차례부터 · 빈 칸은 늘 아래) · ▸ 펼치기(children[줄 열쇠]) · 줄 누르기(onRow, 코드 줄은 'code:' + 첫 낱말),
// 고른 처방 줄 파랗게 · 나머지 흐리게(AC-10005.4), 값 칸이 모두 0인 줄은 접는다(AC-10004.6). 칸 글은 format.cellText라 NaN이 없다(AC-10004.7)
// 머리 칸 글이 낱말 목록에 있으면(뒤 ' (…)' 빼고) 점선 밑줄 + 뜻 title(REQ-10031 AC-10031.2), 쓰는 법 줄은 쉬운 말(§19-C, AC-10034.3)
// split 표(REQ-10049, design.md §32)는 칸 글을 첫 ' · '에서 두 줄로 그리고(AC-10049.1) 값 칸이 모두 0 · –인 줄도 접지 않는다.
// tips는 칸 풍선(td title) — 줄 세우기 · 0 줄 접기 뒤에도 그 칸을 따라간다(AC-10049.3). 줄 세우기 · 표 복사는 칸 글 전체(한 줄 글)를 쓴다
// 묶음 그래프(stats-restore AC-17705.1 · AC-17705.4, 42): charts가 있고 mode가 stats(통계 탭 · 의원 비교 카드)일 때만 그래프가 있는 줄 앞에 ▸, 줄(또는 ▸)을 누르면 ▾ +
// 그 줄 바로 아래 칸 전체 폭 그래프(GroupTrend, 한 번에 한 줄 · 다시 누르면 닫힘 · 줄 세우기 뒤에도 제 줄을 따라감)와 표 아래 그래프 안내 글.
// 보고 미리 보기 · 받는 HTML(mode preview · report)과 mode를 주지 않은 표는 지금 표 그대로다

const SEP = ' · '
const GRAPH_FOOT = '줄을 누르면 그 묶음 그래프가 열려요'
const SORT_FOOT = '맨 위 칸 이름을 누르면 큰 차례로 줄 세워요'

/** 두 줄 칸(AC-10049.1 · AC-10049.2): 첫 ` · ` 앞은 윗줄(숫자 칸이면 굵게), 뒤 나머지는 작은 흐린 아랫줄. ` · `가 없으면 글 그대로(한 줄) */
export function SplitText({ text, strong }: { text: string; strong: boolean }) {
  const cut = text.indexOf(SEP)
  if (cut < 0) return <>{text}</>
  return (
    <>
      <span className={strong ? 'block font-semibold' : 'block'}>{text.slice(0, cut)}</span>
      <span className="block text-caption text-st-muted">{text.slice(cut + SEP.length)}</span>
    </>
  )
}

/** 머리 칸 글: 낱말이면 뜻 글 상자를 단 글, 아니면 글 그대로 */
function HeadName({ name }: { name: string }) {
  const tip = termTip(name)
  return tip === null ? (
    name
  ) : (
    <span title={tip} className={TERM_CLASS}>
      {name}
    </span>
  )
}

export type TableProps = {
  table: TableModel
  sortable: boolean
  expandable: boolean
  clickRows: boolean
  ctx: BoardCtx
  onRow?: (key: string) => void
  limit?: number
  /** 줄 열쇠 → 묶음 그래프(42 표 그림 charts). mode가 stats일 때만 쓴다 */
  charts?: Readonly<Record<string, GroupChart>>
  /** 카드 그림 모드(Viz mode). 주지 않으면 그래프를 그리지 않는다 */
  mode?: 'stats' | 'preview' | 'report'
}

/** tips = 원래 줄 차례의 칸 풍선(줄 세우기 뒤에도 따라감), 펼친 코드 줄은 빈 목록 */
type Line = { cells: Cell[]; key: string | null; child: boolean; label: string; kids: Cell[][]; tips: readonly (string | null)[] }
type Sort = { col: number; dir: 1 | -1 }

const collator = new Intl.Collator('ko', { numeric: true })
const codeKey = (first: Cell | undefined) => {
  const code = cellText(first).trim().split(/\s+/)[0]
  return code && code !== '–' ? `code:${code}` : null
}

export function Table({ table, sortable, expandable, clickRows, ctx, onRow, limit = 12, charts, mode }: TableProps) {
  const [sort, setSort] = useState<Sort | null>(null)
  const [all, setAll] = useState(false)
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const [graph, setGraph] = useState<string | null>(null)
  const shownCharts = mode === 'stats' && charts !== undefined && Object.keys(charts).length > 0 ? charts : null
  const chartOf = (key: string | null): GroupChart | null => (shownCharts === null || key === null || !Object.hasOwn(shownCharts, key) ? null : (shownCharts[key] ?? null))

  const width = Math.max(table.head.length, ...table.rows.map((row) => row.length), 0)
  const pad = (cells: readonly Cell[]): Cell[] => Array.from({ length: width }, (_, i) => cells[i] ?? null)
  const lefts = new Set(table.lefts)
  const split = table.split === true
  // split 표는 보이는 원장님 줄을 다 남긴다(AC-10049.1) — 그 밖 표는 0 줄 접기(AC-10004.6)
  const keep = (cells: readonly Cell[]) => split || !isZeroRow(cells, table.lefts)

  const base: Line[] = table.rows.flatMap((row, i) => {
    if (!keep(row)) return []
    const key = table.rowKeys?.[i] ?? null
    const kids = ((key !== null ? table.children?.[key] : undefined) ?? []).filter(keep)
    return [{ cells: pad(row), key, child: false, label: cellText(row[0]), kids, tips: table.tips?.[i] ?? [] }]
  })
  if (width === 0 || base.length === 0) return null

  const sorted =
    sort === null
      ? base
      : [...base].sort((x, y) => {
          const a = x.cells[sort.col] ?? null
          const b = y.cells[sort.col] ?? null
          if (lefts.has(sort.col)) return sort.dir * collator.compare(cellText(a), cellText(b))
          const na = cellNumber(a)
          const nb = cellNumber(b)
          if (na === null || nb === null) return na === null ? (nb === null ? 0 : 1) : -1
          return sort.dir * (na - nb)
        })
  const shown = all ? sorted : sorted.slice(0, limit)
  const lines: Line[] = shown.flatMap((line) =>
    expandable && line.key !== null && open.has(line.key)
      ? [line, ...line.kids.map((kid) => ({ cells: pad(kid), key: codeKey(kid[0]), child: true, label: cellText(kid[0]), kids: [], tips: [] }))]
      : [line],
  )

  const active = rxKey(ctx.rx)
  const keys = base.flatMap((line) => [line.key, ...line.kids.map((kid) => codeKey(kid[0]))])
  const marking = active !== null && keys.includes(active)

  const pickSort = (col: number) =>
    setSort((now) => (now?.col === col ? { col, dir: now.dir === 1 ? -1 : 1 } : { col, dir: lefts.has(col) ? 1 : -1 }))
  const toggle = (key: string) =>
    setOpen((now) => {
      const next = new Set(now)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  const press = (key: string | null) => {
    if (clickRows && key !== null) onRow?.(key)
    if (key !== null && chartOf(key) !== null) setGraph((now) => (now === key ? null : key))
  }
  const pressKey = (event: KeyboardEvent, key: string | null) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    press(key)
  }

  const foot = (
    shownCharts !== null
      ? [GRAPH_FOOT, sortable ? SORT_FOOT : '']
      : clickRows
        ? ['줄을 누르면 다른 카드도 그 처방 숫자로 바뀌어요', expandable ? '▸를 누르면 코드가 펼쳐져요' : '', sortable ? SORT_FOOT : '']
        : []
  )
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="min-w-0">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-small">
          <thead className="sticky top-0 bg-surface">
            <tr>
              {Array.from({ length: width }, (_, col) => {
                const left = lefts.has(col)
                const dir = sort !== null && sort.col === col ? sort.dir : 0
                const name = table.head[col] ?? ''
                return (
                  <th
                    key={col}
                    scope="col"
                    aria-sort={dir === 0 ? undefined : dir === 1 ? 'ascending' : 'descending'}
                    className={`h-8 border-b border-st-line-2 px-2 font-medium whitespace-nowrap text-st-muted ${left ? 'pl-0 text-left' : 'text-right'}`}
                  >
                    {sortable && name !== '' ? (
                      <button type="button" onClick={() => pickSort(col)} className={`inline-flex cursor-pointer items-center gap-0.5 rounded-control hover:text-st-ink ${ds.focusRing} ${dir === 0 ? '' : 'text-st-ink'}`}>
                        <HeadName name={name} />
                        {dir === 0 ? null : <span aria-hidden="true">{dir === 1 ? '▴' : '▾'}</span>}
                      </button>
                    ) : (
                      <HeadName name={name} />
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {lines.map((line, i) => {
              const state = marking ? (line.key === active ? 'hi' : 'fade') : undefined
              const chart = line.child ? null : chartOf(line.key)
              const opened = chart !== null && graph === line.key
              const clickable = (clickRows && line.key !== null) || chart !== null
              const tone = state === 'hi' ? 'bg-accent-soft font-semibold text-st-ink' : state === 'fade' ? 'text-st-muted' : 'text-st-ink'
              return (
                <Fragment key={`${line.child ? 'k' : 'r'}${i}:${line.key ?? line.label}`}>
                  <tr
                    data-state={state}
                    tabIndex={clickable ? 0 : undefined}
                    onClick={clickable ? () => press(line.key) : undefined}
                    onKeyDown={clickable ? (event) => pressKey(event, line.key) : undefined}
                    className={`${tone} ${opened ? 'bg-st-canvas' : ''} ${clickable ? `cursor-pointer hover:bg-st-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent` : ''}`}
                  >
                    {line.cells.map((cell, col) => {
                      const left = lefts.has(col)
                      const first = col === 0 && expandable
                      const tip = line.tips[col]
                      return (
                        <td
                          key={col}
                          title={typeof tip === 'string' && tip !== '' ? tip : undefined}
                          className={`h-8.5 border-b border-st-line px-2 whitespace-nowrap ${left ? 'pl-0 text-left' : 'text-right'}`}
                        >
                          {first && !line.child && line.key !== null && line.kids.length > 0 ? (
                            <button
                              type="button"
                              aria-expanded={open.has(line.key)}
                              aria-label={`${line.label} 코드 펼치기`}
                              onClick={(event) => {
                                event.stopPropagation()
                                toggle(line.key as string)
                              }}
                              onKeyDown={(event) => event.stopPropagation()}
                              className={`mr-1 inline-grid size-5 cursor-pointer place-items-center rounded-control text-st-muted hover:bg-st-canvas hover:text-st-ink ${ds.focusRing}`}
                            >
                              {open.has(line.key) ? '▾' : '▸'}
                            </button>
                          ) : first ? (
                            <span aria-hidden="true" className={`inline-block ${line.child ? 'w-8' : 'w-6'}`} />
                          ) : col === 0 && chart !== null ? (
                            <button
                              type="button"
                              aria-expanded={opened}
                              aria-label={`${line.label} 그래프`}
                              onClick={(event) => {
                                event.stopPropagation()
                                press(line.key)
                              }}
                              onKeyDown={(event) => event.stopPropagation()}
                              className={`mr-1 inline-grid size-5 cursor-pointer place-items-center rounded-control text-st-muted hover:bg-st-canvas hover:text-st-ink ${ds.focusRing}`}
                            >
                              {opened ? '▾' : '▸'}
                            </button>
                          ) : col === 0 && shownCharts !== null ? (
                            <span aria-hidden="true" className="inline-block w-6" />
                          ) : null}
                          {split ? <SplitText text={cellText(cell)} strong={!left} /> : cellText(cell)}
                        </td>
                      )
                    })}
                  </tr>
                  {opened ? (
                    <tr>
                      <td colSpan={width} className="border-b border-st-line bg-canvas px-2.5 pt-3.5 pb-4 text-left whitespace-normal">
                        <GroupTrend chart={chart} name={line.label} />
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
      {base.length > limit ? (
        <button type="button" onClick={() => setAll((now) => !now)} className={`mt-2 cursor-pointer rounded-control text-small font-medium text-accent hover:underline ${ds.focusRing}`}>
          {all ? `${limit}줄만 보기` : `모두 보기 (${base.length})`}
        </button>
      ) : null}
      {foot !== '' ? <p className="mt-2 text-caption text-st-muted">{foot}</p> : null}
    </div>
  )
}
