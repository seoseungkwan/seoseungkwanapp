// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, configure, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ds } from '@/components/ui/classes'
import { ConsultingFrame } from './ConsultingFrame'
import { CONSULTING_PAGES, ConsultingNav, consultingPageOf } from './ConsultingNav'
import { fakeStore } from './testStore'

configure({ asyncUtilTimeout: 20_000 }) // PC가 바쁘면 첫 그림이 1초를 넘는다

// 컨설팅 왼쪽 메뉴와 틀 (consulting REQ-13201 AC-13201.3, design.md '화면의 자리'). 지금 칸은 주소(usePathname)로 고른다.
// jsdom은 CSS를 계산하지 않는다 → 동작·역할은 Testing Library로, 모양은 정해 둔 클래스가 있는지로 본다

const { pathname } = vi.hoisted(() => ({ pathname: vi.fn<() => string | null>(() => '/consulting') }))
vi.mock('next/navigation', () => ({ usePathname: pathname }))

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')
const classesOf = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)

// 명세 글자 그대로의 차례와 주소
const ITEMS: Array<[string, string]> = [
  ['종합상황실', '/consulting'],
  ['병원 정밀분석', '/consulting/analysis'],
  ['원장님 미팅', '/consulting/meeting'],
  ['환자 진료 과정', '/consulting/journey'],
  ['경영 시뮬레이터', '/consulting/simulator'],
  ['의원 벤치마킹', '/consulting/benchmark'],
  ['업무관리', '/consulting/work'],
  ['성과관리', '/consulting/outcome'],
  ['AI 보고서', '/consulting/report'],
]

const nav = () => screen.getByRole('navigation', { name: '컨설팅 메뉴' })
const links = () => within(nav()).getAllByRole('link')
const current = () => links().filter((a) => a.getAttribute('aria-current') === 'page')

beforeEach(() => {
  pathname.mockReturnValue('/consulting')
})

afterEach(() => {
  cleanup()
})

it('AC-17209.1 컨설팅 메뉴는 기존 아홉 링크를 작은 탭으로 그리고 현재 화면만 강조한다', () => {
  pathname.mockReturnValue('/consulting/analysis')
  render(<ConsultingNav />)
  expect(links().map((a) => [a.textContent, a.getAttribute('href')])).toEqual(ITEMS)
  const pill = ds.tabs.pill
  expect(classesOf(nav())).toEqual(expect.arrayContaining(pill.row.split(' ')))
  for (const link of links()) {
    const active = link.textContent === '병원 정밀분석'
    const item = pill.item.split(' ').filter((c) => !c.startsWith('max-md:'))
    expect([...link.classList]).toEqual(expect.arrayContaining(active ? item.filter((c) => c !== 'text-ink-2') : item))
    for (const c of pill.on.split(' ')) expect(link.classList.contains(c), c).toBe(active)
  }
})

it('AC-17209.1 컨설팅 업무관리 탭은 수를 붙이고 화면 읽기용 건수를 유지한다', () => {
  render(<ConsultingNav badge={{ '/consulting/work': 120 }} />)
  const work = within(nav()).getByRole('link', { name: /업무관리/ })
  expect(within(work).getByText('120건')).toBeTruthy()
  expect(classesOf(within(work).getByText('99+'))).toEqual(expect.arrayContaining(ds.tabs.pill.count.split(' ')))
})

