import type { Delta } from '@/types/statsBoard'

// 102 환자가 머문 시간 카드 자료(spec new-stay design.md '화면'): 모델(models/ops c102 · stayView)이 글 · 숫자를 모두 만들고
// 부품(custom/stay.tsx)은 그리기 · 종류 고르기 · 코드 띠만 한다. 합계 숫자 · 코드 · 처방 이름뿐이다(환자 줄 없음)

/** 종류 칸 하나(전체 · 신환 · 90일초진 · 재진): 가운데값(분, 버림 정수 — 0건이면 null) · 아래 글 · 변화(전체 칸만) */
export type StayCellView = { name: string; med: number | null; foot: string; delta: Delta }
/** 1시간 넘게 줄: 이름 · 비율 글 · 막대 너비(0~100) · 건수 글 · 풍선 */
export type StayOverView = { label: string; pct: string; width: number; count: string; tip: string }
/** 그림 하나: 칸 이름 · 막대(분, 내원이 5건이 안 되는 칸은 null) */
export type StayChartView = { labels: string[]; values: (number | null)[] }
/** 고른 종류 하나의 아래 칸 */
export type StayKindView = { over: StayOverView; days: StayChartView; hours: StayChartView }
/** 코드 찾기 목록 한 줄: 처방 코드 · 이름 · 그 코드가 든 처방 묶음 이름(없으면 빈 글) */
export type StayCatalogRow = { code: string; name: string; group: string }

export type StayCardData = {
  /** 센 내원이 0건이고 코드로 뺀 내원이 있음(AC-10905.12): 띠 + '고른 코드에 맞는 내원이 없어요'만 */
  none: boolean
  /** 띠 아래 한 줄(AC-10905.7) */
  sub: string
  /** 종류 넷(none이면 빈 목록) */
  cells: StayCellView[]
  /** 종류 넷의 아래 칸(none이면 빈 목록) */
  kinds: StayKindView[]
  catalog: StayCatalogRow[]
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isText = (value: unknown): value is string => typeof value === 'string'
const isChart = (value: unknown) => isObject(value) && Array.isArray(value.labels) && Array.isArray(value.values)

/** 부품이 그릴 수 있는 모양인가(아니면 대체 표) */
export function isStayCardData(value: unknown): value is StayCardData {
  if (!isObject(value) || typeof value.none !== 'boolean' || !isText(value.sub)) return false
  const { cells, kinds, catalog } = value
  if (!Array.isArray(cells) || !Array.isArray(kinds) || !Array.isArray(catalog)) return false
  if (!value.none && (cells.length !== kinds.length || cells.length === 0)) return false
  if (!cells.every((cell) => isObject(cell) && isText(cell.name) && isText(cell.foot))) return false
  if (!kinds.every((kind) => isObject(kind) && isObject(kind.over) && isChart(kind.days) && isChart(kind.hours))) return false
  return catalog.every((row) => isObject(row) && isText(row.code) && isText(row.name) && isText(row.group))
}
