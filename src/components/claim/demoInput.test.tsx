// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DemoContext } from '@/components/demo/useDemo'
import { BridgeError } from '@/lib/bridge/protocol'
import type { InputResultView, MemoScreenView, MemoTableRow, PrecheckFromScreen, PrecheckToScreen, TargetRow } from '@/types/precheck'
import { claimChannel } from './claimLoad'
import { MemoPanel } from './memo/MemoPanel'

// 체험판의 [비트에 입력] 막기(specs/demo AC-14005.2). 입력을 시작하는 일곱 길이 모두 MemoPanel의 start 하나로 모인다.
// 가짜 Worker(비트 메모 다시 읽기는 늘 거절)로 일곱 길을 다 그려 놓고, 체험이면 하나도 시작되지 않고 체험이 아니면 지금 그대로 시작되는지 본다

vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))

const NOTE = '체험판에서는 비트에 넣지 않아요.'
const PERIOD = { from: '2026-12-11', to: '2026-12-14' }
const row = (key: string): TargetRow => ({ key, date: PERIOD.to, text: `◈가상 메모 ${key}`, hasMemo: true, unfinished: false, compare: '비트에 없음', chart: `9${key}`, name: `가상환자${key}`, rx: ['LA358'], rxNames: ['가상시술 가'], warned: false, chartLines: [{ kind: 'subj', text: '가상 증상' }], rxRows: [{ kind: 'proc', code: 'LA358', name: '가상시술 가', short: '', qty: 1, benefit: true }], sameDay: 1, foundByPc: false, chip: '새 메모', done: false })
const tableRow = (key: string): MemoTableRow => ({ key, date: PERIOD.to, text: `◈가상 메모 ${key}`, hasMemo: true, unfinished: false, compare: '비트에 없음', chart: `9${key}`, name: `가상환자${key}`, rxNames: ['가상시술 가'], edited: false, missing: [], done: false, unsaved: false, afterEntry: false })
const VIEW: MemoScreenView = {
  period: PERIOD,
  memoBlocked: null,
  noAsk: false,
  targets: { problem: null, range: PERIOD, code: null, batch: [row('a'), row('b')], left: [], chips: [], typedOverChip: false, replacing: 0 },
  table: [tableRow('a'), tableRow('b')],
  stuck: null,
  bit: { has: true, count: 2, period: PERIOD },
}
const STUCK: MemoScreenView = {
  ...VIEW,
  targets: { ...VIEW.targets, left: [{ reason: 'held', rows: [row('h')] }] },
  stuck: { people: [{ key: 's', state: 'known', date: PERIOD.to, month: '2026-12', name: '가상환자쓰다', chart: '9001', rxNames: ['가상시술 가'], reason: null, text: '글', sameDay: 1 }], canContinue: true, canByHand: true, big: true, loadRange: null, note: null },
}
const MARKED: MemoScreenView = { ...VIEW, targets: { ...VIEW.targets, left: [{ reason: 'mark', rows: [row('m')] }] } }
const RESULT: InputResultView = {
  status: 'stopped',
  code: null,
  reason: null,
  fields: [],
  done: [],
  check: [],
  skipped: [{ key: 'a', chart: '9a', date: PERIOD.to, name: '가상환자a', reason: '비트 화면이 열려 있음' } as InputResultView['skipped'][number]],
  uncounted: 0,
  retry: 1,
  entered: 0,
  left: 1,
  firstNoAsk: null,
}

async function open(demo: boolean, view: MemoScreenView = VIEW, result: InputResultView | null = null) {
  const posted: PrecheckFromScreen[] = []
  const listeners = new Set<(event: { data: PrecheckToScreen }) => void>()
  const worker = {
    postMessage(message: unknown) {
      const m = message as PrecheckFromScreen
      posted.push(m)
      if (m.type === 'memoView') queueMicrotask(() => listeners.forEach((fn) => fn({ data: { type: 'memoView', ask: m.ask, ok: true, view } })))
    },
    addEventListener(type: string, fn: never) {
      if (type === 'message') listeners.add(fn)
    },
  }
  const channel = claimChannel(worker as never)
  if (result) channel.keepMemo({ result, bit: null })
  render(
    <DemoContext.Provider value={demo}>
      <MemoPanel channel={channel} stream={() => Promise.reject(new BridgeError('E-BRIDGE-REJECTED'))} load={1} check={1} visible={PERIOD} loadedAt="2026-12-14T09:00:00+09:00" memoBlocked={null} settingsStale={false} storeStuck={false} onStoreStuck={vi.fn()} checkFresh={() => Promise.resolve(true)} onLoadRange={vi.fn()} onReload={vi.fn()} />
    </DemoContext.Provider>,
  )
  await act(async () => {})
  /** 단추를 누르고(막혀 있으면 막힌 채) 시작한 길을 돌려준다 */
  const press = async (button: HTMLElement) => {
    await userEvent.click(button)
    await act(async () => {})
    return posted.flatMap((m) => (m.type === 'buildInputBatch' ? [m.what] : []))
  }
  return { posted, press }
}
const button = (name: string | RegExp, root: HTMLElement = document.body) => within(root).getByRole('button', { name }) as HTMLButtonElement
const MAIN = '비트에 입력 (2명)'

