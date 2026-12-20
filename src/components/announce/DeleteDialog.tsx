'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { keepTabInside, useEscape, useReturnFocus } from '@/components/library/dialogBits'
import { look } from '@/components/library/look'
import type { Announcement } from '@/lib/announce/announce'
import { deleteAnnouncement } from '@/lib/storage/announce'

// 지우기 확인 창 (spec announce REQ-2756 AC-2756.8, design.md 6절 DeleteDialog, 승인 시안 ?s=delete: alertdialog 폭 400).
// 제목 "'{제목}' 공지를 지울까요?" · '모든 의원의 공지사항에서 사라져요.'(+ 파일이 있으면 ' 붙은 파일 {n}개도 함께 지워져요.') · '지우면 되돌릴 수 없어요.'
// 초점은 [취소]에서 시작하고 Tab은 창 안에서만 돈다. [지우기] → deleteAnnouncement(바구니 파일 → 글): 되면 onDone, 실패면 창 그대로 단추 줄 위 E-ANNOUNCE-DELETE-FAILED 카드.
// [취소]·바깥 누름·Esc는 지우지 않고 닫는다(지우는 동안은 기다린다). 창 조각(초점 돌리기·Esc·Tab 가두기)은 자료실 것을 그대로 쓴다

type DeleteDialogProps = {
  item: Announcement
  onDone(): void
  onClose(): void
}

export function DeleteDialog({ item, onDone, onClose }: DeleteDialogProps) {
  const titleId = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const sending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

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
    try {
      await deleteAnnouncement(item)
      sending.current = false
      onDone()
    } catch {
      sending.current = false
      setFailed(true)
      setBusy(false)
    }
  }

  const close = () => {
    if (!sending.current) onClose()
  }
  const files = item.files.length > 0 ? ` 붙은 파일 ${item.files.length}개도 함께 지워져요.` : ''

  return (
    <>
      <div data-scrim aria-hidden="true" onClick={close} className={`fixed inset-0 z-40 ${ds.tone.scrim}`} />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={keepTabInside}
        className={`fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100vh-32px)] w-100 max-w-[calc(100%-32px)] -translate-x-1/2 -translate-y-1/2 gap-3 overflow-y-auto p-6 ${look.layer}`}
      >
        <h2 id={titleId} className="text-subtitle font-semibold wrap-anywhere text-ink">
          {`'${item.title}' 공지를 지울까요?`}
        </h2>
        <p className="text-body text-ink-2">{`모든 의원의 공지사항에서 사라져요.${files}`}</p>
        <p className="text-small text-muted">지우면 되돌릴 수 없어요.</p>
        {failed && <ErrorCard code="E-ANNOUNCE-DELETE-FAILED" />}
        <div className="mt-2 flex flex-wrap justify-end gap-2">
          <button ref={cancelRef} type="button" onClick={close} className={look.button}>
            취소
          </button>
          <button type="button" aria-busy={busy || undefined} onClick={() => void confirm()} className={look.danger}>
            지우기
          </button>
        </div>
      </div>
    </>
  )
}
