// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { REVISIT_DEFAULTS } from '@/lib/patients/revisit'
import type { FollowupView, RevisitGcalAppt, RevisitGcalRow, RevisitGcalView } from '@/types/patients'
import { GcalTool } from './GcalTool'
import type { GcalDayState } from './useGcalDay'
import type { ToolReply, ToolRequest } from './usePatientsWorker'
import type { RevisitSettings } from './useRevisitSettings'

// 구글 예약 명단 도구 몸통(spec revisit-gcal REQ-9002·AC-9004.5·AC-9005.9, design.md 6절).
// 구글 받기 훅(useGcalDay)은 흉내다: 시험이 상태(받는 중·받음·실패·잇지 않음, 읽은 날·예약 줄)를 바꾸고, 훅이 받은 넣을 날짜를 본다.
// 받은 때 글(pulledText)은 진짜를 쓴다. Worker는 post·listen 흉내다. 이름·전화·차트번호·예약은 모두 지어낸 값이다

const gc = vi.hoisted(() => {
  const subs = new Set<() => void>()
  const retry = vi.fn()
  let state: Omit<GcalDayState, 'retry'> = { phase: 'loading', appts: null, day: null, linked: true, pulledAt: null, pullCode: null, pulling: true }
  let snapshot = { ...state, retry }
  return {
    retry,
    /** 훅이 마지막으로 받은 넣을 날짜들(그릴 때마다) */
    days: [] as string[],
    get: () => snapshot,
    set(patch: Partial<Omit<GcalDayState, 'retry'>>) {
      state = { ...state, ...patch }
      snapshot = { ...state, retry }
      for (const fn of [...subs]) fn()
    },
    reset() {
      state = { phase: 'loading', appts: null, day: null, linked: true, pulledAt: null, pullCode: null, pulling: true }
      snapshot = { ...state, retry }
      this.days = []
      retry.mockReset()
    },
    subscribe(fn: () => void) {
      subs.add(fn)
      return () => void subs.delete(fn)
    },
  }
})
vi.mock('./useGcalDay', async (importOriginal) => {
  const real = await importOriginal<typeof import('./useGcalDay')>()
  const { useSyncExternalStore } = await import('react')
  return {
    ...real,
    useGcalDay: (day: string) => {
      gc.days.push(day)
      return useSyncExternalStore(gc.subscribe, gc.get, gc.get)
    },
  }
})

// 받은 파일 내려받기(saveFile 자체는 saveFile.test.ts)
vi.mock('./saveFile', () => ({ saveFile: vi.fn() }))

const TODAY = '2026-12-02' // 수
const D1 = '2026-12-03' // 처음 넣을 날짜(내일, 목)
const D2 = '2026-12-04'
const AT = '2026-12-02T05:05:00Z' // 한국 12월 2일 14:05
const LAST_OK = '2026-12-01T23:30:00Z' // 한국 12월 2일 08:30
const PULLED = '12월 2일 (수) 14:05에 구글에서 받았어요'
const PULLED_LAST = '12월 2일 (수) 08:30에 구글에서 받았어요'
const NOT_LINKED = '구글 캘린더와 잇지 않아 예약 탭 예약으로 만들었어요'
const PULL_FAILED = '구글에서 새로 받지 못해 예약 탭에 있는 예약으로 만들었어요.'
const GC_LOADING = '예약을 불러오는 중이에요'
const GC_FAILED = '예약을 불러오지 못했어요. 인터넷 연결을 확인하고 [다시 불러오기]를 눌러 주세요.'

const FOLLOWUP: FollowupView = { read: { from: '2026-11-02', to: TODAY }, base: TODAY, rows: [], undecided: [], phoneLoaded: true, marksLoaded: true }

const appt = (id: string, name: string, chart: string | null, start = 600): RevisitGcalAppt => ({ id, start, len: 50, name, chart, kindName: '도수', staffMark: '김', cancelled: false })
const A1 = [appt('ap-1', '가상하나', '1001'), appt('ap-2', '가상둘', '1002', 630)]
const A2 = [appt('ap-9', '가상셋', '1003', 540)]

