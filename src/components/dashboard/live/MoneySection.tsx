'use client'

import { useId } from 'react'
import { DAILY, DAILY_HEAD, EmptyMetric, METRIC_ROW, NO_DATA } from '@/components/dashboard/summary/DailySection'
import { RISE, riseAt } from '@/components/dashboard/summary/rise'
import type { RxGroupLine } from '@/components/dashboard/summary/source'
import { longDate, recentSpark } from '@/components/dashboard/summary/view'
import { fmtMan } from '@/components/stats/board/format'
import { ds } from '@/components/ui/classes'
import { MetricCard } from '@/components/ui/MetricCard'
import type { DaySales } from '@/lib/revenue/daySales'
import type { DayPayload } from '@/types/payload'

// '오늘 매출 · 처방 묶음' 줄 (spec dash-money REQ-18704, 승인된 시안 docs/mockups/dash-money 1안). '오늘 하루 분석' 바로 아래에 같은 카드 · 같은 격자 · 같은 박자로 놓는다.
// 매출 카드(대표) 하나 + 통계 탭 묶음마다 카드 하나(통계 탭 차례). 물리치료 묶음은 위 줄에 이미 있어 뺀다. 여섯을 넘으면 다음 줄로 이어지고 줄마다 왼쪽부터 떠오른다.
// 숫자를 모르면 "–"와 까닭 글이다(0을 지어내지 않는다). 등장을 위 줄보다 늦추면 카드가 보이기 전에 숫자가 다 올라가 버려 같은 박자(160 + 칸·83ms)를 쓴다

const COLUMNS = 6
const WON_PER_MAN = 10_000
const FOLLOWS = '위에서 고른 날짜를 따라가요'
const FROM_STATS = `${FOLLOWS} · 처방 묶음은 통계 탭에서 만든 것`
const READING = '읽는 중'
const GROUPS_PENDING = '묶음을 읽는 중'
const GROUPS_UNREAD = '통계 탭 묶음을 읽지 못했어요. 화면을 새로 열면 다시 읽어요.'
const NO_GROUPS = '통계 탭 처방별 추세에서 묶음을 만들면 여기에 보여요.'
const RELOAD = '통계 탭에서 다시 불러오면 나와요'

export type MoneySectionProps = {
  today: string
  /** 고른 날 */
  day: string
  days: readonly DayPayload[]
  /** 통계 탭 묶음(SummarySource의 groups와 같은 뜻): 'pending' = 읽는 중, null = 읽지 못함, 없음 · [] = 안 만듦 */
  groups: readonly RxGroupLine[] | null | 'pending' | undefined
  /** 물리치료 묶음 열쇠(위 줄에 이미 있음) */
  ptKey: string | null | undefined
  /** 저장된 매출(useDaySales): undefined = 읽는 중, null = 읽지 못함 */
  sales: ReadonlyMap<string, DaySales> | null | undefined
  /** 이 PC 비트에서 방금 읽은 오늘 매출. 오늘은 저장된 값보다 먼저다 */
  bitSales: DaySales | null
  /** 이 PC 비트에서 오늘 숫자를 읽는 중 */
  waiting: boolean
  /** 매출 카드를 보이나(통계 탭이 숨겨진 계정은 거짓) */
  showSales: boolean
  /** 의사랑 의원: 처방을 환자 수로 셀 수 없어 묶음 카드가 없다 */
  uis: boolean
}

export function MoneySection({ today, day, days, groups, ptKey, sales, bitSales, waiting, showSales, uis }: MoneySectionProps) {
  const titleId = useId()
  const isToday = day === today
  const lines = Array.isArray(groups) ? groups.filter(({ key }) => key !== ptKey) : []
  const noGroups = uis ? null : groups === 'pending' ? GROUPS_PENDING : groups === null ? GROUPS_UNREAD : (groups ?? []).length === 0 ? NO_GROUPS : null
  const showGroups = !uis && (noGroups !== null || lines.length > 0)
  if (!showSales && !showGroups) return null

  const before = showSales ? 1 : 0
  const row = days.findLast((d) => d.day === day)
  return (
    <section aria-labelledby={titleId} className={DAILY} {...riseAt(RISE.daily)}>
      <div className={DAILY_HEAD}>
        <h2 id={titleId} className={ds.panelTitle}>
          {`${isToday ? '오늘' : longDate(day)} ${[showSales && '매출', showGroups && '처방 묶음'].filter(Boolean).join(' · ')}`}
        </h2>
        <span className="text-small text-muted">{showGroups ? FROM_STATS : FOLLOWS}</span>
      </div>
      <div className={`${METRIC_ROW} auto-rows-fr`}>
        {showSales && <SalesMetric label={isToday ? '오늘 매출' : '매출'} value={(isToday ? bitSales : null) ?? sales?.get(day) ?? null} why={whyNoSales(isToday, sales, waiting)} />}
        {showGroups && noGroups !== null && <EmptyMetric label="처방 묶음" text={noGroups} index={before} featured={false} className={showSales ? 'col-span-5 max-md:col-span-1' : 'col-span-6 max-md:col-span-2'} />}
        {showGroups &&
          noGroups === null &&
          lines.map(({ name, key }, i) => {
            const at = (before + i) % COLUMNS
            const patients = row?.groups.find((group) => group.id === key)?.patients
            // 이름은 묶음마다 다르지 않을 수 있어 열쇠와 차례로 가른다
            return patients === undefined ? (
              <EmptyMetric key={`${key}-${i}`} label={name} text={row === undefined ? NO_DATA : RELOAD} index={at} featured={false} />
            ) : (
              <MetricCard
                key={`${key}-${i}`}
                label={name}
                value={patients}
                unit="건"
                compact
                spark={recentSpark(days, day, (d) => d.groups.find((group) => group.id === key)?.patients) ?? undefined}
                delay={RISE.metric(at)}
              />
            )
          })}
      </div>
    </section>
  )
}

function whyNoSales(isToday: boolean, sales: MoneySectionProps['sales'], waiting: boolean): string {
  if (sales === undefined || (isToday && waiting)) return READING
  if (sales === null) return '읽지 못했어요'
  return isToday ? '아직 안 올라왔어요' : NO_DATA
}

const man = (won: number) => fmtMan(won / WON_PER_MAN)

function SalesMetric({ label, value, why }: { label: string; value: DaySales | null; why: string }) {
  if (value === null) return <EmptyMetric label={label} text={why} index={0} />
  const { total, pay, non } = value
  return (
    <MetricCard
      label={label}
      value={Math.trunc(total / WON_PER_MAN)} // 버린 값을 넘긴다: 729.8을 넘기면 올라가는 숫자가 730을 지나 729로 내려온다
      format={fmtMan}
      unit="만원"
      sub={pay === null || non === null ? undefined : `급여 ${man(pay)} · 비급여 ${man(non)}`}
      featured
      compact
      delay={RISE.metric(0)}
    />
  )
}
