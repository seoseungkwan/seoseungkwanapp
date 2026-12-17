// @vitest-environment jsdom
// '통보 받았을 때' 칸(specs/audit-ready REQ-15307). 저장은 DocsTab.test.tsx가 보고 여기서는 바꾼 값만 본다
import { useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_PREP } from '@/lib/audit/prep'
import type { AuditPrep } from '@/types/auditPrep'
import { NoticeTab } from './NoticeTab'

afterEach(cleanup)

const TODAY = '2026-12-17'
let now: AuditPrep | null = null
const go = vi.fn()
function Screen({ start }: { start: AuditPrep | null }) {
  const [prep, setPrep] = useState(start)
  now = prep
  return <NoticeTab prep={{ prep, code: null, change: (next) => setPrep((value) => value && next(value)), retry: () => {} }} today={TODAY} go={go} />
}
const open = (start: AuditPrep | null = EMPTY_PREP) => {
  go.mockClear()
  return render(<Screen start={start} />)
}
const put = (name: string, value: string) => {
  const input = screen.getByLabelText<HTMLInputElement>(name)
  fireEvent.change(input, { target: { value } })
  fireEvent.blur(input)
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const box = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name })

describe('통보 받았을 때', () => {
  it('AC-15307.1: 현지조사는 조사 시작하는 날까지 남은 날을 보인다', () => {
    open()
    expect(screen.queryByText(/조사까지/)).toBeNull()
    put('전화 · 팩스 받은 날', TODAY)
    put('조사 시작하는 날', '2026-12-24')
    expect(screen.getByText('조사까지 7일')).toBeTruthy()
    expect(now?.notice.field).toMatchObject({ got: TODAY, start: '2026-12-24' })
    put('조사 시작하는 날', TODAY)
    expect(screen.getByText('오늘 조사를 시작해요')).toBeTruthy()
    put('조사 시작하는 날', '2026-12-15')
    expect(screen.getByText('조사를 시작한 지 2일 지났어요')).toBeTruthy()
  })

  it('AC-15307.1: 자율점검은 받은 날에 30일을 더한 날을 낼 기한으로 보인다', () => {
    open()
    press('자율점검')
    expect(screen.queryByText(/까지 내기/)).toBeNull()
    put('통보서 받은 날', TODAY)
    expect(screen.getByText('1월 16일까지 내기 (30일)')).toBeTruthy()
    expect(now?.notice).toMatchObject({ kind: 'self', self: { got: TODAY } })
  })

  it('AC-15307.2: 할 일 체크는 통보 종류마다 따로 남는다', () => {
    open()
    fireEvent.click(box('팩스로 온 통지서 읽기'))
    expect(box('팩스로 온 통지서 읽기').checked).toBe(true)
    press('자율점검')
    expect(screen.getAllByRole<HTMLInputElement>('checkbox').some((item) => item.checked)).toBe(false)
    fireEvent.click(box('통보서에서 항목과 기간 확인하기'))
    expect(now?.notice.field.done).toHaveLength(1)
    expect(now?.notice.self.done).toHaveLength(1)
    press('현지조사(실사)')
    expect(box('팩스로 온 통지서 읽기').checked).toBe(true)
    fireEvent.click(box('팩스로 온 통지서 읽기'))
    expect(now?.notice.field.done).toEqual([])
  })

  it('AC-15307.2: 저장해 둔 값으로 열면 그대로 나오고, 아직 못 읽었으면 적지 못한다', () => {
    const { unmount } = open({ ...EMPTY_PREP, notice: { kind: 'self', field: EMPTY_PREP.notice.field, self: { got: TODAY, item: '국소마취제 구입 · 청구 불일치', done: [] } } })
    expect(screen.getByRole('button', { name: '자율점검' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByLabelText<HTMLInputElement>('점검할 항목').value).toBe('국소마취제 구입 · 청구 불일치')
    unmount()
    open(null)
    expect(screen.getAllByRole<HTMLInputElement>('checkbox').every((item) => item.disabled)).toBe(true)
    expect(screen.getByLabelText<HTMLInputElement>('조사 시작하는 날').disabled).toBe(true)
  })

  it('AC-15307.3: [그 기간 살펴보기]는 적은 기간으로 위험한 곳을 연다', () => {
    open()
    press('그 기간 살펴보기')
    expect(go).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/조사하는 진료 기간을 먼저 적어 주세요/)
    put('조사하는 진료 기간 첫 달', '2026-06')
    put('조사하는 진료 기간 끝 달', '2026-11')
    expect(screen.queryByRole('alert')).toBeNull()
    press('그 기간 살펴보기')
    expect(go).toHaveBeenCalledExactlyOnceWith('risk', { from: '2026-06', to: '2026-11' })
  })

  it('AC-15307.3: 36달을 넘거나 거꾸로 적은 기간은 열지 않고 알린다', () => {
    open()
    put('조사하는 진료 기간 첫 달', '2023-10')
    put('조사하는 진료 기간 끝 달', '2026-11')
    expect(screen.getByRole('alert').textContent).toMatch(/36달/)
    press('그 기간 살펴보기')
    put('조사하는 진료 기간 끝 달', '2023-09')
    expect(screen.getByRole('alert').textContent).toMatch(/첫 달/)
    press('그 기간 살펴보기')
    expect(go).not.toHaveBeenCalled()
  })

  it('AC-15307.3: 다른 단추는 주소록 · 서류 · 주사약 칸으로 간다', () => {
    open()
    expect(screen.getByRole('link', { name: '주소록 열기' }).getAttribute('href')).toBe('/contacts')
    press('서류 챙기기')
    expect(go).toHaveBeenLastCalledWith('docs')
    press('자율점검')
    press('주사약 맞추기')
    expect(go).toHaveBeenLastCalledWith('drug')
  })

  it('AC-15307.4: 하지 말 것 셋 · 근거 지침 · 변호사 글이 늘 보이고 차트를 고치게 돕는 단추가 없다', () => {
    for (const start of [EMPTY_PREP, null, { ...EMPTY_PREP, notice: { ...EMPTY_PREP.notice, kind: 'self' as const } }]) {
      open(start)
      for (const text of ['차트나 장부를 고치거나 지우기', '조사를 막거나 자리를 피하기', '읽지 않고 확인서에 서명하기']) expect(screen.getByText(text)).toBeTruthy()
      expect(screen.getByText(/^근거: .*현지조사 지침\(2026년 10월\)/)).toBeTruthy()
      expect(screen.getByText(/실제 대응은 변호사와 정하세요/)).toBeTruthy()
      for (const button of [...screen.getAllByRole('button'), ...screen.queryAllByRole('link')]) expect(button.textContent).not.toMatch(/차트|고치|수정|지우/)
      cleanup()
    }
  })

  it("AC-15306.3: '점검할 항목'에 전화 · 주민번호 · 메일 모양이 들면 저장하지 않고 그 칸에 알린다", () => {
    open({ ...EMPTY_PREP, notice: { ...EMPTY_PREP.notice, kind: 'self' } })
    expect(screen.getByLabelText<HTMLInputElement>('점검할 항목').maxLength).toBe(100)
    put('점검할 항목', '900101-1234567')
    expect(screen.getByRole('alert').textContent).toMatch(/전화번호 · 주민번호 · 메일/)
    expect(now?.notice.self.item).toBe('')
    put('점검할 항목', '국소마취제 구입 · 청구 불일치')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(now?.notice.self.item).toBe('국소마취제 구입 · 청구 불일치')
  })
})
