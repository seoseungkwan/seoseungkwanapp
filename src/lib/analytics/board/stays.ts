import { createPatientIds } from '@/lib/parsers/bit/patientIds'
import type { DateRange } from '@/types/dates'
import { toPatientDays, type StatsRowsData, type StayRow } from '@/workers/stats/helperData'
import { weekdayOf } from '../dates'
import { codesByDay, dayKey } from './ops'
import { visitKinds } from './patients'

// 환자가 머문 시간 셈(spec new-stay REQ-10903 · design.md '셈', 환자 자료 구역 — Worker 'board' 일, 순수 함수).
// 도우미 v8 답의 내원별 머문 분(stays: 차트번호 · 진료일 · 접수 시각 · 분)을 합계로만 바꾼다. 답에는 숫자와 null만 있다:
// - all = 기간 안 내원 건, noPay = 머문 분을 모르는 건(수납 기록 없음 · 다른 날 수납 · 시각 이상), noView · withSkip = 고른 코드로 뺀 건
// - 종류 넷(전체 · 신환 · 90일초진 · 재진)마다 건수 · 가운데값 · 분 합 · 60분 넘은 건, 요일 일곱 칸(월~일) · 시간 열 칸(9~18시)의 건수 · 가운데값
// 종류는 카드 19와 같은 판정(patients.ts visitKinds)으로 그날 접수 시각 차례 앞에서부터 정한다(코드로 거르기 전, 수납 모르는 내원도 함께 줄 세움).
// 환자·날 열쇠와 그날 처방 코드는 운영 탭 셈(ops.ts dayKey · codesByDay)과 같다

/** 볼 · 뺄 처방 코드(병원 설정). 셈은 앞뒤 빈칸을 없앤 대문자로 맞춰 본다 */
export type StayCodes = { view: string[]; skip: string[] }
/** 요일 · 시간대 칸 하나: 건수와 가운데값(분, 0건이면 null) */
export type StayBar = { n: number; med: number | null }
/** 종류 하나: 건수 · 가운데값(분, 짝수 개면 가운데 둘 평균이라 .5가 될 수 있음, 0건이면 null) · 분 합 · 60분 넘은 건수 */
export type StayType = { n: number; med: number | null; sum: number; over: number }
export type StayTotals = {
  all: number
  noPay: number
  noView: number
  withSkip: number
  types: StayType[] // 4: 전체 · 신환 · 90일초진 · 재진
  days: StayBar[][] // [종류 4][요일 7: 월~일]
  hours: StayBar[][] // [종류 4][시 10: 9~18]
}

export const NO_STAY_CODES: StayCodes = { view: [], skip: [] }
/** 종류 수(전체 · 신환 · 90일초진 · 재진) */
export const STAY_KINDS = 4
export const STAY_FIRST_HOUR = 9
export const STAY_LAST_HOUR = 18
/** 머문 분의 끝(하루 안) */
export const STAY_MAX_MINUTES = 1439
/** 이 분을 넘으면 '1시간 넘게' */
export const STAY_OVER_MINUTES = 60

const WEEK = 7
const HOURS = STAY_LAST_HOUR - STAY_FIRST_HOUR + 1
const plain = (ymd: string) => ymd.replaceAll('-', '')
const dashed = (day: string) => `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`
const cleanCode = (code: string) => code.trim().toUpperCase()

/** 묻기에 실려 온 코드를 셈이 쓰는 모양으로: 글자만, 앞뒤 빈칸 없앤 대문자, 빈 글자 · 같은 코드는 한 번. 모양이 틀리면 빈 목록 */
export function cleanStayCodes(value: unknown): StayCodes {
  const listOf = (list: unknown): string[] =>
    Array.isArray(list) ? [...new Set(list.filter((code): code is string => typeof code === 'string').map(cleanCode))].filter((code) => code !== '') : []
  if (typeof value !== 'object' || value === null) return { view: [], skip: [] }
  const { view, skip } = value as Record<string, unknown>
  return { view: listOf(view), skip: listOf(skip) }
}

