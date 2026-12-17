'use client'

import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import { CASE_GROUPS, CASES, sourceOf, type AuditCase, type CaseGroup } from '@/lib/audit/cases'
import { MAX_CASES } from '@/lib/audit/own'
import type { AuditTab, AuditView } from '@/types/audit'
import type { OwnCase } from '@/types/auditOwn'
import { SaveAlert } from './DocsTab'
import { OwnCaseDialog } from './OwnCaseDialog'
import { Removed } from './OwnPart'
import { useOwnList, type OwnState } from './useOwn'

// '실사 사례' 칸(specs/audit-ready REQ-15308, 시안 ?s=cases): 다른 의원이 실제로 걸린 일과 우리 의원 건수.
// 원장이 적어 둔 사례가 맨 위다(specs/audit-own REQ-15605)

type OursProps = { view: AuditView | null; openRule(ruleId: string): void; go(tab: AuditTab): void }
export type CasesTabProps = OursProps & { own: OwnState; readOnly: boolean }
type Picked = CaseGroup | 'own' | null

/** 주사약 수량은 점검 규칙이 아니라 '주사약 맞추기' 칸이 본다 */
const DRUG_RULE = 'CL-16'
const FILTERS: readonly { id: Picked; name: string }[] = [{ id: null, name: '모두' }, { id: 'own', name: '내가 더한 것' }, ...CASE_GROUPS]
const CELL = 'border-b border-line px-3 py-3 align-top text-ink-2 first:pl-5 last:pr-5'

/** 살펴보지 않았거나 돌지 않은 규칙은 아무 말도 하지 않는다(AC-15308.2) */
function Ours({ item, view, openRule, go }: OursProps & { item: AuditCase }) {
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

const groupName = (id: CaseGroup) => CASE_GROUPS.find((group) => group.id === id)?.name

export function CasesTab({ own, readOnly, ...props }: CasesTabProps) {
  const [picked, setPicked] = useState<Picked>(null)
  const mine = useOwnList(own, 'cases')
  /** 열린 창. item이 null이면 새로 더한다 */
  const [editing, setEditing] = useState<{ item: OwnCase | null } | null>(null)
  const off = readOnly || own.value === null
  const full = mine.list.length >= MAX_CASES
  const shown = mine.list.filter((item) => picked === null || picked === 'own' || item.group === picked)
  return (
    <div className="flex flex-col items-start gap-4">
      <SaveAlert code={own.code} loaded={own.value !== null} retry={own.retry} />
      <div className="flex w-full flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="사례 묶음" className={ds.segment.group}>
          {FILTERS.map((group) => (
            <button key={group.name} type="button" aria-pressed={picked === group.id} onClick={() => setPicked(group.id)} className={`${ds.segment.button} ${picked === group.id ? ds.segment.on : ds.segment.off}`}>
              {group.name}
            </button>
          ))}
        </div>
        <button type="button" className={ds.button.secondary} disabled={off || full} onClick={() => setEditing({ item: null })}>
          사례 더하기
        </button>
      </div>
      {full && <p className="text-small text-warning">사례는 {MAX_CASES}개까지 더할 수 있어요. 더 넣으려면 안 쓰는 것을 빼 주세요.</p>}
      {mine.removed && <Removed text={`'${mine.removed.title}' 사례를 뺐어요.`} onRestore={mine.restore} />}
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
              {shown.map((item) => (
                <tr key={item.id} className={ds.table.row}>
                  <td className={`${CELL} whitespace-nowrap`}>{groupName(item.group)}</td>
                  <td className={`${CELL} w-3/5`}>
                    <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
                      {item.title}
                      <span className={ds.chip.accent}>내가 더함</span>
                    </p>
                    <p className="mt-1 whitespace-pre-line">{item.text}</p>
                    {item.where && <p className="mt-1 text-muted">{item.where}</p>}
                  </td>
                  <td className={`${CELL} w-2/5 whitespace-pre-line`}>{item.check}</td>
                  <td className={`${CELL} whitespace-nowrap`}>
                    <div className="flex gap-2">
                      <button type="button" className={ds.button.secondarySmall} disabled={off} onClick={() => setEditing({ item })}>
                        고치기
                      </button>
                      <button type="button" className={ds.button.secondarySmall} disabled={off} onClick={() => mine.remove(item)}>
                        빼기
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {picked === 'own' && shown.length === 0 && (
                <tr>
                  <td colSpan={4} className={ds.table.emptyRow}>
                    아직 더한 사례가 없어요. [사례 더하기]로 들은 이야기를 적어 두세요.
                  </td>
                </tr>
              )}
              {CASES.filter((item) => picked === null || item.group === picked).map((item) => {
                const source = sourceOf(item)
                return (
                  <tr key={item.id} className={ds.table.row}>
                    <td className={`${CELL} whitespace-nowrap`}>{groupName(item.group)}</td>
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
      {editing && (
        <OwnCaseDialog
          item={editing.item}
          onClose={() => setEditing(null)}
          onSave={(next) => {
            mine.put(editing.item, next)
            setEditing(null)
          }}
        />
      )}
    </div>
  )
}
