'use client'

import { useEffect, useRef, useState } from 'react'
import { Icon } from '@/components/common/Icon'

// 공용 알림 띠 (ui-mockb REQ-17201 AC-17201.5, design.md §4, 시안 #toast): 화면 아래 34px 가운데에 글 한 줄과 ✓(성공) · i(정보) 그림.
// 2.1초(길게 읽어야 하는 실패 글은 놓는 자리가 준 ms) 뒤 스스로 사라지고 onDone을 한 번 부른다. 같은 글을 다시 띄우려면 놓는 자리가 key를 바꿔 새로 그린다.
// 나타남 · 그림 톡은 globals.css의 [data-toast] · [data-toast] [data-pop](움직임을 켠 기기만), 그림자도 [data-toast]가 준다
export const TOAST_MS = 2100

type ToastProps = {
  text: string
  tone?: 'ok' | 'info'
  /** 떠 있는 시간. 옛 화면이 실패 글에 더 긴 읽을 시간을 주던 곳만 넘긴다(AC-17210.1 — 기능 그대로) */
  ms?: number
  onDone?: () => void
}

export function Toast({ text, tone = 'ok', ms = TOAST_MS, onDone }: ToastProps) {
  // 사라진 글. 글이 바뀌면 다시 보인다(effect 안에서 상태를 되돌리지 않는다)
  const [doneText, setDoneText] = useState<string | null>(null)
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  })

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDoneText(text)
      done.current?.()
    }, ms)
    return () => window.clearTimeout(timer)
  }, [text, ms])

  if (doneText === text) return null
  const ok = tone === 'ok'
  return (
    <div
      role="status"
      aria-live="polite"
      data-toast=""
      className="fixed inset-x-0 bottom-8.5 max-md:bottom-[calc(var(--phone-bar)+16px)] z-60 mx-auto flex w-fit max-w-[calc(100%-32px)] items-center gap-2 rounded-toast border border-toast-edge bg-toast-bg px-5.25 py-3.25 text-body font-medium text-ink"
    >
      <span data-pop="" data-icon={ok ? 'check' : 'info'} className={`inline-flex shrink-0 ${ok ? 'text-positive' : 'text-warning'}`}>
        <Icon name={ok ? 'check' : 'info'} />
      </span>
      {text}
    </div>
  )
}
