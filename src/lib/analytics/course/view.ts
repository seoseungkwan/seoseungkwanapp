import { monthOf } from '@/lib/analytics/dates'
import type { CourseBody, CourseDx } from '@/types/course'
import type { DateRange } from '@/types/dates'
import { middleOf, MIN_PEOPLE } from './count'
import { courseSpan } from './span'

// 우리 의원 경험: 저장된 합계 → 화면 숫자(spec dx-course REQ-21804 ~ REQ-21806). 셈만 하고 그리지 않는다

const BANDS = [
  { name: '1번', from: 1, to: 1 },
  { name: '2~3번', from: 2, to: 3 },
  { name: '4~6번', from: 4, to: 6 },
  { name: '7~10번', from: 7, to: 10 },
  { name: '11번 이상', from: 11, to: Infinity },
] as const
const FACT_RX = 6
const TABLE_RX = 2
const DROP_ROWS = 6
/** 앞 세 자리 상병 */
export const FAMILY = 3

export type CourseTreat = { id: string; name: string; people: number; days: number }
export type CourseFacts = {
  n: number
  /** 보통 몇 번(가운데 값) */
  usual: number
  /** 4분의 1 ~ 4분의 3 값과 그 사이에 든 분 수 */
  half: { from: number; to: number; people: number }
  /** 보통 몇 주째까지 */
  lastWeek: number
  gap: number | null
  bands: { name: string; people: number }[]
  rx: CourseTreat[]
}

const total = (list: readonly number[]) => list.reduce((sum, n) => sum + n, 0)
const between = (visits: readonly number[], from: number, to: number) => total(visits.slice(from - 1, to))
const treats = ({ rx }: CourseDx, names: Readonly<Record<string, string>>, limit: number): CourseTreat[] =>
  rx.flatMap((one) => (Object.hasOwn(names, one.id) ? [{ ...one, name: names[one.id]! }] : [])).slice(0, limit)

/** 버린 수(반올림 없음) */
export function perHundred(people: number, of: number): string {
  if (people === 0) return '없어요'
  const share = Math.floor((people * 100) / of)
  return share === 0 ? '100명 중 1명이 안 돼요' : `100명 중 ${share}명`
}

export function courseFacts(one: CourseDx, names: Readonly<Record<string, string>>): CourseFacts {
  const at = (share: number) => middleOf(one.visits, share)!
  const [from, to] = [at(0.25), at(0.75)]
  return {
    n: one.n,
    usual: at(0.5),
    half: { from, to, people: between(one.visits, from, to) },
    lastWeek: middleOf(one.weeks, 0.5)!,
    gap: one.gap,
    bands: BANDS.map((band) => ({ name: band.name, people: between(one.visits, band.from, band.to) })),
    rx: treats(one, names, FACT_RX),
  }
}

export type DropRow = { nth: number; came: number; gone: number; most: boolean }
/** 1번째 ~ 6번째: 그만큼 오신 분과 그 뒤 12주 안에 안 오신 분. 20명 이상 온 줄 가운데 비율이 가장 높은 줄에 표시(같으면 모두) */
export function dropRows({ visits }: CourseDx): DropRow[] {
  const rows = visits.slice(0, DROP_ROWS).map((gone, i) => ({ nth: i + 1, came: total(visits.slice(i)), gone }))
  const best = Math.max(0, ...rows.filter(({ came }) => came >= MIN_PEOPLE).map(({ came, gone }) => gone / came))
  return rows.map((row) => ({ ...row, most: best > 0 && row.came >= MIN_PEOPLE && row.gone / row.came === best }))
}

/** 상병 칸과 표에 나오는 상병: 앞 세 자리. 앞 세 자리로는 20명이 안 되면 네 자리 그대로 */
export const topOf = ({ dx }: Pick<CourseBody, 'dx'>, code: string): string => (dx.some((one) => one.code === code.slice(0, FAMILY)) ? code.slice(0, FAMILY) : code)
export const topDx = (body: Pick<CourseBody, 'dx'>): CourseDx[] => body.dx.filter(({ code }) => topOf(body, code) === code)

/** 그 상병이 든 앞 세 자리 상병과 그 아래 네 자리 상병들(많은 차례) */
export const familyOf = ({ dx }: CourseBody, code: string): CourseDx[] =>
  dx.filter((one) => one.code.slice(0, FAMILY) === code.slice(0, FAMILY)).sort((a, b) => a.code.length - b.code.length || b.n - a.n)

export type CourseRow = { code: string; n: number; usual: number; once: number; gap: number | null; lastWeek: number; rx: string[] }
export const courseTable = (body: CourseBody): CourseRow[] =>
  topDx(body).map((one) => {
    const { n, usual, gap, lastWeek } = courseFacts(one, body.names)
    return { code: one.code, n, usual, once: one.visits[0]!, gap, lastWeek, rx: treats(one, body.names, TABLE_RX).map(({ name }) => name) }
  })

/** 비율(%). 소수 첫째 자리까지 버린다 */
export const rateText = (part: number, of: number) => (Math.floor((part * 1000) / of) / 10).toFixed(1)

const HEAD = ['상병', '이름', '새로 오신 분', '보통 몇 번', '한 번만 오신 비율(%)', '두 번째까지(일)', '보통 몇 주째까지', '많이 받은 처방']
/** 엑셀에 붙는 글 */
export const tableCopy = (rows: readonly CourseRow[], nameOf: (code: string) => string): string =>
  [HEAD, ...rows.map((row) => [row.code, nameOf(row.code), row.n, row.usual, rateText(row.once, row.n), row.gap ?? '', row.lastWeek, row.rx.join(' · ')])]
    .map((line) => line.map((cell) => String(cell).replace(/\s+/g, ' ')).join('\t'))
    .join('\n')

/** 저장된 것보다 더 새 달까지 셀 수 있으면 그 끝 달(YYYY-MM) */
export function newerSpan(saved: DateRange, lastDone: string): string | null {
  const { span } = courseSpan(lastDone)
  return span.to > saved.to ? monthOf(span.to) : null
}
