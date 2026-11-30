// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider, type Viewing } from '@/components/shell/viewing'
import { ds } from '@/components/ui/classes'
import { PatientsStorageError } from '@/lib/storage/messageTemplates'
import { RevisitSetting } from './RevisitSetting'

// 설정 탭 '리비짓 캘린더' 칸 (specs/patients-excel REQ-9603 AC-9603.3·AC-9603.4, design.md 3-5·8절,
// 시안 docs/mockups/revisit-sync ?s=off의 위쪽 '리비짓 사용' 줄만 — '리비짓 넣기'는 뒤 명세 몫).
// 읽기·저장은 revisitSettings.ts를 가짜로 바꾼다(실제 Supabase에 붙지 않는다). 줄이 없을 때 꺼짐을 주는 것은 그 모듈의 일이라(AC-9603.7) 여기서는 받은 값을 그대로 쓴다

const store = vi.hoisted(() => ({ load: vi.fn(), saveEnabled: vi.fn(), saveDefaults: vi.fn() }))
vi.mock('@/lib/storage/revisitSettings', () => ({
  loadRevisitSettings: store.load,
  saveRevisitEnabled: store.saveEnabled,
  saveRevisitDefaults: store.saveDefaults,
}))
const client = vi.hoisted(() => ({ client: 'browser' }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => client }))

const TITLE = '리비짓 캘린더'
const LABEL = '리비짓 사용'
const DESCRIPTION = '켜면 환자 탭 F/U 명단 · 정기 주사 문자 명단에 [리비짓 캘린더용 엑셀]이 생겨요. 이 병원 모든 PC가 같이 써요.'
const SAVED = '저장했어요'
const VIEWING: Viewing = { hospitalId: '22222222-2222-4222-8222-222222222222', name: '가짜다른의원' }
const SOURCE = readFileSync(join(process.cwd(), 'src/components/settings/RevisitSetting.tsx'), 'utf8')

const OFF = { enabled: false, defaults: null }
const ON = { enabled: true, defaults: { v: 1, status: '예약 예정' } }

function deferred() {
  let resolve!: () => void
  let reject!: (error: unknown) => void
  const promise = new Promise<void>((ok, fail) => {
    resolve = ok
    reject = fail
  })
  return { promise, resolve, reject }
}

const section = () => screen.getByRole('region', { name: TITLE })
const box = () => screen.getByRole('checkbox', { name: LABEL }) as HTMLInputElement
const status = () => screen.getByRole('status')
const isBefore = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

function show(viewing: Viewing | null = null, children: ReactNode = <RevisitSetting />) {
  render(<ViewingProvider viewing={viewing}>{children}</ViewingProvider>)
}

/** 칸을 그리고 체크 상자가 나올 때까지 기다린다 */
async function ready(viewing: Viewing | null = null) {
  const user = userEvent.setup()
  show(viewing)
  await screen.findByRole('checkbox', { name: LABEL })
  return user
}

beforeEach(() => {
  store.load.mockReset().mockResolvedValue(OFF)
  store.saveEnabled.mockReset().mockResolvedValue(undefined)
  store.saveDefaults.mockReset().mockResolvedValue(undefined)
})
afterEach(cleanup)

