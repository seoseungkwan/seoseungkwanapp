'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { keepTabInside } from '@/components/library/dialogBits'
import { ds } from '@/components/ui/classes'
import type { SlideDef } from './Slide'

// 발표 화면(AC-13213.1): 화면 전체를 덮고 한 장씩. ← · → (발표 리모컨의 PageUp · PageDown도) · Esc.
// 브라우저가 전체 화면을 못 열어도(권한 · 사파리) 덮은 화면 그대로 발표할 수 있다

const ZOOM = 1.25 // 빔 · 큰 화면에서 뒷자리도 읽히게 글과 그림을 함께 키운다
const TYPING = new Set(['INPUT', 'SELECT', 'TEXTAREA'])
const STEP: Record<string, number> = { ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1 }

export function Present({ slides, clinicName, onClose }: { slides: readonly SlideDef[]; clinicName: string; onClose: () => void }) {
  const [at, setAt] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const last = slides.length - 1
  const index = Math.min(at, last)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  const go = useCallback(
    (to: number) => {
      setAt(Math.max(0, Math.min(last, to)))
      box.current?.querySelector('[data-slide-body]')?.scrollTo?.({ top: 0 })
    },
    [last],
  )
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const root = document.documentElement
    box.current?.focus()
    let full = false
    root.requestFullscreen?.().then(() => (full = true), () => undefined)
    // 전체 화면에서 Esc는 글쇠로 오지 않고 전체 화면만 풀린다 → 풀리면 발표도 끝낸다
    const changed = () => {
      if (full && document.fullscreenElement === null) close.current()
    }
    document.addEventListener('fullscreenchange', changed)
    return () => {
      document.removeEventListener('fullscreenchange', changed)
      if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined)
      before?.focus?.()
    }
  }, [])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        return close.current()
      }
      if (TYPING.has((event.target as HTMLElement | null)?.tagName ?? '')) return
      const step = STEP[event.key]
      if (step !== undefined) {
        event.preventDefault()
        go(index + step)
      } else if (event.key === 'Home') go(0)
      else if (event.key === 'End') go(last)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [go, index, last])
  const slide = slides[index]
  return (
    <div ref={box} role="dialog" aria-modal="true" aria-label="발표 화면" tabIndex={-1} onKeyDown={keepTabInside} className="fixed inset-0 z-50 flex flex-col bg-st-canvas outline-none">
      <div data-slide-body className="min-h-0 flex-1 overflow-y-auto px-8 py-8">
        <div className="mx-auto flex min-h-full max-w-270 flex-col justify-center" style={{ zoom: ZOOM }}>
          {slide.node}
        </div>
      </div>
      <div className="flex items-center gap-3 border-t border-st-line bg-surface px-6 py-3">
        <p className="text-small text-st-muted">{clinicName}</p>
        <p aria-live="polite" className="ml-auto text-small text-st-ink-2 tabular-nums">
          {slide.name} · {index + 1} / {slides.length}
        </p>
        <button type="button" disabled={index === 0} onClick={() => go(index - 1)} className={ds.button.secondarySmall}>
          ← 앞
        </button>
        <button type="button" disabled={index === last} onClick={() => go(index + 1)} className={ds.button.secondarySmall}>
          다음 →
        </button>
        <button type="button" onClick={onClose} className={ds.button.ghostSmall}>
          끝내기(Esc)
        </button>
      </div>
    </div>
  )
}
