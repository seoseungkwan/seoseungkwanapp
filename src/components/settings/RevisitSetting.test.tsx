// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RevisitSyncProps, RevisitTagsContext } from '@/components/revisit/settings/RevisitSync'
import { RevisitTags } from '@/components/revisit/settings/tags/RevisitTags'
import { ViewingProvider, type Viewing } from '@/components/shell/viewing'
import { ds } from '@/components/ui/classes'
import { PatientsStorageError } from '@/lib/storage/messageTemplates'
import type { RevisitCounts, RevisitPlan, RevisitRun, RevisitTagRule } from '@/types/revisit'
import { RevisitSetting } from './RevisitSetting'

// 설정 탭 '리비짓' 칸 (specs/patients-excel REQ-9603 AC-9603.3·AC-9603.4 + specs/revisit-sync REQ-9701 AC-9701.1~9701.3 · AC-9702.3,
// revisit-sync design.md 3-8 · 9절, 시안 docs/mockups/revisit-sync ?s=off · ?s=on · ?s=tags).
// 제목 '리비짓' · 설명 끝 문장(revisit-sync가 patients-excel AC-9603.3 글을 바꿈), 꺼짐이면 흐린 상자 다섯 줄, 켜짐이면 '리비짓 넣기'(RevisitSync + 꼬리표 RevisitTags).
// 읽기·저장은 revisitSettings.ts를 가짜로 바꾼다(실제 Supabase에 붙지 않는다). 줄이 없을 때 꺼짐을 주는 것은 그 모듈의 일이라(AC-9603.7) 여기서는 받은 값을 그대로 쓴다.
// '리비짓 넣기'(TASK-15 RevisitSync)는 보통 흉내(받은 props만 적음)이고, parts.real이면 진짜 부품 + 가짜 저장 층 · 통로 · 넣기 차례다(실제 확장 · 도우미 · 리비짓에 붙지 않음)

const store = vi.hoisted(() => ({ load: vi.fn(), saveEnabled: vi.fn(), saveDefaults: vi.fn() }))
vi.mock('@/lib/storage/revisitSettings', () => ({
  loadRevisitSettings: store.load,
  saveRevisitEnabled: store.saveEnabled,
  saveRevisitDefaults: store.saveDefaults,
}))
const client = vi.hoisted(() => ({ client: 'browser' }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => client }))

// '리비짓 넣기' 흉내: 받은 props를 적고 빈 상자만 그린다. real이면 진짜 RevisitSync
const parts = vi.hoisted(() => ({ real: false, seen: [] as unknown[] }))
vi.mock('@/components/revisit/settings/RevisitSync', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/revisit/settings/RevisitSync')>()
  const { createElement } = await import('react')
  function RevisitSync(props: RevisitSyncProps) {
    parts.seen.push(props)
    return parts.real ? createElement(actual.RevisitSync, props) : createElement('div', { 'data-testid': 'fake-revisit-sync' })
  }
  return { ...actual, RevisitSync }
})
// 진짜 '리비짓 넣기'의 아래 층(저장 층 · 처방 묶음 · 통로 · 넣기 차례 · 미리 세기)은 가짜다
const sync = vi.hoisted(() => ({
  loadRevisitPlan: vi.fn(),
  listRevisitRuns: vi.fn(),
  saveRevisitSchedule: vi.fn(),
  linkRevisit: vi.fn(),
  noteRevisitTest: vi.fn(),
  claimRevisitRun: vi.fn(),
  reportRevisitRun: vi.fn(),
  addRevisitTag: vi.fn(),
  updateRevisitTag: vi.fn(),
  deleteRevisitTag: vi.fn(),
}))
vi.mock('@/lib/storage/revisitSync', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage/revisitSync')>()), ...sync }))
const rx = vi.hoisted(() => ({ listStatsRxGroups: vi.fn() }))
vi.mock('@/lib/storage/statsRxGroups', () => rx)
const lanes = vi.hoisted(() => ({ takeScreenTurn: vi.fn(), openScreenBridge: vi.fn(), openRunLane: vi.fn() }))
vi.mock('@/components/revisit/settings/push/lane', () => lanes)
const runner = vi.hoisted(() => ({ runRevisit: vi.fn() }))
vi.mock('@/components/revisit/run/runRevisit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/revisit/run/runRevisit')>()),
  runRevisit: runner.runRevisit,
}))
const pre = vi.hoisted(() => ({ openRevisitPreview: vi.fn() }))
vi.mock('@/components/revisit/run/preview', () => pre)

