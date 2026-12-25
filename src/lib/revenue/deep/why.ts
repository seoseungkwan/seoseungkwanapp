import { settle, shapley } from '@/lib/consulting/decompose'
import { known, type DeepSum } from './sum'

// 매출이 달라진 까닭(spec stats-deep REQ-20906): 매출 = 진료한 날 × (하루 신환 + 하루 재진) × 한 번 평균 진료비.
// 네 가지를 차례 없이 공평하게 나누고(컨설팅 REQ-13206과 같은 셈), 원 미만을 버린 나머지는 가장 큰 몫에 더해 합이 실제 차이와 1원까지 같다

export type WhyId = 'days' | 'fresh' | 'back' | 'fee'
export type WhyPart = { id: WhyId; name: string; won: number; from: number; to: number }
export type WhyView = { total: number; parts: WhyPart[] } | { why: string }

const PARTS: readonly { id: WhyId; name: string }[] = [
  { id: 'days', name: '진료한 날' },
  { id: 'fresh', name: '신환' },
  { id: 'back', name: '재진' },
  { id: 'fee', name: '한 번 평균 진료비' },
]

function blockOf(sum: DeepSum, side: string): string | null {
  if (sum.holes > 0) return `${side}에 저장 안 된 날이 ${sum.holes}일 있어 나누지 않았어요.`
  if (sum.thin) return `${side}에 오래 비어 있는 날들이 있어 나누지 않았어요.`
  if (sum.workDays === 0 || !sum.visits) return `${side}에 진료한 날이 없어 나눌 수 없어요.`
  return known(sum, 'fee') && sum.revenue !== null && sum.back !== null ? null : `${side}에 매출이나 내원을 모르는 날이 있어 나누지 않았어요.`
}

const factorsOf = (sum: DeepSum) => [sum.workDays, sum.fresh! / sum.workDays, sum.back! / sum.workDays, sum.revenue! / sum.visits!]

export function whyOf(now: DeepSum, prev: DeepSum): WhyView {
  const block = blockOf(now, '이 달') ?? blockOf(prev, '견줄 때')
  if (block !== null) return { why: block }
  const to = factorsOf(now)
  const from = factorsOf(prev)
  const total = now.revenue! - prev.revenue!
  const won = settle(
    shapley(to, from, ([days, fresh, back, fee]) => days! * (fresh! + back!) * fee!),
    total,
  )
  return { total, parts: PARTS.map(({ id, name }, i) => ({ id, name, won: won[i]!, from: from[i]!, to: to[i]! })) }
}
