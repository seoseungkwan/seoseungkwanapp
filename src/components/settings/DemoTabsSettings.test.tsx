// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEMO_TAB_MENU, type DemoTabRow } from '@/components/shell/demoTabs'
import { TAB_ACCESS_MENU } from '@/components/shell/menu'
import { ViewingProvider } from '@/components/shell/viewing'
import { errorInfo } from '@/lib/errors'
import { TabAccessError } from '@/lib/storage/tabAccess'
import { DemoTabsSettings, TabAccessSettings } from './TabAccessSettings'

// 설정 맨 아래 '체험판에 보이는 탭' 칸 (specs/demo AC-14009.3 · AC-14009.4, 시안 docs/mockups/demo-tabs/settings-1440.png).
// 칸의 모양 · 확인 · 저장 차례는 '관리자만 보는 탭' 칸과 같은 부품이라 TabAccessSettings.test.tsx가 함께 지킨다. 여기서는 이 칸의 글 · 목록 · 체크 · 저장 값만 본다
const store = vi.hoisted(() => ({ owner: vi.fn(), readAccess: vi.fn(), saveAccess: vi.fn(), read: vi.fn(), save: vi.fn() }))
vi.mock('@/lib/storage/tabAccess', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/tabAccess')>()),
  readTabOwner: store.owner,
  readTabAccess: store.readAccess,
  saveTabAccess: store.saveAccess,
  readDemoTabs: store.read,
  saveDemoTabs: store.save,
}))

const TITLE = '체험판에 보이는 탭'
const INTRO =
  '켜 둔 탭만 로그인 화면의 [로그인 없이 체험해 보기]에 보여요. 꺼 둔 탭은 메뉴에서 사라지고, 주소로 들어와도 대시보드로 돌아가요. 대시보드는 늘 보여요. 새로 생긴 탭은 처음에 꺼져 있어요.'
const LABELS = DEMO_TAB_MENU.map((item) => item.label)
const PATHS = DEMO_TAB_MENU.map((item) => item.path)
const rows = (off: readonly string[] = []): DemoTabRow[] => PATHS.map((path) => ({ path, shown: !off.includes(path) }))

const section = () => screen.getByRole('region', { name: TITLE })
const boxes = () => within(section()).getAllByRole('checkbox') as HTMLInputElement[]
const box = (name: string) => within(section()).getByRole('checkbox', { name }) as HTMLInputElement
const offNames = () => LABELS.filter((_, at) => !boxes()[at]!.checked)
const button = (name: string) => within(section()).getByRole('button', { name })

async function open(saved = rows()) {
  store.read.mockResolvedValue(saved)
  render(<DemoTabsSettings />)
  await screen.findByRole('region', { name: TITLE })
  return userEvent.setup()
}

beforeEach(() => {
  store.owner.mockReset().mockResolvedValue(true)
  store.read.mockReset().mockResolvedValue(rows())
  store.save.mockReset().mockResolvedValue(undefined)
  store.readAccess.mockReset().mockResolvedValue(TAB_ACCESS_MENU.map(({ path }) => ({ path, adminOnly: false })))
  store.saveAccess.mockReset().mockResolvedValue(undefined)
})
afterEach(cleanup)