const TITLE = '리비짓'
const LABEL = '리비짓 사용'
const DESCRIPTION = '켜면 환자 탭 F/U 명단 · 정기 주사 문자 명단에 [리비짓 캘린더용 엑셀]이 생겨요. 이 병원 모든 PC가 같이 써요. 켜면 아래 ‘리비짓 넣기’도 열려요.'
const OFF_LINES = [
  '켜면 아래에 ‘리비짓 넣기’도 생겨요',
  '1. 처음 한 번 — 지난 1년 동안 온 분을 리비짓 환자 목록에 넣어요(500명씩 나눠서, 20분쯤).',
  '2. 날마다 — 그날 온 분과 꼬리표가 바뀐 분만 넣어요. 비트 PC에서 웹앱이 열려 있으면 저절로 해요.',
  '3. 꼬리표 — F/U · 정기주사 · 장기미방문 꼬리표를 붙여요. 리비짓에서 꼬리표로 카톡 보낼 분을 고를 수 있어요.',
  '준비물 — 리비짓 원장 계정에서 만든 열쇠(Client ID · Client Secret)와, 그 열쇠에 이 의원 인터넷 주소(IP)를 등록하는 일.',
]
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
/** 꺼짐 흐린 상자(굵은 첫 줄을 품은 상자). 없으면 null */
const offBox = () => screen.queryByText(OFF_LINES[0])?.closest('div') ?? null
const fakeSync = () => screen.queryByTestId('fake-revisit-sync')
const lastSyncProps = () => parts.seen.at(-1) as RevisitSyncProps

// 진짜 '리비짓 넣기'에 줄 지어낸 값(꼬리표 처음 셋 · 처방 묶음 · 기록 · 이 PC 도우미)
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const FU: RevisitTagRule = { id: uuid(1), name: 'F/U', enabled: true, sort: 0, kind: 'fu', params: { split: 'all', days: 30, cond: false } }
const RECALL: RevisitTagRule = { id: uuid(2), name: '정기주사', enabled: true, sort: 1, kind: 'recall', params: { rule: 'all', days: 30, past: false } }
const LAPSED: RevisitTagRule = { id: uuid(3), name: '장기미방문', enabled: true, sort: 2, kind: 'lapsed', params: { months: 6 } }
const TAGS = [FU, RECALL, LAPSED]
const GROUPS = [{ id: 'grp-dosu', name: '도수치료', codes: ['MM101'] }]
const PC = 'a1b2c3d4e5f60718'
const ZERO: RevisitCounts = { picked: 0, created: 0, updated: 0, same: 0, noPhone: 0, rejected: 0, duplicate: 0, tagOnly: 0 }
const PLAN: RevisitPlan = {
  enabled: true,
  autoOn: true,
  firstOpenOn: true,
  eveningOn: true,
  eveningAt: '19:30',
  pcTag: PC,
  revisitHospital: 123,
  testedAt: '2026-12-01T08:46:00+09:00',
  stopError: null,
  stopAt: null,
  throughDay: '2026-11-30',
  firstFrom: '2025-11-29',
  firstTo: '2026-11-28',
  firstState: 'done',
  firstPausedOn: null,
  firstFinishedAt: '2026-11-28T13:10:00+09:00',
  today: '2026-12-01',
  tags: TAGS,
}
const RUN: RevisitRun = {
  id: uuid(100),
  kind: 'open',
  from: '2026-11-30',
  to: '2026-11-30',
  startedAt: '2026-12-01T08:46:00+09:00',
  beatAt: '2026-12-01T08:47:00+09:00',
  finishedAt: '2026-12-01T08:47:00+09:00',
  stopped: false,
  error: null,
  planned: 64,
  plannedVisit: 43,
  plannedTagOnly: 21,
  batchesTotal: 1,
  batchesDone: 1,
  counts: { ...ZERO, picked: 64, created: 9, updated: 52, noPhone: 2, rejected: 1, tagOnly: 21 },
  tagCounts: { [FU.id]: 42 },
}
const READY_HELLO = { state: 'ready', helperVersion: '0.16.0', extensionVersion: '0.6.0', helperUpdateAvailable: false }
const PC_STATUS = { v: 1, hasKey: true, hospital: 123, pcTag: PC, testedAt: '2026-12-01T08:46:00+09:00' }
let bridge: Record<'hello' | 'call' | 'stream' | 'close', ReturnType<typeof vi.fn>>

