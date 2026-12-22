// @vitest-environment jsdom
import { Blob as NodeBlob } from 'node:buffer'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useBridge } from '@/components/claim/useBridge'
import { useClinicProfile } from '@/components/clinic/useClinicProfile'
import { OFF_PULL, PullContext, type PullHook } from '@/components/uispull/PullContext'
import { OFF_LINK } from '@/components/uispull/UisDoorContext'
import { defaultProfile } from '@/lib/storage/clinicProfile'
import { loadInjectionSettings } from '@/lib/storage/injectionSettings'
import { readTemplates } from '@/lib/storage/messageTemplates'
import { listStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { packBlob, unpackBlob } from '@/lib/uispull/blob'
import { localMonths, type LocalTestDays } from '@/lib/uispull/localTest'
import type { InjectionItem } from '@/types/patients'
import type { UisIndexBlob, UisPeopleBlob, UisRsvBlob } from '@/types/uisPull'
import { createUisLocal } from '@/workers/patients/uisLocal'
import type { UisLocalRequest } from '@/workers/patients/uisMessages'
import { clinicOf, fakeDoor, type FakePort } from '@/workers/uispull/testDoor'
import { PatientsEntry } from './PatientsEntry'
import type { PatientsTool } from './tools'

// 의사랑 병원의 환자 탭(spec uis-helper REQ-18115): 이 PC 덩이 → Worker → 화면까지 잇는다. 도우미 · 서버는 가짜이고 이름 · 번호 · 차트번호는 지어낸 값이다

const TODAY = '2026-12-18'
const nav = vi.hoisted(() => ({ query: '', push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: nav.push }), useSearchParams: () => new URLSearchParams(nav.query) }))
vi.mock('@/components/claim/useBridge', () => ({ useBridge: vi.fn() }))
vi.mock('@/components/clinic/useClinicProfile', () => ({ useClinicProfile: vi.fn() }))
// 서버 쪽은 병원 설정 셋(문구 · 정기 주사 · 처방 추세)뿐이다. 그 밖의 표를 건드리면 여기 적힌다
const server = vi.hoisted(() => ({ touched: [] as string[] }))
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => ({
    from(table: string) {
      server.touched.push(table)
      const row = { maybeSingle: async () => ({ data: null, error: null }), order: () => row, eq: () => row, then: undefined }
      return { select: () => row }
    },
    rpc(name: string) {
      server.touched.push(name)
      return Promise.resolve({ data: null, error: null })
    },
  }),
}))
vi.mock('@/lib/storage/messageTemplates', async (original) => ({ ...(await original<object>()), readTemplates: vi.fn() }))
vi.mock('@/lib/storage/injectionSettings', () => ({ loadInjectionSettings: vi.fn(), saveInjectionSettings: vi.fn() }))
vi.mock('@/lib/storage/statsRxGroups', () => ({ listStatsRxGroups: vi.fn() }))

const PEOPLE: UisPeopleBlob = {
  v: 1,
  rows: [
    ['000101', '홍가명', '010-0000-0101'],
    ['000202', '김가명', '010-0000-0202'],
    ['000303', '박가명', null],
  ],
}
const NAMES = ['홍가명', '김가명', '박가명', '010-0000', '000101']
const RSV: UisRsvBlob = {
  v: 1,
  at: '2026-12-18 09:10',
  span: { from: TODAY, to: '2026-12-19' },
  rows: [
    ['2026-12-19', '000202', false],
    ['2026-12-19', '000303', false],
  ],
}
const CAME: LocalTestDays = {
  '2026-06-17': [{ chart: '000101', isNew: true, rx: { IN03: 1 } }, { chart: '000202', rx: { IN03: 1 } }],
  '2026-06-24': [{ chart: '000101', rx: { IN03: 1 } }, { chart: '000202', rx: { IN03: 1 } }],
  '2026-07-01': [{ chart: '000101', rx: { IN03: 1 } }],
  '2026-11-05': [{ chart: '000101', rx: { PT01: 1 } }],
  '2026-12-15': [{ chart: '000202' }],
}
const KNEE: InjectionItem = { id: 'knee', enabled: true, label: '연골주사', codes: [{ code: 'IN03', name: '' }], words: [], times: 3, gapDays: 7, months: 6 }

