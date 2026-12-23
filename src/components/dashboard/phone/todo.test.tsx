// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RoleProvider } from '@/components/shell/role'
import { loadInventory } from '@/lib/storage/inventory'
import { listNotices, ruleAlerts, sourceStates, unreadCount } from '@/lib/storage/notices'
import { ruleChangeAlerts } from '@/lib/storage/ruleChanges'
import type { WarrantyItem } from '@/types/contacts'
import type { InvItem } from '@/types/inventory'
import type { NoticeView, RuleAlert as RuleAlertRow } from '@/types/notices'
import type { RuleChangeAlert } from '@/types/ruleAuto'
import { InventoryAlertCard } from '../inventory/InventoryAlertCard'
import { NoticesCard } from '../notices/NoticesCard'
import { RuleAlert } from '../notices/RuleAlert'
import { WarrantyNotice } from '../warranty/WarrantyNotice'
import { TodoList } from './Todo'

// 폰 대시보드 챙길 것 (specs/phone-app REQ-19307, design.md 6절). 저장소는 가짜이고 이름은 모두 지어낸 값이다
vi.mock('@/lib/storage/notices', () => ({
  NOTICES_CHANGED: 'notices:changed',
  ruleAlerts: vi.fn(),
  unreadCount: vi.fn(),
  listNotices: vi.fn(),
  sourceStates: vi.fn(),
}))
vi.mock('@/lib/storage/ruleChanges', () => ({ ruleChangeAlerts: vi.fn() }))
vi.mock('@/lib/storage/inventory', () => ({ loadInventory: vi.fn() }))

const TODAY = '2026-12-23'
const item = (id: string, name: string, over: Partial<InvItem>): InvItem =>
  ({ id, name, unit: '개', qty: 50, minQty: null, expiry: null, orderedAt: null, categoryId: 'k', sortOrder: 0, hidden: false, lastCountQty: null, lastCountedAt: null, vendor: null, unitPrice: null, bitCode: null, ...over })
const WARRANTY: WarrantyItem[] = [
  { equipmentId: 'e1', companyId: 'c1', name: '체외충격파 치료기', companyName: '하람의료기', warrantyUntil: '2027-01-01' },
]
const ruleRow = (id: string, ruleCount: number) => ({ id, noticeNo: null, ruleCount }) as unknown as RuleAlertRow
const changeRow = (id: string, changeCount: number) => ({ id, noticeNo: null, changeCount }) as unknown as RuleChangeAlert

beforeEach(() => {
  vi.mocked(ruleAlerts).mockReset().mockResolvedValue([])
  vi.mocked(ruleChangeAlerts).mockReset().mockResolvedValue([])
  vi.mocked(unreadCount).mockReset().mockResolvedValue(0)
  vi.mocked(listNotices).mockReset().mockResolvedValue({ total: 0, unread: 0, rows: [] })
  vi.mocked(sourceStates).mockReset().mockResolvedValue([])
  vi.mocked(loadInventory).mockReset().mockResolvedValue({ categories: [], items: [] })
})
afterEach(cleanup)

const settle = async () => {
  for (let i = 0; i < 4; i += 1) await act(async () => {})
}
const list = (warranty: WarrantyItem[] = []) => (
  <TodoList>
    <RuleAlert place="todo" />
    <InventoryAlertCard today={TODAY} look="todo" />
    <WarrantyNotice items={warranty} today={TODAY} look="todo" />
    <NoticesCard look="todo" />
  </TodoList>
)
async function draw(node: ReactNode) {
  const view = render(node)
  await settle()
  return view
}
const region = () => screen.getByRole('region', { name: /^챙길 것/ })
const rows = () => within(region()).getAllByRole('link')
const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ').trim()

async function drawAll() {
  vi.mocked(ruleAlerts).mockResolvedValue([ruleRow('n1', 1), ruleRow('n2', 1)])
  vi.mocked(ruleChangeAlerts).mockResolvedValue([changeRow('n3', 4)])
  vi.mocked(loadInventory).mockResolvedValue({
    categories: [],
    items: [
      item('i1', '멸균 장갑', { qty: 1, minQty: 5 }),
      item('i2', '허리 보조기', { qty: 0, minQty: 2 }),
      item('i3', '주사기', { expiry: '2026-12-30' }),
    ],
  } as unknown as Awaited<ReturnType<typeof loadInventory>>)
  vi.mocked(unreadCount).mockResolvedValue(5)
  vi.mocked(listNotices).mockResolvedValue({ total: 5, unread: 5, rows: [{ id: 'n9', title: '지어낸 고시 제목', unread: true, posts: [], postedOn: '2026-12-22', mark: {} } as unknown as NoticeView] })
  return draw(list(WARRANTY))
}

