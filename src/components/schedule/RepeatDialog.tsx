'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { keepTabInside, useEscape, useReturnFocus } from '@/components/library/dialogBits'
import { scopeHints } from '@/lib/schedule/text'
import type { ScheduleErrorKind } from '@/lib/storage/schedule'
import type { ChangeScope, Occurrence } from '@/types/schedule'
import { DELETE_ERRORS } from './DeleteDialog'
import { look, SAVE_ERRORS } from './EventForm'

// 반복 일정 확인 창 (spec schedule REQ-10109 AC-10109.6·REQ-10110 AC-10110.3, design.md 6절 RepeatDialog, 승인 시안 ?s=repeat·repeat-del dlgHtml).
// h2 '반복 일정을 어디까지 바꿀까요?'|'…지울까요?' · ''{제목}' · {반복 글}' · 고르기 둘(처음 '이 일정만') · [취소] [저장](주 단추)|[지우기](빨간 글자).
// 글은 lib/schedule scopeHints(과/와 포함). 초점은 [취소]에서 시작하고 Tab은 창 안에서만 돈다. [취소]·뒤 흐림·Esc는 onCancel.
// 저장·지우기는 이 창이 하지 않는다 — 고른 범위를 onConfirm으로 넘긴다. 바쁠 때는 고르기·[취소]가 잠기고 실패 종류(error)는 단추 줄 위 빨간 글

type RepeatDialogProps = {
  occ: Occurrence
  act: 'edit' | 'delete'
  busy: boolean
  error: ScheduleErrorKind | null
  onConfirm(scope: ChangeScope): void
  onCancel(): void
}

export function RepeatDialog({ occ, act, busy, error, onConfirm, onCancel }: RepeatDialogProps) {
  const ids = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const [scope, setScope] = useState<ChangeScope>('one')
  const hints = scopeHints(occ, act)
  const remove = act === 'delete'

  useReturnFocus()
  useEscape(onCancel, busy)
  useEffect(() => {
    cancelRef.current?.focus()
  }, [])

  const cancel = () => {
    if (!busy) onCancel()
  }
  const confirm = () => {
    if (!busy) onConfirm(scope)
  }
  const option = (value: ChangeScope, label: string, hint: string) => (
    <label className="flex cursor-pointer items-start gap-2.5">
      <input
        type="radio"
        name={`${ids}-scope`}
        value={value}
        checked={scope === value}
        disabled={busy}
        onChange={() => setScope(value)}
        className={`mt-0.75 size-4 shrink-0 cursor-pointer appearance-none rounded-full border border-line-strong bg-surface checked:border-5 checked:border-accent disabled:cursor-not-allowed ${look.focusRing}`}
      />
      <span>
        <span className="block font-medium text-ink">{label}</span>
        <span className="mt-0.5 block text-caption text-muted">{hint}</span>
      </span>
    </label>
  )

  return (
    <>
      <div data-scrim="dialog" aria-hidden="true" onClick={cancel} className={look.dialogScrim} />
      <div role="alertdialog" aria-modal="true" aria-labelledby={`${ids}-title`} tabIndex={-1} onKeyDown={keepTabInside} className={look.dialog}>
        <h2 id={`${ids}-title`} className={look.dialogTitle}>
          {hints.title}
        </h2>
        <p className="text-small text-muted">{hints.sub}</p>
        <div role="radiogroup" aria-labelledby={`${ids}-title`} className="mt-1 grid gap-3">
          {option('one', '이 일정만', hints.one)}
          {option('future', '앞으로 모두', hints.future)}
        </div>
        {error && (
          <p role="alert" className={look.fieldError}>
            {(remove ? DELETE_ERRORS : SAVE_ERRORS)[error]}
          </p>
        )}
        <div className={look.dialogFoot}>
          <button ref={cancelRef} type="button" className={look.button} disabled={busy} onClick={cancel}>
            취소
          </button>
          <button type="button" className={remove ? look.danger : look.primary} aria-busy={busy || undefined} onClick={confirm}>
            {remove ? '지우기' : '저장'}
          </button>
        </div>
      </div>
    </>
  )
}
