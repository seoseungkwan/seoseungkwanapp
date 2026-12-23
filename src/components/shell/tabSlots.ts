import {
  ADMIN_TAB_GROUPS,
  ANNOUNCE_TAB,
  CONSULTING_TAB,
  DESK_TABS,
  LIBRARY_TAB,
  LOCATION_TAB,
  MORE_MENU,
  NOTICE_MEMBERS,
  OWNER_TAB_GROUPS,
  type MenuItem,
  type MenuLabel,
  type MenuPath,
} from './menu'

// 탭 띠 · [더보기] 창의 칸 (tab-tidy AC-16901.1~16901.4 · AC-16904.1~16904.3, multi-admin AC-7706.3, specs/demo AC-14009.5).
// TabBar(탭 띠) · MoreMenu([더보기] 창) · 맨 위 띠 채움 · 본문 들어옴 방향(ui-mockb AC-17202.6 · AC-17202.8)이 같은 차례를 쓰도록 한 곳에서 셈한다.
// React · 저장소를 쓰지 않는 순수 셈이다

/** 본문이 나가고 들어오는 거리(시안 changeView --shift ±90px) */
export const VIEW_SHIFT = '90px'

/** 칸을 고르는 값: 데스크 · 관리자 · 숨긴 탭 · 체험판 안인가 */
export type SlotOptions = { desk?: boolean; isAdmin?: boolean; hidden?: readonly MenuPath[]; inDemo?: boolean }

/** 탭 띠에 그릴 칸 하나: 탭 하나, 또는 '공지' 자리(보이는 둘, 1개 이상) */
export type StripSlot = { kind: 'tab'; item: MenuItem } | { kind: 'notice'; members: readonly MenuItem[] }

// 숨김(hidden)에서 빼지 않는 늘 보이는 탭. 체험판에서는 주 관리자가 이 둘도 끌 수 있다(specs/demo AC-14009.5)
const NEVER_HIDDEN = [LIBRARY_TAB, ANNOUNCE_TAB]

/** 탭 띠의 묶음: 데스크는 칸막이 없는 한 묶음(DESK_TABS), 원장·관리자는 묶음마다 보이는 칸만 남기고 빈 묶음은 버린다(AC-16901.3) */
export function stripGroups({ desk = false, isAdmin = false, hidden = [], inDemo = false }: SlotOptions): StripSlot[][] {
  // 보이는 탭: 늘 보이는 탭(체험판 밖)이거나 숨김에 없는 탭
  const shownTab = (item: MenuItem) => (!inDemo && NEVER_HIDDEN.includes(item)) || !hidden.includes(item.path)
  if (desk) return [DESK_TABS.filter(shownTab).map((item) => ({ kind: 'tab', item }))]
  return (isAdmin ? ADMIN_TAB_GROUPS : OWNER_TAB_GROUPS)
    .map((group) =>
      group.flatMap((slot): StripSlot[] => {
        if (slot !== 'notice') return shownTab(slot) ? [{ kind: 'tab', item: slot }] : []
        const members = NOTICE_MEMBERS.filter(shownTab)
        return members.length > 0 ? [{ kind: 'notice', members }] : []
      }),
    )
    .filter((group) => group.length > 0)
}

// [더보기] 창 항목은 MORE_MENU(그 여섯)에서 꺼낸다 — 창 차례만 바꾸고 항목은 그대로다(AC-16904.3)
const menuItem = (path: MenuPath): MenuItem => MORE_MENU.find((item) => item.path === path)!
/** 관리자만 보는 칸: AI 리포트 묶음 다음의 입지 분석·컨설팅. 이름 뒤에 중립 칩 '관리자만' */
export const ADMIN_ONLY: readonly MenuItem[] = [LOCATION_TAB, CONSULTING_TAB]
// 창 묶음(AC-16904.1): 의원 살림 → 분석 → 자료실 · 설정. 관리자는 분석 다음에 관리자만 묶음(AC-16904.2)
const HOUSE: readonly MenuItem[] = [menuItem('/staff'), menuItem('/inventory'), menuItem('/contacts'), menuItem('/forms')]
const ANALYSIS: readonly MenuItem[] = [menuItem('/ai-report')]
const LAST: readonly MenuItem[] = [LIBRARY_TAB, menuItem('/settings')]
const OWNER_MORE: readonly (readonly MenuItem[])[] = [HOUSE, ANALYSIS, LAST]
const ADMIN_MORE: readonly (readonly MenuItem[])[] = [HOUSE, ANALYSIS, ADMIN_ONLY, LAST]

/** [더보기] 창의 묶음(묶음 차례, 묶음마다 숨김 거르기 — 자료실은 체험판 밖에서 늘 보임). 빈 묶음은 버린다. 데스크는 [더보기]가 없다 */
export function moreGroups({ desk = false, isAdmin = false, hidden = [], inDemo = false }: SlotOptions): MenuItem[][] {
  if (desk) return []
  return (isAdmin ? ADMIN_MORE : OWNER_MORE)
    .map((group) => group.filter((item) => (!inDemo && item === LIBRARY_TAB) || !hidden.includes(item.path)))
    .filter((group) => group.length > 0)
}