/** 줄 세운 가운데(짝수 개면 가운데 둘 평균), 비었으면 null */
function median(values: readonly number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

const barOf = (values: readonly number[]): StayBar => ({ n: values.length, med: median(values) })

/** 환자·날 → 그날 [신환, 90일초진] 건(카드 19 판정). 같은 열쇠 줄은 합친다(patients.ts buildDays와 같이) */
function kindsByDay(rows: StatsRowsData, from: string, to: string): Map<string, [fresh: number, first90: number]> {
  const lines = rows.patientDays.filter(([, day]) => day >= from && day <= to)
  const marks = toPatientDays({ ...rows, patientDays: lines }, createPatientIds())
  const merged = new Map<string, { isNew: boolean; f90: number; receptions: number }>()
  lines.forEach(([chart, day], i) => {
    const line = marks[i]!
    const key = dayKey(chart, day)
    const seen = merged.get(key) ?? { isNew: false, f90: 0, receptions: 0 }
    seen.isNew ||= line.firstVisit
    seen.f90 += line.first90 ?? 0
    seen.receptions += line.receptions
    merged.set(key, seen)
  })
  return new Map([...merged].map(([key, one]) => {
    const [fresh, first90] = visitKinds(one.isNew, one.f90, one.receptions)
    return [key, [fresh, first90]]
  }))
}

/** 그날 줄을 접수 시각 차례(같으면 받은 차례, 시각 모름은 맨 뒤)로 놓은 자리 → 종류(1 신환 · 2 90일초진 · 3 재진) */
function kindAt(place: number, [fresh, first90]: [number, number]): number {
  if (place < fresh) return 1
  if (place < fresh + first90) return 2
  return 3
}

const byTime = (a: StayRow, b: StayRow) => {
  if (a[2] === b[2]) return 0
  if (a[2] === null) return 1
  if (b[2] === null) return -1
  return a[2] < b[2] ? -1 : 1
}

export function stayTotals(rows: StatsRowsData, range: DateRange, codes: StayCodes): StayTotals | null {
  const stays = rows.extra?.stays
  if (stays === undefined) return null
  const from = plain(range.from)
  const to = plain(range.to)
  const { view, skip } = cleanStayCodes(codes)
  const viewSet = new Set(view)
  const skipSet = new Set(skip)

  // 그날 줄을 받은 차례대로 모은다
  const byDay = new Map<string, StayRow[]>()
  for (const row of stays) {
    if (row[1] < from || row[1] > to) continue
    const key = dayKey(row[0], row[1])
    const list = byDay.get(key)
    if (list === undefined) byDay.set(key, [row])
    else list.push(row)
  }
  const kinds = kindsByDay(rows, from, to)
  const dayCodes = new Map([...codesByDay(rows)].map(([key, list]) => [key, list.map(cleanCode)]))

  const types = Array.from({ length: STAY_KINDS }, () => [] as number[])
  const days = Array.from({ length: STAY_KINDS }, () => Array.from({ length: WEEK }, () => [] as number[]))
  const hours = Array.from({ length: STAY_KINDS }, () => Array.from({ length: HOURS }, () => [] as number[]))
  let all = 0
  let noPay = 0
  let noView = 0
  let withSkip = 0
  for (const [key, list] of byDay) {
    const counts = kinds.get(key) ?? [0, 0]
    const codesOfDay = dayCodes.get(key) ?? []
    const hasView = codesOfDay.some((code) => viewSet.has(code))
    const hasSkip = codesOfDay.some((code) => skipSet.has(code))
    ;[...list].sort(byTime).forEach(([, day, time, minutes], place) => {
      all++
      if (minutes === null) {
        noPay++
        return
      }
      if (viewSet.size > 0 && !hasView) {
        noView++
        return
      }
      if (hasSkip) {
        withSkip++
        return
      }
      const w = weekdayOf(dashed(day)) - 1
      const h = time === null ? null : Math.min(STAY_LAST_HOUR, Math.max(STAY_FIRST_HOUR, Number(time.slice(0, 2)))) - STAY_FIRST_HOUR
      for (const kind of [0, kindAt(place, counts)]) {
        types[kind]!.push(minutes)
        days[kind]![w]!.push(minutes)
        if (h !== null) hours[kind]![h]!.push(minutes)
      }
    })
  }
  return {
    all,
    noPay,
    noView,
    withSkip,
    types: types.map((list) => ({
      n: list.length,
      med: median(list),
      sum: list.reduce((sum, minutes) => sum + minutes, 0),
      over: list.filter((minutes) => minutes > STAY_OVER_MINUTES).length,
    })),
    days: days.map((week) => week.map(barOf)),
    hours: hours.map((cells) => cells.map(barOf)),
  }
}
