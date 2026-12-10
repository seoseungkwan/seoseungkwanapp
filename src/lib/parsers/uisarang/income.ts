import type { UisRead, UisSpan } from '@/types/uisarang'
import { badRow, badTotal, bodyRows, isCount, numberOf, ok, squash, won, type Body, type Sheet } from './cells'
import { uisRevenueRow } from './money'

// 일일수입통계 → 그날 매출 한 줄(specs/uisarang-upload design.md §4-1) [환자 자료 구역].
// 합계 줄만 읽는다(보험구분 줄·초진수·재진수·현금영수증수납액은 쓰지 않는다 — 현금영수증은 현금 안에 이미 들어 있다)
// 맞춤 규칙(셀 수 없음 · 나눔만 셀 수 없음)은 환자별 수납 합과 같이 쓰려고 money.ts uisRevenueRow에 있다(specs/uis-merge design.md §8)

const TOTAL = '합계'
const MONEY = ['총진료비', '급여총액', '청구액', '진료수납액', '본인부담금', '비급여', '현금수납액', '카드수납액'] as const
type Money = (typeof MONEY)[number]

export function readIncome(sheet: Sheet, span: UisSpan): Body<UisRead> {
  const { grid, col } = sheet
  let totalAt = -1
  for (const { row, i } of bodyRows(sheet)) {
    if (squash(row[col['보험구분']]) === TOTAL) {
      totalAt = i
      break
    }
  }
  if (totalAt === -1) return badTotal()
  const row = grid[totalAt]

  // 금액은 원 미만을 버린다. 못 읽는 글자·안전한 정수 밖이면 그 줄 E-UIS-ROW
  const amounts = {} as Record<Money, number | null>
  for (const name of MONEY) {
    const value = numberOf(row[col[name]])
    if (value !== null && !(Number.isFinite(value) && Number.isSafeInteger(won(value)))) return badRow(totalAt + 1)
    amounts[name] = value === null ? null : won(value)
  }
  // 총진료비는 합친 칸이라 한 줄 아래에 값이 있을 수 있다
  if (amounts['총진료비'] === null && totalAt + 1 < grid.length) {
    const value = numberOf(grid[totalAt + 1][col['총진료비']])
    if (value !== null && !(Number.isFinite(value) && Number.isSafeInteger(won(value)))) return badRow(totalAt + 2)
    amounts['총진료비'] = value === null ? null : won(value)
  }
  const visits = numberOf(row[col['인원계']])
  if (visits !== null && !isCount(visits)) return badRow(totalAt + 1)

  const money = {
    total: amounts['총진료비'],
    covered: amounts['급여총액'],
    insurer: amounts['청구액'],
    copay: amounts['본인부담금'],
    noncovered: amounts['비급여'],
    paid: amounts['진료수납액'],
    cash: amounts['현금수납액'],
    card: amounts['카드수납액'],
  }
  // 초진수는 신환(병원 첫 내원)이 아니다 — 신환 · 재진은 null, 신환은 위쪽 표에서만
  return ok({ kind: 'income', span, row: uisRevenueRow(span.from, money, visits) })
}
