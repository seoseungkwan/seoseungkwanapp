'use client'

import type { ReactNode } from 'react'
import { AiBrief } from '@/components/dashboard/ai/AiBrief'
import { InventoryAlertCard } from '@/components/dashboard/inventory/InventoryAlertCard'
import { NoticesCard } from '@/components/dashboard/notices/NoticesCard'
import { DailySection } from '@/components/dashboard/summary/DailySection'
import { FlowMoreCards, FlowTrendCard, useFlow } from '@/components/dashboard/summary/FlowSection'
import { ReportBlock } from '@/components/dashboard/summary/ReportBlock'
import { REST, RISE, riseAt } from '@/components/dashboard/summary/rise'
import type { SummarySource } from '@/components/dashboard/summary/source'
import type { Honorific } from '@/types/clinicProfile'
import type { DayPayload } from '@/types/payload'
import { RxGroupSection, SalesCard, type SalesCardProps } from './MoneySection'

// 숫자가 있는 대시보드의 몸(ui-mockb REQ-17204 AC-17204.1, design.md §5 3~8, 시안 docs/mockups/ui-glow/b ?p=1 dashboard()). BitDashboard가 숫자가 있을 때만 놓는다.
// 위에서 아래로: 오늘 하루(제목 줄 오른쪽 날짜 고르기 · 숫자 카드 여섯 + 매출 카드) → 오늘 처방 묶음(RxGroupSection, spec dash-money) → Q 띠(rules, 있을 때만) →
// 두 칸(1.67 : 1, 사이 17px — 앱 간격 단계, 시안 18px) [왼쪽 보고 문장 카드 · 환자 수 추이 카드 | 오른쪽 재고 카드 · 무상 수리 카드(notice) · 고시·공지 카드] →
// AI 경영 리포트(온 너비, 일 숫자가 하나라도 있을 때만 — AC-2704.1) → 나머지 그래프 카드 셋(두 칸 격자).
// 오른쪽 칸 카드가 모두 없으면(알림 없음 · 데스크) 그 칸이 접혀 왼쪽이 온 너비다. 기간별 흐름의 고른 기간은 useFlow 하나를 두 자리가 같이 쓴다.
// 768px 미만(mobile-ui AC-18702.3)은 두 칸이 한 열(왼쪽 → 오른쪽 차례)로 쌓인다 — 좁은 오른쪽 칸이 문서를 넓히지 않게
// 칸 · 단추 · 링크 · 글은 예전 차례(일별 현황 · 보고 문장 · 재고 · 고시·공지 · AI 요약 · 기간별 흐름)의 것 그대로이고 자리만 옮겼다

export type DataBoardProps = {
  today: string
  /** 고른 날(bit-dashboard AC-605.3) */
  selected: string
  days: readonly DayPayload[]
  source: SummarySource
  honorific: Honorific
  uis: boolean
  ptKey: string | null | undefined
  emptyChip?: string
  emptyText?: string
  emptyNote?: string | null
  /** 날짜 고르기(DateControl) */
  dateLine: ReactNode
  /** 숫자 카드 아래 Q 띠(RuleAlert place="below"). 없으면 그 자리가 없다 */
  rules?: ReactNode
  /** 오른쪽 칸 무상 수리 카드(WarrantyNotice look="card") */
  notice?: ReactNode
  /** 하루 분석 줄 끝 매출 카드의 값(spec dash-money REQ-18703) */
  money: Pick<SalesCardProps, 'sales' | 'bitSales' | 'waiting'>
  /** 환자 수 추이 카드의 "통계에서 보기"를 그리나(통계 탭이 숨겨진 계정이면 거짓, ui-mockb AC-17204.1). 없으면 그린다. 매출 카드도 같다(dash-money AC-18704.5) */
  statsLink?: boolean
}

export function DataBoard({ today, selected, days, source, honorific, uis, ptKey, emptyChip, emptyText, emptyNote, dateLine, rules, notice, money, statsLink = true }: DataBoardProps) {
  const flow = useFlow(today, source)
  return (
    <>
      <DailySection
        rise={RISE.daily}
        today={today}
        day={selected}
        source={source}
        emptyChip={emptyChip}
        emptyText={emptyText}
        emptyNote={emptyNote}
        ptKey={ptKey}
        uis={uis}
        dateLine={dateLine}
        sales={statsLink ? <SalesCard today={today} day={selected} {...money} /> : undefined}
      />
      <RxGroupSection today={today} day={selected} days={days} groups={source.kind === 'data' ? source.groups : []} ptKey={ptKey} uis={uis} />
      {rules}
      <div data-part="board" className="mt-5.25 flex items-start gap-4.25 max-md:flex-col max-md:items-stretch">
        <div data-part="main" className="flex min-w-0 flex-[1.67] flex-col gap-4.25">
          {/* key: 날짜를 바꾸면 복사 결과 표시가 다른 날 문장에 남지 않는다. 등장(590ms)은 감싼 칸이 준다 */}
          <div {...riseAt(RISE.report)}>
            <ReportBlock key={selected} today={today} days={days} selected={selected} uis={uis} />
          </div>
          <FlowTrendCard state={flow} statsLink={statsLink} />
        </div>
        <div data-part="side" className="flex min-w-0 flex-1 flex-col gap-4.25 empty:hidden">
          {/* 재고 칸(inventory AC-7512.4): 날짜와 상관없이 그대로다(다시 읽지 않는다). 알림이 없으면 그리지 않는다 */}
          <InventoryAlertCard today={today} side />
          {notice}
          {/* 고시·공지 칸(notices AC-7422.2): 숫자가 있는 화면에만 놓는다 */}
          <NoticesCard side />
        </div>
      </div>
      {days.length > 0 && (
        <div className="mt-4.25" {...riseAt(RISE.rest(REST.ai))}>
          <AiBrief today={today} honorific={honorific} />
        </div>
      )}
      <FlowMoreCards state={flow} uis={uis} />
    </>
  )
}
