// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TEMPLATES } from '@/lib/kakao/template'
import { phonesOf } from '@/lib/kakao/view'
import { KakaoStorageError, listKakaoDue, resume, skip } from '@/lib/storage/kakao'
import { nestedBoxes } from '@/testing/boxes'
import type { KakaoMsg, KakaoSettings } from '@/types/kakao'
import type { KakaoHelper } from '../useKakaoHelper'
import { WaitPane, type WaitPaneProps } from './WaitPane'

// 안 탭 '보낼 카톡'(spec kakao-alimtalk REQ-11302 · AC-11303.2 · AC-11303.3, 시안 ?s=wait|pcoff|limit, TASK-11).
// 저장 층과 도우미는 흉내 낸다. 이름 · 차트번호 · 번호는 모두 지어낸 것이다. 오늘 = 2026-12-14(월) 14:20(시안과 같은 때)

vi.mock('@/lib/storage/kakao', async (original) => ({ ...(await original<object>()), skip: vi.fn(), resume: vi.fn(), listKakaoDue: vi.fn() }))

const NOW = new Date('2026-12-14T14:20:00+09:00')
const TAG = '00112233445566aa'
const SETTINGS: KakaoSettings = {
  enabled: true,
  mode: 'rec',
  preAt: '20:00',
  dayAt: '08:00',
  confirmDefault: true,
  dayLimit: 300,
  kindMap: {},
  pcTag: TAG,
  seenAt: '2026-12-14T05:15:00+00:00',
  pausedDay: null,
  resumedDay: null,
  liveDay: null,
  channelId: null,
  channelName: null,
}
const apptId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const PEOPLE = [
  ['김하늘', '1042', 600, '도수'],
  ['박서준', '2213', 660, '충격파'],
  ['강민재', null, 900, '도수'],
  ['임태오', '3388', 1050, '도수'],
  ['한지우', '4001', 1060, '주사'],
  ['오세훈', '4002', 1070, '주사'],
] as const
const line = (stage: 'pre' | 'day', at: number, over: Partial<KakaoMsg> = {}): KakaoMsg => {
  const [name, chart, start, kinds] = PEOPLE[at]!
  return {
    id: `${stage}${at}`,
    person: chart === null ? `n:${name}` : `c:${chart}`,
    chart,
    name,
    day: '2026-12-15',
    stage,
    start,
    kinds,
    template: stage,
    dueAt: stage === 'pre' ? '2026-12-14T11:00:00+00:00' : '2026-12-14T23:00:00+00:00',
    state: 'wait',
    why: null,
    type: null,
    code: null,
    doneAt: null,
    apptId: apptId(at),
    ...over,
  }
}
const DUE = [0, 1, 2, 3, 4, 5].flatMap((at) => [line('pre', at), ...(at === 2 ? [] : [line('day', at)])])
const PHONES = phonesOf(
  PEOPLE.flatMap(([name, chart], at) => (chart === null ? [] : [{ chart, name, mask: `010-****-110${at + 1}`, kind: 'm' as const }])),
  [],
)
const LINK = { linked: true, pcTag: TAG, sender: '051-***-0000', test: '010-****-0000', sentToday: 0 }

const refresh = vi.fn(async () => {})
const ask = vi.fn()
const helper = (over: Partial<KakaoHelper> = {}): KakaoHelper => ({ bit: true, talk: true, patient: true, link: LINK, phones: PHONES, ask, look: vi.fn(), ...over })
const pane = (over: Partial<WaitPaneProps> = {}, settings: Partial<KakaoSettings> = {}) => (
  <WaitPane
    desk={false}
    settings={{ ...SETTINGS, ...settings }}
    templates={[...DEFAULT_TEMPLATES]}
    due={DUE}
    until="2026-12-21"
    done={30}
    usual={null}
    now={NOW}
    clinic={{ name: '가나정형외과의원', tel: '0510000000' }}
    helper={helper()}
    refresh={refresh}
    logHref="/kakao?s=log"
    todayLogHref="/kakao?s=log&p=today"
    {...over}
  />
)
const draw = (...given: Parameters<typeof pane>) => render(pane(...given))
const PRE = '오늘 20:00에 보낼 전날 안내'
const DAY = '내일 08:00에 보낼 당일 안내'
const NONE = '이 날은 보낼 카톡이 없어요. 예약 탭에 예약을 넣으면 여기에 생겨요.'
const names = (table: string) => within(screen.getByRole('table', { name: table })).getAllByRole('row').slice(1).map((tr) => tr.querySelector('button')!.textContent)
const flush = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(skip).mockResolvedValue('skip')
  vi.mocked(resume).mockResolvedValue(SETTINGS)
})
afterEach(cleanup)

