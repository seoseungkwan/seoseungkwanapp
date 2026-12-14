import { eachDay } from '@/lib/analytics/dates'
import type { SpendKind } from '@/lib/storage/sunap'
import type { DemoWorld, Row } from '../../types'
import { rngOf, seedOf, type Rng } from '../../world/rng'

// 수납일지 지출(표 sunap_spends). 업무일지의 지출 칸도 여기서 나온다 → 두 화면의 지출이 같다

export type Spend = { kind: SpendKind; memo: string; amount: number }

const CASH: readonly ((rng: Rng) => Spend)[] = [
  (rng) => ({ kind: 'cash', memo: '환자용 생수', amount: rng.int(6, 12) * 1_000 }),
  (rng) => ({ kind: 'cash', memo: '우편 · 등기', amount: rng.int(1, 4) * 4_200 }),
  (rng) => ({ kind: 'cash', memo: '퀵서비스', amount: rng.int(9, 18) * 1_000 }),
  (rng) => ({ kind: 'cash', memo: '쓰레기봉투', amount: rng.int(5, 12) * 1_900 }),
  (rng) => ({ kind: 'cash', memo: '대기실 커피 · 종이컵', amount: rng.int(12, 24) * 1_000 }),
]
const CARD: readonly ((rng: Rng) => Spend)[] = [
  (rng) => ({ kind: 'card', memo: '직원 점심', amount: rng.int(70, 96) * 1_000 }),
  (rng) => ({ kind: 'card', memo: '거즈 · 일회용 장갑', amount: rng.int(38, 74) * 1_000 }),
  (rng) => ({ kind: 'card', memo: '복사 용지 · 토너', amount: rng.int(45, 88) * 1_000 }),
  (rng) => ({ kind: 'card', memo: '직원 간식', amount: rng.int(18, 42) * 1_000 }),
]
const HOURS = ['10:20', '11:45', '13:10', '14:30']

/** 그날 지출, 적은 차례. 쉬는 날은 없다 */
export function spendsOn(w: DemoWorld, day: string): Spend[] {
  if (w.visitsOn(day).length === 0) return []
  const rng = rngOf(seedOf(`spend:${day}`))
  const cars = rng.int(2, 7)
  return [
    ...(rng.chance(0.55) || day === w.today ? [rng.pick(CASH)(rng)] : []),
    { kind: 'parking', memo: `주차 지원 ${cars}대`, amount: cars * 2_000 },
    ...(rng.chance(0.4) ? [rng.pick(CARD)(rng)] : []),
    ...(day.endsWith('-20') ? [{ kind: 'etc' as const, memo: '의료폐기물 수거비', amount: 165_000 }] : []),
  ]
}

export const spendRows = (w: DemoWorld): Row[] =>
  eachDay({ from: w.from, to: w.today }).flatMap((day) =>
    spendsOn(w, day).map((spend, i) => ({
      id: `spend-${day}-${i + 1}`,
      work_date: day,
      ...spend,
      created_at: new Date(`${day}T${HOURS[i]}:00+09:00`).toISOString(),
    })),
  )
