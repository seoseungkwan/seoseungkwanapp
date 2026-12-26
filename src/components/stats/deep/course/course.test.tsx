// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { courseTable, tableCopy } from '@/lib/analytics/course/view'
import { CountedStoreError } from '@/lib/storage/counted'
import { readCourse, saveCourse } from '@/lib/storage/courses'
import { listStatsRxGroups } from '@/lib/storage/statsRxGroups'
import type { CourseBody, CourseDx, CourseSaved, CourseTotals } from '@/types/course'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { StatsLoaded } from '@/types/stats'
import { ViewingProvider } from '@/components/shell/viewing'
import { groupDefs, groupKey } from '../../treatmentView'
import { FOR_LOAD_LIMIT_MS } from '../../useStatsRxGroups'
import { CoursePane, type CoursePaneProps } from './CoursePane'
import { ExplainScreen } from './ExplainScreen'
import { useCourse, type Course } from './useCourse'

// 우리 의원 경험 화면(spec dx-course TASK-4): 깊이 보기 [병마다 경과] 칸 셋 · 환자분께 보여 드리는 화면 · 읽기와 세기. 상병 이름과 숫자는 지어낸 값이다

vi.mock('@/lib/storage/courses', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage/courses')>()), readCourse: vi.fn(), saveCourse: vi.fn() }))
vi.mock('@/lib/storage/statsRxGroups', () => ({ listStatsRxGroups: vi.fn() }))
vi.mock('@/lib/precheck/sam/dxNames', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/precheck/sam/dxNames')>()),
  loadDxNames: async () => ({ M75: '어깨병변', M750: '어깨의 유착성 관절낭염', M751: '회전근개증후군', M54: '등통증' }),
}))

const twelve = (list: number[]) => [...list, ...Array.from({ length: 12 - list.length }, () => 0)]
const dx = (over: Partial<CourseDx> = {}): CourseDx => ({
  code: 'M75',
  n: 100,
  visits: [20, 10, 15, 15, 10, 10, 5, 5, 5, 3, 1, 1],
  weeks: twelve([25, 10, 10, 10, 15, 10, 10, 10]),
  gap: 4,
  rx: [{ id: 'inj', people: 61, days: 2 }, { id: 'pt', people: 50, days: 4 }, { id: 'x', people: 40, days: 1 }],
  ...over,
})
const once = (code: string, n: number) => dx({ code, n, visits: [n], weeks: twelve([n]), gap: null, rx: [] })
const BODY: CourseBody = {
  v: 1,
  span: { from: '2025-10-01', to: '2026-09-30' },
  names: { inj: '주사치료', pt: '물리치료', x: '엑스레이' },
  dx: [dx(), dx({ code: 'M750', n: 60, visits: [30, 30], weeks: twelve([30, 30]), gap: 7, rx: [] }), once('M54', 41), once('M751', 25)],
}
const SAVED: CourseSaved = { body: BODY, savedAt: '2026-12-26T03:00:00+00:00', hospitalId: 'h-1' }