const made: FakeWorker[] = []
/** 전역 Worker 자리: 메시지를 진짜 처리기(createUisLocal)로 넘긴다 */
class FakeWorker {
  terminate = vi.fn()
  private listeners = new Map<string, Set<(event: Event) => void>>()
  private local = createUisLocal({
    post: (message) => {
      const data = structuredClone(message)
      // 진짜 Worker처럼 답은 늘 다음 차례에 온다(보낸 자리에서 바로 오지 않는다)
      setTimeout(() =>
        act(() => {
          for (const listener of [...(this.listeners.get('message') ?? [])]) listener(new MessageEvent('message', { data }))
        }),
      )
    },
  })
  constructor() {
    made.push(this)
  }
  postMessage(message: UisLocalRequest | { type: 'uis-port' }, ports: FakePort[] = []) {
    if (message.type === 'uis-port') this.local.port(ports[0]!)
    else this.local.receive(structuredClone(message))
  }
  fail() {
    for (const listener of [...(this.listeners.get('error') ?? [])]) listener(new Event('error', { cancelable: true }))
  }
  addEventListener(type: string, listener: (event: Event) => void) {
    this.listeners.set(type, (this.listeners.get(type) ?? new Set()).add(listener))
  }
  removeEventListener(type: string, listener: (event: Event) => void) {
    this.listeners.get(type)?.delete(listener)
  }
}

const store = new Map<string, string>()
let door = fakeDoor({ clinic: clinicOf(TODAY, TODAY), store })
let index: UisIndexBlob

const pullOf = (over: Partial<PullHook> = {}): PullHook => ({
  ...OFF_PULL,
  on: true,
  today: TODAY,
  hospitalId: 'h1',
  link: { ...OFF_LINK, state: 'ready' },
  index,
  epoch: 1,
  attach: (worker) => {
    ;(worker as unknown as FakeWorker).postMessage({ type: 'uis-port' }, [door.port])
    return true
  },
  ...over,
})
function show(tool: PatientsTool | null, pull: PullHook = pullOf()) {
  nav.query = tool === null ? '' : `tool=${tool}`
  // 주소에 도구가 없으면 화면 쪽(page.tsx)은 F/U 명단으로 바꿔 준다
  return render(
    <PullContext.Provider value={pull}>
      <PatientsEntry tool={tool ?? 'followup'} />
    </PullContext.Provider>,
  )
}
const clinicIs = (emr: 'bit' | 'uisarang') =>
  vi.mocked(useClinicProfile).mockReturnValue({
    state: 'ready', profile: { ...defaultProfile(), emr }, saved: true, signupName: '가짜의원', signupPhone: null, name: '가짜의원', logoDataUrl: null, reload: vi.fn(),
  } as unknown as ReturnType<typeof useClinicProfile>)
const slot = async (tool: PatientsTool) => {
  await waitFor(() => expect(document.querySelector(`[data-tool-slot="${tool}"]:not([hidden])`)).toBeTruthy())
  return document.querySelector<HTMLElement>(`[data-tool-slot="${tool}"]:not([hidden])`)!
}
const toolLinks = () => within(screen.getByRole('navigation', { name: '환자 도구' })).getAllByRole('link')

