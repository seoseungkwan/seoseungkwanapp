import { isYmd, parseDateCell } from '@/lib/analytics/dates'
import type { Cell } from '@/types/parse'

// 예약일 칸에서 날짜 찾기(specs/erp-tab design.md 4절, 본 C# UisPatients.RsvDate) [환자 자료 구역].
// 예약일 칸은 시각·요일·오전/오후가 붙는 꼴이 제각각이라 글 어디서든 날짜 조각을 찾는다

/** 꼴 차례: 연-월-일 · 여덟 자리 · 두 자리 연도(2000년대) · 월-일(해는 부르는 쪽이 준다). 옆에 숫자가 붙은 조각은 날짜가 아니다 */
const SHAPES: ReadonlyArray<{ pattern: RegExp; parts: (m: RegExpMatchArray, year: number) => [y: string, m: string, d: string] }> = [
  { pattern: /(?<![0-9])([0-9]{4})\s*[-./년]\s*([0-9]{1,2})\s*[-./월]\s*([0-9]{1,2})(?![0-9])/g, parts: (m) => [m[1], m[2], m[3]] },
  { pattern: /(?<![0-9])([0-9]{4})([0-9]{2})([0-9]{2})(?![0-9])/g, parts: (m) => [m[1], m[2], m[3]] },
  { pattern: /(?<![0-9])([0-9]{2})\s*[-./년]\s*([0-9]{1,2})\s*[-./월]\s*([0-9]{1,2})(?![0-9])/g, parts: (m) => [`20${m[1]}`, m[2], m[3]] },
  { pattern: /(?<![0-9])([0-9]{1,2})\s*[-./월]\s*([0-9]{1,2})(?![0-9])/g, parts: (m, year) => [String(year), m[1], m[2]] },
]

/** 예약일 칸 → 'YYYY-MM-DD'. 엑셀 날짜 숫자는 시각을 버리고, 글은 꼴 차례로 달력에 있는 첫 날짜. 못 찾으면 null. year = 연도 없는 월-일의 해 */
export function rsvDateOf(cell: Cell | undefined, year: number): string | null {
  if (typeof cell === 'number') return parseDateCell(cell)
  if (typeof cell !== 'string') return null
  for (const { pattern, parts } of SHAPES) {
    for (const match of cell.matchAll(pattern)) {
      const [y, m, d] = parts(match, year)
      const ymd = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
      if (isYmd(ymd)) return ymd
    }
  }
  return null
}