describe('AC-11302.1 요약 네 칸', () => {
  it('AC-11302.1: 칸 넷의 이름 · 값 · 작은 글은 시안 글이다', () => {
    const { container } = draw()
    const tiles = [...container.querySelectorAll('[data-tile]')].map((tile) => [...tile.querySelectorAll('p')].map((p) => p.textContent))
    expect(tiles).toEqual([
      ['오늘 20:00', '6건', '내일 오실 분 · 전날 안내'],
      ['내일 08:00', '5건', '내일 오실 분 · 당일 안내'],
      ['번호가 필요한 분', '1명', '신환이라 비트에 번호가 없어요'],
      ['오늘 기록한 수', '30/ 300건', '300건을 넘으면 저절로 멈춰요'],
    ])
    expect(nestedBoxes(container)).toEqual([])
  })
})

describe('AC-11302.2 묶음', () => {
  it('AC-11302.2: 이른 묶음부터 제목과 옆 글, 앞 4줄과 [나머지 {n}건 더 보기]다. 누르면 그 묶음만 다 보인다', () => {
    draw()
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([PRE, DAY])
    expect(screen.getByText('6건 · 번호 필요 1명')).toBeTruthy()
    expect(screen.getByText('5건')).toBeTruthy()
    expect(names(PRE)).toEqual(['김하늘', '박서준', '강민재', '임태오'])
    expect(names(DAY)).toEqual(['김하늘', '박서준', '임태오', '한지우'])
    fireEvent.click(screen.getByRole('button', { name: '나머지 2건 더 보기' }))
    expect(names(PRE)).toHaveLength(6)
    expect(names(DAY)).toHaveLength(4)
    expect(screen.getAllByRole('button', { name: /더 보기$/ }).map((b) => b.textContent)).toEqual(['나머지 1건 더 보기'])
  })

  it('AC-11302.2: 보낼 줄이 없으면 빈 화면 글이고 요약 칸 · 미리 보기가 없다(design.md 9절 6)', () => {
    const { container } = draw({ due: [] })
    expect(screen.getByText(NONE)).toBeTruthy()
    expect(container.querySelector('[data-tile]')).toBeNull()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByText(/님께 갈 카톡/)).toBeNull()
  })
})

