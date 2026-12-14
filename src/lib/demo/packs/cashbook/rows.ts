import { addDays, addMonths, monthOf } from '@/lib/analytics/dates'
import { MATERIAL_ITEM, REST_ITEM } from '@/lib/cashbook/items'
import type { CashStep } from '@/types/cashbook'
import type { DemoWorld, Row } from '../../types'
import { worldMonths } from '../../world'
import { rngOf, seedOf } from '../../world/rng'

// 직접 적은 줄 · 달마다 나가는 돈 · 뺀 줄의 처음 값. 한 달 총진료비가 1억 안팎인 의원(world)에 맞춘 지어낸 금액이다.
// 매출 · 직원 급여 · 재료 입고 · 수납일지 지출은 그 탭의 표에서 저절로 들어오므로 여기 두지 않는다

const idOf = (table: number, n: number) => `ca5b0000-000${table}-4000-8000-${String(n).padStart(12, '0')}`
const stampOf = (day: string) => `${day}T09:00:00.000000+00:00`

// ── 직접 적은 줄 ────────────────────────────────────────────────

type Entry = readonly [day: number, kind: 'in' | 'out', item: string, memo: string, amount: number]
const REPAIR = '수리 · 집기'

const MONTHLY: readonly Entry[] = [
  [5, 'out', '광고비', '블로그 · 지도 광고', 770_000],
  [17, 'out', REST_ITEM, '직원 점심 회식', 310_000],
  [20, 'out', '광고비', '하늘빛동 승강기 광고', 550_000],
  [26, 'in', '그 밖의 수입', '자판기 수수료', 84_000],
]
/** 해마다 그달(1~12월)에 드는 돈 */
const YEARLY: Record<number, readonly Entry[]> = {
  1: [[8, 'out', REST_ITEM, '새해 달력 인쇄', 240_000], [16, 'out', '세금 · 4대보험', '등록면허세', 68_000]],
  2: [[6, 'out', REST_ITEM, '설 직원 선물', 650_000]],
  3: [[12, 'out', REPAIR, '치료실 침대 시트 교체', 420_000], [21, 'in', '이자 수입', '통장 이자', 31_000]],
  4: [[9, 'out', REPAIR, '대기실 의자 천갈이', 260_000]],
  5: [[14, 'out', REPAIR, '에어컨 청소', 360_000], [22, 'out', REST_ITEM, '직원 경조사비', 100_000]],
  6: [[11, 'out', MATERIAL_ITEM, '급하게 산 압박 붕대', 84_000], [21, 'in', '이자 수입', '통장 이자', 33_000]],
  7: [[9, 'out', REPAIR, '접수 컴퓨터 교체', 980_000]],
  8: [[13, 'out', MATERIAL_ITEM, '급하게 산 얼음주머니', 56_000]],
  9: [[17, 'out', REST_ITEM, '추석 직원 선물', 650_000], [21, 'in', '이자 수입', '통장 이자', 34_000]],
  10: [[15, 'out', REPAIR, '간판 조명 수리', 220_000], [23, 'out', REST_ITEM, '직원 독감 예방접종', 420_000]],
  11: [[10, 'out', MATERIAL_ITEM, '급하게 산 탄력 붕대', 64_000], [13, 'out', REPAIR, '온풍기 청소', 180_000], [24, 'in', '그 밖의 수입', '쓰던 책상 판 돈', 120_000]],
  12: [[4, 'out', REPAIR, '정수기 필터 교체', 55_000], [11, 'out', REST_ITEM, '송년 회식', 620_000], [21, 'in', '이자 수입', '통장 이자', 36_000]],
}

/** 달마다 조금씩 다른 금액(천 원 단위 버림) */
function amountOf(month: string, memo: string, amount: number): number {
  const won = Math.floor((amount * rngOf(seedOf(month + memo)).int(92, 110)) / 100)
  return won - (won % 1_000)
}

/** 쉬는 날이면 그 앞에 문을 연 날 */
function openDay(w: DemoWorld, month: string, day: number): string {
  let date = `${month}-${String(day).padStart(2, '0')}`
  while (!w.isOpen(date) && monthOf(addDays(date, -1)) === month) date = addDays(date, -1)
  return date
}

export function lineRows(w: DemoWorld): Row[] {
  return worldMonths(w)
    .flatMap((month) =>
      [...MONTHLY, ...YEARLY[Number(month.slice(5))]].map(([on, kind, item, memo, amount]) => {
        const day = openDay(w, month, on)
        return { day, kind, item, memo: item === '광고비' ? `${memo} ${Number(month.slice(5))}월분` : memo, amount: amountOf(month, memo, amount), created_at: stampOf(day), updated_at: stampOf(day) }
      }),
    )
    .map((row, n) => ({ id: idOf(1, n + 1), ...row }))
    .filter((row) => row.day <= w.today)
}

// ── 달마다 나가는 돈 ────────────────────────────────────────────

/** 관리비는 여름 · 겨울에 많이 나온다(1~12월) */
const UPKEEP = [1_552_000, 1_481_000, 1_254_000, 1_083_000, 1_047_000, 1_176_000, 1_463_000, 1_518_000, 1_236_000, 1_058_000, 1_164_000, 1_423_000]

const PURIFIER = idOf(2, 8)

export function fixedRows(w: DemoWorld): Row[] {
  const now = monthOf(w.today)
  const months = worldMonths(w)
  const [start] = months
  const later = (n: number) => addMonths(start, n)
  const steps = (...list: [from: string, amount: number][]): CashStep[] => list.map(([from, amount]) => ({ from, amount }))
  const list: readonly (readonly [name: string, payDay: number, memo: string, steps: CashStep[], until?: string])[] = [
    ['원장님 급여', 25, '원장님 두 분', steps([start, 15_000_000], [later(12), 16_000_000])],
    ['월세', 31, '새로 계약해서 다음 달부터 올라요', steps([start, 5_500_000], [addMonths(now, 1), 5_800_000])],
    ['세금 · 4대보험', 10, '세무사 안내 금액. 4대보험 우리 부담분은 직원 탭에', steps([start, 3_400_000], [later(7), 3_600_000], [later(15), 3_800_000])],
    ['장비 리스', 25, '체외충격파 · 초음파', steps([start, 2_600_000])],
    ['관리비', 31, '달마다 달라서 고쳐 적음', months.map((from) => ({ from, amount: UPKEEP[Number(from.slice(5)) - 1] }))],
    ['청소 · 세무 외주비', 31, '청소 85만 · 세무 30만', steps([start, 1_150_000])],
    ['이자', 20, '개원 대출', months.map((from, n) => ({ from, amount: 1_086_000 - n * 9_000 }))],
    ['정수기 · 공기청정기 빌림', 15, '고장 난 달은 안 냄', steps([start, 132_000])],
    ['옛 엑스레이 장비 할부', 25, '다 갚음', steps([start, 1_350_000]), addMonths(now, -5)],
  ]
  return list.map(([name, pay_day, memo, amounts, until], n) => ({
    id: idOf(2, n + 1),
    name,
    pay_day,
    memo,
    until_month: until ?? null,
    steps: amounts,
    created_at: stampOf(w.from),
    updated_at: stampOf(w.from),
  }))
}

// ── 장부에서 뺀 줄 ──────────────────────────────────────────────

/** 지난달 정수기 값(고장 난 달) */
export function skipRows(w: DemoWorld): Row[] {
  return [{ month: addMonths(monthOf(w.today), -1), key: `fix:${PURIFIER}`, created_at: stampOf(w.from) }]
}
