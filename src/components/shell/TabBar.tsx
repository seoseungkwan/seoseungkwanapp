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
  type CSSProperties,
  type FocusEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { ClaimFixBadge } from '@/components/claim/morning/ClaimFixBadge'
import { useDemo } from '@/components/demo/useDemo'
import { fillStatus } from '@/lib/gsheet/status'
import { LoadBar } from './LoadBar'
import {
  ANNOUNCE_TAB,
  CASHBOOK_TAB,
  CONSULTING_TAB,
  ERP_TAB,
  LIBRARY_TAB,
  LOCATION_TAB,
  MEDIAI_TAB,
  MENU,
  NOTICE_MEMBERS,
  NOTICE_TAB_LABEL,
  SCHEDULE_TAB,
  currentMenuLabel,
  type MenuPath,
} from './menu'
import { MoreMenu, ShellLink, opensNewDocument } from './MoreMenu'
import { NoticeSumBadge } from './NoticeSumBadge'
import { PhoneBar } from './PhoneBar'
import { VIEW_SHIFT, barSlots, moreGroups, stripGroups } from './tabSlots'
import { usePhone } from './usePhone'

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
// 옆 숫자는 보이는 쪽의 안 읽은 수 합(NoticeSumBadge, AC-16902.3). 수납일지 옆에는 넣기 멈춤 점, 청구 옆에는 고칠 환자 수. 다른 탭에는 붙는 것이 없다.
// 주요 메뉴 가운데 카톡알림은 환자 탭 도구 줄에 있어 여기에는 없다(specs/kakao-alimtalk AC-11301.1).
// 데스크 계정(desk 참, desk-feedback AC-6306.2): 탭 띠 = 업무일지·수납일지·예약·카톡알림과 끝의 자료실(DESK_TABS, specs/library AC-8108.3)뿐이고 칸막이 · [더보기]가 없다(공지 · 숫자 없음, AC-2759.4 · AC-16901.4).
// 관리자 값(isAdmin)은 탭 띠 맨 끝의 컨설팅(specs/consulting AC-13201.1)과 [더보기] 판의 입지 분석·컨설팅에만 쓴다(specs/location AC-7901.1). 데스크에게는 관리자 값이 참이어도 둘 다 없다.
// 관리자만 보는 탭(hidden, multi-admin AC-7706.3): 숨긴 탭은 탭 띠와 [더보기] 판에서 뺀다. 없거나 비면 지금 그대로다. 자료실·공지사항은 늘 보이는 탭이라 빼지 않는다
// (다른 의원 보는 중 빼는 예약·카톡알림·환자·청구·내 일정·ERP 마감·MediAi·수입지출도 hidden으로 온다). 내 일정은 관리자만 보는 탭 목록 밖이라
// 보는 중 숨김(VIEW_HIDDEN_TABS)으로만 빠지고, MediAi·ERP 마감·수입지출은 목록에 들어 관리자만 보는 숨김으로도 빠진다 → 넷 다 NEVER_HIDDEN에 넣지 않는다(specs/schedule AC-10111.4, specs/mediai AC-13007.2·AC-13007.4, specs/erp-tab AC-11409.3·AC-11409.4, specs/cashbook AC-13501.2·AC-13501.4)
// 입지 분석(/location)을 오가는 링크는 평범한 <a>라 브라우저가 새 문서를 받는다(ShellLink). 누른 탭·불러오기 줄은 그동안 보이고, 본문 나감(data-depart)은 하지 않는다
// (떠나기를 취소하면 — 업무일지 저장 안 됨 물음(beforeunload) — 경로가 그대로이고 pageshow도 없어 나감 표시가 남으면 본문이 안 보이고 눌리지 않는다).
// 뒤로 · 앞으로 가기(popstate)가 오면 누른 탭을 거둔다(그 이동은 버려진다 — 경로가 그대로여도 남지 않게)
// 시안 B(ui-mockb REQ-17202 AC-17202.5 · AC-17202.6 · AC-17202.8 · AC-17202.9, 시안 docs/mockups/ui-glow/b nav · .nav-tab · #runner · #progress · changeView):
// 탭 줄 52px(탭 · [더보기] h-13), 감싸개는 위쪽 띠 · 본문과 같은 min(89%, 1540px) 가운데, 글자 15px(감싸개 한 곳의 인라인 글자 크기 — 15px 글자 토큰이 없다).
// 탭 좌우 16px(시안 clamp(12px, 1.12vw, 20px)의 1440 값), 첫 탭은 왼쪽 0(글자가 로고 왼쪽 끝과 맞음), 칸 사이 5px, 칸막이 1px × 16px line · 좌우 6px.
// 지금 탭 모양 요소(누른 탭, 없으면 지금 탭, 더보기 안이면 [더보기] 단추)에 data-current(globals.css 글자 빛).
// 맨 위 3px 띠(LoadBar)는 nav 바로 뒤 형제다(첫 진입에 nav가 옆에서 들어와도 창 맨 위에 그대로) — 채움 = (지금 탭 모양 칸 차례 + 1) / 칸 수, 누른 뒤 경로가 그대로인 동안 data-loading.
// 탭을 누르면 경로가 바뀌기를 기다리지 않고 본문 무대([data-view-stage], ViewStage)에 data-depart와 --shift(누른 칸이 앞이면 -90px, 뒤면 90px)를 단다.
// 경로가 바뀌면 ViewStage가 떼고 data-arrive로 들여보낸다. 누름을 막거나 늦추지 않는다(이 파일에 타이머가 없다).
// 첫 진입 표시(ShellRoot의 data-enter) 아래 움직임이 잡을 표시: nav data-tabbar, 탭 · [더보기] data-tab + 차례 --i, 밑줄 data-runner

