// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { ClaimNav } from './ClaimNav'

afterEach(cleanup)

it('AC-13005.1 · AC-15301.1: 청구 안쪽 메뉴는 청구메모 · SAM점검 · 실사 대비 세 링크이고 지금 화면에만 표시가 있다', () => {
  render(<ClaimNav current="/claim/sam" />)
  const links = within(screen.getByRole('navigation', { name: '청구 안 메뉴' })).getAllByRole('link')
  expect(links.map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('aria-current')])).toEqual([
    ['청구메모', '/claim', null],
    ['SAM점검', '/claim/sam', 'page'],
    ['실사 대비', '/claim/audit', null],
  ])
})