beforeEach(async () => {
  // jsdom의 Blob에는 stream()이 없다
  vi.stubGlobal('Blob', NodeBlob)
  vi.stubGlobal('Worker', FakeWorker)
  made.length = 0
  server.touched.length = 0
  store.clear()
  const months = localMonths({ from: '2026-05-01', to: '2026-12-17', today: TODAY, came: CAME, rsv: { '2026-12-14': [['000202', false]], '2026-12-16': [] } })
  index = { v: 1, at: '2026-12-18 09:10', months: Object.fromEntries(months.map((m) => [m.month, { done: m.done, worked: [] }])) }
  for (const month of months) store.set(`m-${month.month}`, await packBlob(month))
  store.set('index', await packBlob(index))
  store.set('people', await packBlob(PEOPLE))
  store.set('rsv', await packBlob(RSV))
  door = fakeDoor({ clinic: clinicOf(TODAY, TODAY), store })
  vi.mocked(useBridge).mockReset()
  clinicIs('uisarang')
  vi.mocked(readTemplates).mockReset().mockResolvedValue([])
  vi.mocked(loadInjectionSettings).mockReset().mockResolvedValue([KNEE])
  vi.mocked(listStatsRxGroups).mockReset().mockResolvedValue([])
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('AC-18115.1 이 PC에 자료가 있는 의사랑 병원의 환자 탭', () => {
  it('AC-18115.1: 도구를 고르지 않고 열면 장기 미방문 명단이 이 PC 자료로 뜬다(비트 통로를 열지 않는다)', async () => {
    show(null)
    const lapsed = await slot('lapsed')
    expect((await within(lapsed).findAllByText('홍가명')).length).toBeGreaterThan(0)
    expect(within(lapsed).getAllByText('010-0000-0101').length).toBeGreaterThan(0)
    expect(toolLinks().find((link) => link.getAttribute('aria-current') === 'page')?.textContent).toBe('장기 미방문 명단')
    expect(useBridge).not.toHaveBeenCalled()
    expect(lapsed.textContent).not.toContain('비트')
    expect(lapsed.textContent).toContain('2026년 5월 1일')
  })

  it('AC-18115.1: 주소에서 F/U 명단 · 예정 인원을 고르면 빈 명단이 아니라 까닭 글이 보인다', async () => {
    for (const tool of ['followup', 'plan'] as const) {
      show(tool)
      const box = await screen.findByRole('region', { name: tool === 'plan' ? /예정 인원/ : /F\/U 명단/ })
      expect(box.textContent).toContain('다시 올 날')
      expect(box.textContent).not.toMatch(/\d명/)
      cleanup()
    }
  })

  it('AC-18115.1: 자료를 한 번도 안 불러왔으면 대시보드 [자료 불러오기]로 안내한다', async () => {
    show('lapsed', pullOf({ epoch: 0, index: { v: 1, at: '', months: {} } }))
    expect(await screen.findByRole('link', { name: /자료 불러오기/ })).toHaveProperty('href', expect.stringContaining('/dashboard'))
    expect(document.querySelector('[data-tool-slot="lapsed"]')).toBeNull()
  })

  it('AC-18115.1: 저장해 둔 자료를 못 풀면 그 번호를 보인다(빈 명단이 아니다)', async () => {
    store.set('m-2026-08', '깨진 글')
    show('lapsed')
    expect(await screen.findByText(/E-UIS-STORE/)).toBeTruthy()
  })
})

describe('AC-18115.1 끊김 · 멈춤', () => {
  it('AC-18115.1: 명단을 한 번 읽은 뒤에는 도우미가 잠깐 끊겨도 명단이 남는다', async () => {
    const { rerender } = show('lapsed')
    const lapsed = await slot('lapsed')
    await within(lapsed).findAllByText('홍가명')
    rerender(
      <PullContext.Provider value={pullOf({ link: { ...OFF_LINK, state: 'disconnected' }, attach: () => false })}>
        <PatientsEntry tool="lapsed" />
      </PullContext.Provider>,
    )
    expect(within(await slot('lapsed')).getAllByText('홍가명').length).toBeGreaterThan(0)
    expect(made).toHaveLength(1)
  })

  it('AC-18115.1: 읽던 Worker가 멈추면 번호를 보이고 [다시 불러오기]가 새 Worker로 다시 읽는다', async () => {
    show('lapsed')
    await slot('lapsed')
    act(() => made[0]!.fail())
    expect(screen.getByText(/E-ANALYZE-FAILED/)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: '다시 불러오기' }))
    expect((await within(await slot('lapsed')).findAllByText('홍가명')).length).toBeGreaterThan(0)
    expect(made).toHaveLength(2)
    expect(made[0]!.terminate).toHaveBeenCalled()
    expect(screen.queryByText(/E-ANALYZE-FAILED/)).toBeNull()
  })
})

