import { comparePeriod, ytdClosed, type AnySpan } from '@/components/admin/compare/stats/period'
import type { CardSpec } from '@/components/admin/compare/stats/types'
import { josa } from '@/components/stats/board/periods'
import { addDays, addMonths, diffDays, monthOf, monthRange, weekStartOf } from '@/lib/analytics/dates'
import { ringMonths } from '@/lib/snapshot/keys'
import type { DateRange } from '@/types/dates'
import type { BoardItem, ItemId } from '@/types/statsBoard'
import type { Say, StatsAsk, StatsWhen, Than } from './types'

// 적은 날짜 → 통계 기간(spec mediai-stats REQ-13502, design.md 4절). 순수 함수이고 새 날짜 셈 없이 의원 비교의 기간(period.ts)에 맞춘다.
// 그 날짜로 셀 수 없는 통계는 숫자 대신 정해 둔 글이다 — 적은 날짜를 말없이 바꾸거나 없는 작년 값을 0으로 말하지 않는다

type WhenAsk = Pick<StatsAsk, 'days' | 'recent' | 'cmp' | 'than'>

/** 의원 비교 읽기로 통계 탭의 작년 값과 똑같이 나오는 통계(when.test.ts가 통계 탭 길과 견준다). 나머지는 작년 줄을 안 읽거나 모델에 작년 값이 없다 */
export const YOY: ReadonlySet<ItemId> = new Set(['c1', 'c5', 'c15', 'c2', 'c10', 'c11', 'c18', 'c20', 'c19', 'c28', 'c69', 'c89', 'c77'])

const RING = 12

// ── 정해 둔 글(requirements '화면 글자') ─────────────────────

/** 통계 이름 + 은/는: ‘성별’은. 끝 물음표는 떼고 받침을 본다 */
export const topic = (title: string) => `‘${title}’${josa(title.replace(/\?+$/, ''), '은')}`
const say = (text: string): Say => ({ kind: 'say', text })
const YESTERDAY_ONLY = '이 통계는 어제까지 세요. 어제나 그 앞 날짜로 다시 물어봐 주세요.'
const ONE_SPAN = '한 번에 하루나 한 기간만 물어봐 주세요.'
const noYoy = (item: BoardItem) => say(`${topic(item.title)} 작년과 견줄 수 없어요. 그 말을 빼고 다시 물어봐 주세요.`)
const noRange = (item: BoardItem) =>
  say(`${topic(item.title)} 하루나 한 주처럼 고른 날짜로는 셀 수 없어요. 이번 달 · 지난달 · 최근 7일 · 30일 · 90일 · 12달 · 올해나 지난 11달 가운데 한 달로 다시 물어봐 주세요.`)
const monthly = (item: BoardItem, n = RING) => say(`${topic(item.title)} 달마다 세요. 최근 ${n}달 가운데 한 달로 다시 물어봐 주세요.`)
const onlyFor = (item: BoardItem, period: string) => say(`${topic(item.title)} ${period}${josa(period, '으로')}만 세요. 날짜를 빼고 다시 물어봐 주세요.`)

// ── 날짜 ─────────────────────────────────────────────────

const earlier = (a: string, b: string) => (a <= b ? a : b)
const same = (a: DateRange, b: DateRange) => a.from === b.from && a.to === b.to
const monthSpan = (month: string): AnySpan => ({ kind: 'month', month })
const done = (span: AnySpan, months: string[] = [], note: 'none' | 'lastMonth' = 'none'): StatsWhen => ({ span, note, months })
/** 두 달 사이의 달들(두 달도 넣어, 옛 달부터) */
function monthsFrom(first: string, last: string): string[] {
  const list: string[] = []
  for (let month = first; month <= last; month = addMonths(month, 1)) list.push(month)
  return list
}
/** 적은 날짜가 온전한 달(들)이면 그 달들. 이번 달은 오늘이나 어제까지면 온전하다. 하루짜리(2일의 '어제')는 달이 아니다 */
function wholeMonths({ from, to }: DateRange, today: string): string[] | null {
  if (!from.endsWith('-01') || from === to) return null
  return to === monthRange(monthOf(to)).to || to === today || to === addDays(today, -1) ? monthsFrom(monthOf(from), monthOf(to)) : null
}
/** 한 달을 물었으면 그 달('최근 30일'이 마침 한 달과 겹치는 날은 아니다) */
function oneMonth({ days, recent }: WhenAsk, today: string): string | null {
  const months = days === null || recent !== null ? null : wholeMonths(days, today)
  return months?.length === 1 ? months[0]! : null
}

