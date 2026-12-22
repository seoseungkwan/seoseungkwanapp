// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Kpis } from '@/components/cashbook/parts/Kpis'
import { TabBar } from './TabBar'

vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard', useRouter: () => ({ replace: vi.fn() }) }))
vi.mock('@/lib/storage/notices', () => ({ NOTICES_CHANGED: 'notices:changed', unreadCount: vi.fn(async () => 'failed') }))

afterEach(() => cleanup())

const nav = () => screen.getByRole('navigation', { name: '메뉴' })
const line = () => nav().firstElementChild as HTMLElement
const strip = () => line().firstElementChild as HTMLElement
const row = () => strip().firstElementChild as HTMLElement

describe('탭 띠의 폰 화면 폭', () => {
  it('AC-18705.1: 탭 띠 스크롤 칸이 숫자 표시의 화면 읽기용 글을 배치하는 기준이다', () => {
    render(<TabBar />)
    expect(Array.from(strip().classList)).toEqual(expect.arrayContaining(['min-w-0', 'flex-1', 'overflow-x-auto', 'relative']))
  })

  it('AC-18705.2: 스크롤 칸 바깥 줄과 안쪽 탭 줄의 클래스 원문이 그대로다', () => {
    render(<TabBar />)
    expect(line().className).toBe('mx-auto flex w-[min(89%,1540px)] min-w-0')
    expect(row().className).toBe('flex w-max min-w-full items-stretch gap-1.25 [&>:first-child]:pl-0')
  })
})

// 재 보니 넓던 탭(specs/mobile-ui AC-18705.4, design.md §8). 옆으로 밀리는 칸이 안의 화면 읽기용 글(sr-only)을 배치하는 기준이어야 문서가 넓어지지 않는다
describe('재고 · 수입지출 · 청구의 폰 화면 폭', () => {
  const source = (path: string) => readFileSync(join(process.cwd(), 'src/components', path), 'utf8')

  it('AC-18705.4: 재고 물품 표 감싸개가 relative다', () => {
    expect(source('inventory/ItemsTool.tsx')).toMatch(/<div className=\{`relative \$\{ds\.table\.wrap\}`\}>\s*<table className=\{`\$\{ds\.table\.table\} min-w-200`\}>/)
  })

  it('AC-18705.4: 수입지출 한눈에 · 처음 화면의 옆으로 밀리는 칸이 relative다(그 밖 클래스는 그대로)', () => {
    expect(source('cashbook/home/HomeView.tsx')).toContain("const SCROLL = 'relative -m-1 min-w-0 overflow-x-auto p-1'")
    expect(source('cashbook/home/StartView.tsx')).toContain('<div className="relative -m-1 min-w-0 overflow-x-auto p-1">')
  })

  it('AC-18705.4: 수입지출 숫자 카드 줄도 relative다', () => {
    render(<Kpis label="숫자" items={[{ name: '들어온 돈', value: 1, note: '메모' }]} />)
    const box = screen.getByRole('region', { name: '숫자' })
    expect(box.className).toBe('relative min-w-0 overflow-x-auto')
  })

  it('AC-18705.4: 청구 [고른 날 완료로 저장] 줄은 768px 미만에서만 줄을 바꾼다(768px 이상 클래스는 그대로)', () => {
    expect(source('claim/DateStep.tsx')).toContain("const CLOSE_BAR = 'mx-5 mb-2 flex min-h-11 items-center justify-between gap-2 rounded-control px-3 py-1 text-small font-medium max-md:mx-4 max-md:flex-wrap'")
  })
})