describe('AC-11302.7 오실 날 고르기', () => {
  // 12월 17일(목) 오실 분 둘. 앞 7일 안이라 이미 읽은 줄이다
  const THU = [line('pre', 0, { id: 'thu-pre', day: '2026-12-17', dueAt: '2026-12-16T11:00:00+00:00' }), line('day', 1, { id: 'thu-day', day: '2026-12-17', dueAt: '2026-12-16T23:00:00+00:00' })]
  const shown = () => (screen.getByLabelText('오실 날') as HTMLInputElement).value
  const choose = (value: string) => fireEvent.change(screen.getByLabelText('오실 날'), { target: { value } })
  const heads = () => screen.queryAllByRole('heading', { level: 2 }).map((h) => h.textContent)

  it('AC-11302.7: 처음은 다음에 보낼 줄이 있는 오실 날이고, 다른 날 줄은 섞이지 않는다', () => {
    draw({ due: [...THU, ...DUE] })
    expect(shown()).toBe('2026-12-15')
    expect(heads()).toEqual([PRE, DAY])
    cleanup()
    draw({ due: THU })
    expect(shown()).toBe('2026-12-17')
    cleanup()
    draw({ due: [] })
    expect(shown()).toBe('2026-12-15')
  })

  it('AC-11302.7: 다음 날 · 달력으로 날을 바꾸면 묶음 · 요약 · 미리 보기가 그날 것이고, [내일로]로 돌아온다. 새로 읽지 않는다', () => {
    const { container } = draw({ due: [...DUE, ...THU] })
    fireEvent.click(screen.getByRole('button', { name: '다음 날' }))
    expect(shown()).toBe('2026-12-16')
    expect(screen.getByText(NONE)).toBeTruthy()
    choose('2026-12-17')
    expect(heads()).toEqual(['12월 16일 20:00에 보낼 전날 안내', '12월 17일 08:00에 보낼 당일 안내'])
    expect([...container.querySelectorAll('[data-tile]')].slice(0, 2).map((tile) => [...tile.querySelectorAll('p')].map((p) => p.textContent))).toEqual([
      ['12월 16일 20:00', '1건', '12월 17일 오실 분 · 전날 안내'],
      ['12월 17일 08:00', '1건', '12월 17일 오실 분 · 당일 안내'],
    ])
    expect(screen.getByText('김하늘님께 갈 카톡')).toBeTruthy()
    expect(container.textContent).toContain('예약 일시: 12월 17일 (목) 10:00')
    fireEvent.click(screen.getByRole('button', { name: '내일로' }))
    expect(heads()).toEqual([PRE, DAY])
    expect(listKakaoDue).not.toHaveBeenCalled()
  })

  it('AC-11302.2: 오늘을 고르면 남은 것이 없다는 글이 다르다', () => {
    draw()
    fireEvent.click(screen.getByRole('button', { name: '이전 날' }))
    expect(shown()).toBe('2026-12-14')
    expect(screen.getByText('오늘 오실 분께 보낼 카톡이 더 없어요. 지난 것은 보낸 기록에 있어요.')).toBeTruthy()
  })

  it('AC-11302.7: 다음 날 · 이전 날로 처음 날에 돌아오면 고르지 않은 것과 같다(시각이 지나면 저절로 넘어간다)', () => {
    const { rerender } = draw({ due: [...DUE, ...THU] })
    fireEvent.click(screen.getByRole('button', { name: '다음 날' }))
    fireEvent.click(screen.getByRole('button', { name: '이전 날' }))
    expect(shown()).toBe('2026-12-15')
    rerender(pane({ due: THU, now: new Date('2026-12-15T09:00:00+09:00') }))
    expect(shown()).toBe('2026-12-17')
  })

  it('AC-11302.7: 고르지 않았으면 시각이 지날 때 저절로 다음 날이 되고, 골라 둔 날은 지난 날이 될 때까지 그대로다', () => {
    const { rerender } = draw({ due: [...DUE, ...THU] })
    const next = { due: THU, now: new Date('2026-12-15T09:00:00+09:00') }
    rerender(pane(next))
    expect(shown()).toBe('2026-12-17')
    choose('2026-12-16')
    rerender(pane(next))
    expect(shown()).toBe('2026-12-16')
    rerender(pane({ due: THU, now: new Date('2026-12-17T07:00:00+09:00') }))
    expect(shown()).toBe('2026-12-17')
  })
})