type Quick = 'q7d' | 'q30d' | 'q90d' | 'q12m' | 'ytd'
const QUICKS: readonly Quick[] = ['q7d', 'q30d', 'q90d', 'q12m', 'ytd']
const RECENT: Readonly<Record<string, Quick>> = { '7day': 'q7d', '1week': 'q7d', '30day': 'q30d', '1month': 'q30d', '90day': 'q90d', '3month': 'q90d', '12month': 'q12m', '1year': 'q12m' }

/** 적은 날짜 → 기간(오늘 하루뿐인 것은 부르기 전에 막는다). 통계 탭에 있는 기간이면 그 기간, 아니면 적은 날짜 그대로(끝은 어제까지) */
function spanFor(days: DateRange, ask: WhenAsk, today: string): AnySpan {
  const quick = ask.recent === null ? undefined : RECENT[`${ask.recent.n}${ask.recent.unit}`]
  if (quick !== undefined) return { kind: quick }
  const month = oneMonth(ask, today)
  if (month !== null && ringMonths(today).includes(month)) return monthSpan(month)
  // '올해'는 오늘까지다. 1월이면 위에서 이번 달이 된다
  if (days.from === `${today.slice(0, 4)}-01-01` && days.to === today) return { kind: 'ytd' }
  const range = { from: days.from, to: earlier(days.to, addDays(today, -1)) }
  const found = QUICKS.find((kind) => !(kind === 'ytd' && ytdClosed(today)) && same(comparePeriod({ kind }, today).range, range))
  return found === undefined ? { kind: 'range', ...range } : { kind: found }
}

// ── 견주는 말 ─────────────────────────────────────────────

/** 견주라고 한 것이 이 기간의 바로 앞 기간(작년이면 작년 같은 때)인가 */
function fits(than: Than, cmp: 'prev' | 'yoy', span: AnySpan, today: string): boolean {
  const { range, prev, yoy, partial } = comparePeriod(span, today)
  if (than === 'before') return true
  if (than === 'day') return range.from === range.to
  if (than === 'week') return diffDays(range.from, range.to) === 6
  if (than === 'month') return span.kind === 'month' || (span.kind === 'range' && wholeMonths(range, today)?.length === 1)
  const side = cmp === 'yoy' ? yoy : prev
  if (side === null || side.from !== than.from) return false
  // 아직 다 지나지 않은 달 · 해는 앞 달 · 작년의 같은 날까지와 견준다 — '지난달보다'가 가리킨 달은 더 길다
  return side.to === than.to || ((partial || span.kind === 'ytd') && side.to < than.to)
}

// ── 기간이 정해진 통계 ──────────────────────────────────────

type Rows = { n: number; months: (now: string) => string[] }
/** 달마다 한 줄인 표: 글에 적을 달 수와, 이번 달(now)에 그 표에 있는 달들 */
const YEAR_ROWS: Rows = { n: RING, months: (now) => monthsFrom(addMonths(now, -11), now) }
const ROWS: Readonly<Record<ItemId, Rows>> = {
  c88: YEAR_ROWS,
  c35: YEAR_ROWS,
  c36: YEAR_ROWS,
  c46: YEAR_ROWS,
  c93: YEAR_ROWS,
  c9: { n: RING, months: (now) => monthsFrom(addMonths(now, -12), addMonths(now, -1)) }, // 지난달까지 열두 달의 코드 매출
  c27: { n: 6, months: (now) => monthsFrom(addMonths(now, -5), now) },
  c32: { n: RING, months: (now) => monthsFrom(addMonths(now, -11), addMonths(now, -1)) }, // 이번 달 신환은 아직 세지 않는다
  c77: { n: RING, months: (now) => monthsFrom(`${Number(now.slice(0, 4)) - 1}-01`, addMonths(now, -1)) }, // 해가 칸이다. 날 숫자는 작년 1월부터 있다
}

