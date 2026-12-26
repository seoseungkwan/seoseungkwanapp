'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { addDays, diffDays, monthOf } from '@/lib/analytics/dates'
import { BASIS, DONTS, EMPTY_PREP, FIELD_STEPS, KNOWS, LAWYER, periodProblem, SELF_STEPS, type StepGo } from '@/lib/audit/prep'
import type { AuditPrep, NoticeField, NoticeSelf } from '@/types/auditPrep'
import { Check, INPUT, SaveAlert, SaveText } from './DocsTab'
import type { NoticeTabProps } from './usePrep'

// '통보 받았을 때' 칸(specs/audit-ready REQ-15307, 시안 ?s=notice · notice-self).
// 차트를 고치게 돕는 것은 두지 않는다. 하지 말 것 · 근거 · 변호사 글은 저장한 값을 못 읽어도 늘 보인다(AC-15307.4)

type Notice = AuditPrep['notice']
const KINDS: readonly { kind: Notice['kind']; name: string }[] = [
  { kind: 'field', name: '현지조사(실사)' },
  { kind: 'self', name: '자율점검' },
]
const FIELD = 'grid gap-1 text-small text-muted'
const COUNT = 'ml-auto text-title font-semibold text-ink'

const startText = (start: string, today: string) => {
  const left = diffDays(today, start)
  if (left === 0) return '오늘 조사를 시작해요'
  return left > 0 ? `조사까지 ${left}일` : `조사를 시작한 지 ${-left}일 지났어요`
}
const dueText = (got: string) => {
  const due = addDays(got, 30)
  return `${Number(due.slice(5, 7))}월 ${Number(due.slice(8))}일까지 내기 (30일)`
}

/** 날짜 · 달 칸: 칸을 떠날 때 저장한다. 덜 적었거나 못 쓰는 값이면 전 값으로 돌아간다 */
function SaveDate({ type, label, value, max, disabled, onSave }: { type: 'date' | 'month'; label: string; value: string; max: string; disabled: boolean; onSave(next: string): void }) {
  const [typing, setTyping] = useState<string | null>(null)
  const leave = (input: HTMLInputElement) => {
    if (typing === null) return
    setTyping(null)
    if (input.validity.valid && typing !== value) onSave(typing)
  }
  return (
    <input
      type={type}
      aria-label={label}
      className={`${INPUT} h-9 w-39 px-2 text-body`}
      value={typing ?? value}
      min={type === 'date' ? '2000-01-01' : '2000-01'}
      max={max}
      disabled={disabled}
      onChange={(event) => setTyping(event.target.value)}
      onBlur={(event) => leave(event.currentTarget)}
    />
  )
}

function GoButton({ name, to, open }: StepGo & { open(to: Exclude<StepGo['to'], 'contacts'>): void }) {
  if (to === 'contacts') {
    return (
      <Link href="/contacts" className={`${ds.button.secondarySmall} no-underline`}>
        {name}
      </Link>
    )
  }
  return (
    <button type="button" className={ds.button.secondarySmall} onClick={() => open(to)}>
      {name}
    </button>
  )
}

