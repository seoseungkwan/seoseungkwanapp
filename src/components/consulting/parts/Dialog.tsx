'use client'

import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { keepTabInside, useEscape, useReturnFocus } from '@/components/library/dialogBits'
import { ds } from '@/components/ui/classes'

// 컨설팅 창(과제 · 방문 · 비용 적기, 지우기 확인). 바깥을 눌러도 닫히지 않는다(적은 글이 사라지지 않게) — [닫기] · Esc로만.
// 저장하는 중(busy)에는 닫히지 않는다. 열면 첫 칸에, 닫으면 누른 단추에 초점

const WIDTH = { md: 'w-128', lg: 'w-160', form: 'w-180', xl: 'w-240' } as const

export function Dialog({ title, onClose, busy = false, width = 'lg', children, footer }: { title: string; onClose: () => void; busy?: boolean; width?: keyof typeof WIDTH; children: ReactNode; footer?: ReactNode }) {
  const headingId = useId()
  const box = useRef<HTMLDivElement>(null)
  useReturnFocus()
  useEscape(onClose, busy)
  useEffect(() => {
    const first = box.current?.querySelector<HTMLElement>('input:not([type=hidden]), textarea, select')
    ;(first ?? box.current)?.focus()
  }, [])
  return (
    <>
      <div data-scrim aria-hidden="true" className={`fixed inset-0 z-40 ${ds.tone.scrim}`} />
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        tabIndex={-1}
        onKeyDown={keepTabInside}
        className={`fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100vh-32px)] max-w-[calc(100%-32px)] -translate-x-1/2 -translate-y-1/2 flex-col ${WIDTH[width]} ${ds.layer}`}
      >
        <div className="flex items-center justify-between gap-3 px-6 pt-5">
          <h2 id={headingId} className="text-subtitle font-semibold wrap-anywhere text-ink">
            {title}
          </h2>
          <button type="button" aria-label="닫기" disabled={busy} onClick={onClose} className={`inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-control text-muted hover:bg-canvas hover:text-ink disabled:opacity-40 ${ds.focusRing}`}>
            <Icon name="x" />
          </button>
        </div>
        <div className="grid min-h-0 gap-4 overflow-y-auto px-6 py-4">{children}</div>
        {footer ? <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-6 py-4">{footer}</div> : null}
      </div>
    </>
  )
}
