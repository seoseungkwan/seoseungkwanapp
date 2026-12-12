// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import type { FollowupFilters, RecallFilters } from '@/types/patients'
import type { CopyNotice } from './CopyButton'
import { ExcelButton, KakaoButton, RevisitButton } from './ExcelButton'
import type { ToolReply, ToolRequest } from './usePatientsWorker'

// [엑셀로 받기] 한 부품(spec patients-excel AC-9601.1~9601.4, design.md 3-5). 지금 고르기를 실어 Worker에 파일을 달라고 하고(excel),
// 같은 tool·ask 답만 받아 saveFile로 그 PC에 내려받는다. 결과는 onResult로 넘겨 도구의 알림 줄이 그린다. 바이트는 지어낸 것이다

const saved = vi.hoisted(() => ({ calls: [] as { bytes: ArrayBuffer; name: string }[] }))
vi.mock('./saveFile', () => ({
  saveFile: (bytes: ArrayBuffer, name: string) => {
    saved.calls.push({ bytes, name })
  },
}))

const FU_FILTERS: FollowupFilters = { kind: '', from: '2026-12-02', to: '2026-12-02', includeCond: false, includePast: false }
const RC_FILTERS: RecallFilters = { from: '2026-12-01', to: '2026-12-31', overdue: true }
const DONE = '엑셀로 받았어요 · 3명'
const FAILED = (code: string) => `엑셀 파일을 만들지 못했어요. 다시 눌러 주세요. 오류 번호 ${code}`

type Excel = Extract<ToolRequest, { type: 'excel' }>

function setup(options: { disabled?: boolean; tool?: 'followup' | 'recall' } = {}) {
  const listeners = new Set<(message: ToolReply) => void>()
  const posted: ToolRequest[] = []
  const results: CopyNotice[] = []
  const post = (message: ToolRequest) => void posted.push(message)
  const listen = (listener: (message: ToolReply) => void) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }
  const onResult = (notice: CopyNotice) => void results.push(notice)
  const element = (disabled: boolean) =>
    options.tool === 'recall' ? (
      <ExcelButton tool="recall" filters={RC_FILTERS} disabled={disabled} post={post} listen={listen} onResult={onResult} />
    ) : (
      <ExcelButton tool="followup" filters={FU_FILTERS} disabled={disabled} post={post} listen={listen} onResult={onResult} />
    )
  const utils = render(element(options.disabled ?? false))
  const excels = () => posted.flatMap((m) => (m.type === 'excel' ? [m as Excel] : []))
  return {
    ...utils,
    posted,
    results,
    excels,
    listeners,
    send: (message: ToolReply) => act(() => listeners.forEach((listener) => listener(message))),
    setDisabled: (disabled: boolean) => utils.rerender(element(disabled)),
  }
}

const excelButton = () => screen.getByRole('button', { name: '엑셀로 받기' })
const bytes = () => new Uint8Array([1, 2, 3]).buffer

beforeEach(() => {
  saved.calls = []
})
afterEach(cleanup)

describe('ExcelButton: 모양 (AC-9601.1)', () => {
  it('AC-9601.1 글은 [엑셀로 받기]이고 내려받기 그림(download)을 앞에 둔다', () => {
    setup()
    const svg = excelButton().querySelector('svg')
    const { container } = render(<Icon name="download" />)
    expect(svg?.innerHTML).toBe(container.querySelector('svg')?.innerHTML)
    expect(excelButton().textContent).toBe('엑셀로 받기')
  })

  it('AC-9603.2 [리비짓 캘린더용 엑셀]은 달력 그림(cal)과 aria-expanded이고 누르면 onToggle', async () => {
    const user = userEvent.setup()
    const onToggle = vi.fn()
    const { rerender, container } = render(<RevisitButton open={false} onToggle={onToggle} />)
    const button = screen.getByRole('button', { name: '리비짓 캘린더용 엑셀' })
    expect(button.getAttribute('aria-expanded')).toBe('false')
    const cal = render(<Icon name="cal" />).container.querySelector('svg')
    expect(container.querySelector('svg')?.innerHTML).toBe(cal?.innerHTML)
    await user.click(button)
    expect(onToggle).toHaveBeenCalledTimes(1)
    rerender(<RevisitButton open onToggle={onToggle} />)
    expect(screen.getByRole('button', { name: '리비짓 캘린더용 엑셀' }).getAttribute('aria-expanded')).toBe('true')
  })
})

describe('ExcelButton: 막힘 (AC-9601.2)', () => {
  it('AC-9601.2 disabled면 aria-disabled이고 눌러도 Worker에 보내지 않는다', async () => {
    const user = userEvent.setup()
    const t = setup({ disabled: true })
    expect(excelButton().getAttribute('aria-disabled')).toBe('true')
    await user.click(excelButton())
    expect(t.excels()).toEqual([])
    expect(t.results).toEqual([])
  })

  it('AC-9601.2 막힘이 풀리면 aria-disabled가 없다', () => {
    const t = setup({ disabled: true })
    t.setDisabled(false)
    expect(excelButton().getAttribute('aria-disabled')).toBeNull()
  })
})