describe('AC-11302.8 앞 7일보다 먼 날', () => {
  const FAR = [line('pre', 1, { id: 'far-pre', day: '2026-12-30', dueAt: '2026-12-29T11:00:00+00:00' })]
  const choose = (value: string) => fireEvent.change(screen.getByLabelText('오실 날'), { target: { value } })
  const TITLE = '12월 29일 20:00에 보낼 전날 안내'
  const WAITING = '보낼 카톡을 불러오는 중이에요'

  it('AC-11302.8: 읽은 끝을 넘는 날만 따로 읽고, 읽는 동안 빈 날로 보이지 않는다. 가린 번호도 찾는다', async () => {
    vi.mocked(listKakaoDue).mockResolvedValue(FAR)
    const look = vi.fn()
    const help = helper({ look })
    draw({ helper: help })
    choose('2026-12-21')
    expect(listKakaoDue).not.toHaveBeenCalled()
    choose('2026-12-30')
    expect(screen.getByRole('status').textContent).toBe(WAITING)
    expect(screen.queryByText(NONE)).toBeNull()
    await flush()
    expect(listKakaoDue).toHaveBeenCalledExactlyOnceWith('2026-12-30', '2026-12-30')
    expect(names(TITLE)).toEqual(['박서준'])
    expect(look).toHaveBeenCalledWith(FAR)
  })

  it('AC-11302.8: 못 읽으면 E-KAKAO-READ이고 [다시 불러오기]로 다시 읽는다', async () => {
    vi.mocked(listKakaoDue).mockRejectedValueOnce(new KakaoStorageError('offline')).mockResolvedValue(FAR)
    const { container } = draw()
    choose('2026-12-30')
    await flush()
    expect(container.textContent).toContain('E-KAKAO-READ')
    expect(screen.queryByText(NONE)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }))
    await flush()
    expect(names(TITLE)).toEqual(['박서준'])
  })

  it('AC-11302.8: 다른 날로 옮긴 뒤 온 앞 날의 답은 쓰지 않는다', async () => {
    let late!: (rows: KakaoMsg[]) => void
    vi.mocked(listKakaoDue).mockImplementation((to) => (to === '2026-12-30' ? new Promise((resolve) => (late = resolve)) : Promise.resolve([])))
    draw()
    choose('2026-12-30')
    choose('2026-12-31')
    await flush()
    late(FAR)
    await flush()
    expect(screen.getByText(NONE)).toBeTruthy()
  })

  it('AC-11302.8: 먼 날을 떠났다가 다시 고르면 처음처럼 다시 읽는다. 옛 빈 날 · 옛 표로 보이지 않고, 못 읽으면 오류다', async () => {
    vi.mocked(listKakaoDue).mockResolvedValueOnce([]).mockResolvedValueOnce(FAR).mockRejectedValueOnce(new KakaoStorageError('offline'))
    const { container } = draw()
    const home = () => fireEvent.click(screen.getByRole('button', { name: '내일로' }))
    choose('2026-12-30')
    await flush()
    expect(screen.getByText(NONE)).toBeTruthy()
    home()
    choose('2026-12-30')
    expect(screen.getByRole('status').textContent).toBe(WAITING)
    expect(screen.queryByText(NONE)).toBeNull()
    await flush()
    expect(names(TITLE)).toEqual(['박서준'])
    home()
    choose('2026-12-30')
    expect(screen.queryByRole('table', { name: TITLE })).toBeNull()
    await flush()
    expect(container.textContent).toContain('E-KAKAO-READ')
  })

  it('AC-11302.8: 화면을 다시 읽으면(now) 먼 날도 다시 읽되 앞 표는 그대로 둔다. 그때 실패해도 표가 남는다', async () => {
    vi.mocked(listKakaoDue).mockResolvedValueOnce(FAR).mockRejectedValueOnce(new KakaoStorageError('offline'))
    const { rerender } = draw()
    choose('2026-12-30')
    await flush()
    rerender(pane({ now: new Date('2026-12-14T14:21:00+09:00') }))
    expect(names(TITLE)).toEqual(['박서준'])
    await flush()
    expect(listKakaoDue).toHaveBeenCalledTimes(2)
    expect(names(TITLE)).toEqual(['박서준'])
  })
})

