'use client'

import { usePathname } from 'next/navigation'
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FocusEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { useDemo } from '@/components/demo/useDemo'
import { fillStatus } from '@/lib/gsheet/status'
import { LoadBar } from './LoadBar'
import {
  ADMIN_TAB_GROUPS,
  ANNOUNCE_TAB,
  CASHBOOK_TAB,
  CONSULTING_TAB,
  DESK_TABS,
  ERP_TAB,
  LIBRARY_TAB,
  LOCATION_TAB,
  MEDIAI_TAB,
  MENU,
  NOTICE_MEMBERS,
  NOTICE_TAB_LABEL,
  OWNER_TAB_GROUPS,
  SCHEDULE_TAB,
  currentMenuLabel,
  type MenuItem,
  type MenuPath,
} from './menu'
import { MoreMenu, ShellLink } from './MoreMenu'
import { NoticeSumBadge } from './NoticeSumBadge'

// 탭 줄 (tab-frame REQ-303, AC-008.7, b2b-redesign AC-218.2, ui-90 REQ-405, dashboard-ux REQ-2702, UI_GUIDE '앱 화면' 탭 줄·누른 탭 먼저).
// 44px·아래 1px 선. 위쪽 띠와 함께 AppShell의 붙는 묶음 안에 있다(이 nav 자신은 붙지 않는다). 바탕은 그 묶음의 흐림 칸이다(ui-glow AC-17107.1).
// nav 안: 탭 줄 감싸개(첫 자식 — 탭 띠 · [더보기] 단추와 판(MoreMenu, 모든 폭)) · 불러오기 줄(LoadBar, 창 맨 위 fixed) · 탭 밑줄(TabRunner, 맨 끝).
// 탭 줄 감싸개는 1024px 이상 본문과 같은 1280 폭 가운데라 첫 탭 글자는 로고와, [더보기] 글자·판 끝은 1280 화면에서 본문 오른쪽 정렬선과 맞는다(dashboard-ux AC-2702.4). 넓게 쓰는 화면에서도 탭 줄은 1280 가운데 그대로다(tab-steady AC-17001.1).
// 감싸개는 자리 기준(position)이 아니어서 768px 미만 판은 그대로 nav 기준 전체 폭이다.
// 모두 자기 주소로 가는 링크다. 화면이 아직 없는 기능은 [더보기] 판에 있고, 준비 중임은 판의 칩과 그 주소의 준비 중 화면이 알린다.
// 넘치면 어느 폭에서나 탭 띠만 옆으로 밀린다(얇은 스크롤바·줄바꿈 없음. 관리자 탭 열넷은 1024px에서도 넘친다, specs/cashbook AC-13501.1). 띠 끝 흐림은 넣지 않는다(UI_GUIDE '탭 줄', 시안의 끝 흐림과 다르다)
// 원장·관리자 탭 띠 = 같은 종류끼리 묶음 다섯(menu.ts OWNER_TAB_GROUPS, specs/tab-tidy AC-16901.1, 시안 docs/mockups/tab-tidy ?s=owner):
// 대시보드 · 통계 | 환자 · 예약 · 청구 | 수납일지 · 수입지출 · ERP 마감 | 업무일지 · 내 일정 · MediAi | 공지. 관리자는 그 뒤 칸막이와 컨설팅(ADMIN_TAB_GROUPS, AC-16901.2).
// 묶음 사이에는 칸막이(글자 없는 aria-hidden span, 1px × 20px line-strong · 좌우 6px · 세로 가운데)를 둔다. 숨김으로 빈 묶음은 버리고 남은 묶음 사이에만 그린다 — 맨 앞 · 맨 끝 · 이어진 칸막이가 없다(AC-16901.3).
// '공지' 자리(AC-16902.1): 고시·공지(/notices)와 공지사항(/announce, ANNOUNCE_TAB) 가운데 보이는 것들(NOTICE_MEMBERS 차례). 이름 '공지', 주소는 보이는 첫 항목(고시·공지가 숨김이면 /announce),
// 둘 다 숨김(체험판에서 둘 다 끔)이면 자리가 없다. 지금 탭은 지금 탭 이름이 보이는 둘 가운데 하나일 때(/notices · /notices/week · /announce와 그 아래, AC-16902.2), 누른 탭은 누른 주소가 보이는 둘 가운데 하나일 때다.
// 옆 숫자는 보이는 쪽의 안 읽은 수 합(NoticeSumBadge, AC-16902.3). 수납일지 옆에는 넣기 멈춤 점. 다른 탭에는 붙는 것이 없다.
// 주요 메뉴 가운데 카톡알림은 환자 탭 도구 줄에 있어 여기에는 없다(specs/kakao-alimtalk AC-11301.1).
// 데스크 계정(desk 참, desk-feedback AC-6306.2): 탭 띠 = 업무일지·수납일지·예약·카톡알림과 끝의 자료실(DESK_TABS, specs/library AC-8108.3)뿐이고 칸막이 · [더보기]가 없다(공지 · 숫자 없음, AC-2759.4 · AC-16901.4).
// 관리자 값(isAdmin)은 탭 띠 맨 끝의 컨설팅(specs/consulting AC-13201.1)과 [더보기] 판의 입지 분석·컨설팅에만 쓴다(specs/location AC-7901.1). 데스크에게는 관리자 값이 참이어도 둘 다 없다.
// 관리자만 보는 탭(hidden, multi-admin AC-7706.3): 숨긴 탭은 탭 띠와 [더보기] 판에서 뺀다. 없거나 비면 지금 그대로다. 자료실·공지사항은 늘 보이는 탭이라 빼지 않는다
// (다른 의원 보는 중 빼는 예약·카톡알림·환자·청구·내 일정·ERP 마감·MediAi·수입지출도 hidden으로 온다). 내 일정은 관리자만 보는 탭 목록 밖이라
// 보는 중 숨김(VIEW_HIDDEN_TABS)으로만 빠지고, MediAi·ERP 마감·수입지출은 목록에 들어 관리자만 보는 숨김으로도 빠진다 → 넷 다 NEVER_HIDDEN에 넣지 않는다(specs/schedule AC-10111.4, specs/mediai AC-13007.2·AC-13007.4, specs/erp-tab AC-11409.3·AC-11409.4, specs/cashbook AC-13501.2·AC-13501.4)
// 입지 분석(/location)을 오가는 링크는 평범한 <a>라 브라우저가 새 문서를 받는다(ShellLink). 누른 탭·불러오기 줄은 그동안 보인다

