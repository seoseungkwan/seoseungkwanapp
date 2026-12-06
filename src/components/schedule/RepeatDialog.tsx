'use client'

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useEscape, useReturnFocus } from '@/components/library/dialogBits'
import { scopeHints } from '@/lib/schedule/text'
import type { ScheduleErrorKind } from '@/lib/storage/schedule'
import type { ChangeScope, Occurrence } from '@/types/schedule'
import { DELETE_ERRORS } from './DeleteDialog'
import { look, SAVE_ERRORS } from './EventForm'

// 반복 일정 확인 창 (spec schedule REQ-10109 AC-10109.6·REQ-10110 AC-10110.3, design.md 6절 RepeatDialog, 승인 시안 ?s=repeat·repeat-del dlgHtml).
// h2 '반복 일정을 어디까지 바꿀까요?'|'…지울까요?' · ''{제목}' · {반복 글}' · 고르기 둘(처음 '이 일정만') · [취소] [저장](주 단추)|[지우기](빨간 글자).
// 글은 lib/schedule scopeHints(과/와 포함). 초점은 [취소]에서 시작하고 Tab은 창 안에서만 돈다(고른 고르기가 맨 앞 — keepTabInRadios). [취소]·뒤 흐림·Esc는 onCancel.
// 저장·지우기는 이 창이 하지 않는다 — 고른 범위를 onConfirm으로 넘긴다. 바쁠 때는 고르기·[취소]가 잠기고 실패 종류(error)는 단추 줄 위 빨간 글

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

const isRadio = (el: Element): el is HTMLInputElement => el instanceof HTMLInputElement && el.type === 'radio'

/**
 * 창 안에서만 Tab이 돈다(끝에서 Tab이면 처음으로, 처음에서 Shift+Tab이면 끝으로).
 * 브라우저는 고르기 묶음(같은 name 라디오)에서 고른 하나에만 Tab이 멈추므로, 고른 것이 있는 묶음의 고르지 않은 라디오는 맨 앞·맨 끝 계산에서 뺀다.
 * (dialogBits keepTabInside는 라디오 둘 중 첫째를 맨 앞으로 봐서 '앞으로 모두'를 고른 채 Shift+Tab이면 창 밖으로 나간다 — 공용 조각은 고치지 않는다)
 */
function keepTabInRadios(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'Tab') return
  const all = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => !el.hidden)
  const picked = new Set(all.filter((el) => isRadio(el) && el.checked).map((el) => (el as HTMLInputElement).name))
  const items = all.filter((el) => !(isRadio(el) && !el.checked && picked.has(el.name)))
  const first = items[0]
  const last = items[items.length - 1]
  if (!first || !last) return
  const active = document.activeElement
  if (event.shiftKey && (active === first || active === event.currentTarget)) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && (active === last || active === event.currentTarget)) {
    event.preventDefault()
    first.focus()
  }
}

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
      <div role="alertdialog" aria-modal="true" aria-labelledby={`${ids}-title`} tabIndex={-1} onKeyDown={keepTabInRadios} className={look.dialog}>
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
