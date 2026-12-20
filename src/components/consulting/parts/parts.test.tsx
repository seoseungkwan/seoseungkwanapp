// @vitest-environment jsdom
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import { makeFacts, makeInput, makeSeries } from '@/lib/consulting/fixtures'
import { ConsultPrivacyError } from '@/lib/storage/consultingNotes'
import type { Clinic, Signal } from '@/types/consulting'
import { ConsultingProvider, useConsulting } from '../provider'
import { fakeStore } from '../testStore'
import { BasisTag, ChangeText, Kpi, MetricKpi, Panel, SignalItem, StatusBadge } from './cards'
import { ClinicGate, LoadState } from './LoadState'
import { DataTable, ScreenTable } from './DataTable'
import { NumberField, TextField, useSave } from './fields'
import { Dialog } from './Dialog'
import { GoLink } from './GoLink'
import { ClinicPicker, PeriodPicker } from './pickers'

configure({ asyncUtilTimeout: 20_000 }) // PC가 바쁘면 첫 그림이 1초를 넘는다

const TODAY = '2026-12-13'
const A: Clinic = { id: 'a', name: '가나정형외과', own: true, region: '부산' }
const B: Clinic = { id: 'b', name: '다라통증의학과', own: false, region: '경남' }
const seriesOf = (id: string, from: string) => makeSeries({ id, from, to: addDays(TODAY, -1), day: () => ({ visits: 100, fresh: 10, revenue: 5_000_000 }) })
afterEach(cleanup)

