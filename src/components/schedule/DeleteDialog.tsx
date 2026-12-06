'use client'

import { useEffect, useId, useRef } from 'react'
import { keepTabInside, useEscape, useReturnFocus } from '@/components/library/dialogBits'
import { deleteSummary } from '@/lib/schedule/text'
import type { ScheduleErrorKind } from '@/lib/storage/schedule'
import type { Occurrence } from '@/types/schedule'
import { look } from './EventForm'

// 지우기 확인 창 — 반복 아닌 일정 (spec schedule REQ-10110 AC-10110.2, design.md 6절 DeleteDialog, 승인 시안 ?s=delete dlgHtml: alertdialog 폭 400).
// h2 "'{제목}' 일정을 지울까요?" · 날짜(또는 날짜 범위) + ( · 하루 종일 | {HH:MM} – {HH:MM}) · '지우면 되돌릴 수 없어요.' · [취소] [지우기](빨간 글자).
// 초점은 [취소]에서 시작하고 Tab은 창 안에서만 돈다. [취소]·뒤 흐림·Esc는 onCancel(지우는 중에는 아무것도 안 함).
// 지우기는 이 창이 하지 않는다 — onConfirm으로 EventDrawer에 넘기고, 실패 종류(error)를 받아 단추 줄 위 빨간 글로 보인다

/** 지우기 실패 글(requirements.md '화면 글자' — 지우기 실패 둘. 한도(full)는 지우기에서 따로 글이 없어 failed 글) */
export const DELETE_ERRORS: Readonly<Record<ScheduleErrorKind, string>> = {
  failed: '지우지 못했어요. 잠시 뒤 다시 눌러 주세요.',
  offline: '인터넷 연결이 끊겨 지우지 못했어요. 연결을 확인하고 다시 눌러 주세요.',
  full: '지우지 못했어요. 잠시 뒤 다시 눌러 주세요.',
}

type DeleteDialogProps = {
  occ: Occurrence
  busy: boolean
  error: ScheduleErrorKind | null
  onConfirm(): void
  onCancel(): void
}

export function DeleteDialog({ occ, busy, error, onConfirm, onCancel }: DeleteDialogProps) {
  const titleId = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)

  useReturnFocus()
  useEscape(onCancel, busy)
  useEffect(() => {
    cancelRef.current?.focus()
  }, [])

  const cancel = () => {
    if (!busy) onCancel()
  }
  const confirm = () => {
    if (!busy) onConfirm()
  }

  return (
    <>
      <div data-scrim="dialog" aria-hidden="true" onClick={cancel} className={look.dialogScrim} />
      <div role="alertdialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} onKeyDown={keepTabInside} className={look.dialog}>
        <h2 id={titleId} className={look.dialogTitle}>
          {`'${occ.event.title}' 일정을 지울까요?`}
        </h2>
        <p className="text-body text-ink-2">{deleteSummary(occ)}</p>
        <p className="text-small text-muted">지우면 되돌릴 수 없어요.</p>
        {error && (
          <p role="alert" className={look.fieldError}>
            {DELETE_ERRORS[error]}
          </p>
        )}
        <div className={look.dialogFoot}>
          <button ref={cancelRef} type="button" className={look.button} disabled={busy} onClick={cancel}>
            취소
          </button>
          <button type="button" className={look.danger} aria-busy={busy || undefined} onClick={confirm}>
            지우기
          </button>
        </div>
      </div>
    </>
  )
}
