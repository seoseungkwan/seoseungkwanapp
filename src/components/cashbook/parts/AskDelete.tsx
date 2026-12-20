'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { keepTabInside, useEscape, useReturnFocus } from '@/components/library/dialogBits'
import { ds } from '@/components/ui/classes'
import type { SaveResult } from '@/types/cashbook'

// 지우기 전에 한 번 묻는 창(specs/cashbook AC-13510.3, design.md §6, 시안 askDel: alertdialog 폭 400 · [취소] · [지우기]).
// 지우는 일이라 열리면 초점은 [취소]에 둔다. 바깥을 눌러도 안 닫히고 [취소] · Esc로만 닫힌다.
// 지우는 중에는 닫히지 않고 다시 눌러도 한 번만 보낸다. 되면(ok) 스스로 onClose를 부르고, 안 되면 창을 둔 채 실패 글을 보인다

const FAILED = '지우지 못했어요. 다시 눌러 주세요'

type AskDeleteProps = {
  /** 물음 한 줄. 예: '월세 항목을 지울까요?' */
  title: string
  /** 지우면 어떻게 되는지 */
  text: string
  /** 있으면 이 글의 체크 칸이 생기고(처음엔 꺼짐) 그 값이 onDelete로 간다 */
  check?: string
  onClose(): void
  onDelete(checked: boolean): Promise<SaveResult>
}

export function AskDelete({ title, text, check, onClose, onDelete }: AskDeleteProps) {
  const titleId = useId()
  const textId = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const sending = useRef(false) // 다시 그리기 전에 또 눌러도 막는다
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [checked, setChecked] = useState(false)

  useReturnFocus()
  useEscape(onClose, busy)
  useEffect(() => {
    cancelRef.current?.focus()
  }, [])

  async function confirm() {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setFailed(false)
    const result = await onDelete(checked).catch((): SaveResult => 'failed')
    sending.current = false
    setBusy(false)
    if (result === 'ok') onClose()
    else setFailed(true)
  }

  return (
    <>
      <div data-scrim aria-hidden="true" className={`fixed inset-0 z-40 ${ds.tone.scrim}`} />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
        tabIndex={-1}
        onKeyDown={keepTabInside}
        className={`fixed top-1/2 left-1/2 z-50 max-h-[calc(100vh-32px)] w-100 max-w-[calc(100%-32px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto ${ds.layer}`}
      >
        <div className="px-5 py-4">
          <h2 id={titleId} className="text-subtitle font-semibold wrap-anywhere text-ink">
            {title}
          </h2>
          <p id={textId} className="mt-1 text-small break-keep text-muted">
            {text}
          </p>
          {check ? (
            <label className="mt-3 flex cursor-pointer items-center gap-2 text-small text-ink">
              <span className={ds.checkboxWrap}>
                <input type="checkbox" checked={checked} disabled={busy} onChange={(event) => setChecked(event.target.checked)} className={ds.checkbox} />
                <svg aria-hidden="true" className={ds.checkboxMark} width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="m4 8.5 2.5 2.5 5.5-6" />
                </svg>
              </span>
              {check}
            </label>
          ) : null}
          {failed ? (
            <p role="alert" className="mt-3 text-small font-medium text-negative">
              {FAILED}
            </p>
          ) : null}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-4">
          <button ref={cancelRef} type="button" disabled={busy} onClick={onClose} className={ds.button.secondary}>
            취소
          </button>
          <button type="button" aria-busy={busy || undefined} onClick={() => void confirm()} className={ds.button.danger}>
            지우기
          </button>
        </div>
      </div>
    </>
  )
}