describe('공용 부품', () => {
  it('AC-13209.3: 숫자 칸에 꼬리표와 [?] 설명이 있고, 값이 없으면 –와 까닭이 나온다', () => {
    const input = makeInput({ series: seriesOf('a', '2026-10-01'), facts: makeFacts(), today: TODAY })
    render(<MetricKpi id="revenue" input={input} range={{ from: '2026-11-01', to: '2026-11-30' }} prev={{ from: '2026-10-01', to: '2026-10-31' }} />)
    expect(screen.getByText('실제')).toBeTruthy()
    expect(screen.getByText('1억 2,500만 원')).toBeTruthy()
    expect(screen.getByText('견준 값 1억 2,000만 원')).toBeTruthy()
    const help = screen.getByRole('button', { name: /설명/ })
    expect(help.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(help)
    expect(help.getAttribute('aria-expanded')).toBe('true')
    cleanup()
    render(<MetricKpi id="noshowRate" input={input} range={{ from: '2026-11-01', to: '2026-11-30' }} />)
    expect(screen.getByText('–')).toBeTruthy()
    expect(screen.getByTestId('why').textContent).not.toBe('')
  })
  it('AC-13209.3: 실제·보정·추정 꼬리표 글이 서로 다르다', () => {
    render(<><BasisTag basis="actual" /><BasisTag basis="adjusted" /><BasisTag basis="estimate" /></>)
    for (const name of ['실제', '보정', '추정']) expect(screen.getByText(name)).toBeTruthy()
  })
  it('AC-13210.1: 상태는 색만이 아니라 글로도 나온다', () => {
    render(<><StatusBadge status="danger" /><StatusBadge status="watch" /><StatusBadge status="ok" /><StatusBadge status="none" /></>)
    for (const name of ['위험', '주의', '정상', '자료 없음']) expect(screen.getByText(name)).toBeTruthy()
  })
  it('AC-13205.2: 바뀐 정도는 화살표와 함께 화면 읽기 글로도 좋고 나쁨을 말한다', () => {
    render(<ChangeText change={{ kind: 'rate', value: -8.49, good: false }} />)
    expect(document.body.textContent).toContain('▼ 8.4%')
    expect(document.body.textContent).toContain('나빠짐')
  })
  it('AC-13207.2: 이상 신호에 무엇이·언제부터·근거·기준·여쭤볼 것·제안이 모두 있다', () => {
    const signal: Signal = {
      id: 'revenue', kind: 'revenue', level: 'danger', title: '하루 평균 매출이 줄었어요', detail: '16% 줄었어요.', since: '2026-11-16', evidence: [{ label: '최근 4주', value: '하루 400만 원' }],
      rule: '15% 넘게 줄면 위험이에요', won: 12_340_000, subject: null, seasonal: false, ask: '달라진 것이 있었나요?', tip: '날 수를 먼저 봐요',
    }
    render(<SignalItem signal={signal} open />)
    for (const text of [/하루 평균 매출이 줄었어요/, /위험/, /11월 16일부터/, /최근 4주/, /15% 넘게/, /1,234만 원/, /달라진 것이 있었나요/, /날 수를 먼저/]) expect(screen.getAllByText(text).length).toBeGreaterThan(0)
  })
  it('AC-13209.4: 넓은 표만 표 칸 안에서 옆으로 밀린다', () => {
    const { container } = render(<Panel title="표"><DataTable caption="의원 표" head={['의원', { name: '매출', num: true }]} rows={[{ key: 'a', cells: ['가나', '1억'] }]} /></Panel>)
    expect(container.querySelector('table')?.parentElement?.className).toContain('overflow-x-auto')
    expect(screen.getByText('1억').className).toContain('tabular-nums')
  })
  // 시안 B 칠한 머리 표(ui-mockb AC-17209.1): 화면 표(ScreenTable)는 ds.table 칸을 쓰는데 그 칸은 늘 한 줄(whitespace-nowrap)이다.
  // 글 칸 줄바꿈(wrapText)은 그대로 줄을 바꿔야 긴 위험 설명 · 할 일 글이 표를 옆으로 밀지 않는다. 숫자 칸 · 줄바꿈 없는 표의 글 칸은 지금처럼 한 줄이다
  it.each([
    ['화면 표(ScreenTable)', true],
    ['발표 표(DataTable)', false],
  ])('AC-17209.1: %s — wrapText면 글 칸은 줄을 바꾸고(whitespace-nowrap 없음) 숫자 칸은 한 줄이다. wrapText가 없으면 글 칸도 한 줄이다', (_name, screenMode) => {
    const head = ['할 일', { name: '건수', num: true }]
    const rows = [{ key: 'a', cells: ['가상으로 적은 아주 긴 할 일 설명 글', '12건'] }]
    const cls = (text: string) => screen.getByText(text).className.split(/\s+/)
    const Table = screenMode ? ScreenTable : DataTable
    render(<Table caption="할 일 표" head={head} rows={rows} wrapText />)
    expect(cls('가상으로 적은 아주 긴 할 일 설명 글')).not.toContain('whitespace-nowrap')
    expect(cls('12건')).toEqual(expect.arrayContaining(['whitespace-nowrap', 'tabular-nums', 'text-right']))
    cleanup()
    render(<Table caption="할 일 표" head={head} rows={rows} />)
    expect(cls('가상으로 적은 아주 긴 할 일 설명 글')).toContain('whitespace-nowrap')
    expect(cls('12건')).toContain('whitespace-nowrap')
  })
  it('AC-13209.3: Kpi는 값이 없을 때 0을 쓰지 않는다', () => {
    render(<Kpi label="이익" value={null} why="월세를 몰라요" basis="estimate" />)
    expect(screen.getByText('–')).toBeTruthy()
    expect(screen.getByText('월세를 몰라요')).toBeTruthy()
  })
})

describe('고르기', () => {
  const store = () => fakeStore({ clinics: [A, B], today: TODAY, series: seriesOf })
  it('AC-13209.1: 의원 고르기는 이름·상태와 함께 나오고 찾기가 된다', async () => {
    function Now() {
      return <p data-testid="now">{useConsulting().picked?.name}</p>
    }
    render(<ConsultingProvider today={TODAY} store={store()}><ClinicPicker /><Now /></ConsultingProvider>)
    const open = await screen.findByRole('button', { name: /가나정형외과/ })
    await waitFor(() => expect(open.textContent).toContain('정상'))
    fireEvent.click(open)
    const list = screen.getByRole('listbox')
    expect(within(list).getAllByRole('option')).toHaveLength(2)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '다라' } })
    const [only, ...rest] = within(list).getAllByRole('option')
    expect(rest).toHaveLength(0)
    fireEvent.click(only)
    expect(screen.getByTestId('now').textContent).toBe('다라통증의학과')
    expect(screen.queryByRole('listbox')).toBeNull()
  })
  it('AC-13206.1: 기간 고르기 — 빠른 단추와 견주는 쪽(앞 기간·작년 같은 때·직접)', async () => {
    function Now() {
      const { period } = useConsulting()
      return <p data-testid="now">{`${period.range.from}~${period.range.to} ${period.compare.kind}`}</p>
    }
    render(<ConsultingProvider today={TODAY} store={store()}><PeriodPicker /><Now /></ConsultingProvider>)
    fireEvent.click(screen.getByRole('button', { name: '지난달' }))
    expect(screen.getByTestId('now').textContent).toBe('2026-11-01~2026-11-30 prev')
    fireEvent.change(screen.getByLabelText('견줄 때'), { target: { value: 'yoy' } })
    expect(screen.getByTestId('now').textContent).toContain('yoy')
    fireEvent.change(screen.getByLabelText('첫날'), { target: { value: '2026-11-10' } })
    expect(screen.getByTestId('now').textContent).toContain('2026-11-10~2026-11-30')
  })
})

