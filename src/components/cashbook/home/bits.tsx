import Link from 'next/link'
import { useId, type ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { monthShort, shortWon } from '@/lib/cashbook/format'
import type { MonthSum } from '@/types/cashbook'

// 한눈에가 같이 쓰는 작은 조각(specs/cashbook design.md §6, 시안 .sec · table · .up/.down). 상자 없이 선과 여백으로만 나눈다

/** 바로가기. 급여는 직원 탭 [급여], 재고는 [들어온 기록](거래명세서 넣는 곳)을 바로 연다 */
export const GO = {
  pay: { href: '/staff/pay', name: '급여 적으러 가기' },
  inventory: { href: '/inventory?tool=in', name: '재고로 가기' },
  stats: { href: '/stats', name: '통계로 가기' },
} as const

export function GoLink({ to, name }: { to: keyof typeof GO; name?: string }) {
  return (
    <Link href={GO[to].href} className={`${ds.button.secondarySmall} no-underline`}>
      {name ?? GO[to].name}
    </Link>
  )
}

/** 제목과 오른쪽 덧글(side)이 있는 구역. 화면 읽기에는 제목이 구역 이름이다 */
export function Section({ title, side, className = '', children }: { title: string; side?: ReactNode; className?: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={`min-w-0 ${className}`}>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={id} className="text-subtitle font-semibold text-ink">
          {title}
        </h2>
        {side}
      </div>
      {children}
    </section>
  )
}
export const SIDE = 'text-small text-muted'

// 표: 머리 칸은 시안 B 칠한 머리(field 바탕 · ink-2, ds.table.th와 같은 색, ui-mockb AC-17208.1)라 칸마다 좌우 12px을 둔다
export const TABLE = 'w-full border-collapse text-small tabular-nums text-ink'
export const TH = 'h-10 border-b border-line bg-field px-3 not-print:max-md:px-2 text-left font-medium whitespace-nowrap text-ink-2'
export const TD = 'h-11 border-b border-line px-3 not-print:max-md:px-2 text-left font-normal'
export const TR = 'hover:bg-hover last:*:border-b-0'
export const NUM = 'text-right! whitespace-nowrap'

export const UNKNOWN = '–'
/** 막대 이름 · 말풍선 금액. 모르는 값은 0원이 아니다 */
export const moneyText = (amount: number | null): string => (amount === null ? '아직 없음' : `${shortWon(amount)}원`)
/** 나간 돈. 그 달에 적은 돈이 한 줄도 없으면 0원이 아니라 모름이다 */
export const spentOf = (sum: MonthSum): number | null => (sum.costs.some((c) => c.amount !== null) ? sum.out : null)

/** ▲▼와 차이. 색만으로 좋고 나쁨을 가르지 않게 화면 읽기에는 늘어남 · 줄어듦도 준다 */
export function Change({ gap, text, upIsBad }: { gap: number; text: string; upIsBad: boolean }) {
  const up = gap > 0
  return (
    <span data-delta className={`font-medium whitespace-nowrap ${up === upIsBad ? 'text-negative' : 'text-positive'}`}>
      <span aria-hidden="true">{up ? '▲' : '▼'}</span>
      <span className="sr-only">{up ? '늘어남' : '줄어듦'}</span> {text}
    </span>
  )
}

/** 칸 아래 '▲ 149만원 10월보다'. gap null = 견주지 않는 칸 */
export function Compared({ gap, text, upIsBad, prev }: { gap: number | null; text(gap: number): string; upIsBad: boolean; prev: string }) {
  if (gap === null) return <>{monthShort(prev)} 자료가 모자라 견주지 않았어요</>
  if (gap === 0) return <>{monthShort(prev)}과 같아요</>
  return (
    <>
      <Change gap={gap} text={text(Math.abs(gap))} upIsBad={upIsBad} /> {monthShort(prev)}보다
    </>
  )
}
