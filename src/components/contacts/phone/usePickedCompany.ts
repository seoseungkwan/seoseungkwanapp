import { useSearchParams } from 'next/navigation'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'

// 폰 주소록의 고른 업체 (specs/phone-app AC-19311.2, design.md 8절).
// 폰에서는 업체 화면이 목록을 갈음하므로 주소(?c=업체 id)를 쌓아, 뒤로 가기가 앱을 나가지 않고 목록으로 돌아오게 한다.
// Next 15가 받는 방법이라(history.pushState) 페이지를 다시 읽지 않고 useSearchParams도 따라 바뀐다. PC에서는 쌓지 않는다

/** 이 화면이 쌓은 기록 표시. ref로 세면 새로 고침 · 앞으로 가기 뒤에 틀린다 */
const OPENED = 'sskCompany'

const opened = () => (window.history.state as Record<string, unknown> | null)?.[OPENED] === true

export type PickedCompany = {
  id: string | null
  /** 업체를 고른다(폰이면 주소도 쌓는다) */
  pick(id: string): void
  /** 폰의 [목록]: 이 화면에서 열었으면 뒤로 가기, 바로 들어왔으면 주소에서 업체만 뗀다 */
  backToList(): void
  /** 주소는 두고 고른 것만 비운다 */
  clear(): void
}

export function usePickedCompany(initial: string | null, phone: boolean): PickedCompany {
  const [id, setId] = useState(initial)

  // 폰에서는 주소의 업체가 곧 고른 업체다: 뒤로 · 앞으로 가기, 메뉴의 '주소록'을 다시 누른 때
  const inUrl = useSearchParams()?.get('c') || null
  const [seen, setSeen] = useState(inUrl)
  if (inUrl !== seen) {
    setSeen(inUrl)
    if (phone) setId(inUrl)
  }

  const pick = useCallback(
    (next: string) => {
      setId(next)
      if (phone && next !== id) window.history.pushState({ [OPENED]: true }, '', `${window.location.pathname}?c=${encodeURIComponent(next)}`)
    },
    [phone, id],
  )
  const backToList = useCallback(() => {
    if (opened()) {
      window.history.back()
      return
    }
    window.history.replaceState(null, '', window.location.pathname)
    setId(null)
  }, [])
  const clear = useCallback(() => setId(null), [])
  return { id, pick, backToList, clear }
}

/** 업체 화면은 맨 위부터, 목록으로 돌아오면 보던 자리로. showing = 폰에서 업체 화면이 보이는가. 돌려주는 함수를 업체를 누를 때 부른다 */
export function useListSpot(showing: boolean): () => void {
  const spot = useRef(0)
  const before = useRef(false)
  useLayoutEffect(() => {
    if (before.current === showing) return
    before.current = showing
    window.scrollTo(0, showing ? 0 : spot.current)
  }, [showing])
  return useCallback(() => {
    spot.current = window.scrollY
  }, [])
}
