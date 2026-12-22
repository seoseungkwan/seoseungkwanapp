import { useEffect, useRef } from 'react'
import { useViewing } from '@/components/shell/viewing'
import { readViewedHospital } from '@/lib/auth/adminView'

// 관리자가 다른 의원을 보는 중이면 저장 숫자를 저절로 다시 읽는다 (specs/quiet-upload AC-18208.5: 그 병원 PC가 10분쯤마다 오늘 숫자를 올린다).
// 언제 읽을지와 보여도 되는지만 정하고 읽기는 부르는 쪽이 한다. 가려진 탭이면 읽지 않고 다시 보일 때 한 번 읽는다. 보는 중이 아니면 아무것도 하지 않는다.
// 보기가 끝나면(12시간 지남 · 다른 탭에서 끝냄) DB는 내 의원 줄을 준다. 읽은 뒤에 보는 의원을 물어, 그 의원이 아니면 보이지 않고 화면을 새로 연다

export const VIEW_REFRESH_MS = 5 * 60_000

/** read = 읽고, 화면에 넣는 함수를 준다(넣을 것이 없으면 null) */
export function useViewRefresh(read: () => Promise<(() => void) | null>): void {
  const hospitalId = useViewing()?.hospitalId ?? null
  const latest = useRef(read)
  useEffect(() => {
    latest.current = read
  })
  useEffect(() => {
    if (hospitalId === null) return
    let due = false
    let gone = false
    const refresh = async () => {
      const show = await latest.current()
      if (show === null || gone) return
      const now = await readViewedHospital()
      if (gone) return
      if (now === hospitalId) show()
      else window.location.reload()
    }
    const run = () => {
      due = document.visibilityState === 'hidden'
      if (!due) refresh().catch(() => {}) // 못 읽었거나 못 물었으면 앞 숫자 그대로 두고 다음 때 다시
    }
    const onShown = () => {
      if (due) run()
    }
    const timer = setInterval(run, VIEW_REFRESH_MS)
    document.addEventListener('visibilitychange', onShown)
    return () => {
      gone = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onShown)
    }
  }, [hospitalId])
}
