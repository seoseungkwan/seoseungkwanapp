'use client'

import { formatCount, truncatedOne } from '@/components/charts/format'
import { AGAINST_NAMES, canCompare, figuresOf, type Pair, type TreatedItem } from '@/lib/revenue/deep/treated/book'
import { rateOf } from '@/lib/revenue/deep/sum'
import type { FollowUp } from '@/types/analysis'
import { DeepCard, NONE, NOTE } from '../parts'
import { shortMonth } from './text'

// 한 달에 몇 번 받았나(spec stats-deep-people REQ-21406): 고른 치료를 받은 분을 받은 날 수로 나눈 넷. 막대 길이는 받은 분 가운데 비율이라 두 달을 바로 견줄 수 있다

const TIMES = ['1번', '2번', '3~5번', '6번 이상'] as const

/** 사람 수 한 줄: 달 · 막대(비율) · 몇 명 · 몇 %. share가 null이면 막대가 비고 –다([재방문] · [신환 1년]도 함께 쓴다). wide = 달보다 긴 이름 */
export function PeopleBar({ month, people, share, now, wide = false }: { month: string; people: number; share: number | null; now: boolean; wide?: boolean }) {
  return (
    <span className="flex items-center gap-3 not-print:max-md:gap-1.5">
      <span className={`${wide ? 'w-28 not-print:max-md:w-24' : 'w-18 not-print:max-md:w-14'} shrink-0 text-small text-st-muted`}>{month}</span>
      <span aria-hidden="true" className="block h-2.5 min-w-0 grow rounded-tag bg-st-h0">
        <span className={`block h-2.5 rounded-tag ${now ? 'bg-accent' : 'bg-chart-prev'}`} style={{ width: `${(share ?? 0).toFixed(1)}%` }} />
      </span>
      <span className={`w-16 shrink-0 text-right ${now ? 'font-semibold text-st-ink' : 'text-st-ink-2'}`}>{`${formatCount(people)}명`}</span>
      <span className={`w-14 shrink-0 text-right ${now ? 'text-st-ink' : 'text-st-ink-2'}`}>{share === null ? NONE : `${truncatedOne(share)}%`}</span>
    </span>
  )
}

export function TimesCard({ item, pair }: { item: TreatedItem; pair: Pair }) {
  const { month, other, otherMonth, against } = pair
  const [now, ago] = [figuresOf(month, item), figuresOf(other, item)]
  const bar = (name: string, days: FollowUp, i: number, isNow: boolean) => <PeopleBar month={name} people={days[i]!} share={rateOf(days[i]!, days.reduce((sum, n) => sum + n, 0)) ?? 0} now={isNow} />
  return (
    <DeepCard title="한 달에 몇 번 받았나" desc={now.people === null ? item.name : `${item.name} · 받은 분 ${formatCount(now.people)}명`}>
      {now.days === null ? (
        <p className="text-body text-st-ink-2">{`이 달은 이 묶음으로 세어 둔 숫자가 없어요. ${item.plain ? '통계에서 그 달을 다시 불러오면 보여요' : '받은 분이 없었거나, 묶음을 바꾼 뒤 그 달을 다시 불러오지 않은 거예요'}`}</p>
      ) : now.people === 0 ? (
        <p className="text-body text-st-ink-2">이 달에는 받은 분이 없어요</p>
      ) : (
        <>
          <ul className="flex list-none flex-col gap-4">
            {TIMES.map((name, i) => (
              <li key={name} className="flex items-center gap-4 text-body tabular-nums not-print:max-md:flex-col not-print:max-md:items-stretch not-print:max-md:gap-1">
                <span className="w-16 shrink-0 font-semibold text-st-ink">{name}</span>
                <span className="flex min-w-0 grow flex-col gap-1">
                  {bar(shortMonth(month.month), now.days!, i, true)}
                  {ago.days !== null && ago.people! > 0 && bar(shortMonth(otherMonth), ago.days, i, false)}
                </span>
              </li>
            ))}
          </ul>
          {ago.people === null && canCompare(pair) && <p className={`mt-4 ${NOTE}`}>{`${AGAINST_NAMES[against]}은 이 묶음으로 세어 둔 숫자가 없어 견주지 않았어요`}</p>}
          {ago.people === 0 && <p className={`mt-4 ${NOTE}`}>{`${AGAINST_NAMES[against]}에는 받은 분이 없었어요`}</p>}
          <p className={`mt-4 ${NOTE}`}>%는 그 달 받은 분 가운데 비율이에요. 하루에 여러 건을 받아도 한 번으로 세요.</p>
        </>
      )}
    </DeepCard>
  )
}