afterEach(cleanup)

describe('AC-14005.2 체험판의 [비트에 입력]', () => {
  it('AC-14005.2: 단추는 보이지만 누를 수 없고 곁에 까닭이 있다. 눌러도 아무것도 시작되지 않는다', async () => {
    const { press } = await open(true)
    const main = button(MAIN)
    expect(main.disabled).toBe(true)
    const tools = screen.getByRole('region', { name: '입력 도구' })
    expect(within(tools).getByText(NOTE)).toBeTruthy()
    expect(tools.contains(main)).toBe(true)
    expect(screen.queryByText(/확인 창이 떠요/)).toBeNull()
    expect(await press(main)).toEqual([])
  })

  it('AC-14005.2: 확인 표시가 남은 메모가 있어도 [빼고 입력] 창이 열리지 않는다', async () => {
    const { press } = await open(true, MARKED)
    expect(await press(button(MAIN))).toEqual([])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('AC-14005.2: 쓰다 멈춘 사람 · 지난번 건너뜀 · 입력 결과의 다시 넣기도 모두 막힌다', async () => {
    const stuck = await open(true, STUCK)
    await userEvent.click(button(/가상환자h/))
    for (const name of ['이어서 입력', '직접 확인했어요', '다시 하기 (1명)']) {
      expect([name, button(name).disabled]).toEqual([name, true])
      expect(await stuck.press(button(name))).toEqual([])
    }
    cleanup()
    const after = await open(true, VIEW, RESULT)
    for (const name of ['이어서 하기', /^다시 하기/]) {
      expect(button(name).disabled).toBe(true)
      expect(await after.press(button(name))).toEqual([])
    }
  })

  it('AC-14005.2: 메모 보기 · 앞뒤 사람 · 고치기 · 복사는 그대로 된다', async () => {
    const { posted } = await open(true)
    const detail = screen.getByRole('region', { name: '고른 환자 메모' })
    expect(within(detail).getByRole('heading', { level: 3 }).textContent).toContain('가상환자a')
    expect(button(/복사\(완료\)/, detail).disabled).toBe(false)
    await userEvent.keyboard('{ArrowDown}')
    expect(within(detail).getByRole('heading', { level: 3 }).textContent).toContain('가상환자b')
    await userEvent.click(within(detail).getByRole('group', { name: '우리 메모' }).querySelector('p')!)
    await userEvent.type(within(detail).getByRole('textbox', { name: '가상환자b 우리 메모 고치기' }), ' 더 적음')
    await userEvent.click(within(detail).getByRole('heading', { level: 3 })) // 칸 밖을 누르면 저장한다
    await waitFor(() => expect(posted.filter((m) => m.type === 'editMemo')).toEqual([{ type: 'editMemo', visitKey: 'b', text: '◈가상 메모 b 더 적음' }]))
  })
})

describe('AC-14005.2 체험이 아닐 때', () => {
  it('AC-14005.2: [비트에 입력]과 곁의 글이 지금 그대로이고 누르면 시작한다', async () => {
    const { press } = await open(false)
    expect(screen.queryByText(NOTE)).toBeNull()
    expect(screen.getByText('누르면 PC 화면에 확인 창이 떠요. 거기서 [확인]을 눌러야 들어가요.')).toBeTruthy()
    expect(await press(button(MAIN))).toEqual(['selection'])
  })

  it('AC-14005.2: 나머지 여섯 길도 그대로 시작한다', async () => {
    const marked = await open(false, MARKED)
    expect(await marked.press(button(MAIN))).toEqual([])
    expect(await marked.press(button(/^빼고 2명 입력/, screen.getByRole('dialog')))).toEqual(['selection'])
    for (const [view, result, name, what] of [
      [STUCK, null, '이어서 입력', 'continueStuck'],
      [STUCK, null, '직접 확인했어요', 'byHand'],
      [STUCK, null, '다시 하기 (1명)', 'held'],
      [VIEW, RESULT, /^다시 하기/, 'retry'],
      [VIEW, RESULT, '이어서 하기', 'resume'],
    ] as const) {
      cleanup()
      const { press } = await open(false, view, result)
      if (what === 'held') await userEvent.click(button(/가상환자h/))
      expect(await press(button(name))).toEqual([what])
    }
  })
})
