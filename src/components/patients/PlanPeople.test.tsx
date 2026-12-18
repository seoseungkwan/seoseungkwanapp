// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DayExpect, PlanCounts, PlanPerson, PlanPersonState } from '@/types/patients'
import { PlanCountTool } from './PlanCountTool'
import type { NamesLink } from './PlanPeople'
import type { ToolReply, ToolRequest } from './usePatientsWorker'

// 예정 인원의 이름 명단 화면(specs/fu-missed REQ-15504). 오늘은 2026-12-14(월). 이름 · 전화는 모두 지어낸 값이다

const TODAY = '2026-12-14'
const day = (ymd: string, over: Partial<DayExpect> = {}): DayExpect => ({ day: ymd, visit: 0, inject: 0, therapy: 0, due: 0, came: 0, missed: 0, late: 0, ...over })
const person = (n: number, state: PlanPersonState, over: Partial<PlanPerson> = {}): PlanPerson => ({
  key: `f|V${n}|90000${n}|2026-12-12`,
  chart: `90000${n}`,
  name: `가상환자${n}`,
  phone: `010-0000-000${n}`,
  day: '2026-12-12',
  kind: 'visit',
  state,
  cameOn: null,
  lastVisit: '2026-12-05',
  evidence: '1주뒤 f/u',
  contacted: false,
  ...over,
})
const SATURDAY = [person(1, 'missed'), person(2, 'late', { cameOn: '2026-12-14' }), person(3, 'came', { cameOn: '2026-12-12', kind: 'inject' })]
const MONTHS: PlanCounts['months'] = new Map([
  ['2026-12', [day('2026-12-05', { visit: 4, came: 3, missed: 1 }), day('2026-12-12', { visit: 2, inject: 1, came: 1, missed: 2, late: 1 }), day(TODAY, { visit: 5, inject: 2, came: 3 }), day('2026-12-15', { visit: 2 })]],
])

function setup({ view = {}, storeCode, ...over }: Partial<PlanCounts> & { view?: object; storeCode?: string } = {}) {
  const posted: ToolRequest[] = []
  const listeners = new Set<(message: ToolReply) => void>()
  const link: NamesLink = {
    view: { marksLoaded: true, read: { from: '2026-11-15', to: TODAY }, rows: [], ...view } as unknown as NamesLink['view'],
    storeCode,
    post: (message) => void posted.push(message),
    listen: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  const base: PlanCounts = { today: TODAY, months: MONTHS, reading: null, errors: new Map(), want: vi.fn(), retry: vi.fn(), ...over }
  const draw = (counts: PlanCounts, names = link) => <PlanCountTool counts={counts} labels={[]} names={names} onList={vi.fn()} />
  const view_ = render(draw(base))
  const asks = () => posted.filter((m) => m.type === 'people')
  const send = (message: ToolReply) => act(() => [...listeners].forEach((listener) => listener(message)))
  const answer = (rows: PlanPerson[] | null, ask = asks().at(-1)!.ask) => send({ type: 'people', ask, ok: true, rows })
  return { base, posted, asks, send, answer, again: (counts: Partial<PlanCounts>, names: Partial<NamesLink> = {}) => view_.rerender(draw({ ...base, ...counts }, { ...link, ...names })) }
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const names = () =>
  within(screen.getByRole('table', { name: '오실 분 이름' }))
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent))
const figures = () => screen.getAllByRole('term').map((term) => [term.textContent, ...[...term.parentElement!.querySelectorAll('dd')].map((one) => one.textContent)].join(' '))

afterEach(cleanup)