describe('AC-18115.2 예약 문자 명단', () => {
  it("AC-18115.2: 목록은 '시간 모름'이고 받지 않은 날은 0명이 아니라 모름이다", async () => {
    show('reservations')
    const tool = await slot('reservations')
    expect((await within(tool).findAllByText('김가명')).length).toBeGreaterThan(0)
    expect(within(tool).getAllByText('시간 모름').length).toBeGreaterThan(0)
    expect(tool.querySelector('table')!.textContent).not.toMatch(/오전|오후/)
    expect(within(tool).getByRole('button', { name: '내일 · 2명' })).toBeTruthy()
    expect(within(tool).getByRole('button', { name: '모레 · 모름' })).toBeTruthy()
    expect(tool.textContent).not.toContain('비트')
    expect(tool.textContent).not.toContain('예약 취소')
    await userEvent.click(within(tool).getByRole('button', { name: '모레 · 모름' }))
    expect((await within(tool).findAllByText(/아직 안 불러온 날/)).length).toBeGreaterThan(0)
  })

  it('AC-18115.2: 복사하는 명단의 넷째 칸은 날짜뿐이다', async () => {
    const written: string[] = []
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(async (text) => void written.push(text))
    show('reservations')
    const tool = await slot('reservations')
    await within(tool).findAllByText('김가명')
    const copy = within(tool).getAllByRole('button', { name: '명단 복사' })[0]!
    await waitFor(() => expect(copy).toHaveProperty('disabled', false))
    await user.click(copy)
    await waitFor(() => expect(written).toHaveLength(1))
    expect(written[0]!.split('\n').at(-1)).toBe('김가명\t010-0000-0202\t김가명\t12월 19일')
  })
})

describe('AC-18115.3 정기 주사 문자 명단', () => {
  it('AC-18115.3: 다 맞은 분과 맞은 날이 보이고, 자료가 언제부터인지 · 아직 다 안 맞은 분이 몇 명인지 알린다', async () => {
    show('recall')
    const tool = await slot('recall')
    expect((await within(tool).findAllByText('홍가명')).length).toBeGreaterThan(0)
    expect(tool.textContent).toContain('3번 중 3번째 · 6월 17일 · 6월 24일 · 7월 1일')
    expect(tool.textContent).toContain('2026년 5월 1일')
    expect(tool.textContent).toContain('2번째 1명')
    expect(tool.textContent).not.toContain('김가명')
    expect(tool.textContent).not.toContain('비트')
  })
})

describe('AC-18115.3 정기 주사 정하기', () => {
  it('AC-18115.3: 의사랑 처방코드를 적어 그대로 넣는다. 비트에 묻는 글 · 차트에 적는 이름은 없다', async () => {
    show('recall')
    const tool = await slot('recall')
    await userEvent.click(within(tool).getByRole('button', { name: '정기 주사 정하기' }))
    const panel = await within(tool).findByRole('region', { name: '정기 주사 정하기' })
    expect(panel.textContent).toContain('의사랑 처방코드')
    expect(panel.textContent).not.toMatch(/비트|차트에/)
    await userEvent.click(within(panel).getByRole('button', { name: '코드 넣기' }))
    await userEvent.type(within(panel).getByRole('textbox', { name: '의사랑 처방코드' }), 'in09')
    await userEvent.click(within(panel).getByRole('button', { name: '그대로 넣기' }))
    expect(within(panel).getByText('IN09')).toBeTruthy()
    expect(panel.textContent).not.toMatch(/비트|차트에/)
  })
})