export function NoticeTab({ prep: state, today, go }: NoticeTabProps) {
  const off = state.prep === null
  const { kind, field, self } = (state.prep ?? EMPTY_PREP).notice
  const { done } = kind === 'field' ? field : self
  const steps = kind === 'field' ? FIELD_STEPS : SELF_STEPS

  const change = (next: (now: Notice) => Notice) => state.change((now) => ({ ...now, notice: next(now.notice) }))
  const setField = (part: Partial<NoticeField>) => change((now) => ({ ...now, field: { ...now.field, ...part } }))
  const setSelf = (part: Partial<NoticeSelf>) => change((now) => ({ ...now, self: { ...now.self, ...part } }))
  const tick = (id: string, on: boolean) =>
    change((now) => {
      const rest = now[kind].done.filter((item) => item !== id)
      return { ...now, [kind]: { ...now[kind], done: on ? [...rest, id] : rest } }
    })

  /** 기간을 덜 적고 [그 기간 살펴보기]를 눌렀다 */
  const [asked, setAsked] = useState(false)
  const problem = periodProblem(field.from, field.to, today)
  const open = (to: 'risk' | 'drug' | 'docs') => {
    if (to !== 'risk') return go(to)
    setAsked(true)
    if (!problem) go('risk', { from: field.from, to: field.to })
  }

  return (
    <div className="flex flex-col gap-4">
      <SaveAlert code={state.code} loaded={state.prep !== null} retry={state.retry} />
      <div className="flex items-start gap-4 not-print:max-lg:flex-col not-print:max-lg:items-stretch">
        <section aria-label="할 일" className={`${ds.panel} flex-1`}>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-4">
            <h2 className={ds.panelTitle}>어떤 통보를 받으셨나요</h2>
            <div role="group" aria-label="받은 통보" className={ds.segment.group}>
              {KINDS.map((item) => (
                <button key={item.kind} type="button" aria-pressed={kind === item.kind} disabled={off} onClick={() => change((now) => ({ ...now, kind: item.kind }))} className={`${ds.segment.button} ${kind === item.kind ? ds.segment.on : ds.segment.off}`}>
                  {item.name}
                </button>
              ))}
            </div>
          </div>
          {kind === 'field' ? (
            <div key="field" className="flex flex-wrap items-end gap-x-5 gap-y-3 px-5 pb-4">
              <label className={FIELD}>
                전화 · 팩스 받은 날
                <SaveDate type="date" label="전화 · 팩스 받은 날" value={field.got} max="2099-12-31" disabled={off} onSave={(got) => setField({ got })} />
              </label>
              <label className={FIELD}>
                조사 시작하는 날
                <SaveDate type="date" label="조사 시작하는 날" value={field.start} max="2099-12-31" disabled={off} onSave={(start) => setField({ start })} />
              </label>
              <div className={FIELD}>
                조사하는 진료 기간
                <span className="flex items-center gap-2">
                  <SaveDate type="month" label="조사하는 진료 기간 첫 달" value={field.from} max={monthOf(today)} disabled={off} onSave={(from) => setField({ from })} />
                  ~
                  <SaveDate type="month" label="조사하는 진료 기간 끝 달" value={field.to} max={monthOf(today)} disabled={off} onSave={(to) => setField({ to })} />
                </span>
              </div>
              {field.start && <p className={COUNT}>{startText(field.start, today)}</p>}
              {problem && (asked || (field.from && field.to)) && (
                <p role="alert" className={`w-full ${ds.fieldError}`}>
                  {problem}
                </p>
              )}
            </div>
          ) : (
            <div key="self" className="flex flex-wrap items-end gap-x-5 gap-y-3 px-5 pb-4">
              <label className={FIELD}>
                통보서 받은 날
                <SaveDate type="date" label="통보서 받은 날" value={self.got} max="2099-12-31" disabled={off} onSave={(got) => setSelf({ got })} />
              </label>
              <label className={FIELD}>
                점검할 항목
                <SaveText label="점검할 항목" value={self.item} disabled={off} className="h-9 w-80 px-3 text-body" onSave={(item) => setSelf({ item })} />
              </label>
              {self.got && <p className={COUNT}>{dueText(self.got)}</p>}
            </div>
          )}
          <ul className="list-none">
            {steps.map((step, index) => (
              <li key={`${kind}-${step.id}`}>
                {step.when !== steps[index - 1]?.when && <p className="border-t border-line bg-canvas px-5 py-2 text-small font-semibold text-ink-2">{step.when}</p>}
                <div className="flex items-center gap-3 border-t border-line px-5 py-3">
                  <Check label={step.title} checked={done.includes(step.id)} disabled={off} onChange={(on) => tick(step.id, on)} />
                  <div className="min-w-0 flex-1">
                    <p className={`text-body ${done.includes(step.id) ? 'text-muted' : 'font-semibold text-ink'}`}>{step.title}</p>
                    <p className="text-small text-muted">{step.text}</p>
                  </div>
                  {step.go && <GoButton {...step.go} open={open} />}
                </div>
              </li>
            ))}
          </ul>
        </section>
        <aside className="grid w-95 not-print:max-lg:w-full shrink-0 gap-4">
          <section aria-label="이것만은 하지 마세요" className={ds.panel}>
            <h2 className={`${ds.panelTitle} px-5 py-4`}>이것만은 하지 마세요</h2>
            <ul className="grid list-none gap-3 px-5 pb-4">
              {DONTS.map((item) => (
                <li key={item.title} className="flex items-start gap-2">
                  <Icon name="x" className="mt-1 shrink-0 text-negative" />
                  <div>
                    <p className="text-body text-ink">{item.title}</p>
                    <p className="text-small text-muted">{item.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
          {kind === 'field' && (
            <section aria-label="알아 두면 좋은 것" className={ds.panel}>
              <h2 className={`${ds.panelTitle} px-5 py-4`}>알아 두면 좋은 것</h2>
              <ul className="grid list-none gap-3 px-5 pb-4">
                {KNOWS.map((item) => (
                  <li key={item.title}>
                    <p className="text-body text-ink">{item.title}</p>
                    {item.text && <p className="text-small text-muted">{item.text}</p>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div className="grid gap-1 text-small">
            <p className="text-ink-2">{LAWYER}</p>
            <p className="text-muted">{BASIS[kind]}</p>
          </div>
        </aside>
      </div>
    </div>
  )
}