/** 진짜 '리비짓 넣기'로 켜진 칸을 그리고, 계획을 읽고(보지 않는 중이면 이 PC도 물을) 때까지 기다린다 */
async function realOn(viewing: Viewing | null = null) {
  parts.real = true
  store.load.mockResolvedValue(ON)
  const user = userEvent.setup()
  show(viewing)
  await screen.findByRole('group', { name: '리비짓 넣기 안 메뉴' })
  await waitFor(() => expect(sync.listRevisitRuns).toHaveBeenCalled())
  await waitFor(() => expect(screen.queryByTestId('revisit-loading')).toBeNull())
  if (viewing === null) await waitFor(() => expect(bridge.close).toHaveBeenCalled())
  return user
}
/** 꼬리표 표의 줄마다 [이름, 마지막 넣기 때 붙은 분] */
function tagRows() {
  const table = within(section()).getByRole('table', { name: '꼬리표' })
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) => {
      const cells = within(row).getAllByRole('cell')
      return [cells[1]!.textContent, cells[3]!.textContent]
    })
}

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
  parts.real = false
  parts.seen.length = 0
  for (const fn of [...Object.values(sync), rx.listStatsRxGroups, ...Object.values(lanes), runner.runRevisit, pre.openRevisitPreview]) fn.mockReset()
  sync.loadRevisitPlan.mockResolvedValue(PLAN)
  sync.listRevisitRuns.mockResolvedValue([RUN])
  for (const write of [sync.saveRevisitSchedule, sync.linkRevisit, sync.noteRevisitTest, sync.reportRevisitRun, sync.addRevisitTag, sync.updateRevisitTag, sync.deleteRevisitTag]) {
    write.mockResolvedValue(undefined)
  }
  rx.listStatsRxGroups.mockResolvedValue([{ id: 'grp-dosu', name: '도수치료', codes: ['MM101'], out: [], cond: null, sortOrder: 0 }])
  bridge = {
    hello: vi.fn(async () => READY_HELLO),
    call: vi.fn(async (cmd: string) => (cmd === 'revisit.status' ? PC_STATUS : undefined)),
    stream: vi.fn(),
    close: vi.fn(),
  }
  lanes.takeScreenTurn.mockImplementation(() => ({ ready: Promise.resolve(), release: vi.fn() }))
  lanes.openScreenBridge.mockImplementation(() => bridge)
  lanes.openRunLane.mockImplementation(() => ({ bridge, worker: {}, yielding: () => false }))
  runner.runRevisit.mockResolvedValue({ state: 'done', run: 'r', error: null, stopped: false, counts: ZERO })
  pre.openRevisitPreview.mockReturnValue({ count: vi.fn(async () => 7), close: vi.fn() })
})
afterEach(cleanup)

