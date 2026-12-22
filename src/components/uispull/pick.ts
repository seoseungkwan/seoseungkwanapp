import { addDays, addMonths, compareYmd, eachDay, isYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import { monthDay, spanText } from '@/lib/erp/uisRuns'
import { hasPrivateShape } from '@/lib/payload/validate'
import { boundsOf, rangesOf } from '@/lib/uispull/plan'
import type { DateRange } from '@/types/dates'
import type { UisGapSheet, UisIndexBlob, UisPullEnd } from '@/types/uisPull'

// 불러올 기간 고르기(spec uis-helper AC-18112.2, 승인 시안 askSpan). 날짜만 센다

/** 고를 수 있는 가장 앞 날 */
export const OLDEST_DAY = '2020-01-01'
/** 이보다 많이 새로 받으면 오래 걸린다고 알린다 */
export const LONG_DAYS = 31

export function spanProblem({ from, to }: DateRange, today: string): string | null {
  if (!isYmd(from) || !isYmd(to)) return '날짜를 두 칸 모두 골라 주세요.'
  if (compareYmd(from, OLDEST_DAY) < 0) return '2020년 1월 1일부터 고를 수 있어요.'
  if (compareYmd(to, today) > 0) return `오늘(${monthDay(today)})까지만 고를 수 있어요.`
  if (compareYmd(from, to) > 0) return '끝 날짜가 시작 날짜보다 앞이에요.'
  return null
}

/** 가진 날 뒤로 처음 빠진 날부터 오늘까지. 가진 날이 없으면 null. 오늘은 늘 다시 받으므로 다 있어도 오늘 하루다 */
function missingSpan(index: UisIndexBlob | null, today: string): DateRange | null {
  const done = Object.values(index?.months ?? {}).flatMap((month) => month.done).sort(compareYmd)
  if (done.length === 0) return null
  const has = new Set(done)
  const from = eachDay({ from: done[0]!, to: today }).find((day) => !has.has(day)) ?? today
  return { from, to: today }
}

export type QuickSpan = readonly [name: string, span: DateRange]
/** view = 통계가 지금 보는 기간(대시보드면 null) */
export function quickSpans({ today, view, index }: { today: string; view: DateRange | null; index: UisIndexBlob | null }): QuickSpan[] {
  const month = monthOf(today)
  const missing = missingSpan(index, today)
  return [
    ...(view === null ? [] : [['지금 보는 기간', view] as const]),
    ...(missing === null ? [] : [['빠진 날만', missing] as const]),
    ['이번 달', { from: monthRange(month).from, to: today }],
    ['지난달', monthRange(addMonths(month, -1))],
    ['최근 3달', { from: addDays(today, -90), to: today }],
    ['올해', { from: `${today.slice(0, 4)}-01-01`, to: today }],
  ]
}

/** 창을 열 때의 기간: 통계는 보는 기간(오늘까지), 대시보드는 빠진 날만, 자료가 없으면 최근 30일 */
export function firstSpan({ today, view, index }: { today: string; view: DateRange | null; index: UisIndexBlob | null }): DateRange {
  if (view !== null) return { from: view.from, to: compareYmd(view.to, today) > 0 ? today : view.to }
  return missingSpan(index, today) ?? { from: addDays(today, -29), to: today }
}

const HELD_MAX = 3
/** 이 PC에 불러온 날 '11월 1일 ~ 12월 17일'(떨어져 있으면 최근 셋까지). 없으면 null */
export function heldText(index: UisIndexBlob | null, today: string): string | null {
  const held = rangesOf(Object.values(index?.months ?? {}).flatMap((month) => month.done))
  return held.length === 0 ? null : held.slice(-HELD_MAX).map((range) => spanText(range, today)).join(' · ')
}

const SHEET = { dayppl: '환자 목록', paid: '환자별 수납', paysum: '매출 합계', rxlog: '처방', rxqty: '처방' } as const
/** 못 받은 표의 이름 '12월 3일 환자별 수납'(같은 이름은 한 번) */
export const gapSheetNames = (sheets: readonly UisGapSheet[]): string[] => [...new Set(sheets.map(({ day, kind }) => `${monthDay(day)} ${SHEET[kind]}`))]

/** 못 받은 것의 이름(처방 이름 · 표 이름). 개인정보 모양이면 뺀다 */
export const missesOf = (gaps: UisPullEnd['gaps']): string[] =>
  [...new Set([...gaps.rx.map((rx) => rx.name || rx.code), ...gapSheetNames(gaps.sheets)])].filter((text) => !hasPrivateShape(text))

const CLOCK = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
/** 지금 한국 시각 'HH:MM' */
export const nowHm = (): string => CLOCK.format(new Date())

/** 멈췄을 때 어디까지 채웠나(남은 날 앞날). 처음부터 남았거나 모르면 null */
export function filledTo(span: DateRange, left: DateRange | null): string | null {
  return left === null || compareYmd(left.from, span.from) <= 0 ? null : addDays(left.from, -1)
}

const KST = 9 * 3_600_000

/** 올린 엑셀에 든 날(AC-18111.4): 그 달에 받은 첫날 ~ 끝날. 엑셀을 올린 뒤에 받은 날은 넣지 않는다. 모르면 null */
export function bookSpan({ month, savedAt }: { month: string; savedAt: string }, covered: readonly DateRange[]): DateRange | null {
  const ms = Date.parse(savedAt)
  if (Number.isNaN(ms)) return null
  const { from, to } = monthRange(month)
  const saved = new Date(ms + KST).toISOString().slice(0, 10)
  const last = compareYmd(saved, to) < 0 ? saved : to
  return boundsOf(
    covered.flatMap((range) => {
      const [first, end] = [compareYmd(range.from, from) > 0 ? range.from : from, compareYmd(range.to, last) < 0 ? range.to : last]
      return compareYmd(first, end) > 0 ? [] : [first, end]
    }),
  )
}

/** 서버 숫자가 올라온 때 '오늘 오후 7:12' · '12월 17일 오전 9:05'. 못 읽으면 null */
export function savedWhen(at: string | null, today: string): string | null {
  const ms = at === null ? NaN : Date.parse(at)
  if (Number.isNaN(ms)) return null
  const kst = new Date(ms + KST).toISOString()
  const day = kst.slice(0, 10)
  const hour = Number(kst.slice(11, 13))
  return `${day === today ? '오늘' : monthDay(day)} ${hour < 12 ? '오전' : '오후'} ${hour % 12 || 12}:${kst.slice(14, 16)}`
}
