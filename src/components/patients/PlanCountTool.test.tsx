// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { diffDays, eachDay, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { ds } from '@/components/ui/classes'
import type { DayExpect, PlanCounts } from '@/types/patients'
import { PLAN_HEAD, PlanCountTool } from './PlanCountTool'
import type { NamesLink } from './PlanPeople'

// 예정 인원 화면(spec plan-count REQ-14907, 시안 docs/mockups/plan-count ?s=day · week · month).
// 수는 시안의 지어낸 셈(plan)을 그대로 옮겨 시안 사진에 보이는 숫자와 견준다. 오늘은 2026-12-14(월)

const TODAY = '2026-12-14'
const CLOSED = ['2026-10-09', '2026-12-25', '2027-01-01']
const rnd = (day: string, k: number) => {
  let h = 7 + k * 131
  for (const letter of day) h = (h * 33 + letter.charCodeAt(0)) % 9973
  return (h % 100) / 100
}
/** 시안의 plan(s): 지난 날은 다 찬 수, 앞날은 멀수록 덜 적혔다 */
function mockDay(day: string): DayExpect | null {
  if (weekdayOf(day) === 7 || CLOSED.includes(day)) return null
  const half = weekdayOf(day) === 6 ? 0.6 : weekdayOf(day) === 1 ? 1.2 : 1
  const far = diffDays(TODAY, day)
  const fill = far <= 1 ? 1 : Math.max(0.03, Math.pow(0.9, far - 1))
  const of = (base: number, k: number, width: number) => Math.round((base + rnd(day, k) * width) * half * fill)
  return { day, visit: of(12, 1, 7), inject: of(7, 2, 6), therapy: of(2, 3, 4), due: Math.round(rnd(day, 4) * 3), came: 0, missed: 0, late: 0 }
}
const mockMonth = (month: string) => eachDay(monthRange(month)).flatMap((day) => mockDay(day) ?? [])
const monthsOf = (...months: string[]) => new Map(months.map((month) => [month, mockMonth(month)] as const))
const NEAR = ['2026-11', '2026-12', '2027-01']

const LABELS = ['연골주사', '비타민D']
const NAMES: NamesLink = { view: { marksLoaded: true } as NamesLink['view'], post: vi.fn(), listen: () => () => {} }
type Over = Partial<PlanCounts> & { labels?: readonly string[]; recallOff?: boolean }

function setup({ labels = LABELS, recallOff, ...over }: Over = {}) {
  const want = vi.fn()
  const retry = vi.fn()
  const onList = vi.fn()
  const base: PlanCounts = { today: TODAY, months: monthsOf(...NEAR), reading: null, errors: new Map(), want, retry }
  const draw = (counts: PlanCounts) => <PlanCountTool counts={counts} labels={labels} recallOff={recallOff} names={NAMES} onList={onList} />
  const view = render(draw({ ...base, ...over }))
  fireEvent.click(screen.getByRole('button', { name: '달력 · 견주기' })) // 이름 명단은 PlanPeople.test.tsx가 본다
  return { want, retry, onList, container: view.container, again: (next: Partial<PlanCounts>) => view.rerender(draw({ ...base, ...over, ...next })) }
}
const user = () => userEvent.setup()
/** 고르기 줄 앞의 눈에 보이는 이름(견주기 막대의 화면 읽기 말은 빼고 찾는다) */
const caption = (text: string) => screen.getByText(text, { ignore: '.sr-only' })
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const now = (side: '보는' | '비교할') => screen.getByRole('button', { name: new RegExp(`^${side} . 고르기, 지금`) }).textContent
const pressed = (group: string) => within(screen.getByRole('group', { name: group })).getAllByRole('button').filter((one) => one.getAttribute('aria-pressed') === 'true').map((one) => one.textContent)
const number = (name: string) => screen.getByText(name, { selector: 'dt' }).parentElement!.textContent
const numbers = () => ['오실 분', '진료', '주사'].map(number)
const calendar = (name = '2026년 12월') => screen.getByRole('table', { name })
const cell = (name: string | RegExp) => within(screen.getAllByRole('table')[0]).getByRole('button', { name })
const pairs = (name: string) => within(screen.getByRole('table', { name }))
/** 견줌 줄의 눈에 보이는 글 */
const seen = (row: HTMLElement) => {
  const copy = row.cloneNode(true) as HTMLElement
  copy.querySelectorAll('.sr-only').forEach((one) => one.remove())
  return [...copy.children].map((one) => one.textContent)
}
const bodyRows = (name: string) => pairs(name).getAllByRole('row').slice(1).map(seen)

