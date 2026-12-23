// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StatsTabBar, StatsTabPanel, panelDomId, tabDomId, type TabItem } from './StatsTabBar'

// 탭 줄 부품 (stats-tabs TASK-2, design.md §2, 시안 docs/mockups/stats-tabs/index.html .stabs).
// 탭 목록·점 규칙은 순수 모듈(TASK-1)이 정하고, 이 부품은 받은 목록을 그린다. 이름은 AC-9101.1 차례 그대로 쓰고 점 자리는 시험 안에서 정한다.
// jsdom은 배치를 계산하지 않는다 → 자리표 위끝·nav 붙는 값은 getBoundingClientRect·getComputedStyle을 가짜로 바꿔 준다

const NAMES = ['요약', '환자', '매출', '예약·전환', '예약', '처방', '진료 운영', '원장님별', '보고']
const IDS = ['summary', 'patients', 'revenue', 'sunap', 'calendar', 'rx', 'ops', 'doctors', 'report']
const DOTTED = new Set(['patients', 'rx', 'ops', 'doctors'])
const NAV_NAME = '통계 나눠 보기'
const DOT_SR = ', 비트에서 불러오면 보이는 칸이 있어요'
const DOT_TITLE = '비트에서 불러오면 보이는 칸이 있어요'
const LEGEND = '비트에서 불러오면 보이는 칸'

const tabsWith = (dots: boolean): TabItem[] => IDS.map((id, i) => ({ id, name: NAMES[i]!, dot: dots && DOTTED.has(id) }))
const PLAIN = tabsWith(false)
const DOTS = tabsWith(true)

const tokens = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const rect = (top: number) => ({ top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) }) as DOMRect

// 고른 탭을 부모 상태로 가진 화면(통계 화면이 하듯). onSelect는 받은 id를 남긴다
function Screen({ tabs, start = 'summary', onSelect }: { tabs: readonly TabItem[]; start?: string; onSelect?: (id: string) => void }) {
  const [current, setCurrent] = useState(start)
  return (
    <div>
      <StatsTabBar
        tabs={tabs}
        current={current}
        onSelect={(id) => {
          onSelect?.(id)
          setCurrent(id)
        }}
      />
      {tabs.map((tab) => (
        <StatsTabPanel key={tab.id} id={tab.id} current={current}>
          <p>{tab.name} 패널 내용</p>
        </StatsTabPanel>
      ))}
    </div>
  )
}

function draw(tabs: readonly TabItem[] = PLAIN, start?: string) {
  const onSelect = vi.fn()
  const view = render(<Screen tabs={tabs} start={start} onSelect={onSelect} />)
  const nav = screen.getByRole('navigation', { name: NAV_NAME })
  const list = within(nav).getByRole('tablist', { name: NAV_NAME })
  const tabs_ = within(list).getAllByRole('tab')
  const panelOf = (id: string) => document.getElementById(panelDomId(id))!
  return { ...view, onSelect, nav, list, tabs: tabs_, panelOf }
}

const selectedNames = (tabs: HTMLElement[]) => tabs.filter((t) => t.getAttribute('aria-selected') === 'true').map((t) => t.id)

// 자리표 위끝(창 기준)·창 내려간 값·nav 붙는 값(margin-top·top)을 정한다. 끝나면 원래대로
const restores: Array<() => void> = []
function place({ nav, anchorTop, scrollY, top = '102px', marginTop = '20px' }: { nav: HTMLElement; anchorTop: number; scrollY: number; top?: string; marginTop?: string }) {
  const anchor = nav.previousElementSibling as HTMLElement
  vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(rect(anchorTop))
  const before = Object.getOwnPropertyDescriptor(window, 'scrollY')
  Object.defineProperty(window, 'scrollY', { configurable: true, value: scrollY })
  restores.push(() => {
    if (before) Object.defineProperty(window, 'scrollY', before)
    else delete (window as { scrollY?: number }).scrollY
  })
  const real = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element, pseudo?: string | null) => {
    if (el !== nav) return real(el, pseudo)
    return { ...real(el, pseudo), marginTop, top } as CSSStyleDeclaration
  })
  return vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  while (restores.length > 0) restores.pop()!()
  window.location.hash = ''
})