// 탭 공통: 모든 폭 52px·좌우 16px·글자 15px(탭 줄 감싸개가 준다), 키보드 초점은 탭 안쪽 2px accent 고리(control 모서리). 올림 글자색은 짧게 바뀐다(transition 150ms, UI_GUIDE '짧은 반응 허용').
// 굵기·글자색은 종류마다 하나씩 준다. 전역 a 규칙·브라우저 기본 밑줄에 기대지 않게 글자색·no-underline을 직접 준다
const tabBase =
  'inline-flex h-13 shrink-0 items-center whitespace-nowrap rounded-control px-4 no-underline transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
/** 탭 줄 글자 15px(시안 .nav-tab font-size). 글자 크기 토큰에 15px이 없어 감싸개 한 곳에 인라인으로 주고 탭 · [더보기]는 물려받는다 */
const TAB_FONT = { fontSize: '15px' } as const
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

/** 탭 이름 뒤에 붙는 것: 원장·데스크 수납일지의 넣기 멈춤 점, 청구의 고칠 환자 수(specs/claim-morning AC-20705.1). 원장 '공지' 자리의 합 숫자는 그 자리가 붙인다(NoticeSumBadge) */
function badgeOf(path: MenuPath): ReactNode {
  if (path === '/sunap') return <SheetStopDot />
  if (path === '/claim') return <ClaimFixBadge />
  return null
}

// 묶음 사이 칸막이(specs/tab-tidy AC-16901.1, 시안 B .sep): 1px × 16px line, 좌우 6px, 세로 가운데. 글자가 없고 화면 읽기가 읽지 않는다
function GroupSep() {
  return <span aria-hidden="true" className="mx-1.5 h-4 w-px shrink-0 self-center bg-line" />
}

