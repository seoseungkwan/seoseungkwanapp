'use client'

import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { ANNOUNCE_TAB, NOTICE_MEMBERS, NOTICE_TAB_LABEL, type MenuLabel, type MenuPath } from './menu'
import { ShellLink } from './MoreMenu'
import { SumBadge, useNoticeSum } from './NoticeSumBadge'
import { PhoneIcon } from './phoneIcons'
import { closeShellDialog, ShellDialog } from './ShellDialog'
import { phoneMenuGroups, phoneSlots, slotPath, stripGroups, type SlotOptions, type StripSlot } from './tabSlots'

// 폰(768px 미만) 아래 고정 메뉴와 전체 메뉴 (specs/phone-app REQ-19301 · REQ-19302, 시안 docs/mockups/phone-app).
// TabBar가 폰일 때 위쪽 탭 줄 대신 그린다 — 누른 탭(pending) · 지금 탭 판정은 TabBar 것을 그대로 받는다.
// 칸 = 대시보드 · 통계 · 예약 · 청구(숨긴 탭은 다음 것으로) + [전체]. 데스크는 데스크 탭 그대로이고 [전체]가 없다.
// 높이는 --phone-bar(globals.css, 60px + 폰 손잡이 자리)이고 본문 · 저장 줄 · 알림 글이 같은 값만큼 비켜 선다.
// 층: 위쪽 묶음(폰 z 15, globals.css) 안 z 50 — 본문에서 붙는 것(z 10)보다 위, 본문이 여는 창(z 20부터)보다 아래다.
// 앱 틀 창(전체 메뉴 · 계정)의 가림막(z 40)은 이 메뉴를 덮지 않는다 → 창이 열려 있어도 칸이 눌리고, 누르면 창을 닫는다. 그래서 전체 메뉴 창은 nav 안이 아니라 옆에 그린다

const CELL =
  'relative flex min-h-11 min-w-0 cursor-pointer flex-col items-center justify-center gap-0.5 border-0 text-caption font-semibold no-underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
const cellClass = (on: boolean) => `${CELL} ${on ? 'text-accent' : 'text-muted'}`
const ITEM =
  'relative flex min-h-16.5 min-w-0 flex-col items-center justify-center gap-1 rounded-toast border px-1 text-body font-semibold no-underline active:translate-y-px focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
const itemClass = (on: boolean) => `${ITEM} ${on ? 'border-accent-rim bg-accent-soft text-accent' : 'border-line bg-field text-ink'}`
/** 숫자는 그림 오른쪽 위에 겹친다(칸 폭에 잘리지 않게) */
const BADGE_SPOT = 'absolute top-1 left-1/2'

/** 폰 아래 손잡이 자리(없으면 0) — 칸이 그 위에 선다. 이 값은 간격 단계에 없어 여기 한 곳에 인라인으로 준다 */
const SAFE_BOTTOM = { paddingBottom: 'env(safe-area-inset-bottom, 0px)' } as const

const labelOf = (slot: StripSlot) => (slot.kind === 'tab' ? slot.item.label : NOTICE_TAB_LABEL)
const holds = (slot: StripSlot, label: MenuLabel | null) => (slot.kind === 'tab' ? [slot.item] : slot.members).some((item) => item.label === label)
const holdsPath = (slot: StripSlot, path: string | null) => (slot.kind === 'tab' ? [slot.item] : slot.members).some((item) => item.path === path)

type PhoneBarProps = {
  /** 지금 경로. 바뀌면 전체 메뉴를 닫는다 */
  pathname: string
  options: SlotOptions
  /** 지금 화면의 탭 이름(aria-current). 없으면 null */
  current: MenuLabel | null
  /** 지금 모양으로 보일 이름(누른 탭이 있으면 그것) */
  shown: MenuLabel | null
  /** 방금 누른 주소(없으면 null) */
  pendingHref: string | null
  onPress: (e: MouseEvent<HTMLAnchorElement>, href: string) => void
  /** 이름 옆에 붙는 것(수납일지 넣기 멈춤 점) */
  badgeOf: (path: MenuPath) => ReactNode
}