describe('AC-9101.1: 탭 줄 마크업 — nav·tablist 이름, 탭 아홉 차례, 탭과 패널 이음', () => {
  it('AC-9101.1: nav "통계 나눠 보기" 안에 tablist "통계 나눠 보기"가 있고 탭(button role="tab") 아홉이 요약 · 환자 · 매출 · 예약·전환 · 예약 · 처방 · 진료 운영 · 원장님별 · 보고 차례다', () => {
    const { nav, list, tabs } = draw()
    expect(nav.tagName).toBe('NAV')
    expect(nav.contains(list)).toBe(true)
    expect(tabs.map((t) => t.textContent)).toEqual(NAMES)
    for (const tab of tabs) {
      expect(tab.tagName, tab.textContent!).toBe('BUTTON')
      expect(tab.getAttribute('type'), tab.textContent!).toBe('button')
    }
  })

  it('AC-9101.1: 탭 id는 tabDomId, aria-controls는 그 탭의 tabpanel(id panelDomId, aria-labelledby = 그 탭)을 가리킨다', () => {
    expect(tabDomId('rx')).toBe('stats-tab-rx')
    expect(panelDomId('rx')).toBe('stats-panel-rx')
    const { tabs } = draw()
    tabs.forEach((tab, i) => {
      const id = IDS[i]!
      expect(tab.id).toBe(tabDomId(id))
      expect(tab.getAttribute('aria-controls')).toBe(panelDomId(id))
      const panel = document.getElementById(tab.getAttribute('aria-controls')!)!
      expect(panel.getAttribute('role')).toBe('tabpanel')
      expect(panel.getAttribute('aria-labelledby')).toBe(tab.id)
    })
  })

  it('AC-9101.1: 받은 목록만 그린다 — 매출·예약·전환·예약이 없는 목록이면 그 탭도 없고 나머지 차례는 그대로다(AC-9101.9의 목록은 화면이 정한다)', () => {
    const { tabs } = draw(PLAIN.filter((t) => !['revenue', 'sunap', 'calendar'].includes(t.id)))
    expect(tabs.map((t) => t.textContent)).toEqual(['요약', '환자', '처방', '진료 운영', '원장님별', '보고'])
  })
})

describe('AC-9101.2: 탭 누름 — aria-selected·로빙 tabindex·패널 hidden', () => {
  it('AC-9101.2: 처음 고른 탭만 aria-selected="true"·tabindex="0"이고 나머지는 "false"·"-1"이며, 그 탭의 패널만 보이고 나머지는 hidden이다', () => {
    const { tabs, panelOf } = draw(PLAIN, 'summary')
    expect(selectedNames(tabs)).toEqual([tabDomId('summary')])
    tabs.forEach((tab, i) => {
      const on = IDS[i] === 'summary'
      expect(tab.getAttribute('aria-selected'), tab.textContent!).toBe(on ? 'true' : 'false')
      expect(tab.getAttribute('tabindex'), tab.textContent!).toBe(on ? '0' : '-1')
      expect(panelOf(IDS[i]!).hidden, tab.textContent!).toBe(!on)
    })
    expect(screen.getAllByRole('tabpanel').map((p) => p.id)).toEqual([panelDomId('summary')])
  })

  it('AC-9101.2: 탭을 누르면 onSelect(그 id)를 한 번 부르고, 그 탭이 골라지며 그 패널만 보인다', () => {
    const { tabs, onSelect, panelOf } = draw()
    fireEvent.click(tabs[5]!)
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenLastCalledWith('rx')
    expect(selectedNames(tabs)).toEqual([tabDomId('rx')])
    expect(tabs[5]!.getAttribute('tabindex')).toBe('0')
    expect(tabs.filter((t) => t !== tabs[5]).every((t) => t.getAttribute('tabindex') === '-1')).toBe(true)
    for (const id of IDS) expect(panelOf(id).hidden, id).toBe(id !== 'rx')

    fireEvent.click(tabs[7]!)
    expect(onSelect).toHaveBeenLastCalledWith('doctors')
    expect(selectedNames(tabs)).toEqual([tabDomId('doctors')])
    for (const id of IDS) expect(panelOf(id).hidden, id).toBe(id !== 'doctors')
  })

  it('AC-9101.2: 고른 탭은 부모가 준 current다 — 부모가 바꾸지 않으면 눌러도 onSelect만 부르고 고른 탭은 그대로다', () => {
    const onSelect = vi.fn()
    render(<StatsTabBar tabs={PLAIN} current="summary" onSelect={onSelect} />)
    const tabs = screen.getAllByRole('tab')
    fireEvent.click(tabs[2]!)
    expect(onSelect).toHaveBeenCalledWith('revenue')
    expect(selectedNames(tabs)).toEqual([tabDomId('summary')])
  })

  it('AC-9101.2: 숨은 패널도 그린 채 둔다(칸 안 상태가 남는다) — 내용은 DOM에 있고 hidden만 바뀐다', () => {
    const { tabs, panelOf } = draw()
    expect(panelOf('rx').textContent).toBe('처방 패널 내용')
    fireEvent.click(tabs[5]!)
    fireEvent.click(tabs[0]!)
    expect(panelOf('rx').hidden).toBe(true)
    expect(panelOf('rx').textContent).toBe('처방 패널 내용')
  })

  it('AC-9101.2: 누르고 키로 옮겨도 주소(location·history)와 브라우저 저장소는 바뀌지 않는다', () => {
    window.location.hash = '#before'
    const pushState = vi.spyOn(window.history, 'pushState')
    const replaceState = vi.spyOn(window.history, 'replaceState')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const { tabs } = draw()
    fireEvent.click(tabs[3]!)
    tabs[3]!.focus()
    fireEvent.keyDown(tabs[3]!, { key: 'ArrowRight' })
    fireEvent.keyDown(document.activeElement!, { key: 'End' })
    expect(window.location.hash).toBe('#before')
    expect(pushState).not.toHaveBeenCalled()
    expect(replaceState).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })

  it('AC-9101.2: 소스에 주소·저장소·네트워크 쓰기가 없고 순수 규칙 모듈(statsTabs)을 import하지 않는다', () => {
    const text = readFileSync(join(process.cwd(), 'src/components/stats/tabs/StatsTabBar.tsx'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|\s)\/\/.*$/gm, '$1')
    for (const word of ['localStorage', 'sessionStorage', 'indexedDB', 'document.cookie', 'history.', 'location.', 'useSearchParams', 'useRouter', 'fetch(', './statsTabs']) {
      expect(text, word).not.toContain(word)
    }
  })
})