// 탭 공통: 모든 폭 44px·좌우 12px·body, 키보드 초점은 탭 안쪽 2px accent 고리(4px 모서리). 올림 글자색은 짧게 바뀐다(transition 150ms, UI_GUIDE '짧은 반응 허용').
// 굵기·글자색은 종류마다 하나씩 준다. 전역 a 규칙·브라우저 기본 밑줄에 기대지 않게 글자색·no-underline을 직접 준다
const tabBase =
  'inline-flex h-11 shrink-0 items-center whitespace-nowrap rounded-control px-3 text-body no-underline transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
// 기본: muted 500, 올림 ink(ui-glow AC-17107.2)
const tabIdle = `${tabBase} font-medium text-muted hover:text-ink`
// 지금(또는 방금 누른) 탭: accent 600. 아래 2px 밑줄은 탭 자신이 아니라 nav 끝 탭 밑줄 하나가 이 탭 아래로 온다(data-tab-shown, AC-17107.2)
const tabCurrent = `${tabBase} font-semibold text-accent`

// 굵기가 바뀌어도 탭 폭이 흔들리지 않게, 지금 탭 굵기(600) 글자 폭을 보이지 않는 ::after로 미리 잡는다
function TabLabel({ label }: { label: string }) {
  return (
    <span
      data-label={label}
      className="inline-flex flex-col items-center after:invisible after:h-0 after:overflow-hidden after:font-semibold after:content-[attr(data-label)]"
    >
      {label}
    </span>
  )
}

// 수납일지 탭 옆 주황 점(spec google-link AC-8540.2, 시안 sunap.html .tdot — 7px 둥근 warning 점, 이름과 4px). 넣기 멈춤(lib/gsheet/status stopped —
// 마지막 넣기가 실패, 다른 PC의 멈춤도 서버 기록으로 채워짐)이면 그린다. 마우스를 올리면 말풍선, 화면 읽기에는 같은 글을 따로 준다. 다음 넣기가 되면 사라진다
const STOP_TEXT = '넣기가 멈췄어요'
const stoppedNow = () => fillStatus.get().stopped
const stoppedOnServer = () => null

