// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { useBridge } from '@/components/claim/useBridge'
import { DemoContext } from '@/components/demo/useDemo'
import { useKakao } from '@/components/kakao/useKakao'
import type { MenuPath } from '@/components/shell/menu'
import { HiddenTabsProvider } from '@/components/shell/role'
import { ViewingProvider } from '@/components/shell/viewing'
import { BUSY_RETRY_MS } from '@/lib/bridge/busyRetry'
import { PROTOCOL } from '@/lib/bridge/protocol'
import { LATEST_HELPER, LIST_HELPER, MIN_EXTENSION } from '@/lib/bridge/versions'
import { errorInfo } from '@/lib/errors'
import { DEFAULT_TEMPLATES } from '@/lib/kakao/template'
import { readContactCount } from '@/lib/storage/contactCounts'
import type { BridgeState } from '@/types/bridge'
import { PatientsEntry } from './PatientsEntry'
import type { PatientsTool } from './tools'

// 환자 탭 입구(AC-610.2·610.3·610.4·613.5, 목업 toolBody). 연결 상태로 도구 자리를 고른다(ClaimEntry와 같은 갈래). 가짜 통로·가짜 Worker·가짜 Supabase
vi.mock('@/components/claim/useBridge', () => ({ useBridge: vi.fn() }))
// 리비짓 설정 한 줄(revisit_settings, spec revisit-gcal AC-9001.2)도 이 가짜가 준다. 처음은 줄 없음(리비짓 사용 꺼짐)
const sb = vi.hoisted(() => ({
  reads: 0,
  revisit: { data: null, error: null } as { data: Record<string, unknown> | null; error: unknown },
  revisitReads: 0,
  revisitGate: null as Promise<void> | null,
}))
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => ({
    from: (table: string) => ({
      select: () => ({
        order: () => ({
          order: async () => {
            sb.reads += 1
            return { data: [{ id: 'a', kind: 'injection', name: '주사 알림', body: '주사 글\n<<DATE>>', sort_order: 0 }], error: null }
          },
        }),
        maybeSingle: async () => {
          if (table !== 'revisit_settings') return { data: null, error: null }
          sb.revisitReads += 1
          if (sb.revisitGate) await sb.revisitGate
          return sb.revisit
        },
      }),
    }),
  }),
}))
const router = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('@/lib/storage/contactCounts', () => ({ readContactCount: vi.fn() }))
// 카톡알림 도구(spec kakao-alimtalk AC-11301.5)의 자료 읽기와 보낼 카톡 판은 흉내 낸다. 판은 비트 PC인지만 보인다
vi.mock('@/components/kakao/useKakao', () => ({ useKakao: vi.fn() }))
vi.mock('@/components/kakao/panes/WaitPane', () => ({ WaitPane: ({ helper }: { helper: { bit: boolean } }) => <p data-testid="kakao-wait">{helper.bit ? '비트 PC' : '비트 PC 아님'}</p> }))

const bridge = vi.mocked(useBridge)
const retry = vi.fn()
const stream = vi.fn()
const call = vi.fn()
const made: FakeWorker[] = []

/** 전역 Worker 자리의 가짜. 스크립트를 못 불러온 Worker처럼 받은 메시지에 답하지 않는다. fire로 error·messageerror를 낸다 */
class FakeWorker {
  posted: unknown[] = []
  terminate = vi.fn()
  private listeners = new Map<string, Set<(event: Event) => void>>()
  constructor() {
    made.push(this)
  }
  postMessage(message: unknown) {
    this.posted.push(message)
  }
  private of(type: string) {
    let set = this.listeners.get(type)
    if (!set) this.listeners.set(type, (set = new Set()))
    return set
  }
  addEventListener(type: string, listener: (event: Event) => void) {
    this.of(type).add(listener)
  }
  removeEventListener(type: string, listener: (event: Event) => void) {
    this.of(type).delete(listener)
  }
  listenerCount() {
    return [...this.listeners.values()].reduce((n, set) => n + set.size, 0)
  }
  fire(type: 'error' | 'messageerror') {
    const event = new Event(type, { cancelable: true })
    act(() => {
      for (const listener of [...this.of(type)]) listener(event)
    })
    return event
  }
}

function withState(state: BridgeState, helloError: string | null = null, helperVersion?: string) {
  bridge.mockReturnValue({
    state,
    hello: helperVersion ? { state, helperVersion, extensionVersion: MIN_EXTENSION, helperUpdateAvailable: false } : null,
    helloError,
    helperUpdateAvailable: false,
    call,
    stream,
    onProgress: vi.fn(),
    retry,
  } as unknown as ReturnType<typeof useBridge>)
}

const COUNTS_TITLE = '이 PC에서는 남은 건수만 볼 수 있어요'
const CONNECT_TITLE = '비트 PC 연결이 먼저예요'
const BUSY_TITLE = '비트를 다른 창에서 읽고 있어요'
const LIST_TOOLS: readonly PatientsTool[] = ['followup', 'recall']

const heading2 = (name: string) => screen.queryByRole('heading', { level: 2, name })
const slot = (container: HTMLElement, tool: PatientsTool) => container.querySelector(`[data-tool-slot="${tool}"]`)
const currentTool = () =>
  within(screen.getByRole('navigation', { name: '환자 도구' }))
    .getAllByRole('link')
    .filter((a) => a.getAttribute('aria-current') === 'page')
    .map((a) => a.textContent)

