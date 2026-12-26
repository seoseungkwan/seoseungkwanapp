import { useCallback, useState, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import type { ItemSize } from '@/types/statsBoard'

// 그래프 그림 폭(phone-text AC-21704.10). 카드 크기마다 굳은 폭(viewBox)이라, 폰 · 태블릿처럼 카드가 그보다 좁으면 글자까지 그림째 줄어 읽을 수 없었다.
// 폰 · 태블릿 폭에서만 카드 폭을 재 그 폭으로 다시 짠다. PC · 인쇄 · 서버 그림 · 의원 비교 카드(narrow)는 재지 않아 굳은 폭 그대로다

/** 카드 크기마다 굳은 그림 폭(작은 285 · 중간 456 · 큰 960) */
export const WIDTH: Readonly<Record<ItemSize, number>> = { S: 285, M: 456, L: 960 }
/** 카드가 아주 좁아도 이보다 좁게는 짜지 않는다(축 글자 자리) */
const LEAST = 200

/** Tailwind max-lg:와 같은 글. screen: A4 종이는 이보다 좁아, 없으면 인쇄할 때도 다시 짠다 */
const QUERY = 'screen and (width < 64rem)'
const media = () => (typeof window === 'undefined' || typeof window.matchMedia !== 'function' ? null : window.matchMedia(QUERY))

// 앱 단추는 누름 처리 안에서 바로 window.print()를 부른다. React는 그 처리가 끝난 뒤에야 다시 그려서, 그대로 두면 폰 폭 그림이 종이에 찍힌다.
// 그래서 인쇄 신호(beforeprint)와 화면 폭 바뀜을 받은 그 자리에서 바로 다시 그린다(flushSync). 그래프마다 따로 그리지 않게 듣는 곳은 하나다
let printing = false
const charts = new Set<() => void>()
const redraw = () => flushSync(() => charts.forEach((tell) => tell()))
const onPrint = (event: Event) => {
  printing = event.type === 'beforeprint'
  redraw()
}
let stop = () => {}
function listen() {
  const list = media()
  list?.addEventListener?.('change', redraw)
  window.addEventListener('beforeprint', onPrint)
  window.addEventListener('afterprint', onPrint)
  stop = () => {
    list?.removeEventListener?.('change', redraw)
    window.removeEventListener('beforeprint', onPrint)
    window.removeEventListener('afterprint', onPrint)
    printing = false
  }
}
function subscribe(onChange: () => void) {
  if (charts.size === 0) listen()
  charts.add(onChange)
  return () => {
    charts.delete(onChange)
    if (charts.size === 0) stop()
  }
}
const useHandScreen = () =>
  useSyncExternalStore(
    subscribe,
    () => !printing && (media()?.matches ?? false),
    () => false,
  )

export type ChartWidth = {
  width: number
  /** 카드 폭에 맞춰 짰는가(참이면 이름표 · 숫자를 겹치지 않는 것만 쓴다) */
  fitted: boolean
  /** 폭을 잴 svg에 단다 */
  ref: (svg: SVGSVGElement | null) => (() => void) | undefined
}

/** full = 굳은 그림 폭. off = 재지 않는다(글자 없는 작은 그림 · 의원 비교 카드) */
export function useFitWidth(full: number, off = false): ChartWidth {
  const watching = useHandScreen() && !off
  const [box, setBox] = useState(0)
  const ref = useCallback(
    (svg: SVGSVGElement | null) => {
      if (!watching || svg === null || typeof ResizeObserver === 'undefined') return undefined
      const watch = new ResizeObserver((entries) => {
        const width = Math.floor(entries.at(-1)?.contentRect.width ?? 0)
        // 접힌 카드(폭 0)는 앞 폭을 지킨다
        if (width > 0) setBox(width)
      })
      watch.observe(svg)
      return () => watch.disconnect()
    },
    [watching],
  )
  const fitted = watching && box > 0
  return { width: fitted ? Math.min(full, Math.max(LEAST, box)) : full, fitted, ref }
}

/** 통계 카드 그림: 글자 없는 작은 카드와 의원 비교(narrow)는 굳은 폭 그대로 */
export const useChartWidth = (size: ItemSize, narrow: boolean) => useFitWidth(WIDTH[size], size === 'S' || narrow)