const row = (key: string, name: string, chart: string, phone: string, time: string): RevisitGcalRow => ({ key, name, chart, phone, time, items: '도수', note: `${time} 도수 50분 (김)`, fu: false, revisit: false })
const V1: RevisitGcalView = {
  day: D1,
  rows: [row('g|20261203|1001', '가상하나', '1001', '010-0000-1001', '10:00'), row('g|20261203|1002', '가상둘', '1002', '010-0000-1002', '10:30')],
  cancelled: 0,
  marksLoaded: true,
}
const V2: RevisitGcalView = { day: D2, rows: [row('g|20261204|1003', '가상셋', '1003', '010-0000-1003', '09:00')], cancelled: 0, marksLoaded: true }

const SETTINGS: RevisitSettings = { state: 'ready', enabled: true, defaults: REVISIT_DEFAULTS, saveDefaults: vi.fn(async () => 'ok' as const) }

function setup(options: { lapsedSettled?: boolean } = {}) {
  const posted: ToolRequest[] = []
  const listeners = new Set<(message: ToolReply) => void>()
  const post = (message: ToolRequest) => void posted.push(message)
  const listen = (listener: (message: ToolReply) => void) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }
  const reload = vi.fn()
  const head = (right: ReactNode) => (
    <div data-testid="head">
      <h2>구글 예약 명단</h2>
      {right}
    </div>
  )
  const tool = (lapsedSettled: boolean) => (
    <GcalTool followup={FOLLOWUP} today={TODAY} lapsedSettled={lapsedSettled} post={post} listen={listen} reload={reload} head={head} revisit={{ settings: SETTINGS, closed: null }} />
  )
  const view = render(tool(options.lapsedSettled ?? true))
  const reply = (message: ToolReply) =>
    act(() => {
      for (const listener of [...listeners]) listener(message)
    })
  const lists = () => posted.filter((m): m is Extract<ToolRequest, { type: 'gcal-list' }> => m.type === 'gcal-list')
  const settle = (lapsedSettled: boolean) => view.rerender(tool(lapsedSettled))
  return { ...view, posted, lists, reply, reload, settle, user: userEvent.setup() }
}

const headBox = () => within(screen.getByTestId('head'))
const pullButton = () => headBox().getByRole('button', { name: '다시 받기' })
const panel = () => within(screen.getByRole('region', { name: '리비짓 캘린더용 엑셀' }))
const names = () =>
  screen
    .queryAllByRole('textbox')
    .filter((input) => / 환자명$/.test(input.getAttribute('aria-label') ?? ''))
    .map((input) => (input as HTMLInputElement).value)
const set = (patch: Partial<Omit<GcalDayState, 'retry'>>) => act(() => gc.set(patch))
/** 받기 + 그날 읽기가 끝났다 */
const readDone = (day = D1, appts = A1, more: Partial<Omit<GcalDayState, 'retry'>> = {}) => set({ phase: 'ready', day, appts, pulling: false, pulledAt: AT, pullCode: null, ...more })
async function changeDay(t: ReturnType<typeof setup>, day: string) {
  const button = panel().getByRole('button', { name: '바꾸기' })
  if (button.getAttribute('aria-expanded') !== 'true') await t.user.click(button)
  fireEvent.change(screen.getByLabelText('넣을 날짜'), { target: { value: day } })
}

beforeEach(() => {
  gc.reset()
})
afterEach(cleanup)