/** 달로 나뉘지 않는 통계: 읽는 기간, 글에 적을 이름, 적어도 되는 날짜 */
type Whole = { span: (last: string) => AnySpan; name: string; ok: (ask: WhenAsk, today: string) => boolean }
const WEEK: Whole = {
  span: () => ({ kind: 'q7d' }),
  name: '이번 주',
  // 화요일의 '어제'도 월요일 ~ 어제라 하루짜리는 아니다
  ok: ({ days }, today) => days !== null && days.from === weekStartOf(today) && days.from < days.to && days.to >= addDays(today, -1),
}
const recentMonths = ({ recent }: WhenAsk) => (recent === null ? null : recent.unit === 'month' ? recent.n : recent.unit === 'year' ? recent.n * 12 : null)
const YEAR_LONG: Whole = { span: monthSpan, name: '최근 12달', ok: (ask) => recentMonths(ask) === 12 }
const WHOLE: Readonly<Record<ItemId, Whole>> = {
  c72: WEEK,
  c91: WEEK,
  c54: { span: () => ({ kind: 'q7d' }), name: '최근 5주', ok: ({ recent }) => recent?.unit === 'week' && recent.n === 5 },
  c33: { span: monthSpan, name: '지난달', ok: (ask, today) => oneMonth(ask, today) === addMonths(monthOf(today), -1) },
  c71: YEAR_LONG,
  c84: YEAR_LONG,
}

/** 달마다 적힌 표: 적은 달의 줄. 견주는 말이 있으면 두 달의 줄을 함께 보인다 */
function rowsWhen(ask: WhenAsk, item: BoardItem, rows: Rows, today: string): StatsWhen {
  const now = monthOf(today)
  const span = monthSpan(addMonths(now, -1))
  const table = rows.months(now)
  if (ask.than !== null) {
    // 날짜 없이 '전월 대비'면 카드의 큰 숫자가 지난달과 그 앞 달을 견준다
    if (ask.days === null && (ask.than === 'month' || ask.than === 'before')) return done(span)
    if (ask.days === null && today.endsWith('-01')) return say(YESTERDAY_ONLY)
    const month = ask.days === null ? now : oneMonth(ask, today)
    const against = month === null ? null : addMonths(month, ask.cmp === 'yoy' ? -12 : -1)
    const fit = against !== null && (ask.than === 'month' || ask.than === 'before' || (typeof ask.than === 'object' && same(ask.than, monthRange(against))))
    if (month === null || against === null || !fit || !table.includes(month) || !table.includes(against)) return say(ONE_SPAN)
    return done(span, ask.cmp === 'yoy' ? [month] : [against, month])
  }
  if (ask.days === null) return done(span)
  if (ask.recent !== null) {
    const n = recentMonths(ask)
    if (n === null || n === 1 || n > Math.max(rows.n, table.length)) return monthly(item, rows.n)
    return done(span, n >= table.length ? [] : table.slice(-n))
  }
  const asked = wholeMonths(ask.days, today)
  // 이번 달이 아직 없는 표라도 '올해'처럼 여러 달을 물었으면 나머지 달은 답한다
  const picked = (asked ?? []).filter((month) => table.includes(month))
  if (asked === null || picked.length === 0 || asked.some((month) => month !== now && !table.includes(month))) return monthly(item, rows.n)
  return done(span, picked.length === table.length ? [] : picked)
}

