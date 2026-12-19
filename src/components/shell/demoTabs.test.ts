import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEMO_TITLES } from '@/components/demo/paths'
import { DEMO_TAB_MENU, hiddenDemoTabs, isHiddenDemoPath, toDemoTabRows } from './demoTabs'
import type { MenuPath } from './menu'

// 체험판에 보이는 탭 셈 (specs/demo REQ-14009, design.md 10절)
// 설정 목록 차례는 이 기능 전 탭 띠 → [더보기] 차례 그대로다. 탭 줄 정리(specs/tab-tidy AC-16903.1)는 이름만 '일정' → '내 일정'으로 바꾼다(고시·공지 · 공지사항 이름은 그대로, AC-16902.5)
const LABELS = ['통계', '청구', '고시·공지', '환자', '업무일지', '수납일지', '예약', '내 일정', 'MediAi', 'ERP 마감', '수입지출', '공지사항', 'AI 리포트', '서식', '직원', '재고', '주소록', '자료실', '설정']
const PATHS = DEMO_TAB_MENU.map((item) => item.path)
const FIRST = '/stats /claim /notices /patients /worklog /sunap /calendar /schedule /mediai /erp /cashbook /announce /ai-report /forms /staff /inventory /contacts /library /settings'.split(' ')
const all = (off: readonly string[] = []) => PATHS.map((path) => ({ path, shown: !off.includes(path) }))

describe('AC-14009.3 고르는 탭 목록', () => {
  it("AC-14009.3·AC-16903.1: 열아홉이고 (이 기능 전) 탭 띠 → [더보기] 차례다. 일정 이름은 '내 일정'이다. 대시보드 · 카톡알림은 없다", () => {
    expect(DEMO_TAB_MENU.map((item) => item.label)).toEqual(LABELS)
    expect(PATHS).not.toContain('/dashboard')
    expect(PATHS).not.toContain('/kakao')
  })

  it('AC-14009.3: 체험판에서 열리는 화면의 탭이 모두 목록에 있다(새 탭을 더하고 여기를 빠뜨리면 고를 자리 없이 보인다)', () => {
    const tabs = new Set(Object.keys(DEMO_TITLES).map((path) => `/${path.split('/')[1]}`))
    tabs.delete('/dashboard') // 늘 보인다
    tabs.delete('/kakao') // 환자를 따라간다
    expect([...tabs].sort()).toEqual([...PATHS].sort())
  })

  // 앞으로 탭을 더해도 이 열아홉은 그대로다: 새 탭을 SQL 씨앗에 넣으면 켜진 채 공개된다(새로 생긴 탭은 처음에 꺼짐)
  it('AC-14009.1: SQL이 처음 넣는 줄은 2026-12-14의 탭 열아홉이고 모두 보임이다', () => {
    const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20261214230000_demo_tabs.sql'), 'utf8')
    expect([...sql.matchAll(/\('(\/[a-z-]+)', (true|false)\)/g)].map(([, path, shown]) => [path, shown])).toEqual(FIRST.map((path) => [path, 'true']))
  })
})

describe('AC-14009.5 숨길 탭', () => {
  it('AC-14009.5: 꺼 둔 탭만 목록 차례로 나온다. 목록 밖 줄은 버린다', () => {
    expect(hiddenDemoTabs(all())).toEqual([])
    expect(hiddenDemoTabs([...all(['/library', '/cashbook']), { path: '/old-tab', shown: false }])).toEqual(['/cashbook', '/library'])
  })

  it('AC-14009.5: 줄이 없는 탭은 숨긴다(새로 생긴 탭은 처음에 꺼짐)', () => {
    expect(hiddenDemoTabs(all().filter((row) => row.path !== '/mediai'))).toEqual(['/mediai'])
    expect(hiddenDemoTabs([])).toEqual([...PATHS, '/kakao'])
  })

  it('AC-14009.5: 환자를 끄면 그 안의 카톡알림도 숨는다', () => {
    expect(hiddenDemoTabs(all(['/patients']))).toEqual(['/patients', '/kakao'])
  })

  it.each<[string, MenuPath, boolean]>([
    ['/stats', '/stats', true],
    ['/staff/leave', '/staff', true],
    ['/schedule', '/schedule', true],
    ['/announce', '/announce', true],
    ['/library', '/library', true],
    ['/settings/first-run', '/settings', true],
    ['/claim/setup', '/settings', true],
    ['/claim/setup', '/claim', false],
    ['/claim/sam', '/claim', true],
    ['/claim/audit', '/claim', true],
    ['/kakao', '/kakao', true],
    ['/stats', '/claim', false],
    ['/statsx', '/stats', false],
    ['/없는-주소', '/stats', false],
  ])('AC-14009.5: %s 주소는 %s를 숨겼을 때 막힌다 = %s', (pathname, hidden, blocked) => {
    expect(isHiddenDemoPath(pathname, [hidden])).toBe(blocked)
  })

  it('AC-14009.5: 무엇을 숨겨도 대시보드는 열린다', () => {
    expect(isHiddenDemoPath('/dashboard', hiddenDemoTabs([]))).toBe(false)
  })
})

describe('AC-14009.6 답 모양', () => {
  it('AC-14009.6: 맞는 모양이면 두 칸만 옮긴다', () => {
    expect(toDemoTabRows([{ path: '/stats', shown: true, more: 1 }])).toEqual([{ path: '/stats', shown: true }])
    expect(toDemoTabRows([])).toEqual([])
  })

  it.each([[null], [{ path: '/stats', shown: true }], [[null]], [[['/stats', true]]], [[{ path: '/stats' }]], [[{ path: '/stats', shown: 'true' }]], [[{ path: 1, shown: true }]]])(
    'AC-14009.6: 틀린 모양 %j은 null이다',
    (data) => expect(toDemoTabRows(data)).toBeNull(),
  )
})