function TabLink({
  label,
  href,
  from,
  current,
  shown,
  pending,
  order,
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
  /** 탭 줄 안 차례(첫 진입 등장 --i, 0부터 — [더보기]가 마지막) */
  order: number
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
      data-current={shown ? '' : undefined}
      data-tab=""
      style={{ '--i': order } as CSSProperties}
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
// 지금 탭 모양 요소(data-tab-shown — 누른 탭, 없으면 지금 탭, 더보기 안 탭이면 [더보기] 단추) 아래 시안 자리(좌우 10px 안쪽 — 첫 탭은 왼쪽 0, [더보기]는 오른쪽 0)에 놓인다.
// 시안처럼 nav 아래 1px 선 위에 겹친다(-bottom-px). 첫 진입(data-enter)의 등장 움직임이 탭을 옮기는(transform) 동안 재도 그 옮김을 빼고 제자리를 잰다.
// 탭 줄 감싸개 밖이라 탭 링크끼리의 차례 · 이웃은 그대로다. 그런 자리가 없으면(/admin 등) 숨는다.
// 탭 띠가 넘쳐 밀린 탭이면 띠의 보이는 칸만큼만, 다 밀려 안 보이면 숨는다(옛 밑줄이 띠에 잘리던 것과 같다).
// 자리는 nav 기준 화면 자리(getBoundingClientRect)로 잰다 — 띠가 옆으로 밀려도, [더보기] 단추처럼 자리 기준 상자가 달라도 같은 셈이다.
// 다른 탭으로 옮기면 인라인 transform · width만 바뀌고 미끄러짐(250ms)은 globals.css가 움직임을 켠 기기에서만 준다(class · 타이머 없음).
// 처음 놓을 때 · 숨었다 다시 놓을 때 · 창 크기나 탭 폭이 바뀌거나 띠가 밀릴 때는 data-still을 붙여 그 자리에 바로 세우고 다음 프레임에 뗀다.
// 자리가 그대로면 아무것도 바꾸지 않는다(미끄러지는 중에 끊지 않는다)
const RUNNER_INSET = 10
const RUNNER_CLASS = 'pointer-events-none absolute -bottom-px left-0 h-0.5 bg-accent'

type RunnerSpot = { left: number; width: number }

// 그 요소 자신의 옮김(transform translateX)만큼. 움직임이 없으면(jsdom · 평소) 0
function shiftOf(el: HTMLElement): number {
  const transform = getComputedStyle(el).transform
  if (!transform || transform === 'none' || typeof DOMMatrixReadOnly === 'undefined') return 0
  return new DOMMatrixReadOnly(transform).m41
}

function runnerSpot(nav: HTMLElement, strip: HTMLElement | null): RunnerSpot | null {
  const target = nav.querySelector<HTMLElement>('[data-tab-shown]')
  if (target === null) return null
  const box = target.getBoundingClientRect()
  const at = box.left - shiftOf(target)
  // 첫 탭은 왼쪽 여백이 없고(시안 dashboard padding-left 0), [더보기]는 오른쪽 여백이 2px이다(시안 :last-of-type)
  const more = target.tagName === 'BUTTON'
  // [더보기]도 자기 감싸개의 첫 자식이라 첫 탭 셈에서 뺀다(첫 탭은 탭 띠 줄의 첫 링크뿐)
  const first = !more && target.parentElement?.firstElementChild === target
  let left = at + (first ? 0 : RUNNER_INSET)
  let right = at + box.width - (more ? 0 : RUNNER_INSET)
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
  const last = useRef<(RunnerSpot & { on: HTMLElement }) | null>(null)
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
      // 폰 폭에 갔다 오면 밑줄이 새로 생긴다 → 옛 밑줄의 자리는 '앞 자리'가 아니다(phone-app AC-19301.5)
      const prev = last.current?.on === runner ? last.current : null
      if (prev !== null && prev.left === spot.left && prev.width === spot.width) return
      last.current = { ...spot, on: runner }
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

/** 본문 무대(ViewStage의 [data-view-stage]). 앱 틀 밖(탭 줄만 그린 시험)에는 없다 */
const viewStage = () => document.querySelector<HTMLElement>('[data-view-stage]')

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
  // 탭 띠의 묶음(tabSlots — 데스크는 칸막이 없는 한 묶음, 원장·관리자는 빈 묶음을 버린 묶음 다섯(+ 컨설팅), AC-16901.3)과 맨 위 띠 칸 차례
  const options = { desk, isAdmin, hidden, inDemo }
  const groups = stripGroups(options)
  const bar = barSlots(options)
  // [더보기] 단추의 등장 차례: 탭 띠 탭 수(칸막이 빼고) 다음. 데스크 · 빈 [더보기]는 없다
  const tabCount = groups.reduce((sum, group) => sum + group.length, 0)
  const hasMore = moreGroups(options).length > 0
  const navRef = useRef<HTMLElement>(null)
  const stripRef = useRef<HTMLDivElement>(null)
  // 탭 띠 칸(묶음 · 주소). 바뀌면 탭 밑줄이 지켜볼 탭을 다시 고른다
  const slots = groups.map((group) => group.map((slot) => (slot.kind === 'tab' ? slot.item.path : slot.members.map((m) => m.path).join('+'))).join(',')).join('|')
  // 폰(768px 미만)이면 탭 줄 대신 아래 메뉴를 그린다(specs/phone-app REQ-19301). 폭이 바뀌어 탭 줄이 다시 생기면 밑줄도 다시 지켜본다
  const phone = usePhone()
  const { runnerRef, place } = useTabRunner(navRef, stripRef, phone ? '' : slots)
  // 지금 탭: 탭의 path·owns 중 가장 길게 맞는 자리(menu.ts, /claim/setup은 청구가 아니라 설정 자리). /admin에는 지금 탭이 없다
  const current = currentMenuLabel(pathname)

  // 누른 탭(ui-90 AC-405.2): 누른 주소와 누를 때의 경로, 새 문서로 가는 누름인지(doc). 경로가 바뀌면(이동이 끝나면) 지운다
  const [pending, setPending] = useState<{ href: string; from: string; doc: boolean } | null>(null)
  if (pending !== null && pending.from !== pathname) setPending(null)
  const pendingHref = pending?.href ?? null
  // 누른 주소의 탭 이름과, 지금 탭 모양으로 보일 이름(누른 탭이 있으면 그것, 없으면 지금 탭) — [더보기] 단추가 쓴다
  const pendingLabel = pendingHref === null ? null : (TABS.find((item) => item.path === pendingHref)?.label ?? null)
  const shownLabel = pendingHref === null ? current : pendingLabel
  // 맨 위 띠 채움(AC-17202.6): 지금 탭 모양 칸 차례 + 1 / 칸 수. 칸이 없는 화면(/admin)은 0
  const shownOrder = bar.orderOf(shownLabel)
  const fill = shownOrder < 0 || bar.count === 0 ? 0 : (shownOrder + 1) / bar.count
  // 본문 나감(AC-17202.8): 다른 탭을 눌렀으면 누른 칸이 앞이면 왼쪽(-90px), 뒤면 오른쪽(90px)으로 — 경로가 바뀌면(누른 탭이 지워지면) 거둔다.
  // 새 문서로 가는 누름(pending.doc)은 내보내지 않는다: 옛 화면은 새 문서가 올 때까지 그대로 보이고, 떠나기를 취소해도 본문이 남는다
  const departShift =
    pending === null || pending.doc || pendingLabel === null || pendingLabel === current
      ? null
      : bar.orderOf(pendingLabel) < bar.orderOf(current)
        ? `-${VIEW_SHIFT}`
        : VIEW_SHIFT

  const press = (e: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (opensElsewhere(e)) return
    // 지금 주소를 누르면 새 줄은 없다. 앞서 누른 탭이 있으면 거둔다: 같은 주소 이동이 앞의 이동을 버려 경로가 바뀌지 않으므로
    // (Next 15.5 app-router-instance) 그대로 두면 누른 탭과 80% 줄이 남는다. 누른 탭이 없으면 아무것도 바뀌지 않는다
    if (href === pathname) {
      setPending(null)
      return
    }
    setPending({ href, from: pathname, doc: opensNewDocument(pathname, href) })
  }

  // 새 문서로 떠난 뒤(입지 분석을 오가는 링크) 뒤로 가기로 이 화면이 그대로 돌아오면(뒤로 가기 캐시, pageshow persisted)
  // 경로가 그대로라 누른 탭·불러오기 줄이 남는다 → 거둔다. 누른 뒤 뒤로 · 앞으로 가기(popstate)가 와도 그 이동은 버려진다 → 거둔다(안전망)
  useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) setPending(null)
    }
    const onPopState = () => setPending(null)
    window.addEventListener('pageshow', onPageShow)
    window.addEventListener('popstate', onPopState)
    return () => {
      window.removeEventListener('pageshow', onPageShow)
      window.removeEventListener('popstate', onPopState)
    }
  }, [])

  // 지금 탭(누른 탭이 있으면 그 탭)이 밀려 안 보이면 보이게 옮기고(AC-008.7), 옮긴 띠에서 탭 밑줄을 새 자리로 보낸다(ui-glow AC-17107.3).
  // 그리기 전에 한다: 밑줄이 옛 자리로 한 번 보였다가 옮겨 가지 않는다
  useLayoutEffect(() => {
    const strip = stripRef.current
    revealInStrip(strip, strip?.querySelector('[data-pending="true"]') ?? strip?.querySelector('[aria-current="page"]'))
    place(false)
  }, [pathname, pendingHref, slots, phone, place])

  // 본문 나감 표시(data-depart · --shift)는 React가 그리지 않는 값이라 여기서 단다. 나가는 동안 지난 들어옴(data-arrive)은 뗀다(CSS가 들어옴을 이기게 두지 않는다).
  // 그리기 전에 한다: 누른 그 프레임부터 나가기 시작한다. 경로가 바뀐 뒤 들여보내기는 ViewStage가 한다
  useLayoutEffect(() => {
    const stage = viewStage()
    if (stage === null) return
    if (departShift === null) {
      stage.removeAttribute('data-depart')
      return
    }
    stage.style.setProperty('--shift', departShift)
    stage.removeAttribute('data-arrive')
    stage.setAttribute('data-depart', '')
  }, [departShift])

  // 탭의 등장 차례(--i): 앞 묶음들의 탭 수 + 묶음 안 차례(칸막이는 세지 않는다)
  const startOf = (at: number) => groups.slice(0, at).reduce((sum, group) => sum + group.length, 0)
  if (phone) {
    return (
      <>
        <PhoneBar pathname={pathname} options={options} current={current} shown={shownLabel} pendingHref={pendingHref} onPress={press} badgeOf={badgeOf} />
        <LoadBar fill={fill} loading={pending !== null} />
      </>
    )
  }
  return (
    <>
      {/* max-md:hidden: 폰인지 알기 전 첫 그림에서도 폰에는 위쪽 탭 줄이 비치지 않는다(phone-app AC-19301.6) */}
      <nav ref={navRef} aria-label="메뉴" data-tabbar="" className="relative flex border-b border-line max-md:hidden">
        {/* 탭 줄 감싸개: 위쪽 띠 · 본문과 같은 min(89%, 1540px) 가운데(넓게 쓰는 화면에서도 그대로, tab-steady AC-17001.1 · ui-mockb AC-17202.1). 글자 15px은 여기 한 곳 */}
        <div className="mx-auto flex w-[min(89%,1540px)] min-w-0" style={TAB_FONT}>
          {/* 탭 띠: 묶음 다섯과 사이 칸막이(AC-16901.1), 관리자는 + 칸막이 · 컨설팅(AC-16901.2). 넘치면 이것만 옆으로 밀린다. 키보드 초점이 간 탭도 보이게 띠만 민다(ui-90 AC-416.5) */}
          {/* relative: 탭 숫자 표시 안 화면 읽기용 글(sr-only, absolute)이 띠 밖 nav를 기준으로 잡혀 폰 문서를 넓히던 것을 막는다(mobile-ui AC-18705.1) */}
          <div ref={stripRef} className="relative min-w-0 flex-1 overflow-x-auto [scrollbar-width:thin]">
            {/* 탭 줄 하나(감싸개를 더하지 않는다). 칸 사이 5px(시안 nav gap). 첫 탭은 왼쪽 여백이 없어 글자가 로고 왼쪽 끝과 맞는다(시안 dashboard padding-left 0) */}
            <div className="flex w-max min-w-full items-stretch gap-1.25 [&>:first-child]:pl-0">
              {groups.map((group, at) => (
                <Fragment key={at}>
                  {at > 0 && <GroupSep />}
                  {group.map((slot, index) => {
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
                          order={startOf(at) + index}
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
                        order={startOf(at) + index}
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
          {!desk && hasMore && (
            <MoreMenu pathname={pathname} current={current} shown={shownLabel} pending={pendingLabel} onPress={press} isAdmin={isAdmin} hidden={hidden} order={tabCount} />
          )}
        </div>
        <span ref={runnerRef} aria-hidden="true" data-tab-runner="" data-runner="" className={RUNNER_CLASS} />
      </nav>
      <LoadBar fill={fill} loading={pending !== null} />
    </>
  )
}