describe('AC-14009.3 칸과 체크', () => {
  it('AC-14009.3: 제목 · 설명 · 열아홉 줄이 시안 그대로이고, 체크 = 체험판에 보임이다', async () => {
    await open(rows(['/mediai', '/erp', '/cashbook']))
    expect(within(section()).getByRole('heading', { level: 2 }).textContent).toBe(TITLE)
    expect(within(section()).getByText(INTRO).tagName).toBe('P')
    expect(within(section()).getAllByRole('listitem').map((li) => li.textContent)).toEqual(LABELS)
    expect(offNames()).toEqual(['MediAi', 'ERP 마감', '수입지출'])
  })

  it('AC-14009.3: 줄이 없는 탭은 꺼져 있다', async () => {
    await open(rows().filter((row) => row.path !== '/staff'))
    expect(offNames()).toEqual(['직원'])
  })

  it('AC-14009.3: 주 관리자가 아니거나 확인에 실패하면 칸이 없고 목록을 읽지 않는다', async () => {
    for (const arrange of [() => store.owner.mockResolvedValue(false), () => store.owner.mockRejectedValue(new TabAccessError('x'))]) {
      arrange()
      const { container, unmount } = render(<DemoTabsSettings />)
      await act(async () => {})
      await act(async () => {})
      expect(container.innerHTML).toBe('')
      unmount()
    }
    expect(store.read).not.toHaveBeenCalled()
  })

  it('AC-14009.3: 다른 의원을 보는 중이면 칸이 없고 확인도 하지 않는다', async () => {
    const { container } = render(
      <ViewingProvider viewing={{ hospitalId: '00000000-0000-4000-8000-000000000001', name: '가짜의원' }}>
        <DemoTabsSettings />
      </ViewingProvider>,
    )
    await act(async () => {})
    expect(container.innerHTML).toBe('')
    expect(store.owner).not.toHaveBeenCalled()
  })

  it('AC-14009.3: 읽기에 실패하면 오류 카드와 [다시 불러오기]이고, 누르면 다시 읽어 목록이 나온다', async () => {
    store.read.mockRejectedValueOnce(new TabAccessError('x', { cause: new Error('secret') }))
    render(<DemoTabsSettings />)
    const alert = await within(await screen.findByRole('region', { name: TITLE })).findByRole('alert')
    expect(alert.textContent).toContain(errorInfo('E-SETTINGS-FAILED').what)
    expect(section().textContent).not.toContain('secret')
    expect(within(section()).queryAllByRole('checkbox')).toEqual([])
    await userEvent.setup().click(button('다시 불러오기'))
    await waitFor(() => expect(boxes()).toHaveLength(19))
  })

  it("AC-14009.3: 설정 화면은 '관리자만 보는 탭' 칸 바로 다음, 맨 아래에 이 칸을 둔다", () => {
    const page = readFileSync(join(process.cwd(), 'src/components/settings/SettingsPage.tsx'), 'utf8')
    expect(page).toMatch(/<TabAccessSettings \/>\n\s*<DemoTabsSettings \/>\n/)
  })
})

describe('AC-14009.4 저장', () => {
  it("AC-14009.4: [저장]은 열아홉을 보임 · 숨김으로 나눠 한 번에 보내고 '저장했어요.'를 보인다. 관리자만 보는 탭은 저장하지 않는다", async () => {
    const user = await open()
    await user.click(box('수입지출'))
    await user.click(box('자료실'))
    await user.click(button('저장'))
    expect((await within(section()).findByRole('status')).textContent).toBe('저장했어요.')
    expect(store.save).toHaveBeenCalledExactlyOnceWith(PATHS.filter((path) => path !== '/cashbook' && path !== '/library'), ['/cashbook', '/library'])
    expect(store.saveAccess).not.toHaveBeenCalled()
  })

  it('AC-14009.4: 실패하면 고친 체크가 그대로이고 오류 카드와 [다시 저장]이 보이며, 다시 눌러 되면 사라진다', async () => {
    const user = await open()
    store.save.mockRejectedValueOnce(new TabAccessError('x', { cause: new Error('secret') }))
    await user.click(box('통계'))
    await user.click(button('저장'))
    expect((await within(section()).findByRole('alert')).textContent).toContain('E-SETTINGS-FAILED')
    expect(section().textContent).not.toContain('secret')
    expect(offNames()).toEqual(['통계'])
    await user.click(button('다시 저장'))
    await within(section()).findByRole('status')
    expect(within(section()).queryByRole('alert')).toBeNull()
  })

  it('AC-14009.4: 두 칸이 함께 있어도 서로의 체크 · 저장을 건드리지 않는다', async () => {
    render(
      <>
        <TabAccessSettings />
        <DemoTabsSettings />
      </>,
    )
    const access = await screen.findByRole('region', { name: '관리자만 보는 탭' })
    await screen.findByRole('region', { name: TITLE })
    const user = userEvent.setup()
    await user.click(box('통계'))
    expect((within(access).getByRole('checkbox', { name: '통계' }) as HTMLInputElement).checked).toBe(false)
    await user.click(within(access).getByRole('button', { name: '저장' }))
    await within(access).findByRole('status')
    expect(store.save).not.toHaveBeenCalled()
    expect(within(section()).queryByRole('status')).toBeNull()
  })
})