describe('AC-9603.3 설정 탭 리비짓 캘린더 칸', () => {
  it("AC-9603.3: 칸(화면 읽기 이름 '리비짓 캘린더')에 h2 '리비짓 캘린더' · 체크 상자 '리비짓 사용' · 설명 글이 시안 차례로 있다", async () => {
    await ready()
    const title = within(section()).getByRole('heading', { level: 2, name: TITLE })
    const check = within(section()).getByRole('checkbox', { name: LABEL })
    const text = within(section()).getByText(DESCRIPTION)
    expect(text.tagName).toBe('P')
    expect(isBefore(title, check)).toBe(true)
    expect(isBefore(check, text)).toBe(true)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(status().textContent).toBe('')
  })

  it('AC-9603.3: 줄이 없으면(읽은 값 꺼짐) 상자는 꺼짐이고, 들어올 때 설정을 한 번 읽으며 아무것도 저장하지 않는다', async () => {
    await ready()
    expect(box().checked).toBe(false)
    expect(box().disabled).toBe(false)
    expect(box().getAttribute('aria-disabled')).toBeNull()
    expect(store.load).toHaveBeenCalledTimes(1)
    expect(store.load).toHaveBeenCalledWith(client)
    expect(store.saveEnabled).not.toHaveBeenCalled()
    expect(store.saveDefaults).not.toHaveBeenCalled()
  })

  it('AC-9603.3: 켜진 의원이면 상자가 켜짐으로 보인다', async () => {
    store.load.mockResolvedValue(ON)
    await ready()
    expect(box().checked).toBe(true)
  })

  it('AC-9603.3: 읽는 동안에는 상자가 없다(꺼짐으로 잘못 보이지 않게) — 제목·설명은 있다', () => {
    store.load.mockReturnValue(new Promise(() => {}))
    show()
    expect(within(section()).getByRole('heading', { level: 2, name: TITLE })).toBeTruthy()
    expect(within(section()).getByText(DESCRIPTION)).toBeTruthy()
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-9603.3: 설정 탭의 다른 칸과 같은 패널 모양이고(ds.panel·ds.panelTitle·ds.checkbox), 폰 전용 모양(max-md: 등)이 없다', async () => {
    await ready()
    expect(section().className).toContain(ds.panel)
    expect(within(section()).getByRole('heading', { level: 2 }).className).toBe(ds.panelTitle)
    expect(box().className).toBe(ds.checkbox)
    expect(SOURCE).not.toMatch(/\b(max-)?(sm|md|lg|xl):/)
  })

  it("AC-9603.3: 설정 화면(SettingsPage)은 '현금 시재'(CashFloatSetting) 다음, '데스크 계정'(DeskAccounts) 앞에 이 칸을 둔다", () => {
    const page = readFileSync(join(process.cwd(), 'src/components/settings/SettingsPage.tsx'), 'utf8')
    expect(page).toMatch(/import \{ RevisitSetting \} from '\.\/RevisitSetting'/)
    expect(page).toMatch(/<CashFloatSetting \/>\n\s*<RevisitSetting \/>\n\s*<DeskAccounts \/>\n/)
  })
})

