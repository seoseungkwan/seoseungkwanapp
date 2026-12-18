'use client'

import { Fragment, useId, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { todayInKorea } from '@/lib/analytics/dates'
import { DOC_GROUPS, DOCS, EMPTY_PREP, MAX_TEXT, NO_DOC, prepProblem } from '@/lib/audit/prep'
import type { DocCheck } from '@/types/auditPrep'
import type { DocsTabProps } from './usePrep'
import type { Saved } from './useSaved'

// '서류 챙기기' 칸(specs/audit-ready REQ-15306, 시안 ?s=docs). 오류 · 체크 · 글 부품은 통보 칸도 함께 쓴다

/** 적는 칸의 모양(높이 · 폭 · 글자 크기는 놓는 자리가 준다) */
export const INPUT = 'min-w-0 rounded-control border border-line-strong bg-surface text-ink tabular-nums placeholder:text-muted not-disabled:hover:border-muted focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-40 aria-invalid:border-negative'

/** loaded: 읽은 값이 있으면 저장이, 없으면 읽기가 실패한 것이다 */
export function SaveAlert({ code, loaded, retry }: Pick<Saved<unknown>, 'code' | 'retry'> & { loaded: boolean }) {
  if (!code) return null
  return (
    <div className="grid justify-items-start gap-3">
      <ErrorCard code={code} />
      <button type="button" className={ds.button.secondary} onClick={retry}>
        {loaded ? '다시 저장' : '다시 불러오기'}
      </button>
    </div>
  )
}

export function Check({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled: boolean; onChange(next: boolean): void }) {
  return (
    <span className={ds.checkboxWrap}>
      <input type="checkbox" aria-label={label} className={ds.checkbox} checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <Icon name="check" className={ds.checkboxMark} />
    </span>
  )
}

/** 자유 글 칸: 칸을 떠날 때 저장한다. 적으면 안 되는 글은 저장하지 않고 칸에 남겨 둔 채 알린다(AC-15306.3) */
export function SaveText({ label, value, placeholder, disabled, className, onSave }: { label: string; value: string; placeholder?: string; disabled: boolean; className: string; onSave(next: string): void }) {
  const [typing, setTyping] = useState<string | null>(null)
  const id = useId()
  const problem = typing === null ? null : prepProblem(typing)
  const leave = () => {
    if (typing === null || problem) return
    setTyping(null)
    if (typing.trim() !== value) onSave(typing.trim())
  }
  return (
    <>
      <input
        type="text"
        aria-label={label}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? id : undefined}
        className={`${INPUT} ${className}`}
        value={typing ?? value}
        maxLength={MAX_TEXT}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(event) => setTyping(event.target.value)}
        onBlur={leave}
      />
      {problem && (
        <span id={id} role="alert" className={ds.fieldError}>
          {problem}
        </span>
      )}
    </>
  )
}

export function DocsTab({ prep: state }: DocsTabProps) {
  const today = todayInKorea()
  const off = state.prep === null
  const { docs } = state.prep ?? EMPTY_PREP
  const ready = DOCS.filter((doc) => docs[doc.id]?.ok).length
  const set = (id: string, next: (doc: DocCheck) => DocCheck) => state.change((now) => ({ ...now, docs: { ...now.docs, [id]: next(now.docs[id] ?? NO_DOC) } }))
  const dayText = (day: string) => `${day.slice(0, 4) === today.slice(0, 4) ? '' : `${day.slice(0, 4)}년 `}${Number(day.slice(5, 7))}월 ${Number(day.slice(8))}일`
  return (
    <div className="flex flex-col gap-4">
      <SaveAlert code={state.code} loaded={state.prep !== null} retry={state.retry} />
      <section aria-label="서류 챙기기" className={ds.panel}>
        <div className="px-5 py-4">
          <h2 className={ds.panelTitle}>{off ? `챙길 서류 ${DOCS.length}가지` : `${DOCS.length}가지 중 ${ready}가지를 챙겼어요`}</h2>
          <p className="text-small text-muted">앞의 다섯 가지는 복지부가 실사 때 보내는 서류 제출요구서에 적힌 것이에요. 청구 서류는 5년 동안 보관해야 해요.</p>
        </div>
        <div className={`${ds.table.wrap} border-t border-line`}>
          <table className={ds.table.table}>
            <thead>
              <tr>
                {['챙김', '서류', '언제 것', '있는 곳', '확인한 날'].map((head) => (
                  <th key={head} className={ds.table.th}>
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {DOC_GROUPS.map((group) => (
                <Fragment key={group.id}>
                  <tr>
                    <th colSpan={5} className="h-9 border-b border-line bg-canvas px-5 text-left font-semibold text-ink-2">
                      {group.name}
                    </th>
                  </tr>
                  {DOCS.filter((item) => item.group === group.id).map(({ id, name, when }) => {
                    const doc = docs[id] ?? NO_DOC
                    return (
                      <tr key={id} className={ds.table.row}>
                        <td className={ds.table.td}>
                          <Check label={`${name} 챙김`} checked={doc.ok} disabled={off} onChange={(ok) => set(id, (now) => ({ ...now, ok, day: ok ? today : '' }))} />
                        </td>
                        <td className={`${ds.table.td} font-semibold`}>{name}</td>
                        <td className={ds.table.tdSub}>{when}</td>
                        <td className={`${ds.table.td} w-full`}>
                          <SaveText
                            label={`${name} 있는 곳`}
                            value={doc.place}
                            placeholder="어디 있는지 적어 두세요"
                            disabled={off}
                            className="h-8 w-full px-3 text-small"
                            onSave={(place) => set(id, (now) => ({ ...now, place, day: place || now.ok ? today : '' }))}
                          />
                        </td>
                        <td className={ds.table.tdSub}>{doc.day ? dayText(doc.day) : <span className="text-muted">아직</span>}</td>
                      </tr>
                    )
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
