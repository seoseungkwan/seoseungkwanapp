'use client'

import { useId, type ReactNode } from 'react'
import { Dialog } from '@/components/consulting/parts/Dialog'
import { ds } from '@/components/ui/classes'

// 적어서 저장하는 창(시안 form()): 장부 줄 고치기 · 달마다 나가는 돈 더하기와 고치기 · 치료 추가와 고치기가 같이 쓴다.
// 바깥을 눌러도 안 닫히고 [취소] · [닫기] · Esc로만 닫힌다. 저장하는 동안에는 닫히지 않는다

type EditDialogProps = { title: string; width?: 'md' | 'lg'; busy: boolean; onClose(): void; onSave(form: HTMLFormElement): void; children: ReactNode }

export function EditDialog({ title, width = 'md', busy, onClose, onSave, children }: EditDialogProps) {
  const formId = useId()
  return (
    <Dialog
      title={title}
      width={width}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" disabled={busy} onClick={onClose} className={ds.button.secondary}>
            취소
          </button>
          <button type="submit" form={formId} aria-busy={busy || undefined} className={ds.button.primary}>
            저장
          </button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          onSave(event.currentTarget)
        }}
        className="grid gap-3"
      >
        {children}
      </form>
    </Dialog>
  )
}
