'use client'

import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import { CASE_GROUPS, CASES, sourceOf, type AuditCase, type CaseGroup } from '@/lib/audit/cases'
import type { AuditTab, AuditView } from '@/types/audit'

// '실사 사례' 칸(specs/audit-ready REQ-15308, 시안 ?s=cases): 다른 의원이 실제로 걸린 일과 우리 의원 건수

export type CasesTabProps = { view: AuditView | null; openRule(ruleId: string): void; go(tab: AuditTab): void }

/** 주사약 수량은 점검 규칙이 아니라 '주사약 맞추기' 칸이 본다 */
const DRUG_RULE = 'CL-16'
const FILTERS: readonly { id: CaseGroup | null; name: string }[] = [{ id: null, name: '모두' }, ...CASE_GROUPS]
const CELL = 'border-b border-line px-3 py-3 align-top text-ink-2 first:pl-5 last:pr-5'

/** 살펴보지 않았거나 돌지 않은 규칙은 아무 말도 하지 않는다(AC-15308.2) */
function Ours({ item, view, openRule, go }: CasesTabProps & { item: AuditCase }) {
  const rules = item.rules ?? []
  if (rules.includes(DRUG_RULE)) {
    return (
      <button type="button" className={ds.button.secondarySmall} onClick={() => go('drug')}>
        주사약 맞추기
      </button>
    )
  }
  const ran = rules.filter((id) => view?.ran.includes(id))
  if (ran.length === 0) return null
  const hit = view?.groups.find((group) => ran.includes(group.ruleId) && group.total > 0)
  if (!hit) return <span className="text-muted">살펴본 기간에는 안 나왔어요</span>
  return (
    <button type="button" className={ds.button.secondarySmall} onClick={() => openRule(hit.ruleId)}>
      {`우리 의원 ${hit.total.toLocaleString('ko-KR')}건 보기`}
    </button>
  )
}

export function CasesTab(props: CasesTabProps) {
  const [picked, setPicked] = useState<CaseGroup | null>(null)
  return (
    <div className="flex flex-col items-start gap-4">
      <div role="group" aria-label="사례 묶음" className={ds.segment.group}>
        {FILTERS.map((group) => (
          <button key={group.name} type="button" aria-pressed={picked === group.id} onClick={() => setPicked(group.id)} className={`${ds.segment.button} ${picked === group.id ? ds.segment.on : ds.segment.off}`}>
            {group.name}
          </button>
        ))}
      </div>
      <section aria-label="실사 사례" className={`${ds.panel} w-full`}>
        <div className={ds.table.wrap}>
          <table className={ds.table.table}>
            <thead>
              <tr>
                {['묶음', '무슨 일', '우리가 볼 것', '우리 의원'].map((head) => (
                  <th key={head} className={ds.table.th}>
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {CASES.filter((item) => picked === null || item.group === picked).map((item) => {
                const source = sourceOf(item)
                return (
                  <tr key={item.id} className={ds.table.row}>
                    <td className={`${CELL} whitespace-nowrap`}>{CASE_GROUPS.find((group) => group.id === item.group)?.name}</td>
                    <td className={`${CELL} w-3/5`}>
                      <p className="font-semibold text-ink">{item.title}</p>
                      <p className="mt-1">{item.text}</p>
                      <a href={source.url} target="_blank" rel="noreferrer" className={`mt-1 inline-block rounded-control text-muted underline underline-offset-3 hover:text-ink-2 ${ds.focusRing}`}>
                        {source.text}
                      </a>
                    </td>
                    <td className={`${CELL} w-2/5`}>{item.check}</td>
                    <td className={`${CELL} whitespace-nowrap`}>
                      <Ours {...props} item={item} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
