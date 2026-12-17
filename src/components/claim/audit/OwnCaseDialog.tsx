'use client'

import { useId, useState, type FormEvent } from 'react'
import { Dialog } from '@/components/consulting/parts/Dialog'
import { ds } from '@/components/ui/classes'
import { CASE_GROUPS, type CaseGroup } from '@/lib/audit/cases'
import { caseProblem, MAX, NEW_CASE, newId } from '@/lib/audit/own'
import type { OwnCase } from '@/types/auditOwn'
import { INPUT } from './DocsTab'
import { Field } from './OwnItemDialog'

// 사례 더하기 · 고치기 창(specs/audit-own REQ-15605, 시안 ?s=case-put)

const AREA = `${INPUT} w-full px-3 py-2 text-body`

export function OwnCaseDialog({ item, onSave, onClose }: { item: OwnCase | null; onSave(next: OwnCase): void; onClose(): void }) {
  const [draft, setDraft] = useState<OwnCase>(item ?? NEW_CASE)
  const [error, setError] = useState<string | null>(null)
  const id = useId()
  const set = (more: Partial<OwnCase>) => {
    setDraft({ ...draft, ...more })
    setError(null)
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const { title, text, check, where } = draft
    const next: OwnCase = { ...draft, id: item?.id ?? newId('case-'), title: title.trim(), text: text.trim(), check: check.trim(), where: where.trim() }
    const wrong = caseProblem(next)
    setError(wrong)
    if (!wrong) onSave(next)
  }
  return (
    <Dialog
      title={item ? '사례 고치기' : '사례 더하기'}
      width="form"
      onClose={onClose}
      footer={
        <>
          <p className="mr-auto text-small text-muted">우리 의원에만 저장해요.</p>
          <button type="button" className={ds.button.secondary} onClick={onClose}>
            취소
          </button>
          <button type="submit" form={id} className={ds.button.primary}>
            {item ? '저장' : '더하기'}
          </button>
        </>
      }
    >
      <form id={id} onSubmit={submit} className="flex flex-col gap-4">
        <Field label="묶음" id={`${id}-group`}>
          <select id={`${id}-group`} className={`${INPUT} h-11 w-48 px-3 text-body`} value={draft.group} onChange={(event) => set({ group: event.target.value as CaseGroup })}>
            {CASE_GROUPS.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="제목" id={`${id}-title`}>
          <input id={`${id}-title`} type="text" maxLength={MAX.title} className={ds.input} value={draft.title} onChange={(event) => set({ title: event.target.value })} />
        </Field>
        <Field label="무슨 일" id={`${id}-text`}>
          <textarea id={`${id}-text`} rows={3} maxLength={MAX.text} className={AREA} value={draft.text} onChange={(event) => set({ text: event.target.value })} />
          <p className={ds.help}>환자 이름, 주민번호, 전화번호는 적지 마세요.</p>
        </Field>
        <Field label="우리가 볼 것" id={`${id}-check`}>
          <textarea id={`${id}-check`} rows={2} maxLength={MAX.check} className={AREA} value={draft.check} onChange={(event) => set({ check: event.target.value })} />
        </Field>
        <Field label="어디서 봤나" id={`${id}-where`}>
          <input id={`${id}-where`} type="text" maxLength={MAX.where} placeholder="안 적어도 돼요" className={ds.input} value={draft.where} onChange={(event) => set({ where: event.target.value })} />
        </Field>
        {error && (
          <p role="alert" className={ds.fieldError}>
            {error}
          </p>
        )}
      </form>
    </Dialog>
  )
}
