// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TEMPLATES } from '@/lib/patientMessages/defaults'
import { NO_CLINIC_INFO } from '@/lib/patientMessages/fill'
import { REVISIT_DEFAULTS } from '@/lib/patients/revisit'
import type { DayExpect, FollowupRow, FollowupView, PlanCounts, PlanPerson } from '@/types/patients'
import { filterFollowup } from '@/workers/patients/jobs'
import { doctorOptions, monthsOfDoctor, type DoctorChoice } from './doctors'
import { FollowupTool } from './FollowupTool'
import { PlanCountTool } from './PlanCountTool'
import type { ToolReply, ToolRequest } from './usePatientsWorker'

// F/U 명단 · 예정 인원을 원장님별로(specs/fu-doctor REQ-15703). 이름 · 전화 · 원장님은 모두 지어낸 값이다

vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => ({ from: () => ({ select: () => ({ order: () => ({ order: async () => ({ data: DEFAULT_TEMPLATES, error: null }) }) }) }) }),
}))

const TODAY = '2026-12-14' // 월요일
const DOCTORS = [{ code: 'D1', name: '가○상' }, { code: 'D2', name: '나○상' }]
const row = (n: number, doctor: string | undefined, over: Partial<FollowupRow> = {}): FollowupRow => ({
  key: `f|V${n}|90000${n}|2026-12-15`,
  chart: `90000${n}`,
  name: `가상환자${n}`,
  phone: `010-0000-000${n}`,
  lastVisit: '2026-12-08',
  next: '2026-12-15',
  nextLabel: '2026-12-15',
  plan: '예정',
  visitKind: 'F/U',
  site: '',
  tx: '',
  evidence: '1주뒤 f/u',
  contacted: false,
  ...(doctor === undefined ? {} : { doctor }),
  ...over,
})
const viewOf = (rows: FollowupRow[], doctors: FollowupView['doctors'] | null = DOCTORS): FollowupView => ({
  read: { from: '2026-11-15', to: TODAY },
  base: TODAY,
  rows,
  undecided: [{ key: 'f|V8|900008|', chart: '900008', name: '가상미정', phone: '', lastVisit: '2026-12-08', nextLabel: '미정', evidence: '다음 예약', ...(doctors ? { doctor: 'D2' } : {}) }],
  phoneLoaded: true,
  marksLoaded: true,
  ...(doctors ? { doctors } : {}),
})
const VIEW = viewOf([row(1, 'D1'), row(2, 'D2'), row(3, '')])
const none = { visit: 0, inject: 0, therapy: 0, came: 0, missed: 0 }
const day = (ymd: string, over: Partial<DayExpect>): DayExpect => ({ day: ymd, ...none, due: 0, ...over })
const MONTHS: PlanCounts['months'] = new Map([
  [
    '2026-12',
    [
      day('2026-12-08', { visit: 1, therapy: 1, by: { D2: { ...none, visit: 1, therapy: 1 } } }),
      day('2026-12-15', { visit: 3, therapy: 2, due: 4, by: { D1: { ...none, visit: 1, therapy: 2 }, D2: { ...none, visit: 1 }, '': { ...none, visit: 1 } } }),
    ],
  ],
])
const person = ({ key, chart, name, phone, doctor }: FollowupRow): PlanPerson => ({
  key, chart, name, phone, day: '2026-12-15', kind: 'visit', state: 'ahead', cameOn: null, lastVisit: '2026-12-08', evidence: '1주뒤 f/u', contacted: false, ...(doctor === undefined ? {} : { doctor }),
})

