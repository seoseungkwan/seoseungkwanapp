import { fmtNumber } from '@/components/stats/board/format'
import { commonScale, type VizScale } from '@/components/stats/board/viz/scale'
import type { BoardItem, CardModel, Delta, ItemSize, Viz } from '@/types/statsBoard'
import type { Cell } from './types'

// 펼친 의원 카드의 그림 고르기(spec compare-all REQ-12514, design.md §11). 그림은 통계 탭 Viz 그대로이고 여기서는
// 무엇을 표로 바꿀지 · 눈금을 맞췄는지 · 변화 글을 보일지만 정한다. 순수 함수(읽기 · React 없음)

/** 서버를 읽거나 쓰는 특수 부품: 부품 대신 표(받는 HTML 길 = fallback)로 그린다 */
export const TABLE_KEYS = ['c85', 'c43', 'c53b:lines', 'c53d:lines', 'c102'] as const
/** 받은 자료만 그리는 특수 부품: 그대로 그린다. 새 열쇠가 모델에 생기면 openViz.test.ts가 실패한다 — 두 목록 가운데 하나에 넣는다 */
export const CHART_KEYS = ['c72', 'c48', 'c21', 'c84', 'c16:cost', 'c55:rates', 'c60:goals', 'c23:rsv', 'c6:care', 'c51:block', 'c53a:fu', 'c53c:split'] as const

const CHARTS: ReadonlySet<string> = new Set(CHART_KEYS)
const readsNothing = (viz: Viz): boolean => (viz.kind === 'custom' ? CHARTS.has(viz.key) : viz.kind === 'tabs' ? viz.tabs.every((tab) => readsNothing(tab.viz)) : true)

/** Viz에 줄 mode. 목록에 없는 특수 부품은 표로 그린다(모르는 부품이 서버를 부르지 않게) */
export const openMode = (viz: Viz): 'stats' | 'report' => (readsNothing(viz) ? 'stats' : 'report')

/**
 * 모델 그림 → 펼친 카드에 그릴 그림. 두 가지만 바꾼다.
 * 줄을 누르면 다른 카드가 걸러지는 표(cRX)는 누르지 않는 표로 — 여기에는 거를 카드가 없다(안내 글도 사라짐).
 * c43 표는 0 줄을 접지 않는 표로 — 그 의원이 골라 둔 처방은 그 기간에 없어도 0건으로 남아야 한다
 */
export function openViz(viz: Viz): Viz {
  switch (viz.kind) {
    case 'tabs':
      return { ...viz, tabs: viz.tabs.map((tab) => ({ ...tab, viz: openViz(tab.viz) })) }
    case 'table':
      return { ...viz, clickRows: false }
    case 'custom':
      return viz.key === 'c43' ? { ...viz, fallback: { ...viz.fallback, split: true } } : viz
    default:
      return viz
  }
}

/** 의원 카드는 폭이 266px 남짓이라 통계 탭 큰 그림(960)은 글자가 안 보인다 → 중간 크기, 작은 선만 작은 크기 */
export const openSize = (viz: Viz): ItemSize => (viz.kind === 'spark' ? 'S' : 'M')

/** 탭 그림이면 탭 그림들, 아니면 그 그림 하나 */
const leaves = (viz: Viz): Viz[] => (viz.kind === 'tabs' ? viz.tabs.flatMap((tab) => leaves(tab.viz)) : [viz])

/** 칸 그림(요일 × 시간 들)이 읽히는 가장 좁은 너비(px): 줄 이름 + 칸마다 글 한 자리. 다른 그림은 null(카드 폭에 맞춰 줄어든다) */
export function openMinWidth(viz: Viz): number | null {
  const widths = leaves(viz).flatMap((one) => (one.kind === 'heat' ? [one.docRows === true ? 92 + one.cols.length * 46 : 64 + one.cols.length * 34] : []))
  return widths.length === 0 ? null : Math.max(...widths)
}

/** 막대가 촘촘해 막대 위 숫자를 더 작게 써야 하나 */
export const isDense = (viz: Viz): boolean => leaves(viz).some((one) => one.kind === 'bars' && one.values.length >= 10)

/** 그림 종류 이름. 탭 그림은 탭 이름 · 종류까지(차례는 안 봄) */
const shapeOf = (viz: Viz): string => (viz.kind === 'tabs' ? `tabs[${viz.tabs.map((tab) => `${tab.name}=${shapeOf(tab.viz)}`).sort().join('|')}]` : viz.kind)

/**
 * 의원마다의 그림 → 자리마다 눈금 + '같은 눈금' 안내를 붙일지.
 * 안내는 그림이 둘 이상이고, 종류가 모두 같고, 모두 눈금을 맞췄을 때만(탭 유무가 갈리는 c39 · 선/칸으로 갈리는 c54 · 표 · 문장은 없음)
 */
export function openScales(list: readonly (Viz | null)[]): { scales: (VizScale | null)[]; same: boolean } {
  const scales = commonScale(list)
  const drawn = list.flatMap((viz, i) => (viz === null ? [] : [{ shape: shapeOf(viz), scale: scales[i] ?? null }]))
  return { scales, same: drawn.length > 1 && drawn.every((one) => one.scale !== null && one.shape === drawn[0]!.shape) }
}

const WON_PER_MAN = 10_000

/**
 * 펼친 카드의 변화 글(AC-12514.5): 보는 기간을 따르는 카드이고 칸 숫자가 모델 숫자와 같을 때만 모델의 변화, 아니면 null.
 * 모델 숫자가 없으면 변화가 실은 이번 값(now)과 견준다(c3 · c17). 금액 칸은 원을 만 원으로 나눈 값이라 그것도 같은 숫자다.
 * 비율은 화면에 보이는 소수 첫째 자리까지만 견준다(모델은 그 아래를 버린 값, 칸은 버리기 앞 값)
 */
export function openDelta(item: BoardItem, cell: Cell, model: CardModel): Delta {
  if (item.period !== 'view' || cell.kind !== 'num' || model.kind !== 'ok' || model.delta === null) return null
  const value = model.num?.value ?? model.delta.now
  if (value === undefined) return null
  const unit = model.num?.unit ?? model.delta.unit
  const same = unit === '%' ? fmtNumber(cell.value, 1) === fmtNumber(value, 1) : cell.value === value || (unit === '원' && cell.value === value / WON_PER_MAN)
  return same ? model.delta : null
}