beforeEach(() => {
  vi.mocked(readCourse).mockReset().mockResolvedValue(SAVED)
  vi.mocked(saveCourse).mockReset().mockImplementation(async (body) => ({ body, savedAt: '2026-12-27T03:00:00+00:00', hospitalId: 'h-1' }))
  vi.mocked(listStatsRxGroups).mockReset().mockImplementation(async () => [...GROUPS])
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const course = (over: Partial<Course> = {}): Course => ({ state: 'ready', saved: SAVED, code: '', pick: vi.fn(), counting: false, step: null, problem: null, newer: null, retry: vi.fn(), count: vi.fn(async () => undefined), ...over })
function draw(over: Partial<CoursePaneProps> = {}, state: Partial<Course> = {}) {
  const props: CoursePaneProps = { course: course(state), can: 'yes', busy: false, onCount: vi.fn(), onToast: vi.fn(), ...over }
  render(<CoursePane {...props} />)
  return props
}
const card = (name: string) => screen.getByRole('region', { name })
const rowsOf = (name: string) =>
  within(card(name))
    .getAllByRole('row')
    .slice(1)
    .map((row) => [within(row).getByRole('rowheader').textContent, ...within(row).getAllByRole('cell').map((one) => one.textContent)])

describe('[병마다 경과]', () => {
  it('AC-21801.3: 읽는 중 · 읽기 실패 · 아직 센 적 없음 · 상병 없음', () => {
    draw({}, { state: 'reading', saved: null })
    expect(screen.getByRole('status').textContent).toBe('읽는 중이에요')
    cleanup()
    const { course: failed } = draw({}, { state: 'failed', saved: null })
    expect(screen.getByRole('alert').textContent).toContain('E-STATS-READ-FAILED')
    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }))
    expect(failed.retry).toHaveBeenCalledTimes(1)
    cleanup()
    draw({}, { saved: null })
    expect(document.body.textContent).toContain('아직 센 적이 없어요. 비트 PC에서 [비트에서 세기]를 누르면 보여요')
    expect(screen.getByRole('button', { name: '비트에서 세기' })).toBeTruthy()
    expect(screen.queryAllByRole('region')).toEqual([])
    cleanup()
    draw({}, { saved: { ...SAVED, body: { ...BODY, dx: [] } } })
    expect(document.body.textContent).toContain('열두 달 동안 새로 20분 이상 오신 상병이 아직 없어요')
  })

  it('AC-21801.4: 언제 오신 분을 언제 셌는지 보이고, 처음에는 가장 많은 상병이며 고르면 알린다', async () => {
    const { course: shown } = draw()
    expect(document.body.textContent).toContain('2025년 10월 ~ 2026년 9월에 새로 오신 분을 12주 동안 센 숫자예요')
    expect(document.body.textContent).toContain('2026년 12월 26일에 셌어요')
    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: '상병' })
    expect(select.value).toBe('M75')
    await waitFor(() => expect([...select.options].map((one) => one.textContent)).toEqual(['M75 어깨병변 · 100분', 'M54 등통증 · 41분']))
    fireEvent.change(select, { target: { value: 'M54' } })
    expect(shown.pick).toHaveBeenCalledWith('M54')
  })

  it('AC-21801.4, AC-21804.2, AC-21804.6: 환자분께 보여 드릴 숫자', () => {
    draw()
    const text = card('환자분께 보여 드릴 숫자').textContent!
    for (const one of ['보통 몇 번', '4번', '100명 중 60명은 2~6번 오셨어요', '보통 언제까지', '4주째까지', '두 번째는 보통', '4일 뒤', '보통은 오신 분들을 차례로 세웠을 때 한가운데 분의 숫자예요', '새로 오신 날부터 12주 안에서', '새로 오신 분에는 이 병으로 석 달 넘게 안 오시다 다시 오신 분도 들어 있어요']) expect(text, one).toContain(one)
    const bands = within(card('환자분께 보여 드릴 숫자')).getByRole('list', { name: '몇 번 오셨나요' })
    expect(within(bands).getAllByRole('listitem').map((one) => one.textContent)).toEqual(['1번100명 중 20명', '2~3번100명 중 25명', '4~6번100명 중 35명', '7~10번100명 중 18명', '11번 이상100명 중 2명'])
    const rx = within(card('환자분께 보여 드릴 숫자')).getByRole('list', { name: '무엇을 받으셨나요' })
    expect(within(rx).getAllByRole('listitem').map((one) => one.textContent)).toEqual(['주사치료100명 중 61명보통 2번', '물리치료100명 중 50명보통 4번', '엑스레이100명 중 40명보통 1번'])
    cleanup()
    draw({}, { code: 'M54' })
    const alone = card('환자분께 보여 드릴 숫자').textContent!
    for (const one of ['100명 중 100명은 1번 오셨어요', '두 번째는 보통–', '두 번 오신 분이 없어요', '보여 드릴 치료가 없어요']) expect(alone, one).toContain(one)
  })

  it('AC-21804.1, AC-21804.7: [환자분께 보여 드리기]는 고른 상병으로 새 창을 열고, 광고 심의 말이 옆에 있다', () => {
    draw({}, { code: 'M750' })
    const link = within(card('환자분께 보여 드릴 숫자')).getByRole('link', { name: '환자분께 보여 드리기' })
    expect([link.getAttribute('href'), link.getAttribute('target')]).toEqual(['/stats/explain?dx=M750', '_blank'])
    expect(card('환자분께 보여 드릴 숫자').textContent).toContain('광고나 블로그에 쓰기 전에는 의료광고 심의를 먼저 알아봐 주세요')
  })

  it('AC-21805.1, AC-21805.2: 몇 번째에서 끊기나 — 여섯째까지, 20명 이상 온 줄 가운데 가장 높은 비율에 표시', () => {
    draw()
    expect(rowsOf('몇 번째에서 끊기나')).toEqual([
      ['1번째', '100명', '20명', '20.0%'],
      ['2번째', '80명', '10명', '12.5%'],
      ['3번째', '70명', '15명', '21.4%'],
      ['4번째', '55명', '15명', '27.2%'],
      ['5번째', '40명', '10명', '25.0%'],
      ['6번째가장 많이 끊김', '30명', '10명', '33.3%'],
    ])
    expect(card('몇 번째에서 끊기나').textContent).toContain('나아서 안 오신 분도 들어 있어요')
  })

  it('AC-21806.1, AC-21806.3: 상병마다 한눈에 — 앞 세 자리 상병만, 이름을 누르면 골라지고, 복사 글이 표와 같다', async () => {
    const copied: string[] = []
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (text: string) => void copied.push(text) } })
    const { course: shown, onToast } = draw()
    await waitFor(() =>
      expect(rowsOf('상병마다 한눈에')).toEqual([
        ['M75 어깨병변', '100명', '4번', '20.0%', '4일', '4주째', '주사치료 · 물리치료'],
        ['M54 등통증', '41명', '1번', '100.0%', '–', '1주째', '–'],
      ]),
    )
    const names = within(card('상병마다 한눈에')).getAllByRole('button', { pressed: false })
    fireEvent.click(names.find((one) => one.textContent === 'M54 등통증')!)
    expect(shown.pick).toHaveBeenCalledWith('M54')
    expect(within(card('상병마다 한눈에')).getByRole('button', { name: 'M75 어깨병변' }).getAttribute('aria-pressed')).toBe('true')
    await act(async () => void fireEvent.click(within(card('상병마다 한눈에')).getByRole('button', { name: '표 복사' })))
    expect(copied).toEqual([tableCopy(courseTable(BODY), (code) => ({ M75: '어깨병변', M54: '등통증' })[code] ?? '')])
    expect(onToast).toHaveBeenCalledWith('표를 복사했어요. 엑셀에 붙여 넣으세요')
  })

  it('AC-21806.1: 열다섯 줄까지 보이고 [모두 보기]를 누르면 나머지도 보인다. 복사는 늘 모두다', () => {
    const many = Array.from({ length: 18 }, (_, i) => once(`S${10 + i}`, 60 - i))
    draw({}, { saved: { ...SAVED, body: { ...BODY, dx: many } } })
    expect(rowsOf('상병마다 한눈에')).toHaveLength(15)
    fireEvent.click(screen.getByRole('button', { name: '모두 보기(18)' }))
    expect(rowsOf('상병마다 한눈에')).toHaveLength(18)
    expect(screen.queryByRole('button', { name: /모두 보기/ })).toBeNull()
  })

  it('AC-21806.2: 네 자리 상병이 20명 이상이면 이름과 함께 고르고, 없으면 고르는 칸이 없다', async () => {
    const { course: shown } = draw({}, { code: 'M750' })
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: '상병' }).value).toBe('M75')
    const fine = screen.getByRole<HTMLSelectElement>('combobox', { name: '자세한 상병' })
    expect(fine.value).toBe('M750')
    await waitFor(() => expect([...fine.options].map((one) => one.textContent)).toEqual(['M75 모두 · 100분', 'M750 어깨의 유착성 관절낭염 · 60분', 'M751 회전근개증후군 · 25분']))
    fireEvent.change(fine, { target: { value: 'M751' } })
    expect(shown.pick).toHaveBeenCalledWith('M751')
    expect(rowsOf('몇 번째에서 끊기나')[0]).toEqual(['1번째', '60명', '30명', '50.0%'])
    cleanup()
    draw({}, { code: 'M54' })
    expect(screen.queryByRole('combobox', { name: '자세한 상병' })).toBeNull()
  })

  it('AC-21806.2: 앞 세 자리로는 20명이 안 되고 네 자리로만 되는 상병은 네 자리 그대로 고르고 표에 나온다', async () => {
    draw({}, { saved: { ...SAVED, body: { ...BODY, dx: [once('M750', 25), once('M751', 21)] } } })
    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: '상병' })
    expect(select.value).toBe('M750')
    await waitFor(() => expect([...select.options].map((one) => one.textContent)).toEqual(['M750 어깨의 유착성 관절낭염 · 25분', 'M751 회전근개증후군 · 21분']))
    expect(screen.queryByRole('combobox', { name: '자세한 상병' })).toBeNull()
    expect(rowsOf('상병마다 한눈에').map(([name]) => name)).toEqual(['M750 어깨의 유착성 관절낭염', 'M751 회전근개증후군'])
  })

  it('AC-21803.1, AC-21803.2, AC-21803.5: 세기 단추는 비트 PC에서만, 세는 동안과 다른 일이 도는 동안 눌리지 않고, 더 새 달을 알린다', () => {
    const { onCount } = draw({}, { newer: '2026-10' })
    const again = screen.getByRole<HTMLButtonElement>('button', { name: '다시 세기' })
    expect(document.body.textContent).toContain('1~2분 걸려요. 진료가 한가할 때 눌러 주세요')
    expect(document.body.textContent).toContain('2026년 10월에 오신 분까지 셀 수 있어요')
    fireEvent.click(again)
    expect(onCount).toHaveBeenCalledTimes(1)
    cleanup()
    const { onCount: held } = draw({ busy: true }, { counting: true })
    const running = screen.getByRole<HTMLButtonElement>('button', { name: '세는 중이에요' })
    fireEvent.click(running)
    expect([running.getAttribute('aria-busy'), vi.mocked(held).mock.calls.length]).toEqual(['true', 0])
    cleanup()
    draw({ busy: true })
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '다시 세기' }).disabled).toBe(true)
    cleanup()
    draw({ can: 'wait' })
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '다시 세기' }).disabled).toBe(true)
    expect(document.body.textContent).toContain('병원 정보를 아직 읽지 못해 셀 수 없어요')
    cleanup()
    draw({ can: 'no' }, { newer: '2026-10' })
    expect(screen.queryByRole('button', { name: /세기/ })).toBeNull()
    expect(document.body.textContent).toContain('비트 PC에서 열면 셀 수 있어요')
    expect(document.body.textContent).not.toContain('2026년 10월에 오신 분까지')
    expect(card('환자분께 보여 드릴 숫자')).toBeTruthy()
  })

  it('AC-21803.4: 세다가 막히면 앞에 센 것을 보인 채 오류 카드가 나온다', () => {
    draw({}, { problem: 'E-COURSE-NO-DX' })
    expect(screen.getByRole('alert').textContent).toContain('E-COURSE-NO-DX')
    expect(card('환자분께 보여 드릴 숫자')).toBeTruthy()
  })
})