describe('AC-9101.3: 키보드 ← → Home End (옮기면 바로 고름, 끝에서 돈다)', () => {
  function focusOn(tab: HTMLElement) {
    tab.focus()
    expect(document.activeElement).toBe(tab)
  }

  it('AC-9101.3: → 는 다음 탭, ← 는 앞 탭으로 초점이 옮겨 가고 그 탭이 바로 골라진다', () => {
    const { tabs, onSelect } = draw(PLAIN, 'ops')
    focusOn(tabs[6]!)
    fireEvent.keyDown(tabs[6]!, { key: 'ArrowRight' })
    expect(onSelect).toHaveBeenLastCalledWith('doctors')
    expect(document.activeElement).toBe(tabs[7])
    expect(selectedNames(tabs)).toEqual([tabDomId('doctors')])

    fireEvent.keyDown(tabs[7]!, { key: 'ArrowLeft' })
    fireEvent.keyDown(tabs[6]!, { key: 'ArrowLeft' })
    expect(onSelect).toHaveBeenLastCalledWith('rx')
    expect(document.activeElement).toBe(tabs[5])
    expect(selectedNames(tabs)).toEqual([tabDomId('rx')])
  })

  it('AC-9101.3: 끝 탭에서 → 는 첫 탭으로, 첫 탭에서 ← 는 끝 탭으로 돈다', () => {
    const { tabs, onSelect } = draw(PLAIN, 'report')
    focusOn(tabs[8]!)
    fireEvent.keyDown(tabs[8]!, { key: 'ArrowRight' })
    expect(onSelect).toHaveBeenLastCalledWith('summary')
    expect(document.activeElement).toBe(tabs[0])

    fireEvent.keyDown(tabs[0]!, { key: 'ArrowLeft' })
    expect(onSelect).toHaveBeenLastCalledWith('report')
    expect(document.activeElement).toBe(tabs[8])
    expect(selectedNames(tabs)).toEqual([tabDomId('report')])
  })

  it('AC-9101.3: Home은 첫 탭, End는 끝 탭으로 옮겨 고른다', () => {
    const { tabs, onSelect } = draw(PLAIN, 'sunap')
    focusOn(tabs[3]!)
    fireEvent.keyDown(tabs[3]!, { key: 'End' })
    expect(onSelect).toHaveBeenLastCalledWith('report')
    expect(document.activeElement).toBe(tabs[8])

    fireEvent.keyDown(tabs[8]!, { key: 'Home' })
    expect(onSelect).toHaveBeenLastCalledWith('summary')
    expect(document.activeElement).toBe(tabs[0])
    expect(selectedNames(tabs)).toEqual([tabDomId('summary')])
  })

  it('AC-9101.3: 네 키는 브라우저 기본 움직임(옆으로 밀기 등)을 막는다', () => {
    const { tabs } = draw()
    focusOn(tabs[0]!)
    for (const key of ['ArrowRight', 'ArrowLeft', 'End', 'Home']) {
      expect(fireEvent.keyDown(document.activeElement!, { key }), key).toBe(false)
    }
  })

  it('AC-9101.3: 다른 키(↓ ↑ PageDown 글자 Enter)는 아무 일도 하지 않는다 — 고르지 않고 초점도 그대로이며 기본 움직임도 막지 않는다', () => {
    const { tabs, onSelect } = draw(PLAIN, 'revenue')
    focusOn(tabs[2]!)
    for (const key of ['ArrowDown', 'ArrowUp', 'PageDown', 'a', 'Enter']) {
      expect(fireEvent.keyDown(tabs[2]!, { key }), key).toBe(true)
    }
    expect(onSelect).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(tabs[2])
    expect(selectedNames(tabs)).toEqual([tabDomId('revenue')])
  })
})

