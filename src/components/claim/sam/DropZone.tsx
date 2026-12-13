import type { ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ReadSpin } from '@/components/dashboard/live/ReadStatus'
import { useFileDrop } from '@/components/erp/uis/useFileDrop'
import { ds } from '@/components/ui/classes'

// 파일 놓는 자리(AC-13005.2). 모양은 ERP 마감 의사랑 칸(UisListPanel)과 같다: canvas 바탕 안에 점선 자리 하나

type Props = {
  label: string
  /** 고르기 창에 보일 확장자. 빈 글이면 가리지 않는다 */
  accept: string
  busy: boolean
  busyText: string
  dropText: string
  pickText: string
  onFiles(files: File[]): void
  children?: ReactNode
}

export function DropZone({ label, accept, busy, busyText, dropText, pickText, onFiles, children }: Props) {
  const { dragging, zone, openPicker } = useFileDrop(busy, onFiles, accept)
  return (
    <section aria-label={label} className="grid min-w-0 gap-4 rounded-control bg-canvas px-5 py-4" {...zone}>
      {children}
      <div
        className={`flex min-h-24 flex-wrap items-center justify-center gap-x-4 gap-y-3 rounded-control border border-dashed p-4 text-body ${
          dragging ? 'border-accent bg-accent-soft text-accent-strong' : 'border-line-strong bg-surface text-ink-2'
        }`}
      >
        {busy ? (
          <p role="status" className="flex items-center gap-2">
            <ReadSpin />
            {busyText}
          </p>
        ) : (
          <>
            <Icon name="doc" size={28} className="shrink-0" />
            <span>{dragging ? '여기에 놓아요' : dropText}</span>
            <button type="button" className={ds.button.primary} onClick={openPicker}>
              <Icon name="upload" className="shrink-0" />
              {pickText}
            </button>
          </>
        )}
      </div>
    </section>
  )
}
