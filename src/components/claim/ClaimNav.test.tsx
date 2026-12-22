// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { ds } from '@/components/ui/classes'
import { ClaimNav } from './ClaimNav'

afterEach(cleanup)

const classes = (element: Element) => element.className.split(/\s+/)
const hasAll = (element: Element, names: string) => expect(classes(element)).toEqual(expect.arrayContaining(names.split(/\s+/)))

it('AC-13005.1 · AC-15301.1: 청구 안쪽 메뉴는 청구메모 · SAM점검 · 실사 대비 세 링크이고 지금 화면에만 표시가 있다', () => {
  render(<ClaimNav current="/claim/sam" />)
  const links = within(screen.getByRole('navigation', { name: '청구 안 메뉴' })).getAllByRole('link')
  expect(links.map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('aria-current')])).toEqual([
    ['청구메모', '/claim', null],
    ['SAM점검', '/claim/sam', 'page'],
    ['실사 대비', '/claim/audit', null],
  ])
})

it('AC-17207.1: 청구 안 나눔은 밑줄 탭이 아니라 나눔 단추(ds.seg 홈 · 알약)이고 지금 화면만 눌린 모양이다', () => {
  render(<ClaimNav current="/claim/audit" />)
  const nav = screen.getByRole('navigation', { name: '청구 안 메뉴' })
  hasAll(nav, ds.seg.track)
  expect(classes(nav)).not.toContain('border-b')
  const links = within(nav).getAllByRole('link')
  for (const link of links) {
    hasAll(link, ds.seg.item)
    expect(link.className).not.toMatch(/(?:^|\s)after:/) // 밑줄 표시가 없다
  }
  hasAll(links[2]!, ds.seg.on)
  for (const link of links.slice(0, 2)) {
    hasAll(link, ds.seg.off)
    expect(classes(link)).not.toContain('bg-accent-soft')
  }
})

it('AC-17207.1: 오른쪽 칸(aside)을 주면 나눔 단추와 같은 줄 오른쪽 끝에 둔다. 없으면 나눔 단추만 있다', () => {
  render(<ClaimNav current="/claim" aside={<button type="button">가상 날짜</button>} />)
  const nav = screen.getByRole('navigation', { name: '청구 안 메뉴' })
  const aside = screen.getByRole('button', { name: '가상 날짜' })
  const row = nav.parentElement!
  hasAll(row, 'flex flex-wrap items-center justify-between')
  expect(row.contains(aside)).toBe(true)
  expect(nav.contains(aside)).toBe(false)
  expect(nav.compareDocumentPosition(aside) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  cleanup()
  render(<ClaimNav current="/claim" />)
  expect(within(screen.getByRole('navigation', { name: '청구 안 메뉴' }).parentElement!).queryAllByRole('button')).toEqual([])
})

// jsdom은 컨테이너 쿼리를 계산하지 않으므로 class로 본다. 실제 배치는 브라우저로 본다
it('AC-18510.3: 단계 줄(steps)은 나눔 단추와 오른쪽 칸 사이에 남은 폭을 다 쓰고, 좁으면 단계 줄만 다음 줄로 내려가 날짜 단추는 나눔 단추 옆에 남는다', () => {
  render(<ClaimNav current="/claim" steps={<ol aria-label="가상 단계" />} aside={<button type="button">가상 날짜</button>} />)
  const nav = screen.getByRole('navigation', { name: '청구 안 메뉴' })
  const steps = screen.getByRole('list', { name: '가상 단계' })
  const row = nav.parentElement!
  expect([...row.children]).toEqual([nav, steps.parentElement, screen.getByRole('button', { name: '가상 날짜' })])
  hasAll(row.parentElement!, '@container')
  hasAll(steps.parentElement!, 'min-w-0 order-last basis-full @min-[72rem]:order-none @min-[72rem]:flex-1 @min-[72rem]:basis-0')
})

it('AC-18510.3: SAM점검 · 실사 대비도 같은 작은 제목(24px 한 줄, 윗글 없음)과 줄 사이다', () => {
  for (const file of ['sam/SamScreen.tsx', 'audit/AuditScreen.tsx']) {
    const text = readFileSync(join(process.cwd(), 'src/components/claim', file), 'utf-8')
    expect(text).toContain('<PageHeadline size="compact">청구</PageHeadline>')
    expect(text).toContain('className={claimHead}')
  }
})
