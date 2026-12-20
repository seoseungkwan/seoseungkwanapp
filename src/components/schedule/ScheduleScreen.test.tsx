// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { blankDraft, draftOf } from '@/lib/schedule/draft'
import { ev, EVENTS, eventById, NOW, occOf } from '@/lib/schedule/schedule.test.data'
import {
  addSchedule,
  changeSchedule,
  deleteSchedule,
  listSchedule,
  ScheduleStorageError,
  updateSchedule,
  type ScheduleErrorKind,
} from '@/lib/storage/schedule'
import type { ScheduleEvent } from '@/types/schedule'
import { ScheduleScreen } from './ScheduleScreen'

// 일정 화면 묶어 잇기 (spec schedule REQ-10106, design.md 1·6절 ScheduleScreen·useSchedule, 승인 시안 ?s=month·week·day·add·loadfail).
// 저장 함수(lib/storage/schedule)와 supabaseBrowser는 흉내다(실제 Supabase에 붙지 않는다). 펼치기·칸 계획·글자는 진짜 lib/schedule을 쓴다.
// 시계는 가짜 Date(한국 2026-12-07 (월) 10:40). 일정은 시안 BASE를 옮긴 지어낸 팀장 일정이다

const { CLIENT } = vi.hoisted(() => ({ CLIENT: { fake: 'schedule-client' } }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => CLIENT }))
vi.mock('@/lib/storage/schedule', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/schedule')>()),
  listSchedule: vi.fn(),
  addSchedule: vi.fn(),
  updateSchedule: vi.fn(),
  changeSchedule: vi.fn(),
  deleteSchedule: vi.fn(),
}))

const DEC = ['2026-11-30', '2027-01-03']
const JAN_MEETING = ev('j1', '거래처 새해 인사', '2027-01-05', null, '10:00', '11:00', 'none', 'peacock', '')
const FEB_MEETING = ev('f1', '장비 점검 업체 방문', '2027-02-09', null, '14:00', '15:00', 'none', 'sage', '')
const SAVED = ev('n1', '거래처 견적 보기', '2026-12-09', null, '09:00', '10:00', 'none', 'grape', '')
const WEEKLY = '주간 회의 · 09:00–09:30 · 매주 월요일'
const CLAIM = '청구 점검 돌리기 · 10:30–11:30'
const LOAD_FAILED = '일정을 불러오지 못했어요. 인터넷 연결을 확인하고 [다시 불러오기]를 눌러 주세요.'
const PHONE_PREFIX = /(^|\s)(sm|md|lg|xl|2xl|max-[a-z0-9]+):/

const list = vi.mocked(listSchedule)
const flush = () => act(async () => {})
const readArgs = () => list.mock.calls.map((call) => call.slice(1))
const lastRead = () => list.mock.calls.at(-1)
const heading = () => screen.getByRole('heading', { level: 1 }).textContent
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const drawer = () => screen.getByRole('dialog')
const alertBox = () => screen.getByRole('alertdialog')
const titleBox = () => within(drawer()).getByRole('textbox', { name: '제목' }) as HTMLInputElement
const field = (label: string) => within(drawer()).getByLabelText(label) as HTMLInputElement
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } })
const notice = () => screen.queryByRole('status')?.textContent ?? null
const classes = (el: Element | null) => (el?.getAttribute('class') ?? '').split(/\s+/)
const before = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok
    reject = fail
  })
  return { promise, resolve, reject }
}

let visibility: DocumentVisibilityState = 'visible'
function setVisibility(state: DocumentVisibilityState) {
  visibility = state
  document.dispatchEvent(new Event('visibilitychange'))
}

async function open() {
  render(<ScheduleScreen />)
  return screen.findByRole('region', { name: '월 보기' })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  list.mockResolvedValue([...EVENTS])
  vi.mocked(addSchedule).mockResolvedValue(SAVED)
  vi.mocked(updateSchedule).mockImplementation(async (_client, id) => ({ ...eventById(id) }))
  vi.mocked(changeSchedule).mockResolvedValue('changed-id')
  vi.mocked(deleteSchedule).mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.resetAllMocks()
  Reflect.deleteProperty(document, 'visibilityState')
})

