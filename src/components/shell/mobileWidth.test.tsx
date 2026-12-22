// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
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