const GROUPS: readonly StatsRxGroup[] = [
  { id: 'a', name: '주사치료', codes: ['KK061'], sortOrder: 0 },
  { id: 'b', name: '이름만 다른 같은 묶음', codes: ['KK061'], sortOrder: 1 },
  { id: 'c', name: '물리치료', codes: ['MM010'], sortOrder: 2 },
  { id: 'd', name: '빈 묶음', codes: [], sortOrder: 3 },
]
const KEY = groupKey(['KK061'])
const TOTALS: CourseTotals = { span: BODY.span, dx: [dx({ rx: [{ id: KEY, people: 61, days: 2 }] })] }
type Ask = Parameters<typeof useCourse>[0]
const COUNTED = { quality: 'valid', course: TOTALS } as StatsLoaded
const hook = (over: Partial<Ask> = {}) => {
  const load = vi.fn<Ask['load']>(async () => COUNTED)
  return { load, ...renderHook((props: Partial<Ask>) => useCourse({ on: true, today: '2026-12-27', groups: GROUPS, load, ...over, ...props }), { initialProps: {} }) }
}

describe('보는 의원', () => {
  it('AC-21901.5: 보던 의원의 것이 아니면 숫자를 보이지 않는다', () => {
    render(
      <ViewingProvider viewing={{ hospitalId: 'h-2', name: '보는가짜의원' }}>
        <CoursePane course={course()} can="no" busy={false} onCount={vi.fn()} onToast={vi.fn()} />
      </ViewingProvider>,
    )
    expect(screen.getByText('보는 의원이 바뀌었어요. 화면을 새로 고쳐 주세요')).toBeTruthy()
    expect(screen.queryAllByRole('region')).toHaveLength(0)
  })
})