function SheetStopDot() {
  const stopped = useSyncExternalStore(fillStatus.subscribe, stoppedNow, stoppedOnServer)
  if (stopped === null) return null
  return (
    <>
      <span aria-hidden="true" title={STOP_TEXT} className="ml-1 inline-block size-1.75 shrink-0 rounded-control bg-warning" />
      <span className="sr-only">{STOP_TEXT}</span>
    </>
  )
}

/** 탭 이름 뒤에 붙는 것: 원장·데스크 수납일지의 넣기 멈춤 점. 원장 '공지' 자리의 합 숫자는 그 자리가 붙인다(NoticeSumBadge) */
function badgeOf(path: string): ReactNode {
  if (path === '/sunap') return <SheetStopDot />
  return null
}

// 묶음 사이 칸막이(specs/tab-tidy AC-16901.1, 시안 .sep): 1px × 20px line-strong, 좌우 6px, 세로 가운데. 글자가 없고 화면 읽기가 읽지 않는다
function GroupSep() {
  return <span aria-hidden="true" className="mx-1.5 h-5 w-px shrink-0 self-center bg-line-strong" />
}

function TabLink({
  label,
  href,
  from,
  current,
  shown,
  pending,
  onPress,
  onFocus,
  badge,
}: {
  label: string
  href: string
  /** 지금 경로(입지 분석을 오가는 링크인지 ShellLink가 본다) */
  from: string
  /** 지금 경로의 탭(aria-current). 경로가 바뀔 때만 옮겨진다 */
  current: boolean
  /** 지금 탭 모양으로 보인다(누른 탭이 있으면 그 탭, 없으면 지금 탭) */
  shown: boolean
  /** 방금 누른 탭(data-pending) */
  pending: boolean
  onPress: (e: MouseEvent<HTMLAnchorElement>, href: string) => void
  onFocus: (e: FocusEvent<HTMLAnchorElement>) => void
  /** 이름 뒤에 붙는 것('공지' 자리의 안 읽은 수 합·수납일지 넣기 멈춤 점). 링크 글자 안이라 화면 읽기가 이름과 함께 읽는다 */
  badge?: ReactNode
}) {
  return (
    <ShellLink
      from={from}
      href={href}
      aria-current={current ? 'page' : undefined}
      data-pending={pending ? 'true' : undefined}
      data-tab-shown={shown ? '' : undefined}
      onClick={(e) => onPress(e, href)}
      onFocus={onFocus}
      className={shown ? tabCurrent : tabIdle}
    >
      <TabLabel label={label} />
      {badge}
    </ShellLink>
  )
}

// 띠가 넘칠 때만, 그 탭이 띠 밖으로 밀려 있으면 띠의 scrollLeft만 바꿔 보이게 한다
// (scrollIntoView는 창까지 밀 수 있다 — 띠가 넘치지 않으면 아무것도 하지 않는다)
function revealInStrip(strip: HTMLElement | null, item: Element | null | undefined) {
  if (!strip || !item || strip.scrollWidth <= strip.clientWidth) return
  const bar = strip.getBoundingClientRect()
  const box = item.getBoundingClientRect()
  if (box.left < bar.left) strip.scrollLeft += box.left - bar.left
  else if (box.right > bar.right) strip.scrollLeft += box.right - bar.right
}

// 탭 밑줄 (ui-glow AC-17107.2·AC-17107.3, design.md §7, 시안 docs/mockups/ui-glow/b #runner). nav 맨 끝 자식 하나(aria-hidden span)이고,
// 지금 탭 모양 요소(data-tab-shown — 누른 탭, 없으면 지금 탭, 더보기 안 탭이면 [더보기] 단추) 아래 옛 밑줄 자리(좌우 12px 안쪽 = 글자 폭)에 놓인다.
// 탭 줄 감싸개 밖이라 탭 링크끼리의 차례 · 이웃은 그대로다. 그런 자리가 없으면(/admin 등) 숨는다.
// 탭 띠가 넘쳐 밀린 탭이면 띠의 보이는 칸만큼만, 다 밀려 안 보이면 숨는다(옛 밑줄이 띠에 잘리던 것과 같다).
// 자리는 nav 기준 화면 자리(getBoundingClientRect)로 잰다 — 띠가 옆으로 밀려도, [더보기] 단추처럼 자리 기준 상자가 달라도 같은 셈이다.
// 다른 탭으로 옮기면 인라인 transform · width만 바뀌고 미끄러짐(250ms)은 globals.css가 움직임을 켠 기기에서만 준다(class · 타이머 없음).
// 처음 놓을 때 · 숨었다 다시 놓을 때 · 창 크기나 탭 폭이 바뀌거나 띠가 밀릴 때는 data-still을 붙여 그 자리에 바로 세우고 다음 프레임에 뗀다.
// 자리가 그대로면 아무것도 바꾸지 않는다(미끄러지는 중에 끊지 않는다)
const RUNNER_INSET = 12
const RUNNER_CLASS = 'pointer-events-none absolute bottom-0 left-0 h-0.5 bg-accent'