function fixedWhen(ask: WhenAsk, item: BoardItem, spec: CardSpec, today: string): StatsWhen {
  const rows = ROWS[item.id]
  if (rows !== undefined) return rowsWhen(ask, item, rows, today)
  if (ask.than !== null) return say(ONE_SPAN)
  const now = monthOf(today)
  const last = addMonths(now, -1)
  const month = oneMonth(ask, today)
  const inRing = month !== null && ringMonths(today).includes(month)

  const whole = WHOLE[item.id]
  if (whole !== undefined) return ask.days === null || whole.ok(ask, today) ? done(whole.span(last)) : onlyFor(item, whole.name)

  switch (item.period) {
    case 'goalMonth': // c85 · c60: 적은 달, 없으면 이번 달(1일이면 셀 날이 없어 지난달)
      if (ask.days === null) return done(monthSpan(today.endsWith('-01') ? last : now))
      return month !== null && (inRing || (!spec.snap && spec.old !== 'no')) ? done(monthSpan(month)) : monthly(item)
    case 'year': {
      // c89: 1월부터 더해 가는 표. 달을 고르면 작년과 견준 값이 없다
      if (ask.days === null) return done(monthSpan(last))
      const year = addDays(today, -1).slice(0, 4)
      const asked = ask.recent === null ? wholeMonths(ask.days, today) : null
      if (asked === null || asked.some((one) => !one.startsWith(year))) return onlyFor(item, '올해')
      const all = asked[0] === `${year}-01` && asked.at(-1) === monthOf(addDays(today, -1))
      return all ? done(monthSpan(last)) : ask.cmp === 'yoy' ? onlyFor(item, '올해') : done(monthSpan(last), asked)
    }
    default: // c52 · c53a: 원장님이 줄, 달이 칸. 고른 달로 읽고 그 달 칸만 보인다
      if (ask.days === null || recentMonths(ask) === 6) return done(monthSpan(last))
      return month !== null && inRing ? done(monthSpan(month), [month]) : monthly(item)
  }
}

// ── 하나의 문 ─────────────────────────────────────────────

/** 저장본 없이 이 날짜로 셀 수 있나. 종류별 예약(c94)은 저장본이 없어도 이번 달까지 열두 달의 예약 줄을 읽는다 */
function countable(span: AnySpan, item: BoardItem, spec: CardSpec, today: string): boolean {
  if (span.kind !== 'range') return true
  if (item.id === 'c94') return span.from >= monthRange(addMonths(monthOf(today), -11)).from
  return !spec.snap && spec.old !== 'no'
}

/** 적은 날짜 · 견주는 말 → 그 통계의 기간, 또는 셀 수 없다는 글 */
export function whenOf(ask: WhenAsk, item: BoardItem, spec: CardSpec, today: string): StatsWhen {
  if (ask.cmp === 'yoy' && !YOY.has(item.id)) return noYoy(item)
  if (ask.days !== null && ask.days.from >= today) return say(YESTERDAY_ONLY)
  if (item.period !== 'view') return fixedWhen(ask, item, spec, today)

  const now = monthOf(today)
  const last = monthSpan(addMonths(now, -1))
  let span: AnySpan
  let note: 'none' | 'lastMonth' = 'none'
  if (ask.days !== null) span = spanFor(ask.days, ask, today)
  else if (ask.cmp === 'yoy' && !ytdClosed(today)) span = { kind: 'ytd' }
  else if (ask.cmp === 'prev' && ask.than !== null) {
    if (today.endsWith('-01')) return say(YESTERDAY_ONLY)
    span = monthSpan(now)
  } else {
    span = last
    note = 'lastMonth'
  }
  // 통계 탭의 최근 7일 · 30일 · 90일 · 12달에는 매출의 작년 값이 없다 → 같은 날을 직접 고른 기간으로 센다
  if (ask.cmp === 'yoy' && span.kind !== 'month' && span.kind !== 'ytd' && span.kind !== 'range') {
    const { from, to } = comparePeriod(span, today).range
    span = { kind: 'range', from, to }
  }
  if (!countable(span, item, spec, today)) return noRange(item)
  if (ask.cmp === 'yoy' && comparePeriod(span, today).yoy === null) return noYoy(item)
  if (ask.than !== null && !fits(ask.than, ask.cmp, span, today)) return say(ONE_SPAN)
  return done(span, [], note)
}