describe('읽기와 세기', () => {
  it('AC-21801.2: 누르기 전에는 읽지 않고, 한 번 읽으면 옮겼다 와도 다시 읽지 않는다. 읽기 실패는 다시 읽을 수 있다', async () => {
    const { result, rerender } = hook({ on: false })
    expect(readCourse).not.toHaveBeenCalled()
    rerender({ on: true })
    await waitFor(() => expect(result.current.saved).toEqual(SAVED))
    rerender({ on: false })
    rerender({ on: true })
    expect(readCourse).toHaveBeenCalledTimes(1)
    cleanup()
    vi.mocked(readCourse).mockReset().mockRejectedValueOnce(new CountedStoreError('E-STATS-READ-FAILED')).mockResolvedValue(null)
    const failed = hook()
    await waitFor(() => expect(failed.result.current.state).toBe('failed'))
    act(() => failed.result.current.retry())
    await waitFor(() => expect([failed.result.current.state, failed.result.current.saved]).toEqual(['ready', null]))
  })

  it('AC-21803.1, AC-21803.3, AC-21803.6: 비트를 한 번 읽어 세고, 쓰인 묶음 이름만 붙여 저장한 뒤 화면을 바꾼다', async () => {
    const { result, load } = hook()
    await waitFor(() => expect(result.current.saved).toEqual(SAVED))
    let done!: (view: StatsLoaded) => void
    load.mockImplementationOnce(() => new Promise((resolve) => (done = resolve)))
    let running!: Promise<void>
    act(() => void (running = result.current.count()))
    expect(result.current.counting).toBe(true)
    await waitFor(() => expect(load).toHaveBeenCalled())
    expect(load).toHaveBeenCalledExactlyOnceWith({ range: { from: '2025-07-03', to: '2026-12-22' }, course: { from: '2025-10-01', to: '2026-09-30' }, groups: groupDefs(GROUPS) })
    await act(async () => {
      done(COUNTED)
      await running
    })
    const body = { v: 1, ...TOTALS, names: { [KEY]: '주사치료' } }
    expect(saveCourse).toHaveBeenCalledExactlyOnceWith(body)
    expect(result.current).toMatchObject({ counting: false, problem: null, saved: { body, savedAt: '2026-12-27T03:00:00+00:00', hospitalId: 'h-1' } })
  })

  it('AC-21803.4: 옛 도우미 · 읽기 실패 · 저장 실패는 번호를 남기고 앞에 센 것을 그대로 둔다', async () => {
    const { result, load } = hook()
    await waitFor(() => expect(result.current.saved).toEqual(SAVED))
    const fail = async (code: string) => {
      await act(async () => await result.current.count())
      expect([result.current.problem, result.current.saved, result.current.counting]).toEqual([code, SAVED, false])
    }
    load.mockResolvedValueOnce({ quality: 'valid', course: null } as StatsLoaded)
    await fail('E-COURSE-NO-DX')
    load.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'E-BIT-READ-FAILED' }))
    await fail('E-BIT-READ-FAILED')
    // 줄이 너무 많다는 말은 '기간을 줄이라'가 아니라 이 화면에 맞는 말로 바꾼다
    load.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'E-STATS-TOO-BIG' }))
    await fail('E-COURSE-TOO-BIG')
    // 차트번호가 없거나 겹친 접수가 있으면 저장하지 않는다
    load.mockResolvedValueOnce({ ...COUNTED, quality: 'incomplete' })
    await fail('E-BIT-DATA-UNSURE')
    expect(saveCourse).not.toHaveBeenCalled()
    vi.mocked(saveCourse).mockRejectedValueOnce(new CountedStoreError('E-COURSE-SAVE-FAILED'))
    await fail('E-COURSE-SAVE-FAILED')
    await act(async () => await result.current.count())
    expect(result.current.problem).toBeNull()
  })

  it('AC-21803.8: 세는 동안 묶음을 고쳐도 세기 시작할 때 읽은 묶음과 그 이름으로 저장한다', async () => {
    const { result, load, rerender } = hook()
    await waitFor(() => expect(result.current.saved).toEqual(SAVED))
    let done!: (view: StatsLoaded) => void
    load.mockImplementationOnce(() => new Promise((resolve) => (done = resolve)))
    let running!: Promise<void>
    act(() => void (running = result.current.count()))
    await waitFor(() => expect(load).toHaveBeenCalled())
    rerender({ groups: [{ id: 'a', name: '이름도 처방도 바뀐 묶음', codes: ['KK061', 'KK062'], sortOrder: 0 }] })
    await act(async () => {
      done(COUNTED)
      await running
    })
    expect(vi.mocked(saveCourse).mock.calls[0]![0].names).toEqual({ [KEY]: '주사치료' })
  })

  it('AC-21803.3, AC-21803.8: 다른 기기에서 고친 묶음은 읽어서 세되, 저장된 묶음이 없거나 못 읽으면 화면의 묶음으로 센다. 둘 다 없으면 세지 않는다', async () => {
    const other: StatsRxGroup[] = [{ id: 'z', name: '다른 기기에서 고친 묶음', codes: ['KK061'], sortOrder: 0 }]
    const { result, load, rerender } = hook()
    await waitFor(() => expect(result.current.saved).toEqual(SAVED))
    const count = () => act(async () => await result.current.count())
    vi.mocked(listStatsRxGroups).mockResolvedValueOnce(other)
    await count()
    expect(load.mock.lastCall![0].groups).toEqual(groupDefs(other))
    expect(vi.mocked(saveCourse).mock.lastCall![0].names).toEqual({ [KEY]: '다른 기기에서 고친 묶음' })
    vi.mocked(listStatsRxGroups).mockResolvedValueOnce([])
    await count()
    expect(load.mock.lastCall![0].groups).toEqual(groupDefs(GROUPS))
    vi.mocked(listStatsRxGroups).mockRejectedValueOnce(new Error('x'))
    await count()
    expect(load.mock.lastCall![0].groups).toEqual(groupDefs(GROUPS))
    rerender({ groups: null })
    vi.mocked(listStatsRxGroups).mockRejectedValueOnce(new Error('x'))
    await count()
    expect([result.current.problem, load.mock.calls.length, vi.mocked(saveCourse).mock.calls.length]).toEqual(['E-COURSE-NO-GROUPS', 3, 3])
  })

  it('AC-21803.8: 묶음 읽기가 멈춰도 5초 뒤에는 화면의 묶음으로 센다', async () => {
    const { result, load } = hook()
    await waitFor(() => expect(result.current.saved).toEqual(SAVED))
    vi.useFakeTimers()
    try {
      vi.mocked(listStatsRxGroups).mockReturnValueOnce(new Promise(() => undefined))
      let running!: Promise<void>
      act(() => void (running = result.current.count()))
      await act(async () => await vi.advanceTimersByTimeAsync(FOR_LOAD_LIMIT_MS - 1))
      expect(load).not.toHaveBeenCalled()
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1)
        await running
      })
      expect(load.mock.lastCall![0].groups).toEqual(groupDefs(GROUPS))
    } finally {
      vi.useRealTimers()
    }
  })

  it('AC-21803.5: 저장된 것보다 더 새 달까지 셀 수 있으면 그 달을 준다', async () => {
    const { result, rerender } = hook()
    await waitFor(() => expect(result.current.saved).toEqual(SAVED))
    expect(result.current.newer).toBeNull()
    rerender({ today: '2027-01-24' })
    expect(result.current.newer).toBe('2026-10')
  })
})

