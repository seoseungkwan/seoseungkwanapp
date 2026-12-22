import type { BoardSources } from '@/components/stats/board/collect'
import { cardModel, NOT_READY } from '@/components/stats/board/models'
import { uisCover } from '@/components/stats/board/models/uisCaps'
import { itemById, uisHow } from '@/components/stats/board/registry'
import { spanOf } from '@/components/stats/board/sources'
import { codeKey } from '@/components/stats/view'
import { addDays, addMonths, eachDay, monthOf, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { HOLIDAYS } from '@/lib/analytics/holidays'
import { revenueDayValues } from '@/lib/revenue/summary'
import type { DateRange } from '@/types/dates'
import type { BoardCtx, BoardItem, BoardTabId, CardModel, ItemId } from '@/types/statsBoard'
import { CARD_SPECS } from './cells'
import { countedValues, endsOf, median, toneOf } from './math'
import { isLate, isMonthsLate, isOldMonth, noteWords, type AnySpan, type Span } from './period'
import { WHY_LONG, whyOf } from './reasons'
import { lateTitle, untilChip, untilTitle } from './texts'
import type { CardSpec, Cell, CellInput, CompareHospital, HospitalHead, HospitalState, RxPickRow, TableCell, TableRow, Why } from './types'

// 탭 하나의 표 줄 · 의원 머리 칸(spec compare-all design.md §8 · §9 · §10). 순수 함수이고 새 셈을 만들지 않는다:
// 카드 모델(통계 탭) → 칸 값(cells) → 까닭(reasons) → 가운데값 · 높음/낮음(math)을 차례로 부르기만 한다.
// MediAi 통계 묻기(spec mediai-stats)도 noneOf · lateEnd · dayEnd · modelOf로 같은 판정과 같은 모델을 쓴다.
// 저장본을 올린 의사랑 의원은 통계 탭과 같은 덮개 표(uisCover)로 못 세는 카드를 가린다(specs/uis-helper AC-18119.6)

type Place = { hospital: CompareHospital; state: HospitalState }
type Ready = Extract<HospitalState, { kind: 'ready' }>
export type When = { span: AnySpan; today: string }

/** 비교는 늘 모든 원장님 · 모든 처방 · 앞 기간과 */
const CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const ITEMS = CARD_SPECS.flatMap((spec) => {
  const item = itemById(spec.id)
  return item === undefined ? [] : [{ spec, item }]
})

/** 처방 골라 보기(c43)의 줄: 그 의원이 골라 둔 처방. 처방으로 거르면(MediAi) 그 코드, 묶음이면 묶음에 든 코드 */
function picksOf(item: BoardItem, { data, picks }: Ready, { rx }: BoardCtx): readonly RxPickRow[] {
  if (item.id !== 'c43' || rx.kind === 'all') return picks
  const codes = rx.kind === 'code' ? [rx.code] : (data.clinic.groups.find((group) => group.key === rx.key)?.codes ?? [])
  return [...new Set(codes.map(codeKey))].map((code) => ({ code, name: data.slices.rx.names[`code:${code}`] ?? picks.find((one) => codeKey(one.code) === code)?.name ?? code }))
}

const inputOf = (item: BoardItem, state: Ready, ctx = CTX): CellInput => ({ item, data: state.data, model: cardModel(item, state.data, ctx), src: state.src, picks: picksOf(item, state, ctx) })

// ── 그 카드가 쓰는 줄이 있나 ─────────────────────────────────

/** 매출 날 줄로 세는 카드 */
const BY_SALES: ReadonlySet<ItemId> = new Set<ItemId>(['c1', 'c5', 'c15', 'c2', 'c3', 'c4', 'c8', 'c10', 'c11', 'c17', 'c16'])
const ALERT_DAYS = 35 // c72: 이번 주와 앞 4주
const YEAR_MONTHS = 12
const GOAL_DAYS = 56 // 목표 카드가 읽는 하루 매출 창

/** 목표를 보는 달의 매출 줄(c85). 빈 목록이면 모델이 0%를 내므로 여기서 막는다. 달 첫날은 끝난 날이 아직 없어 앞 8주로 본다 */
function hasGoalSales({ goals, revenue }: BoardSources): boolean {
  if (goals === null) return true // 목표를 읽지 못했다는 모델 글을 쓴다
  const first = monthRange(monthOf(goals.today)).from
  const from = goals.today === first ? addDays(first, -GOAL_DAYS) : first
  const sales = [...(Array.isArray(goals.revenue) ? goals.revenue : []), ...revenueDayValues(revenue?.days ?? [])]
  return sales.some(({ day }) => day >= from && day <= goals.today)
}

/**
 * 그 카드가 세는 날 줄이 하나라도 있나(없으면 0이 아니라 '저장 안 됨'). 저장본으로 세는 카드와 오늘 기준 카드는 whyOf가 보지 않는다.
 * 예약 · 수납일지 카드는 날 줄이라도 있으면 참이다 — 그래야 '예약 없음' · '수납일지 없음'이 나온다
 */
function hasDays(id: ItemId, { src, data }: Ready): boolean {
  const { range, today, key } = src.period
  const inside = (day: string, { from, to }: DateRange) => day >= from && day <= to
  const days = (span: DateRange) => (src.days ?? []).some((row) => inside(row.day, span))
  const sales = () => revenueDayValues(src.revenue?.days ?? []).some(({ day }) => inside(day, range))
  const year: DateRange = { from: monthRange(addMonths(monthOf(today), 1 - YEAR_MONTHS)).from, to: today }
  if (BY_SALES.has(id)) return sales()
  switch (id) {
    case 'c85':
      return hasGoalSales(src)
    case 'c89': {
      // 올해 매출은 고른 기간 밖이라 모으기가 낸 합으로 본다
      const { ytd } = data.slices.summary
      return ytd.kind === 'ok' && ytd.now !== 0
    }
    case 'c9':
      return sales() || (src.revenue?.monthCodes.length ?? 0) > 0 // 코드 매출은 고른 기간과 상관없이 열두 달
    case 'c101':
      return days(range) || sales()
    case 'c72':
      return days({ from: addDays(today, -ALERT_DAYS), to: today })
    case 'c88':
    case 'c71':
      return days(year)
    case 'c77':
      return (src.days ?? []).length > 0
    case 'c28':
    case 'c29':
      return days(key === 'q30d' ? spanOf(src.period) : range) // 최근 30일은 온 지 30일이 지난 앞 30일의 신환을 센다
    case 'c23':
      return days(range) || (Array.isArray(src.sunap?.closed) && src.sunap.closed.length > 0)
    case 'c93':
    case 'c94': {
      const span = id === 'c93' ? year : range
      const rows = src.calendar?.rows
      return days(span) || (Array.isArray(rows) && rows.some((row) => inside(row.day, span)))
    }
    default:
      return days(range)
  }
}

/** 저장본을 올린 의사랑 의원이 못 세는 카드의 까닭. 긴 글은 통계 탭 카드의 글이다. 셀 수 있거나 비트 의원이면 null */
function coverOf(id: ItemId, { data }: Ready): { why: Why; long: string } | null {
  const caps = data.notes.uisCaps ?? null
  const note = caps === null ? null : uisCover(id, caps)
  return note === null ? null : { why: '의사랑', long: [note.title, note.text].filter((one) => one !== '').join('. ') }
}

/** 카드 값보다 먼저 이기는 까닭(저장 안 됨 · 의사랑 · 옛 달)의 긴 글. 카드를 봐도 되면 null. 표 칸과 같은 판정이다(whyOf의 앞 셋) */
export function noneOf(id: ItemId, state: Ready, when: When): string | null {
  const found = ITEMS.find(({ spec }) => spec.id === id)
  if (found === undefined) return null
  const cover = coverOf(id, state)
  if (cover !== null) return cover.long
  // 값이 나온 것으로 치면(out) whyOf는 앞 셋만 본다
  return whyOf({ spec: found.spec, saved: state.saved, hasDays: hasDays(id, state), out: { kind: 'text', big: '' }, model: NOT_READY, oldMonth: isOldMonth(when.span, when.today) })?.long ?? null
}

/** 날 줄로 세는 카드가 읽은 날 줄(매출 카드는 매출 줄)이 고른 기간보다 먼저 끝나면 그 끝 날. 남은 날이 일요일 · 공휴일뿐이면 null */
export function dayEnd(spec: CardSpec, { src }: Ready): string | null {
  if (spec.snap || spec.months === true || spec.old === 'today' || spec.id === 'c94') return null // c94는 예약 줄로 센다
  const { from, to } = src.period.range
  const days = BY_SALES.has(spec.id) ? revenueDayValues(src.revenue?.days ?? []) : (src.days ?? [])
  const last = days.reduce((end, { day }) => (day > end && day >= from && day <= to ? day : end), '')
  if (last === '' || last === to) return null
  return eachDay({ from: addDays(last, 1), to }).some((day) => weekdayOf(day) !== 7 && !HOLIDAYS.includes(day)) ? last : null
}

// ── 칸 ───────────────────────────────────────────────────────

const textOf = (spec: CardSpec, value: number) => (spec.fmt ?? String)(value)

/** 그 칸이 쓴 저장본이 늦었으면 그 끝 날(고른 기간 저장본 · 달 조각). 날 숫자로 세는 칸은 늘 null */
export function lateEnd(spec: CardSpec, { savedEnd, monthsEnd }: Ready, { span, today }: When): string | null {
  if (spec.months === true) return isMonthsLate(monthsEnd, today) ? monthsEnd : null
  return spec.snap && isLate(savedEnd, span, today) ? savedEnd : null
}

function cellOf(spec: CardSpec, item: BoardItem, state: HospitalState, when: When): Cell {
  if (state.kind !== 'ready') return { kind: state.kind }
  const input = inputOf(item, state)
  const out = spec.cell(input)
  const why = coverOf(spec.id, state) ?? whyOf({ spec, saved: state.saved, hasDays: hasDays(spec.id, state), out, model: input.model, oldMonth: isOldMonth(when.span, when.today) })
  if (why !== null) return { kind: 'none', ...why }
  if (spec.shape === 'open' || out === null || out.kind === 'why') return { kind: 'open' } // whyOf가 null이면 값이 있거나 펼쳐 보기 줄이다
  const end = lateEnd(spec, state, when)
  const common = { small: out.small ?? null, title: end === null ? (out.title ?? null) : lateTitle(out.title ?? null, end), late: end !== null }
  return out.kind === 'num' ? { kind: 'num', value: out.value, text: textOf(spec, out.value), ...common } : { kind: 'text', big: out.big, ...common }
}

// ── 줄 ───────────────────────────────────────────────────────

/** 줄의 [?] 글이 비트 글과 다를 때만: 읽은 의원이 모두 의사랑 글이면 그 글, 섞였으면 비트 글 뒤에 의사랑 셈 방법을 붙인다 */
function howOfRow(item: BoardItem, list: readonly Place[]): string | undefined {
  const hows = list.flatMap(({ state }) => (state.kind === 'ready' ? [uisHow(item, state.data.notes.uisCaps)] : []))
  const uis = hows.find((one) => one !== null)
  if (uis === undefined || uis === null) return undefined
  return hows.includes(null) ? `${item.how} 의사랑 의원은 이렇게 세요: ${uis.part}` : uis.whole
}

/** 그 탭의 줄(통계 탭 차례, 끝 묶음은 맨 뒤). 칸은 list 차례다. 건너뛰는 줄(c92)은 의원 칸 없이 안내 글 한 줄이라 칸을 만들지 않는다 */
export function buildRows(a: { tab: BoardTabId; list: readonly Place[]; span: Span; today: string }): TableRow[] {
  const words = noteWords(a.span, a.today)
  const ofTab = ITEMS.filter(({ item }) => item.tab === a.tab)
  return [...ofTab.filter(({ spec }) => spec.tail !== true), ...ofTab.filter(({ spec }) => spec.tail === true)].map(({ spec, item }) => {
    const cells = spec.shape === 'skip' ? [] : a.list.map(({ state }) => cellOf(spec, item, state, a))
    const compared = spec.shape === 'num' && spec.tail !== true // 글 · 펼쳐 보기 · 끝 묶음은 견주지 않는다
    const mid = compared ? median(countedValues(cells)) : null
    const ends = compared ? endsOf(cells) : []
    const how = howOfRow(item, a.list)
    return {
      spec,
      item,
      note: spec.note(words),
      ...(how === undefined ? {} : { how }),
      mid: mid === null ? null : textOf(spec, mid),
      cells: cells.map((cell, i): TableCell => {
        const end = ends[i] ?? null
        return { hospitalId: a.list[i]!.hospital.id, cell, end, tone: end === null ? 'flat' : toneOf(end, spec.dir) }
      }),
    }
  })
}

/** 표에 –로 보이는 칸의 까닭을 한 번씩, 까닭 차례대로. 펼쳐 보기 줄은 표에 빈칸이 안 보여(펼치면 그 안에 적힘) 넣지 않는다 */
export function whysOf(rows: readonly TableRow[]): Why[] {
  const found = new Set(rows.filter((row) => row.spec.shape !== 'open').flatMap((row) => row.cells.flatMap(({ cell }) => (cell.kind === 'none' ? [cell.why] : []))))
  return (Object.keys(WHY_LONG) as Why[]).filter((why) => found.has(why))
}

/**
 * 의원 하나의 카드 모델. 표 칸이 바꾼 모델로 센 카드(view)는 그 모델을 준다.
 * 거르기(ctx)는 MediAi 통계 묻기만 준다. 원장님이 한 분일 때의 view는 전체로 다시 센 것이라 거르면 쓰지 않는다(c43만 고른 처방을 따른다)
 */
export function modelOf(id: ItemId, state: Ready, ctx = CTX): CardModel {
  const found = ITEMS.find(({ spec }) => spec.id === id)
  if (found === undefined) return NOT_READY
  const input = inputOf(found.item, state, ctx)
  const whole = ctx.doc === null && ctx.rx.kind === 'all'
  return (whole || id === 'c43' ? found.spec.view?.(input) : undefined) ?? input.model
}

/** 펼친 줄(OpenRow)에 줄 의원마다의 카드 모델 */
export function openModels(a: { id: ItemId; list: readonly Place[] }): Record<string, CardModel> {
  if (!ITEMS.some(({ spec }) => spec.id === a.id)) return {}
  return Object.fromEntries(a.list.flatMap(({ hospital, state }) => (state.kind === 'ready' ? [[hospital.id, modelOf(a.id, state)]] : [])))
}

// ── 의원 머리 칸 ─────────────────────────────────────────────

/** 상태 칩 하나(위가 먼저). cells = 지금 탭의 그 의원 칸 */
function chipOf({ hospital, state }: Place, cells: readonly Cell[]): HospitalHead['chip'] {
  if (hospital.own) return '내 의원'
  if (state.kind === 'wait') return null
  if (state.kind === 'failed') return '못 읽음'
  if (state.saved === 'none') return '저장 안 됨'
  if (state.src.clinic.emr === 'uisarang') return '의사랑' // 저장본을 올렸어도
  return cells.some((cell) => cell.kind === 'none' && cell.why === '도우미 옛 판') ? '도우미 옛 판' : null
}

/** 날짜 칩의 날: 고른 기간 저장본이 늦으면 그 끝 날, 아니고 지금 탭에 흐린 달 조각 칸이 있으면 달 조각의 끝 날 */
function untilOf(state: HospitalState, fadedMonths: boolean, { span, today }: When): string | null {
  if (state.kind !== 'ready') return null
  if (isLate(state.savedEnd, span, today)) return state.savedEnd
  return fadedMonths ? state.monthsEnd : null
}

/** 의원 머리 칸(list 차례). rows = 지금 탭의 줄 */
export function headsOf(a: { rows: readonly TableRow[]; list: readonly Place[]; span: Span; today: string }): HospitalHead[] {
  return a.list.map((place) => {
    const { hospital, state } = place
    const mine = a.rows.flatMap((row) => row.cells.filter((one) => one.hospitalId === hospital.id).map(({ cell }) => ({ cell, months: row.spec.months === true })))
    const fadedMonths = mine.some(({ cell, months }) => months && (cell.kind === 'num' || cell.kind === 'text') && cell.late)
    const until = untilOf(state, fadedMonths, a)
    return {
      hospitalId: hospital.id,
      chip: chipOf(place, mine.map((one) => one.cell)),
      until: until === null ? null : untilChip(until),
      title: state.kind === 'ready' && state.savedEnd !== null ? untilTitle(state.savedEnd) : null,
    }
  })
}
