'use client'

import { useEffect } from 'react'

// 마우스 빛 위치 (ui-mockb REQ-17201 AC-17201.6, design.md §4, 시안 .tracking): 문서에 pointermove 하나를 걸고,
// 마우스 아래 가장 가까운 [data-track] 요소에 그 요소 기준 자리 --mx · --my(px)를 그림 한 장(rAF)에 한 번 적는다.
// 다른 곳으로 가거나 창을 떠나거나 이 조각이 사라지면 지운다. 빛 모양은 globals.css의 [data-track]:hover::before · ::after가 그린다.
// 아무것도 그리지 않고, 저장소 · 네트워크 · console을 쓰지 않는다. 앱 틀에 하나만 둔다
export function PointerGlow() {
  useEffect(() => {
    let frame = 0
    let pending: { x: number; y: number; target: EventTarget | null } | null = null
    let lit: HTMLElement | null = null

    const clear = (element: HTMLElement | null) => {
      element?.style.removeProperty('--mx')
      element?.style.removeProperty('--my')
    }
    const paint = () => {
      frame = 0
      const next = pending
      pending = null
      if (!next) return
      const track = next.target instanceof Element ? next.target.closest<HTMLElement>('[data-track]') : null
      if (lit && lit !== track) clear(lit)
      lit = track
      if (!track) return
      const box = track.getBoundingClientRect()
      track.style.setProperty('--mx', `${Math.round(next.x - box.left)}px`)
      track.style.setProperty('--my', `${Math.round(next.y - box.top)}px`)
    }
    const onMove = (event: PointerEvent) => {
      pending = { x: event.clientX, y: event.clientY, target: event.target }
      if (!frame) frame = window.requestAnimationFrame(paint)
    }
    // 창 밖으로 나가면(다음 요소 없음) 지운다
    const onOut = (event: PointerEvent) => {
      if (event.relatedTarget) return
      pending = null
      clear(lit)
      lit = null
    }

    document.addEventListener('pointermove', onMove, { passive: true })
    document.addEventListener('pointerout', onOut)
    return () => {
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerout', onOut)
      if (frame) window.cancelAnimationFrame(frame)
      pending = null
      clear(lit)
      lit = null
    }
  }, [])

  return null
}