// 두 도구가 같은 고르기를 쓴다(PatientsScreen이 하는 일)
function setup({ view = VIEW, months = MONTHS, revisit = false }: { view?: FollowupView; months?: PlanCounts['months']; revisit?: boolean } = {}) {
  const listeners = new Set<(message: ToolReply) => void>()
  const posted: ToolRequest[] = []
  const reply = (message: ToolReply) => [...listeners].forEach((listener) => listener(message))
  const post = (message: ToolRequest) => {
    posted.push(message)
    if (message.type === 'filter' && message.tool === 'followup') reply({ type: 'filtered', tool: 'followup', ...filterFollowup(view, message.filters) })
    if (message.type === 'people') reply({ type: 'people', ask: message.ask, ok: true, rows: view.rows.map(person) })
  }
  const listen = (listener: (message: ToolReply) => void) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }
  const onList = vi.fn()
  function Both() {
    const [tool, setTool] = useState<'followup' | 'plan'>('plan')
    const [picked, onPick] = useState<string | undefined>()
    const options = doctorOptions(view, { months, doctors: view.doctors })
    const doctors: DoctorChoice = { options, value: picked, onPick }
    return (
      <>
        <button type="button" onClick={() => setTool(tool === 'plan' ? 'followup' : 'plan')}>
          도구 바꾸기
        </button>
        {tool === 'plan' ? (
          <PlanCountTool
            counts={{ today: TODAY, months, reading: null, errors: new Map(), want: vi.fn(), retry: vi.fn() }}
            labels={['골다공증 주사']}
            names={{ view, post, listen }}
            onList={onList}
            doctors={doctors}
          />
        ) : (
          <FollowupTool
            view={view}
            clinic={NO_CLINIC_INFO}
            active
            post={post}
            listen={listen}
            reload={vi.fn()}
            head={(summary) => summary}
            doctors={doctors}
            revisit={revisit ? { settings: { state: 'ready', enabled: true, defaults: REVISIT_DEFAULTS, save: vi.fn() } as never, closed: null } : undefined}
          />
        )}
      </>
    )
  }
  render(<Both />)
  return { posted }
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const doctorButton = (name: string) => within(screen.getByRole('group', { name: '원장님' })).getByRole('button', { name })
const pick = (name: string) => fireEvent.click(doctorButton(name))
const options = () => within(screen.getByRole('group', { name: '원장님' })).getAllByRole('button').map((button) => button.textContent)
const figure = (name: string) => screen.getAllByRole('term').find((term) => term.textContent === name)!.parentElement!.querySelector('dd')!.textContent
const heads = (table: HTMLElement) => within(table).getAllByRole('columnheader').map((head) => head.textContent)
const chartsIn = (table: HTMLElement) => within(table).queryAllByText(/^가상환자\d$/).map((cell) => cell.textContent)
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))))

afterEach(cleanup)

describe('AC-15703 원장님 단추', () => {
  it('AC-15703.1 AC-15703.4 두 분 이상이면 [전체] · 원장님 단추가 있고, 모르는 줄이 있으면 [원장님 모름]이 끝에 있다', async () => {
    setup()
    expect(options()).toEqual(['전체', '가○상 원장님', '나○상 원장님', '원장님 모름'])
    press('도구 바꾸기')
    await settle()
    expect(options()).toEqual(['전체', '가○상 원장님', '나○상 원장님', '원장님 모름'])
  })

  it.each([
    ['한 분', viewOf([row(1, 'D1'), row(2, '')], [DOCTORS[0]!])],
    ['옛 도우미', viewOf([row(1, undefined)], null)],
  ])('AC-15703.1 AC-15703.5 %s이면 단추도 원장님 칸도 없다', async (_name, view) => {
    setup({ view, months: new Map([['2026-12', [day('2026-12-15', { visit: 1 })]]]) })
    expect(screen.queryByRole('group', { name: '원장님' })).toBeNull()
    expect(heads(screen.getByRole('table', { name: '오실 분 이름' }))).not.toContain('원장님')
    press('도구 바꾸기')
    await settle()
    expect(screen.queryByRole('group', { name: '원장님' })).toBeNull()
    expect(screen.queryByRole('columnheader', { name: '원장님' })).toBeNull()
  })

  it('AC-15703.1 AC-15703.4 이름이 없으면 코드로, 이름이 같으면 코드를 붙여 가르고, 이름 끝의 원장은 되풀이하지 않는다. 지난 기록에만 있는 원장님도 나온다', () => {
    const labels = (doctors: FollowupView['doctors'], later?: FollowupView['doctors']) => doctorOptions({ rows: [], undecided: [], doctors }, { months: new Map(), doctors: later }).map(({ label }) => label)
    expect(labels([{ code: 'A', name: null }, { code: 'B', name: '가○상 원장' }])).toEqual(['원장님 (A)', '가○상 원장님'])
    expect(labels([{ code: 'A', name: '가○상' }, { code: 'B', name: '가○상' }])).toEqual(['가○상 원장님 (A)', '가○상 원장님 (B)'])
    expect(labels([{ code: 'A', name: '가○상' }], [{ code: 'A', name: '가○상' }, { code: 'Z', name: '다○상' }])).toEqual(['가○상 원장님', '다○상 원장님'])
    expect(labels([{ code: 'A', name: '가○상' }])).toEqual([])
  })

  it('AC-15703.4 나눈 수가 없는 달에 오실 분이 있으면 [원장님 모름]이 있다. 아무도 없는 날만이면 없다', () => {
    const labels = (one: DayExpect) => doctorOptions({ rows: [], undecided: [], doctors: DOCTORS }, { months: new Map([['2026-11', [one]]]) }).map(({ label }) => label)
    expect(labels(day('2026-11-10', { therapy: 1 }))).toContain('원장님 모름')
    expect(labels(day('2026-11-10', { due: 3 }))).not.toContain('원장님 모름')
  })
})

