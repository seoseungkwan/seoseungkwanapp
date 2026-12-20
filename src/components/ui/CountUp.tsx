'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { formatCount } from '@/components/charts/format'

/** 한 프레임에 나아가는 시간의 끝(ms, 60Hz 두 프레임). 화면이 바빠 프레임이 늦게 오면 그만큼 기다렸다가 이어 센다(motion-smooth AC-17403.1) */
const MAX_STEP = 34

export function useCountUp(value: number, duration = 700): number {
  // 서버와 첫 렌더는 끝값으로 맞추고, 움직일 때만 화면을 그리기 전에 시작값으로 돌린다.
  // 나아간 시간은 프레임마다 더하되 한 프레임에 MAX_STEP까지만 센다 → 그리기 · 긴 일 뒤에도 숫자가 한 번에 뛰지 않는다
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
    let last = performance.now()
    let elapsed = 0
    const step = (now: number) => {
      elapsed += Math.min(MAX_STEP, Math.max(0, now - last))
      last = now
      const progress = elapsed / duration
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
