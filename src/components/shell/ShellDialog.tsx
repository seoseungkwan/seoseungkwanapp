'use client'

import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'

// 앱 틀 가운데 창 ([더보기] · 계정, ui-mockb REQ-17202 AC-17202.7, 시안 docs/mockups/ui-glow/b dialog · ::backdrop · modal()).
// 흐린 가림막(data-scrim — canvas 60% + globals.css 흐림 4px) 위 화면 가운데 창: 폭 min(490px, 88%) · ds.layer(14px 모서리 · line-strong · surface · 그림자) ·
// 안쪽 위 23px · 좌우 · 아래 24px(시안 25px에 가장 가까운 간격 단계). 머리 줄 = 제목(19px 600) + [닫기](그림 단추), 아래 17px.
// 열 때 올라옴(ui-rise 260ms)은 globals.css의 [role="dialog"][aria-modal="true"]가 움직임을 켠 기기에서만 준다.
// 닫힘: Esc · 가림막 누르기 · [닫기] → onClose(초점을 연 단추로 돌리는 것은 부르는 쪽). Tab은 창 안에서만 돈다. 첫 초점은 부르는 쪽이 정한다
// 높이는 화면 높이 − 위아래 16px(100dvh)을 넘지 않고 넘치면 창 안에서 세로로 밀린다 — 짧은 창 · 크게 키운 화면에서도 첫 · 끝 항목에 닿는다.

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** 창 안에서만 Tab이 돈다(끝에서 Tab이면 처음으로, 처음에서 Shift+Tab이면 끝으로) */
function keepTabInside(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'Tab') return
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => !el.hidden)
  const first = items[0]
  const last = items[items.length - 1]
  if (!first || !last) return
  const active = document.activeElement
  if (event.shiftKey && (active === first || active === event.currentTarget)) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && (active === last || active === event.currentTarget || !event.currentTarget.contains(active))) {
    event.preventDefault()
    first.focus()
  }
}

// 폰(768px 미만, specs/phone-app REQ-19303): 아래 메뉴 바로 위에 꽉 찬 폭으로 붙는 판이다. 위 모서리만 둥글고, 길면 판 안에서 밀린다(끝까지 밀어도 뒤 화면은 밀리지 않는다)
const PHONE_SHEET =
  'overscroll-contain max-md:top-auto max-md:bottom-(--phone-bar) max-md:left-0 max-md:max-h-[calc(100dvh-var(--phone-bar)-32px)] max-md:w-full max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0 max-md:px-4 max-md:pt-4 max-md:pb-4'

// 앱 틀 창은 한 번에 하나다: 새 창이 열리면 앞 창을 닫는다. 폰은 계정 창이 열려 있어도 아래 메뉴가 눌려(가림막이 메뉴를 덮지 않음) 두 창이 겹칠 수 있고,
// 겹치면 Esc · 뒤로 가기 한 번에 둘 다 닫힌다(specs/phone-app AC-19304.2)
let closeOpen: (() => void) | null = null

/** 열린 앱 틀 창을 닫는다(없으면 아무것도 안 함) — 폰 아래 메뉴의 칸을 누를 때 */
export const closeShellDialog = () => closeOpen?.()

export function ShellDialog({
  id,
  title,
  onClose,
  children,
}: {
  /** 창 id(연 단추의 aria-controls) */
  id: string
  /** 창 제목(aria-labelledby) */
  title: ReactNode
  /** 닫기(Esc · 가림막 · [닫기]) */
  onClose: () => void
  children: ReactNode
}) {
  const titleId = useId()
  const latest = useRef(onClose)
  useEffect(() => {
    latest.current = onClose
  })
  useEffect(() => {
    closeOpen?.()
    const close = () => latest.current()
    closeOpen = close
    return () => {
      if (closeOpen === close) closeOpen = null
    }
  }, [])
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      latest.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  return (
    <>
      <div data-scrim="" aria-hidden="true" onClick={onClose} className={`fixed inset-0 z-40 ${ds.tone.scrim}`} />
      <div
        id={id}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={keepTabInside}
        className={`${ds.layer} fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-32px)] w-[min(490px,88%)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto px-6 pt-5.75 pb-6 text-left whitespace-normal focus:outline-none ${PHONE_SHEET}`}
      >
        <div className="mb-4.25 flex min-h-7.5 items-center justify-between gap-3">
          <h2 id={titleId} className="min-w-0 truncate text-card-title font-semibold text-ink">
            {title}
          </h2>
          <button type="button" aria-label="닫기" onClick={onClose} className={ds.iconButton}>
            <Icon name="x" />
          </button>
        </div>
        <div className="flex flex-col gap-3.25">{children}</div>
      </div>
    </>
  )
}

/** 창 안 46px 단추 · 링크(시안 .more-tabs .btn): 왼쪽 맞춤 · 좌우 16px · 사이 11px · 보조 단추 바탕 · 13px 600. 올림 accent-rim 테두리 · hover 바탕 · 강조 글자 */
export const DIALOG_ITEM =
  'flex min-h-11.5 w-full cursor-pointer items-center justify-start gap-2.75 rounded-control border border-line-strong bg-field px-4 text-left text-small font-semibold text-ink no-underline transition hover:border-accent-rim hover:bg-hover hover:text-accent active:translate-y-px focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
/** 지금 항목(시안 .more-tabs .btn[aria-current]): accent-rim 테두리 · accent-soft 바탕 · 강조 글자 */
export const DIALOG_ITEM_CURRENT =
  'flex min-h-11.5 w-full cursor-pointer items-center justify-start gap-2.75 rounded-control border border-accent-rim bg-accent-soft px-4 text-left text-small font-semibold text-accent no-underline transition active:translate-y-px focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
/** 두 칸 격자(시안 .menu-grid): 사이 8px */
export const DIALOG_GRID = 'grid list-none grid-cols-2 gap-2'