describe('REQ-19307 챙길 것', () => {
  it('AC-19307.1: 알림이 한 목록에 한 줄씩이고 제목 옆에 줄 수, 줄마다 그림 · 제목 · 설명, 높이 60px 이상이다', async () => {
    await drawAll()
    expect(text(within(region()).getByRole('heading', { level: 2 }))).toBe('챙길 것 5')
    expect(rows().map((row) => [row.querySelector('b')?.textContent, row.querySelector('small')?.textContent])).toEqual([
      ['점검 규칙 직접 확인', '새 고시 2개가 규칙 2개를 바꿨어요'],
      ['점검 규칙이 바뀌었어요', '새 글로 규칙 4개가 저절로 바뀌었어요'],
      ['재고 주문 2개 · 기한 가까움 1개', expect.stringMatching(/ · .+ 외$/)],
      ['체외충격파 치료기 무상 수리', '9일 남음 · 하람의료기'],
      ['새 관련 고시·공지 5건', '지어낸 고시 제목'],
    ])
    for (const row of rows()) {
      expect(Array.from(row.classList)).toContain('min-h-15')
      expect(row.querySelector('svg')?.closest('[aria-hidden="true"]')).toBeTruthy()
    }
  })

  it('AC-19307.1: 줄을 누르면 PC 화면의 그 링크와 같은 곳으로 간다', async () => {
    await drawAll()
    expect(rows().map((row) => row.getAttribute('href'))).toEqual(['/notices', '/notices?id=n3', '/inventory', '/contacts?c=c1', '/notices'])
  })

  it('AC-19307.1: 고시 번호가 있는 글 하나면 "새 고시", 번호가 없으면 "새 글"이다', async () => {
    vi.mocked(ruleAlerts).mockResolvedValue([ruleRow('n1', 3)])
    vi.mocked(ruleChangeAlerts).mockResolvedValue([{ ...changeRow('n3', 4), noticeNo: '2026-101' }])
    await draw(list())
    expect(rows().map((row) => row.querySelector('small')?.textContent)).toEqual(['새 글이 규칙 3개를 바꿨어요', '새 고시로 규칙 4개가 저절로 바뀌었어요'])
  })

  it('AC-19307.1: 목록에 점이 찍히지 않는다', async () => {
    await draw(list(WARRANTY))
    expect(Array.from(within(region()).getByRole('list').classList)).toContain('list-none')
  })

  it('AC-19307.1: 0개인 쪽은 제목에 적지 않는다', async () => {
    vi.mocked(loadInventory).mockResolvedValue({ categories: [], items: [item('i1', '멸균 장갑', { qty: 1, minQty: 5 })] } as unknown as Awaited<ReturnType<typeof loadInventory>>)
    await draw(list())
    expect(rows().map((row) => [row.querySelector('b')?.textContent, row.querySelector('small')?.textContent])).toEqual([['재고 주문 1개', '멸균 장갑']])
  })

  it('AC-19307.2: 하나도 없거나 읽는 중이면 제목도 목록도 없다', async () => {
    vi.mocked(unreadCount).mockReturnValue(new Promise(() => undefined))
    const { container } = await draw(list())
    expect(screen.queryByRole('region')).toBeNull()
    expect((container.firstElementChild as HTMLElement).hidden).toBe(true)
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('AC-19307.2: 못 읽은 고시·공지는 줄이 없고, 알림이 사라지면 수도 준다', async () => {
    vi.mocked(unreadCount).mockResolvedValue('failed')
    const view = await draw(list(WARRANTY))
    expect(text(within(region()).getByRole('heading', { level: 2 }))).toBe('챙길 것 1')
    view.rerender(list())
    await settle()
    expect(screen.queryByRole('region')).toBeNull()
  })

  it('AC-19307.2: 데스크 계정에는 점검 규칙 · 고시·공지 줄이 없고 읽지도 않는다', async () => {
    vi.mocked(ruleAlerts).mockResolvedValue([ruleRow('n1', 1)])
    vi.mocked(unreadCount).mockResolvedValue(5)
    await draw(<RoleProvider desk>{list(WARRANTY)}</RoleProvider>)
    expect(rows().map((row) => row.getAttribute('href'))).toEqual(['/contacts?c=c1'])
    expect(ruleAlerts).not.toHaveBeenCalled()
    expect(unreadCount).not.toHaveBeenCalled()
  })
})