describe('AC-9101.5: 모양·붙는 자리는 지금 바로가기 띠 그대로', () => {
  const SHADOW = /(?:^|:)(?:inset-|drop-)?shadow(?:-|$)/
  const SEE_THROUGH = /(?:^|:)(?:backdrop-|blur(?:-|$)|opacity-|bg-[\w-]+\/\d+)/

  it('AC-9101.5·AC-17202.1: 탭 줄은 앱 머리 묶음 아래에 붙는다(sticky top-29.25 = 117px, 다른 의원 보는 중 띠가 있으면 top-40.5 = 162px) · z-9 · 바탕 bg-st-canvas · 아래 border-st-line 한 줄 · 그림자·흐림 없음', () => {
    const { nav } = draw()
    expect(tokens(nav)).toEqual(
      expect.arrayContaining(['sticky', 'top-29.25', 'group-has-[[data-view-band]]/app:top-40.5', 'z-9', 'bg-st-canvas', 'border-b', 'border-st-line']),
    )
    expect(tokens(nav)).not.toContain('border-y')
    expect(tokens(nav).filter((t) => SEE_THROUGH.test(t) || SHADOW.test(t))).toEqual([])
  })

  // 옛 바로가기 띠(StatsToc, stats-board AC-10027.8로 지움)의 nav 클래스 그대로. 폰 붙는 자리만 화면 맨 위다(위쪽 띠가 붙지 않음, phone-app AC-19305.2)
  const TOC_NAV =
    'sticky top-29.25 group-has-[[data-view-band]]/app:top-40.5 z-9 mt-5 -mx-6 border-b border-st-line bg-st-canvas px-6 py-2 max-md:top-0 max-md:mt-4 max-md:-mx-4 max-md:px-4 max-md:py-1.5'
  it('AC-9101.5·AC-17202.1: nav 클래스는 옛 바로가기 띠(StatsToc) nav 클래스를 모두 가진다(붙는 자리만 117px 머리 기준, 오른쪽 풀이 자리를 위한 줄 배치만 더함)', () => {
    const { nav } = draw()
    expect(tokens(nav)).toEqual(expect.arrayContaining(TOC_NAV.split(' ')))
  })

  it('AC-9101.5: 탭 줄은 nav 안에서만 옆으로 밀린다(overflow-x-auto · min-w-0 · 스크롤 막대 숨김)', () => {
    const { nav, list, tabs } = draw()
    expect(nav.contains(list)).toBe(true)
    expect(tokens(list)).toEqual(expect.arrayContaining(['flex', 'min-w-0', 'overflow-x-auto', '[scrollbar-width:none]']))
    for (const tab of tabs) expect(tokens(tab), tab.textContent!).toContain('shrink-0')
  })

  it('AC-9101.5: 탭은 알약(rounded-full) 14px 600(text-body font-semibold) 36px(h-9)이고, 고르지 않은 탭은 text-st-ink-2 · 올리면 bg-st-line, 고른 탭은 bg-accent-soft 강조 글자(text-accent-strong)이고 올려도 그대로다', () => {
    const { tabs } = draw(PLAIN, 'calendar')
    for (const tab of tabs) {
      expect(tokens(tab), tab.textContent!).toEqual(
        expect.arrayContaining(['rounded-full', 'text-body', 'font-semibold', 'h-9', 'focus-visible:outline-2', 'focus-visible:-outline-offset-2', 'focus-visible:outline-accent']),
      )
      expect(tokens(tab).filter((t) => SHADOW.test(t) || t.startsWith('after:')), tab.textContent!).toEqual([])
    }
    const current = tabs[4]!
    expect(tokens(current)).toEqual(expect.arrayContaining(['border-accent-rim', 'bg-accent-soft', 'text-accent-strong']))
    expect(tokens(current).filter((t) => t.startsWith('hover:'))).toEqual([])
    for (const tab of tabs.filter((t) => t !== current)) {
      expect(tokens(tab), tab.textContent!).toEqual(expect.arrayContaining(['text-st-ink-2', 'hover:bg-st-line']))
      expect(tokens(tab), tab.textContent!).not.toContain('bg-accent-soft')
    }
  })
})