describe('AC-9603.4 바꾸면 바로 저장', () => {
  it("AC-9603.4: 켜면 리비짓 사용 값만(true) 한 번 저장하고 '저장했어요'가 나온다(처음 넣는 값은 건드리지 않음)", async () => {
    const user = await ready()
    await user.click(box())
    expect((await screen.findByText(SAVED)).textContent).toBe(SAVED)
    expect(status().textContent).toBe(SAVED)
    expect(box().checked).toBe(true)
    expect(store.saveEnabled.mock.calls).toEqual([[client, true]])
    expect(store.saveDefaults).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-9603.4: 켜진 상자를 끄면 false만 저장한다', async () => {
    store.load.mockResolvedValue(ON)
    const user = await ready()
    await user.click(box())
    expect(await screen.findByText(SAVED)).toBeTruthy()
    expect(box().checked).toBe(false)
    expect(store.saveEnabled.mock.calls).toEqual([[client, false]])
    expect(store.saveDefaults).not.toHaveBeenCalled()
  })

  it("AC-9603.4: 저장하는 동안 상자는 aria-disabled이고 다시 눌러도 바뀌지 않으며 저장은 한 번뿐이다 — 끝나면 풀리고 '저장했어요'", async () => {
    const pending = deferred()
    store.saveEnabled.mockReturnValue(pending.promise)
    const user = await ready()
    await user.click(box())
    expect(box().checked).toBe(true)
    expect(box().getAttribute('aria-disabled')).toBe('true')
    expect(box().disabled).toBe(false)
    await user.click(box())
    await user.click(box())
    expect(box().checked).toBe(true)
    expect(store.saveEnabled).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(SAVED)).toBeNull()
    pending.resolve()
    expect(await screen.findByText(SAVED)).toBeTruthy()
    expect(box().getAttribute('aria-disabled')).toBeNull()
    expect(box().checked).toBe(true)
  })

  it("AC-9603.4: '저장했어요'는 다음에 바꾸기 시작하면 사라졌다가 그 저장이 끝나면 다시 나온다", async () => {
    const user = await ready()
    await user.click(box())
    expect(await screen.findByText(SAVED)).toBeTruthy()
    const pending = deferred()
    store.saveEnabled.mockReturnValue(pending.promise)
    await user.click(box())
    expect(screen.queryByText(SAVED)).toBeNull()
    pending.resolve()
    expect(await screen.findByText(SAVED)).toBeTruthy()
    expect(box().checked).toBe(false)
    expect(store.saveEnabled.mock.calls).toEqual([
      [client, true],
      [client, false],
    ])
  })

  it.each([
    ['꺼짐 → 켜기', OFF, false],
    ['켜짐 → 끄기', ON, true],
  ])('AC-9603.4: 저장 실패(%s)면 상자를 앞 값으로 되돌리고 E-PATIENTS-SETTINGS-SAVE 카드다(저장했어요 없음, 상자는 다시 눌림)', async (_, row, before) => {
    store.load.mockResolvedValue(row)
    store.saveEnabled.mockRejectedValueOnce(new PatientsStorageError('E-PATIENTS-SETTINGS-SAVE'))
    const user = await ready()
    await user.click(box())
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('오류 번호 E-PATIENTS-SETTINGS-SAVE')
    expect(alert.textContent).toContain('리비짓 설정을 저장하지 못했어요')
    expect(box().checked).toBe(before)
    expect(box().getAttribute('aria-disabled')).toBeNull()
    expect(screen.queryByText(SAVED)).toBeNull()
    expect(screen.queryByRole('button', { name: '다시 불러오기' })).toBeNull()
  })

  it('AC-9603.4: 저장 실패 뒤 다시 바꿔 저장되면 오류 카드가 사라지고 저장했어요가 나온다', async () => {
    store.saveEnabled.mockRejectedValueOnce(new PatientsStorageError('E-PATIENTS-SETTINGS-SAVE'))
    const user = await ready()
    await user.click(box())
    expect(await screen.findByRole('alert')).toBeTruthy()
    await user.click(box())
    expect(await screen.findByText(SAVED)).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(box().checked).toBe(true)
    expect(store.saveEnabled.mock.calls).toEqual([
      [client, true],
      [client, true],
    ])
  })

  it('AC-9603.4: 읽기 실패면 E-PATIENTS-SETTINGS-READ 카드와 [다시 불러오기]가 있고(상자 없음), 누르면 다시 읽어 상자가 나온다', async () => {
    const user = userEvent.setup()
    store.load.mockRejectedValueOnce(new PatientsStorageError('E-PATIENTS-SETTINGS-READ')).mockResolvedValueOnce(ON)
    show()
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('오류 번호 E-PATIENTS-SETTINGS-READ')
    expect(alert.textContent).toContain('리비짓 설정을 불러오지 못했어요')
    expect(within(section()).getByText(DESCRIPTION)).toBeTruthy()
    expect(screen.queryByRole('checkbox')).toBeNull()
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }))
    expect((await screen.findByRole('checkbox', { name: LABEL }) as HTMLInputElement).checked).toBe(true)
    expect(store.load).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: '다시 불러오기' })).toBeNull()
    expect(store.saveEnabled).not.toHaveBeenCalled()
  })

  it('AC-9603.4: 읽기 실패도 꺼짐으로 바꾸지 않는다 — 어떤 오류든 같은 카드다', async () => {
    store.load.mockRejectedValue(new Error('network'))
    show()
    expect((await screen.findByRole('alert')).textContent).toContain('오류 번호 E-PATIENTS-SETTINGS-READ')
    expect(screen.queryByRole('checkbox')).toBeNull()
  })
})

describe('AC-9603.4 보는 중 읽기만', () => {
  it('AC-9603.4·AC-8011.3: 관리자가 다른 의원을 보는 중이면 상자는 막혀(disabled) 값만 보이고 눌러도 저장하지 않는다', async () => {
    store.load.mockResolvedValue(ON)
    const user = await ready(VIEWING)
    expect(box().checked).toBe(true)
    expect(box().disabled).toBe(true)
    await user.click(box())
    expect(box().checked).toBe(true)
    expect(store.saveEnabled).not.toHaveBeenCalled()
    expect(store.saveDefaults).not.toHaveBeenCalled()
    expect(screen.queryByText(SAVED)).toBeNull()
  })

  it('AC-9603.4: viewing={null}이면 지금과 같다 — 상자가 열려 있다', async () => {
    await ready(null)
    expect(box().disabled).toBe(false)
  })
})