describe('환자분께 보여 드리는 화면', () => {
  const show = async (code?: string) => {
    render(<ExplainScreen hospitalId="h-1" hospitalName="가짜정형외과" code={code} />)
    return screen.findByRole('dialog')
  }
  it('AC-21804.1 ~ AC-21804.3: 큰 글씨로 병 이름 · 숫자 · 늘 보이는 말이 있고, 끊기는 곳 · 표 · 광고 말은 없다', async () => {
    const dialog = await show('M75')
    await waitFor(() => expect(within(dialog).getByRole('heading', { level: 1 }).textContent).toBe('어깨병변'))
    const text = dialog.textContent!
    for (const one of ['가짜정형외과', '저희 의원에 이 병으로 새로 오신 100분이 12주 동안 어떻게 다니셨는지 센 숫자예요', '100명 중 60명은 2~6번 오셨어요', '4주째까지', '4일 뒤', '2025년 10월 ~ 2026년 9월에 새로 오신 분', '석 달 넘게 안 오시다 다시 오신 분도 들어 있어요', '이만큼 오면 낫는다는 뜻이 아니에요. 사람마다 증상과 치료가 달라서, 몇 번 오실지는 원장님과 정해요.']) expect(text, one).toContain(one)
    for (const one of ['끊', '매출', '광고', '한 번만 오신', '다시 세기', 'M75 ', '처음', '묶음']) expect(within(dialog).getByRole('main').textContent, one).not.toContain(one)
    expect(within(dialog).getByRole('link', { name: '통계로 돌아가기' }).getAttribute('href')).toBe('/stats')
  })
  it('AC-21804.4: 다른 병을 고르면 그 자리에서 바뀌고, 주소의 상병이 목록에 없으면 가장 많은 상병이다', async () => {
    const dialog = await show('Z99')
    const select = within(dialog).getByRole<HTMLSelectElement>('combobox', { name: '상병' })
    expect(select.value).toBe('M75')
    fireEvent.change(select, { target: { value: 'M54' } })
    await waitFor(() => expect(within(dialog).getByRole('heading', { level: 1 }).textContent).toBe('등통증'))
    expect(dialog.textContent).toContain('새로 오신 41분이')
    expect(readCourse).toHaveBeenCalledTimes(1)
  })
  it('AC-21804.1, AC-21804.4: 글쇠만으로 상병을 고르고 나갈 수 있고, 기기의 뒤로 가기는 [통계로 돌아가기]를 누른다', async () => {
    const dialog = await show('M75')
    const first = await within(dialog).findByRole('combobox', { name: '상병' })
    const back = within(dialog).getByRole('link', { name: '통계로 돌아가기' })
    expect(document.activeElement).toBe(dialog)
    fireEvent.keyDown(dialog, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(back)
    fireEvent.keyDown(back, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
    expect(dialog.querySelector('[data-back-close]')).toBe(back)
  })
  it('AC-21804.8: 읽은 줄이 화면 이름의 의원 것이 아니면 숫자를 보이지 않는다', async () => {
    const CHANGED = '보는 의원이 바뀌었어요. 화면을 새로 고쳐 주세요'
    const drawAs = (viewing: { hospitalId: string; name: string } | null) =>
      render(
        <ViewingProvider viewing={viewing}>
          <ExplainScreen hospitalId="h-1" hospitalName="가짜정형외과" />
        </ViewingProvider>,
      )
    drawAs({ hospitalId: 'h-2', name: '다른가짜의원' })
    expect(await screen.findByText(CHANGED)).toBeTruthy()
    expect(document.body.textContent).not.toContain('새로 오신')
    cleanup()
    vi.mocked(readCourse).mockResolvedValue({ ...SAVED, hospitalId: 'h-2' })
    drawAs({ hospitalId: 'h-2', name: '다른가짜의원' })
    await waitFor(() => expect(document.body.textContent).toContain('새로 오신 100분이'))
    expect(document.body.textContent).toContain('다른가짜의원')
    cleanup()
    drawAs(null)
    expect(await screen.findByText(CHANGED)).toBeTruthy()
  })
  it('AC-21804.5: 저장된 것이 없거나 읽지 못하면 그렇게 말한다', async () => {
    vi.mocked(readCourse).mockResolvedValueOnce(null)
    await show()
    expect(await screen.findByText('아직 센 적이 없어요. 통계 › 깊이 보기 › 병마다 경과에서 먼저 세어 주세요')).toBeTruthy()
    cleanup()
    vi.mocked(readCourse).mockRejectedValueOnce(new CountedStoreError('E-STATS-READ-FAILED'))
    await show()
    expect((await screen.findByRole('alert')).textContent).toContain('E-STATS-READ-FAILED')
    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }))
    await waitFor(() => expect(document.body.textContent).toContain('새로 오신 100분이'))
  })
})
