'use client'

import { useState, type ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { PageHeadline } from '@/components/ui/PageHeadline'
import type { AuditTab } from '@/types/audit'
import { claimHead, ClaimNav } from '../ClaimNav'
import { CasesTab } from './CasesTab'
import { DocsTab } from './DocsTab'
import { DrugTab } from './DrugTab'
import { NoticeTab } from './NoticeTab'
import { RiskTab } from './RiskTab'
import { useAudit } from './useAudit'
import { useOwn } from './useOwn'
import { usePrep } from './usePrep'

// 실사 대비(specs/audit-ready REQ-15301, 시안 docs/mockups/audit-ready): 실사가 나오기 전에 우리가 먼저 보고, 통보를 받으면 할 일을 차례로 본다.
// 안쪽 칸은 숨기기만 한다: 칸을 오가도 살펴본 결과 · 표시 · 저장되지 않은 글이 남는다(AC-15301.1). PC 화면만(폰 전용 모양 없음)

const TABS: readonly { tab: AuditTab; name: string }[] = [
  { tab: 'risk', name: '위험한 곳' },
  { tab: 'drug', name: '주사약 맞추기' },
  { tab: 'docs', name: '서류 챙기기' },
  { tab: 'notice', name: '통보 받았을 때' },
  { tab: 'cases', name: '실사 사례' },
]

export function AuditScreen() {
  const own = useOwn()
  const audit = useAudit(own)
  const prep = usePrep()
  const [tab, setTab] = useState<AuditTab>('risk')
  const [rule, setRule] = useState<string | null>(null)
  const go = (next: AuditTab, period?: { from: string; to: string }) => {
    if (period) audit.setPeriod(period)
    setTab(next)
  }
  const openRule = (ruleId: string) => {
    setRule(ruleId)
    setTab('risk')
  }
  const bodies: Record<AuditTab, ReactNode> = {
    risk: <RiskTab audit={audit} own={own} rule={rule} onRule={setRule} />,
    drug: <DrugTab audit={audit} />,
    docs: <DocsTab prep={prep} />,
    notice: <NoticeTab prep={prep} today={audit.today} go={go} />,
    cases: <CasesTab view={audit.view} own={own} readOnly={audit.readOnly} openRule={openRule} go={go} />,
  }
  return (
    <div className="flex flex-col gap-4">
      <div className={claimHead}>
        <PageHeadline size="compact">청구</PageHeadline>
        <ClaimNav current="/claim/audit" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-body text-ink-2">실사가 나오기 전에 위험한 곳을 우리가 먼저 찾아요. 환자 자료는 이 컴퓨터 안에서만 읽어요.</p>
        <div role="group" aria-label="실사 대비 안 메뉴" className={ds.segment.group}>
          {TABS.map((item) => (
            <button key={item.tab} type="button" aria-pressed={tab === item.tab} onClick={() => setTab(item.tab)} className={`${ds.segment.button} ${tab === item.tab ? ds.segment.on : ds.segment.off}`}>
              {item.name}
            </button>
          ))}
        </div>
      </div>
      {TABS.map((item) => (
        <div key={item.tab} hidden={tab !== item.tab}>
          {bodies[item.tab]}
        </div>
      ))}
    </div>
  )
}
