import { monthRange } from '@/lib/analytics/dates'
import type { FollowUp, RxGroupDef } from '@/types/analysis'
import type { MonthPayload } from '@/types/payload'
import type { RevenueDayCodeRow, RevenueDayRow } from '@/types/revenue'
import { RX_NAMES } from '../rx/fixture'
import { madeSections } from '../who/fixture'

// 치료받은 분 시험 · 화면 사진 자료(specs/stats-deep-people). 모두 지어낸 숫자다: 하루 내원 · 신환 · 처방 건수(madeYears · madeDaily)에 맞춰
// 지어낸 사람(번호뿐)에게 처방을 나눠 준 뒤 달마다 센다. 충격파는 한 번에 2건씩 받는다

/** 하루 한 사람: 그날 신환인가, 받은 처방(대문자)과 건수 */
export type Given = { month: string; day: string; id: number; fresh: boolean; codes: ReadonlyMap<string, number> }

function dice(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648
    return state / 2147483648
  }
}
/** 사람마다 그 처방을 받을 차례. 늘 같은 사람이 앞서므로 여러 번 받는 분이 생긴다 */
const turnOf = (code: string, id: number) => [...`${code}${id * 7919}`].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 7)

export function madeGiven(rows: readonly RevenueDayRow[], codes: readonly RevenueDayCodeRow[]): Given[] {
  const roll = dice(11)
  const lines = new Map<string, RevenueDayCodeRow[]>()
  for (const row of codes) lines.set(row[0], [...(lines.get(row[0]) ?? []), row])
  return [...new Set(rows.map(({ date }) => date.slice(0, 7)))].flatMap((month) => {
    const days = rows.filter((row) => row.date.startsWith(month) && row.visits)
    const all = days.reduce((sum, { visits }) => sum + visits!, 0)
    // 그 달 온 사람 수는 [환자] 보기 자료와 같다
    const { people } = madeSections(rows, month).mix
    const known = new Set<number>()
    let seen = 0
    return days.flatMap(({ date, visits, newPatients }) => {
      const old = seen
      seen += Math.min(people - seen, Math.max(Math.ceil((visits! * people) / all), visits! - seen))
      const today = new Set(Array.from({ length: seen - old }, (_, i) => old + i))
      while (today.size < visits!) {
        let id = Math.floor(old * roll() ** 2)
        while (today.has(id)) id = (id + 1) % seen
        today.add(id)
      }
      const fresh = new Set([...today].filter((id) => !known.has(id)).slice(0, newPatients ?? 0))
      for (const id of fresh) known.add(id)
      const given = new Map([...today].map((id) => [id, new Map<string, number>()]))
      for (const [, code, count] of lines.get(date) ?? []) {
        const each = code === 'ESWT1' ? 2 : 1
        const takers = [...today].sort((a, b) => turnOf(code, a) - turnOf(code, b) || a - b).slice(0, Math.ceil(count / each))
        takers.forEach((id, i) => given.get(id)!.set(code.toUpperCase(), i < takers.length - 1 ? each : count - each * (takers.length - 1)))
      }
      return [...given].map(([id, got]): Given => ({ month, day: date, id, fresh: fresh.has(id), codes: got }))
    })
  })
}

const upper = (codes: readonly string[] = []) => codes.map((code) => code.toUpperCase())

/** 그날 그 묶음을 받았는가 */
function matches({ codes, out, cond }: RxGroupDef, got: ReadonlyMap<string, number>): boolean {
  if (upper(out).some((code) => got.has(code))) return false
  return upper(codes).some((code) => got.has(code) && !(cond ?? []).some((rule) => rule.code.toUpperCase() === code && upper(rule.unless).some((other) => got.has(other))))
}

type Line = { patients: number; newPatients: number; returning: number; followup: FollowUp }

function countLines(list: readonly Given[], keysOf: (one: Given) => readonly string[]): [string, Line][] {
  const lines = new Map<string, Map<number, { days: number; fresh: boolean }>>()
  for (const one of list)
    for (const key of keysOf(one)) {
      const people = lines.get(key) ?? new Map<number, { days: number; fresh: boolean }>()
      const was = people.get(one.id) ?? { days: 0, fresh: false }
      lines.set(key, people.set(one.id, { days: was.days + 1, fresh: was.fresh || one.fresh }))
    }
  return [...lines].map(([key, people]) => {
    const got = [...people.values()]
    const fresh = got.filter((one) => one.fresh).length
    const between = (from: number, to: number) => got.filter(({ days }) => days >= from && days <= to).length
    return [key, { patients: got.length, newPatients: fresh, returning: got.length - fresh, followup: [between(1, 1), between(2, 2), between(3, 5), between(6, 31)] }]
  })
}

/** 달마다 저장되는 줄(stats_months). defs = 불러올 때의 묶음 */
export function madePayloads(rows: readonly RevenueDayRow[], given: readonly Given[], defs: readonly RxGroupDef[]): MonthPayload[] {
  const last = rows.at(-1)!.date
  const months = new Map<string, Given[]>()
  for (const one of given) months.set(one.month, [...(months.get(one.month) ?? []), one])
  return [...months].map(([month, list]): MonthPayload => {
    const fresh = list.filter((one) => one.fresh).length
    return {
      schemaVersion: 2,
      quality: 'valid',
      month,
      partial: monthRange(month).to > last,
      totals: { patients: list.length, newPatients: fresh, returning: list.length - fresh, unknown: 0 },
      rx: countLines(list, ({ codes }) => [...codes.keys()]).map(([code, line]) => ({ code, name: RX_NAMES.get(code) ?? '', type: '', ...line })),
      groups: countLines(list, ({ codes }) => defs.filter((def) => matches(def, codes)).map(({ id }) => id)).map(([id, line]) => ({ id, ...line })),
      revisit: { cohort: 0, within7: 0, within14: 0, within30: 0, after30: 0 },
      regions: [],
    }
  })
}
