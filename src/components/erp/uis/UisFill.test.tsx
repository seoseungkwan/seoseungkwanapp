// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OFF_LINK, UisDoorContext, type UisLink } from '@/components/uispull/UisDoorContext'
import { BridgeError } from '@/lib/bridge/protocol'
import type { UisErpRun, UisState } from '@/types/uisDoor'
import { UisFill } from './UisFill'
import { useUisFill } from './useUisFill'

// ERP 마감 탭 [마감하기](spec uis-helper REQ-18114, 승인 시안 docs/mockups/uis-pull/index.html?s=erp). 도우미는 가짜, 날짜 · 결과는 지어낸 값

const NOW = Date.parse('2026-12-18T14:20:00+09:00')
const run = (date: string, result: UisErpRun['result'], over: Partial<UisErpRun> = {}): UisErpRun => ({
  date, at: `${date}T19:30:00+09:00`, by: 'auto', result, cells: result === 'filled' ? 94 : null, code: null, why: null, ...over,
})
const RUNS = [run('2026-12-17', 'filled'), run('2026-12-16', 'failed', { code: 'E-AUTO-ERP-LOGIN', why: 'ERP 로그인이 풀려 있었어요' }), run('2026-12-12', 'skipped', { why: 'ERP에서 확정된 날이에요' })]
const AUTO = { on: true, hour: 19, minute: 30, days: [1, 2, 3, 4, 5, 6], which: 'today' as const, missed: true }
const stateOf = (erp: Partial<UisState['erp']> = {}, over: Partial<UisState> = {}): UisState => ({
  v: 1, busy: null, fstat: 'running', erp: { auto: AUTO, codes: 3, run: null, runs: RUNS, ...erp }, update: { version: '1.1.0', applying: false }, quiet: { on: false, due: false }, ...over,
})

const call = vi.fn()
const refresh = vi.fn()
const connect = vi.fn()

function Screen() {
  const fill = useUisFill()
  return (
    <>
      <h1>{fill.headline}</h1>
      <UisFill fill={fill} />
    </>
  )
}
function open(status: UisState | null = stateOf(), over: Partial<UisLink> = {}) {
  const ui = (now: UisState | null, more: Partial<UisLink> = {}) => {
    const link = { ...OFF_LINK, state: 'ready', version: '1.1.0', door: { call }, status: now, refresh, connect, ...over, ...more } as unknown as UisLink
    return (
      <UisDoorContext.Provider value={link}>
        <Screen />
      </UisDoorContext.Provider>
    )
  }
  const view = render(ui(status))
  return { to: (now: UisState | null, more?: Partial<UisLink>) => view.rerender(ui(now, more)) }
}
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement
const press = (el: HTMLElement) => act(async () => void fireEvent.click(el))
const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement
const title = () => screen.getByRole('heading', { level: 1 }).textContent

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  call.mockImplementation((cmd: string) => Promise.resolve(cmd === 'uis.erp.fill' ? { started: true } : {}))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.resetAllMocks()
})

describe('AC-20001.1 폰으로 채우기 카드', () => {
  it('AC-20001.1: 마감하기 맨 위에 있고, 지금 채우기 화면은 그대로다', async () => {
    call.mockResolvedValue({ on: false, phase: 'off', say: null, age: null, code: null })
    open(stateOf(), { version: '1.2.0' })
    await act(async () => undefined)
    expect(screen.getAllByRole('heading', { level: 2 })[0].textContent).toBe('폰으로 채우기')
    expect(call).toHaveBeenCalledExactlyOnceWith('phone.host', { do: 'state' })
    expect(button('ERP에 채우기').disabled).toBe(false)
  })
})