describe('AC-9101.6: 내려간 채 고르면 탭 줄이 막 붙는 자리로 올림', () => {
  it('AC-9101.6: 자리표는 nav 바로 앞 높이 0 칸이다(nav 위 여백 바깥 위)', () => {
    const { nav } = draw()
    const anchor = nav.previousElementSibling!
    expect(anchor.tagName).toBe('DIV')
    expect(tokens(anchor)).toContain('h-0')
    expect(anchor.textContent).toBe('')
  })

  it('AC-9101.6: 탭 줄이 붙을 만큼 내려간 채 다른 탭을 누르면 창을 (자리표 위끝 + 창 내려간 값 + nav margin-top − nav top)으로 올린다', () => {
    const { nav, tabs } = draw()
    // 자리표가 문서 1000px(창 기준 -500, 창 1500 내려감) → 1000 + 20 − 102 = 918
    const scrollTo = place({ nav, anchorTop: -500, scrollY: 1500 })
    fireEvent.click(tabs[5]!)
    expect(scrollTo).toHaveBeenCalledTimes(1)
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 918 })
  })

  it('AC-9101.6: 키로 골라도 같다(→)', () => {
    const { nav, tabs } = draw()
    const scrollTo = place({ nav, anchorTop: -300, scrollY: 2000 })
    tabs[0]!.focus()
    fireEvent.keyDown(tabs[0]!, { key: 'ArrowRight' })
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 1700 + 20 - 102 })
  })

  it('AC-9101.6: 다른 의원 보는 중 띠가 있어 147px에 붙으면 그 값을 쓴다(nav의 계산된 top)', () => {
    const { nav, tabs } = draw()
    const scrollTo = place({ nav, anchorTop: -500, scrollY: 1500, top: '147px' })
    fireEvent.click(tabs[2]!)
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 1000 + 20 - 147 })
  })

  it('AC-9101.6: 탭 줄이 아직 붙지 않은 자리(그보다 위)면 창을 움직이지 않는다 — 막 붙는 자리와 같아도 그대로다', () => {
    const { nav, tabs } = draw()
    const scrollTo = place({ nav, anchorTop: 700, scrollY: 300 })
    fireEvent.click(tabs[5]!)
    expect(scrollTo).not.toHaveBeenCalled()

    restores.pop()!()
    vi.restoreAllMocks()
    const again = place({ nav, anchorTop: 102 - 20, scrollY: 918 })
    fireEvent.click(tabs[6]!)
    expect(again).not.toHaveBeenCalled()
  })

  it('AC-9101.6: 붙는 값을 읽을 수 없으면(top auto) 창을 움직이지 않고 던지지 않는다', () => {
    const { nav, tabs } = draw()
    const scrollTo = place({ nav, anchorTop: -500, scrollY: 1500, top: 'auto' })
    expect(() => fireEvent.click(tabs[1]!)).not.toThrow()
    expect(scrollTo).not.toHaveBeenCalled()
  })
})

