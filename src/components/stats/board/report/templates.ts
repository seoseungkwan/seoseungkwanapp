import { BOARD_ITEMS, BOARD_TABS, BOARD_TEMPLATES, groupsOf, itemById } from '@/components/stats/board/registry'
import { addMonths, isMonth, monthOf, weekdayOf } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { BoardCtx, BoardGroup, BoardItem, BoardTabId, BoardTemplate, ItemId, SavedTemplate, TemplateId } from '@/types/statsBoard'

// 보고 탭 상태(spec stats-board REQ-10021 · REQ-10028, design.md §8 · §13): 틀 · 고른 항목 · 보고 기간. 순수 함수만 둔다(화면 · 받는 HTML이 같이 쓸 수 있게
// 저장소 · 네트워크 import 없음). 고른 항목은 늘 통계 탭 차례(항목 목록 차례)로 두고, 바뀜은 차례가 아니라 무엇을 골랐는지로 본다.
// 저장된 틀(stats_report_templates)이 있으면 그 틀의 기본 항목 대신 쓴다(AC-10021.4). 보고 기간은 [이번 달 | 지난달 | 직접] 또는
// '다른 달' 고르기의 한 달(per = 'month', 지난달 앞 10달 가운데 저장본 board가 있는 달, AC-10028.1·2)이다

export type ReportPer = 'this' | 'last' | 'custom' | 'month'
export type ReportState = {
  tpl: TemplateId
  items: readonly ItemId[] // 고른 항목(통계 탭 차례)
  per: ReportPer
  custom: DateRange | null // per = 'custom'일 때 고른 기간
  month: string | null // per = 'month'일 때 고른 달 'YYYY-MM'
}
/** 다른 달 고르기 한 칸: 달 'YYYY-MM' · 이름 '{YYYY}년 {M}월' · 저장본 board가 있음 */
export type MonthChoice = { month: string; name: string; saved: boolean }
/** 틀마다 저장된 항목(없는 틀은 기본 항목) */
export type SavedTemplates = Partial<Record<TemplateId, readonly ItemId[]>>
export type PreviewSection = { tab: BoardTabId; tabName: string; group: BoardGroup; rows: BoardItem[][] }

/** 미리 보기 카드 거르기: 처방 전체 · 원장님 전체 · 지난 기간 비교 */
export const PREVIEW_CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }

const ORDER = new Map(BOARD_ITEMS.map((item, index) => [item.id, index]))
const TAB_NAME = new Map(BOARD_TABS.map((tab) => [tab.id, tab.name]))
const WEEKDAYS = ['', '월', '화', '수', '목', '금', '토', '일'] // weekdayOf: 1=월 … 7=일

export function templateOf(id: TemplateId): BoardTemplate {
  const found = BOARD_TEMPLATES.find((tpl) => tpl.id === id)
  if (found === undefined) throw new RangeError(`없는 보고 틀: ${id}`)
  return found
}

/** 항목 목록에 있는 것만, 겹침 없이, 통계 탭 차례로 */
export function sortItems(ids: readonly string[]): ItemId[] {
  return [...new Set(ids)].filter((id) => ORDER.has(id)).sort((a, b) => ORDER.get(a)! - ORDER.get(b)!)
}

export function savedMap(rows: readonly SavedTemplate[]): SavedTemplates {
  const map: SavedTemplates = {}
  for (const row of rows) map[row.tpl] = row.items
  return map
}

/** 그 틀의 항목: 저장된 틀이 있으면 그것, 없으면 기본 항목 */
export function templateItems(tpl: TemplateId, saved: SavedTemplates): ItemId[] {
  return sortItems(saved[tpl] ?? templateOf(tpl).items)
}

/** 틀을 고른 상태: 그 틀 항목 · 그 틀 기본 기간(주간 회의만 이번 달) · 직접 기간 · 고른 달 없음 */
export function chooseTemplate(tpl: TemplateId, saved: SavedTemplates): ReportState {
  return { tpl, items: templateItems(tpl, saved), per: templateOf(tpl).per, custom: null, month: null }
}

const MORE_MONTHS = 10 // 다른 달 고르기: 지난달 앞 10달

