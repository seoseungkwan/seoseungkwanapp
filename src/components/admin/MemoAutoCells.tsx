import { floorPct, num } from '@/lib/precheck/memo/autoText'
import type { MemoAutoListItem } from '@/lib/storage/memoAuto'

// 관리자 · 가입 승인 · 승인 탭의 메모 설정 칸 셋(specs/memo-auto REQ-10714, design.md 11-5, 시안 docs/mockups/memo-auto ?s=admin).
// 글 정하기는 순수 함수(statusCell · pctCell · autoCell · sortRows), 그리기는 MemoAutoTds(칸 셋). 목록은 admin_memo_auto_list 숫자만이다.
// item: 그 의원 목록 줄 · undefined = 목록에 줄이 없음(아직 안 불러옴) · null = 목록을 읽지 못함(세 칸 모두 '—', AC-10714.6).
// 상태 칸은 칩 없이 글(관리자 표 규칙 '줄에 상태 칩 두지 않음'), 30% 이상만 주황 바탕. PC 화면만 그린다(좁으면 표만 옆으로 밀린다)

/** 칸 글: 큰 글 + 작은 글(없으면 빈 글) */
export type MemoCellText = { text: string; sub: string }
/** '이번 달 고친 메모' 칸 글: hi = 30% 이상(주황) */
export type MemoPctText = MemoCellText & { hi: boolean }
/** 이번 달 고친 메모 차례: 높은 차례 · 낮은 차례 */
export type MemoSortDir = 'descending' | 'ascending'

const NONE = '—'
/** 30% 이상이면 주황(시안 notes.md 12 — 설계의 출발값) */
const HIGH = 30

/** 'YYYY-MM-DD' → 'MM/DD' */
const monthDay = (day: string) => `${day.slice(5, 7)}/${day.slice(8, 10)}`
/** 처음 만든 날이 이번 달(한국 오늘의 달)인가 */
function firstThisMonth(item: MemoAutoListItem, today: string): string | null {
  const first = item.lastEval?.first
  return first && first.at.slice(0, 7) === today.slice(0, 7) ? first.at : null
}

/** 메모 설정 상태 칸(AC-10714.1) */
export function statusCell(item: MemoAutoListItem | null | undefined, today: string): MemoCellText {
  if (item === null) return { text: NONE, sub: '' }
  if (item === undefined || item.lastEval === null) return { text: '아직 안 불러옴', sub: '' }
  if (!item.on) return { text: '꺼 둠 · 손으로 맞춤', sub: '' }
  const last = item.lastEval
  if (last.first === null && last.few !== undefined) return { text: '메모 적음 · 처음 질문 기다림', sub: `지난 메모 ${num(last.few)}건` }
  const parts = [item.asksOpen > 0 ? `물음 ${num(item.asksOpen)}개` : '', last.warns.length > 0 ? `경고 ${num(last.warns.length)}개` : ''].filter(Boolean)
  if (parts.length > 0) return { text: '저절로 맞추는 중', sub: parts.join(' · ') }
  const made = firstThisMonth(item, today)
  return { text: '저절로 맞추는 중', sub: made ? `${monthDay(made)} 처음 만듦` : '' }
}

/** 이번 달 고친 메모 %(버림). 숫자가 없으면(목록 없음 · 줄 없음 · 달 숫자 없음 · 진료 0번) null */
export function pctOf(item: MemoAutoListItem | null | undefined): number | null {
  const month = item?.month
  if (!month || month.v <= 0) return null
  return floorPct(month.e, month.v)
}

/** 이번 달 고친 메모 칸(AC-10714.2): '{p}%' + '진료 {v}번 중 {e}번', 30% 이상은 '! {p}%' */
export function pctCell(item: MemoAutoListItem | null | undefined): MemoPctText {
  const pct = pctOf(item)
  if (pct === null || !item?.month) return { text: NONE, sub: '', hi: false }
  const hi = pct >= HIGH
  return { text: `${hi ? '! ' : ''}${pct}%`, sub: `진료 ${num(item.month.v)}번 중 ${num(item.month.e)}번`, hi }
}

/** 저절로 바뀐 것 칸(AC-10714.2): '{autoMonth}개' + '되돌림 {n}' 또는 이번 달 처음 만들었으면 '처음 만듦'. 끔 · 줄 없음은 '—' */
export function autoCell(item: MemoAutoListItem | null | undefined, today: string): MemoCellText {
  if (!item || !item.on) return { text: NONE, sub: '' }
  const sub = item.undoneMonth > 0 ? `되돌림 ${num(item.undoneMonth)}` : firstThisMonth(item, today) ? '처음 만듦' : ''
  return { text: `${num(item.autoMonth)}개`, sub }
}

/**
 * 승인 줄 차례(AC-10714.3): 이번 달 고친 메모 높은(낮은) 차례, 같으면 지금 차례. '—'인 의원은 어느 차례든 맨 아래(그 안은 지금 차례).
 * 목록이 없으면(읽기 실패) 지금 차례 그대로. 받은 배열은 바꾸지 않는다
 */
export function sortRows<T extends { id: string }>(rows: readonly T[], list: ReadonlyMap<string, MemoAutoListItem> | null, dir: MemoSortDir): T[] {
  if (list === null) return [...rows]
  const keyed = rows.map((row, index) => ({ row, index, pct: pctOf(list.get(row.id)) }))
  keyed.sort((a, b) => {
    if (a.pct === null || b.pct === null) return a.pct === b.pct ? a.index - b.index : a.pct === null ? 1 : -1
    if (a.pct !== b.pct) return dir === 'descending' ? b.pct - a.pct : a.pct - b.pct
    return a.index - b.index
  })
  return keyed.map((entry) => entry.row)
}

// 칸 모양(시안 .atable td · .num · td.hi · .s · .v.none): 작은 글은 다음 줄 caption muted, 숫자 칸은 오른쪽 · 고른 폭 숫자
const SUB = 'block text-caption text-muted'
const NUM = 'text-right tabular-nums'

function Lines({ text, sub, hi = false }: { text: string; sub: string; hi?: boolean }) {
  return (
    <>
      <span className={text === NONE ? 'text-muted' : hi ? 'font-semibold text-warning' : undefined}>{text}</span>
      {sub && <span className={SUB}>{sub}</span>}
    </>
  )
}

/** 칸 셋(메모 설정 상태 · 이번 달 고친 메모 · 저절로 바뀐 것). cellClass = 그 표의 몸 칸 클래스 */
export function MemoAutoTds({ item, today, cellClass }: { item: MemoAutoListItem | null | undefined; today: string; cellClass: string }) {
  const status = statusCell(item, today)
  const pct = pctCell(item)
  const auto = autoCell(item, today)
  return (
    <>
      <td className={cellClass}>
        <Lines {...status} />
      </td>
      <td className={`${cellClass} ${NUM}${pct.hi ? ' bg-warning-soft' : ''}`}>
        <Lines {...pct} />
      </td>
      <td className={`${cellClass} ${NUM}`}>
        <Lines {...auto} />
      </td>
    </>
  )
}