describe('AC-18114.2 기간 고르고 채우기', () => {
  it('AC-18114.2: 처음에는 오늘 하루이고, 빠른 단추 넷으로 기간을 바꾼다', async () => {
    open()
    expect([field('시작 날짜').value, field('끝 날짜').value]).toEqual(['2026-12-18', '2026-12-18'])
    expect(button('오늘').getAttribute('aria-pressed')).toBe('true')
    await press(button('어제'))
    expect([field('시작 날짜').value, field('끝 날짜').value]).toEqual(['2026-12-17', '2026-12-17'])
    await press(button('못 채운 날'))
    expect([field('시작 날짜').value, field('끝 날짜').value]).toEqual(['2026-12-16', '2026-12-16'])
    await press(button('이번 달'))
    expect([field('시작 날짜').value, field('끝 날짜').value]).toEqual(['2026-12-01', '2026-12-18'])
  })

  it('AC-18114.2: 누르면 고른 기간으로 도우미 기간 채우기를 부르고 상태를 바로 다시 읽는다', async () => {
    open()
    await press(button('어제'))
    await press(button('ERP에 채우기'))
    expect(call).toHaveBeenCalledWith('uis.erp.fill', { from: '2026-12-17', to: '2026-12-17' })
    expect(refresh).toHaveBeenCalled()
    expect(button('채우는 중').disabled).toBe(true)
  })

  it('AC-18114.2: 고를 수 없는 기간이면 까닭을 보이고 도우미를 부르지 않는다', async () => {
    open()
    fireEvent.change(field('시작 날짜'), { target: { value: '2026-11-01' } })
    expect(screen.getByRole('alert').textContent).toContain('한 번에 31일까지 채울 수 있어요.')
    expect(button('ERP에 채우기').disabled).toBe(true)
    expect(call).not.toHaveBeenCalled()
  })

  it('AC-18114.2: 도는 동안 다섯 단계 · 지금 채우는 날 · 막대 · 손대지 말라는 글 · [멈추기]가 보인다', async () => {
    open(stateOf({ run: { from: '2026-12-15', to: '2026-12-17', day: '2026-12-16', step: 3, pct: 47 } }, { busy: 'erp' }))
    const panel = screen.getByRole('region', { name: 'ERP 마감일지를 채우고 있어요' })
    expect(within(panel).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('47')
    expect(within(panel).getByText(/12월 16일/)).toBeTruthy()
    const steps = within(panel).getAllByRole('listitem')
    expect(steps.map((el) => el.querySelector('b')?.textContent)).toEqual(['의사랑 엑셀 받기', '숫자 세기', 'ERP 창 열기', '칸 채우기', '저장 확인'])
    expect(steps.map((el) => el.getAttribute('aria-current'))).toEqual([null, null, 'step', null, null])
    expect(within(panel).getByText(/마우스와 키보드를 쓰지 말아 주세요/)).toBeTruthy()
    await press(button('멈추기'))
    expect(call).toHaveBeenCalledWith('uis.erp.stop', {})
  })

  it('AC-18114.2: 끝나면 채운 날 · 채운 칸을 보이고 머리 글도 바뀐다. 닫으면 사라진다', async () => {
    const view = open()
    await press(button('어제'))
    await press(button('ERP에 채우기'))
    view.to(stateOf({ run: { from: '2026-12-17', to: '2026-12-17', day: '2026-12-17', step: 1, pct: 5 } }, { busy: 'erp' }))
    view.to(stateOf({ runs: [run('2026-12-17', 'filled', { at: '2026-12-18T14:24:00+09:00', by: 'span', cells: 97 }), ...RUNS] }))
    const panel = screen.getByRole('region', { name: 'ERP 마감일지를 채우고 저장했어요' })
    expect(within(panel).getByText('1일')).toBeTruthy()
    expect(within(panel).getByText('97개')).toBeTruthy()
    expect(title()).toBe('12월 17일을 채웠어요.')
    await press(within(panel).getByRole('button', { name: 'ERP 창 열기' }))
    expect(call).toHaveBeenCalledWith('uis.erp.window', {})
    await press(within(panel).getByRole('button', { name: '닫기' }))
    expect(screen.queryByRole('region', { name: 'ERP 마감일지를 채우고 저장했어요' })).toBeNull()
    expect(title()).toBe('못 채운 날이 1일 있어요.')
  })

  it('AC-18114.2: 멈추면 저장한 것이 없을 때만 없다고 말한다', async () => {
    const view = open()
    fireEvent.change(field('시작 날짜'), { target: { value: '2026-12-16' } })
    await press(button('ERP에 채우기'))
    const cancelled = run('2026-12-17', 'failed', { at: '2026-12-18T14:30:00+09:00', by: 'span', code: 'E-AUTO-CANCELLED', why: '멈췄어요' })
    view.to(stateOf({ runs: [cancelled, ...RUNS] }))
    expect(within(screen.getByRole('region', { name: '채우다가 멈췄어요' })).getByText(/ERP에는 아무것도 저장하지 않았어요/)).toBeTruthy()
    view.to(stateOf({ runs: [cancelled, run('2026-12-16', 'filled', { at: '2026-12-18T14:26:00+09:00', by: 'span' }), ...RUNS] }))
    const panel = screen.getByRole('region', { name: '채우다가 멈췄어요' })
    expect(within(panel).queryByText(/아무것도 저장하지 않았어요/)).toBeNull()
    expect(within(panel).getByText(/1일은 채우고 저장했어요/)).toBeTruthy()
  })

  it('AC-18114.2: 도우미가 바쁘다고 하면 오류 번호 카드를 보이고 다시 누를 수 있다', async () => {
    call.mockRejectedValueOnce(new BridgeError('E-AUTO-BUSY'))
    open()
    await press(button('ERP에 채우기'))
    expect(screen.getByRole('alert').textContent).toContain('E-AUTO-BUSY')
    expect(button('ERP에 채우기').disabled).toBe(false)
  })
})

describe('AC-18114.6 로그인', () => {
  it('AC-18114.6: ERP 로그인이 풀려 못 채웠으면 [ERP 창 열기]와 [로그인했어요. 채우기]가 보인다', async () => {
    const view = open()
    await press(button('어제'))
    await press(button('ERP에 채우기'))
    view.to(stateOf({ runs: [run('2026-12-17', 'failed', { at: '2026-12-18T14:21:00+09:00', by: 'span', code: 'E-AUTO-ERP-LOGIN' }), ...RUNS] }))
    const panel = screen.getByRole('region', { name: '로그인이 필요해요' })
    expect(within(panel).getByText(/비밀번호는 저장하지 않아요/)).toBeTruthy()
    await press(within(panel).getByRole('button', { name: 'ERP 창 열기' }))
    expect(call).toHaveBeenCalledWith('uis.erp.window', {})
    await press(within(panel).getByRole('button', { name: '로그인했어요. 채우기' }))
    expect(call.mock.calls.filter(([cmd]) => cmd === 'uis.erp.fill')).toHaveLength(2)
  })
})

describe('AC-18114.3 저절로 채우기', () => {
  it('AC-18114.3: 켜짐 · 시각 · 요일을 보이고 [끄기]가 나머지는 그대로 두고 끈다', async () => {
    open()
    const card = screen.getByRole('region', { name: '저절로 채우기' })
    for (const text of ['켜짐', '저녁 7:30', '월 ~ 토', '다음에 저절로 다시']) expect(within(card).getByText(text)).toBeTruthy()
    await press(within(card).getByRole('button', { name: '끄기' }))
    expect(call).toHaveBeenCalledWith('uis.erp.auto', { ...AUTO, on: false })
    expect(refresh).toHaveBeenCalled()
  })

  it('AC-18114.3: 시각 · 요일 · 채울 날을 바꿔 저장하면 도우미 시간표가 바뀐다', async () => {
    open()
    await press(button('시각 · 요일 바꾸기'))
    const dialog = screen.getByRole('dialog', { name: '저절로 채우기' })
    fireEvent.change(within(dialog).getByLabelText('시각'), { target: { value: '08:10' } })
    fireEvent.click(within(dialog).getByRole('checkbox', { name: '토' }))
    fireEvent.click(within(dialog).getByRole('radio', { name: '전날 것' }))
    fireEvent.click(within(dialog).getByRole('checkbox', { name: '못 채운 날도 다음에 저절로 채우기' }))
    await press(within(dialog).getByRole('button', { name: '저장' }))
    expect(call).toHaveBeenCalledWith('uis.erp.auto', { on: true, hour: 8, minute: 10, days: [1, 2, 3, 4, 5], which: 'yesterday', missed: false })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('AC-18114.3: 한 번도 안 채운 PC에서 켜면 먼저 하루를 채우라고 알린다', async () => {
    call.mockRejectedValueOnce(new BridgeError('E-AUTO-FIRST'))
    open(stateOf({ auto: { ...AUTO, on: false }, runs: [] }))
    await press(button('켜기'))
    expect(screen.getByRole('alert').textContent).toContain('먼저 하루를 채워')
  })
})

describe('AC-18114.4 채운 기록', () => {
  it('AC-18114.4: 날짜 · 언제 · 어떻게 · 결과 · 까닭이 최근 것부터 보이고 못 채운 날에만 [다시 채우기]가 있다', async () => {
    open(stateOf({ runs: [...RUNS].reverse() }))
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1)
    expect(rows.map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent))).toEqual([
      ['12월 17일 목', '12/17 19:30', '저절로', '채움 · 칸 94개', '', ''],
      ['12월 16일 수', '12/16 19:30', '저절로', '못 채움', 'ERP 로그인이 풀려 있었어요', '다시 채우기'],
      ['12월 12일 토', '12/12 19:30', '저절로', '건너뜀', 'ERP에서 확정된 날이에요', ''],
    ])
    await press(within(rows[1]!).getByRole('button', { name: '12월 16일 다시 채우기' }))
    expect(call).toHaveBeenCalledWith('uis.erp.fill', { from: '2026-12-16', to: '2026-12-16' })
  })

  it('AC-18114.4: 나중에 채운 날의 옛 못 채움 줄에는 [다시 채우기]가 없다. 기록이 없으면 없다고 말한다', () => {
    const view = open(stateOf({ runs: [run('2026-12-16', 'failed'), run('2026-12-16', 'filled', { at: '2026-12-17T08:00:00+09:00', by: 'late' })] }))
    expect(screen.queryByRole('button', { name: /다시 채우기/ })).toBeNull()
    expect(title()).toBe('못 채운 날이 없어요.')
    view.to(stateOf({ runs: [] }))
    expect(screen.getByText('아직 채운 기록이 없어요.')).toBeTruthy()
  })
})