describe('AC-18115.4 보냄 표시와 카톡', () => {
  it('AC-18115.4: 연락함은 도우미의 marks 덩이에만 저장된다. 서버 · 브라우저 저장소에는 아무것도 안 남는다', async () => {
    const kept = vi.spyOn(Storage.prototype, 'setItem')
    show('lapsed')
    const tool = await slot('lapsed')
    const box = (await within(tool).findAllByRole('checkbox', { name: '홍가명 연락함' }))[0]!
    await userEvent.click(box)
    await waitFor(() => expect(door.saves).toEqual(['marks']))
    expect(await unpackBlob(store.get('marks')!)).toEqual({ v: 1, marks: { 'l|000101|20261105': TODAY } })
    await waitFor(() => expect(within(tool).getAllByRole('checkbox', { name: '홍가명 연락함' })[0]).toHaveProperty('checked', true))
    expect(kept).not.toHaveBeenCalled()
    const sent = JSON.stringify([server.touched, vi.mocked(listStatsRxGroups).mock.calls, vi.mocked(loadInjectionSettings).mock.calls.length, vi.mocked(readTemplates).mock.calls.length])
    for (const word of NAMES) expect(sent).not.toContain(word)
    kept.mockRestore()
  })

  it('AC-18115.4: 정기 주사 [완료]도 marks에만 저장되고, 카톡 단추 · 카톡알림 도구는 어디에도 없다', async () => {
    show('recall')
    const tool = await slot('recall')
    await userEvent.click(await within(tool).findByRole('checkbox', { name: '홍가명 고르기' }))
    await userEvent.click(within(tool).getByRole('button', { name: '완료' }))
    expect(await within(tool).findByText('1명을 보냄으로 표시했어요')).toBeTruthy()
    expect(door.saves).toEqual(['marks'])
    expect(document.body.textContent).not.toContain('카톡')
    expect(toolLinks().map((link) => link.textContent)).not.toContain('구글 예약 명단')
    expect(server.touched).toEqual([])
  })
})

describe('AC-18115.6 의사랑 PC가 아닌 곳', () => {
  it("AC-18115.6: '의사랑 PC에서만 보여요' 안내만 있고 Worker · 비트 통로 · 서버 명단 읽기가 없다", async () => {
    for (const pull of [pullOf({ on: false, epoch: 0, index: null, link: OFF_LINK }), pullOf({ epoch: 0, index: null, link: { ...OFF_LINK, state: 'no-helper' } })]) {
      show(null, pull)
      expect((await screen.findByText(/의사랑 PC에서만 보여요/)).textContent).toBeTruthy()
      expect(made).toHaveLength(0)
      expect(useBridge).not.toHaveBeenCalled()
      expect(server.touched).toEqual([])
      expect(listStatsRxGroups).not.toHaveBeenCalled()
      cleanup()
    }
  })

  it('AC-18115.6: 비트 병원은 지금 그대로 비트 통로를 연다', async () => {
    clinicIs('bit')
    vi.mocked(useBridge).mockReturnValue({ state: 'connecting', hello: null, helloError: null, helperUpdateAvailable: false, call: vi.fn(), stream: vi.fn(), onProgress: vi.fn(), retry: vi.fn() } as unknown as ReturnType<typeof useBridge>)
    show(null, OFF_PULL)
    await waitFor(() => expect(useBridge).toHaveBeenCalled())
    expect(screen.getByText('비트 PC 연결을 확인하는 중이에요')).toBeTruthy()
    expect(screen.queryByText(/의사랑/)).toBeNull()
  })
})