type RunnerSpot = { left: number; width: number }

function runnerSpot(nav: HTMLElement, strip: HTMLElement | null): RunnerSpot | null {
  const target = nav.querySelector<HTMLElement>('[data-tab-shown]')
  if (target === null) return null
  const box = target.getBoundingClientRect()
  let left = box.left + RUNNER_INSET
  let right = box.left + box.width - RUNNER_INSET
  if (strip?.contains(target)) {
    const view = strip.getBoundingClientRect()
    left = Math.max(left, view.left)
    right = Math.min(right, view.left + view.width)
  }
  return right > left ? { left: left - nav.getBoundingClientRect().left, width: right - left } : null
}

/** 탭 밑줄을 놓는다. place(false)는 새 자리로 미끄러지게, place(true)는 그 자리에 바로 세운다. watch가 바뀌면(탭 띠 칸이 바뀜) 지켜볼 탭을 다시 고른다 */
function useTabRunner(navRef: RefObject<HTMLElement | null>, stripRef: RefObject<HTMLElement | null>, watch: string) {
  const runnerRef = useRef<HTMLSpanElement>(null)
  const last = useRef<RunnerSpot | null>(null)
  const frame = useRef(0)

  // 밑줄의 hidden · data-still · 인라인 자리는 React가 그리지 않는 값이라 여기서만 바꾼다(다시 그려도 지워지지 않는다)
  const place = useCallback(
    (still: boolean) => {
      const runner = runnerRef.current
      const nav = navRef.current
      if (runner === null || nav === null) return
      const spot = runnerSpot(nav, stripRef.current)
      if (spot === null) {
        runner.hidden = true
        last.current = null
        return
      }
      const prev = last.current
      if (prev !== null && prev.left === spot.left && prev.width === spot.width) return
      last.current = spot
      const stand = still || prev === null
      if (stand) runner.setAttribute('data-still', '')
      runner.hidden = false
      runner.style.transform = `translateX(${spot.left}px)`
      runner.style.width = `${spot.width}px`
      if (!stand) return
      // 선 자리를 data-still인 채로 먼저 셈하게 한다 → 다음 프레임에 data-still을 떼도 움직이지 않는다
      void runner.offsetWidth
      cancelAnimationFrame(frame.current)
      frame.current = requestAnimationFrame(() => runner.removeAttribute('data-still'))
    },
    [navRef, stripRef],
  )

  // 창 크기 · 탭 줄과 탭 · [더보기] 단추 폭(글꼴 · 숫자 · 넣기 멈춤 점) · 띠 밀림이 바뀌면 그 자리에 바로 다시 세운다
  useEffect(() => {
    const nav = navRef.current
    const strip = stripRef.current
    const stand = () => place(true)
    window.addEventListener('resize', stand)
    strip?.addEventListener('scroll', stand, { passive: true })
    const sizes = typeof ResizeObserver === 'undefined' || nav === null ? null : new ResizeObserver(stand)
    if (sizes !== null && nav !== null) for (const el of [nav, ...Array.from(nav.querySelectorAll('a, button'))]) sizes.observe(el)
    return () => {
      window.removeEventListener('resize', stand)
      strip?.removeEventListener('scroll', stand)
      sizes?.disconnect()
    }
  }, [navRef, stripRef, place, watch])
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  return { runnerRef, place }
}

// 새 탭·새 창으로 여는 누름(보조키·왼쪽 아닌 단추)은 이 창의 경로를 바꾸지 않는다 → 누른 탭으로 정하지 않는다
const opensElsewhere = (e: MouseEvent) => e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey

// 누른 주소의 탭을 찾는 곳: MENU와 관리자의 입지 분석·컨설팅, 모두의 자료실, 원장·관리자의 내 일정·MediAi·ERP 마감·수입지출·공지사항
const TABS = [...MENU, LOCATION_TAB, LIBRARY_TAB, SCHEDULE_TAB, MEDIAI_TAB, ERP_TAB, CASHBOOK_TAB, ANNOUNCE_TAB, CONSULTING_TAB]
// 숨김(hidden)에서 빼지 않는 늘 보이는 탭. 체험판에서는 주 관리자가 이 둘도 끌 수 있다(specs/demo AC-14009.5)
const NEVER_HIDDEN = [LIBRARY_TAB, ANNOUNCE_TAB]

