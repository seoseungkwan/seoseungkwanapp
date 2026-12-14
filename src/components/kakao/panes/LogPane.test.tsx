// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { phonesOf } from '@/lib/kakao/view'
import { KakaoStorageError, listKakaoLog } from '@/lib/storage/kakao'
import type { KakaoMsg } from '@/types/kakao'
import type { KakaoHelper } from '../useKakaoHelper'
import { LogPane, type LogPaneProps } from './LogPane'

// 안 탭 '보낸 기록'(spec kakao-alimtalk REQ-11304, 시안 ?s=log, TASK-11). 저장 층과 도우미는 흉내 낸다.
// 이름 · 차트번호 · 번호는 모두 지어낸 것이다. 오늘 = 2026-12-14(월) 14:20

vi.mock('@/lib/storage/kakao', async (original) => ({ ...(await original<object>()), listKakaoLog: vi.fn() }))

const NOW = new Date('2026-12-14T14:20:00+09:00')
const msg = (id: string, over: Partial<KakaoMsg> = {}): KakaoMsg => ({
  id,
  person: 'c:2541',
  chart: '2541',
  name: '윤채원',
  day: '2026-12-15',
  stage: 'ok',
  start: 600,
  kinds: '도수',
  template: 'ok',
  dueAt: '2026-12-14T05:05:00+00:00',
  state: 'rec',
  why: null,
  type: null,
  code: null,
  doneAt: '2026-12-14T05:05:00+00:00',
  apptId: null,
  ...over,
})
const LOG = [
  msg('a'),
  msg('b', { state: 'arrived', type: 'LMS' }),
  msg('c', { state: 'fail', code: 'E-KAKAO-MONEY', chart: '1042', person: 'c:1042', name: '김하늘' }),
  msg('d', { chart: '1675', person: 'c:1675', name: '송지아', stage: 'day' }),
  msg('e', { chart: '2204', person: 'c:2204', name: null, stage: 'one', state: 'cancel', why: 'appt' }),
]
const PHONES = phonesOf(
  [
    { chart: '2541', name: '윤채원', mask: '010-****-2541', kind: 'm' },
    { chart: '2204', name: '박민서', mask: '010-****-1104', kind: 'm' },
  ],
  [],
)
const look = vi.fn()
const helper = (over: Partial<KakaoHelper> = {}): KakaoHelper => ({
  bit: true,
  talk: true, patient: true,
  link: { linked: true, pcTag: '00112233445566aa', sender: '051-***-0000', test: '010-****-0000', sentToday: 1 },
  phones: PHONES,
  ask: vi.fn(),
  look,
  ...over,
})
const flush = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))))
const pane = (over: Partial<LogPaneProps> = {}) => <LogPane startToday={false} now={NOW} version={1} helper={helper()} {...over} />
async function draw(over: Partial<LogPaneProps> = {}) {
  const view = render(pane(over))
  await flush()
  return view
}
const who = () => screen.getAllByRole('row').slice(1).map((tr) => tr.querySelectorAll('td')[1]?.textContent)
const pressed = () => screen.getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent)
const summary = () => screen.getByText(/쓴 돈/).textContent

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(listKakaoLog).mockResolvedValue(LOG)
})
afterEach(cleanup)