/** 다른 달 고르기 목록(AC-10028.1): 지난달 앞 10달, 새 달부터. 저장본 board가 없는 달은 saved = false(고를 수 없음) */
export function moreMonths(today: string, savedMonths: readonly string[]): MonthChoice[] {
  const saved = new Set(savedMonths)
  const thisMonth = monthOf(today)
  return Array.from({ length: MORE_MONTHS }, (_, i) => {
    const month = addMonths(thisMonth, -2 - i)
    return { month, name: `${Number(month.slice(0, 4))}년 ${Number(month.slice(5, 7))}월`, saved: saved.has(month) }
  })
}

/** 다른 달을 고른 상태(AC-10028.2): per = 'month' · 그 달. 틀 · 고른 항목 · 직접 기간은 그대로, 달 모양이 아니면 그대로 */
export function pickMonth(state: ReportState, month: string): ReportState {
  if (!isMonth(month)) return state
  return { ...state, per: 'month', month }
}

/** 처음 상태 = 월말 원장님 보고 */
export function startReport(saved: SavedTemplates): ReportState {
  return chooseTemplate('monthly', saved)
}

/** 여럿을 한꺼번에 넣고(on) 뺀다. 목록에 없는 항목은 넣지 않는다 */
export function pickItems(state: ReportState, ids: readonly ItemId[], on: boolean): ReportState {
  const drop = new Set(ids)
  const items = on ? sortItems([...state.items, ...ids]) : state.items.filter((id) => !drop.has(id))
  return { ...state, items }
}

/** 하나를 넣거나(없으면) 뺀다(있으면) — 통계 탭 '보고에 넣기 / 보고에서 빼기'와 체크 목록 칸 */
export function toggleItem(state: ReportState, id: ItemId): ReportState {
  if (itemById(id) === undefined) return state
  return pickItems(state, [id], !state.items.includes(id))
}

/** 고른 것이 그 틀(저장된 틀 먼저)과 다른가(차례는 보지 않음) */
export function isChanged(state: ReportState, saved: SavedTemplates): boolean {
  const base = new Set(templateItems(state.tpl, saved))
  const now = new Set(state.items)
  return base.size !== now.size || [...now].some((id) => !base.has(id))
}

/** 항목 찾기: 카드 이름이나 탭 이름에 그 글이 든 항목(앞뒤 빈칸 무시, 영문 대소문자 무시). 빈 글이면 모두 */
export function matchItems(query: string): BoardItem[] {
  const q = query.trim().toLowerCase()
  if (q === '') return [...BOARD_ITEMS]
  return BOARD_ITEMS.filter((item) => item.title.toLowerCase().includes(q) || (TAB_NAME.get(item.tab) ?? '').toLowerCase().includes(q))
}

/**
 * 미리 보기 묶음: 고른 것이 있는 묶음만 통계 탭 차례로. 줄은 작은·중간 카드 둘씩, 큰 카드는 한 줄,
 * 짝 없이 남은 카드(큰 카드 앞 · 묶음 끝)도 한 줄(시안 previewHTML)
 */
export function previewSections(items: readonly ItemId[]): PreviewSection[] {
  const picked = new Set(items)
  return BOARD_TABS.flatMap((tab) =>
    groupsOf(tab.id).flatMap((group) => {
      const cards = BOARD_ITEMS.filter((item) => item.group === group.id && picked.has(item.id))
      if (cards.length === 0) return []
      const rows: BoardItem[][] = []
      let pending: BoardItem[] = []
      const flush = () => {
        for (let i = 0; i < pending.length; i += 2) rows.push(pending.slice(i, i + 2))
        pending = []
      }
      for (const card of cards) {
        if (card.size === 'L') {
          flush()
          rows.push([card])
        } else pending.push(card)
      }
      flush()
      return [{ tab: tab.id, tabName: tab.name, group, rows }]
    }),
  )
}

const md = (ymd: string) => `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}`

/** 기간 글 'M/D–M/D' */
export function rangeText(range: DateRange): string {
  return `${md(range.from)}–${md(range.to)}`
}

/** 하루 글 'M/D (요일)' */
export function dayText(ymd: string): string {
  return `${md(ymd)} (${WEEKDAYS[weekdayOf(ymd)]})`
}