describe('AC-10106.1: 처음 화면', () => {
  it('AC-10106.1·AC-17206.5: 열면 한국 날짜 오늘(12월 7일)이 든 달의 월 보기이고, 도구 줄 차례가 기간 h1 [‹] [›] [오늘] | [일|주|월] [일정 추가](시안 B 예약 머리와 같음)이며 넓은 화면(data-wide-page)이다', async () => {
    const board = await open()
    const root = document.querySelector('[data-wide-page]')
    expect(root).not.toBeNull()
    expect(heading()).toBe('2026년 12월')
    const names = within(root as HTMLElement)
      .getAllByRole('button')
      .slice(0, 7)
      .map((b) => b.getAttribute('aria-label') ?? b.textContent)
    expect(names).toEqual(['이전 달', '다음 달', '오늘', '일', '주', '월', '일정 추가'])
    const h1 = screen.getByRole('heading', { level: 1 })
    expect(before(h1, screen.getByRole('button', { name: '이전 달' }))).toBe(true)
    expect(before(screen.getByRole('button', { name: '오늘' }), screen.getByRole('group', { name: '보기' }))).toBe(true)
    expect(before(screen.getByRole('button', { name: '일정 추가' }), board)).toBe(true)
    expect(screen.getByRole('button', { name: '월' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '주' }).getAttribute('aria-pressed')).toBe('false')
    expect(within(board).getByRole('button', { name: '12월 7일 (월) 오늘 일 보기' }).getAttribute('aria-current')).toBe('date')
    expect(within(board).getByRole('button', { name: CLAIM })).toBeTruthy()
    expect(within(board).getAllByRole('button', { name: WEEKLY })).toHaveLength(5)
  })

  it('AC-10106.1: 처음 읽기는 그달을 덮는 주 전부(11월 30일 ~ 1월 3일) 한 번이고 병원 id 없이 브라우저 client만 넘긴다', async () => {
    await open()
    expect(list).toHaveBeenCalledTimes(1)
    expect(lastRead()).toEqual([CLIENT, ...DEC])
  })
})

describe('AC-10106.2: 도구 줄로 보기·기간 옮기기', () => {
  it('AC-10106.2: [주]·[일]·[월]은 보던 날을 지킨 채 보기를 바꾸고, 바뀐 기간으로 다시 읽는다', async () => {
    await open()
    press('주')
    await flush()
    expect(screen.getByRole('region', { name: '주 보기' })).toBeTruthy()
    expect(heading()).toBe('2026년 12월 7일 – 13일')
    expect(screen.getByRole('button', { name: '주' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '이전 주' })).toBeTruthy()
    expect(lastRead()).toEqual([CLIENT, '2026-12-07', '2026-12-13'])

    press('일')
    await flush()
    expect(screen.getByRole('region', { name: '일 보기' })).toBeTruthy()
    expect(heading()).toBe('2026년 12월 7일 (월)')
    expect(screen.getByRole('button', { name: '다음 날' })).toBeTruthy()
    expect(lastRead()).toEqual([CLIENT, '2026-12-07', '2026-12-07'])

    press('월')
    await flush()
    expect(screen.getByRole('region', { name: '월 보기' })).toBeTruthy()
    expect(heading()).toBe('2026년 12월')
    expect(lastRead()).toEqual([CLIENT, ...DEC])
  })

  it('AC-10106.2: 화살표는 그 보기 단위(날·주·달)로 옮기고 [오늘]은 오늘로 돌아오며, 옮길 때마다 그 기간으로 읽는다', async () => {
    await open()
    press('다음 달')
    await flush()
    expect(heading()).toBe('2027년 1월')
    expect(lastRead()).toEqual([CLIENT, '2026-12-28', '2027-01-31'])
    press('이전 달')
    press('이전 달')
    await flush()
    expect(heading()).toBe('2026년 11월')
    expect(lastRead()).toEqual([CLIENT, '2026-10-26', '2026-12-06'])
    press('오늘')
    await flush()
    expect(heading()).toBe('2026년 12월')

    press('일')
    press('다음 날')
    await flush()
    expect(heading()).toBe('2026년 12월 8일 (화)')
    expect(lastRead()).toEqual([CLIENT, '2026-12-08', '2026-12-08'])
    press('주')
    await flush()
    expect(heading()).toBe('2026년 12월 7일 – 13일')
    press('다음 주')
    await flush()
    expect(heading()).toBe('2026년 12월 14일 – 20일')
    expect(lastRead()).toEqual([CLIENT, '2026-12-14', '2026-12-20'])
    press('오늘')
    await flush()
    expect(heading()).toBe('2026년 12월 7일 – 13일')
  })

  it('AC-10106.2·AC-10107.4: 월 보기 날짜 숫자·주 보기 날짜 머리는 그날 일 보기다', async () => {
    await open()
    press('12월 9일 (수) 일 보기')
    await flush()
    expect(screen.getByRole('region', { name: '일 보기' })).toBeTruthy()
    expect(heading()).toBe('2026년 12월 9일 (수)')
    press('주')
    await flush()
    press('12월 11일 (금) 일정 1')
    await flush()
    expect(heading()).toBe('2026년 12월 11일 (금)')
  })

  it('AC-10107.3: +N개 더 판의 [이날 크게 보기]는 그날 일 보기, [이날 일정 추가]는 그날 추가 칸(다른 날 09:00)이다', async () => {
    await open()
    press('12월 14일 (월) 일정 2개 더 보기')
    press('이날 크게 보기')
    await flush()
    expect(heading()).toBe('2026년 12월 14일 (월)')
    press('월')
    await flush()
    press('12월 14일 (월) 일정 2개 더 보기')
    press('이날 일정 추가')
    expect(screen.getByRole('dialog', { name: '일정 추가' })).toBeTruthy()
    expect(field('시작 날짜').value).toBe('2026-12-14')
    expect(field('시작 시간').value).toBe('09:00')
  })
})