describe('GcalTool 머리 오른쪽 (AC-9002.1~9002.4)', () => {
  it('AC-9002.1: 처음 넣을 날짜는 내일이고, 받고 읽는 동안 [다시 받기]는 aria-disabled·aria-busy이며 눌러도 받지 않는다. 몸통은 읽는 중이다', async () => {
    const t = setup()
    expect(gc.days.at(-1)).toBe(D1)
    expect(pullButton().getAttribute('aria-disabled')).toBe('true')
    expect(pullButton().getAttribute('aria-busy')).toBe('true')
    await t.user.click(pullButton())
    expect(gc.retry).not.toHaveBeenCalled()
    expect(panel().getByRole('status').textContent).toBe(GC_LOADING)
    // 받은 때를 아직 모른다
    expect(headBox().queryByText(/구글에서 받았어요/)).toBeNull()
  })

  it('AC-9002.2: 받기가 되면 `{M월 D일 (요일) HH:MM}에 구글에서 받았어요` + [다시 받기]이고, 누르면 다시 받는다', async () => {
    const t = setup()
    readDone()
    const right = pullButton().parentElement!
    expect(right.textContent).toBe(`${PULLED}다시 받기`)
    expect(pullButton().getAttribute('aria-disabled')).toBeNull()
    expect(pullButton().getAttribute('aria-busy')).toBeNull()
    expect(screen.queryByText(PULL_FAILED)).toBeNull()
    await t.user.click(pullButton())
    expect(gc.retry).toHaveBeenCalledTimes(1)
  })

  it('AC-9002.1: 다시 받는 동안은 앞 글 그대로이고 [다시 받기]만 바쁘다', () => {
    setup()
    readDone()
    set({ pulling: true, phase: 'loading', appts: null, day: null })
    expect(pullButton().parentElement!.textContent).toBe(`${PULLED}다시 받기`)
    expect(pullButton().getAttribute('aria-busy')).toBe('true')
    expect(panel().getByRole('status').textContent).toBe(GC_LOADING)
  })

  it('AC-9002.3: 이은 병원에서 받기가 실패하면 마지막으로 받은 때 글 + 머리 아래 실패 줄(번호)이고 예약 탭 예약으로 줄을 만든다. 다음 받기가 되면 줄이 없어진다', () => {
    const t = setup()
    readDone(D1, A1, { pulledAt: LAST_OK, pullCode: 'E-GCAL-REACH' })
    expect(pullButton().parentElement!.textContent).toBe(`${PULLED_LAST}다시 받기`)
    const line = screen.getByText(PULL_FAILED).parentElement!
    expect(line.textContent).toBe(`${PULL_FAILED}오류 번호 E-GCAL-REACH`)
    // 머리 아래·칸 위
    expect(screen.getByTestId('head').compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(line.compareDocumentPosition(screen.getByRole('region', { name: '리비짓 캘린더용 엑셀' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // 예약 탭 예약으로 Worker에 묻는다
    expect(t.lists()).toEqual([{ type: 'gcal-list', ask: expect.any(Number), day: D1, appts: A1 }])

    readDone(D1, A1, { pulledAt: AT, pullCode: null })
    expect(screen.queryByText(PULL_FAILED)).toBeNull()
    expect(pullButton().parentElement!.textContent).toBe(`${PULLED}다시 받기`)
  })

  it('AC-9002.3: 마지막으로 받은 때가 없으면 머리 오른쪽은 [다시 받기]뿐이고, 번호는 훅이 준 그대로다', () => {
    setup()
    readDone(D1, A1, { pulledAt: null, pullCode: 'E-GCAL-AUTH' })
    expect(pullButton().parentElement!.textContent).toBe('다시 받기')
    expect(screen.getByText(PULL_FAILED).parentElement!.textContent).toBe(`${PULL_FAILED}오류 번호 E-GCAL-AUTH`)
  })

  it('AC-9002.4: 잇지 않은 병원이면 머리 오른쪽은 `구글 캘린더와 잇지 않아 예약 탭 예약으로 만들었어요` + [다시 받기](누르면 훅의 retry = 다시 읽기만)이고 실패 줄이 없다', async () => {
    const t = setup()
    readDone(D1, A1, { linked: false, pulledAt: LAST_OK, pullCode: null })
    expect(pullButton().parentElement!.textContent).toBe(`${NOT_LINKED}다시 받기`)
    expect(screen.queryByText(PULL_FAILED)).toBeNull()
    await t.user.click(pullButton())
    expect(gc.retry).toHaveBeenCalledTimes(1)
  })
})

describe('GcalTool Worker에 묻기 (AC-9004.5·AC-9002.5)', () => {
  it('AC-9004.5: 장기 미방문 읽기가 끝나기 전에도 예약 줄을 읽으면 바로 한 번 묻고, 장기 미방문이 끝나도 다시 묻지 않는다', () => {
    const t = setup({ lapsedSettled: false })
    readDone()
    expect(t.lists()).toEqual([{ type: 'gcal-list', ask: expect.any(Number), day: D1, appts: A1 }])
    t.reply({ type: 'gcal-view', ask: t.lists()[0]!.ask, ok: true, view: V1 })
    expect(panel().queryByRole('status')).toBeNull()
    expect(names()).toEqual(['가상하나', '가상둘'])
    t.settle(true)
    expect(t.lists()).toHaveLength(1)
  })

  it('AC-9004.5: 그 뒤 장기 미방문을 다시 읽는 동안(settled 거짓)에도 기다리지 않는다', async () => {
    const t = setup({ lapsedSettled: false })
    t.settle(true)
    readDone()
    expect(t.lists()).toHaveLength(1)
    t.settle(false)
    await changeDay(t, D2)
    readDone(D2, A2)
    expect(t.lists().map((m) => [m.day, m.appts])).toEqual([
      [D1, A1],
      [D2, A2],
    ])
  })

  it('AC-9004.5: 읽은 예약 줄이 넣을 날짜와 다르면 묻지 않는다(넣을 날짜를 막 바꾼 때)', async () => {
    const t = setup()
    await changeDay(t, D2)
    readDone(D1, A1)
    expect(t.lists()).toEqual([])
  })

  it('AC-9004.5: 마지막으로 물은 ask의 답만 쓴다. 답을 기다리는 동안 몸통은 읽는 중이다', async () => {
    const t = setup()
    readDone()
    const first = t.lists()[0]!
    await changeDay(t, D2)
    expect(gc.days.at(-1)).toBe(D2)
    readDone(D2, A2)
    const second = t.lists()[1]!
    expect(second.ask).not.toBe(first.ask)
    // 앞 날의 늦은 답은 버린다
    t.reply({ type: 'gcal-view', ask: first.ask, ok: true, view: V1 })
    expect(panel().getByRole('status').textContent).toBe(GC_LOADING)
    expect(names()).toEqual([])
    t.reply({ type: 'gcal-view', ask: second.ask, ok: true, view: V2 })
    expect(panel().queryByRole('status')).toBeNull()
    expect(names()).toEqual(['가상셋'])
  })

  it('AC-9002.5·AC-9007.5: 넣을 날짜를 바꾸면 그 날짜로 훅에 묻고(새 받기 없음), 그날 예약이 오면 새 ask로 묻는다. Worker가 같은 ask로 다시 보낸 줄도 쓴다', async () => {
    const t = setup()
    readDone()
    t.reply({ type: 'gcal-view', ask: t.lists()[0]!.ask, ok: true, view: V1 })
    expect(names()).toEqual(['가상하나', '가상둘'])
    await changeDay(t, D2)
    expect(gc.days.at(-1)).toBe(D2)
    expect(gc.retry).not.toHaveBeenCalled()
    expect(panel().getByRole('status').textContent).toBe(GC_LOADING)
    readDone(D2, A2)
    const ask = t.lists()[1]!.ask
    t.reply({ type: 'gcal-view', ask, ok: true, view: V2 })
    expect(names()).toEqual(['가상셋'])
    // 표시가 저장돼 Worker가 같은 ask로 다시 보냄 → '리비짓에 넣음'이라 아직 안 넣은 분만에서 빠진다
    t.reply({ type: 'gcal-view', ask, ok: true, view: { ...V2, rows: V2.rows.map((r) => ({ ...r, revisit: true })) } })
    expect(names()).toEqual([])
    expect(panel().getByText('이미 넣은 1명은 뺐어요')).toBeTruthy()
  })

  it('AC-9004.5: 같은 날을 다시 읽어 예약 줄이 바뀌면 새 ask로 묻는다', () => {
    const t = setup()
    readDone()
    readDone(D1, [...A1, appt('ap-3', '가상넷', '1004', 660)])
    expect(t.lists()).toHaveLength(2)
    expect(t.lists()[1]!.appts).toHaveLength(3)
    expect(t.lists()[1]!.ask).toBeGreaterThan(t.lists()[0]!.ask)
  })
})

const SEARCHING = '오래 안 오신 분의 번호를 비트에서 더 찾고 있어요(몇 분 걸릴 수 있어요). 찾으면 빨간 칸이 저절로 채워져요.'
const searching = () => screen.queryAllByRole('status').filter((node) => node.textContent === SEARCHING)
const phones = () =>
  screen
    .queryAllByRole('textbox')
    .filter((input) => / 전화번호$/.test(input.getAttribute('aria-label') ?? ''))
    .map((input) => (input as HTMLInputElement).value)

describe('GcalTool 번호 찾는 중 줄 (AC-9005.10)', () => {
  it('AC-9005.10: 받은 줄을 그리고 장기 미방문이 안 끝났으면 머리 아래에 번호 찾는 중 줄(role=status)이 있고, 끝나면 없다', () => {
    const t = setup({ lapsedSettled: false })
    readDone()
    t.reply({ type: 'gcal-view', ask: t.lists()[0]!.ask, ok: true, view: V1 })
    const line = searching()
    expect(line).toHaveLength(1)
    // 머리 아래, 리비짓 칸 앞(칸 밖)
    expect(panel().queryAllByRole('status').filter((node) => node.textContent === SEARCHING)).toEqual([])
    expect(screen.getByTestId('head').compareDocumentPosition(line[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(line[0]!.compareDocumentPosition(screen.getByRole('region', { name: '리비짓 캘린더용 엑셀' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    t.settle(true)
    expect(searching()).toEqual([])
  })

  it('AC-9005.10: 받기 실패 줄이 있으면 그 뒤에 온다', () => {
    const t = setup({ lapsedSettled: false })
    readDone(D1, A1, { pullCode: 'E-GCAL-PULL', pulledAt: LAST_OK })
    t.reply({ type: 'gcal-view', ask: t.lists()[0]!.ask, ok: true, view: V1 })
    const failed = screen.getByText(PULL_FAILED).closest('[role="alert"]')!
    expect(failed.compareDocumentPosition(searching()[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('AC-9005.10: 몸통이 읽는 중이거나 실패면 번호 찾는 중 줄이 없다', () => {
    const t = setup({ lapsedSettled: false })
    expect(searching()).toEqual([])
    readDone()
    expect(panel().getByRole('status').textContent).toBe(GC_LOADING)
    expect(searching()).toEqual([])
    t.reply({ type: 'gcal-view', ask: t.lists()[0]!.ask, ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    expect(panel().getByRole('alert')).toBeTruthy()
    expect(searching()).toEqual([])
  })

  it('AC-9005.10·AC-9004.5: 장기 미방문이 끝나 Worker가 같은 ask로 다시 보내면 빈 번호가 채워지고, 이미 고친 칸은 그대로다', async () => {
    const t = setup({ lapsedSettled: false })
    readDone()
    const ask = t.lists()[0]!.ask
    const missing: RevisitGcalView = { ...V1, rows: V1.rows.map((r) => ({ ...r, phone: '' })) }
    t.reply({ type: 'gcal-view', ask, ok: true, view: missing })
    expect(phones()).toEqual(['', ''])
    expect(panel().getAllByText('번호 못 찾음')).toHaveLength(2)
    // 원장이 첫 줄 번호를 먼저 쳤다
    const first = screen.getAllByRole('textbox').find((input) => / 전화번호$/.test(input.getAttribute('aria-label') ?? ''))!
    fireEvent.change(first, { target: { value: '010-9999-0001' } })
    t.settle(true)
    t.reply({ type: 'gcal-view', ask, ok: true, view: V1 })
    expect(phones()).toEqual(['010-9999-0001', '01000001002'])
    expect(panel().queryByText('번호 못 찾음')).toBeNull()
    expect(searching()).toEqual([])
  })

  it('AC-9005.10: 번호 찾는 중 줄이 있어도 받기 단추는 막히지 않는다', () => {
    const t = setup({ lapsedSettled: false })
    readDone()
    t.reply({ type: 'gcal-view', ask: t.lists()[0]!.ask, ok: true, view: V1 })
    expect(searching()).toHaveLength(1)
    expect(panel().getByRole('button', { name: '리비짓 양식으로 받기' }).getAttribute('aria-disabled')).toBeNull()
  })
})

describe('GcalTool 실패 (AC-9002.6·AC-9005.9)', () => {
  it('AC-9002.6·AC-9005.9: 예약 줄 읽기가 실패하면 실패 상자이고 [다시 불러오기]는 다시 받고 읽는다(훅 retry). 넣을 날짜 줄은 그대로다', async () => {
    const t = setup()
    set({ phase: 'failed', appts: null, day: D1, pulling: false })
    const alert = panel().getByRole('alert')
    expect(alert.textContent).toContain(GC_FAILED)
    expect(panel().getByText(/^넣을 날짜/, { selector: 'span' })).toBeTruthy()
    expect(t.lists()).toEqual([])
    await t.user.click(within(alert).getByRole('button', { name: '다시 불러오기' }))
    expect(gc.retry).toHaveBeenCalledTimes(1)
  })

  it('AC-9002.6: Worker가 줄을 거절하면(ok:false) 실패 상자이고 오류 번호·글은 보이지 않는다. [다시 불러오기]는 retry이고 새 줄을 다시 묻는다', async () => {
    const t = setup()
    readDone()
    t.reply({ type: 'gcal-view', ask: t.lists()[0]!.ask, ok: false, code: 'E-BRIDGE-REJECTED' })
    const alert = panel().getByRole('alert')
    expect(alert.textContent).toContain(GC_FAILED)
    expect(document.body.textContent).not.toContain('E-BRIDGE-REJECTED')
    await t.user.click(within(alert).getByRole('button', { name: '다시 불러오기' }))
    expect(gc.retry).toHaveBeenCalledTimes(1)
    set({ phase: 'loading', appts: null, day: null, pulling: true })
    expect(panel().getByRole('status').textContent).toBe(GC_LOADING)
    readDone(D1, [...A1])
    expect(t.lists()).toHaveLength(2)
    t.reply({ type: 'gcal-view', ask: t.lists()[1]!.ask, ok: true, view: V1 })
    expect(names()).toEqual(['가상하나', '가상둘'])
  })

  it('AC-9005.9: 다른 도구 답(filtered·excel·marked)과 늦은 다른 ask 거절은 몸통을 바꾸지 않는다', () => {
    const t = setup()
    readDone()
    const ask = t.lists()[0]!.ask
    t.reply({ type: 'gcal-view', ask: ask + 100, ok: false, code: 'E-BRIDGE-REJECTED' })
    t.reply({ type: 'marked', key: 'v|g|20261203|1001', ok: true, counts: null })
    expect(panel().getByRole('status').textContent).toBe(GC_LOADING)
    t.reply({ type: 'gcal-view', ask, ok: true, view: V1 })
    expect(names()).toEqual(['가상하나', '가상둘'])
  })
})

describe('GcalTool 리비짓 칸 (AC-9005.1·AC-9005.8)', () => {
  it('AC-9005.1: 칸은 늘 펼쳐져 있고 [닫기]가 없다', () => {
    setup()
    readDone()
    expect(panel().queryByRole('button', { name: '닫기' })).toBeNull()
    expect(screen.getByRole('region', { name: '리비짓 캘린더용 엑셀' }).hidden).toBe(false)
  })

  it('AC-9005.8: 표시를 못 불러온 보기 모양(marksLoaded 거짓)이면 ‘아직 안 넣은 분만’을 쓸 수 없다', () => {
    const t = setup()
    readDone()
    t.reply({ type: 'gcal-view', ask: t.lists()[0]!.ask, ok: true, view: { ...V1, marksLoaded: false } })
    const unsent = screen.getByRole('checkbox', { name: '아직 안 넣은 분만' })
    expect(unsent.getAttribute('aria-disabled')).toBe('true')
  })

  it('AC-9005.8: [리비짓 양식으로 받기]는 넣을 날짜의 gcal 받기를 Worker에 보낸다', async () => {
    const t = setup()
    readDone()
    t.reply({ type: 'gcal-view', ask: t.lists()[0]!.ask, ok: true, view: V1 })
    await t.user.click(panel().getByRole('button', { name: '리비짓 양식으로 받기' }))
    const sent = t.posted.filter((m) => m.type === 'revisit-excel')
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ tool: 'gcal', day: D1 })
  })
})
