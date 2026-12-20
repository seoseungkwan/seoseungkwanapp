'use client'

import Link from 'next/link'
import { useEffect, useId, useRef, useState, type AnchorHTMLAttributes, type CSSProperties, type MouseEvent } from 'react'
import { Icon } from '@/components/common/Icon'
import { useDemo } from '@/components/demo/useDemo'
import { ds } from '@/components/ui/classes'
import { LOCATION_TAB, isUnder, type MenuLabel, type MenuPath } from './menu'
import { DIALOG_GRID, DIALOG_ITEM, DIALOG_ITEM_CURRENT, ShellDialog } from './ShellDialog'
import { ADMIN_ONLY, inMore, moreGroups } from './tabSlots'

// [더보기] (dashboard-ux REQ-2702 AC-2702.1~2702.5, design.md §3, 시안 docs/mockups/dashboard-ux .more·.morewrap·.morepanel).
// 탭 띠 오른쪽(띠 밖)에 모든 폭에서 보이는 단추. 누르면 주요 메뉴 밖의 나머지(MORE_MENU의 여섯 + 자료실, 관리자는 + 입지 분석 · 컨설팅)를 판으로 펼친다.
// 판 차례는 같은 종류끼리 묶음(specs/tab-tidy AC-16904.1·AC-16904.2, 시안 docs/mockups/tab-tidy ?s=admin): 직원 · 재고 · 주소록 · 서식 | AI 리포트 | (관리자) 입지 분석 · 컨설팅 | 자료실 · 설정.
// 묶음 첫 줄(맨 첫 묶음 빼고) li 위에 line-strong 선. 숨김으로 앞 묶음이 비면 선은 다음 남은 묶음 첫 줄에만 있고 판 맨 위에는 없다. MORE_MENU(MENU 차례)는 그대로 두고 판 차례만 여기서 정한다
// 지금 경로(또는 방금 누른 주소)가 판 안 항목이면 단추가 지금 탭 모양이고 글자가 "더보기 · {이름}"이다. 판 안 링크를 누르면 단추에 data-pending.
// 시안 B(ui-mockb REQ-17202 AC-17202.7, 시안 moreTabs() · dialog · .menu-grid · .more-tabs .btn): 판은 흐린 가림막 위 화면 가운데 창 '더보기'(ShellDialog)다.
// 창 안: 머리 글자(다른 메뉴 N개 · 준비 중 N개) → 묶음마다 두 칸 격자(사이 8px)의 46px 단추 링크. 묶음 둘째부터는 위에 line-strong 선(묶음 차례 그대로).
// 지금 항목은 accent-rim 테두리 · accent-soft 바탕 · 강조 글자. 열 때 초점은 지금 항목(없으면 첫 항목)으로, Tab은 창 안에서만 돈다.
// 닫힘: Esc · [닫기](초점은 단추로) · 가림막 누르기 · 창 안 링크 누름 · 경로 바뀜. 꺾쇠는 열린 동안 180° 돈다.
// 단추: 탭 줄 오른쪽 끝(띠가 남은 자리를 다 쓴다 — 시안 margin-left auto), 52px · 왼쪽 16px · 오른쪽 2px(시안 :last-of-type), 글자 15px은 탭 줄 감싸개가 준다
// 관리자(isAdmin)면 판에 입지 분석(LOCATION_TAB)을 AI 리포트 묶음 다음·자료실 앞에 끼우고 이름 뒤에 중립 칩 '관리자만'을 붙인다(specs/location AC-7901.1, 시안 menu)
// 그다음에 같은 칩의 컨설팅(CONSULTING_TAB, specs/consulting AC-13201.1). 컨설팅은 관리자 탭 띠 맨 끝에도 늘 있어 단추는 '더보기 · 컨설팅'으로 바뀌지 않고 누른 표시(data-pending)도 붙지 않는다 — 탭 띠가 보인다
// 자료실(LIBRARY_TAB)은 원장·관리자 판 모두 맨 끝 묶음의 설정 바로 앞(관리자는 입지 분석·컨설팅 묶음 다음)에 두고 칩이 없다(specs/library AC-8108.2, 시안 docs/mockups/library ?s=menu)

