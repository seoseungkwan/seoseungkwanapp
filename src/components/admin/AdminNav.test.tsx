// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ds } from '@/components/ui/classes'
import { AdminNav } from './AdminNav'

// 관리자 화면 안쪽 메뉴 (admin-view REQ-8012 AC-8012.4, design.md '관리자 화면', 시안 docs/mockups/admin-view ?s=admin-list adminHead).
// 모양은 설정 화면 안쪽 메뉴(SettingsPage·SetupScreen의 SettingsSubnav, AC-034.2)와 같다 — 페이지 이동 링크라 tablist가 아니고 aria-current.
// 폰 전용 모양은 만들지 않는다(사용자 규칙 2026-11-21): max-md: 클래스가 없다
const tokens = (classes: string) => classes.split(/\s+/).filter(Boolean)
const classesOf = (el: Element) => tokens(el.getAttribute('class') ?? '')
const hasAll = (el: Element, classes: string) => expect(classesOf(el)).toEqual(expect.arrayContaining(tokens(classes)))
const hasNone = (el: Element, classes: string) => {
  for (const t of tokens(classes)) expect(classesOf(el), t).not.toContain(t)
}

const nav = () => screen.getByRole('navigation', { name: '관리자 안 메뉴' })
const links = () => within(nav()).getAllByRole('link')

afterEach(cleanup)

it('AC-17209.1 관리자 안 메뉴는 기존 두 링크를 작은 탭으로 그리고 지금 화면만 강조한다', () => {
  render(<AdminNav current="/admin/compare" />)
  expect(links().map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
    ['가입 승인', '/admin'],
    ['의원 비교', '/admin/compare'],
  ])
  const pill = ds.tabs.pill
  hasAll(nav(), pill.row)
  for (const link of links()) {
    const active = link.textContent === '의원 비교'
    const item = pill.item.split(' ').filter((c) => !c.startsWith('max-md:'))
    expect([...link.classList]).toEqual(expect.arrayContaining(active ? item.filter((c) => c !== 'text-ink-2') : item))
    for (const c of pill.on.split(' ')) expect(link.classList.contains(c), c).toBe(active)
  }
})

describe('AC-8012.4 관리자 화면 안쪽 메뉴', () => {
  it('AC-8012.4: 링크 둘 `가입 승인`(/admin) | `의원 비교`(/admin/compare), 그 차례', () => {
    render(<AdminNav current="/admin" />)
    expect(links().map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['가입 승인', '/admin'],
      ['의원 비교', '/admin/compare'],
    ])
  })

  it.each([
    ['/admin', '가입 승인'],
    ['/admin/compare', '의원 비교'],
  ] as const)('AC-8012.4: 지금 화면(%s) 링크 하나만 aria-current="page"(%s)', (current, label) => {
    render(<AdminNav current={current} />)
    expect(links().filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.textContent)).toEqual([label])
    expect(links().filter((a) => a.hasAttribute('aria-current'))).toHaveLength(1)
  })

  // ui-mockb: PC 안쪽 메뉴는 공용 탭의 기본 높이와 초점 고리를 쓴다.
  it('AC-8012.4: 안쪽 메뉴는 공용 작은 탭 줄과 항목 모양을 쓰고 링크 밑줄은 없다', () => {
    render(<AdminNav current="/admin" />)
    const pill = ds.tabs.pill
    expect(nav().tagName).toBe('NAV')
    hasAll(nav(), pill.row)
    const base = tokens(pill.item).filter((c) => !c.startsWith('max-md:') && c !== 'text-ink-2')
    for (const a of links()) {
      hasAll(a, base.join(' '))
      hasAll(a, 'whitespace-nowrap no-underline')
    }
  })

  // ui-mockb: 지금 링크만 공용 탭의 선택 색을 쓴다.
  it('AC-8012.4: 의원 비교가 지금 링크이면 가입 승인과 바탕과 글자색이 다르다', () => {
    render(<AdminNav current="/admin/compare" />)
    const [apply, compare] = links()
    const pill = ds.tabs.pill
    expect(compare.getAttribute('aria-current')).toBe('page')
    hasAll(compare, pill.on)
    hasNone(compare, 'text-ink-2 text-ink font-bold')
    hasAll(apply, tokens(pill.item).filter((c) => !c.startsWith('max-md:')).join(' '))
    hasNone(apply, pill.on)
  })

  it('AC-8012.4: 폰 전용 모양이 없다(max-md: 클래스 없음)', () => {
    render(<AdminNav current="/admin" />)
    for (const el of [nav(), ...links()]) expect(classesOf(el).filter((t) => t.startsWith('max-md:'))).toEqual([])
  })

  it('AC-8012.4: 계정 메뉴에는 [의원 비교]를 더하지 않는다 — AccountMenu 소스에 의원 비교·/admin/compare가 없다', () => {
    const source = readFileSync(join(process.cwd(), 'src/components/shell/AccountMenu.tsx'), 'utf8')
    expect(source).not.toMatch(/의원 비교|\/admin\/compare/)
  })
})
