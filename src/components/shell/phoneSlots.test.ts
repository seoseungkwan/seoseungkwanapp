import { describe, expect, it } from 'vitest'
import { DEMO_TAB_MENU } from './demoTabs'
import type { MenuPath } from './menu'
import { moreGroups, phoneMenuGroups, phoneSlots, stripGroups, type SlotOptions, type StripSlot } from './tabSlots'
import { VIEW_HIDDEN_TABS } from './viewPaths'

// 폰 아래 메뉴 · 전체 메뉴의 칸 (specs/phone-app REQ-19301 · REQ-19302, design.md 2절). 탭 띠 · [더보기]의 셈(stripGroups · moreGroups)에서만 고른다

const pathsOf = (slots: readonly StripSlot[]) => slots.flatMap((slot) => (slot.kind === 'tab' ? [slot.item.path] : slot.members.map((m) => m.path)))
const bar = (options: SlotOptions) => pathsOf(phoneSlots(options))
const menu = (options: SlotOptions) => phoneMenuGroups(options).map((group) => [group.title, pathsOf(group.slots)])
/** 지금 화면(탭 띠 + [더보기])에 있는 주소. 관리자의 컨설팅은 둘 다에 있어 한 번만 센다 */
const now = (options: SlotOptions) => [...new Set([...pathsOf(stripGroups(options).flat()), ...moreGroups(options).flat().map((item) => item.path)])].sort()

describe('AC-19301.1 · AC-19301.2 아래 메뉴 칸', () => {
  it('AC-19301.1: 원장 · 관리자는 대시보드 · 통계 · 예약 · 청구 차례다', () => {
    expect(bar({})).toEqual(['/dashboard', '/stats', '/calendar', '/claim'])
    expect(bar({ isAdmin: true })).toEqual(['/dashboard', '/stats', '/calendar', '/claim'])
  })

  it('AC-19301.2: 숨긴 탭은 빠지고 환자 · 수납일지 · 업무일지 차례로 넷을 채운다', () => {
    expect(bar({ hidden: ['/calendar'] })).toEqual(['/dashboard', '/stats', '/claim', '/patients'])
    expect(bar({ hidden: ['/calendar', '/claim'] })).toEqual(['/dashboard', '/stats', '/patients', '/sunap'])
    expect(bar({ hidden: ['/calendar', '/claim', '/patients'] })).toEqual(['/dashboard', '/stats', '/sunap', '/worklog'])
    expect(bar({ isAdmin: true, hidden: VIEW_HIDDEN_TABS })).toHaveLength(4)
    for (const path of VIEW_HIDDEN_TABS) expect(bar({ isAdmin: true, hidden: VIEW_HIDDEN_TABS })).not.toContain(path)
  })

  it('AC-19301.2: 그 일곱이 모자라면 나머지 탭 띠 차례로 채우고, 남은 탭이 적으면 있는 만큼이다', () => {
    const hidden: MenuPath[] = ['/calendar', '/claim', '/patients', '/sunap', '/worklog']
    expect(bar({ hidden })).toEqual(['/dashboard', '/stats', '/cashbook', '/erp'])
    const all = DEMO_TAB_MENU.map((item) => item.path)
    // 대시보드는 체험판에서도 끌 수 없다
    expect(bar({ inDemo: true, hidden: all.filter((path) => path !== '/stats') })).toEqual(['/dashboard', '/stats'])
  })

  it('AC-19301.3: 데스크는 지금 데스크 탭 차례 그대로이고 숨긴 탭만 빠진다. 전체 메뉴는 없다', () => {
    expect(bar({ desk: true })).toEqual(pathsOf(stripGroups({ desk: true }).flat()))
    expect(bar({ desk: true })).toHaveLength(5)
    expect(bar({ desk: true, hidden: ['/kakao'] })).toEqual(pathsOf(stripGroups({ desk: true, hidden: ['/kakao'] }).flat()))
    expect(phoneMenuGroups({ desk: true })).toEqual([])
  })
})

describe('AC-19302.1 · AC-19302.3 전체 메뉴 묶음', () => {
  it('AC-19302.1: 원장 묶음과 차례', () => {
    expect(menu({})).toEqual([
      ['숫자', ['/dashboard', '/stats', '/ai-report']],
      ['환자 · 진료', ['/patients', '/calendar', '/claim']],
      ['돈', ['/sunap', '/cashbook', '/erp']],
      ['의원 일', ['/worklog', '/schedule', '/mediai', '/notices', '/announce', '/staff', '/inventory', '/contacts', '/forms', '/library']],
      ['설정', ['/settings']],
    ])
  })

  it('AC-19302.1: 관리자는 컨설팅 · 입지 분석 묶음이 설정 앞에 하나 더 있고 컨설팅은 한 번뿐이다', () => {
    const groups = menu({ isAdmin: true })
    expect(groups.map(([title]) => title)).toEqual(['숫자', '환자 · 진료', '돈', '의원 일', '관리자', '설정'])
    expect(groups[4]).toEqual(['관리자', ['/consulting', '/location']])
  })

  it('AC-19302.1 · AC-19302.3: 탭 띠와 [더보기]에 있던 탭이 빠짐없이, 더 있는 것 없이 한 번씩 있다', () => {
    const cases: SlotOptions[] = [
      {},
      { isAdmin: true },
      { hidden: ['/erp', '/mediai', '/cashbook'] },
      { hidden: ['/notices'] },
      { isAdmin: true, hidden: VIEW_HIDDEN_TABS },
      { inDemo: true, hidden: ['/worklog', '/erp', '/mediai', '/library', '/settings'] },
      { inDemo: true, hidden: ['/announce', '/notices', '/library'] },
    ]
    for (const options of cases) {
      const got = phoneMenuGroups(options).flatMap((group) => pathsOf(group.slots))
      expect([...got].sort(), JSON.stringify(options)).toEqual(now(options))
    }
  })

  it('AC-19302.1: 빈 묶음은 버린다', () => {
    expect(menu({ hidden: ['/sunap', '/cashbook', '/erp'] }).map(([title]) => title)).toEqual(['숫자', '환자 · 진료', '의원 일', '설정'])
  })
})