// 셸 링크 하나(탭 띠·[더보기] 판이 같이 쓴다, specs/location AC-7901.1). /location만 자기 CSP(카카오 origin, next.config.ts)를 쓴다.
// Next <Link>는 문서를 새로 받지 않고 옮겨 첫 문서의 CSP가 그대로 남는다 — 다른 탭에서 넘어가면 지도가 막히고, /location에서 떠나면 넓은 CSP가 남는다.
// 그래서 /location으로 가는 링크와 /location(그 아래) 화면 안의 링크는 평범한 <a>다(브라우저가 새 문서를 받아 그 주소의 머리를 쓴다). 나머지는 지금처럼 <Link>
// 탭 줄(TabBar)도 이 규칙으로 새 문서로 가는 누름을 가른다(그때는 본문을 내보내지 않는다)
export const opensNewDocument = (from: string, href: string) => isUnder(href, LOCATION_TAB.path) || isUnder(from, LOCATION_TAB.path)

export function ShellLink({
  from,
  href,
  ...rest
}: {
  /** 지금 경로 */
  from: string
  href: string
} & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  return opensNewDocument(from, href) ? <a href={href} {...rest} /> : <Link href={href} {...rest} />
}

// 머리 글자의 숫자는 창에 보이는 항목(MORE_MENU의 여섯에 자료실 — 관리자는 입지 분석·컨설팅도 — 을 더한 목록에서 숨긴 탭을 뺀 것)에서 센다(탭이 화면을 가지면 menu.ts의 ready만 바꾼다).
// 관리자만 보는 탭(hidden, multi-admin AC-7706.3)은 창 목록·수·지금 항목에서 빠진다. 자료실은 늘 보이는 탭이라 숨김 거르기가 빼지 않는다(AC-8108.2).
// 창에는 늘 자료실·설정이 있어 비지 않는다. 체험판만 주 관리자가 자료실·설정까지 끌 수 있어, 남은 항목이 없으면 [더보기]를 그리지 않는다(specs/demo AC-14009.5)
// 묶음 · 항목 셈은 tabSlots(moreGroups) 한 곳이다 — 맨 위 띠 채움 · 본문 들어옴 방향과 같은 차례

// 감싸개: 단추가 nav 높이만큼 늘어난다
const wrapClass = 'relative flex shrink-0'
// 단추: 탭과 같은 크기(52px · 왼쪽 16px · 오른쪽 2px), 키보드 초점은 단추 안쪽 2px accent 고리. 올림 글자색은 짧게 바뀐다
const buttonBase =
  'inline-flex h-13 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-control pl-4 pr-0.5 transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
// 기본: 탭 기본 모양(muted 500, 올림 ink — ui-glow AC-17107.2)
const buttonIdle = `${buttonBase} font-medium text-muted hover:text-ink`
// 지금(또는 방금 누른) 항목이 창 안에 있다: 탭 지금 모양(accent 600). 아래 2px 밑줄은 TabBar의 탭 밑줄 하나가 이 단추 아래로 온다(data-tab-shown, ui-glow AC-17107.2)
const buttonCurrent = `${buttonBase} font-semibold text-accent`
// 묶음 목록: 두 칸 격자. 둘째 묶음부터 위 1px line-strong 선(시안 li.gstart 뜻 그대로, AC-16904.1)
const groupClass = (at: number) => (at === 0 ? DIALOG_GRID : `${DIALOG_GRID} border-t border-line-strong pt-3.25`)

