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

// ── 좁은 카드의 아래 이름표(AC-12514.6) ─────────────────────
// 의원 비교는 폭 456 그림을 한 장 266px쯤 되는 카드에 줄여 그린다 → 이름표를 크게 쓰고, 겹치는 것은 빼고 쓴다(통계 탭은 지금 그대로)

/** 좁은 카드의 이름표 글자 크기(그림 좌표. 카드에서는 11px쯤으로 보인다) */
export const NARROW_LABEL = 18
const LABEL_GAP = 8
const charWidth = (char: string) => (/[가-힣]/.test(char) ? 0.9 : /[0-9A-Za-z–]/.test(char) ? 0.62 : 0.36)
/** 이름표 글의 너비 어림(그림 좌표) */
export const labelWidth = (text: string) => [...text].reduce((sum, char) => sum + charWidth(char), 0) * NARROW_LABEL

/** 이름표마다 [왼쪽, 오른쪽] 자리(없으면 null) → 쓸 것의 차례 번호. 맨 끝은 늘 쓰고, 앞에서부터 앞 것 · 맨 끝과 안 겹치는 것만 쓴다 */
export function roomyLabels(boxes: readonly (readonly [number, number] | null)[]): Set<number> {
  const last = boxes.findLastIndex((box) => box !== null)
  const keep = new Set<number>()
  let free = -Infinity
  boxes.slice(0, Math.max(0, last)).forEach((box, i) => {
    if (box === null || box[0] < free || box[1] + LABEL_GAP > boxes[last]![0]) return
    keep.add(i)
    free = box[1] + LABEL_GAP
  })
  return last < 0 ? keep : keep.add(last)
}

/** 카드 폭에 맞춘 그림(폰 · 태블릿)의 이름표: 겹치지 않는 가장 촘촘한 같은 간격으로 쓴다. 맨 끝은 늘 쓰고, 그것과 겹치는 바로 앞 것은 뺀다 */
export function evenLabels(boxes: readonly (readonly [number, number] | null)[]): Set<number> {
  const real = boxes.flatMap((box, i) => (box === null ? [] : [{ i, box }]))
  if (real.length === 0) return new Set()
  const clear = (a: (typeof real)[number], b: (typeof real)[number]) => a.box[1] + LABEL_GAP <= b.box[0]
  const last = real[real.length - 1]!
  for (let step = 1; ; step += 1) {
    const row = real.filter((_, k) => k % step === 0)
    if (!row.every((one, k) => k === 0 || clear(row[k - 1]!, one))) continue
    return new Set([...row.filter((one) => one !== last && clear(one, last)), last].map((one) => one.i))
  }
}

const VALUE_GAP = 4
/** 막대 위 숫자마다 값 · 가운데 자리 · 글 너비(없으면 null) → 쓸 것의 차례 번호. 큰 값부터 자리를 잡고, 이미 쓴 글과 겹치는 것은 뺀다 */
export function roomyValues(marks: readonly ({ v: number; at: number; wide: number } | null)[]): Set<number> {
  const keep: { i: number; from: number; to: number }[] = []
  marks
    .flatMap((mark, i) => (mark === null ? [] : [{ i, v: mark.v, from: mark.at - mark.wide / 2, to: mark.at + mark.wide / 2 }]))
    .sort((a, b) => b.v - a.v || a.i - b.i)
    .forEach((one) => {
      if (keep.every((other) => one.to + VALUE_GAP <= other.from || other.to + VALUE_GAP <= one.from)) keep.push(one)
    })
  return new Set(keep.map((one) => one.i))
}
