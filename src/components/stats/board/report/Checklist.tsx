'use client'

import { useState } from 'react'
import { Icon } from '@/components/common/Icon'
import { BOARD_ITEMS, BOARD_TABS, groupsOf } from '@/components/stats/board/registry'
import { ds } from '@/components/ui/classes'
import type { BoardItem, BoardTabId, ItemId } from '@/types/statsBoard'
import { matchItems } from './templates'

// 보고 탭 왼쪽 체크 목록(spec stats-board AC-10021.2, 시안 docs/mockups/stats-board/index.html clistHTML · notes.md '보고 탭').
// 고른 것은 부모 상태(props)다. 찾는 글 · 접은 탭만 이 칸 상태다. 저장소 · 네트워크 import 없음.
// 위 칸(항목 찾기 · {n} / {전체} 고름 · [모두] [모두 빼기] · 비트 설명) + 탭마다 머리({탭} {고른 수} / {전체}, 누르면 접기) · 묶음 칸 · 항목 칸.
// 찾는 중이면 맞는 항목만 남기고 맞는 탭은 펼쳐 보이며 수 · 묶음 칸은 남은 항목으로 센다. [모두] · [모두 빼기]는 항목 목록 모두다(시안 그대로).
// 전체 수는 박지 않고 항목 목록 길이(BOARD_ITEMS.length, 치료사 61~67을 뺀 88개)를 따른다(AC-10032.1)

export type ChecklistProps = {
  picked: readonly ItemId[]
  /** ids를 넣거나(on) 뺀다 */
  onPick: (ids: readonly ItemId[], on: boolean) => void
}

const ALL = BOARD_ITEMS.map((item) => item.id)
const BIT_TITLE = '비트 PC에서 연 날 저장본에만 있어요'

const TOP = 'grid gap-2 border-b border-st-line px-4 pt-4 pb-3'
const SEARCH = 'flex h-9 items-center gap-2 rounded-control border border-line-strong bg-surface px-3 text-muted focus-within:border-accent'
const SEARCH_INPUT = 'min-w-0 flex-1 bg-transparent text-small text-ink outline-hidden placeholder:text-muted'
const LINK = `inline-flex h-6 cursor-pointer items-center rounded-control px-2 text-small font-medium text-accent hover:bg-st-canvas ${ds.focusRing}`
const BIT_TAG = 'shrink-0 rounded-control bg-st-f90/10 px-1 text-caption font-semibold not-italic text-st-f90'
const TAB_HEAD = `flex h-9 w-full cursor-pointer items-center gap-2 rounded-st-sm px-2 text-left text-body text-st-ink hover:bg-st-canvas ${ds.focusRing}`
const ROW = 'flex min-h-7 cursor-pointer items-center gap-2 rounded-st-sm hover:bg-st-canvas'
const GROUP_ROW = `${ROW} px-2 text-caption font-semibold text-st-muted`
const ITEM_ROW = `${ROW} pr-2 pl-5 text-small text-st-ink-2`
const CHECK = `h-4 w-4 shrink-0 cursor-pointer accent-accent ${ds.focusRing}`

function BitTag({ title }: { title?: string }) {
  return (
    <i className={BIT_TAG} title={title}>
      비트
    </i>
  )
}

export function Checklist({ picked, onPick }: ChecklistProps) {
  const [query, setQuery] = useState('')
  const [closed, setClosed] = useState<ReadonlySet<BoardTabId>>(() => new Set())
  const chosen = new Set(picked)
  const searching = query.trim() !== ''
  const matched = matchItems(query)
  const tabs = BOARD_TABS.flatMap((tab) => {
    const items = matched.filter((item) => item.tab === tab.id)
    return items.length === 0 ? [] : [{ tab, items }]
  })

  const flip = (tab: BoardTabId) =>
    setClosed((now) => {
      const next = new Set(now)
      if (next.has(tab)) next.delete(tab)
      else next.add(tab)
      return next
    })

  return (
    <>
      <div className={TOP}>
        <label className={SEARCH}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
            <circle cx="7" cy="7" r="4.75" />
            <path d="m10.5 10.5 3.25 3.25" />
          </svg>
          <input type="search" className={SEARCH_INPUT} placeholder="항목 찾기 (예: 재방문)" aria-label="항목 찾기" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <div className="flex items-center justify-between gap-2 text-small text-st-ink-2">
          <span>
            <b className="text-st-15 font-semibold text-accent-strong">{picked.length}</b> / {BOARD_ITEMS.length} 고름
          </span>
          <span className="flex items-center gap-1">
            <button type="button" className={LINK} onClick={() => onPick(ALL, true)}>
              모두
            </button>
            <button type="button" className={LINK} onClick={() => onPick(ALL, false)}>
              모두 빼기
            </button>
          </span>
        </div>
        <p className="flex items-center gap-1.5 text-caption text-st-muted">
          <BitTag /> 비트 PC에서 연 날 저장본에만 있는 항목
        </p>
      </div>
      <div className="min-h-0 overflow-y-auto px-1.5 pt-1.5 pb-3">
        {tabs.length === 0 ? (
          <p className="p-3 text-caption text-st-muted">찾는 항목이 없어요</p>
        ) : (
          tabs.map(({ tab, items }) => {
            const open = searching || !closed.has(tab.id)
            const count = items.filter((item) => chosen.has(item.id)).length
            return (
              <section key={tab.id} aria-label={tab.name}>
                <button type="button" className={TAB_HEAD} aria-expanded={open} onClick={() => flip(tab.id)}>
                  <b className="font-semibold">{tab.name}</b>{' '}
                  <span className={count > 0 ? 'ml-auto text-caption font-semibold text-accent-strong' : 'ml-auto text-caption text-st-muted'}>
                    {count} / {items.length}
                  </span>
                  <Icon name="chev" size={12} className={open ? 'text-st-muted' : '-rotate-90 text-st-muted'} />
                </button>
                {open && groupsOf(tab.id).map((group) => <GroupRows key={group.id} name={group.name} items={items.filter((item) => item.group === group.id)} chosen={chosen} onPick={onPick} />)}
              </section>
            )
          })
        )}
      </div>
    </>
  )
}

/** 묶음 칸(모두 고르기 — 다 골랐으면 체크, 일부면 반쯤 표시) + 항목 칸. 남은 항목이 없으면 그리지 않는다 */
function GroupRows({ name, items, chosen, onPick }: { name: string; items: BoardItem[]; chosen: ReadonlySet<ItemId>; onPick: ChecklistProps['onPick'] }) {
  if (items.length === 0) return null
  const count = items.filter((item) => chosen.has(item.id)).length
  const full = count === items.length
  return (
    <div className="pt-0.5 pb-1.5 pl-2">
      <label className={GROUP_ROW}>
        <input
          type="checkbox"
          className={CHECK}
          aria-label={`${name} 모두 고르기`}
          checked={full}
          ref={(el) => {
            if (el !== null) el.indeterminate = count > 0 && !full
          }}
          onChange={() =>
            onPick(
              items.map((item) => item.id),
              !full,
            )
          }
        />
        <span>{name}</span>
      </label>
      {items.map((item) => {
        const on = chosen.has(item.id)
        return (
          <label key={item.id} className={ITEM_ROW}>
            <input type="checkbox" className={CHECK} aria-label={item.title} checked={on} onChange={() => onPick([item.id], !on)} />
            <span className="min-w-0 flex-1">{item.title}</span>
            {item.bit && <BitTag title={BIT_TITLE} />}
          </label>
        )
      })}
    </div>
  )
}
