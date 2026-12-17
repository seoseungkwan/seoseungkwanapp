// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuditView } from '@/types/audit'
import { ReportDialog } from './ReportDialog'

const view: AuditView = {
  months: ['2026-11', '2026-10'].map((month) => ({ month, state: 'done', visits: 10 })),
  ran: [],
  groups: [
    { ruleId: 'IJ-08', title: '규칙표 이름', message: '', basis: [], grade: '확인필요', kind: 'self', total: 2, months: { '2026-11': 1, '2026-10': 1 }, last: '2026-11', rows: [{ key: 'IJ-08|가상0001|2026-11-03', date: '2026-11-03', chart: '가상0001', name: '가상환자', detail: '걸린 내용' }] },
  ],
  drugs: [],
  purchase: { files: [], months: [], loose: 0 },
}
const marks = new Map([['IJ-08|가상0001|2026-11-03', 'wrong' as const], ['IJ-08|가상0002|2026-10-07', 'wrong' as const]])
const open = () => {
  const props = { onExcel: vi.fn(), onClose: vi.fn() }
  const { container } = render(<ReportDialog view={view} marks={marks} saving={false} excelCode={null} {...props} />)
  return { ...props, container, dialog: within(screen.getByRole('dialog', { name: '자진신고서 만들기' })), paper: container.ownerDocument.querySelector('[data-print-audit-report]') as HTMLElement }
}
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('자진신고서 창', () => {
  it('AC-15304.1: 서식 제15호의 네 칸이 채워져 있고, 고치면 종이에도 그대로 나온다. 이름 · 차트번호는 없다', async () => {
    const user = userEvent.setup()
    const { dialog, paper } = open()
    expect((dialog.getByLabelText('신고 항목') as HTMLInputElement).value).toBe('주사료')
    expect((dialog.getByLabelText('신고 대상기간') as HTMLInputElement).value).toBe('2026년 10월 ~ 2026년 11월')
    expect((dialog.getByLabelText('부당청구 내용') as HTMLTextAreaElement).value).toContain('2건')
    expect((dialog.getByLabelText('붙임') as HTMLInputElement).value).toContain('세부내역')
    await user.clear(dialog.getByLabelText('신고 항목'))
    await user.type(dialog.getByLabelText('신고 항목'), '주사료와 재료대')
    expect(paper.textContent).toContain('주사료와 재료대')
    for (const blank of ['요양기관기호', '신고인', '연락처']) expect(paper.textContent).toContain(blank)
    expect(paper.textContent).not.toMatch(/가상/)
    expect(document.body.textContent).not.toMatch(/가상환자|가상000/)
  })

  it('AC-15304.2: 확인 둘을 모두 체크해야 [인쇄]를 누를 수 있다. 거짓 청구는 면제되지 않고 돈은 돌려줘야 한다고 적는다', async () => {
    const user = userEvent.setup()
    const print = vi.fn()
    vi.stubGlobal('print', print)
    const { dialog } = open()
    const button = dialog.getByRole('button', { name: '인쇄' }) as HTMLButtonElement
    const checks = dialog.getAllByRole('checkbox')
    expect(checks).toHaveLength(2)
    expect(button.disabled).toBe(true)
    await user.click(checks[0])
    expect(button.disabled).toBe(true)
    await user.click(checks[1])
    expect(button.disabled).toBe(false)
    await user.click(button)
    expect(print).toHaveBeenCalledTimes(1)
    expect(dialog.getByText(/잘못 받은 돈은 돌려줘야 하고.*거짓으로 청구한 것은 면제되지 않아요/)).toBeTruthy()
    vi.unstubAllGlobals()
  })

  it('AC-15304.3: [세부내역 엑셀]을 받을 수 있고, 웹앱이 대신 보내지 않는다고 적는다', async () => {
    const user = userEvent.setup()
    const { dialog, onExcel, onClose } = open()
    await user.click(dialog.getByRole('button', { name: '세부내역 엑셀' }))
    expect(onExcel).toHaveBeenCalledTimes(1)
    expect(dialog.getByText(/웹앱은 어디에도 보내지 않아요/)).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
