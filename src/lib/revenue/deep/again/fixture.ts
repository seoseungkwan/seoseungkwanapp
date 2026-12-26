import { addDays, weekdayOf } from '@/lib/analytics/dates'
import { AGAIN_WINDOWS, type AgainCounts, type DayPayload } from '@/types/payload'
import type { RevenueDayRow } from '@/types/revenue'
import { RX_NAMES } from '../rx/fixture'

// 재방문 시험 · 화면 사진 자료(specs/stats-deep-again). 모두 지어낸 숫자다: 하루 내원 · 신환(madeYears)에 맞춰 지어낸 사람(번호뿐)이 오고,
// 토요일에 처음 온 분은 덜 다시 오며 2026-06부터는 조금 더 다시 온다. 사람마다 받는 처방이 정해져 있다

/** 하루 한 사람 */
export type Came = { day: string; id: number; fresh: boolean; codes: readonly string[] }

function dice(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648
    return state / 2147483648
  }
}

/** 처방마다: 몇 명에 한 명이 받는가 · 언제부터 · 쉬는 요일 */
const GIVE: readonly { code: string; every: number; from?: string; off?: number }[] = [
  { code: 'MM010', every: 2 },
  { code: 'MT030', every: 5 },
  { code: 'MT060', every: 11 },
  { code: 'ESWT1', every: 6, off: 3 },
  { code: 'LA222', every: 4 },
  { code: 'CARM1', every: 13 },
  { code: 'MM051', every: 9 },
  { code: 'CRYO', every: 16 },
  { code: 'TAPE1', every: 21 },
  { code: 'SONO1', every: 7 },
  { code: 'HA500', every: 33 },
  { code: 'NEWA1', every: 17, from: '2026-09-07' },
]
const hash = (id: number) => (id * 7919 + 104729) % 30030

/** 드물게 오는 분들이 한 바퀴 도는 두 줄(보름쯤마다 · 두 달쯤마다) */
const RINGS = [
  { from: 1_000_000, size: 700 },
  { from: 2_000_000, size: 1_900 },
] as const

export function madeCame(rows: readonly RevenueDayRow[]): Came[] {
  const roll = dice(23)
  const came: Came[] = []
  let next = 1
  let due: { day: string; id: number; left: number; gap: number }[] = []
  const at = [0, 0]
  for (const { date, visits, newPatients } of rows) {
    if (!visits) continue
    const fresh = Array.from({ length: newPatients ?? 0 }, () => next++)
    const waiting = due.filter(({ day }) => day <= date).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.id - b.id))
    const back = waiting.slice(0, visits - fresh.length)
    const kept = new Set(back.map(({ id }) => id))
    due = [...due.filter(({ id }) => !kept.has(id)), ...back.filter(({ left }) => left > 1).map((one) => ({ ...one, left: one.left - 1, day: addDays(date, one.gap) }))]
    for (const id of fresh) {
      const often = (weekdayOf(date) === 6 ? 0.4 : 0.55) + (date >= '2026-06-01' ? 0.06 : 0)
      const luck = roll()
      if (luck < often) due.push({ day: addDays(date, 1 + Math.floor(roll() ** 2 * 26)), id, left: 1 + Math.floor(roll() * 9), gap: 2 + Math.floor(roll() * 7) })
      else if (luck < often + 0.1) due.push({ day: addDays(date, 31 + Math.floor(roll() * 50)), id, left: 1, gap: 7 })
    }
    const filler = new Set<number>()
    while (fresh.length + back.length + filler.size < visits) {
      const ring = roll() < 0.65 ? 0 : 1
      const { from, size } = RINGS[ring]
      filler.add(from + (at[ring]! % size))
      at[ring]!++
    }
    const isFresh = new Set(fresh)
    for (const id of [...fresh, ...back.map((one) => one.id), ...filler]) {
      const got = GIVE.filter(({ code, every, from, off }) => hash(id) % every === 0 && (from === undefined || date >= from) && off !== weekdayOf(date) && (code !== 'SONO1' || isFresh.has(id)) && roll() < 0.85)
      came.push({ day: date, id, fresh: isFresh.has(id), codes: [isFresh.has(id) ? 'AA154' : 'AA157', ...got.map(({ code }) => code)] })
    }
  }
  return came
}

const daysUntil = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000

/** 날마다 저장되는 줄(stats_days). through = 불러온 때 다 끝나 있던 마지막 날: 창이 여기까지 다 지난 숫자만 있고 나머지는 null이다 */
export function madeDayRows(came: readonly Came[], through: string): DayPayload[] {
  const daysOf = new Map<number, string[]>()
  const gotOf = new Map<string, string[]>()
  const byDay = new Map<string, Came[]>()
  for (const one of came) {
    daysOf.set(one.id, [...(daysOf.get(one.id) ?? []), one.day])
    byDay.set(one.day, [...(byDay.get(one.day) ?? []), one])
    for (const code of one.codes) gotOf.set(`${one.id} ${code}`, [...(gotOf.get(`${one.id} ${code}`) ?? []), one.day])
  }
  return [...byDay].map(([day, list]): DayPayload => {
    const ready = AGAIN_WINDOWS.map((win) => addDays(day, win) <= through) as [boolean, boolean, boolean]
    const triple = (counts: readonly number[]) => counts.map((n, k) => (ready[k] ? n : null)) as AgainCounts
    /** 그날 뒤 며칠째에 있는 날들 */
    const later = (days: readonly string[]) => days.map((one) => daysUntil(day, one)).filter((gap) => gap >= 1)
    const fresh = list.filter((one) => one.fresh)
    const gaps = fresh.map(({ id }) => later(daysOf.get(id)!))
    const [within7, within14, within30] = triple(AGAIN_WINDOWS.map((win) => gaps.filter((days) => days.some((gap) => gap <= win)).length))
    const codes = [...new Set(list.flatMap((one) => one.codes))].sort()
    const started = codes.flatMap((code) => {
      const takers = list.filter((one) => one.codes.includes(code)).map(({ id }) => gotOf.get(`${id} ${code}`)!)
      const starters = takers.filter((days) => !days.some((one) => daysUntil(one, day) >= 1 && daysUntil(one, day) <= 30)).map(later)
      if (starters.length === 0) return []
      const more = AGAIN_WINDOWS.map((win) => starters.map((days) => days.filter((gap) => gap <= win).length))
      return [{ code, starts: starters.length, back: triple(more.map((counts) => counts.filter((n) => n > 0).length)), more: triple(more.map((counts) => counts.reduce((a, b) => a + b, 0))) }]
    })
    return {
      schemaVersion: 2,
      quality: 'valid',
      day,
      partial: day > through,
      totals: { patients: list.length, newPatients: fresh.length, returning: list.length - fresh.length, unknown: 0 },
      rx: codes.map((code) => {
        const got = list.filter((one) => one.codes.includes(code))
        const first = got.filter((one) => one.fresh).length
        return { code, name: RX_NAMES.get(code) ?? '', type: '', patients: got.length, newPatients: first, returning: got.length - first }
      }),
      groups: [],
      revisit: { cohort: fresh.length, within7: within7!, within14: within14!, within30: within30!, after30: ready[2] ? gaps.filter((days) => days.length > 0 && !days.some((gap) => gap <= 30)).length : null },
      again: { ready, rx: started },
    }
  })
}