afterEach(cleanup)

describe('AC-14907.2 처음 보이는 쪽', () => {
  it('AC-14907.2: 처음 열면 하루 · 내일 · 지난주 같은 요일이다', () => {
    setup()
    expect(caption('보는 날')).toBeTruthy()
    expect(caption('비교할 날')).toBeTruthy()
    expect([pressed('얼마씩 볼까요'), pressed('자주 쓰는 비교')]).toEqual([['하루'], ['지난주 같은 요일']])
    expect([now('보는'), now('비교할')]).toEqual(['12월 15일 (화)', '12월 8일 (화)'])
  })

  it('AC-14907.2: 한 주는 이번 주와 지난주, 한 달은 이번 달과 지난달이다', () => {
    setup()
    press('한 주')
    expect([now('보는'), now('비교할'), ...pressed('자주 쓰는 비교')]).toEqual(['12월 14일 ~ 20일', '12월 7일 ~ 13일', '지난주'])
    expect(caption('보는 주')).toBeTruthy()
    press('한 달')
    expect([now('보는'), now('비교할'), ...pressed('자주 쓰는 비교')]).toEqual(['2026년 12월', '2026년 11월', '지난달'])
    expect(caption('비교할 달')).toBeTruthy()
  })
})

describe('AC-14907.3 고르기', () => {
  it('AC-14907.3: 보는 날 ◀ ▶는 쉬는 날을 건너뛰고 비교할 날이 따라온다', () => {
    setup()
    for (let i = 0; i < 5; i++) press('보는 날 하나 뒤로') // 16 · 17 · 18 · 19 · 21(일요일 건너뜀)
    expect([now('보는'), now('비교할')]).toEqual(['12월 21일 (월)', '12월 14일 (월)'])
    for (let i = 0; i < 4; i++) press('보는 날 하나 뒤로') // 22 · 23 · 24 · 26(성탄절 건너뜀)
    expect(now('보는')).toBe('12월 26일 (토)')
    press('보는 날 하나 앞으로')
    expect(now('보는')).toBe('12월 24일 (목)')
  })

  it('AC-14907.3: 빠른 고르기를 누르면 비교할 쪽이 바뀌고, 비교할 쪽을 직접 옮기면 풀린다', () => {
    setup()
    press('바로 전날')
    expect([now('비교할'), ...pressed('자주 쓰는 비교')]).toEqual(['12월 14일 (월)', '바로 전날'])
    press('작년 같은 요일')
    expect(now('비교할')).toBe('2025년 12월 16일 (화)')
    press('비교할 날 하나 앞으로')
    expect(now('비교할')).toBe('2025년 12월 15일 (월)')
    expect(pressed('자주 쓰는 비교')).toEqual([])
    press('보는 날 하나 뒤로')
    expect([now('보는'), now('비교할')]).toEqual(['12월 16일 (수)', '2025년 12월 15일 (월)'])
  })

  it('AC-14907.3: [오늘] · [다음 주] · [다음 달]로 바로 간다', () => {
    setup()
    press('오늘')
    expect(now('보는')).toBe('12월 14일 (월)')
    press('한 주')
    press('다음 주')
    expect([now('보는'), now('비교할')]).toEqual(['12월 21일 ~ 27일', '12월 14일 ~ 20일'])
    press('한 달')
    press('다음 달')
    expect(now('보는')).toBe('2027년 1월')
    expect(calendar('2027년 1월')).toBeTruthy()
  })

  it('AC-14907.3: 날짜 단추를 누르면 달력이 열리고, 고르면 닫히고 초점이 돌아온다', async () => {
    setup()
    const hand = user()
    const opener = screen.getByRole('button', { name: /^비교할 날 고르기/ })
    expect(opener.getAttribute('aria-expanded')).toBe('false')
    await hand.click(opener)
    const pop = within(screen.getByRole('dialog', { name: '비교할 날 고르기' }))
    expect(pop.getByText('2026년 12월')).toBeTruthy()
    expect(document.activeElement).toBe(pop.getByRole('button', { name: '12월 8일 (화), 비교할 날' }))
    expect(pop.getByRole('button', { name: '12월 15일 (화), 보는 날' }).className).toContain('bg-accent')
    await hand.click(pop.getByRole('button', { name: '앞 달' }))
    await hand.click(pop.getByRole('button', { name: '11월 24일 (화)' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(now('비교할')).toBe('11월 24일 (화)')
    expect(pressed('자주 쓰는 비교')).toEqual([])
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^비교할 날 고르기/ }))
  })

  it('AC-14907.3: 쉬는 날은 예정이 있을 때만 고를 수 있다', () => {
    setup({ months: new Map([['2026-12', [...mockMonth('2026-12'), { day: '2026-12-27', visit: 2, inject: 1, therapy: 0, due: 0, came: 0, missed: 0 }]]]) })
    press(/^보는 날 고르기/)
    const pop = within(screen.getByRole('dialog'))
    expect((pop.getByRole('button', { name: '12월 20일 (일)' }) as HTMLButtonElement).disabled).toBe(true)
    expect((pop.getByRole('button', { name: '12월 25일 (금)' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(pop.getByRole('button', { name: '12월 27일 (일)' }))
    expect(now('보는')).toBe('12월 27일 (일)')
  })

  it('AC-14907.3: Esc와 바깥 누름은 고르지 않고 닫는다', async () => {
    setup()
    const hand = user()
    await hand.click(screen.getByRole('button', { name: /^보는 날 고르기/ }))
    await hand.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^보는 날 고르기/ }))
    await hand.click(screen.getByRole('button', { name: /^보는 날 고르기/ }))
    await hand.click(screen.getByText('견주기', { exact: false, selector: 'h3' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(now('보는')).toBe('12월 15일 (화)')
  })

  it('AC-14907.3: 한 주 고르기는 누른 날이 든 주, 한 달 고르기는 해마다 열두 달이다', () => {
    setup()
    press('한 주')
    press(/^보는 주 고르기/)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '12월 30일 (수)이 든 주' }))
    expect([now('보는'), now('비교할')]).toEqual(['12월 28일 ~ 1월 3일', '12월 21일 ~ 27일'])
    press('한 달')
    press(/^비교할 달 고르기/)
    const pop = within(screen.getByRole('dialog'))
    expect(pop.getByText('2026년')).toBeTruthy()
    fireEvent.click(pop.getByRole('button', { name: '앞 해' }))
    fireEvent.click(pop.getByRole('button', { name: '2025년 3월' }))
    expect(now('비교할')).toBe('2025년 3월')
  })

  it('AC-14907.3: 36달 앞 · 12달 뒤 끝에서는 ◀ ▶와 빠른 고르기가 꺼진다', () => {
    setup()
    press('한 달')
    press(/^보는 달 고르기/)
    for (let i = 0; i < 3; i++) press('앞 해')
    const prev = screen.getByRole('button', { name: '앞 해' }) as HTMLButtonElement
    expect(prev.disabled).toBe(true)
    expect((screen.getByRole('button', { name: '2023년 11월' }) as HTMLButtonElement).disabled).toBe(true)
    press('2023년 12월')
    expect(now('보는')).toBe('2023년 12월')
    const off = (name: string) => (screen.getByRole('button', { name }) as HTMLButtonElement).disabled
    expect([off('보는 달 하나 앞으로'), off('보는 달 하나 뒤로'), off('지난달'), off('작년 같은 달'), off('달력 앞 달'), off('달력 다음 달')]).toEqual([true, false, true, true, true, false])
  })

  it('AC-14907.3: 달력의 날을 누르면 그 날로 가고, 한 달에서는 하루로 바뀐다', () => {
    setup()
    fireEvent.click(cell(/^12월 22일 \(화\)/))
    expect([now('보는'), now('비교할')]).toEqual(['12월 22일 (화)', '12월 15일 (화)'])
    press('한 달')
    fireEvent.click(cell(/^12월 10일 \(목\)/))
    expect([pressed('얼마씩 볼까요'), now('보는'), now('비교할')]).toEqual([['하루'], '12월 10일 (목)', '12월 3일 (목)'])
  })
})

describe('AC-14907.4 숫자 · 글 · 달력 · 견주기', () => {
  it('AC-14907.4: 제목과 설명은 시안 글자 그대로이고, head를 주면 그것을 그린다', () => {
    setup()
    expect(screen.getByRole('heading', { level: 2, name: '예정 인원' })).toBeTruthy()
    expect(screen.getByText('원장님이 차트에 적은 다음 날짜로, 진료나 주사로 오실 분이 몇 명인지 세요. "아프면 오세요"는 세지 않아요.')).toBeTruthy()
    expect(PLAN_HEAD.title).toBe('예정 인원')
    cleanup()
    render(<PlanCountTool counts={{ today: TODAY, months: monthsOf(...NEAR), reading: null, errors: new Map(), want: vi.fn(), retry: vi.fn() }} labels={LABELS} names={NAMES} head={<p>내가 준 머리</p>} onList={vi.fn()} />)
    expect(screen.getByText('내가 준 머리')).toBeTruthy()
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull()
  })

  it('AC-14907.4: 하루 숫자 셋과 글이 시안과 같다', () => {
    const { container } = setup()
    expect(numbers()).toEqual(['오실 분19명▼ 10명12월 8일 (화) 29명', '진료12명▼ 5명12월 8일 (화) 17명', '주사7명▼ 5명12월 8일 (화) 12명'])
    expect(screen.getByText('도수 · 충격파 같은 치료만 받으러 오실 5명은 빼고 셌어요. 연골주사 · 비타민D를 다시 맞을 때가 된 분은 따로 2명이에요.')).toBeTruthy()
    expect(container.textContent).not.toContain('앞으로 올 날은 더 늘어요.')
    expect(container.textContent).not.toContain('날마다 센 수를 더했어요.')
  })

  it('AC-14907.4: 한 주 숫자 셋과 글이 시안과 같다', () => {
    const { container } = setup()
    press('한 주')
    expect(numbers()).toEqual(['오실 분107명▼ 52명12/7 주 159명', '진료70명▼ 33명12/7 주 103명', '주사37명▼ 19명12/7 주 56명'])
    const text = container.textContent
    expect(text).toContain('앞으로 올 날은 더 늘어요. 지금까지 원장님이 차트에 적은 예정만 센 수예요. 지난 날은 그날 아침까지 적혀 있던 예정이에요.')
    expect(text).toContain('도수 · 충격파 같은 치료만 받으러 오실 26명은 빼고 셌어요. 연골주사 · 비타민D를 다시 맞을 때가 된 분은 따로 12명이에요.')
    expect(text).toContain('날마다 센 수를 더했어요. 두 번 오실 분은 2명으로 세요.')
  })

  it('AC-14907.4: 한 달 숫자 셋이 시안과 같고, 다 지난 두 쪽이면 더 는다는 글이 없다', () => {
    const { container } = setup()
    press('한 달')
    expect(numbers()).toEqual(['오실 분466명▼ 169명11월 635명', '진료293명▼ 84명11월 377명', '주사173명▼ 85명11월 258명'])
    expect(screen.getByText(/오실 80명은 빼고 셌어요\. .* 따로 49명이에요\.$/)).toBeTruthy()
    expect(container.textContent).toContain('앞으로 올 날은 더 늘어요.')
    press('보는 달 하나 앞으로')
    expect(container.textContent).not.toContain('앞으로 올 날은 더 늘어요.')
  })

  it('AC-14907.4: 두 쪽이 같으면 `같음`이다', () => {
    const months = new Map([['2026-12', [{ day: '2026-12-15', visit: 4, inject: 1, therapy: 0, due: 0, came: 0, missed: 0 }, { day: '2026-12-08', visit: 3, inject: 2, therapy: 0, due: 0, came: 0, missed: 0 }]]])
    setup({ months })
    expect(numbers()).toEqual(['오실 분5명같음12월 8일 (화) 5명', '진료4명▲ 1명12월 8일 (화) 3명', '주사1명▼ 1명12월 8일 (화) 2명'])
  })

  it('AC-14907.4: 정기 주사 글은 켠 이름과 조사를 쓰고, 켠 것이 없으면 그 글이 없다', () => {
    setup({ labels: ['콘쥬란'] })
    expect(screen.getByText(/셌어요\. 콘쥬란을 다시 맞을 때가 된 분은 따로 2명이에요\.$/)).toBeTruthy()
    cleanup()
    const { container } = setup({ labels: [] })
    expect(screen.getByText('도수 · 충격파 같은 치료만 받으러 오실 5명은 빼고 셌어요.')).toBeTruthy()
    expect(container.textContent).not.toContain('다시 맞을 때')
  })

  it('AC-14907.4: 달력은 월~일 표이고 칸에 수 · 진료 · 주사 · 오늘 · 쉬는 날 이름이 있다', () => {
    setup()
    const table = within(calendar())
    expect(table.getAllByRole('columnheader').map((one) => one.textContent)).toEqual(['월', '화', '수', '목', '금', '토', '일'])
    expect(table.getAllByRole('row')).toHaveLength(6)
    expect(cell('12월 15일 (화) 진료 12명 주사 7명, 보는 날').textContent).toBe('1519127')
    expect(cell('12월 8일 (화) 진료 17명 주사 12명, 비교할 날')).toBeTruthy()
    expect(cell(/^12월 14일 \(월\)/).textContent).toBe('14오늘32239')
    const cells = table.getAllByRole('cell')
    expect(cells.find((one) => one.textContent === '25성탄절')?.querySelector('button')).toBeNull()
    expect(cells.find((one) => one.textContent === '1새해')).toBeTruthy()
    expect(cells.find((one) => one.textContent === '20')?.querySelector('button')).toBeNull()
  })

  it('AC-17118.4: 달력의 오늘 날짜 표지는 글자 표지 모양(ds.tone.badge)이고 숫자 · "오늘" 글은 그대로다', () => {
    setup()
    const today = cell(/^12월 14일 \(월\)/)
    expect(today.textContent).toBe('14오늘32239')
    const badge = within(today).getByText('14')
    expect(badge.tagName).toBe('B')
    expect([...badge.classList]).toEqual(expect.arrayContaining(ds.tone.badge.split(' ')))
    expect([...badge.classList]).not.toContain('bg-ink')
    expect([...badge.classList]).not.toContain('text-surface')
  })

  it('AC-14907.4: 쉬는 날인데 예정이 있으면 달력에도 수가 보이고 누를 수 있다', () => {
    setup({ months: new Map([['2026-12', [{ day: '2026-12-25', visit: 2, inject: 1, therapy: 0, due: 0, came: 0, missed: 0 }, { day: '2026-12-20', visit: 0, inject: 0, therapy: 3, due: 1, came: 0, missed: 0 }]]]) })
    fireEvent.click(cell('12월 25일 (금) 성탄절 진료 2명 주사 1명'))
    expect(now('보는')).toBe('12월 25일 (금)')
    // 치료만 있는 일요일은 쉬는 날 그대로다(칸의 수는 진료 + 주사)
    expect(within(calendar()).getAllByRole('cell').find((one) => one.textContent === '20')).toBeTruthy()
  })

  it('AC-14907.4: 달력 ◀ ▶는 달력만 넘기고 고른 날은 그대로다', () => {
    setup()
    press('달력 다음 달')
    expect(calendar('2027년 1월')).toBeTruthy()
    expect(now('보는')).toBe('12월 15일 (화)')
    press('달력 앞 달')
    press('달력 앞 달')
    expect(calendar('2026년 11월')).toBeTruthy()
  })

  it('AC-14907.4: 하루 견주기 막대는 오실 분 · 진료 · 주사이고 긴 쪽이 꽉 찬 길이다', () => {
    setup()
    expect(screen.getByRole('heading', { level: 3, name: '두 날 견주기' })).toBeTruthy()
    expect(bodyRows('두 날 견주기')).toEqual([
      ['오실 분', '19명29명', '▼ 10'],
      ['진료', '12명17명', '▼ 5'],
      ['주사', '7명12명', '▼ 5'],
    ])
    const first = pairs('두 날 견주기').getAllByRole('row')[1]
    expect(first.textContent).toContain('보는 날 진료 12명, 주사 7명, 모두 19명')
    expect(first.textContent).toContain('비교할 날 29명')
    expect([...first.querySelectorAll<HTMLElement>('[data-bar]')].map((one) => one.style.width)).toEqual(['65.5%', '100%'])
  })

  it('AC-14907.4: 한 주 견주기는 요일마다이고 공휴일은 쉬는 날이다', () => {
    setup()
    press('한 주')
    expect(bodyRows('요일마다 견주기')[0]).toEqual(['월요일12/14 · 12/7', '32명34명', '▼ 2'])
    expect(bodyRows('요일마다 견주기')).toHaveLength(6)
    press('다음 주')
    expect(bodyRows('요일마다 견주기')[4]).toEqual(['금요일12/25 · 12/18', '쉬는 날14명', ''])
  })

  it('AC-14907.4: 한 달 견주기는 일주일씩이다', () => {
    setup()
    press('한 달')
    expect(bodyRows('일주일씩 견주기')).toEqual([
      ['1일~7일', '161명139명', '▲ 22'],
      ['8일~14일', '157명157명', '같음'],
      ['15일~21일', '90명161명', '▼ 71'],
      ['22일~28일', '43명150명', '▼ 107'],
      ['29일~끝', '15명28명', '▼ 13'],
    ])
  })
})

describe('AC-14907.5 읽는 중 · 못 읽음 · 먼저 온 쪽', () => {
  it('AC-14907.5: 아무 달도 없으면 0명이 아니라 –이고 읽는 중 글이 몇 번째인지 말한다', () => {
    const { container } = setup({ months: new Map(), reading: { done: 1, total: 5 } })
    expect(screen.getByRole('status').textContent).toBe('비트에서 지난 기록을 읽는 중이에요 2/5')
    expect(numbers()).toEqual(['오실 분–12월 8일 (화) –', '진료–12월 8일 (화) –', '주사–12월 8일 (화) –'])
    expect(container.textContent).not.toMatch(/(^|[^0-9])0명/)
    expect(screen.getByText('도수 · 충격파 같은 치료만 받으러 오실 –명은 빼고 셌어요. 연골주사 · 비타민D를 다시 맞을 때가 된 분은 따로 –명이에요.')).toBeTruthy()
    expect(cell('12월 15일 (화) 아직 세지 않았어요, 보는 날').textContent).toBe('15–')
    expect(bodyRows('두 날 견주기')[0]).toEqual(['오실 분', '––', ''])
  })

  it('AC-14907.5: 마지막 조각을 읽은 뒤에도 전체를 넘지 않고, 아직 순서를 모르면 글만 보인다', () => {
    const { again } = setup({ months: new Map(), reading: { done: 5, total: 5 } })
    expect(screen.getByRole('status').textContent).toBe('비트에서 지난 기록을 읽는 중이에요 5/5')
    again({ reading: null })
    expect(screen.getByRole('status').textContent).toBe('비트에서 지난 기록을 읽는 중이에요')
  })

  it('AC-14907.5: 읽은 달에서 빠진 날은 0명이다', () => {
    setup({ months: new Map([['2026-12', []]]) })
    expect(numbers()[0]).toBe('오실 분0명같음12월 8일 (화) 0명')
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('AC-14907.5: 먼저 된 쪽을 먼저 보이고 모르는 쪽은 –이며 차이는 없다', () => {
    const { again } = setup({ months: monthsOf('2026-12'), reading: { done: 2, total: 4 } })
    press('한 달')
    expect(numbers()[0]).toBe('오실 분466명11월 –')
    expect(bodyRows('일주일씩 견주기')[0]).toEqual(['1일~7일', '161명–', ''])
    again({ months: monthsOf('2026-11'), reading: { done: 2, total: 4 } })
    expect(numbers()[0]).toBe('오실 분–11월 635명')
    again({ months: monthsOf('2026-11', '2026-12') })
    expect(numbers()[0]).toBe('오실 분466명▼ 169명11월 635명')
  })

  it('AC-14907.5: 달력의 앞뒤 달 칸은 그 달을 읽었을 때만 수를 보인다', () => {
    const { again } = setup({ months: monthsOf('2026-12') })
    expect(cell(/^11월 30일 \(월\)/).textContent).toBe('30')
    expect(screen.queryByRole('status')).toBeNull() // 앞뒤 달은 기다리지 않는다
    again({ months: monthsOf('2026-12', '2026-11') })
    expect(cell(/^11월 30일 \(월\)/).textContent).toBe('30281810')
  })

  it('AC-14907.5: 못 읽으면 오류 번호와 [다시 읽기]이고 누르면 다시 읽는다', () => {
    const { retry, again } = setup({ months: monthsOf('2026-12'), errors: new Map([['2026-11', 'E-BRIDGE-DISCONNECTED']]) })
    expect(screen.queryByRole('alert')).toBeNull() // 지금 보는 것은 다 읽었다
    press('한 달')
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toBe('이 기간을 다 읽지 못했어요.오류 번호 E-BRIDGE-DISCONNECTED다시 읽기')
    expect(screen.queryByRole('status')).toBeNull()
    expect(numbers()[0]).toBe('오실 분466명11월 –')
    fireEvent.click(within(alert).getByRole('button', { name: '다시 읽기' }))
    expect(retry).toHaveBeenCalledTimes(1)
    again({ errors: new Map(), reading: { done: 0, total: 3 } })
    expect(screen.getByRole('status').textContent).toBe('비트에서 지난 기록을 읽는 중이에요 1/3')
  })

  it('AC-14907.5: 정기 주사 기록을 못 읽었으면 그 수는 0이 아니라 –이다', () => {
    setup({ recallOff: true })
    expect(screen.getByText('도수 · 충격파 같은 치료만 받으러 오실 5명은 빼고 셌어요. 연골주사 · 비타민D를 다시 맞을 때가 된 분은 따로 –명이에요.')).toBeTruthy()
    cleanup()
    setup({ recallOff: true, labels: [] }) // 설정을 못 읽으면 이름도 모른다
    expect(screen.getByText(/셌어요\. 정기 주사를 다시 맞을 때가 된 분은 따로 –명이에요\.$/)).toBeTruthy()
  })

  it('AC-14907.5: 보려는 달은 보는 쪽 먼저 · 비교할 쪽 나중으로, 바뀔 때만 알린다', () => {
    const { want, again } = setup()
    expect(want.mock.calls).toEqual([[['2026-12']]])
    const later = vi.fn()
    again({ reading: { done: 1, total: 2 }, want: later }) // 같은 달이면 want가 바뀌어도 다시 부르지 않는다
    expect(later).not.toHaveBeenCalled()
    press('보는 날 하나 뒤로') // 같은 달
    expect(later).not.toHaveBeenCalled()
    press('한 달')
    expect(later.mock.calls).toEqual([[['2026-12', '2026-11']]])
    press('달력 다음 달')
    expect(later.mock.calls.at(-1)).toEqual([['2026-12', '2027-01', '2026-11']])
  })
})

describe('AC-14907.6 명단 보기', () => {
  it('AC-14907.6: 누르면 그 기간(오늘부터)으로 연다', () => {
    const { onList } = setup()
    press('이날 오실 분 명단 보기')
    expect(onList).toHaveBeenLastCalledWith('2026-12-15', '2026-12-15')
    press('한 주')
    press('이 주 오실 분 명단 보기')
    expect(onList).toHaveBeenLastCalledWith('2026-12-14', '2026-12-20')
    press('한 달')
    press('이 달 오실 분 명단 보기')
    expect(onList).toHaveBeenLastCalledWith('2026-12-14', '2026-12-31')
  })

  it('AC-14907.6: 다 지난 기간이면 단추가 없다', () => {
    setup()
    press('한 주')
    press('보는 주 하나 앞으로')
    expect(screen.queryByRole('button', { name: /명단 보기/ })).toBeNull()
  })
})

describe('mobile-ui 폰 고르기 줄', () => {
  it('AC-18704.1: 768px 미만에서 고르기 줄을 담은 격자 칸은 단추 묶음 폭만큼 늘지 않는다(768px 이상 그대로)', () => {
    setup()
    const rows = screen.getByRole('group', { name: '얼마씩 볼까요' }).parentElement!.parentElement!
    expect(rows.className).toContain('mt-4 grid gap-2')
    expect(rows.classList.contains('max-md:grid-cols-[minmax(0,1fr)]')).toBe(true)
  })
})
