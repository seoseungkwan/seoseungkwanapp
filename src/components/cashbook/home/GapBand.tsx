import { Icon } from '@/components/common/Icon'
import { dayName, monthShort, spanText } from '@/lib/cashbook/format'
import { gapsOf, type CashGap } from '@/lib/cashbook/month'
import type { MonthSum } from '@/types/cashbook'
import { GoLink, type GO } from './bits'

// 위 띠(specs/cashbook AC-13508.3, design.md §7, 시안 .band): 이번 달이거나 빠진 것이 있을 때만. 무엇이 빠졌고 어디서 적는지 + 그 탭으로 가는 단추

type Line = { lead?: string; text: string; go?: keyof typeof GO }

function lineOf(gap: CashGap, { month, current, salesUntil, salesHole }: MonthSum): Line {
  const name = monthShort(month)
  const until = salesUntil === null ? null : dayName(salesUntil)
  const payHelp = `직원 탭에서 ${name} 급여를 적으면 저절로 들어와요.`
  const salesHelp = `통계 탭에서 ${name}을 불러오면 저절로 들어와요.`
  switch (gap) {
    case 'current':
      return { lead: `${name}은 아직 안 끝났어요.`, text: until === null ? '이번 달 매출이 아직 없어요.' : `${until}까지 들어온 매출이에요.` }
    case 'sales':
      return { lead: `${name} 매출이 아직 없어요.`, text: salesHelp, go: 'stats' }
    case 'salesPart':
      return {
        lead: `${name} 매출에 빠진 날이 있어요.`,
        text: salesHole === null ? salesHelp : `${spanText(salesHole)} 매출이 없어서 남은 돈과 재료비 비율은 셈하지 않았어요. ${salesHelp}`,
        go: 'stats',
      }
    case 'staff':
      return current
        ? { text: `직원 급여가 아직 없어서 남은 돈은 셈하지 않았어요. ${payHelp}`, go: 'pay' }
        : { lead: `${name} 직원 급여가 아직 없어요.`, text: `그래서 남은 돈은 셈하지 않았어요. ${payHelp}`, go: 'pay' }
    case 'material':
      return { lead: `${name} 재료비가 아직 없어요.`, text: '재고 탭에서 거래명세서를 넣으면 저절로 들어와요.', go: 'inventory' }
  }
}

export function GapBand({ sum, today }: { sum: MonthSum; today: string }) {
  const lines = gapsOf(sum, today).map((gap) => ({ gap, ...lineOf(gap, sum) }))
  if (lines.length === 0) return null
  return (
    <div role="note" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control bg-warning-soft px-4 py-3">
      <div className="flex min-w-0 flex-[1_1_420px] items-start gap-2">
        <Icon name="alert" className="mt-0.5 shrink-0 text-warning" />
        <div className="grid min-w-0 gap-0.5">
          {lines.map(({ gap, lead, text }, i) => (
            <p key={gap} className={i === 0 ? 'text-body text-ink' : 'text-small text-ink-2'}>
              {lead ? <b className="font-semibold">{lead} </b> : null}
              {text}
            </p>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-2 empty:hidden">{lines.map(({ gap, go }) => (go ? <GoLink key={gap} to={go} /> : null))}</div>
    </div>
  )
}
