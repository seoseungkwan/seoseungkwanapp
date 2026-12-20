'use client'

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { ds } from '@/components/ui/classes'
import type { Application } from '@/lib/auth/admin'

// 의원 삭제 확인 창(spec clinic-remove AC-13604.1). 모양은 가입 승인 확인 창(ConfirmDialog)과 같고, 되돌릴 수 없어
// 의원 이름을 똑같이 적어야 [삭제]가 눌린다. 처음 초점은 이름 칸, Esc = 취소, Tab은 창 안에서만 돈다
export function DeleteClinicDialog({ row, onCancel, onConfirm }: { row: Application; onCancel: () => void; onConfirm: () => void }) {
  const titleId = useId()
  const bodyId = useId()
  const inputId = useId()
  const [typed, setTyped] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const same = typed.trim() === row.name.trim()

  useEffect(() => {
    inputRef.current?.focus()
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onCancel()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onCancel])

  const trapTab = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return
    const first = inputRef.current
    const last = same ? confirmRef.current : cancelRef.current // 막힌 [삭제]에는 초점이 가지 않는다
    const active = document.activeElement
    if (e.shiftKey && (active === first || active === e.currentTarget)) {
      e.preventDefault()
      last?.focus()
    } else if (!e.shiftKey && (active === last || active === e.currentTarget)) {
      e.preventDefault()
      first?.focus()
    }
  }

  return (
    <div className={`fixed inset-0 z-30 flex items-center justify-center ${ds.tone.scrim} p-4`}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
        onKeyDown={trapTab}
        className={`${ds.layer} flex w-full max-w-100 flex-col gap-4 p-6 outline-hidden`}
      >
        <h2 id={titleId} className="text-lead font-semibold text-ink">
          이 의원을 삭제할까요?
        </h2>
        <div className="flex flex-col gap-0.5 rounded-control bg-canvas px-3 py-2">
          <span className="text-body font-semibold text-ink">{row.name}</span>
          <span className="break-all text-small text-ink-2">{`${row.applicantName} · ${row.email}`}</span>
        </div>
        <p id={bodyId} className="text-body text-ink-2">
          로그인 계정과 이 의원이 저장한 자료(통계 · 매출 · 예약 · 직원 · 재고 · 설정 · 사진)가 모두 지워져요. 되돌릴 수 없어요.
        </p>
        <div className={ds.field}>
          <label htmlFor={inputId} className={ds.label}>
            지우려면 의원 이름을 그대로 적어 주세요
          </label>
          <input ref={inputRef} id={inputId} type="text" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} className={ds.input} />
        </div>
        <div className="flex justify-end gap-2">
          <button ref={cancelRef} type="button" onClick={onCancel} className={ds.button.secondary}>
            취소
          </button>
          <button ref={confirmRef} type="button" disabled={!same} onClick={onConfirm} className={ds.button.danger}>
            삭제
          </button>
        </div>
      </div>
    </div>
  )
}
