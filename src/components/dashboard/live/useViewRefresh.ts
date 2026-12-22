import { useEffect, useRef } from 'react'
import { useViewing } from '@/components/shell/viewing'

// 관리자가 다른 의원을 보는 중이면 저장 숫자를 저절로 다시 읽는다 (specs/quiet-upload AC-18208.5: 그 병원 PC가 10분쯤마다 오늘 숫자를 올린다).
// 언제 읽을지만 정하고 읽기는 부르는 쪽이 한다. 가려진 탭이면 읽지 않고 다시 보일 때 한 번 읽는다. 보는 중이 아니면 아무것도 하지 않는다

export const VIEW_REFRESH_MS = 5 * 60_000

export function useViewRefresh(read: () => void): void {
  const viewing = useViewing() !== null
  const latest = useRef(read)
  useEffect(() => {
    latest.current = read
  })
  useEffect(() => {
    if (!viewing) return
    let due = false
    const run = () => {
      due = document.visibilityState === 'hidden'
      if (!due) latest.current()
    }
    const onShown = () => {
      if (due) run()
    }
    const timer = setInterval(run, VIEW_REFRESH_MS)
    document.addEventListener('visibilitychange', onShown)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onShown)
    }
  }, [viewing])
}