beforeEach(() => {
  made.length = 0
  sb.reads = 0
  sb.revisit = { data: null, error: null }
  sb.revisitReads = 0
  sb.revisitGate = null
  bridge.mockReset()
  retry.mockClear()
  call.mockClear()
  stream.mockReset()
  stream.mockImplementation(() => new Promise(() => {}))
  vi.mocked(readContactCount).mockReset()
  vi.mocked(readContactCount).mockResolvedValue({ followup_left: 5, injection_left: 2, updated_at: '2026-11-03T23:42:00+00:00' })
  vi.stubGlobal('Worker', FakeWorker)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('PatientsEntry: 틀', () => {
  it.each<[BridgeState, PatientsTool, string]>([
    ['no-extension', 'followup', 'F/U 명단'],
    ['ready', 'recall', '정기 주사 문자 명단'],
    ['no-helper', 'messages', '문자 문구'],
    ['busy', 'recall', '정기 주사 문자 명단'],
    ['connecting', 'followup', 'F/U 명단'],
    ['ready', 'reservations', '예약 문자 명단'],
    ['no-extension', 'lapsed', '장기 미방문 명단'],
  ])('AC-610.2·AC-2802.1·AC-2806.3: 상태 %s에서도 h1 "환자"와 도구 단추 줄(여섯 + 맨 끝 카톡알림)이 있고 고른 도구 %s에 aria-current', (state, tool, label) => {
    withState(state)
    render(<PatientsEntry tool={tool} />)
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['환자'])
    expect(currentTool()).toEqual([label])
    expect(
      within(screen.getByRole('navigation', { name: '환자 도구' }))
        .getAllByRole('link')
        .map((a) => [a.textContent, a.getAttribute('href')]),
    ).toEqual([
      ['F/U 명단', '/patients?tool=followup'],
      ['예정 인원', '/patients?tool=plan'],
      ['예약 문자 명단', '/patients?tool=reservations'],
      ['정기 주사 문자 명단', '/patients?tool=recall'],
      ['장기 미방문 명단', '/patients?tool=lapsed'],
      ['문자 문구', '/patients?tool=messages'],
      ['카톡알림', '/patients?tool=kakao'],
    ])
  })

  it('AC-17117.1: h1 "환자"는 PageHeadline(hero, 시안 B 큰 머리말 — ui-mockb AC-17208.1) 머리말이고 탭 이름과 같아 eyebrow가 없다. 도구 단추 줄은 그 아래 그대로', () => {
    withState('ready')
    render(<PatientsEntry tool="followup" />)
    const h1 = screen.getByRole('heading', { level: 1, name: '환자' })
    expect([...h1.classList]).toEqual(expect.arrayContaining(['text-headline', 'font-semibold', 'text-ink']))
    const head = h1.closest('[data-rise="0"]') as HTMLElement
    expect(head).not.toBeNull()
    expect(head.querySelector('p')).toBeNull()
    expect(head.compareDocumentPosition(screen.getByRole('navigation', { name: '환자 도구' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('AC-2802.1 휴대폰 도구 단추 줄 밀기', () => {
  const box = (left: number, width: number) => ({ left, right: left + width, top: 0, bottom: 44, width, height: 44, x: left, y: 0, toJSON: () => ({}) }) as DOMRect
  let spies: { mockRestore: () => void }[] = []

  /** 휴대폰 폭 줄(nav)이 navLeft부터 360px이고 단추는 하나에 150px. 다섯째 단추(장기 미방문)는 600~750 */
  function phoneRow(navLeft = 0) {
    const scrolled = vi.spyOn(Element.prototype, 'scrollLeft', 'set')
    spies = [
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this.tagName === 'NAV') return box(navLeft, 360)
        const row = this.parentElement?.tagName === 'NAV' ? [...this.parentElement.children] : null
        return row ? box(row.indexOf(this) * 150, 150) : box(0, 0)
      }),
      scrolled,
    ]
    return scrolled
  }
  afterEach(() => {
    for (const spy of spies) spy.mockRestore()
    spies = []
  })

  it('AC-2802.1: 고른 도구 단추가 줄 오른쪽 밖에 있으면 그 단추가 보이게(여백 16px) 줄만 민다', () => {
    withState('ready')
    const scrolled = phoneRow()
    render(<PatientsEntry tool="lapsed" />)
    expect(scrolled).toHaveBeenCalledWith(750 - 360 + 16)
  })

  it('AC-2802.1: 고른 도구 단추가 줄 왼쪽 밖에 있으면 왼쪽으로 민다', () => {
    withState('ready')
    const scrolled = phoneRow(100)
    render(<PatientsEntry tool="followup" />)
    expect(scrolled).toHaveBeenCalledWith(0 - 100 - 16)
  })

  it('AC-2802.1: 고른 도구 단추가 이미 보이면 줄을 밀지 않는다', () => {
    withState('ready')
    const scrolled = phoneRow()
    render(<PatientsEntry tool="plan" />)
    expect(scrolled).not.toHaveBeenCalled()
  })
})

describe('PatientsEntry: 비트 명단 두 도구 (AC-2802)', () => {
  const targets = () => stream.mock.calls.filter(([cmd]) => cmd === 'contact.targets')

  it.each<[PatientsTool, string, string]>([
    ['reservations', '예약 문자 명단', 'reservation'],
    ['lapsed', '장기 미방문 명단', 'lapsed'],
  ])('AC-2802.2: 연결되고 도우미가 새 버전이면 %s를 처음 열 때 그 종류만 읽는다(store.load도 한 번)', (tool, title, kind) => {
    withState('ready', null, LIST_HELPER)
    render(<PatientsEntry tool={tool} />)
    expect(heading2(title)).toBeTruthy()
    expect(targets().map(([, args]) => (args as { kind: string }).kind)).toEqual([kind])
    expect(stream.mock.calls.filter(([cmd]) => cmd === 'store.load')).toHaveLength(1)
  })

  it('AC-2802.2: 다른 도구로 들어오면 새 도구는 읽지 않는다', () => {
    withState('ready', null, LIST_HELPER)
    const { rerender } = render(<PatientsEntry tool="followup" />)
    rerender(<PatientsEntry tool="recall" />)
    rerender(<PatientsEntry tool="messages" />)
    expect(targets()).toEqual([])
  })

  it('AC-2802.5: hello의 도우미 버전이 낮으면 새 도구는 업데이트 안내이고 읽지 않는다', () => {
    withState('ready', null, '0.0.1')
    render(<PatientsEntry tool="reservations" />)
    expect(screen.getByText('도우미를 업데이트하면 보여요')).toBeTruthy()
    expect(screen.getByRole('link', { name: '비트 PC 연결' }).getAttribute('href')).toBe('/claim/setup')
    expect(targets()).toEqual([])
  })

  it.each<[PatientsTool, string]>([
    ['reservations', '예약 문자 명단'],
    ['lapsed', '장기 미방문 명단'],
  ])('AC-610.4: 연결 중이면 %s도 도구 머리와 연결 확인 중 글이다', (tool, title) => {
    withState('connecting')
    render(<PatientsEntry tool={tool} />)
    expect(heading2(title)).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe('비트 PC 연결을 확인하는 중이에요')
    expect(stream).not.toHaveBeenCalled()
  })

  it('AC-610.4: 연결이 안 됐으면 새 도구도 연결 안내다', () => {
    withState('no-helper')
    render(<PatientsEntry tool="lapsed" />)
    expect(heading2(CONNECT_TITLE)).toBeTruthy()
  })
})

describe('PatientsEntry: Worker와 통로', () => {
  it('AC-610.4: Worker를 한 번 만들어 useBridge에 넘기고, Worker 없이 통로를 먼저 열지 않는다(옛 연결이 남아 다른 창으로 보이는 것을 막는다)', () => {
    withState('connecting')
    const { rerender } = render(<PatientsEntry tool="followup" />)
    expect(made).toHaveLength(1)
    expect(bridge.mock.calls.length).toBeGreaterThan(0)
    for (const [opts] of bridge.mock.calls) expect(opts?.worker).toBe(made[0])
    rerender(<PatientsEntry tool="recall" />)
    expect(made).toHaveLength(1)
    for (const [opts] of bridge.mock.calls) expect(opts?.worker).toBe(made[0])
  })

  it('AC-610.4: 진짜 useBridge로도 확장 연결은 한 번이고 Worker에 포트를 한 번 준다', async () => {
    const { useBridge: real } = await vi.importActual<typeof import('@/components/claim/useBridge')>('@/components/claim/useBridge')
    bridge.mockImplementation(real)
    const connect = vi.fn(() => ({
      onMessage: { addListener: vi.fn() },
      onDisconnect: { addListener: vi.fn() },
      postMessage: vi.fn(),
      disconnect: vi.fn(),
    }))
    vi.stubGlobal('chrome', { runtime: { connect } })
    render(<PatientsEntry tool="followup" />)
    await act(async () => {})
    expect(connect).toHaveBeenCalledTimes(1)
    expect(made).toHaveLength(1)
    expect(made[0]!.posted).toEqual([{ type: 'bridge-port' }])
  })

  it('AC-610.4: 화면을 떠나면 Worker를 끝낸다', () => {
    withState('no-extension')
    const { unmount } = render(<PatientsEntry tool="followup" />)
    expect(made[0]!.terminate).not.toHaveBeenCalled()
    unmount()
    expect(made[0]!.terminate).toHaveBeenCalledTimes(1)
  })
})

describe('PatientsEntry: 확장 없는 곳·휴대폰 (AC-610.3)', () => {
  it.each(LIST_TOOLS)('AC-610.3: %s 도구는 명단 대신 건수만 보이고 통로를 부르지 않는다', async (tool) => {
    withState('no-extension')
    render(<PatientsEntry tool={tool} />)
    expect(await screen.findByText('5')).toBeTruthy()
    expect(heading2(COUNTS_TITLE)).toBeTruthy()
    expect(stream).not.toHaveBeenCalled()
    expect(heading2(CONNECT_TITLE)).toBeNull()
  })

  it('AC-610.3: 문자 문구 도구는 건수가 아니라 자기 자리다', () => {
    withState('no-extension')
    const { container } = render(<PatientsEntry tool="messages" />)
    expect(slot(container, 'messages')).not.toBeNull()
    expect(heading2(COUNTS_TITLE)).toBeNull()
    expect(readContactCount).not.toHaveBeenCalled()
  })
})

describe('PatientsEntry: 연결 안 됨 (AC-610.4)', () => {
  it.each<[BridgeState, string | null, string]>([
    ['no-helper', null, '이 PC에서 도우미를 찾지 못했어요. 도우미가 꺼져 있거나 아직 설치하지 않았어요. [비트 PC 연결]에서 하나씩 확인할 수 있어요.'],
    ['update-helper', null, '도우미나 크롬 확장 프로그램을 새 판으로 바꿔야 해요. [비트 PC 연결]에서 하나씩 확인할 수 있어요.'],
    ['update-extension', null, '도우미나 크롬 확장 프로그램을 새 판으로 바꿔야 해요. [비트 PC 연결]에서 하나씩 확인할 수 있어요.'],
    ['disconnected', null, '도우미와 연결이 끊겼어요. [비트 PC 연결]에서 하나씩 확인할 수 있어요.'],
    // hello가 번호로 끝나 연결 중에 멈췄으면 ClaimEntry처럼 연결 안내로(거기서 번호를 보인다)
    ['connecting', 'E-BRIDGE-BAD-REPLY', '도우미와 연결이 끊겼어요. [비트 PC 연결]에서 하나씩 확인할 수 있어요.'],
  ])('AC-610.4: 상태 %s(%s)이면 명단 대신 연결 안내와 [비트 PC 연결](/claim/setup)', (state, helloError, reason) => {
    withState(state, helloError)
    render(<PatientsEntry tool="followup" />)
    expect(heading2(CONNECT_TITLE)).toBeTruthy()
    expect(within(screen.getByRole('list')).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '명단은 비트 PC(비트가 깔린 의원 PC)에서 비트를 읽어 만들어요.',
      reason,
    ])
    expect(screen.getByRole('link', { name: '비트 PC 연결' }).getAttribute('href')).toBe('/claim/setup')
    expect(screen.getByText('연결하지 않아도 문자 문구는 고칠 수 있어요')).toBeTruthy()
    expect(screen.getByRole('link', { name: '문자 문구 열기' }).getAttribute('href')).toBe('/patients?tool=messages')
    expect(stream).not.toHaveBeenCalled()
    expect(readContactCount).not.toHaveBeenCalled()
  })

  it('AC-610.4: 정기 주사 도구도 같다', () => {
    withState('disconnected')
    render(<PatientsEntry tool="recall" />)
    expect(heading2(CONNECT_TITLE)).toBeTruthy()
  })

  it('AC-610.4: 문자 문구 도구는 연결 안내가 아니라 자기 자리다', () => {
    withState('no-helper')
    const { container } = render(<PatientsEntry tool="messages" />)
    expect(slot(container, 'messages')).not.toBeNull()
    expect(heading2(CONNECT_TITLE)).toBeNull()
  })
})

describe('PatientsEntry: 다른 창 작업 중 (AC-610.4)', () => {
  it('AC-610.4: 환자 탭 글(목업)의 안내 + [다시 확인]·[건수만 보기], 청구 화면 글이 아니다', () => {
    withState('busy')
    render(<PatientsEntry tool="followup" />)
    const card = screen.getByRole('alert')
    expect(within(card).getByRole('heading', { level: 2, name: BUSY_TITLE })).toBeTruthy()
    expect(card.textContent).toContain('비트는 한 번에 한 창에서만 읽을 수 있어요. 청구나 환자 탭이 열린 다른 창으로 가서 계속하거나, 그 창을 닫아 주세요.')
    expect(card.textContent).toContain('다른 창을 닫았다면 [다시 확인]을 누르세요.')
    expect(card.textContent).toContain('오류 번호 E-BRIDGE-BUSY')
    expect(card.textContent).not.toContain(errorInfo('E-BRIDGE-BUSY').what)
    expect(within(card).getByRole('button', { name: '다시 확인' })).toBeTruthy()
    expect(within(card).getByRole('button', { name: '건수만 보기' })).toBeTruthy()
    expect(readContactCount).not.toHaveBeenCalled()
  })

  it('AC-610.4: [다시 확인]은 통로를 다시 확인한다', async () => {
    const user = userEvent.setup()
    withState('busy')
    render(<PatientsEntry tool="followup" />)
    await user.click(screen.getByRole('button', { name: '다시 확인' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('AC-610.4: [건수만 보기]를 누르면 그 자리에서 건수가 나오고, [다시 확인]은 안내로 돌아가며 다시 확인한다', async () => {
    const user = userEvent.setup()
    withState('busy')
    render(<PatientsEntry tool="recall" />)
    await user.click(screen.getByRole('button', { name: '건수만 보기' }))
    expect(await screen.findByText('5')).toBeTruthy()
    expect(heading2(COUNTS_TITLE)).toBeTruthy()
    expect(heading2(BUSY_TITLE)).toBeNull()

    await user.click(screen.getByRole('button', { name: '다시 확인' }))
    expect(retry).toHaveBeenCalledTimes(1)
    expect(heading2(BUSY_TITLE)).toBeTruthy()
    expect(heading2(COUNTS_TITLE)).toBeNull()
  })

  it('AC-610.4: 문자 문구 도구는 안내가 아니라 자기 자리다', () => {
    withState('busy')
    const { container } = render(<PatientsEntry tool="messages" />)
    expect(slot(container, 'messages')).not.toBeNull()
    expect(heading2(BUSY_TITLE)).toBeNull()
  })
})

describe('PatientsEntry: 연결 중·연결됨', () => {
  it.each(LIST_TOOLS)('AC-610.4: 연결 중이면 %s 도구는 불러오는 중이고 건수·안내·통로 호출이 없다', (tool) => {
    withState('connecting')
    render(<PatientsEntry tool={tool} />)
    expect(screen.getByRole('status').textContent).toBe('비트 PC 연결을 확인하는 중이에요')
    expect(heading2(COUNTS_TITLE)).toBeNull()
    expect(heading2(CONNECT_TITLE)).toBeNull()
    expect(stream).not.toHaveBeenCalled()
  })

  it('AC-610.2: 연결되면 PatientsScreen이 읽기 시작한다(store.load 한 번)', () => {
    withState('ready')
    render(<PatientsEntry tool="followup" />)
    expect(stream.mock.calls).toEqual([['store.load', { contact: true }]])
    expect(screen.getByRole('status').textContent).toContain('비트에서 F/U 명단을 읽는 중이에요')
  })

  it('AC-20902.3: 연락 표시 맞추기는 비트 병원 화면에서만 켠다. 체험판 · 관리자가 다른 의원을 보는 중에는 켜지 않는다', () => {
    withState('ready')
    render(<PatientsEntry tool="followup" />)
    expect(made[0]!.posted).toEqual([{ type: 'share-on' }])
    cleanup()
    render(
      <DemoContext.Provider value={true}>
        <PatientsEntry tool="followup" />
      </DemoContext.Provider>,
    )
    render(
      <ViewingProvider viewing={{ hospitalId: 'h-2', name: '다른의원' }}>
        <PatientsEntry tool="followup" />
      </ViewingProvider>,
    )
    expect(made).toHaveLength(3)
    expect([made[1]!.posted, made[2]!.posted]).toEqual([[], []])
  })

  it('AC-604.8: 도구를 바꾸고 문자 문구로 가도 store.load는 한 번이다(화면을 새로 만들지 않는다)', () => {
    withState('ready')
    const { rerender, container } = render(<PatientsEntry tool="followup" />)
    rerender(<PatientsEntry tool="recall" />)
    rerender(<PatientsEntry tool="messages" />)
    expect(slot(container, 'messages')).not.toBeNull()
    rerender(<PatientsEntry tool="followup" />)
    expect(stream.mock.calls.filter(([cmd]) => cmd === 'store.load')).toHaveLength(1)
    expect(made).toHaveLength(1)
  })
})

describe('PatientsEntry: Worker 오류 (AC-610.6)', () => {
  const FAILED = errorInfo('E-ANALYZE-FAILED')
  const FU_LOADING = '비트에서 F/U 명단을 읽는 중이에요'
  const CONNECTING = '비트 PC 연결을 확인하는 중이에요'
  const storeLoads = () => stream.mock.calls.filter(([cmd]) => cmd === 'store.load').length
  const expectCard = () => {
    expect(screen.getByRole('alert').textContent).toContain(FAILED.what)
    expect(screen.getByRole('alert').textContent).toContain('오류 번호 E-ANALYZE-FAILED')
    expect(screen.getByRole('button', { name: '다시 불러오기' })).toBeTruthy()
    expect(screen.queryByText(FU_LOADING)).toBeNull()
  }

  it.each<[BridgeState, string]>([
    ['no-extension', COUNTS_TITLE],
    ['no-helper', CONNECT_TITLE],
    ['disconnected', CONNECT_TITLE],
    ['busy', BUSY_TITLE],
    ['connecting', ''],
  ])('AC-610.6: 통로가 %s인 동안 Worker가 error를 내도 그 화면 그대로다. ready가 되어 명단 자리를 그리면 store.load 없이 E-ANALYZE-FAILED 카드다', async (state, title) => {
    withState(state)
    const { rerender } = render(<PatientsEntry tool="followup" />)
    const event = made[0]!.fire('error')
    rerender(<PatientsEntry tool="followup" />)
    if (title) expect(await screen.findByRole('heading', { level: 2, name: title })).toBeTruthy()
    else expect(screen.getByRole('status').textContent).toBe(CONNECTING)
    expect(screen.queryByText(FAILED.what)).toBeNull()

    withState('ready')
    rerender(<PatientsEntry tool="followup" />)
    expectCard()
    rerender(<PatientsEntry tool="recall" />)
    expectCard()
    expect(storeLoads()).toBe(0)
    expect(made).toHaveLength(1)
    expect(event.defaultPrevented).toBe(true)
  })

  it('AC-610.6: 통로가 열리기 전의 messageerror도 같다', () => {
    withState('connecting')
    const { rerender } = render(<PatientsEntry tool="followup" />)
    made[0]!.fire('messageerror')
    withState('ready')
    rerender(<PatientsEntry tool="followup" />)
    expectCard()
    expect(storeLoads()).toBe(0)
  })

  it('AC-610.6: 읽는 중에 error → 카드. 통로가 끊겼다 다시 ready가 되어 명단 자리를 다시 그려도 store.load를 부르지 않고 카드다', () => {
    withState('ready')
    const { rerender } = render(<PatientsEntry tool="followup" />)
    expect(storeLoads()).toBe(1)
    expect(screen.getByText(FU_LOADING)).toBeTruthy()
    const event = made[0]!.fire('error')
    expectCard()
    expect(event.defaultPrevented).toBe(true)

    withState('disconnected')
    rerender(<PatientsEntry tool="followup" />)
    expect(heading2(CONNECT_TITLE)).toBeTruthy()
    withState('ready')
    rerender(<PatientsEntry tool="followup" />)
    expectCard()
    expect(storeLoads()).toBe(1)
    expect(made).toHaveLength(1)
  })

  it('AC-610.6: 카드의 [다시 불러오기]는 오류를 낸 Worker를 끝내고 새 Worker를 만들어 통로에 넘긴다. 연결 중 → ready에서 store.load부터 다시 읽고, 새 Worker도 오류면 다시 카드다', async () => {
    const user = userEvent.setup()
    withState('ready')
    const { rerender } = render(<PatientsEntry tool="followup" />)
    // 입구의 리비짓 설정 읽기(spec revisit-gcal AC-9001.2)가 끝나 다시 그려진 뒤에 누른다(누르는 사이 연결 중으로 다시 그려져 카드가 사라지지 않게)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    made[0]!.fire('error')
    expectCard()

    // 새 Worker로 다시 붙는 동안은 연결 중이다(진짜 통로는 아래 시험)
    withState('connecting')
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }))
    expect(made).toHaveLength(2)
    expect(made[0]!.terminate).toHaveBeenCalledTimes(1)
    expect(made[0]!.listenerCount()).toBe(0)
    expect(made[1]!.terminate).not.toHaveBeenCalled()
    expect(bridge.mock.calls[bridge.mock.calls.length - 1]![0]?.worker).toBe(made[1])
    // 스크립트를 못 불러온 Worker는 다시 쓰지 않는다: 옛 Worker에도 새 Worker에도 reload를 보내지 않는다
    // (연락 표시 맞추기 켜기는 명단 자리를 그릴 때 한 번 간다, spec account-share)
    expect(made[0]!.posted).toEqual([{ type: 'share-on' }])
    expect(made[1]!.posted).toEqual([])
    expect(screen.getByRole('status').textContent).toBe(CONNECTING)
    expect(storeLoads()).toBe(1)

    withState('ready')
    rerender(<PatientsEntry tool="followup" />)
    expect(storeLoads()).toBe(2)
    expect(screen.getByText(FU_LOADING)).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()

    made[1]!.fire('error')
    expectCard()
    expect(made).toHaveLength(2)
  })

  describe('진짜 useBridge로', () => {
    class FakePort {
      sent: Record<string, unknown>[] = []
      disconnected = false
      private messageFns: ((m: unknown) => void)[] = []
      private disconnectFns: (() => void)[] = []
      onMessage = { addListener: (fn: (m: unknown) => void) => void this.messageFns.push(fn) }
      onDisconnect = { addListener: (fn: () => void) => void this.disconnectFns.push(fn) }
      postMessage(m: unknown) {
        if (this.disconnected) throw new Error('Attempting to use a disconnected port object')
        this.sent.push(m as Record<string, unknown>)
      }
      disconnect() {
        this.disconnected = true
      }
      reply(m: unknown) {
        act(() => {
          for (const fn of this.messageFns) fn(m)
        })
      }
      helloOk() {
        const hello = this.sent.find((m) => m.cmd === 'hello')!
        this.reply({ v: PROTOCOL, id: hello.id, type: 'result', data: { helperVersion: LATEST_HELPER, protocol: PROTOCOL, extensionVersion: MIN_EXTENSION, extensionProtocol: PROTOCOL } })
      }
      busy() {
        act(() => {
          for (const fn of this.messageFns) fn({ v: PROTOCOL, id: '', type: 'error', code: 'E-BRIDGE-BUSY' })
          this.disconnected = true
          for (const fn of this.disconnectFns) fn()
        })
      }
      cmds() {
        return this.sent.map((m) => m.cmd)
      }
    }

    async function connectedWithDeadWorker() {
      const { useBridge: real } = await vi.importActual<typeof import('@/components/claim/useBridge')>('@/components/claim/useBridge')
      bridge.mockImplementation(real)
      const ports: FakePort[] = []
      vi.stubGlobal('chrome', {
        runtime: {
          connect: () => {
            const port = new FakePort()
            ports.push(port)
            return port
          },
        },
      })
      const user = userEvent.setup()
      render(<PatientsEntry tool="followup" />)
      await act(async () => {})
      ports[0]!.helloOk()
      expect(await screen.findByText(FU_LOADING)).toBeTruthy()
      // 글을 그린 뒤에 읽기를 시작한다. 바쁜 PC에서는 한 박자 늦는다
      await waitFor(() => expect(ports[0]!.cmds()).toEqual(['hello', 'store.load']))
      made[0]!.fire('error')
      expectCard()
      await user.click(screen.getByRole('button', { name: '다시 불러오기' }))
      await act(async () => {})
      return ports
    }

    it('AC-610.6: 새 Worker에는 통로 포트를 새로 주고 확장 연결도 새로 연다(옛 연결은 닫는다). 연결 중 → ready에서 새 연결로 store.load부터 읽는다', async () => {
      const ports = await connectedWithDeadWorker()
      expect(made).toHaveLength(2)
      expect(made[0]!.terminate).toHaveBeenCalledTimes(1)
      expect(made[0]!.posted).toEqual([{ type: 'bridge-port' }, { type: 'share-on' }])
      // 새 Worker로 바뀐 바로 그 그림에서는 아직 ready라 켜기가 먼저 간다(두 번 켜도 같다)
      expect(made[1]!.posted).toEqual([{ type: 'share-on' }, { type: 'bridge-port' }])
      expect(ports).toHaveLength(2)
      expect(ports[0]!.disconnected).toBe(true)
      expect(ports[0]!.cmds()).toEqual(['hello', 'store.load'])
      expect(screen.getByRole('status').textContent).toBe(CONNECTING)

      ports[1]!.helloOk()
      expect(await screen.findByText(FU_LOADING)).toBeTruthy()
      await waitFor(() => expect(ports[1]!.cmds()).toEqual(['hello', 'store.load']))
      expect(screen.queryByRole('alert')).toBeNull()
    })

    it('AC-610.6·AC-16101.3: 새 연결이 다시 붙기 차례를 다 쓰도록 E-BRIDGE-BUSY면 AC-610.4의 다른 창 안내다', async () => {
      const ports = await connectedWithDeadWorker()
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        for (let i = 0; i <= BUSY_RETRY_MS.length; i++) {
          ports[ports.length - 1]!.busy()
          if (i === BUSY_RETRY_MS.length) break
          expect(screen.queryByRole('heading', { level: 2, name: BUSY_TITLE })).toBeNull()
          await act(() => vi.advanceTimersByTimeAsync(BUSY_RETRY_MS[i]))
        }
      } finally {
        vi.useRealTimers()
      }
      expect(await screen.findByRole('heading', { level: 2, name: BUSY_TITLE })).toBeTruthy()
      expect(screen.getByRole('button', { name: '건수만 보기' })).toBeTruthy()
      expect(ports).toHaveLength(BUSY_RETRY_MS.length + 2)
      for (const port of ports.slice(1)) expect(port.cmds()).toEqual(['hello'])
    })
  })
})

describe('PatientsEntry: 문자 문구 도구 (AC-613.5)', () => {
  const nameBox = () => screen.getByLabelText(/^이름/) as HTMLInputElement
  const flush = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  const storeLoads = () => stream.mock.calls.filter(([cmd]) => cmd === 'store.load').length

  it.each<[BridgeState, string | null]>([
    ['no-extension', null],
    ['no-helper', null],
    ['update-helper', null],
    ['update-extension', null],
    ['disconnected', null],
    ['busy', null],
    ['connecting', null],
    ['connecting', 'E-BRIDGE-HELLO'],
    ['ready', null],
  ])('AC-613.5: 상태 %s(%s)에서 같은 도구가 열리고 안내·건수가 없으며, 도구가 통로·store.load를 부르지 않는다', async (state, helloError) => {
    withState(state, helloError)
    const { container } = render(<PatientsEntry tool="messages" />)
    await flush()
    expect(heading2('문자 문구')).not.toBeNull()
    expect(nameBox().value).toBe('주사 알림')
    expect(screen.getByRole('button', { name: /^저장/ })).toBeTruthy()
    for (const title of [COUNTS_TITLE, CONNECT_TITLE, BUSY_TITLE]) expect(heading2(title)).toBeNull()
    expect(screen.queryByText('비트 PC 연결을 확인하는 중이에요')).toBeNull()
    expect(container.querySelectorAll('[data-tool-slot="messages"]')).toHaveLength(1)
    expect(sb.reads).toBe(1)
    expect(vi.mocked(readContactCount)).not.toHaveBeenCalled()
    expect(call).not.toHaveBeenCalled()
    expect(retry).not.toHaveBeenCalled()
    // 연결됐을 때 나가는 store.load는 탭 입구의 명단 읽기 한 번이다. 다른 상태에서는 아무것도 나가지 않는다
    expect(stream.mock.calls).toEqual(state === 'ready' ? [['store.load', { contact: true }]] : [])
  })

  it.each<BridgeState>(['connecting', 'no-extension', 'no-helper', 'disconnected', 'busy'])('AC-613.5: 고치는 동안 %s → 연결됨이 되어도 도구가 그대로이고 고친 글이 남으며, 문구도 명단도 또 읽지 않는다', async (from) => {
    withState(from)
    const { rerender } = render(<PatientsEntry tool="messages" />)
    await flush()
    const box = nameBox()
    fireEvent.change(box, { target: { value: '고치는 중' } })

    withState('ready')
    rerender(<PatientsEntry tool="messages" />)
    await flush()
    expect(nameBox()).toBe(box)
    expect(box.value).toBe('고치는 중')
    expect(sb.reads).toBe(1)
    expect(storeLoads()).toBe(1)
    expect(retry).not.toHaveBeenCalled()

    // 그 뒤 다시 그려도 그대로다
    rerender(<PatientsEntry tool="messages" />)
    await flush()
    expect(nameBox()).toBe(box)
    expect(storeLoads()).toBe(1)
  })

  it.each<BridgeState>(['ready', 'no-extension', 'no-helper', 'busy', 'connecting'])('AC-613.5: 상태 %s에서 다른 도구로 갔다 돌아와도 같은 도구이고 고친 글·날짜가 남는다. 숨어 있는 동안 안 보인다', async (state) => {
    withState(state)
    const { rerender, container } = render(<PatientsEntry tool="messages" />)
    await flush()
    const box = nameBox()
    fireEvent.change(box, { target: { value: '고치는 중' } })
    fireEvent.change(screen.getByLabelText('내원 날짜'), { target: { value: '2027-01-04' } })

    rerender(<PatientsEntry tool="followup" />)
    await flush()
    expect((slot(container, 'messages') as HTMLElement).hidden).toBe(true)
    expect(heading2('문자 문구')).toBeNull()
    rerender(<PatientsEntry tool="recall" />)
    await flush()
    expect((slot(container, 'messages') as HTMLElement).hidden).toBe(true)

    rerender(<PatientsEntry tool="messages" />)
    await flush()
    expect((slot(container, 'messages') as HTMLElement).hidden).toBe(false)
    expect(nameBox()).toBe(box)
    expect(box.value).toBe('고치는 중')
    expect((screen.getByLabelText('내원 날짜') as HTMLInputElement).value).toBe('2027-01-04')
    expect(sb.reads).toBe(1)
    expect(storeLoads()).toBe(state === 'ready' ? 1 : 0)
    expect(made).toHaveLength(1)
  })

  it('AC-613.5: 문구 도구를 열기 전에는 문구를 읽지 않는다. 처음 열 때 한 번 읽고, 숨겼다 다시 열어도 또 읽지 않는다', async () => {
    withState('no-extension')
    const { rerender, container } = render(<PatientsEntry tool="followup" />)
    await flush()
    expect(sb.reads).toBe(0)
    expect(slot(container, 'messages')).toBeNull()
    rerender(<PatientsEntry tool="messages" />)
    await flush()
    expect(sb.reads).toBe(1)
    rerender(<PatientsEntry tool="followup" />)
    rerender(<PatientsEntry tool="messages" />)
    await flush()
    expect(sb.reads).toBe(1)
  })

  it('AC-613.5: 연결됨에서 열고 있는 동안 명단 불러오는 중 글이 나오지 않는다', async () => {
    withState('ready')
    render(<PatientsEntry tool="messages" />)
    await flush()
    expect(screen.queryByText('비트에서 F/U 명단을 읽는 중이에요')).toBeNull()
    expect(heading2('문자 문구')).not.toBeNull()
  })
})

describe('PatientsEntry: 구글 예약 명단 (spec revisit-gcal AC-9001.1~9001.4)', () => {
  const ON = { data: { enabled: true, defaults: { v: 1 } }, error: null }
  const GCAL_TITLE = '구글 예약 명단'
  const GCAL_DESC = '예약 탭(구글 캘린더)에 있는 예약이에요. 리비짓에 넣으면 리비짓이 예약 카톡을 보내요.'
  const FU_LOADING = '비트에서 F/U 명단을 읽는 중이에요'
  const ALL = [
    ['F/U 명단', '/patients?tool=followup'],
    ['예정 인원', '/patients?tool=plan'],
    ['예약 문자 명단', '/patients?tool=reservations'],
    ['구글 예약 명단', '/patients?tool=gcal'],
    ['정기 주사 문자 명단', '/patients?tool=recall'],
    ['장기 미방문 명단', '/patients?tool=lapsed'],
    ['문자 문구', '/patients?tool=messages'],
    ['카톡알림', '/patients?tool=kakao'],
  ]
  const NO_GCAL = ALL.filter(([label]) => label !== GCAL_TITLE)
  const toolNav = () => within(screen.getByRole('navigation', { name: '환자 도구' }))
  const links = () =>
    toolNav()
      .getAllByRole('link')
      .map((a) => [a.textContent, a.getAttribute('href')])
  const flush = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

  it.each<BridgeState>(['ready', 'connecting', 'no-extension', 'no-helper', 'busy'])(
    'AC-9001.1: 리비짓 사용이 켜진 의원이면 상태 %s에서도 도구 줄이 여덟이고 구글 예약 명단(/patients?tool=gcal, 달력 그림)은 예약 문자 명단 뒤다',
    async (state) => {
      sb.revisit = ON
      withState(state)
      render(<PatientsEntry tool="followup" />)
      await flush()
      expect(links()).toEqual(ALL)
      // 그림은 F/U 명단(달력)과 같은 모양이다
      const svg = (name: string) => toolNav().getByRole('link', { name }).querySelector('svg')?.innerHTML
      expect(svg(GCAL_TITLE)).toBeTruthy()
      expect(svg(GCAL_TITLE)).toBe(svg('F/U 명단'))
    },
  )

  it.each<[string, () => void]>([
    ['줄 없음', () => {}],
    ['리비짓 사용 꺼짐', () => void (sb.revisit = { data: { enabled: false, defaults: null }, error: null })],
    ['못 읽음(데스크처럼 못 읽는 계정 포함)', () => void (sb.revisit = { data: null, error: { message: 'permission denied (secret detail)' } })],
    [
      '읽는 중',
      () => {
        sb.revisit = ON
        sb.revisitGate = new Promise(() => {})
      },
    ],
  ])('AC-9001.1: 리비짓 설정이 %s이면 구글 예약 명단이 없고 나머지 일곱 도구 그대로다', async (_name, arrange) => {
    arrange()
    withState('ready')
    render(<PatientsEntry tool="followup" />)
    await flush()
    expect(links()).toEqual(NO_GCAL)
    expect(document.body.textContent).not.toContain('secret detail')
  })

  it.each<BridgeState>(['ready', 'connecting'])('AC-9001.2: 상태 %s에서 ?tool=gcal인데 켜져 있지 않으면 F/U 명단을 고른 것처럼 그린다(aria-current·몸통 모두)', async (state) => {
    withState(state)
    render(<PatientsEntry tool="gcal" />)
    await flush()
    expect(currentTool()).toEqual(['F/U 명단'])
    expect(heading2('F/U 명단')).toBeTruthy()
    expect(heading2(GCAL_TITLE)).toBeNull()
    if (state === 'ready') expect(screen.getByRole('status').textContent).toContain(FU_LOADING)
  })

  it('AC-9001.2: 설정을 읽는 동안은 F/U 명단이고, 읽어서 켜져 있으면 구글 예약 명단으로 바뀐다', async () => {
    let open!: () => void
    sb.revisit = ON
    sb.revisitGate = new Promise((resolve) => (open = resolve))
    withState('connecting')
    render(<PatientsEntry tool="gcal" />)
    await flush()
    expect(currentTool()).toEqual(['F/U 명단'])
    expect(heading2('F/U 명단')).toBeTruthy()
    open()
    await flush()
    expect(currentTool()).toEqual([GCAL_TITLE])
    expect(heading2(GCAL_TITLE)).toBeTruthy()
    expect(heading2('F/U 명단')).toBeNull()
  })

  it('AC-9001.2: 리비짓 설정은 환자 탭에 들어올 때 한 번만 읽는다(도구를 오가도, 연결 상태가 바뀌어도)', async () => {
    sb.revisit = ON
    withState('connecting')
    const { rerender } = render(<PatientsEntry tool="followup" />)
    await flush()
    withState('ready')
    for (const tool of ['gcal', 'recall', 'messages', 'reservations', 'gcal', 'followup'] as const) {
      rerender(<PatientsEntry tool={tool} />)
      await flush()
    }
    expect(sb.revisitReads).toBe(1)
    expect(currentTool()).toEqual(['F/U 명단'])
  })

  it('AC-9001.3: 연결 확인 중이면 구글 예약 명단도 도구 머리(제목·설명)와 연결 확인 중 글이다', async () => {
    sb.revisit = ON
    withState('connecting')
    render(<PatientsEntry tool="gcal" />)
    await flush()
    expect(currentTool()).toEqual([GCAL_TITLE])
    expect(heading2(GCAL_TITLE)).toBeTruthy()
    expect(screen.getByText(GCAL_DESC)).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe('비트 PC 연결을 확인하는 중이에요')
    expect(stream).not.toHaveBeenCalled()
  })

  it.each<[BridgeState, string]>([
    ['no-helper', CONNECT_TITLE],
    ['update-helper', CONNECT_TITLE],
    ['disconnected', CONNECT_TITLE],
    ['busy', BUSY_TITLE],
    ['no-extension', COUNTS_TITLE],
  ])('AC-9001.3: 비트 PC에 잇지 못한 상태 %s이면 다른 명단 도구와 같은 화면이다', async (state, title) => {
    sb.revisit = ON
    withState(state)
    render(<PatientsEntry tool="gcal" />)
    await flush()
    expect(currentTool()).toEqual([GCAL_TITLE])
    expect(heading2(title)).toBeTruthy()
    expect(stream).not.toHaveBeenCalled()
  })

  it('AC-9001.4: 연결되면 구글 예약 명단 머리 아래 F/U 명단 읽는 중 줄이다', async () => {
    sb.revisit = ON
    withState('ready')
    render(<PatientsEntry tool="gcal" />)
    await flush()
    expect(heading2(GCAL_TITLE)).toBeTruthy()
    expect(screen.getByText(GCAL_DESC)).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain(FU_LOADING)
    expect(heading2('F/U 명단')).toBeNull()
  })
})

describe('PatientsEntry: 카톡알림 도구 (spec kakao-alimtalk AC-11301.1·AC-11301.2·AC-11301.5)', () => {
  const KAKAO = { tab: 'wait', logToday: false } as const
  const FU_LOADING = '비트에서 F/U 명단을 읽는 중이에요'
  const toolNav = () => within(screen.getByRole('navigation', { name: '환자 도구' }))
  const labels = () => toolNav().getAllByRole('link').map((a) => a.textContent)
  const storeLoads = () => stream.mock.calls.filter(([cmd]) => cmd === 'store.load').length
  const kakaoAsks = () => stream.mock.calls.filter(([, args]) => (args as { kind?: string }).kind === 'kakao')
  const flush = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  const entry = (tool: PatientsTool, hidden: MenuPath[] = []) => (
    <HiddenTabsProvider hidden={hidden}>
      <PatientsEntry tool={tool} kakao={KAKAO} />
    </HiddenTabsProvider>
  )

  beforeEach(() => {
    vi.mocked(useKakao).mockReset()
    vi.mocked(useKakao).mockReturnValue({
      status: 'ready',
      data: {
        settings: { enabled: true, mode: 'rec', preAt: '20:00', dayAt: '08:00', confirmDefault: true, dayLimit: 300, kindMap: {}, pcTag: null, seenAt: null, pausedDay: null, resumedDay: null, liveDay: null, channelId: null, channelName: null },
        templates: [...DEFAULT_TEMPLATES],
        due: [],
        until: '2026-12-21',
        done: 0,
        usual: null,
        now: new Date('2026-12-14T14:20:00+09:00'),
        version: 1,
      },
      refresh: vi.fn(async () => {}),
      setSettings: vi.fn(),
      putTemplate: vi.fn(), dropTemplate: vi.fn(),
    })
  })

  it.each<[BridgeState, string | null]>([
    ['ready', null],
    ['connecting', null],
    ['connecting', 'E-BRIDGE-BAD-REPLY'],
    ['no-extension', null],
    ['no-helper', null],
    ['update-helper', null],
    ['busy', null],
    ['disconnected', null],
  ])('AC-11301.2·AC-11301.5: 상태 %s(%s)에서도 카톡알림이 열린다 — 환자 아래 둘째 제목 · 안 탭 · 판이 있고 연결 안내 · 건수 · 다른 창 안내는 없다', async (state, helloError) => {
    withState(state, helloError, state === 'ready' ? LATEST_HELPER : undefined)
    const { container } = render(entry('kakao'))
    await flush()
    expect(currentTool()).toEqual(['카톡알림'])
    expect(screen.getAllByRole('heading').map((h) => [h.tagName, h.textContent])).toEqual([
      ['H1', '환자'],
      ['H2', '카톡알림'],
    ])
    expect(within(screen.getByRole('navigation', { name: '카톡알림 안 메뉴' })).getAllByRole('link')).toHaveLength(4)
    expect(slot(container, 'kakao')).not.toBeNull()
    expect(screen.getByTestId('kakao-wait').textContent).toBe(state === 'ready' ? '비트 PC' : '비트 PC 아님')
    expect(readContactCount).not.toHaveBeenCalled()
    expect(kakaoAsks()).toHaveLength(state === 'ready' ? 1 : 0)
  })

  it('AC-11301.1: 카톡알림은 도구 줄 맨 끝이고 말풍선 그림이 있다', async () => {
    withState('connecting')
    render(entry('followup'))
    await flush()
    expect(labels().at(-1)).toBe('카톡알림')
    expect(toolNav().getByRole('link', { name: '카톡알림' }).querySelector('svg path')?.getAttribute('d')).toMatch(/^M8 2\.75c-3\.3/)
  })

  it.each<BridgeState>(['ready', 'no-extension'])('AC-11301.1: 카톡알림이 숨겨진 원장에게는(상태 %s) 도구 줄에 없고 ?tool=kakao는 F/U 명단이다. 자료도 읽지 않는다', async (state) => {
    withState(state)
    render(entry('kakao', ['/kakao']))
    await flush()
    expect(labels()).not.toContain('카톡알림')
    expect(labels().at(-1)).toBe('문자 문구')
    expect(currentTool()).toEqual(['F/U 명단'])
    expect(heading2('카톡알림')).toBeNull()
    expect(useKakao).not.toHaveBeenCalled()
  })

  it('AC-11301.5: F/U → 카톡알림 → F/U로 오가도 명단을 다시 읽지 않는다(store.load 한 번). 카톡알림에서는 명단 자리가 안 보이고, 떠나면 카톡알림을 뗀다', async () => {
    withState('ready', null, LATEST_HELPER)
    const { rerender } = render(entry('followup'))
    await flush()
    expect(screen.getByText(FU_LOADING)).toBeTruthy()
    expect(useKakao).not.toHaveBeenCalled()
    rerender(entry('kakao'))
    await flush()
    expect(screen.getByTestId('kakao-wait')).toBeTruthy()
    expect(screen.queryByText(FU_LOADING)).toBeNull()
    expect(heading2('F/U 명단')).toBeNull()
    rerender(entry('followup'))
    await flush()
    expect(screen.queryByTestId('kakao-wait')).toBeNull()
    expect(heading2('카톡알림')).toBeNull()
    expect(screen.getByText(FU_LOADING)).toBeTruthy()
    expect(storeLoads()).toBe(1)
  })

  it('AC-11301.5: 카톡알림으로 바로 들어오면 명단은 뒤에서 한 번 읽어 두고, F/U로 가도 다시 읽지 않는다', async () => {
    withState('ready', null, LATEST_HELPER)
    const { rerender } = render(entry('kakao'))
    await flush()
    rerender(entry('followup'))
    await flush()
    expect(screen.getByText(FU_LOADING)).toBeTruthy()
    expect(storeLoads()).toBe(1)
  })

  it('AC-11301.5: 진짜 통로로 카톡알림을 오가도 확장 연결은 하나 · Worker도 환자 Worker 하나다. 카톡 물음은 그 연결로 나가고 답은 환자 Worker에 맡긴다', async () => {
    const { useBridge: real } = await vi.importActual<typeof import('@/components/claim/useBridge')>('@/components/claim/useBridge')
    bridge.mockImplementation(real)
    const sent: Record<string, unknown>[] = []
    let answer!: (message: unknown) => void
    const connect = vi.fn(() => ({
      onMessage: { addListener: (fn: (message: unknown) => void) => void (answer = fn) },
      onDisconnect: { addListener: vi.fn() },
      postMessage: (message: unknown) => void sent.push(message as Record<string, unknown>),
      disconnect: vi.fn(),
    }))
    vi.stubGlobal('chrome', { runtime: { connect } })
    const { rerender } = render(entry('followup'))
    await flush()
    const hello = sent.find((message) => message.cmd === 'hello')!
    act(() => answer({ v: PROTOCOL, id: hello.id, type: 'result', data: { helperVersion: LATEST_HELPER, protocol: PROTOCOL, extensionVersion: MIN_EXTENSION, extensionProtocol: PROTOCOL } }))
    expect(await screen.findByText(FU_LOADING)).toBeTruthy()
    for (const tool of ['kakao', 'recall', 'kakao', 'followup'] as const) {
      rerender(entry(tool))
      await flush()
      expect(screen.queryByTestId('kakao-wait')?.textContent, tool).toBe(tool === 'kakao' ? '비트 PC' : undefined)
    }
    expect(connect).toHaveBeenCalledTimes(1)
    expect(made).toHaveLength(1)
    expect(sent.filter((message) => message.cmd === 'hello')).toHaveLength(1)
    expect(sent.filter((message) => message.cmd === 'store.load')).toHaveLength(1)
    expect(sent.filter((message) => (message.args as { kind?: string } | undefined)?.kind === 'kakao').length).toBeGreaterThan(0)
  })

  it('AC-11301.5: Worker가 생기기 전 첫 그림은 환자 · 카톡알림 제목과 불러오는 중 글이고 던지지 않는다. 자료는 아직 읽지 않는다', () => {
    withState('connecting')
    const html = renderToStaticMarkup(entry('kakao'))
    expect(html).toContain('카톡알림을 불러오는 중이에요')
    expect(html).toMatch(/<h2[^>]*>카톡알림<\/h2>/)
    expect(useKakao).not.toHaveBeenCalled()
  })

  it('AC-11301.5: 멈춘 환자 Worker(error)로는 묻지 않는다 — 카톡알림은 열리고 비트 PC가 아닌 것처럼 보인다(끝없이 기다리지 않는다)', async () => {
    withState('ready', null, LATEST_HELPER)
    const { rerender } = render(entry('followup'))
    await flush()
    made[0]!.fire('error')
    rerender(entry('kakao'))
    await flush()
    expect(screen.getByTestId('kakao-wait').textContent).toBe('비트 PC 아님')
    expect(kakaoAsks()).toEqual([])
  })
})