describe('AC-15703 예정 인원', () => {
  it('AC-15703.2 AC-15703.5 원장님을 고르면 숫자 · 달력 · 견주기 · 이름 명단이 모두 그 원장님 것이고 정기 주사 글은 없다', async () => {
    setup()
    await settle()
    expect(figure('오실 분')).toBe('3명')
    expect(screen.getByText(/골다공증 주사를 다시 맞을 때가 된 분은 따로 4명/)).toBeTruthy()
    const table = () => screen.getByRole('table', { name: '오실 분 이름' })
    expect(heads(table())).toContain('원장님')
    expect(chartsIn(table())).toEqual(['가상환자1', '가상환자2', '가상환자3'])
    expect(within(table()).getAllByRole('row').slice(1).map((line) => within(line).getAllByRole('cell').at(-2)!.textContent)).toEqual(['가○상', '나○상', '–'])

    pick('가○상 원장님')
    expect(figure('오실 분')).toBe('1명')
    expect(screen.getByText(/치료만 받으러 오실 2명은 빼고/)).toBeTruthy()
    expect(screen.queryByText(/다시 맞을 때가 된 분/)).toBeNull()
    expect(screen.getByText(/다음 날짜를 적은 원장님으로 나눴어요/)).toBeTruthy()
    expect(chartsIn(table())).toEqual(['가상환자1'])
    press('달력 · 견주기')
    expect(screen.getByRole('button', { name: /^12월 15일 \(화\) 진료 1명/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /^12월 8일 \(화\) 진료 0명/ })).toBeTruthy()

    pick('전체')
    expect(figure('오실 분')).toBe('3명')
  })

  it('AC-15703.2 나눈 수가 없는 달은 모르는 쪽으로만 센다', () => {
    const plain: PlanCounts['months'] = new Map([['2026-11', [day('2026-11-10', { visit: 2, due: 1 })]]])
    expect(monthsOfDoctor(plain, undefined)).toBe(plain)
    expect(monthsOfDoctor(plain, 'D1').get('2026-11')).toEqual([day('2026-11-10', {})])
    expect(monthsOfDoctor(plain, '').get('2026-11')).toEqual([day('2026-11-10', { visit: 2 })])
  })
})

describe('AC-15703 F/U 명단', () => {
  it('AC-15703.3 AC-15703.5 예정 인원에서 고른 원장님이 F/U 명단에도 그대로이고, 명단 · 날짜 미정 · 물음이 그 원장님 것이다', async () => {
    const { posted } = setup()
    pick('나○상 원장님')
    press('도구 바꾸기')
    await settle()
    expect(doctorButton('나○상 원장님').getAttribute('aria-pressed')).toBe('true')
    expect(posted.filter((m) => m.type === 'filter').at(-1)).toMatchObject({ filters: { doctor: 'D2' } })
    const [list, undecided] = screen.getAllByRole('table')
    expect(heads(list!)).toContain('원장님')
    expect(chartsIn(list!)).toEqual(['가상환자2'])
    expect(within(undecided!).getByText('가상미정')).toBeTruthy()
    expect(heads(undecided!)).toContain('원장님')

    pick('원장님 모름')
    expect(chartsIn(screen.getAllByRole('table')[0]!)).toEqual(['가상환자3'])
    pick('전체')
    expect(posted.filter((m) => m.type === 'filter').at(-1)).not.toHaveProperty('filters.doctor')
    press('도구 바꾸기')
    expect(doctorButton('전체').getAttribute('aria-pressed')).toBe('true')
  })

  it('AC-15703.6 원장님을 고르고 리비짓 칸을 열면 그 원장님의 줄만 있다', async () => {
    setup({ revisit: true })
    pick('가○상 원장님')
    press('도구 바꾸기')
    await settle()
    press(/리비짓 캘린더용 엑셀/)
    const names = () => screen.getAllByDisplayValue(/^가상환자\d$/).map((input) => (input as HTMLInputElement).value)
    expect(names()).toEqual(['가상환자1'])
    pick('전체')
    expect(names()).toEqual(['가상환자1', '가상환자2', '가상환자3'])
  })
})