describe('AC-11302.4 오른쪽 미리 보기', () => {
  const bubble = () => screen.getByText('알림톡 도착').parentElement!

  it('AC-11302.4: 처음은 첫 줄이고, 줄을 누르면 그 분의 문구가 채워진다(채운 칸은 노란 칠)', () => {
    draw()
    expect(screen.getByText('김하늘님께 갈 카톡')).toBeTruthy()
    expect(screen.getByText('노란 칠은 저절로 채워지는 칸이에요. 실제 카톡에는 칠이 없어요.')).toBeTruthy()
    const day = screen.getByRole('table', { name: DAY })
    fireEvent.click(within(day).getByRole('button', { name: '박서준' }))
    expect(screen.getByText('박서준님께 갈 카톡')).toBeTruthy()
    expect(bubble().textContent).toContain('안녕하세요 박서준님, 가나정형외과의원입니다.\n\n오늘은 내원 예정일입니다.')
    expect([...bubble().querySelectorAll('mark')].map((mark) => mark.textContent)).toEqual(['박서준', '가나정형외과의원', '12월 15일 (화) 11:00', '충격파'])
    expect(within(day).getByRole('button', { name: '박서준' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('AC-11302.4: 병원 전화는 줄표로 채운다. 보던 줄이 사라지면 첫 줄이다', () => {
    const { rerender } = draw()
    expect(bubble().textContent).toContain('051-000-0000로 전화 주세요')
    fireEvent.click(within(screen.getByRole('table', { name: DAY })).getByRole('button', { name: '박서준' }))
    expect(screen.getByText('박서준님께 갈 카톡')).toBeTruthy()
    rerender(pane({ due: DUE.filter((msg) => msg.chart !== '2213') }))
    expect(screen.getByText('김하늘님께 갈 카톡')).toBeTruthy()
  })

  it('AC-11302.6: 이름 없는 줄(환자 탭)은 비트 PC가 아니면 차트 2204님께, 글의 이름은 ○○다', () => {
    const one: KakaoMsg = { ...line('pre', 0), id: 'one', person: 'c:2204', chart: '2204', name: null, stage: 'one', template: 'inj', start: null, kinds: null, apptId: null }
    draw({ due: [one], helper: helper({ bit: false, link: null, phones: null }) })
    expect(screen.getByText('차트 2204님께 갈 카톡')).toBeTruthy()
    expect(bubble().textContent).toContain('안녕하세요 ○○님')
    expect(bubble().textContent).toContain('예정일: 12월 15일 (화)')
  })
})

describe('AC-11322 미리 보기에서 문구 고치기', () => {
  it('AC-11322.1 · AC-11322.3: 원장은 보던 줄의 문구를 고쳐 저장하고, 다른 문구의 줄을 고르면 고치던 칸이 닫힌다', async () => {
    const saveBody = vi.fn(async () => {})
    draw({ saveBody })
    const pre = DEFAULT_TEMPLATES.find(({ id }) => id === 'pre')!
    fireEvent.click(screen.getByRole('button', { name: '문구 고치기' }))
    const box = () => screen.queryByRole<HTMLTextAreaElement>('textbox', { name: pre.name })
    expect(box()!.value).toBe(pre.body)
    fireEvent.change(box()!, { target: { value: '{환자명}님 내일 오세요' } })
    fireEvent.click(within(screen.getByRole('table', { name: DAY })).getByRole('button', { name: '박서준' }))
    expect(box()).toBeNull()
    fireEvent.click(within(screen.getByRole('table', { name: PRE })).getByRole('button', { name: '박서준' }))
    fireEvent.click(screen.getByRole('button', { name: '문구 고치기' }))
    fireEvent.change(box()!, { target: { value: '{환자명}님 모레 오세요' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await flush()
    expect(saveBody).toHaveBeenCalledExactlyOnceWith(pre, '{환자명}님 모레 오세요')
    expect(box()).toBeNull()
  })

  it('AC-11322.1: 저장할 길이 없으면(데스크) [문구 고치기]가 없다', () => {
    draw({ desk: true })
    expect(screen.getByText('김하늘님께 갈 카톡')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '문구 고치기' })).toBeNull()
  })
})

describe('AC-11324.5 이은 문구의 미리 보기', () => {
  it('AC-11324.5 · AC-11326.2: 강조 제목이 말풍선 위에 있고 종류를 모르는 줄은 진료로 보인다. 원장에게도 [문구 고치기]가 없고, 안 이은 문구에는 있다', () => {
    const link = { channelId: 'KA01PF1', vars: { 이름: '환자명', 항목: '진료항목' } as const, title: '#{이름}님 안내', sub: null }
    const templates = DEFAULT_TEMPLATES.map((one) => (one.id === 'pre' ? { ...one, body: '{환자명}님 {진료항목} 예정일이에요.', solapiId: 'KA01TP1', talk: link } : one))
    draw({ templates, saveBody: vi.fn(async () => {}), due: [line('pre', 0, { kinds: null }), line('day', 1)] })
    expect(screen.getByText('알림톡 도착').parentElement!.textContent).toBe('알림톡 도착김하늘님 안내김하늘님 진료 예정일이에요.')
    expect(screen.queryByRole('button', { name: '문구 고치기' })).toBeNull()
    fireEvent.click(within(screen.getByRole('table', { name: DAY })).getByRole('button', { name: '박서준' }))
    expect(screen.getByRole('button', { name: '문구 고치기' })).toBeTruthy()
  })
})

describe('AC-11302.5 보내지 않기', () => {
  it('AC-11302.5: 누르면 저장한 뒤 다시 읽는다. 기다리는 동안 두 번 눌러도 한 번이다', async () => {
    draw()
    const button = within(screen.getByRole('table', { name: PRE })).getAllByRole('button', { name: '보내지 않기' })[0]!
    fireEvent.click(button)
    fireEvent.click(button)
    await flush()
    expect(skip).toHaveBeenCalledExactlyOnceWith('pre0', true)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('AC-11302.5: 데스크도 되돌리기를 누를 수 있다', async () => {
    draw({ desk: true, due: [line('pre', 0, { state: 'skip', doneAt: '2026-12-14T05:00:00+00:00' })] })
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }))
    await flush()
    expect(skip).toHaveBeenCalledExactlyOnceWith('pre0', false)
  })

  it('AC-11302.5: 저장이 안 되면 E-KAKAO-SAVE를 그 줄 아래에 보이고, 다시 누를 수 있다', async () => {
    vi.mocked(skip).mockRejectedValueOnce(new KakaoStorageError('failed'))
    draw()
    const button = () => within(screen.getByRole('table', { name: PRE })).getAllByRole('button', { name: '보내지 않기' })[0]!
    fireEvent.click(button())
    await flush()
    expect(screen.getByRole('alert').textContent).toContain('E-KAKAO-SAVE')
    expect(refresh).not.toHaveBeenCalled()
    fireEvent.click(button())
    await flush()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(refresh).toHaveBeenCalledTimes(1)
  })
})

describe('AC-11302.3 번호 넣기는 보내는 PC 도우미에만 간다', () => {
  const open = () => fireEvent.click(screen.getByRole('button', { name: '번호 넣기' }))
  const type = (value: string) => {
    fireEvent.change(screen.getByRole('textbox'), { target: { value } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
  }

  it('AC-11302.3: 예약 id와 번호를 도우미 keep으로만 준다(저장 층을 부르지 않는다)', async () => {
    ask.mockResolvedValue({ ok: true, reply: { do: 'keep', ok: true } })
    draw()
    open()
    type('010-1234-5678')
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
    expect(ask).toHaveBeenCalledExactlyOnceWith({ do: 'keep', appt: apptId(2), phone: '01012345678' })
    expect(skip).not.toHaveBeenCalled()
  })

  it.each([
    [{ ok: false, code: 'E-HELPER-OLD' }, 'E-HELPER-OLD'],
    [{ ok: false, code: 'E-모르는-번호' }, 'E-KAKAO-SAVE'],
    [{ ok: true, reply: { do: 'keep', ok: false } }, 'E-KAKAO-SAVE'],
  ])('AC-11302.3: 도우미가 못 넣으면(%j) 칸을 닫지 않고 %s를 보인다', async (answer, code) => {
    ask.mockResolvedValue(answer)
    draw()
    open()
    type('01012345678')
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(code))
    expect(screen.getByRole('textbox')).toBeTruthy()
  })

  it.each([
    ['비트 PC가 아님', helper({ bit: false, link: null, phones: null })],
    ['열쇠가 없는 PC', helper({ link: { ...LINK, linked: false, pcTag: null } })],
    ['보내는 PC가 다른 PC', helper({ link: { ...LINK, pcTag: 'ffffffffffffffff' } })],
  ])('AC-11302.3: %s면 [번호 넣기]가 잠긴다', (_, other) => {
    draw({ helper: other })
    expect(screen.getByRole('button', { name: '번호 넣기' }).getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByText('보내는 PC에서 넣을 수 있어요')).toBeTruthy()
  })

  it('AC-11302.3: 보내는 PC를 아직 안 정한 의원도 잠긴다', () => {
    draw({ helper: helper({ link: { ...LINK, linked: false, pcTag: null } }) }, { pcTag: null })
    expect(screen.getByRole('button', { name: '번호 넣기' }).getAttribute('aria-disabled')).toBe('true')
  })
})

describe('AC-11303.2 하루 한도로 멈춤', () => {
  const PAUSED = { pausedDay: '2026-12-14' }

  it('AC-11303.2: 빨간 상자의 글과 두 단추, [오늘 목록 보기]는 오늘 기록으로 간다', () => {
    const { container } = draw({ usual: 56, done: 300 }, PAUSED)
    expect(screen.getByText('오늘 300건을 넘어서 멈췄어요')).toBeTruthy()
    expect(screen.getByText('평소에는 하루 56건쯤이에요. 예약이 잘못 들어왔는지 먼저 확인해 주세요. 확인 전에는 더 보내지 않아요.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '오늘 목록 보기' }).getAttribute('href')).toBe('/kakao?s=log&p=today')
    expect(nestedBoxes(container)).toEqual([])
  })

  it('AC-11303.2: 데스크도 [확인했어요, 이어서 보내기]를 누르면 오늘은 이어지고 다시 읽는다. 두 번 눌러도 한 번이다', async () => {
    draw({ usual: 56, desk: true }, PAUSED)
    const button = screen.getByRole('button', { name: '확인했어요, 이어서 보내기' })
    fireEvent.click(button)
    fireEvent.click(button)
    await flush()
    expect(resume).toHaveBeenCalledTimes(1)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('AC-11303.2: 이어서 보내기가 저장되지 않으면 E-KAKAO-SAVE를 보이고 상자가 남는다', async () => {
    vi.mocked(resume).mockRejectedValueOnce(new KakaoStorageError('offline'))
    draw({ usual: 56 }, PAUSED)
    fireEvent.click(screen.getByRole('button', { name: '확인했어요, 이어서 보내기' }))
    await flush()
    expect(screen.getByRole('alert').textContent).toContain('E-KAKAO-SAVE')
    expect(screen.getByText('오늘 300건을 넘어서 멈췄어요')).toBeTruthy()
  })

  it.each([
    ['안 멈춤', {}],
    ['어제 멈춤', { pausedDay: '2026-12-13' }],
    ['오늘 이어서 보내기를 누름', { pausedDay: '2026-12-14', resumedDay: '2026-12-14' }],
  ])('AC-11303.2: %s이면 상자가 없다', (_, settings) => {
    draw({ usual: 56 }, settings)
    expect(screen.queryByText(/건을 넘어서 멈췄어요/)).toBeNull()
  })
})

describe('AC-11303.3 보내는 PC가 꺼져 있을 때', () => {
  const HEAD = /^보내는 PC가 .*시간째 연결되지 않았어요$/

  it.each([
    ['2026-12-14T08:10:00+09:00', '보내는 PC가 6시간째 연결되지 않았어요'],
    ['2026-12-14T13:19:00+09:00', '보내는 PC가 1시간째 연결되지 않았어요'],
  ])('AC-11303.3: 방식 me이고 마지막 소식이 %s면 노란 상자 "%s"다', (seenAt, title) => {
    draw({}, { mode: 'me', seenAt })
    expect(screen.getByText(title)).toBeTruthy()
    expect(screen.getByText('접수 PC를 켜고 웹앱을 열면 바로 맞춰져요.')).toBeTruthy()
  })

  it.each([
    ['기록만 남기기', { mode: 'rec', seenAt: '2026-12-14T08:10:00+09:00' }],
    ['1시간이 안 지남', { mode: 'me', seenAt: '2026-12-14T13:21:00+09:00' }],
    ['소식을 아직 모름', { mode: 'me', seenAt: null }],
  ] as const)('AC-11303.3: %s이면 상자가 없다', (_, settings) => {
    draw({}, settings)
    expect(screen.queryByText(HEAD)).toBeNull()
  })
})