describe('AC-9108.2: 탭 이름 점 · 숨은 글 · 풍선 · 오른쪽 풀이', () => {
  it('AC-9108.2: 점 있는 탭은 이름 뒤 aria-hidden 점 + 숨은 글 ", 비트에서 불러오면 보이는 칸이 있어요"이고 풍선(title)은 "비트에서 불러오면 보이는 칸이 있어요"다', () => {
    const { tabs } = draw(DOTS)
    const patients = tabs[1]!
    expect(patients.getAttribute('title')).toBe(DOT_TITLE)
    expect(within(patients.parentElement!).getByRole('tab', { name: `환자${DOT_SR}` })).toBe(patients)
    const [label, dot, sr] = [...patients.childNodes]
    expect(label!.textContent).toBe('환자')
    expect((dot as Element).getAttribute('aria-hidden')).toBe('true')
    expect(dot!.textContent).toBe('')
    expect(tokens(sr as Element)).toContain('sr-only')
    expect(sr!.textContent).toBe(DOT_SR)
  })

  it('AC-9108.2·AC-9108.1: 점은 7px(size-1.75) 동그란 주황(bg-warning)이고, 고른 탭에서는 주황(bg-st-ref)이다', () => {
    const { tabs } = draw(DOTS, 'rx')
    const dotOf = (tab: HTMLElement) => tab.querySelector('[aria-hidden="true"]')!
    const idle = dotOf(tabs[1]!)
    expect(tokens(idle)).toEqual(expect.arrayContaining(['size-1.75', 'shrink-0', 'rounded-full', 'bg-warning']))
    const current = dotOf(tabs[5]!)
    expect(tokens(current)).toEqual(expect.arrayContaining(['size-1.75', 'rounded-full', 'bg-st-ref']))
    expect(tokens(current)).not.toContain('bg-warning')
  })

  it('AC-9108.2: 점은 dot이 참인 탭에만 있다 — 다른 탭은 title·점·숨은 글이 없고 이름이 글자 그대로다', () => {
    const { tabs } = draw(DOTS)
    tabs.forEach((tab, i) => {
      const dotted = DOTTED.has(IDS[i]!)
      expect(tab.hasAttribute('title'), NAMES[i]).toBe(dotted)
      expect(tab.querySelector('[aria-hidden="true"]') !== null, NAMES[i]).toBe(dotted)
      expect(tab.textContent, NAMES[i]).toBe(dotted ? `${NAMES[i]}${DOT_SR}` : NAMES[i])
    })
  })

  it('AC-9108.2: 점이 하나라도 있으면 탭 줄 오른쪽 끝(tablist 뒤, nav 안)에 점 + "비트에서 불러오면 보이는 칸" 풀이가 있다', () => {
    const { nav, list } = draw(DOTS)
    const legend = list.nextElementSibling!
    expect(nav.lastElementChild).toBe(legend)
    expect(legend.textContent).toBe(LEGEND)
    const dot = legend.querySelector('[aria-hidden="true"]')!
    expect(tokens(dot)).toEqual(expect.arrayContaining(['size-1.75', 'rounded-full', 'bg-warning']))
    expect(tokens(legend)).toEqual(expect.arrayContaining(['shrink-0', 'whitespace-nowrap', 'text-caption', 'text-st-muted']))
    expect(tokens(list)).toContain('flex-1')
  })

  it('AC-9108.2: 점이 하나도 없으면 풀이도 없다 — nav 글은 탭 이름뿐이다', () => {
    const { nav } = draw(PLAIN)
    expect(nav.textContent).toBe(NAMES.join(''))
    expect(screen.queryByText(LEGEND)).toBeNull()
    expect(nav.querySelector('[aria-hidden="true"]')).toBeNull()
  })

  it('AC-9108.2: 점이 사라지면(목록이 바뀌면) 풀이도 함께 사라진다', () => {
    const { rerender } = render(<StatsTabBar tabs={DOTS} current="summary" onSelect={() => {}} />)
    expect(screen.getByText(LEGEND)).toBeTruthy()
    rerender(<StatsTabBar tabs={PLAIN} current="summary" onSelect={() => {}} />)
    expect(screen.queryByText(LEGEND)).toBeNull()
    expect(screen.getAllByRole('tab').every((t) => !t.hasAttribute('title'))).toBe(true)
  })
})