/** 탭 띠에 그릴 칸 하나: 탭 하나, 또는 '공지' 자리(보이는 둘, 1개 이상) */
type StripSlot = { kind: 'tab'; item: MenuItem } | { kind: 'notice'; members: readonly MenuItem[] }

export function TabBar({
  desk = false,
  isAdmin = false,
  hidden = [],
}: {
  desk?: boolean
  isAdmin?: boolean
  /** 숨긴 탭(multi-admin). 없으면 빈 목록 */
  hidden?: readonly MenuPath[]
} = {}) {
  const pathname = usePathname()
  const inDemo = useDemo()
  // 보이는 탭: 늘 보이는 탭(체험판 밖)이거나 숨김에 없는 탭 — 지금 거르기 그대로
  const shownTab = (item: MenuItem) => (!inDemo && NEVER_HIDDEN.includes(item)) || !hidden.includes(item.path)
  // 탭 띠의 묶음: 데스크는 칸막이 없는 한 묶음(DESK_TABS), 원장·관리자는 묶음마다 보이는 칸만 남기고 빈 묶음은 버린다(AC-16901.3)
  const groups: StripSlot[][] = desk
    ? [DESK_TABS.filter(shownTab).map((item) => ({ kind: 'tab', item }))]
    : (isAdmin ? ADMIN_TAB_GROUPS : OWNER_TAB_GROUPS)
        .map((group) =>
          group.flatMap((slot): StripSlot[] => {
            if (slot !== 'notice') return shownTab(slot) ? [{ kind: 'tab', item: slot }] : []
            const members = NOTICE_MEMBERS.filter(shownTab)
            return members.length > 0 ? [{ kind: 'notice', members }] : []
          }),
        )
        .filter((group) => group.length > 0)
  const navRef = useRef<HTMLElement>(null)
  const stripRef = useRef<HTMLDivElement>(null)
  // 탭 띠 칸(묶음 · 주소). 바뀌면 탭 밑줄이 지켜볼 탭을 다시 고른다
  const slots = groups.map((group) => group.map((slot) => (slot.kind === 'tab' ? slot.item.path : slot.members.map((m) => m.path).join('+'))).join(',')).join('|')
  const { runnerRef, place } = useTabRunner(navRef, stripRef, slots)
  // 지금 탭: 탭의 path·owns 중 가장 길게 맞는 자리(menu.ts, /claim/setup은 청구가 아니라 설정 자리). /admin에는 지금 탭이 없다
  const current = currentMenuLabel(pathname)

  // 누른 탭(ui-90 AC-405.2): 누른 주소와 누를 때의 경로. 경로가 바뀌면(이동이 끝나면) 지운다
  const [pending, setPending] = useState<{ href: string; from: string } | null>(null)
  if (pending !== null && pending.from !== pathname) setPending(null)
  const pendingHref = pending?.href ?? null
  // 누른 주소의 탭 이름과, 지금 탭 모양으로 보일 이름(누른 탭이 있으면 그것, 없으면 지금 탭) — [더보기] 단추가 쓴다
  const pendingLabel = pendingHref === null ? null : (TABS.find((item) => item.path === pendingHref)?.label ?? null)
  const shownLabel = pendingHref === null ? current : pendingLabel
  // 누를 때마다 새 불러오기 줄을 그려 0에서 다시 차오르게 한다(LoadBar)
  const [presses, setPresses] = useState(0)

  const press = (e: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (opensElsewhere(e)) return
    // 지금 주소를 누르면 새 줄은 없다. 앞서 누른 탭이 있으면 거둔다: 같은 주소 이동이 앞의 이동을 버려 경로가 바뀌지 않으므로
    // (Next 15.5 app-router-instance) 그대로 두면 누른 탭과 80% 줄이 남는다. 누른 탭이 없으면 아무것도 바뀌지 않는다
    if (href === pathname) {
      setPending(null)
      return
    }
    setPending({ href, from: pathname })
    setPresses((n) => n + 1)
  }

  // 새 문서로 떠난 뒤(입지 분석을 오가는 링크) 뒤로 가기로 이 화면이 그대로 돌아오면(뒤로 가기 캐시, pageshow persisted)
  // 경로가 그대로라 누른 탭·불러오기 줄이 남는다 → 거둔다
  useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) setPending(null)
    }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [])

  // 지금 탭(누른 탭이 있으면 그 탭)이 밀려 안 보이면 보이게 옮기고(AC-008.7), 옮긴 띠에서 탭 밑줄을 새 자리로 보낸다(ui-glow AC-17107.3).
  // 그리기 전에 한다: 밑줄이 옛 자리로 한 번 보였다가 옮겨 가지 않는다
  useLayoutEffect(() => {
    const strip = stripRef.current
    revealInStrip(strip, strip?.querySelector('[data-pending="true"]') ?? strip?.querySelector('[aria-current="page"]'))
    place(false)
  }, [pathname, pendingHref, slots, place])

  return (
    <nav ref={navRef} aria-label="메뉴" className="relative flex border-b border-line">
      {/* 탭 줄 감싸개(AC-2702.4): 1024px 이상 1280 폭 가운데(넓게 쓰는 화면에서도 그대로, tab-steady AC-17001.1). position이 없어 폰 판의 기준은 nav 그대로다 */}
      <div className="flex min-w-0 flex-1 lg:mx-auto lg:max-w-7xl">
        {/* 탭 띠: 묶음 다섯과 사이 칸막이(AC-16901.1), 관리자는 + 칸막이 · 컨설팅(AC-16901.2). 넘치면 이것만 옆으로 밀린다. 키보드 초점이 간 탭도 보이게 띠만 민다(ui-90 AC-416.5) */}
        <div ref={stripRef} className="min-w-0 flex-1 overflow-x-auto [scrollbar-width:thin]">
          {/* 탭 줄 하나(감싸개를 더하지 않는다). 1024px 이상은 위쪽 띠 안쪽과 같은 1280 폭·좌우 24px로 가운데에 놓인다.
              첫 탭은 왼쪽으로 12px 당겨 글자가 로고 왼쪽 끝과 맞는다(모든 폭, 시안의 폰 줄도 글자 16px로 맞음) */}
          <div className="flex w-max min-w-full items-stretch px-6 max-md:px-4 lg:mx-auto lg:w-full lg:min-w-0 lg:max-w-7xl [&>:first-child]:-ml-3">
            {groups.map((group, at) => (
              <Fragment key={at}>
                {at > 0 && <GroupSep />}
                {group.map((slot) => {
                  if (slot.kind === 'tab') {
                    const { item } = slot
                    return (
                      <TabLink
                        key={item.label}
                        label={item.label}
                        href={item.path}
                        from={pathname}
                        current={current === item.label}
                        shown={pendingHref === null ? current === item.label : pendingHref === item.path}
                        pending={pendingHref === item.path}
                        onPress={press}
                        onFocus={(e) => revealInStrip(stripRef.current, e.currentTarget)}
                        badge={badgeOf(item.path)}
                      />
                    )
                  }
                  // '공지' 자리: 보이는 첫 항목의 주소로 가고, 지금 탭 · 누른 탭은 보이는 둘 가운데 하나일 때다(AC-16902.1·AC-16902.2)
                  const { members } = slot
                  const isCurrent = members.some((m) => m.label === current)
                  const isPending = pendingHref !== null && members.some((m) => m.path === pendingHref)
                  return (
                    <TabLink
                      key={NOTICE_TAB_LABEL}
                      label={NOTICE_TAB_LABEL}
                      href={members[0]!.path}
                      from={pathname}
                      current={isCurrent}
                      shown={pendingHref === null ? isCurrent : isPending}
                      pending={isPending}
                      onPress={press}
                      onFocus={(e) => revealInStrip(stripRef.current, e.currentTarget)}
                      badge={<NoticeSumBadge notices={members.includes(NOTICE_MEMBERS[0]!)} announce={members.includes(ANNOUNCE_TAB)} />}
                    />
                  )
                })}
              </Fragment>
            ))}
          </div>
        </div>
        {!desk && <MoreMenu pathname={pathname} current={current} shown={shownLabel} pending={pendingLabel} onPress={press} isAdmin={isAdmin} hidden={hidden} />}
      </div>
      <LoadBar key={presses} active={pending !== null} />
      <span ref={runnerRef} aria-hidden="true" data-tab-runner="" className={RUNNER_CLASS} />
    </nav>
  )
}
