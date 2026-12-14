import { addDays } from '@/lib/analytics/dates'
import type { DemoWorld } from '../../types'
import { visitsIn } from '../../world'

// claim.month의 상병 추세(helper DxTrendRead.cs): 지난 1년 내원에서 처방과 상병이 함께 나온 수 · 배수와 '이 처방에는 이 상병' 제안.
// 세계가 같으면 값도 같으므로 한 번만 센다

const DAYS = 364
const PER_CODE = 40
const PAIR_MIN = 2
const SUGGEST = { visits: 30, target: 950, accept: 900, groups: 4, lift: 150 }

type Pair = { c: string; nm: string; m: number; s: number; x: number; l: number }
type Group = { c: string; nm: string; k: number; x: number }
export type Trend = {
  visits: number
  invalidRows: number
  truncated: number
  codes: { c: string; n: number; d: Pair[] }[]
  suggestions: { c: string; n: number; k: number; miss: number; g: Group[] }[]
}

const bump = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1)
/** 많은 것부터, 같으면 글자 차례 */
const most = (a: [string, number], b: [string, number]) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)

function make(w: DemoWorld): Trend {
  const visits = visitsIn(w, addDays(w.today, -DAYS), w.today)
  const totals = new Map<string, number>()
  const pairs = new Map<string, Map<string, Pair>>()
  const dxVisits = new Map<string, number>()
  /** 처방 → 그 내원들의 상병 묶음(앞 세 자리) */
  const groupsOf = new Map<string, ReadonlySet<string>[]>()
  const everywhere = new Map<string, number>()
  const names = new Map<string, Map<string, number>>()

  for (const visit of visits) {
    const codes = new Set(visit.orders.map((order) => order.code))
    const groups = new Set(visit.dx.map((dx) => dx.code.slice(0, 3)))
    for (const dx of visit.dx) {
      bump(dxVisits, dx.code)
      const group = dx.code.slice(0, 3)
      const named = names.get(group) ?? new Map<string, number>()
      names.set(group, named)
      bump(named, dx.name)
    }
    for (const group of groups) bump(everywhere, group)
    for (const code of codes) {
      bump(totals, code)
      const list = groupsOf.get(code)
      if (list) list.push(groups)
      else groupsOf.set(code, [groups])
      const found = pairs.get(code) ?? new Map<string, Pair>()
      pairs.set(code, found)
      for (const dx of visit.dx) {
        const pair = found.get(dx.code) ?? { c: dx.code, nm: dx.name, m: 0, s: 0, x: 0, l: 0 }
        found.set(dx.code, pair)
        pair[dx.main ? 'm' : 's']++
      }
    }
  }

  const suggest = (code: string): Trend['suggestions'] => {
    const list = groupsOf.get(code)!
    if (list.length < SUGGEST.visits) return []
    const inCode = new Map<string, number>()
    for (const groups of list) for (const group of groups) bump(inCode, group)
    // 어디에나 붙는 흔한 상병은 고르지 않는다
    const special = new Set([...inCode].filter(([group, n]) => n * visits.length * 100 >= SUGGEST.lift * everywhere.get(group)! * list.length).map(([group]) => group))
    let left = list
    const g: Group[] = []
    while (g.length < SUGGEST.groups && (list.length - left.length) * 1000 < SUGGEST.target * list.length) {
      const counts = new Map<string, number>()
      for (const groups of left) for (const group of groups) if (special.has(group)) bump(counts, group)
      const best = [...counts].sort(most)[0]?.[0]
      if (best === undefined) break
      left = left.filter((groups) => !groups.has(best))
      g.push({ c: best, nm: [...names.get(best)!].sort(most)[0]![0], k: Math.floor(((list.length - left.length) * 1000) / list.length), x: 0 })
    }
    const k = Math.floor(((list.length - left.length) * 1000) / list.length)
    return k < SUGGEST.accept || g.length === 0 ? [] : [{ c: code, n: list.length, k, miss: left.length, g }]
  }

  const codes = [...totals].sort(most)
  return {
    visits: visits.length,
    invalidRows: 0,
    truncated: 0,
    codes: codes.map(([code, n]) => ({
      c: code,
      n,
      d: [...pairs.get(code)!.values()]
        .filter((pair) => pair.m + pair.s >= PAIR_MIN)
        .map((pair) => ({ ...pair, l: Math.min(100_000, Math.floor(((pair.m + pair.s) * 100 * visits.length) / (n * dxVisits.get(pair.c)!))) }))
        .sort((a, b) => b.m + b.s - a.m - a.s || (a.c < b.c ? -1 : 1))
        .slice(0, PER_CODE),
    })),
    suggestions: codes.flatMap(([code]) => suggest(code)),
  }
}

const known = new WeakMap<DemoWorld, Trend>()
export function trendOf(w: DemoWorld): Trend {
  const trend = known.get(w) ?? make(w)
  known.set(w, trend)
  return trend
}