describe('AC-11304.1 기간 · 실패만 · 찾기', () => {
  it('AC-11304.1: 처음은 이번 주(월~일) · 전체이고 찾기 칸이 있다', async () => {
    await draw()
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['오늘', '이번 주', '이번 달', '직접', '전체', '실패만'])
    expect(pressed()).toEqual(['이번 주', '전체'])
    expect(listKakaoLog).toHaveBeenCalledExactlyOnceWith('2026-12-14', '2026-12-20')
    expect(screen.getByPlaceholderText('이름 또는 차트번호')).toBeTruthy()
    expect(who()).toEqual(['윤채원차트 2541', '시험 번호내 휴대폰', '시험 번호내 휴대폰', '송지아차트 1675', '박민서차트 2204'])
    expect(screen.getByText('휴대폰 번호는 가운데를 가려요. 전체 번호는 비트에서만 볼 수 있어요. 기록은 1년 뒤 지워져요.')).toBeTruthy()
  })

  it('AC-11303.2: [오늘 목록 보기]로 왔으면 오늘이다', async () => {
    await draw({ startToday: true })
    expect(pressed()).toEqual(['오늘', '전체'])
    expect(listKakaoLog).toHaveBeenCalledExactlyOnceWith('2026-12-14', '2026-12-14')
  })

  it('AC-11304.1: 이번 달 · 직접을 고르면 그 기간을 읽는다. 끝이 시작보다 이르면 시작 하루다', async () => {
    await draw()
    fireEvent.click(screen.getByRole('button', { name: '이번 달' }))
    await flush()
    expect(listKakaoLog).toHaveBeenLastCalledWith('2026-12-01', '2026-12-31')
    fireEvent.click(screen.getByRole('button', { name: '직접' }))
    await flush()
    expect(listKakaoLog).toHaveBeenLastCalledWith('2026-12-08', '2026-12-14')
    fireEvent.change(screen.getByLabelText('시작 날짜'), { target: { value: '2026-12-10' } })
    fireEvent.change(screen.getByLabelText('끝 날짜'), { target: { value: '2026-12-02' } })
    await flush()
    expect(listKakaoLog).toHaveBeenLastCalledWith('2026-12-10', '2026-12-10')
    expect(summary()).toMatch(/^12월 10일 \(목\) 기록만/)
  })

  it('AC-11304.1: 실패만은 실패한 줄, 찾기는 보이는 이름 · 차트번호로 거른다', async () => {
    await draw()
    fireEvent.click(screen.getByRole('button', { name: '실패만' }))
    expect(screen.getAllByRole('row')).toHaveLength(2)
    expect(screen.getByRole('table').textContent).toContain('솔라피에 남은 돈이 없어요. 충전한 뒤 다시 보내 주세요')
    fireEvent.click(screen.getByRole('button', { name: '전체' }))
    const search = screen.getByPlaceholderText('이름 또는 차트번호')
    fireEvent.change(search, { target: { value: ' 송지 ' } })
    expect(who()).toEqual(['송지아차트 1675'])
    fireEvent.change(search, { target: { value: '2204' } })
    expect(who()).toEqual(['박민서차트 2204'])
    expect(listKakaoLog).toHaveBeenCalledTimes(1)
  })

  it('AC-11304.1: 기록이 없으면 빈 화면 글이다(design.md 9절 6)', async () => {
    vi.mocked(listKakaoLog).mockResolvedValue([])
    await draw()
    expect(screen.getByText('이 기간에는 기록이 없어요.')).toBeTruthy()
  })
})

describe('AC-11304.2 요약 줄', () => {
  it('AC-11304.2: 고른 기간 전체의 수와 쓴 돈이고, 찾기 · 실패만으로 거른 뒤에도 같다', async () => {
    await draw()
    const line = '이번 주 기록만 2건 · 시험 문자 1건 · 실패 1건 · 취소 1건 · 쓴 돈 45원 (부가세 별도)'
    expect(summary()).toBe(line)
    expect([...screen.getByText(/쓴 돈/).querySelectorAll('b')].map((b) => b.textContent)).toEqual(['기록만 2건', '45원'])
    fireEvent.click(screen.getByRole('button', { name: '실패만' }))
    expect(summary()).toBe(line)
  })
})

describe('AC-11326.3 카톡으로 간 줄', () => {
  it('AC-11326.3: 요약에 시험 카톡을 따로 세고 13원을 쓴 돈에 더한다', async () => {
    vi.mocked(listKakaoLog).mockResolvedValue([...LOG, msg('f', { state: 'arrived', type: 'ATA' }), msg('g', { state: 'sent', type: 'ATA', stage: 'test', chart: null, name: null })])
    await draw()
    expect(summary()).toBe('이번 주 기록만 2건 · 시험 카톡 2건 · 시험 문자 1건 · 실패 1건 · 취소 1건 · 쓴 돈 71원 (부가세 별도)')
  })
})

