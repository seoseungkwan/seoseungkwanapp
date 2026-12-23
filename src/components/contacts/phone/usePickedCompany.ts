import { useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

// 주소록의 고른 업체 (specs/phone-app AC-19311.2, design.md 8절).
// 폰에서는 업체 화면이 목록을 갈음하므로 고른 업체와 주소(?c=업체 id)를 늘 같게 둔다 — 뒤로 가기가 앱을 나가지 않고 목록으로 돌아온다.
// 고르는 쪽은 id만 바꾸고, 주소는 아래 효과 하나가 맞춘다. 주소가 바뀌면(뒤로 · 앞으로 가기, 메뉴의 '주소록' 다시 누르기) id가 따라간다.
// Next 15가 받는 방법이라(history.pushState) 페이지를 다시 읽지 않고 useSearchParams도 따라 바뀐다. PC에서는 주소를 건드리지 않는다

/** 이 화면이 쌓은 기록 표시. ref로 세면 새로 고침 · 앞으로 가기 뒤에 틀린다 */
const OPENED = 'sskCompany'
const opened = () => (window.history.state as Record<string, unknown> | null)?.[OPENED] === true

const companyInUrl = () => new URLSearchParams(window.location.search).get('c') || null
function urlWith(id: string | null): string {
  const url = new URL(window.location.href)
  if (id === null) url.searchParams.delete('c')
  else url.searchParams.set('c', id)
  return `${url.pathname}${url.search}${url.hash}`
}

export type PickedCompany = {
  id: string | null
  pick(id: string): void
  /** 고른 업체를 비운다. id를 주면 지금도 그 업체일 때만(늦게 온 지우기 답) */
  clear(id?: string): void
}

/** initial = 서버가 읽은 ?c=. 뒤로 가기로 다시 놓일 때는 Next가 옛 값을 넘기므로 폰은 주소를 믿는다 */
export function usePickedCompany(initial: string | null, phone: boolean): PickedCompany {
  const inUrl = useSearchParams()?.get('c') || null
  const [id, setId] = useState(phone ? inUrl : initial)
  const [seen, setSeen] = useState(inUrl)
  if (inUrl !== seen) {
    setSeen(inUrl)
    if (phone) setId(inUrl)
  }

  useEffect(() => {
    if (!phone) return
    const now = companyInUrl()
    if (id === now) return
    if (id !== null && now === null) window.history.pushState({ [OPENED]: true }, '', urlWith(id))
    else if (id !== null) window.history.replaceState({ [OPENED]: opened() }, '', urlWith(id))
    else if (opened()) window.history.back()
    else window.history.replaceState(null, '', urlWith(null))
  }, [phone, id, inUrl]) // inUrl: 지운 업체 주소로 앞으로 가면 id는 그대로 null이고 주소만 바뀐다

  const pick = useCallback((next: string) => setId(next), [])
  const clear = useCallback((only?: string) => setId((now) => (only === undefined || now === only ? null : now)), [])
  return { id, pick, clear }
}

/** 폰: 업체 화면(showing)은 맨 위부터, 목록으로 돌아오면 마지막에 보던 자리로 */
export function useListSpot(phone: boolean, showing: boolean): void {
  const spot = useRef(0)
  const was = useRef(false)
  useLayoutEffect(() => {
    if (!phone) return
    if (was.current !== showing) {
      was.current = showing
      window.scrollTo(0, showing ? 0 : spot.current)
    }
    if (showing) return
    const keep = () => {
      spot.current = window.scrollY
    }
    window.addEventListener('scroll', keep, { passive: true })
    return () => window.removeEventListener('scroll', keep)
  }, [phone, showing])
}
