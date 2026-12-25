import { addDays, addMonths, monthOf, monthRange } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { MonthSections } from '@/types/payload'
import { deepSpan, type DeepDay } from '../days'
import { known, sumDeep } from '../sum'

// 환자 보기의 바탕(spec stats-deep-who REQ-21202, design.md 1절). 순수 함수: 저장된 달 합계 + 하루 숫자 → 끝난 달마다 쓸 수 있는 숫자.
// 숫자를 지어내지 않는다: 접수 합이 하루 숫자와 1건이라도 다르면 그 달을 통째로 비운다

const MONTHS_READ = 25
const MONTHS_SHOWN = 13
/** 이때부터 저장된 원장님 숫자만 지금 셈(접수한 원장님 기준, 2026-12-10 0시 한국)이다. 그 앞에 저장된 것은 수납한 원장님 기준이 섞여 있다 */
const DOCTORS_SINCE = Date.parse('2026-12-10T00:00:00+09:00')

/** 저장된 달 하나. sections = 검사를 넘은 비트 합계(없으면 null) */
export type SavedSections = { month: string; savedAt: string; sections: MonthSections | null }
export type WhoDoctor = { name: string; patients: number; fresh: number; /** 합이 그 달 매출과 다르면 null */ amount: number | null }
export type WhoMonth = {
  month: string
  /** none = 저장된 합계가 없음 · stale = 하루 숫자와 맞지 않거나 덜 끝났을 때 저장됨 → 다시 불러와야 한다 */
  state: 'ok' | 'none' | 'stale'
  /** ok일 때만 */
  sections: MonthSections | null
  visits: number
  /** 매출을 모르는 날이 들면 null */
  revenue: number | null
  /** 두 분 이상이 지금 셈으로 저장된 달만 */
  doctors: readonly WhoDoctor[] | null
  /** 두 분 이상인데 옛 셈으로 저장돼 원장님 숫자를 못 쓰는 달 */
  oldDoctors: boolean
}
export type WhoBook = {
  /** 끝난 달만, 새 달부터 저장된 첫 달까지 */
  months: readonly WhoMonth[]
  /** 덜 끝나서 아직 안 보이는 달 */
  running: string | null
}

const add = (list: readonly number[]) => list.reduce((sum, n) => sum + n, 0)
const isWhole = (month: string, lastDay: string) => monthRange(month).to <= lastDay
/** 어제까지로 다 끝난 마지막 달 */
const lastWhole = (lastDay: string) => addMonths(monthOf(lastDay), isWhole(monthOf(lastDay), lastDay) ? 0 : -1)
/** 달이 끝난 때(한국 시각 다음 달 1일 0시) */
const closedAt = (month: string) => Date.parse(`${addDays(monthRange(month).to, 1)}T00:00:00+09:00`)

/** 읽을 달: 다 끝난 25달(보이는 13달마다 작년 같은 달이 있게) */
export const whoRange = (lastDay: string) => ({ from: addMonths(lastWhole(lastDay), 1 - MONTHS_READ), to: lastWhole(lastDay) })

/** 깊이 보기가 이미 읽은 날 줄(deepSpan)보다 앞이라 더 읽을 날. 없으면 null */
export function earlyDays(lastDay: string): DateRange | null {
  const { from } = monthRange(whoRange(lastDay).from)
  const read = deepSpan(lastDay).from
  return from < read ? { from, to: addDays(read, -1) } : null
}

const isOld = (savedAt: string) => !(Date.parse(savedAt) >= DOCTORS_SINCE)

function doctorsOf({ doctors }: MonthSections, savedAt: string, revenue: number | null): readonly WhoDoctor[] | null {
  if (doctors.length < 2 || isOld(savedAt)) return null
  const sure = revenue !== null && add(doctors.map(({ amount }) => amount)) === revenue
  return doctors.map(({ name, patients, newPatients, amount }) => ({ name, patients, fresh: newPatients, amount: sure ? amount : null }))
}

function monthOfBook(days: readonly DeepDay[], month: string, saved: SavedSections | undefined): WhoMonth {
  const sum = sumDeep(days, monthRange(month), true)
  const visits = sum.visits ?? 0
  const revenue = known(sum, 'revenue') ? sum.revenue : null
  const sections = saved?.sections ?? null
  const blank = { month, sections: null, visits, revenue, doctors: null, oldDoctors: false }
  if (saved === undefined || sections === null) return { ...blank, state: 'none' }
  const closed = !sections.partial && Date.parse(saved.savedAt) >= closedAt(month)
  const same = known(sum, 'visits') && add(sections.hours.weekdays) + sections.hours.unknown === visits
  if (!closed || !same || sections.mix.people === 0) return { ...blank, state: 'stale' }
  return { month, state: 'ok', sections, visits, revenue, doctors: doctorsOf(sections, saved.savedAt, revenue), oldDoctors: sections.doctors.length > 1 && isOld(saved.savedAt) }
}

/** days는 저장된 날 전부(날짜 차례), lastDay = 어제. 저장된 마지막 날이 아니라 어제로 끝난 달을 정한다(덜 저장된 지난달은 '다시 불러올 달') */
export function makeWho(days: readonly DeepDay[], lastDay: string, saved: readonly SavedSections[]): WhoBook {
  const last = lastWhole(lastDay)
  const first = days.length === 0 ? null : monthOf(days[0]!.day)
  const kept = new Map(saved.map((row) => [row.month, row]))
  const months = Array.from({ length: MONTHS_READ }, (_, i) => addMonths(last, -i)).filter((month) => first !== null && month >= first)
  return { months: months.map((month) => monthOfBook(days, month, kept.get(month))), running: last === monthOf(lastDay) ? null : monthOf(lastDay) }
}

/** 보이는 달: 최근 13달 */
export const shownOf = ({ months }: WhoBook): readonly WhoMonth[] => months.slice(0, MONTHS_SHOWN)

export const findMonth = ({ months }: WhoBook, month: string): WhoMonth | null => months.find((one) => one.month === month) ?? null

/** 쓸 수 없는 달에 붙이는 말 */
export const lackName = ({ state }: Pick<WhoMonth, 'state'>): string | null => (state === 'ok' ? null : state === 'none' ? '저장 안 됨' : '다시 불러올 달')
/** 표 복사 글의 달 이름 */
export const monthLabel = (one: Pick<WhoMonth, 'month' | 'state'>) => (one.state === 'ok' ? one.month : `${one.month} (${lackName(one)})`)