describe('읽는 중 · 실패 · 없음', () => {
  it('AC-13209.2: 네 상태의 글이 서로 다르고, 일부만 실패하면 나머지와 함께 [다시 불러오기]가 보인다', async () => {
    const seen = new Set<string>()
    const show = async (patch: Partial<Parameters<typeof fakeStore>[0]>, text: RegExp) => {
      render(<ConsultingProvider today={TODAY} store={fakeStore({ clinics: [A, B], today: TODAY, series: seriesOf, ...patch })}><LoadState><p>안쪽</p></LoadState></ConsultingProvider>)
      await screen.findByText(text)
      seen.add(document.body.textContent ?? '')
      cleanup()
    }
    await show({ hold: true }, /불러오는 중/)
    await show({ broken: ['a', 'b'] }, /읽지 못했어요/)
    await show({ broken: ['a', 'b'], missing: true }, /아직 준비되지 않았어요/)
    await show({ clinics: [] }, /승인된 의원이 없어요/)
    await show({ broken: ['b'] }, /안쪽/)
    expect(seen.size).toBe(5)
    expect([...seen].at(-1)).toContain('다라통증의학과')
    expect([...seen].at(-1)).toContain('다시 불러오기')
  })
  it('AC-13209.2: 고른 의원만 못 읽었으면 그 의원 자리에 까닭이 나온다', async () => {
    render(<ConsultingProvider today={TODAY} store={fakeStore({ clinics: [A, B], today: TODAY, series: seriesOf, broken: ['a'] })}><ClinicGate>{(input) => <p>{input.clinic.name} 화면</p>}</ClinicGate></ConsultingProvider>)
    await screen.findByText(/가나정형외과.*숫자를 읽지 못했어요/)
    expect(screen.queryByText('가나정형외과 화면')).toBeNull()
  })
})

describe('적는 칸 · 창', () => {
  function Form({ send }: { send: () => Promise<unknown> }) {
    const [text, setText] = useState('')
    const [won, setWon] = useState<number | null>(null)
    const { busy, error, save } = useSave()
    return (
      <div>
        <TextField label="메모" value={text} onChange={setText} max={20} />
        <NumberField label="월세" unit="원" value={won} onChange={setWon} max={100_000_000} />
        <button type="button" aria-busy={busy || undefined} onClick={() => void save(send)}>저장</button>
        {error}
        <output>{String(won)}</output>
      </div>
    )
  }
  it('AC-13203.5: 전화·주민번호 모양을 적으면 칸 아래에 바로 말한다', () => {
    render(<Form send={async () => 1} />)
    fireEvent.change(screen.getByLabelText('메모'), { target: { value: '010-1234-5678' } })
    expect(screen.getByRole('alert').textContent).toContain('개인정보')
    expect(screen.getByLabelText('메모').getAttribute('aria-invalid')).toBe('true')
  })
  it('AC-13215.5: 금액 칸은 쉼표를 넣어 보이고, 빈 칸은 0이 아니라 모름(null)이다', () => {
    render(<Form send={async () => 1} />)
    const field = screen.getByLabelText<HTMLInputElement>('월세')
    fireEvent.change(field, { target: { value: '12000000' } })
    expect(field.value).toBe('12,000,000')
    expect(screen.getByRole('status').textContent).toBe('12000000')
    fireEvent.change(field, { target: { value: '' } })
    expect(screen.getByRole('status').textContent).toBe('null')
  })
  it('AC-13217.3: 저장이 실패하면 적은 글은 그대로 두고 오류 번호를 보인다. 저장하는 동안은 다시 누를 수 없다', async () => {
    let fail: (e: Error) => void = () => undefined
    const send = vi.fn(() => new Promise((_, reject) => { fail = reject }))
    render(<Form send={send} />)
    fireEvent.change(screen.getByLabelText('메모'), { target: { value: '남는 글' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    expect(send).toHaveBeenCalledTimes(1)
    await act(async () => fail(new ConsultPrivacyError('summary')))
    expect(screen.getByText(/E-CONSULT-PRIVACY/)).toBeTruthy()
    expect(screen.getByLabelText<HTMLInputElement>('메모').value).toBe('남는 글')
  })
  it('AC-13217.3: 창은 이름이 있고 [닫기]와 Esc로 닫히며, 저장 중에는 닫히지 않는다', () => {
    const close = vi.fn()
    const { rerender } = render(<Dialog title="과제 적기" onClose={close}><p>몸</p></Dialog>)
    expect(screen.getByRole('dialog', { name: '과제 적기' })).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: '닫기' }))
    expect(close).toHaveBeenCalledTimes(2)
    rerender(<Dialog title="과제 적기" onClose={close} busy><p>몸</p></Dialog>)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(close).toHaveBeenCalledTimes(2)
  })
})

describe('다른 화면으로 넘기기', () => {
  it('AC-13210.4: 누르면 그 의원을 고르고 볼 과제 · 적을 과제를 함께 넘긴다. 받은 쪽은 한 번만 쓴다', async () => {
    function Take() {
      const { picked, handoff, give } = useConsulting()
      return <button type="button" onClick={() => give(null)}>{`${picked?.name} ${handoff?.task ?? '없음'}`}</button>
    }
    render(
      <ConsultingProvider today={TODAY} store={fakeStore({ clinics: [A, B], today: TODAY, series: seriesOf })}>
        <GoLink href="/consulting/work" clinicId="b" hand={{ task: 't9' }}>과제 보기</GoLink>
        <Take />
      </ConsultingProvider>,
    )
    await screen.findByText('가나정형외과 없음')
    const link = screen.getByRole('link', { name: '과제 보기' })
    expect(link.getAttribute('href')).toBe('/consulting/work')
    link.addEventListener('click', (e) => e.preventDefault())
    fireEvent.click(link)
    const take = screen.getByRole('button', { name: '다라통증의학과 t9' })
    fireEvent.click(take)
    expect(screen.getByRole('button', { name: '다라통증의학과 없음' })).toBeTruthy()
  })
})