describe('AC-13201.3 ConsultingNav — 왼쪽 메뉴 아홉 칸', () => {
  it('AC-13201.3: 아홉 칸이 명세 차례·이름·주소 그대로이고, 목록(CONSULTING_PAGES)도 같다', () => {
    render(<ConsultingNav />)
    expect(links().map((a) => [a.textContent, a.getAttribute('href')])).toEqual(ITEMS)
    expect(CONSULTING_PAGES.map((p) => [p.label, p.href])).toEqual(ITEMS)
  })

  it.each(ITEMS)('AC-13201.3: 지금 화면이 %s(%s)면 그 칸 하나만 aria-current="page"다', (label, href) => {
    pathname.mockReturnValue(href)
    render(<ConsultingNav />)
    expect(current().map((a) => a.textContent)).toEqual([label])
    expect(nav().querySelectorAll('[aria-current]')).toHaveLength(1)
  })

  it.each([
    ['/consulting/meeting/2026-12', '원장님 미팅'],
    ['/consulting/work/x/y', '업무관리'],
    ['/consulting/', '종합상황실'],
    ['/consulting/unknown', '종합상황실'],
  ])('AC-13201.3: 그 아래 주소(%s)는 가장 길게 맞는 칸(%s)이 지금 칸이다', (path, label) => {
    expect(consultingPageOf(path).label).toBe(label)
    pathname.mockReturnValue(path)
    render(<ConsultingNav />)
    expect(current().map((a) => a.textContent)).toEqual([label])
  })

  it('AC-13201.3: 비슷한 이름(/consulting/workx)은 그 칸이 아니고, 주소를 모르면(null) 첫 칸으로 본다', () => {
    expect(consultingPageOf('/consulting/workx').label).toBe('종합상황실')
    expect(consultingPageOf(null).label).toBe('종합상황실')
  })

  // ui-mockb: 왼쪽 고정 폭 메뉴를 공용 작은 탭 줄로 바꾸고 인쇄 제외는 유지한다.
  it('AC-13201.3: 지금 칸에만 공용 탭의 강조색이 보이고 메뉴는 종이에 찍히지 않는다', () => {
    pathname.mockReturnValue('/consulting/outcome')
    render(<ConsultingNav />)
    const pill = ds.tabs.pill
    const item = pill.item.split(' ').filter((c) => !c.startsWith('max-md:'))
    expect(classesOf(nav())).toEqual(expect.arrayContaining([...pill.row.split(' '), 'print:hidden']))
    expect(nav().hasAttribute('data-board-noprint')).toBe(true)
    expect(current().map((a) => a.textContent)).toEqual(['성과관리'])
    for (const a of links()) {
      const on = a.getAttribute('aria-current') === 'page'
      const base = on ? item.filter((c) => c !== 'text-ink-2') : item
      expect(classesOf(a), a.textContent ?? '').toEqual(expect.arrayContaining([...base, 'no-underline']))
      for (const c of pill.on.split(' ')) expect(a.classList.contains(c), c).toBe(on)
      if (on) expect(classesOf(a)).not.toContain('text-ink-2')
      // 아이콘은 꾸밈이다
      expect(a.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    }
  })

  // ui-mockb: 공지 배지 대신 탭 숫자 모양을 쓰며 읽어 주는 실제 건수는 유지한다.
  it('AC-13201.3: badge로 받은 칸에만 수가 붙고(탭 숫자와 같은 모양, 화면 읽기에는 "N건"), 0·없음이면 붙지 않는다', () => {
    render(<ConsultingNav badge={{ '/consulting/work': 120, '/consulting/meeting': 0 }} />)
    const work = links().find((a) => a.getAttribute('href') === '/consulting/work')!
    const shown = work.querySelector('span[aria-hidden="true"]')!
    expect(shown.textContent).toBe('99+')
    expect(classesOf(shown)).toEqual(expect.arrayContaining(ds.tabs.pill.count.split(' ')))
    expect(work.querySelector('.sr-only')?.textContent).toBe('120건')
    for (const a of links().filter((x) => x !== work)) expect(a.querySelector('span[aria-hidden="true"]'), a.textContent ?? '').toBeNull()
  })

  it('AC-13201.3: 소스에 폰 전용 모양(max-md:)이 없다', () => {
    for (const file of ['ConsultingNav.tsx', 'ConsultingFrame.tsx']) expect(read(`src/components/consulting/${file}`), file).not.toContain('max-md:')
  })
})

describe('AC-13201.3 ConsultingFrame — 왼쪽 메뉴 + 제목 + 본문', () => {
  it.each(ITEMS)('AC-13201.3: %s(%s) — 메뉴 다음에 h1 하나(지금 화면 이름)와 본문이 온다. 넓은 화면(data-wide-page)이고 통계 화면 바탕이다', (label, href) => {
    pathname.mockReturnValue(href)
    const { container } = render(
      <ConsultingFrame today="2026-12-13" store={fakeStore({ clinics: [], today: '2026-12-13', series: () => { throw new Error('안 부름') }, hold: true })}>
        <p>본문</p>
      </ConsultingFrame>,
    )
    const heading = screen.getByRole('heading', { level: 1 })
    expect(heading.textContent).toBe(label)
    expect(nav().compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(heading.compareDocumentPosition(screen.getByText('본문')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const root = container.firstElementChild!
    expect(root.hasAttribute('data-wide-page')).toBe(true)
    expect(root.hasAttribute('data-st-canvas')).toBe(true)
  })
})
