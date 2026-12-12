import type { Viz } from '@/types/statsBoard'

// 의원끼리 같은 눈금(spec compare-all TASK-3, REQ-12514, design.md §11): 의원 비교에서 펼친 카드들의 그림이 같은 값을 같은 길이로 그리게,
// 자리마다 넣을 눈금을 만든다. 그리기 부품은 눈금이 있으면 자기 자료의 최대(선은 최소도) 대신 이것을 쓰고, 여유(막대 1.06배 등)는 제 셈 그대로다.
// 통계 탭 · 보고 · 받는 HTML은 눈금을 주지 않는다 → 지금 그림 그대로. 순수 함수(읽기 · React 없음)

/** max = 가장 큰 값 · min = 가장 작은 값(선 · 작은 선만) · tabs = 그 그림의 탭 차례대로 탭마다 눈금 */
export type VizScale = { max?: number; min?: number; tabs?: readonly (VizScale | null)[] }

const fin = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v)
/** 받은 눈금이 셀 수 있는 수면 그것, 없으면 자기 자료의 값 */
export const scaled = (given: number | undefined, own: number): number => (fin(given) ? given : own)

type Range = { max: number; min?: number }
const maxOf = (values: readonly number[]): Range | null => (values.length === 0 ? null : { max: Math.max(0, ...values) })
const bothOf = (values: readonly number[]): Range | null => (values.length === 0 ? null : { max: Math.max(...values), min: Math.min(...values) })

// 그림 하나가 자기 눈금으로 쓰는 값(그리기 부품 Charts.tsx · Blocks.tsx의 셈과 같다 — 의원 하나면 그림이 그대로인 것을 시험이 지킨다).
// 맞추지 않는 종류(표 · 문장 · 도넛 · 목표 막대 · 네 칸 · 목록 · 특수 부품)와 그릴 값이 없는 그림은 null
function rangeOfViz(viz: Viz): Range | null {
  switch (viz.kind) {
    case 'bars':
      return maxOf(viz.values.filter(fin))
    case 'stack':
      return viz.series.length === 0 ? null : maxOf(viz.labels.map((_, i) => viz.series.reduce((sum, s) => sum + Math.max(0, fin(s.values[i]) ? s.values[i]! : 0), 0)))
    case 'waterfall': {
      if (viz.steps.length < 3) return null
      const moves = viz.steps.slice(1, -1).map((step) => (fin(step.value) ? step.value : 0))
      return maxOf([...moves, moves.reduce((sum, v) => sum + v, 0)].map(Math.abs))
    }
    case 'heat':
      return maxOf(viz.cells.flat().filter(fin))
    case 'hbars':
      // 줄마다 기준(row.max)이 있는 비율 줄은 그대로다 — 모든 줄이 그러면 맞출 것이 없다
      return viz.rows.every((row) => fin(row.max) && row.max > 0) ? null : maxOf(viz.rows.map((row) => row.value).filter(fin))
    case 'lines':
      return bothOf(viz.series.flatMap((s) => s.values.filter(fin)))
    case 'spark':
      return bothOf(viz.values.filter(fin))
    default:
      return null
  }
}

// 탭 그림: 이름이 같은 탭끼리(탭 차례 · 수가 의원마다 달라도 된다, 한 그림 안에 같은 이름이 또 있으면 차례로 짝) 따로 맞춘다
function tabScales(list: readonly (Viz | null)[]): (VizScale | null)[] {
  const out = list.map((viz) => (viz?.kind === 'tabs' ? viz.tabs.map((): VizScale | null => null) : []))
  const same = new Map<string, { at: number; tab: number; viz: Viz }[]>()
  list.forEach((viz, at) => {
    if (viz?.kind !== 'tabs') return
    viz.tabs.forEach((one, tab) => {
      const nth = viz.tabs.slice(0, tab).filter((before) => before.name === one.name).length
      const key = `${nth}|${one.name}`
      same.set(key, [...(same.get(key) ?? []), { at, tab, viz: one.viz }])
    })
  })
  for (const group of same.values())
    commonScale(group.map((one) => one.viz)).forEach((scale, i) => {
      const { at, tab } = group[i]!
      out[at]![tab] = scale
    })
  return out.map((tabs) => (tabs.some((scale) => scale !== null) ? { tabs } : null))
}

/**
 * 의원마다의 그림 → 자리마다 넣을 눈금(AC-12514.2). 종류가 같은 것끼리만 맞추고, 탭 그림은 탭마다 따로 맞춘다.
 * 그림이 없거나 맞추지 않는 종류 · 그릴 값이 없는 그림은 null(눈금을 안 준 것과 같음)
 */
export function commonScale(list: readonly (Viz | null)[]): (VizScale | null)[] {
  const ranges = list.map((viz) => (viz === null ? null : rangeOfViz(viz)))
  const byKind = new Map<Viz['kind'], Range>()
  ranges.forEach((range, i) => {
    if (range === null) return
    const kind = list[i]!.kind
    const now = byKind.get(kind)
    if (now === undefined) byKind.set(kind, range)
    else byKind.set(kind, { max: Math.max(now.max, range.max), ...(range.min === undefined || now.min === undefined ? {} : { min: Math.min(now.min, range.min) }) })
  })
  const tabs = tabScales(list)
  return list.map((viz, i) => (viz === null ? null : viz.kind === 'tabs' ? tabs[i]! : ranges[i] === null ? null : { ...byKind.get(viz.kind)! }))
}