describe('AC-10106.3: 읽기', () => {
  it('AC-10106.3: 처음 읽는 동안에는 도구 줄만 있고 빈 달 카드·실패 글을 띄우지 않는다', async () => {
    const first = deferred<ScheduleEvent[]>()
    list.mockReturnValueOnce(first.promise)
    render(<ScheduleScreen />)
    expect(heading()).toBe('2026년 12월')
    expect(screen.queryByText('12월 일정이 아직 없어요')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('region', { name: '월 보기' })).toBeNull()
    await act(async () => first.resolve([...EVENTS]))
    expect(screen.getByRole('region', { name: '월 보기' })).toBeTruthy()
  })

  it('AC-10106.3: 기간을 옮겨 읽는 동안 앞서 읽은 일정으로 그대로 그리고(빈 판·실패 글 없음), 답이 오면 그 기간 일정으로 바뀐다', async () => {
    await open()
    const next = deferred<ScheduleEvent[]>()
    list.mockReturnValueOnce(next.promise)
    press('다음 달')
    expect(heading()).toBe('2027년 1월')
    expect(lastRead()).toEqual([CLIENT, '2026-12-28', '2027-01-31'])
    const jan = screen.getByRole('region', { name: '월 보기' })
    expect(within(jan).getByRole('button', { name: '신정 휴진 · 하루 종일' })).toBeTruthy()
    expect(within(jan).getAllByRole('button', { name: WEEKLY })).toHaveLength(5)
    expect(screen.queryByRole('alert')).toBeNull()
    await act(async () => next.resolve([JAN_MEETING]))
    const fresh = screen.getByRole('region', { name: '월 보기' })
    expect(within(fresh).getByRole('button', { name: '거래처 새해 인사 · 10:00–11:00' })).toBeTruthy()
    expect(within(fresh).queryAllByRole('button', { name: WEEKLY })).toHaveLength(0)
  })

  it('AC-10106.3: 늦게 온 앞 답(되거나 실패하거나)은 버리고 마지막 기간 답만 그린다', async () => {
    const dec = deferred<ScheduleEvent[]>()
    const jan = deferred<ScheduleEvent[]>()
    const feb = deferred<ScheduleEvent[]>()
    list.mockReturnValueOnce(dec.promise).mockReturnValueOnce(jan.promise).mockReturnValueOnce(feb.promise)
    render(<ScheduleScreen />)
    press('다음 달')
    press('다음 달')
    expect(heading()).toBe('2027년 2월')
    expect(readArgs()).toEqual([DEC, ['2026-12-28', '2027-01-31'], ['2027-02-01', '2027-02-28']]) // 2027-02-01은 월요일
    await act(async () => feb.resolve([FEB_MEETING]))
    await act(async () => jan.resolve([JAN_MEETING, ...EVENTS]))
    await act(async () => dec.reject(new ScheduleStorageError('failed')))
    const board = screen.getByRole('region', { name: '월 보기' })
    expect(within(board).getByRole('button', { name: '장비 점검 업체 방문 · 14:00–15:00' })).toBeTruthy()
    expect(within(board).queryAllByRole('button', { name: WEEKLY })).toHaveLength(0)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-10106.3: 창이 다시 보일 때(visibilitychange → visible)만 보이는 기간으로 다시 읽고, 읽는 동안 그림은 그대로다', async () => {
    const board = await open()
    setVisibility('hidden')
    await flush()
    expect(list).toHaveBeenCalledTimes(1)
    const again = deferred<ScheduleEvent[]>()
    list.mockReturnValueOnce(again.promise)
    setVisibility('visible')
    expect(list).toHaveBeenCalledTimes(2)
    expect(lastRead()).toEqual([CLIENT, ...DEC])
    expect(within(board).getByRole('button', { name: CLAIM })).toBeTruthy()
    await act(async () => again.resolve(EVENTS.filter((event) => event.id !== 'e6')))
    expect(within(screen.getByRole('region', { name: '월 보기' })).queryByRole('button', { name: CLAIM })).toBeNull()
  })

  it('AC-10106.3: 화면을 떠난 뒤 온 답·보임 바뀜은 쓰지 않는다', async () => {
    const late = deferred<ScheduleEvent[]>()
    list.mockReturnValueOnce(late.promise)
    const { unmount } = render(<ScheduleScreen />)
    unmount()
    await act(async () => late.resolve([...EVENTS]))
    setVisibility('visible')
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('AC-10106.3: 다음 달로 옮겨 읽는 동안 앞 달 일정이 새 달에 없어도 빈 달 카드를 띄우지 않고(판은 그대로), 답이 와서 정말 비었으면 띄운다', async () => {
    list.mockResolvedValueOnce([SAVED]) // 12월 9일 하나뿐
    await open()
    expect(screen.queryByText('12월 일정이 아직 없어요')).toBeNull()
    const jan = deferred<ScheduleEvent[]>()
    list.mockReturnValueOnce(jan.promise)
    press('다음 달')
    expect(heading()).toBe('2027년 1월')
    expect(screen.getByRole('region', { name: '월 보기' })).toBeTruthy()
    expect(screen.queryByText('1월 일정이 아직 없어요')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    await act(async () => jan.resolve([]))
    expect(screen.getByText('1월 일정이 아직 없어요')).toBeTruthy()
  })

  it('AC-10106.3: 다음 주로 옮겨 읽는 동안 앞 주 일정이 새 주에 없어도 빈 주 카드를 띄우지 않고(판은 그대로), 답이 와서 정말 비었으면 띄운다', async () => {
    list.mockResolvedValueOnce([SAVED]).mockResolvedValueOnce([SAVED])
    await open()
    press('주')
    await flush()
    expect(screen.queryByText('이 주 일정이 아직 없어요')).toBeNull()
    const next = deferred<ScheduleEvent[]>()
    list.mockReturnValueOnce(next.promise)
    press('다음 주')
    expect(heading()).toBe('2026년 12월 14일 – 20일')
    expect(screen.getByRole('region', { name: '주 보기' })).toBeTruthy()
    expect(screen.queryByText('이 주 일정이 아직 없어요')).toBeNull()
    await act(async () => next.resolve([]))
    expect(screen.getByText('이 주 일정이 아직 없어요')).toBeTruthy()
  })
})

describe('AC-10106.4: 읽기 실패', () => {
  it('AC-10106.4: 읽기 실패면 불러오기 실패 글과 [다시 불러오기]이고(도구 줄은 그대로), 누르면 다시 읽어 되면 그 기간 그림으로 돌아오며 짧은 알림은 없다', async () => {
    list.mockRejectedValueOnce(new ScheduleStorageError('offline')).mockRejectedValueOnce(new ScheduleStorageError('failed'))
    render(<ScheduleScreen />)
    const alert = await screen.findByRole('alert')
    expect(alert.querySelector('p')?.textContent).toBe(LOAD_FAILED)
    expect(within(alert).getByRole('button', { name: '다시 불러오기' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: '월 보기' })).toBeNull()
    expect(heading()).toBe('2026년 12월')

    press('다시 불러오기')
    await flush()
    expect(list).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('alert').querySelector('p')?.textContent).toBe(LOAD_FAILED)

    press('다시 불러오기')
    await flush()
    expect(list).toHaveBeenCalledTimes(3)
    expect(lastRead()).toEqual([CLIENT, ...DEC])
    expect(screen.queryByRole('alert')).toBeNull()
    expect(within(screen.getByRole('region', { name: '월 보기' })).getByRole('button', { name: CLAIM })).toBeTruthy()
    expect(notice()).toBeNull()
  })

  it('AC-10106.4: 그려진 뒤 창이 다시 보일 때 다시 읽기가 실패하면 그림을 그대로 두고 실패 글을 보이지 않으며, 다음에 다시 보일 때 또 읽는다', async () => {
    await open()
    list.mockRejectedValueOnce(new ScheduleStorageError('offline'))
    setVisibility('visible')
    await flush()
    expect(list).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(within(screen.getByRole('region', { name: '월 보기' })).getByRole('button', { name: CLAIM })).toBeTruthy()

    list.mockResolvedValueOnce(EVENTS.filter((event) => event.id !== 'e6'))
    setVisibility('visible')
    await flush()
    expect(list).toHaveBeenCalledTimes(3)
    expect(lastRead()).toEqual([CLIENT, ...DEC])
    expect(within(screen.getByRole('region', { name: '월 보기' })).queryByRole('button', { name: CLAIM })).toBeNull()
  })

  it('AC-10106.4: 그려진 뒤 창이 다시 보일 때 실패해도 기간을 바꾸면 그 기간을 읽는다', async () => {
    await open()
    list.mockRejectedValueOnce(new ScheduleStorageError('failed'))
    setVisibility('visible')
    await flush()
    expect(screen.queryByRole('alert')).toBeNull()
    list.mockResolvedValueOnce([JAN_MEETING])
    press('다음 달')
    await flush()
    expect(lastRead()).toEqual([CLIENT, '2026-12-28', '2027-01-31'])
    expect(heading()).toBe('2027년 1월')
    expect(within(screen.getByRole('region', { name: '월 보기' })).getByRole('button', { name: '거래처 새해 인사 · 10:00–11:00' })).toBeTruthy()
  })

  it('AC-10106.4: 기간을 바꿔 읽기가 실패하면(앞 달 그림이 있어도) 실패 글이고, 그 기간이 그려지기 전이면 창이 다시 보일 때 실패도 실패 글이다', async () => {
    await open()
    list.mockRejectedValueOnce(new ScheduleStorageError('failed'))
    press('다음 달')
    await flush()
    expect(heading()).toBe('2027년 1월')
    expect(screen.getByRole('alert').querySelector('p')?.textContent).toBe(LOAD_FAILED)
    expect(screen.queryByRole('region', { name: '월 보기' })).toBeNull()

    list.mockRejectedValueOnce(new ScheduleStorageError('offline'))
    setVisibility('visible')
    await flush()
    expect(lastRead()).toEqual([CLIENT, '2026-12-28', '2027-01-31'])
    expect(screen.getByRole('alert').querySelector('p')?.textContent).toBe(LOAD_FAILED)
  })

  it('AC-10106.4: 처음 열 때 실패면 창이 다시 보일 때 또 실패해도 실패 글이다(그려 둔 그림이 없음)', async () => {
    list.mockRejectedValueOnce(new ScheduleStorageError('offline')).mockRejectedValueOnce(new ScheduleStorageError('offline'))
    render(<ScheduleScreen />)
    expect((await screen.findByRole('alert')).querySelector('p')?.textContent).toBe(LOAD_FAILED)
    setVisibility('visible')
    await flush()
    expect(list).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('alert').querySelector('p')?.textContent).toBe(LOAD_FAILED)
    expect(screen.queryByRole('region', { name: '월 보기' })).toBeNull()
  })

  it('AC-10106.4: 저장 뒤 다시 읽기가 실패하면(그림이 있어도) 실패 글이다', async () => {
    await open()
    press('12월 9일 (수) 일정 추가')
    type(titleBox(), '거래처 견적 보기')
    list.mockRejectedValueOnce(new ScheduleStorageError('failed'))
    await act(async () => fireEvent.click(within(drawer()).getByRole('button', { name: '저장' })))
    await flush()
    expect(addSchedule).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('alert').querySelector('p')?.textContent).toBe(LOAD_FAILED)
  })
})