export function PhoneBar({ pathname, options, current, shown, pendingHref, onPress, badgeOf }: PhoneBarProps) {
  const slots = phoneSlots(options)
  const onAll = !slots.some((slot) => holds(slot, shown))
  // 안 읽은 수는 여기서 한 번만 읽어 [전체]와 창 안 '공지'가 같이 쓴다(데스크는 공지가 없어 읽지 않는다)
  const members = stripGroups(options)
    .flat()
    .flatMap((slot) => (slot.kind === 'notice' ? slot.members : []))
  const sum = useNoticeSum({ notices: members.includes(NOTICE_MEMBERS[0]!), announce: members.includes(ANNOUNCE_TAB) })
  // 전체 메뉴를 연 경로. 경로가 바뀌면 닫힌다([더보기]와 같다)
  const [openAt, setOpenAt] = useState<string | null>(null)
  if (openAt !== null && openAt !== pathname) setOpenAt(null)
  const open = openAt === pathname
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  useEffect(() => {
    if (!open) return
    const box = document.getElementById(panelId)
    const target = box?.querySelector<HTMLElement>('a[aria-current="page"]') ?? box?.querySelector<HTMLElement>('a[href]')
    target?.focus()
  }, [open, panelId])

  const close = () => {
    setOpenAt(null)
    buttonRef.current?.focus()
  }

  return (
    <>
      <nav
        aria-label="아래 메뉴"
        data-phone-bar=""
        className="fixed inset-x-0 bottom-0 z-50 grid h-(--phone-bar) auto-cols-fr grid-flow-col border-t border-line bg-surface px-1"
        style={SAFE_BOTTOM}
      >
        {slots.map((slot) => (
          <ShellLink
            key={slotPath(slot)}
            from={pathname}
            href={slotPath(slot)}
            aria-current={holds(slot, current) ? 'page' : undefined}
            data-pending={holdsPath(slot, pendingHref) ? 'true' : undefined}
            onClick={(e) => {
              closeShellDialog()
              onPress(e, slotPath(slot))
            }}
            className={cellClass(holds(slot, shown))}
          >
            <PhoneIcon of={slotPath(slot)} size={23} />
            <span className="flex max-w-full items-center">
              <span className="min-w-0 truncate">{labelOf(slot)}</span>
              {badgeOf(slotPath(slot))}
            </span>
          </ShellLink>
        ))}
        {!options.desk && (
          <button
            ref={buttonRef}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={open ? panelId : undefined}
            data-pending={onAll && pendingHref !== null ? 'true' : undefined}
            onClick={() => setOpenAt(open ? null : pathname)}
            className={cellClass(onAll)}
          >
            <PhoneIcon of="all" size={23} />
            전체
            {sum !== null && <SumBadge sum={sum} className={BADGE_SPOT} />}
          </button>
        )}
      </nav>
      {open && (
        <ShellDialog id={panelId} title="전체 메뉴" onClose={close}>
          {phoneMenuGroups(options).map((group) => {
            const alone = group.slots.length === 1 && group.title === labelOf(group.slots[0]!)
            return (
              <section key={group.title} aria-label={group.title} className="grid gap-1.5">
                {!alone && <h3 className="text-small font-semibold text-muted">{group.title}</h3>}
                <ul className={alone ? 'grid list-none' : 'grid list-none grid-cols-3 gap-2'}>
                  {group.slots.map((slot) => (
                    <li key={slotPath(slot)} className="grid min-w-0">
                      <ShellLink
                        from={pathname}
                        href={slotPath(slot)}
                        aria-current={holds(slot, current) ? 'page' : undefined}
                        onClick={(e) => {
                          onPress(e, slotPath(slot))
                          setOpenAt(null)
                        }}
                        className={itemClass(holds(slot, shown))}
                      >
                        <PhoneIcon of={slotPath(slot)} size={24} />
                        <span className="flex max-w-full items-center">
                          <span className="min-w-0 truncate">{labelOf(slot)}</span>
                          {badgeOf(slotPath(slot))}
                        </span>
                        {slot.kind === 'notice' && sum !== null && <SumBadge sum={sum} className={BADGE_SPOT} />}
                      </ShellLink>
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </ShellDialog>
      )}
    </>
  )
}