/** [더보기] 단추가 이름을 보일 창 항목. 탭 띠에도 있는 컨설팅은 뺀다(지금 탭 모양이 둘이 되지 않게) */
export const inMore = (items: readonly MenuItem[], label: MenuLabel | null) => items.find((m) => m !== CONSULTING_TAB && m.label === label) ?? null

/**
 * 맨 위 띠 · 본문 들어옴이 쓰는 칸 차례(시안 positions): 탭 띠 칸들(칸막이 빼고) 다음에 [더보기](창 항목이 있으면) 하나.
 * '공지' 자리는 보이는 둘의 이름, [더보기]는 창 항목 이름(컨설팅 빼고)을 품는다
 */
export function barSlots(options: SlotOptions): { count: number; orderOf: (label: MenuLabel | null) => number } {
  const slots: (readonly MenuLabel[])[] = stripGroups(options)
    .flat()
    .map((slot) => (slot.kind === 'tab' ? [slot.item.label] : slot.members.map((m) => m.label)))
  const more = moreGroups(options).flat()
  if (more.length > 0) slots.push(more.filter((item) => item !== CONSULTING_TAB).map((item) => item.label))
  return {
    count: slots.length,
    orderOf: (label) => (label === null ? -1 : slots.findIndex((labels) => labels.includes(label))),
  }
}

/** 맨 위 띠 채움(0~1): (칸 차례 + 1) / 칸 수(AC-17202.6). 칸이 없는 화면(/admin 등)은 0 */
export function barFill(options: SlotOptions, label: MenuLabel | null): number {
  const { count, orderOf } = barSlots(options)
  const at = orderOf(label)
  return at < 0 || count === 0 ? 0 : (at + 1) / count
}

// ── 폰(768px 미만) 아래 메뉴 · 전체 메뉴 (specs/phone-app REQ-19301 · REQ-19302). 위 stripGroups · moreGroups의 결과에서만 고른다 → 숨김 · 관리자 · 체험판 규칙이 한 곳이다

/** 그 칸이 가는 주소: 탭의 주소, '공지' 자리는 보이는 첫 항목 */
export const slotPath = (slot: StripSlot): MenuPath => (slot.kind === 'tab' ? slot.item.path : slot.members[0]!.path)

// 아래 메뉴 앞 넷(AC-19301.1)과, 숨긴 탭이 있을 때 그다음에 넣을 차례(AC-19301.2)
const PHONE_FIRST: readonly MenuPath[] = ['/dashboard', '/stats', '/calendar', '/claim', '/patients', '/sunap', '/worklog']
const PHONE_SLOTS = 4

/** 아래 메뉴의 탭 칸([전체] 빼고). 데스크는 데스크 탭 그대로 */
export function phoneSlots(options: SlotOptions): StripSlot[] {
  const slots = stripGroups(options).flat()
  if (options.desk) return slots
  const first = PHONE_FIRST.flatMap((path) => slots.filter((slot) => slotPath(slot) === path))
  return [...first, ...slots.filter((slot) => !first.includes(slot))].slice(0, PHONE_SLOTS)
}

export type PhoneGroup = { title: string; slots: StripSlot[] }

// 전체 메뉴 묶음과 차례(AC-19302.1, 시안). 여기 없는 새 탭은 WORK 끝에 붙는다 — 빠지는 탭이 없게
const WORK = '의원 일'
const PHONE_GROUPS: readonly { title: string; paths: readonly MenuPath[] }[] = [
  { title: '숫자', paths: ['/dashboard', '/stats', '/ai-report'] },
  { title: '환자 · 진료', paths: ['/patients', '/calendar', '/claim'] },
  { title: '돈', paths: ['/sunap', '/cashbook', '/erp'] },
  { title: WORK, paths: ['/worklog', '/schedule', '/mediai', '/notices', '/announce', '/staff', '/inventory', '/contacts', '/forms', '/library'] },
  { title: '관리자', paths: ['/consulting', '/location'] },
  { title: '설정', paths: ['/settings'] },
]

/** 전체 메뉴: 탭 띠와 [더보기]의 모든 탭을 한 번씩(관리자의 컨설팅은 둘 다에 있다). 빈 묶음은 버린다. 데스크는 없다 */
export function phoneMenuGroups(options: SlotOptions): PhoneGroup[] {
  if (options.desk) return []
  const strip = stripGroups(options).flat()
  const inStrip = strip.map(slotPath)
  const more = moreGroups(options)
    .flat()
    .filter((item) => !inStrip.includes(item.path))
    .map((item): StripSlot => ({ kind: 'tab', item }))
  const slots = [...strip, ...more]
  const known = PHONE_GROUPS.flatMap((group) => group.paths)
  return PHONE_GROUPS.map(({ title, paths }) => ({
    title,
    slots: [...paths.flatMap((path) => slots.filter((slot) => slotPath(slot) === path)), ...(title === WORK ? slots.filter((slot) => !known.includes(slotPath(slot))) : [])],
  })).filter((group) => group.slots.length > 0)
}
