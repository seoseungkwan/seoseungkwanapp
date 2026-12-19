import { ANNOUNCE_TAB, CASHBOOK_TAB, ERP_TAB, LIBRARY_TAB, MEDIAI_TAB, MORE_MENU, PRIMARY_MENU, SCHEDULE_TAB, accessPath, currentMenuLabel, type MenuItem, type MenuPath } from './menu'

// 체험판에 보이는 탭 (specs/demo REQ-14009, design.md 10절, ADR-086). 주 관리자가 설정에서 고르고, 목록은 공용 표 demo_tabs(경로 · 보임 참거짓)다.
// 로그인한 사람의 '관리자만 보는 탭'(menu.ts TAB_ACCESS_MENU · tab_access)과는 따로다. 순수 함수만 둔다

/** 고르는 탭 열아홉: 탭 줄 정리(specs/tab-tidy) 전 탭 띠 차례(내 일정 ~ 공지사항 포함) 다음 [더보기] 차례(설정 앞 자료실) — 설정 목록 차례는 그대로 둔다. 대시보드는 늘 보여 없고, 카톡알림은 환자를 따라가 없다 */
export const DEMO_TAB_MENU: readonly MenuItem[] = [
  ...PRIMARY_MENU.filter((item) => item.path !== '/dashboard' && accessPath(item.path) === item.path),
  SCHEDULE_TAB,
  MEDIAI_TAB,
  ERP_TAB,
  CASHBOOK_TAB,
  ANNOUNCE_TAB,
  ...MORE_MENU.flatMap((item) => (item.path === '/settings' ? [LIBRARY_TAB, item] : [item])),
]

/** demo_tabs 한 줄 */
export type DemoTabRow = { path: string; shown: boolean }

/** 답 모양 검사: [{ path: string, shown: boolean }]만(두 칸만 옮김). 하나라도 틀리면 null(막는 쪽) */
export function toDemoTabRows(data: unknown): DemoTabRow[] | null {
  if (!Array.isArray(data)) return null
  const rows: DemoTabRow[] = []
  for (const row of data as unknown[]) {
    if (typeof row !== 'object' || row === null) return null
    const { path, shown } = row as Record<string, unknown>
    if (typeof path !== 'string' || typeof shown !== 'boolean') return null
    rows.push({ path, shown })
  }
  return rows
}

/** 체험판에서 숨길 탭: 줄이 없거나 꺼 둔 탭(DEMO_TAB_MENU 차례). 환자가 숨으면 그 안의 카톡알림도. 목록 밖 줄은 버린다 */
export function hiddenDemoTabs(rows: readonly DemoTabRow[]): MenuPath[] {
  const shown = new Set(rows.filter((row) => row.shown).map((row) => row.path))
  const hidden = DEMO_TAB_MENU.map((item) => item.path).filter((path) => !shown.has(path))
  return hidden.includes('/patients') ? [...hidden, '/kakao'] : hidden
}

/** 지금 주소가 숨긴 탭 자리인가(그 아래 포함). 자리는 currentMenuLabel이 고른다 → /claim/setup은 청구가 아니라 설정 자리다 */
export function isHiddenDemoPath(pathname: string, hidden: readonly MenuPath[]): boolean {
  const label = currentMenuLabel(pathname)
  const tab = [...DEMO_TAB_MENU, ...PRIMARY_MENU].find((item) => item.label === label)
  return tab !== undefined && hidden.includes(tab.path)
}
