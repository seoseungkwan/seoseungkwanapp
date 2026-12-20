'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { formatCount } from '@/components/charts/format'

export function useCountUp(value: number, duration = 700): number {
  // 서버와 첫 렌더는 끝값으로 맞추고, 움직일 때만 화면을 그리기 전에 시작값으로 돌린다.
  const [shown, setShown] = useState(value)
  const current = useRef(0)

  useLayoutEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const from = current.current
    function show(next: number) {
      current.current = next
      setShown(next)
    }

    if (!reduce || reduce.matches || duration <= 0 || from === value) {
      show(value)
      return
    }

    setShown(from)
    const start = performance.now()
    const step = (now: number) => {
      const progress = Math.max(0, (now - start) / duration)
      if (reduce.matches || progress >= 1) {
        show(value)
        return
      }
      const eased = 1 - (1 - progress) ** 2.2
      show(Math.round(from + (value - from) * eased))
      frame = requestAnimationFrame(step)
    }
    let frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [value, duration])

  return shown
}

type CountUpProps = {
  value: number
  format?: (value: number) => string
}

export function CountUp({ value, format = formatCount }: CountUpProps) {
  const shown = useCountUp(value)
  return (
    <>
      <span aria-hidden="true">{format(shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </>
  )
}
