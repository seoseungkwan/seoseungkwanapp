import type { MonthSections } from '@/types/payload'
import { one, rateOf } from '../sum'
import { monthLabel, shownOf, type WhoBook, type WhoDoctor, type WhoMonth } from './book'

// 13달 성적표 하나로 나이대 · 요일 · 시간 · 원장님을 본다(spec stats-deep-who REQ-21205 ~ REQ-21207). 모르는 칸은 0이 아니라 null

export type GridUnit = '명' | '건' | 'avg' | '%' | '원'
/** values는 달 차례(새 달부터) */
export type GridRow = { key: string; name: string; values: readonly (number | null)[] }
export type WhoGrid = { unit: GridUnit; months: readonly WhoMonth[]; rows: readonly GridRow[]; /** 더해서 뜻이 있을 때만 */ all: GridRow | null }

const WEEKDAYS = ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '일요일'] as const
const FIRST_HOUR = 8
const add = (list: readonly number[]) => list.reduce((sum, n) => sum + n, 0)

type Take = (sections: MonthSections) => { parts: readonly number[]; /** 나눌 수. 0이면 모름 */ per: readonly number[]; whole: number; days: number }

function gridOf(book: WhoBook, names: readonly string[], unit: GridUnit, take: Take, valueOf: (part: number, per: number, whole: number) => number | null, allOf: ((whole: number, days: number) => number | null) | null): WhoGrid {
  const months = shownOf(book)
  const picked = months.map(({ sections }) => (sections === null ? null : take(sections)))
  const rows = names.map((name, i): GridRow => ({ key: String(i), name, values: picked.map((one) => (one === null ? null : valueOf(one.parts[i]!, one.per[i]!, one.whole))) }))
  return {
    unit,
    months,
    // 한 번도 없는 줄은 보이지 않는다
    rows: rows.filter((_, i) => picked.some((one) => one !== null && one.parts[i]! > 0)),
    all: allOf === null ? null : { key: 'all', name: '모두', values: picked.map((one) => (one === null ? null : allOf(one.whole, one.days))) },
  }
}

const divide = (part: number, by: number) => (by === 0 ? null : part / by)
const same = (part: number) => part
const share = (part: number, _: number, whole: number) => rateOf(part, whole)

export type AgeMeasure = 'people' | 'share'
export function ageGrid(book: WhoBook, measure: AgeMeasure): WhoGrid {
  const names = shownOf(book).find(({ sections }) => sections !== null)?.sections!.mix.age.map(({ name }) => name) ?? []
  const take: Take = ({ mix }) => ({ parts: mix.age.map(({ people }) => people), per: mix.age.map(() => 1), whole: mix.people, days: 1 })
  return measure === 'people' ? gridOf(book, names, '명', take, same, same) : gridOf(book, names, '%', take, share, null)
}

export type TimeAxis = 'weekday' | 'hour'
export type TimeMeasure = 'day' | 'count' | 'share'
/** 하루 평균: 요일은 그 요일에 문 연 날로, 시간은 문 연 날 모두로 나눈다 */
export function timeGrid(book: WhoBook, axis: TimeAxis, measure: TimeMeasure): WhoGrid {
  const names = axis === 'weekday' ? WEEKDAYS : Array.from({ length: 13 }, (_, i) => `${FIRST_HOUR + i}시대`)
  const take: Take = ({ hours }) => {
    const days = add(hours.openDays)
    const parts = axis === 'weekday' ? hours.weekdays : hours.hours
    return { parts, per: axis === 'weekday' ? hours.openDays : parts.map(() => days), whole: add(parts), days }
  }
  if (measure === 'share') return gridOf(book, names, '%', take, share, null)
  return measure === 'count' ? gridOf(book, names, '건', take, same, same) : gridOf(book, names, 'avg', take, divide, divide)
}

/** 보이는 달들에서 시각을 몰라 요일 · 시간에 못 넣은 접수 */
export const unknownOf = (book: WhoBook) => add(shownOf(book).map(({ sections }) => sections?.hours.unknown ?? 0))

export type DoctorMeasure = 'patients' | 'fresh' | 'won' | 'per'
const DOCTOR_UNIT: Record<DoctorMeasure, GridUnit> = { patients: '명', fresh: '명', won: '원', per: '원' }
function doctorValue({ patients, fresh, amount }: WhoDoctor, measure: DoctorMeasure): number | null {
  if (measure === 'patients') return patients
  if (measure === 'fresh') return fresh
  return measure === 'won' ? amount : amount === null || patients === 0 ? null : Math.floor(amount / patients)
}

/** 두 분 이상 진료한 달이 하나도 없으면 null. 보이는 달 환자를 모두 더해 많은 차례 */
export function doctorGrid(book: WhoBook, measure: DoctorMeasure): WhoGrid | null {
  const months = shownOf(book)
  const seen = new Map<string, number>()
  for (const { doctors } of months) for (const { name, patients } of doctors ?? []) seen.set(name, (seen.get(name) ?? 0) + patients)
  if (seen.size === 0) return null
  const names = [...seen].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([name]) => name)
  const rows = names.map((name): GridRow => ({
    key: name,
    name,
    values: months.map(({ doctors }) => {
      const mine = doctors?.find((doctor) => doctor.name === name)
      return mine === undefined ? null : doctorValue(mine, measure)
    }),
  }))
  // 매출만 더한다: 한 환자가 두 분께 받을 수 있어 환자 · 신환 합은 사람 수가 아니다
  const total = ({ doctors }: WhoMonth) => (doctors === null || doctors.some(({ amount }) => amount === null) ? null : add(doctors.map(({ amount }) => amount!)))
  return { unit: DOCTOR_UNIT[measure], months, rows, all: measure === 'won' ? { key: 'all', name: '모두', values: months.map(total) } : null }
}

/** 아는 달 셋 이상에서 가장 많은 달(같은 값이면 새 달). 모두 같으면 없음 */
export function peakAt({ months }: Pick<WhoGrid, 'months'>, { values }: GridRow): string | null {
  const sure = values.flatMap((value, i) => (value === null ? [] : [{ value, month: months[i]!.month }]))
  const max = Math.max(...sure.map(({ value }) => value))
  return sure.length < 3 || sure.every(({ value }) => value === max) ? null : sure.find(({ value }) => value === max)!.month
}

/** 표 복사 글. what = 첫 칸 이름 */
export function gridTsv({ unit, months, rows, all }: WhoGrid, what: string): string {
  const text = (value: number | null) => (value === null ? '' : unit === 'avg' ? one(value) : unit === '%' ? `${one(value)}%` : String(value))
  return [[what, ...months.map(monthLabel)], ...[...rows, ...(all === null ? [] : [all])].map(({ name, values }) => [name, ...values.map(text)])].map((line) => line.join('\t')).join('\n')
}
