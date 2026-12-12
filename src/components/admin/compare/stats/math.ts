import type { Cell, CompareHospital, Dir } from './types'

// 의원끼리 견주는 셈: 가운데값 · 높음/낮음 · 줄 세우기(spec compare-all design.md §9). 순수 함수.
// 늦은 저장본에서 나온 흐린 칸(late)은 세 셈에서 모두 없는 것으로 친다(AC-12512.5)

type NumCell = Extract<Cell, { kind: 'num' }>
const isCounted = (cell: Cell): cell is NumCell => cell.kind === 'num' && !cell.late

/** 견주는 값: 흐리지 않은 숫자 칸의 버리기 전 값 */
export const countedValues = (cells: readonly Cell[]): number[] => cells.filter(isCounted).map((cell) => cell.value)

/** 가운데값(짝수면 가운데 둘의 평균). 값이 하나뿐이거나 없으면 null */
export function median(values: readonly number[]): number | null {
  if (values.length < 2) return null
  const sorted = [...values].sort((a, b) => a - b)
  const at = sorted.length >> 1
  return sorted.length % 2 === 1 ? sorted[at]! : (sorted[at - 1]! + sorted[at]!) / 2
}

/** 자리마다 높음 · 낮음. 화면 글자로 견줘서 가장 높은(낮은) 글이 하나뿐일 때만 붙인다 */
export function endsOf(cells: readonly Cell[]): ('high' | 'low' | null)[] {
  const counted = cells.filter(isCounted)
  const none = cells.map(() => null)
  if (counted.length < 2) return none
  const high = counted.reduce((best, cell) => (cell.value > best.value ? cell : best)).text
  const low = counted.reduce((best, cell) => (cell.value < best.value ? cell : best)).text
  if (high === low) return none
  const only = (text: string) => counted.filter((cell) => cell.text === text).length === 1
  const [highOnly, lowOnly] = [only(high), only(low)]
  return cells.map((cell) => {
    if (!isCounted(cell)) return null
    if (highOnly && cell.text === high) return 'high'
    return lowOnly && cell.text === low ? 'low' : null
  })
}

/** 표시의 색: 좋은 쪽 · 아쉬운 쪽 · 좋고 나쁨 없음 */
export function toneOf(end: 'high' | 'low', dir: Dir): 'good' | 'bad' | 'flat' {
  if (dir === 0) return 'flat'
  return (dir === 1) === (end === 'high') ? 'good' : 'bad'
}

/** 줄 세우기 무리: 흐리지 않은 숫자 → 흐린 숫자 → 숫자 없음(읽는 중 · 못 읽음도). 높은 차례든 낮은 차례든 무리 차례는 같다 */
const groupOf = (cell: Cell): number => (cell.kind !== 'num' ? 2 : cell.late ? 1 : 0)

/** 고른 카드의 숫자로 의원 줄을 세운 새 목록. 같은 값 · 같은 무리는 이름 차례 */
export function sortHospitals<T extends { hospital: CompareHospital; cell: Cell }>(list: readonly T[], dir: 'desc' | 'asc'): T[] {
  return [...list].sort((a, b) => {
    const group = groupOf(a.cell) - groupOf(b.cell)
    if (group !== 0) return group
    const value = isCounted(a.cell) && isCounted(b.cell) ? (dir === 'asc' ? a.cell.value - b.cell.value : b.cell.value - a.cell.value) : 0
    return value || a.hospital.name.localeCompare(b.hospital.name, 'ko')
  })
}