export function MoreMenu({
  pathname,
  current,
  shown,
  pending,
  onPress,
  isAdmin = false,
  hidden = [],
  order = 0,
}: {
  /** 지금 경로. 바뀌면 창을 닫는다 */
  pathname: string
  /** 지금 탭 이름(menu.ts currentMenuLabel). 창 안 aria-current. 없으면 null(/admin) */
  current: MenuLabel | null
  /** 지금 탭 모양으로 보일 이름(누른 탭이 있으면 그것, 없으면 지금 탭) */
  shown: MenuLabel | null
  /** 방금 누른 탭 이름(없으면 null). 창 안 항목이면 단추에 data-pending */
  pending: MenuLabel | null
  /** 창 링크 누름 — TabBar가 누른 탭을 정한다 */
  onPress: (e: MouseEvent<HTMLAnchorElement>, href: string) => void
  /** 관리자 계정(입지 분석·컨설팅 칸을 더한다). 없으면 거짓 */
  isAdmin?: boolean
  /** 숨긴 탭(multi-admin). 없으면 빈 목록 = 지금 그대로 */
  hidden?: readonly MenuPath[]
  /** 탭 줄 안 차례(첫 진입 등장 --i) — 탭 띠 탭들 다음 */
  order?: number
}) {
  // 창에 보이는 항목(묶음 차례, 묶음마다 숨김 거르기)과 머리 숫자. 빈 묶음은 버린다
  const inDemo = useDemo()
  const groups = moreGroups({ isAdmin, hidden, inDemo })
  const items = groups.flat()
  const others = items.length
  const notReady = items.filter((m) => !m.ready).length
  // 창을 연 경로. 지금 경로에서 연 창만 열린 창이다 → 경로가 바뀌면 닫히고, 그 경로로 돌아와도 다시 열리지 않게 지운다
  const [openAt, setOpenAt] = useState<string | null>(null)
  if (openAt !== null && openAt !== pathname) setOpenAt(null)
  const open = openAt === pathname
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  const shownItem = inMore(items, shown)

  // 열면 초점을 창 안 지금 항목(없으면 첫 항목)으로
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

  if (others === 0) return null
  return (
    <div className={wrapClass}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        data-pending={inMore(items, pending) !== null ? 'true' : undefined}
        data-tab-shown={shownItem !== null ? '' : undefined}
        data-current={shownItem !== null ? '' : undefined}
        data-tab=""
        style={{ '--i': order } as CSSProperties}
        onClick={() => setOpenAt(open ? null : pathname)}
        className={shownItem !== null ? buttonCurrent : buttonIdle}
      >
        {shownItem !== null ? `더보기 · ${shownItem.label}` : '더보기'}
        <Icon name="chev" className={open ? 'shrink-0 rotate-180 transition' : 'shrink-0 transition'} />
      </button>
      {open && (
        <ShellDialog id={panelId} title="더보기" onClose={close}>
            <p className="flex justify-between text-small text-muted">
              <span>{`다른 메뉴 ${others}개`}</span>
              {notReady > 0 && <span>{`준비 중 ${notReady}개`}</span>}
            </p>
            {groups.map((group, at) => (
              <ul key={group[0]!.label} className={groupClass(at)}>
                {group.map((item) => (
                  <li key={item.label} className="min-w-0">
                    <ShellLink
                      from={pathname}
                      href={item.path}
                      aria-current={current === item.label ? 'page' : undefined}
                      onClick={(e) => {
                        onPress(e, item.path)
                        setOpenAt(null)
                      }}
                      className={current === item.label ? DIALOG_ITEM_CURRENT : DIALOG_ITEM}
                    >
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {/* 칩은 링크 글자 안이라 화면 읽기가 이름과 함께 "… 준비 중"으로 읽는다(사이 빈칸) */}
                      {!item.ready && (
                        <>
                          {' '}
                          <span className={ds.chip.neutral}>준비 중</span>
                        </>
                      )}
                      {ADMIN_ONLY.includes(item) && (
                        <>
                          {' '}
                          <span className={ds.chip.neutral}>관리자만</span>
                        </>
                      )}
                    </ShellLink>
                  </li>
                ))}
              </ul>
            ))}
        </ShellDialog>
      )}
    </div>
  )
}