describe('AC-11304.4 시험 번호 · 가린 번호 찾기', () => {
  it('AC-11304.4: 시험 문자 줄의 휴대폰은 이 PC 도우미의 가린 시험 번호다. 줄들의 가린 번호를 도우미에 찾아 달라고 한다', async () => {
    await draw()
    expect(screen.getAllByRole('row')[2]!.querySelectorAll('td')[2]!.textContent).toBe('010-****-0000')
    expect(look).toHaveBeenCalledWith(LOG)
  })

  it('AC-11304.4: 다른 PC는 —다', async () => {
    await draw({ helper: helper({ bit: false, link: null, phones: null }) })
    expect(screen.getAllByRole('row')[2]!.querySelectorAll('td')[2]!.textContent).toBe('—')
  })
})

describe('AC-11304.1 읽기', () => {
  it('AC-11304.1: 오늘 기록이 바뀌면(version) 같은 기간을 다시 읽고, 그동안 앞 표를 지우지 않는다', async () => {
    const { rerender } = await draw()
    let done: (rows: KakaoMsg[]) => void = () => {}
    vi.mocked(listKakaoLog).mockReturnValueOnce(new Promise((resolve) => (done = resolve)))
    rerender(pane({ version: 2 }))
    await flush()
    expect(listKakaoLog).toHaveBeenCalledTimes(2)
    expect(who()).toHaveLength(5)
    await act(async () => done([LOG[3]!]))
    expect(who()).toEqual(['송지아차트 1675'])
  })

  it('AC-11304.1: 시계만 흐르면(now) 다시 읽지 않는다. 날이 바뀌면 새 기간을 읽는다', async () => {
    const { rerender } = await draw({ startToday: true })
    rerender(pane({ startToday: true, now: new Date('2026-12-14T14:21:00+09:00') }))
    await flush()
    expect(listKakaoLog).toHaveBeenCalledTimes(1)
    rerender(pane({ startToday: true, now: new Date('2026-12-15T00:01:00+09:00') }))
    await flush()
    expect(listKakaoLog).toHaveBeenLastCalledWith('2026-12-15', '2026-12-15')
  })

  it('AC-11304.1: 늦게 온 앞 기간 답은 버린다', async () => {
    let late: (rows: KakaoMsg[]) => void = () => {}
    vi.mocked(listKakaoLog).mockReturnValueOnce(new Promise((resolve) => (late = resolve)))
    await draw()
    expect(screen.getByRole('status')).toBeTruthy()
    vi.mocked(listKakaoLog).mockResolvedValueOnce([LOG[0]!])
    fireEvent.click(screen.getByRole('button', { name: '오늘' }))
    await flush()
    await act(async () => late(LOG))
    expect(who()).toEqual(['윤채원차트 2541'])
  })

  it('AC-11304.1: 못 읽으면 E-KAKAO-READ와 [다시 불러오기]다', async () => {
    vi.mocked(listKakaoLog).mockRejectedValueOnce(new KakaoStorageError('failed'))
    await draw()
    expect(screen.getByRole('alert').textContent).toContain('E-KAKAO-READ')
    expect(screen.queryByRole('table')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }))
    await flush()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(who()).toHaveLength(5)
  })

  it('AC-11304.1: 줄이 많으면 200줄씩 보이고 [나머지 {n}건 더 보기]로 잇는다(요약은 전체 수)', async () => {
    const many = Array.from({ length: 250 }, (_, at) => msg(`x${at}`))
    vi.mocked(listKakaoLog).mockResolvedValue(many)
    await draw()
    expect(screen.getAllByRole('row')).toHaveLength(201)
    expect(summary()).toContain('기록만 250건')
    fireEvent.click(screen.getByRole('button', { name: '나머지 50건 더 보기' }))
    expect(screen.getAllByRole('row')).toHaveLength(251)
  })
})