describe('AC-15504.1 처음 보이는 이름 명단', () => {
  it('AC-15504.1: 숫자 아래에 이름 명단이 먼저 보이고, 고른 기간의 이름이 모두 나온다. 누르면 달력과 견주기다', () => {
    const t = setup()
    expect(screen.getByRole('button', { name: '이름 명단' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByRole('table', { name: '2026년 12월' })).toBeNull()
    expect(t.asks()).toEqual([{ type: 'people', ask: 1, from: '2026-12-15', to: '2026-12-15' }])
    t.answer([person(4, 'ahead', { day: '2026-12-15' }), person(5, 'ahead', { day: '2026-12-15', phone: '' })])
    expect(screen.getByRole('heading', { level: 3, name: '12월 15일 (화) 오실 분 이름' })).toBeTruthy()
    // 앞날만이면 왔는지 칸과 거르는 단추가 없다
    expect(names()).toEqual([
      ['', '가상환자4', '010-0000-0004', '12월 15일 (화)', '진료', '12월 5일 (토)', '1주뒤 f/u'],
      ['', '가상환자5', '번호 없음', '12월 15일 (화)', '진료', '12월 5일 (토)', '1주뒤 f/u'],
    ])
    expect(screen.queryByRole('button', { name: /^전체/ })).toBeNull()
    press('달력 · 견주기')
    expect(screen.getByRole('table', { name: '2026년 12월' })).toBeTruthy()
    expect(screen.queryByRole('table', { name: '오실 분 이름' })).toBeNull()
  })
})

describe('AC-15504.2 오신 분 · 안 오신 분 숫자', () => {
  // 안 오신 분은 늦게 오신 분을 뺀 수로 바뀌었다(spec fu-late AC-15802.1)
  it('AC-15504.2 AC-15802.1: 앞날만이면 세 칸이고, 지난 날이면 오신 분 · 늦게 오신 분 · 안 오신 분과 비교할 쪽의 차이가 있다', () => {
    setup()
    expect(figures()).toHaveLength(3)
    press('지난 진료일')
    expect(figures().slice(3)).toEqual(['오신 분 1명 ▼ 2명12월 5일 (토) 3명', '늦게 오신 분 1명 ▲ 1명12월 5일 (토) 0명', '안 오신 분 1명 같음12월 5일 (토) 1명'])
  })

  it('AC-15504.2: 오늘 하루면 아직 안 오신 분이고 견주지 않는다', () => {
    setup()
    press('오늘')
    expect(figures().slice(3)).toEqual(['오신 분 3명', '아직 안 오신 분 4명'])
  })
})

describe('AC-15504.3 거르기', () => {
  // [늦게 오신 분]이 따로 생겼다(spec fu-late AC-15802.3)
  it('AC-15504.3 AC-15503.3 AC-15802.3: 단추마다 사람 수가 있고 누르면 그 줄만 남는다. 오신 분은 연락함 칸이 비어 있다', () => {
    const t = setup()
    press('지난 진료일')
    t.answer(SATURDAY)
    expect(names().map((cells) => [cells[1], cells[5]])).toEqual([['가상환자1', '안 오심'], ['가상환자2', '늦게 오심12월 14일 (월)'], ['가상환자3', '오심']])
    expect(screen.getByText('늦게 오신 분은 예정한 날 뒤에 오신 분이고, 온 날을 적어요. 안 오신 분은 그 뒤로도 아직 안 오신 분이에요.')).toBeTruthy()
    expect(screen.queryByRole('checkbox', { name: '가상환자3 연락함' })).toBeNull()
    expect(screen.getByRole('button', { name: '전체 3명' }).getAttribute('aria-pressed')).toBe('true')
    press('안 오신 분 1명')
    expect(names().map((cells) => cells[1])).toEqual(['가상환자1'])
    press('늦게 오신 분 1명')
    expect(names().map((cells) => cells[1])).toEqual(['가상환자2'])
    press('오신 분 1명')
    expect(names().map((cells) => cells[1])).toEqual(['가상환자3'])
  })

  it('AC-15504.3: 오늘 하루면 아직 안 오신 분으로 거르고, 여러 날이면 오늘 아직인 분은 안 오신 분이 아니다', () => {
    const t = setup()
    const rows = [person(1, 'today', { day: TODAY }), person(3, 'came', { day: TODAY, cameOn: TODAY })]
    press('오늘')
    t.answer(rows)
    press('아직 안 오신 분 1명')
    expect(names().map((cells) => [cells[1], cells[5]])).toEqual([['가상환자1', '오늘 아직']])
    press('한 주')
    t.answer(rows)
    expect(names()).toEqual([['안 오신 분이 없어요.']])
    expect(screen.getByRole('button', { name: '안 오신 분 0명' })).toBeTruthy()
  })
})

describe('AC-15504.5 달력', () => {
  // 안 오심은 늦게 오신 분을 뺀 수다(spec fu-late AC-15802.2)
  it('AC-15504.5 AC-15802.2: 안 오신 분이 있는 날 칸에만 안 오심 수가 있다', () => {
    setup()
    press('달력 · 견주기')
    const cell = (name: RegExp) => within(screen.getByRole('table', { name: '2026년 12월' })).getByRole('button', { name })
    expect(cell(/^12월 12일 \(토\) 진료 2명 주사 1명 안 오심 1명 늦게 오심 1명/).textContent).toContain('안 오심 1')
    expect(cell(/^12월 14일 \(월\)/).textContent).not.toContain('안 오심')
  })
})

describe('AC-15504.6 읽는 중 · 못 읽음', () => {
  const LOADING = '이름을 불러오고 있어요.'

  it('AC-15504.6: 명단에 쓸 달을 다 읽기 전에는 묻지 않고 읽는 중이라고 한다. 답이 오면 명단이다. 빈 명단이면 그렇게 말한다', () => {
    const t = setup({ months: new Map() })
    expect(t.asks()).toEqual([])
    expect(screen.getByText(LOADING)).toBeTruthy()
    expect(screen.queryByRole('table', { name: '오실 분 이름' })).toBeNull()
    t.again({ months: MONTHS })
    expect(t.asks()).toHaveLength(1)
    expect(screen.getByText(LOADING)).toBeTruthy()
    t.answer([])
    expect(names()).toEqual([['이 기간에 오실 분이 없어요.']])
  })

  it('AC-15504.6: 기록을 못 읽으면 번호와 [다시 읽기]이고, 명단을 못 만들면 [다시 읽기]가 다시 묻는다', () => {
    const t = setup({ months: new Map(), errors: new Map([['2026-12', 'E-BRIDGE-DISCONNECTED']]) })
    const failed = () => screen.getAllByRole('alert').find((one) => one.textContent?.startsWith('이름 명단을 불러오지 못했어요.'))!
    expect(failed().textContent).toContain('E-BRIDGE-DISCONNECTED')
    fireEvent.click(within(failed()).getByRole('button', { name: '다시 읽기' }))
    expect(t.base.retry).toHaveBeenCalledTimes(1)
    t.again({ months: MONTHS, errors: new Map() })
    t.send({ type: 'people', ask: t.asks().at(-1)!.ask, ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    expect(failed().textContent).toContain('E-BRIDGE-BAD-REPLY')
    fireEvent.click(within(failed()).getByRole('button', { name: '다시 읽기' }))
    expect(t.asks()).toHaveLength(2)
    expect(screen.getByText(LOADING)).toBeTruthy()
  })

  it('AC-15504.6: 숫자와 이름은 쓰는 달이 달라 오류도 따로다. 이름에만 쓰는 달을 못 읽어도 숫자 쪽에는 오류가 없고, 비교할 쪽만 못 읽으면 이름은 읽는 중이다', () => {
    const t = setup({ months: new Map([['2026-10', []], ['2026-09', []]]), errors: new Map([['2026-11', 'E-BIT-READ-FAILED']]) })
    press('한 달')
    press('지난달 보기') // 11월, 비교 10월
    press('보는 달 하나 앞으로') // 10월, 비교 9월. 이름은 11 · 12월도 쓴다
    expect(screen.getAllByRole('alert').map((one) => one.textContent)).toEqual([expect.stringContaining('이름 명단을 불러오지 못했어요.')])
    t.again({ months: new Map(), errors: new Map([['2026-09', 'E-BIT-READ-FAILED']]) })
    expect(screen.getAllByRole('alert').map((one) => one.textContent)).toEqual([expect.stringContaining('이 기간을 다 읽지 못했어요.')])
    expect(screen.getByText(LOADING)).toBeTruthy()
  })

  it('AC-15504.6: 기간을 바꾸면 앞 기간의 이름과 늦게 온 옛 답을 보이지 않는다', () => {
    const t = setup()
    t.answer([person(4, 'ahead')])
    press('지난 진료일')
    expect(screen.queryByText('가상환자4')).toBeNull()
    expect(screen.getByText(LOADING)).toBeTruthy()
    t.answer([person(4, 'ahead')], 1)
    expect(screen.queryByText('가상환자4')).toBeNull()
    t.answer(SATURDAY)
    expect(names()).toHaveLength(3)
  })
})

describe('AC-15503.1 연락함', () => {
  const box = () => screen.getByRole('checkbox', { name: '가상환자1 연락함' }) as HTMLInputElement

  it('AC-15503.1: 누르면 F/U와 같은 길로 저장하고, 저장됐다는 답이 온 뒤에 켜진다. 못 저장하면 번호를 보인다', () => {
    const t = setup()
    press('지난 진료일')
    t.answer(SATURDAY)
    fireEvent.click(box())
    const key = SATURDAY[0].key
    expect(t.posted.at(-1)).toEqual({ type: 'mark', key, on: true, today: TODAY })
    expect(box().checked).toBe(false)
    t.send({ type: 'marked', key, ok: false, code: 'E-STORE-FAILED', counts: null })
    expect(screen.getByText('연락함을 저장하지 못했어요. 다시 눌러 주세요.')).toBeTruthy()
    fireEvent.click(box())
    t.send({ type: 'marked', key, ok: true, counts: null })
    expect(box().checked).toBe(true)
    expect(screen.queryByText('연락함을 저장하지 못했어요. 다시 눌러 주세요.')).toBeNull()
  })

  it('AC-15503.2: 92일보다 앞선 예정에는 연락함 칸이 없고 까닭을 말한다', () => {
    const t = setup({ months: new Map(['2026-09', '2026-10', '2026-11', '2026-12'].map((month) => [month, []] as const)) })
    press('한 달')
    for (let i = 0; i < 3; i++) press('보는 달 하나 앞으로')
    t.answer([person(1, 'missed', { day: '2026-09-12' }), person(2, 'missed', { day: '2026-09-13' })])
    expect(screen.getAllByRole('checkbox').map((one) => one.getAttribute('aria-label'))).toEqual(['가상환자2 연락함'])
    expect(screen.getByText(/석 달 넘게 지난 예정에는 \[연락함\]을 표시할 수 없어요\.$/)).toBeTruthy()
  })

  it('AC-15503.1: F/U 보기 모양이 새로 오면 다시 묻는다. 연락 표시를 못 불러왔으면 누를 수 없고 번호를 보인다', () => {
    const t = setup()
    press('지난 진료일')
    t.answer(SATURDAY)
    const before = t.asks().length
    t.again({}, { view: { marksLoaded: false, read: { from: '2026-11-15', to: TODAY }, rows: [] } as unknown as NamesLink['view'], storeCode: 'E-STORE-BROKEN' })
    expect(t.asks()).toHaveLength(before + 1)
    expect(box().disabled).toBe(true)
    expect(screen.getByText('연락 표시를 불러오지 못해 [연락함]을 쓸 수 없어요.').parentElement!.textContent).toContain('E-STORE-BROKEN')
  })
})