describe('AC-18114.1 도우미를 못 쓸 때', () => {
  it('AC-18114.1: 도우미가 없는 PC면 의사랑 PC에서 채운다는 안내와 [의사랑 도우미 받기]가 보이고 채우기는 막힌다', async () => {
    open(null, { state: 'no-helper', version: null })
    expect(screen.getByRole('region', { name: '의사랑 PC에서 채울 수 있어요' })).toBeTruthy()
    expect(button('ERP에 채우기').disabled).toBe(true)
    await press(button('의사랑 도우미 받기'))
    const link = within(screen.getByRole('dialog', { name: '의사랑 도우미' })).getByRole('link', { name: /의사랑 도우미 받기/ }) as HTMLAnchorElement
    expect(link.href).toMatch(/^https:\/\/github\.com\/seoseungkwan\/seoseungkwanapp\/releases\/download\/uis-helper-v1\.1\.0\/uis-helper-1\.1\.0\.zip$/)
    await press(within(screen.getByRole('dialog')).getByRole('button', { name: '이 PC에서 찾기' }))
    expect(connect).toHaveBeenCalledTimes(1)
  })

  it('AC-18114.1: 새 판으로 바꾸는 중이면 누를 것이 없다고 알리고 채우기를 막는다', () => {
    open(stateOf({}, { update: { version: '1.2.0', applying: true } }))
    const panel = screen.getByRole('region', { name: '의사랑 도우미를 새 판으로 바꾸고 있어요' })
    expect(within(panel).getByText('1.1.0 → 1.2.0')).toBeTruthy()
    expect(button('ERP에 채우기').disabled).toBe(true)
  })

  it.each([
    ['not-allowed', /크롬이 이 PC 도우미와 잇는 것을 막고 있어요/],
    ['busy', /다른 창이 의사랑 도우미를 쓰는 중이에요/],
    ['other-clinic', /다른 의원 것이에요/],
    ['old-helper', /새 판으로 바뀌면/],
    ['disconnected', /저절로 다시 이어요/],
  ] as const)('AC-18114.1: %s면 까닭을 말하고 채우기를 막는다', (state, text) => {
    open(null, { state, version: null })
    expect(screen.getByText(text)).toBeTruthy()
    expect(button('ERP에 채우기').disabled).toBe(true)
  })

  it('AC-18114.2: 자료를 불러오는 중이면 끝난 뒤에 채우라고 알린다', () => {
    open(stateOf({}, { busy: 'pull' }))
    expect(screen.getByText(/자료를 불러오는 중이에요/)).toBeTruthy()
    expect(button('ERP에 채우기').disabled).toBe(true)
  })
})