describe('AC-9603.3 · AC-9701.1 설정 탭 리비짓 칸', () => {
  it("AC-9603.3·AC-9701.1: 칸(화면 읽기 이름 '리비짓')에 h2 '리비짓' · 체크 상자 '리비짓 사용' · 설명 글이 시안 차례로 있다", async () => {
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

describe('AC-9701.1 · AC-9701.2 꺼짐이면 흐린 상자', () => {
  it("AC-9701.1: 제목은 '리비짓'이고 설명 끝에 ' 켜면 아래 ‘리비짓 넣기’도 열려요.'가 붙는다(옛 제목 '리비짓 캘린더' 없음)", async () => {
    await ready()
    const heading = within(section()).getByRole('heading', { level: 2 })
    expect(heading.textContent).toBe('리비짓')
    expect(within(section()).getByText(DESCRIPTION).tagName).toBe('P')
    expect(screen.queryByRole('heading', { name: '리비짓 캘린더' })).toBeNull()
  })

  it('AC-9701.2: 꺼짐(줄 없음)이면 설명 아래 흐린 상자에 시안 글 다섯 줄이 차례로 있고(첫 줄 굵게) 리비짓 넣기는 없다', async () => {
    await ready()
    const shade = offBox()
    expect(shade).not.toBeNull()
    expect(section().contains(shade)).toBe(true)
    expect([...shade!.querySelectorAll('p')].map((p) => p.textContent)).toEqual(OFF_LINES)
    expect(within(shade!).getByText(OFF_LINES[0]).tagName).toMatch(/^(B|STRONG)$/)
    expect(shade!.className).toContain('bg-canvas')
    expect(isBefore(within(section()).getByText(DESCRIPTION), shade!)).toBe(true)
    expect(fakeSync()).toBeNull()
    expect(parts.seen).toEqual([])
    expect(screen.queryByRole('heading', { name: '리비짓 넣기' })).toBeNull()
  })

  it('AC-9701.2: 읽는 동안 · 읽기 실패면 흐린 상자도 리비짓 넣기도 없다(꺼짐으로 잘못 보이지 않게)', async () => {
    store.load.mockReturnValue(new Promise(() => {}))
    show()
    expect(offBox()).toBeNull()
    expect(fakeSync()).toBeNull()
    cleanup()
    store.load.mockRejectedValue(new PatientsStorageError('E-PATIENTS-SETTINGS-READ'))
    show()
    await screen.findByRole('alert')
    expect(offBox()).toBeNull()
    expect(fakeSync()).toBeNull()
  })

  it('AC-9701.2·AC-8011.3: 보는 중이어도 꺼진 의원이면 같은 흐린 상자다(글뿐, 누를 것 없음)', async () => {
    await ready(VIEWING)
    const shade = offBox()
    expect([...shade!.querySelectorAll('p')].map((p) => p.textContent)).toEqual(OFF_LINES)
    expect(within(shade!).queryAllByRole('button')).toEqual([])
  })
})

describe('AC-9701.3 켜짐이면 리비짓 넣기', () => {
  it('AC-9701.3: 켜진 의원이면 흐린 상자 대신 설명 아래에 리비짓 넣기가 하나 있다', async () => {
    store.load.mockResolvedValue(ON)
    await ready()
    expect(offBox()).toBeNull()
    const inner = fakeSync()
    expect(inner).not.toBeNull()
    expect(section().contains(inner)).toBe(true)
    expect(isBefore(within(section()).getByText(DESCRIPTION), inner!)).toBe(true)
    expect(screen.getAllByTestId('fake-revisit-sync')).toHaveLength(1)
  })

  it('AC-9701.3 · AC-9702.3: 리비짓 넣기의 꼬리표 자리는 RevisitTags이고 받은 값(편집기 닫힘 onEditorClose 포함)을 그대로 넘긴다 — 붙은 분 수가 아직 없으면(null) 빈 표(줄마다 —)', async () => {
    store.load.mockResolvedValue(ON)
    await ready()
    const { tags } = lastSyncProps()
    expect(typeof tags).toBe('function')
    const make = tags as (ctx: RevisitTagsContext) => ReactNode
    const ctx: RevisitTagsContext = {
      rules: TAGS,
      groups: GROUPS,
      counts: null,
      readOnly: true,
      onSaved: vi.fn(),
      countFor: vi.fn(async () => null),
      onEditorClose: vi.fn(),
    }
    const none = make(ctx) as ReactElement<Record<string, unknown>>
    expect(none.type).toBe(RevisitTags)
    expect(none.props).toEqual({ ...ctx, counts: {} })
    expect(none.props.onEditorClose).toBe(ctx.onEditorClose)
    const some = { ...ctx, counts: { [FU.id]: 42 }, readOnly: false }
    expect((make(some) as ReactElement<Record<string, unknown>>).props).toEqual(some)
  })

  it('AC-9701.2·AC-9701.3: 상자를 켜면 바로 흐린 상자 대신 리비짓 넣기, 끄면 다시 흐린 상자다', async () => {
    const user = await ready()
    expect(offBox()).not.toBeNull()
    await user.click(box())
    expect(fakeSync()).not.toBeNull()
    expect(offBox()).toBeNull()
    expect(await screen.findByText(SAVED)).toBeTruthy()
    await user.click(box())
    await waitFor(() => expect(store.saveEnabled).toHaveBeenCalledTimes(2))
    expect(fakeSync()).toBeNull()
    expect(offBox()).not.toBeNull()
  })

  it('AC-9701.2·AC-9603.4: 켜기 저장이 실패해 꺼짐으로 되돌아가면 리비짓 넣기도 사라지고 흐린 상자다', async () => {
    store.saveEnabled.mockRejectedValueOnce(new PatientsStorageError('E-PATIENTS-SETTINGS-SAVE'))
    const user = await ready()
    await user.click(box())
    await screen.findByRole('alert')
    expect(box().checked).toBe(false)
    expect(fakeSync()).toBeNull()
    expect(offBox()).not.toBeNull()
  })
})

describe('AC-9701.3 · AC-9702.3 진짜 리비짓 넣기 · 꼬리표 잇기', () => {
  it('AC-9702.3·AC-9701.3: [꼬리표 3]을 누르면 넣기 대신 꼬리표 표 — 꼬리표 셋과 마지막 넣기 때 붙은 분(없는 것은 —)', async () => {
    const user = await realOn()
    expect(offBox()).toBeNull()
    expect(within(section()).getByRole('heading', { name: '리비짓 넣기' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '꼬리표 3' }))
    expect(tagRows()).toEqual([
      ['F/U', '42명'],
      ['정기주사', '—'],
      ['장기미방문', '—'],
    ])
    expect(screen.queryByRole('button', { name: '지금 넣기' })).toBeNull()
    expect(screen.getByRole('switch', { name: 'F/U 켜기' }).getAttribute('aria-disabled')).toBeNull()
    expect(screen.getByRole('button', { name: '꼬리표 더하기' }).getAttribute('aria-disabled')).toBeNull()
  })

  it('AC-9702.3: 끝난 넣기가 없으면(붙은 분 수 없음) 꼬리표 표의 붙은 분은 모두 —다', async () => {
    sync.listRevisitRuns.mockResolvedValue([])
    const user = await realOn()
    await user.click(screen.getByRole('button', { name: '꼬리표 3' }))
    expect(tagRows()).toEqual([
      ['F/U', '—'],
      ['정기주사', '—'],
      ['장기미방문', '—'],
    ])
  })

  it('AC-9702.3: 꼬리표 편집기를 열면 미리 세기 통로를 열고, [취소]로 닫으면 그 통로를 닫는다(저녁 저절로 넣기 · 다른 탭이 바빠지지 않게)', async () => {
    const preview = { count: vi.fn(async () => 7), close: vi.fn() }
    pre.openRevisitPreview.mockReturnValue(preview)
    const user = await realOn()
    await user.click(screen.getByRole('button', { name: '꼬리표 3' }))
    await user.click(screen.getAllByRole('button', { name: '고치기' })[0]!)
    await waitFor(() => expect(preview.count).toHaveBeenCalled())
    expect(preview.close).not.toHaveBeenCalled()
    await user.click(within(screen.getByRole('group', { name: '‘F/U’ 고치기' })).getByRole('button', { name: '취소' }))
    expect(preview.close).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: '꼬리표 3' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('AC-9701.3·AC-8011.3: 보는 중이면 체크 상자는 막히고, 리비짓 넣기 · 꼬리표의 단추 · 스위치 · 입력 칸이 모두 aria-disabled — 저장 · 도우미 부르기 없음', async () => {
    const user = await realOn(VIEWING)
    expect(box().disabled).toBe(true)
    expect(lanes.takeScreenTurn).not.toHaveBeenCalled()
    const menu = screen.getByRole('group', { name: '리비짓 넣기 안 메뉴' })
    const inner = () => [...section().querySelectorAll('button, input')].filter((el) => el !== box() && !menu.contains(el) && !el.closest('summary'))
    expect(inner().length).toBeGreaterThan(5)
    for (const el of inner()) expect(el.getAttribute('aria-disabled'), el.outerHTML.slice(0, 80)).toBe('true')
    await user.click(screen.getByRole('button', { name: '지금 넣기' }))
    await user.click(screen.getByRole('button', { name: '꼬리표 3' }))
    expect(tagRows().map(([name]) => name)).toEqual(['F/U', '정기주사', '장기미방문'])
    expect(inner().length).toBeGreaterThan(5)
    for (const el of inner()) expect(el.getAttribute('aria-disabled'), el.outerHTML.slice(0, 80)).toBe('true')
    await user.click(screen.getByRole('switch', { name: 'F/U 켜기' }))
    await user.click(screen.getAllByRole('button', { name: '고치기' })[0]!)
    await user.click(screen.getByRole('button', { name: '꼬리표 더하기' }))
    expect(screen.queryByRole('textbox')).toBeNull()
    for (const write of [sync.saveRevisitSchedule, sync.linkRevisit, sync.noteRevisitTest, sync.claimRevisitRun, sync.reportRevisitRun, sync.addRevisitTag, sync.updateRevisitTag, sync.deleteRevisitTag]) {
      expect(write).not.toHaveBeenCalled()
    }
    expect(runner.runRevisit).not.toHaveBeenCalled()
    expect(pre.openRevisitPreview).not.toHaveBeenCalled()
    expect(lanes.openScreenBridge).not.toHaveBeenCalled()
    expect(store.saveEnabled).not.toHaveBeenCalled()
  })
})