describe('AC-10106.5: PC 화면만', () => {
  it('AC-10106.5: 월·주·일 판은 최소 폭 900px이고 감싸개가 옆으로 밀리며(overflow-x: auto), 그린 화면 어디에도 폭 접두사 클래스가 없다', async () => {
    await open()
    for (const [button, name] of [
      ['월', '월 보기'],
      ['주', '주 보기'],
      ['일', '일 보기'],
    ]) {
      press(button)
      await flush()
      const board = screen.getByRole('region', { name })
      expect(classes(board)).toContain('min-w-225')
      expect(classes(board.parentElement)).toContain('overflow-x-auto')
    }
    press('일정 추가')
    const all = [...document.body.querySelectorAll('[class]')].flatMap((el) => classes(el))
    expect(all.filter((name) => PHONE_PREFIX.test(name))).toEqual([])
  })
})

describe('묶어 잇기: 추가·고치기·지우기', () => {
  it('AC-10107.4·AC-10109.1: 월 칸 빈 곳은 그날 추가 칸(오늘이면 지금 다음 정각 11:00, 다른 날 09:00)이고 [일정 추가]는 보는 날(다른 달이면 그달 1일)이다', async () => {
    await open()
    press('12월 9일 (수) 일정 추가')
    expect(screen.getByRole('dialog', { name: '일정 추가' })).toBeTruthy()
    expect(field('시작 날짜').value).toBe('2026-12-09')
    expect(field('끝 날짜').value).toBe('2026-12-09')
    expect(field('시작 시간').value).toBe('09:00')
    expect(field('끝 시간').value).toBe('10:00')
    press('닫기')
    expect(screen.queryByRole('dialog')).toBeNull()

    press('12월 7일 (월) 일정 추가')
    expect(field('시작 날짜').value).toBe('2026-12-07')
    expect(field('시작 시간').value).toBe('11:00')
    expect(field('끝 시간').value).toBe('12:00')
    press('취소')

    press('일정 추가')
    expect(field('시작 날짜').value).toBe('2026-12-07')
    expect(field('시작 시간').value).toBe('11:00')
    press('닫기')

    press('다음 달')
    await flush()
    press('일정 추가')
    expect(field('시작 날짜').value).toBe('2027-01-01')
    expect(field('시작 시간').value).toBe('09:00')
  })

  it('AC-10109.5·AC-10106.3: [저장]은 화면이 쥔 칸 값으로 addSchedule을 부르고, 되면 칸이 닫히고 그 기간을 다시 읽고 `일정을 저장했어요.`다', async () => {
    await open()
    const saving = deferred<ScheduleEvent>()
    vi.mocked(addSchedule).mockReturnValueOnce(saving.promise)
    press('12월 9일 (수) 일정 추가')
    type(titleBox(), '거래처 견적 보기')
    fireEvent.click(within(drawer()).getByRole('button', { name: '저장' }))
    expect(addSchedule).toHaveBeenCalledTimes(1)
    expect(addSchedule).toHaveBeenCalledWith(CLIENT, { ...blankDraft('2026-12-09', 540), title: '거래처 견적 보기' })
    expect(within(drawer()).getByRole('button', { name: '저장하는 중…' })).toBeTruthy()
    expect(list).toHaveBeenCalledTimes(1)

    list.mockResolvedValueOnce([...EVENTS, SAVED])
    await act(async () => saving.resolve(SAVED))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(list).toHaveBeenCalledTimes(2)
    expect(lastRead()).toEqual([CLIENT, ...DEC])
    expect(notice()).toBe('일정을 저장했어요.')
    expect(within(screen.getByRole('region', { name: '월 보기' })).getByRole('button', { name: '거래처 견적 보기 · 09:00–10:00' })).toBeTruthy()
  })

  it('AC-10109.5: 반복 아닌 일정 고치기는 updateSchedule(그 id, 고친 칸 값)이고 `일정을 고쳤어요.`다', async () => {
    await open()
    press('일')
    await flush()
    press(CLAIM)
    expect(screen.getByRole('dialog', { name: '일정' })).toBeTruthy()
    press('고치기')
    type(titleBox(), '청구 점검 다시 돌리기')
    fireEvent.click(within(drawer()).getByRole('button', { name: '저장' }))
    expect(updateSchedule).toHaveBeenCalledWith(CLIENT, 'e6', { ...draftOf(occOf(eventById('e6'))), title: '청구 점검 다시 돌리기' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(notice()).toBe('일정을 고쳤어요.')
    expect(lastRead()).toEqual([CLIENT, '2026-12-07', '2026-12-07'])
  })

  it("AC-10109.6: 반복 일정 고치기는 반복 확인 창을 열고 '이 일정만' [저장]은 changeSchedule(id, 회차 날, 'one', 고친 칸 값)이며 칸·창이 닫히고 `이 일정만 고쳤어요.`다", async () => {
    await open()
    press('일')
    await flush()
    press(WEEKLY)
    press('고치기')
    expect(screen.getByRole('dialog', { name: '일정 고치기' })).toBeTruthy()
    type(titleBox(), '주간 회의 (3층 회의실)')
    fireEvent.click(within(drawer()).getByRole('button', { name: '저장' }))
    expect(alertBox().textContent).toContain('반복 일정을 어디까지 바꿀까요?')
    expect(changeSchedule).not.toHaveBeenCalled()
    fireEvent.click(within(alertBox()).getByRole('button', { name: '저장' }))
    expect(changeSchedule).toHaveBeenCalledWith(CLIENT, 'e1', '2026-12-07', 'one', {
      ...draftOf(occOf(eventById('e1'), '2026-12-07')),
      title: '주간 회의 (3층 회의실)',
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(notice()).toBe('이 일정만 고쳤어요.')
    expect(list).toHaveBeenCalledTimes(3)
  })

  it('AC-10110.2: 반복 아닌 일정 [지우기] → 확인 창 [지우기]는 deleteSchedule(그 id)이고 칸·창이 닫히고 다시 읽고 `일정을 지웠어요.`다', async () => {
    await open()
    press('일')
    await flush()
    press(CLAIM)
    press('지우기')
    expect(alertBox().textContent).toContain("'청구 점검 돌리기' 일정을 지울까요?")
    fireEvent.click(within(alertBox()).getByRole('button', { name: '지우기' }))
    expect(deleteSchedule).toHaveBeenCalledWith(CLIENT, 'e6')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(notice()).toBe('일정을 지웠어요.')
    expect(list).toHaveBeenCalledTimes(3)
  })

  it("AC-10110.3: 반복 일정 [지우기] → '앞으로 모두' [지우기]는 changeSchedule(id, 회차 날, 'future', null)이고 `앞으로의 반복 일정을 모두 지웠어요.`다", async () => {
    await open()
    press('일')
    await flush()
    press(WEEKLY)
    press('지우기')
    expect(alertBox().textContent).toContain('반복 일정을 어디까지 지울까요?')
    fireEvent.click(within(alertBox()).getByRole('radio', { name: /앞으로 모두/ }))
    fireEvent.click(within(alertBox()).getByRole('button', { name: '지우기' }))
    expect(changeSchedule).toHaveBeenCalledWith(CLIENT, 'e1', '2026-12-07', 'future', null)
    expect(deleteSchedule).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(notice()).toBe('앞으로의 반복 일정을 모두 지웠어요.')
  })

  it('AC-10108.5: 주 보기에서 빈 시간을 누르면 그 30분 칸부터 1시간 추가 칸이고 그 자리에 `새 일정` 점선이 칸 값을 따라 움직이며, 고치기는 `고치는 중`, 하루 종일 칸은 점선이 없다', async () => {
    await open()
    press('주')
    await flush()
    fireEvent.click(document.querySelector('[data-col="2026-12-09"]') as HTMLElement, { clientY: 845 })
    expect(screen.getByRole('dialog', { name: '일정 추가' })).toBeTruthy()
    expect(field('시작 시간').value).toBe('14:00')
    const box = () => document.querySelector('[data-draft]')
    expect(box()?.closest('[data-col]')?.getAttribute('data-col')).toBe('2026-12-09')
    expect(box()?.textContent).toBe('새 일정 14:00–15:00')
    type(field('시작 시간'), '1530')
    fireEvent.blur(field('시작 시간'))
    expect(box()?.textContent).toBe('새 일정 15:30–16:30')
    press('닫기')
    expect(box()).toBeNull()

    press(WEEKLY)
    press('고치기')
    expect(box()?.closest('[data-col]')?.getAttribute('data-col')).toBe('2026-12-07')
    expect(box()?.textContent).toBe('고치는 중 09:00–09:30')
    press('닫기')

    press('12월 9일 (수) 하루 종일 일정 추가')
    expect((within(drawer()).getByRole('checkbox', { name: '하루 종일' }) as HTMLInputElement).checked).toBe(true)
    expect(box()).toBeNull()
  })

  it.each<[ScheduleErrorKind, string]>([
    ['offline', '인터넷 연결이 끊겨 저장하지 못했어요. 연결을 확인하고 다시 눌러 주세요.'],
    ['failed', '저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.'],
    ['full', '일정이 너무 많아 더 넣지 못했어요. 지난 일정을 지운 뒤 다시 눌러 주세요.'],
  ])('AC-10109.7: 넣기가 %s로 실패하면 칸 단추 줄 위에 그 글이고 칸은 적은 값 그대로이며, 다시 읽지 않고 알림도 없다', async (kind, text) => {
    await open()
    vi.mocked(addSchedule).mockRejectedValueOnce(new ScheduleStorageError(kind))
    press('일정 추가')
    type(titleBox(), '거래처 견적 보기')
    fireEvent.click(within(drawer()).getByRole('button', { name: '저장' }))
    expect(await within(drawer()).findByText(text)).toBeTruthy()
    expect(titleBox().value).toBe('거래처 견적 보기')
    expect(list).toHaveBeenCalledTimes(1)
    expect(notice()).toBeNull()
  })

  it("AC-10109.7: 저장 함수가 'blocked'를 주거나 모르는 오류를 던지면 `저장하지 못했어요.` 글이다", async () => {
    await open()
    vi.mocked(addSchedule).mockResolvedValueOnce('blocked').mockRejectedValueOnce(new Error('network down'))
    press('일정 추가')
    type(titleBox(), '거래처 견적 보기')
    fireEvent.click(within(drawer()).getByRole('button', { name: '저장' }))
    expect(await within(drawer()).findByText('저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.')).toBeTruthy()
    fireEvent.click(within(drawer()).getByRole('button', { name: '저장' }))
    await waitFor(() => expect(addSchedule).toHaveBeenCalledTimes(2))
    expect(await within(drawer()).findByText('저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.')).toBeTruthy()
    expect(screen.queryByText('network down')).toBeNull()
    expect(notice()).toBeNull()
  })

  it('AC-10110.2: 지우기가 offline으로 실패하면 확인 창 단추 위에 빨간 글이고 창·칸은 그대로다', async () => {
    await open()
    vi.mocked(deleteSchedule).mockRejectedValueOnce(new ScheduleStorageError('offline'))
    press('일')
    await flush()
    press(CLAIM)
    press('지우기')
    fireEvent.click(within(alertBox()).getByRole('button', { name: '지우기' }))
    expect(await within(alertBox()).findByText('인터넷 연결이 끊겨 지우지 못했어요. 연결을 확인하고 다시 눌러 주세요.')).toBeTruthy()
    expect(screen.getByRole('dialog', { name: '일정' })).toBeTruthy()
    expect(notice()).toBeNull()
  })
})

describe('AC-10108.4: 지금 선은 화면이 1분마다 옮긴다', () => {
  it('AC-10108.4: 주 보기 오늘 열의 지금 선은 10:40에 있고, 1분이 지나면 10:41로 옮긴다', async () => {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(NOW)
    render(<ScheduleScreen />)
    await flush()
    press('주')
    await flush()
    const line = () => document.querySelector<HTMLElement>('[data-now]')
    expect(line()?.closest('[data-col]')?.getAttribute('data-col')).toBe('2026-12-07')
    expect(line()?.style.top).toBe('640px')
    expect(line()?.getAttribute('title')).toBe('지금 10:40')
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(line()?.style.top).toBe('641px')
    expect(line()?.getAttribute('title')).toBe('지금 10:41')
  })
})