describe('ExcelButton: 받기 (AC-9601.3·9601.4)', () => {
  it('AC-9601.3 누르면 지금 고르기를 실은 excel 하나를 보내고, 답을 기다리는 동안 aria-disabled라 다시 눌러도 보내지 않는다', async () => {
    const user = userEvent.setup()
    const t = setup()
    await user.click(excelButton())
    expect(t.excels()).toHaveLength(1)
    const [sent] = t.excels()
    expect(sent).toEqual({ type: 'excel', ask: sent!.ask, tool: 'followup', filters: FU_FILTERS })
    expect(Number.isInteger(sent!.ask)).toBe(true)
    expect(excelButton().getAttribute('aria-disabled')).toBe('true')
    await user.click(excelButton())
    expect(t.excels()).toHaveLength(1)
  })

  it('AC-9601.3 같은 tool·ask 답(ok)이면 그 바이트·파일 이름으로 내려받고 `엑셀로 받았어요 · N명`(N = 파일 줄 수)을 넘긴 뒤 다시 누를 수 있다', async () => {
    const user = userEvent.setup()
    const t = setup()
    await user.click(excelButton())
    const { ask } = t.excels()[0]!
    const file = bytes()
    t.send({ type: 'excel', ask, tool: 'followup', ok: true, bytes: file, fileName: 'F-U명단_2026-12-02_2026-12-02.xlsx', count: 3 })
    expect(saved.calls).toEqual([{ bytes: file, name: 'F-U명단_2026-12-02_2026-12-02.xlsx' }])
    expect(t.results).toEqual([{ ok: true, text: DONE }])
    expect(excelButton().getAttribute('aria-disabled')).toBeNull()
    await user.click(excelButton())
    expect(t.excels()).toHaveLength(2)
    expect(t.excels()[1]!.ask).not.toBe(ask)
  })

  it('AC-9601.3 다른 ask·다른 tool(리비짓 파일 포함)·filtered·marked 답은 받지 않는다(기다림 그대로)', async () => {
    const user = userEvent.setup()
    const t = setup()
    await user.click(excelButton())
    const { ask } = t.excels()[0]!
    t.send({ type: 'excel', ask: ask + 1000, tool: 'followup', ok: true, bytes: bytes(), fileName: 'x.xlsx', count: 1 })
    t.send({ type: 'excel', ask, tool: 'recall', ok: true, bytes: bytes(), fileName: 'x.xlsx', count: 1 })
    t.send({ type: 'excel', ask, tool: 'revisit-followup', ok: true, bytes: bytes(), fileName: 'x.xlsx', count: 1 })
    t.send({ type: 'filtered', tool: 'followup', rows: [], undecided: [], copy: { list: '', listWithDate: '' } })
    t.send({ type: 'marked', key: 'v|f|1', ok: true, counts: null })
    expect(saved.calls).toEqual([])
    expect(t.results).toEqual([])
    expect(excelButton().getAttribute('aria-disabled')).toBe('true')
  })

  it('AC-9601.3 묻지 않은 답(누르기 전·이미 받은 뒤 같은 답)은 내려받지 않는다', async () => {
    const user = userEvent.setup()
    const t = setup()
    t.send({ type: 'excel', ask: 1, tool: 'followup', ok: true, bytes: bytes(), fileName: 'x.xlsx', count: 1 })
    expect(saved.calls).toEqual([])
    await user.click(excelButton())
    const { ask } = t.excels()[0]!
    const answer = { type: 'excel' as const, ask, tool: 'followup' as const, ok: true as const, bytes: bytes(), fileName: 'y.xlsx', count: 2 }
    t.send(answer)
    t.send(answer)
    expect(saved.calls).toHaveLength(1)
    expect(t.results).toHaveLength(1)
  })

  it('AC-9601.4 ok 거짓이면 내려받지 않고 `엑셀 파일을 만들지 못했어요. 다시 눌러 주세요. 오류 번호 {번호}`를 넘기고 다시 누를 수 있다', async () => {
    const user = userEvent.setup()
    const t = setup({ tool: 'recall' })
    await user.click(excelButton())
    const { ask } = t.excels()[0]!
    expect(t.excels()[0]).toEqual({ type: 'excel', ask, tool: 'recall', filters: RC_FILTERS })
    t.send({ type: 'excel', ask, tool: 'recall', ok: false, code: 'E-PATIENTS-EXCEL' })
    expect(saved.calls).toEqual([])
    expect(t.results).toEqual([{ ok: false, text: FAILED('E-PATIENTS-EXCEL') }])
    expect(excelButton().getAttribute('aria-disabled')).toBeNull()
  })

  it('AC-9601.4 답의 번호를 그대로 싣고, 번호가 비었으면 E-PATIENTS-EXCEL이다', async () => {
    const user = userEvent.setup()
    const t = setup()
    await user.click(excelButton())
    t.send({ type: 'excel', ask: t.excels()[0]!.ask, tool: 'followup', ok: false, code: 'E-HELPER-NEW' })
    await user.click(excelButton())
    t.send({ type: 'excel', ask: t.excels()[1]!.ask, tool: 'followup', ok: false, code: '' })
    expect(t.results).toEqual([
      { ok: false, text: FAILED('E-HELPER-NEW') },
      { ok: false, text: FAILED('E-PATIENTS-EXCEL') },
    ])
  })

  it('AC-9608.1 화면을 떠나면 듣기를 멈춘다', () => {
    const t = setup()
    expect(t.listeners.size).toBe(1)
    t.unmount()
    expect(t.listeners.size).toBe(0)
  })
})

describe('KakaoButton: 환자 탭 [카톡 보내기] (spec kakao-alimtalk AC-11317.1)', () => {
  it('AC-11317.1 파란 작은 단추이고 펼침(aria-expanded)을 알리며 누르면 onToggle을 부른다', async () => {
    const user = userEvent.setup()
    const onToggle = vi.fn()
    const { rerender, container } = render(<KakaoButton open={false} onToggle={onToggle} />)
    const button = screen.getByRole('button', { name: '카톡 보내기' })
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(button.className).toBe(ds.button.primarySmall)
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    await user.click(button)
    expect(onToggle).toHaveBeenCalledTimes(1)
    rerender(<KakaoButton open onToggle={onToggle} />)
    expect(screen.getByRole('button', { name: '카톡 보내기' }).getAttribute('aria-expanded')).toBe('true')
  })
})
