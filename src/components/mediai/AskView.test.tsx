// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DemoContext } from '@/components/demo/useDemo'
import { HiddenTabsProvider } from '@/components/shell/role'
import { itemById } from '@/components/stats/board/registry'
import { listViewHospitals, type ViewHospital } from '@/lib/auth/adminView'
import type { Ask, AskHospital, NumberRows } from '@/lib/mediai/numbers/types'
import { ask, dropQuestion, leaveQuestion, listSections, MediaiError, readMine, topTitles } from '@/lib/storage/mediai'
import { loadNumbers } from '@/lib/storage/mediaiNumbers'
import type { Mine, Section, TopTitle, Verdict } from '@/types/mediai'
import { AskView } from './AskView'
import { createDxBook } from './dx/answer'
import { createAnswer } from './stats/answer'
import type { StatsAsk, Told } from './stats/types'
import { ASK } from './texts'

// 물어보기 화면(specs/mediai REQ-13005, design.md 7절 AskView · useAsk, 시안 docs/mockups/mediai/index.html ?s=ask·none·off).
// 저장 함수와 시계는 가짜다. 메뉴얼 글과 질문은 모두 지어낸 것이다

vi.mock('@/lib/storage/mediai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/mediai')>()),
  ask: vi.fn(),
  readMine: vi.fn(),
  dropQuestion: vi.fn(),
  leaveQuestion: vi.fn(),
  topTitles: vi.fn(),
  listSections: vi.fn(),
}))
vi.mock('@/lib/auth/adminView', () => ({ listViewHospitals: vi.fn() }))
vi.mock('@/lib/storage/mediaiNumbers', () => ({ loadNumbers: vi.fn() }))
// 병원 자료를 읽고 셈하는 쪽은 stats/answer.test.ts가 본다. 여기서는 무엇을 물었는지와 답을 어떻게 보이는지만 본다
vi.mock('./stats/answer', () => ({ createAnswer: vi.fn() }))
// 처방별 상병 표와 점검 Worker는 dx/answer.test.ts가 본다
vi.mock('./dx/answer', () => ({ createDxBook: vi.fn() }))

const DOC = { docId: 'd1', docName: '데스크 업무 메뉴얼.hwp' }
const REFUND: Section = { ...DOC, id: 's1', title: '수납과 환불', body: '환불은 카드로 결제했으면 같은 카드로 취소한다.\n5만 원이 넘으면 실장 확인을 받고 한다.' }
const HOURS_1: Section = { ...DOC, id: 's2', title: '진료 시간', body: '평일은 오전 9시부터 오후 6시 30분까지다.' }
const HOURS_2: Section = { ...DOC, id: 's3', title: '진료 시간', body: '토요일은 점심시간이 없다. <b>일요일</b>은 쉰다.' }
const OTHER: Section = { id: 's4', docId: 'd2', docName: '치료실 안내.docx', title: '진료 시간', body: '치료실은 오후 6시에 닫는다.' }
const SECTIONS = [REFUND, HOURS_1, HOURS_2, OTHER]
const TOP: TopTitle[] = [
  { id: 's1', title: '수납과 환불' },
  { id: 's2', title: '진료 시간' },
]
const Q = '7만 원을 현금으로 환불해 달라는데 그냥 해 줘도 되나요?'
const Q_MRI = 'MRI 예약은 어떻게 잡아요?'
const Q_LUNCH = '토요일 점심시간은 몇 시예요?'
const ANSWER: Verdict = { kind: 'answer', answer: '아니요. 5만 원을 넘으면 실장님 확인을 받아야 해요.', cites: [{ id: 's1', quotes: ['5만 원이 넘으면 실장 확인을 받고 한다.'] }] }
const NONE: Verdict = { kind: 'none', answer: '', cites: [] }

const LOOKING = '답을 찾고 있어요.'
const ASK_PAPER_BEFORE = '물어보면 여기에 메뉴얼 원문이 보여요.'
const NOT_FOUND = '맞는 내용을 찾지 못했어요.'
const FAILED = '물어보지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.'
const PRIVATE = '전화번호나 주민번호가 들어 있어요. 지우고 다시 물어봐 주세요.'
const STOPPED = '다른 곳에서 새로 물어서 이 질문은 멈췄어요. 다시 물어봐 주세요.'
const OFF_FOUND = '지금은 AI가 답할 수 없어요. 대신 맞는 메뉴얼 원문을 찾았어요. 오른쪽에서 확인해 주세요.'
const OFF_NOTHING = '지금은 AI가 답할 수 없어요. 맞는 메뉴얼 원문도 찾지 못했어요.'

const send = vi.mocked(ask)
const mine = vi.mocked(readMine)
const sections = vi.mocked(listSections)
const onPower = vi.fn()
const clinics = vi.mocked(listViewHospitals)
const numbers = vi.mocked(loadNumbers)

// 병원 숫자 묻기(specs/mediai-numbers REQ-13404). 병원과 숫자는 지어낸 것이고 오늘은 2026-12-13이다
const clinic = (hospitalId: string, name: string, own: boolean): ViewHospital => ({ hospitalId, name, address: null, regionSet: false, region: null, mine: own })
const CLINICS = [clinic('h-a', '하이튼튼의원', true), clinic('h-b', '물금바른의원', false)]
const OWN: AskHospital = { id: null, name: '하이튼튼의원', mine: true }
const DAY = '2026-12-12'
const ROWS: NumberRows = {
  stats: { days: [{ day: DAY, partial: false, totals: { patients: 87, newPatients: 9, first90: 4, returning: 74, unknown: 0 } }], covered: [] },
  sales: null,
}
const asked = (hospital: AskHospital, metrics: Ask['metrics']): Ask => ({ kind: 'ask', hospitals: [hospital], range: { from: DAY, to: DAY }, metrics })
const Q_NEW = '어제 신환 몇 명'
const WHERE = '찾은 곳 통계에 저장된 숫자'
const NUMBERS_FAILED = '숫자를 불러오지 못했어요. 잠시 뒤 다시 물어봐 주세요.'

const waiting = (ahead = 0, on = true): Mine => ({ state: 'wait', verdict: null, ahead, on })
const done = (verdict: Verdict): Mine => ({ state: 'done', verdict, ahead: 0, on: true })

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok
    reject = fail
  })
  return { promise, resolve, reject }
}

const flush = () => act(async () => {})
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const box = () => screen.getByRole('textbox', { name: '질문' }) as HTMLInputElement
const flow = () => document.querySelector<HTMLElement>('[aria-live="polite"]')!
const paper = () => screen.getByRole('complementary', { name: '메뉴얼 원문' })
const papers = () => within(paper()).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
const marks = () => Array.from(paper().querySelectorAll('mark')).map((m) => m.textContent)
const button = (name: string) => screen.getByRole('button', { name })
/** 대화 칸의 차례들과 마지막(가장 새) 차례 */
const turns = () => Array.from(flow().querySelectorAll('section'))
const last = () => turns().at(-1)!
/** 언제 되묻기 아래 때 단추들의 글 */
const CHIPS = '오늘어제이번 주지난주이번 달지난달'

async function show(isAdmin = false, hidden: readonly ('/stats' | '/claim')[] = []) {
  const view = render(
    <HiddenTabsProvider hidden={hidden}>
      <AskView isAdmin={isAdmin} hospitalName="하이튼튼의원" onPower={onPower} />
    </HiddenTabsProvider>,
  )
  await flush()
  return view
}
async function put(text: string) {
  fireEvent.change(box(), { target: { value: text } })
  fireEvent.submit(box().form!)
  await flush()
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.mocked(topTitles).mockResolvedValue(TOP)
  sections.mockResolvedValue(SECTIONS)
  send.mockResolvedValue({ id: 'q1', ahead: 0 })
  mine.mockResolvedValue(waiting())
  vi.mocked(dropQuestion).mockResolvedValue(undefined)
  vi.mocked(leaveQuestion).mockResolvedValue(undefined)
  clinics.mockResolvedValue(CLINICS)
  numbers.mockImplementation(async ({ hospitals }) => new Map(hospitals.map((hospital) => [hospital, ROWS])))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.resetAllMocks()
})

describe('AC-13005.1: 세 칸', () => {
  it('AC-13005.1: 자주 묻는 것 · 질문과 답 · 메뉴얼 원문이 보이고, 아직 묻지 않았을 때의 글이 있다', async () => {
    await show()
    expect(screen.getByRole('heading', { level: 2, name: '자주 묻는 것' })).toBeTruthy()
    expect(TOP.map(({ title }) => button(title).getAttribute('aria-pressed'))).toEqual(['false', 'false'])
    expect(box().placeholder).toBe('궁금한 것을 적어 주세요')
    expect(button('물어보기').getAttribute('type')).toBe('submit')
    expect(screen.getByText('병원 숫자는 ‘어제 신환 몇 명’처럼 날짜와 함께 물어보세요. 답이 나오기까지 20초쯤 걸려요. 이어서 물어봐도 돼요(예: 그럼 지난달은?). 환자 이름이나 주민번호는 적지 마세요.')).toBeTruthy()
    expect(within(paper()).getByText('물어보면 여기에 메뉴얼 원문이 보여요.')).toBeTruthy()
    expect(flow().textContent).toBe('')
    expect(sections).not.toHaveBeenCalled() // 원문은 처음 필요할 때 받는다
  })

  it.each([
    [false, '아직 넣은 메뉴얼이 없어요.'],
    [true, '아직 넣은 메뉴얼이 없어요. 메뉴얼 관리에서 넣어 주세요.'],
  ])('AC-13005.1: 메뉴얼이 하나도 없으면 가운데에 글이 보인다(관리자 %s)', async (isAdmin, text) => {
    vi.mocked(topTitles).mockResolvedValue([])
    await show(isAdmin)
    expect(flow().textContent).toBe(text)
  })

  it('AC-13005.1: 자주 묻는 것을 못 읽으면 글과 [다시 불러오기]가 보이고 메뉴얼이 없다고 하지 않는다', async () => {
    vi.mocked(topTitles).mockRejectedValueOnce(new MediaiError('E-MEDIAI-READ'))
    await show()
    expect(screen.getByText('불러오지 못했어요.')).toBeTruthy()
    expect(flow().textContent).toBe('')
    fireEvent.click(button('다시 불러오기'))
    await flush()
    expect(button('진료 시간')).toBeTruthy()
  })
})

describe('AC-13005.2: 묻고 답 받기', () => {
  it('AC-13005.2: 1.5초마다 보다가 답이 오면 멈추고 질문 · 답 · 찾은 곳 · 원문(근거 문장만 칠함)을 보인다', async () => {
    await show()
    await put(`  ${Q}  `)
    expect(send.mock.calls).toEqual([[Q, false, []]])
    expect(box().value).toBe('')
    expect(flow().textContent).toBe(`${Q}${LOOKING}`)
    expect(paper().textContent).toBe('메뉴얼 원문')
    expect(mine).toHaveBeenCalledTimes(1)
    await wait(1400)
    expect(mine).toHaveBeenCalledTimes(1)
    await wait(200)
    expect(mine).toHaveBeenCalledTimes(2)
    mine.mockResolvedValue(done(ANSWER))
    await wait(1500)
    expect(flow().textContent).toBe(`${Q}${ANSWER.answer}찾은 곳 데스크 업무 메뉴얼.hwp > 수납과 환불근거 5만 원이 넘으면 실장 확인을 받고 한다.`)
    expect(papers()).toEqual(['수납과 환불'])
    expect(within(paper()).getByText('데스크 업무 메뉴얼.hwp')).toBeTruthy()
    expect(paper().textContent).toContain('환불은 카드로 결제했으면 같은 카드로 취소한다.')
    expect(marks()).toEqual(['5만 원이 넘으면 실장 확인을 받고 한다.'])
    const times = mine.mock.calls.length
    await wait(200_000)
    expect(mine).toHaveBeenCalledTimes(times)
    expect(dropQuestion).not.toHaveBeenCalled()
  })

  it('AC-13005.2: 앞에 기다리는 사람이 있으면 그 수를 보이고 줄면 바뀐다', async () => {
    send.mockResolvedValue({ id: 'q1', ahead: 2 })
    mine.mockResolvedValue(waiting(2))
    await show()
    await put(Q)
    expect(flow().textContent).toBe(`${Q}답을 찾고 있어요. 앞에 2명이 기다리고 있어요.`)
    mine.mockResolvedValue(waiting(0))
    await wait(1500)
    expect(flow().textContent).toBe(`${Q}${LOOKING}`)
  })

  it('AC-13005.2: 답과 원문은 글자로만 그린다', async () => {
    mine.mockResolvedValue(done({ kind: 'answer', answer: '<img src=x onerror=alert(1)> 쉬어요.', cites: [{ id: 's3', quotes: ['<b>일요일</b>은 쉰다.'] }] }))
    await show()
    await put('일요일에도 진료하나요?')
    expect(flow().textContent).toContain('<img src=x onerror=alert(1)> 쉬어요.')
    expect(document.querySelector('img, b')).toBeNull()
    expect(marks()).toEqual(['<b>일요일</b>은 쉰다.'])
  })

  it('AC-13005.2: 같은 메뉴얼에서 이어진 같은 제목 꼭지는 한 글로 이어 보이고, 다른 메뉴얼의 같은 제목은 섞지 않는다', async () => {
    const cites = [
      { id: 's3', quotes: ['토요일은 점심시간이 없다.'] },
      { id: 's2', quotes: ['원문에 없는 문장'] },
    ]
    mine.mockResolvedValue(done({ kind: 'answer', answer: '없어요.', cites }))
    await show()
    await put(Q_LUNCH)
    expect(papers()).toEqual(['진료 시간'])
    expect(paper().querySelector('[data-body]')!.textContent).toBe(`${HOURS_1.body}\n${HOURS_2.body}`)
    expect(paper().textContent).not.toContain('치료실')
    expect(marks()).toEqual(['토요일은 점심시간이 없다.'])
  })

  it('AC-13005.2: 근거가 여럿이면 원문을 차례로 보이고 찾은 곳에 제목을 잇는다', async () => {
    const cites = [
      { id: 's4', quotes: ['치료실은 오후 6시에 닫는다.'] },
      { id: 's1', quotes: [] },
    ]
    mine.mockResolvedValue(done({ kind: 'answer', answer: '오후 6시예요.', cites }))
    await show()
    await put('치료실은 언제 닫아요?')
    expect(papers()).toEqual(['진료 시간', '수납과 환불'])
    expect(flow().textContent).toContain('찾은 곳 치료실 안내.docx > 진료 시간근거 치료실은 오후 6시에 닫는다.찾은 곳 데스크 업무 메뉴얼.hwp > 수납과 환불')
  })

  it('AC-13005.2: 근거 꼭지가 받아 둔 원문에 없으면 한 번만 다시 받아 보인다', async () => {
    mine.mockResolvedValue(done(ANSWER))
    await show()
    await put(Q)
    expect(sections).toHaveBeenCalledTimes(1)
    const fresh: Section = { ...REFUND, id: 's9', body: '10만 원이 넘으면 실장 확인을 받고 한다.' }
    sections.mockResolvedValue([fresh, HOURS_1])
    mine.mockResolvedValue(done({ ...ANSWER, cites: [{ id: 's9', quotes: [fresh.body] }] }))
    await put('다시 물어볼게요')
    expect(sections).toHaveBeenCalledTimes(2)
    expect(marks()).toEqual([fresh.body])
    mine.mockResolvedValue(done({ ...ANSWER, cites: [{ id: '없는 꼭지', quotes: [] }] }))
    await put('한 번 더 물어볼게요')
    expect(sections).toHaveBeenCalledTimes(3)
    expect(within(paper()).getByText(NOT_FOUND)).toBeTruthy()
    expect(last().textContent).not.toContain('찾은 곳')
  })

  it('AC-13005.2: 원문을 못 받으면 답은 그대로 두고 원문 칸에서 다시 받을 수 있다', async () => {
    sections.mockRejectedValue(new MediaiError('E-MEDIAI-READ'))
    mine.mockResolvedValue(done(ANSWER))
    await show()
    await put(Q)
    expect(flow().textContent).toContain(ANSWER.answer)
    expect(within(paper()).getByText('불러오지 못했어요.')).toBeTruthy()
    sections.mockResolvedValue(SECTIONS)
    fireEvent.click(within(paper()).getByRole('button', { name: '다시 불러오기' }))
    await flush()
    expect(marks()).toHaveLength(1)
  })

  it('AC-13005.2: 확인이 필요하면 AI 답 대신 확인 글과 원문을 보인다', async () => {
    mine.mockResolvedValue(done({ kind: 'check', answer: '9만 원이에요.', cites: [{ id: 's1', quotes: [] }] }))
    await show()
    await put(Q)
    expect(flow().textContent).toContain('AI가 쓴 답이 메뉴얼과 맞는지 확신하지 못했어요. 오른쪽 원문을 확인해 주세요.')
    expect(flow().textContent).not.toContain('9만 원')
    expect(papers()).toEqual(['수납과 환불'])
  })

  it('AC-13005.8: 표 줄로 답하면 답 아래에 메뉴얼 이름 · 꼭지 제목 · 근거 줄이 있고 원문 칸에는 그 줄만 칠해진다', async () => {
    const FLU = '항목: 독감 주사, 가격: 4만 원'
    const LUNG = '항목: 폐렴 주사, 가격: 13만 원'
    sections.mockResolvedValue([{ id: 'p1', docId: 'd3', docName: '가짜 비급여표.xlsx', title: '예방 주사', body: `${FLU}\n${LUNG}` }])
    mine.mockResolvedValue(done({ kind: 'answer', answer: '독감 주사 가격은 4만 원이에요.', cites: [{ id: 'p1', quotes: [FLU] }] }))
    await show()
    await put('독감 주사 값?')
    expect(flow().textContent).toBe(`독감 주사 값?독감 주사 가격은 4만 원이에요.찾은 곳 가짜 비급여표.xlsx > 예방 주사근거 ${FLU}`)
    expect(marks()).toEqual([FLU])
    expect(paper().textContent).toContain(FLU)
    expect(paper().textContent).not.toContain('폐렴')
  })

  it('AC-13005.8: 표가 여러 꼭지로 나뉘어 있어도 근거 줄과 표 이름 · 글만 보이고 다른 줄은 보이지 않는다', async () => {
    const FLU = '항목: 독감 주사, 가격: 4만 원'
    const doc = { docId: 'd3', docName: '가짜 비급여표.xlsx', title: '예방 주사' }
    sections.mockResolvedValue([
      { ...doc, id: 'p1', body: '2026년 주사 가격\n항목: 폐렴 주사, 가격: 13만 원' },
      { ...doc, id: 'p2', body: `2026년 주사 가격\n항목: 대상포진 주사, 가격: 18만 원\n${FLU}\n주사는 2층에서 맞는다.` },
    ])
    mine.mockResolvedValue(done({ kind: 'answer', answer: '독감 주사 가격은 4만 원이에요.', cites: [{ id: 'p2', quotes: [FLU] }] }))
    await show()
    await put('독감 주사 값?')
    expect(paper().querySelector('[data-body]')!.textContent).toBe(`2026년 주사 가격\n${FLU}\n주사는 2층에서 맞는다.`)
  })

  it('AC-13005.8: 이름과 금액만 적은 줄(손목 보조기 30,000원)도 다른 줄은 보이지 않는다', async () => {
    sections.mockResolvedValue([{ id: 'p1', docId: 'd3', docName: '가짜 보조기.hwp', title: '보조기', body: '허리 보조기 120,000원\n- 목 보조기: 60,000원\n손목 보조기 30,000원\n2층에서 준다.' }])
    mine.mockResolvedValue(done({ kind: 'answer', answer: '손목 보조기: 30,000원', cites: [{ id: 'p1', quotes: ['손목 보조기 30,000원'] }] }))
    await show()
    await put('손목 보조기 얼마')
    expect(paper().querySelector('[data-body]')!.textContent).toBe('손목 보조기 30,000원\n2층에서 준다.')
  })

  it('AC-13005.8: 물은 항목의 가격이 없으면 그 글을 그대로 보이고 담당자에게 남길 수 있다', async () => {
    const text = '현재 매뉴얼에서 독감 주사 가격을 확인하지 못했습니다.'
    mine.mockResolvedValue(done({ kind: 'none', answer: text, cites: [] }))
    await show()
    await put('독감 주사 값?')
    expect(flow().textContent).toBe(`독감 주사 값?${text}담당자에게 남기기답이 적히면 다음부터 AI가 답해요.`)
    expect(within(paper()).getByText(NOT_FOUND)).toBeTruthy()
    expect(sections).not.toHaveBeenCalled()
  })

  it('AC-13005.8: 어떤 항목인지 되물으면 그 글만 보이고 원문 칸은 비어 있으며 남기기 단추가 없다', async () => {
    const text = '어떤 주사인지 함께 적어 다시 물어봐 주세요. 매뉴얼에 가격이 있는 것: 독감 주사, 폐렴 주사'
    mine.mockResolvedValue(done({ kind: 'ask', answer: text, cites: [] }))
    await show()
    await put('주사 얼마예요?')
    expect(flow().textContent).toBe(`주사 얼마예요?${text}`)
    expect(paper().textContent).toBe('메뉴얼 원문')
    expect(screen.queryByRole('button', { name: '담당자에게 남기기' })).toBeNull()
  })

  it.each(['', ' ', '?', '??!', 'ㅎ'])('AC-13005.2: 물을 수 없는 글(%j)은 보내지 않는다', async (text) => {
    await show()
    await put(text)
    expect(send).not.toHaveBeenCalled()
    expect(flow().textContent).toBe('')
  })

  it('AC-13005.2: 보내는 중이거나 기다리는 중에 같은 질문을 또 눌러도 한 번만 보낸다', async () => {
    const slow = deferred<{ id: string; ahead: number }>()
    send.mockReturnValueOnce(slow.promise)
    await show()
    await put(Q)
    fireEvent.submit(box().form!)
    await act(async () => slow.resolve({ id: 'q1', ahead: 0 }))
    await put(Q)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['E-MEDIAI-ASK', FAILED],
    ['E-MEDIAI-LIMIT', '오늘은 더 물어볼 수 없어요. 내일 다시 물어봐 주세요.'],
  ] as const)('AC-13005.2: 보내지 못하면(%s) 글을 보이고 적은 질문이 남아 다시 누를 수 있다', async (code, text) => {
    send.mockRejectedValueOnce(new MediaiError(code))
    await show()
    await put(Q)
    expect(flow().textContent).toBe(`${Q}${text}`)
    expect(box().value).toBe(Q)
    await put(Q)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('AC-13005.2: 다른 곳에서 새로 물어 거둬지면 멈췄다고 알리고 질문을 입력칸에 되돌려 준다', async () => {
    await show()
    await put(Q)
    mine.mockResolvedValue({ state: 'gone', verdict: null, ahead: 0, on: true })
    await wait(1500)
    expect(flow().textContent).toBe(`${Q}${STOPPED}`)
    expect(box().value).toBe(Q)
  })

  it('AC-13005.2: 보는 중에 한두 번 못 읽어도 이어서 본다', async () => {
    mine.mockRejectedValueOnce(new MediaiError('E-MEDIAI-READ'))
    await show()
    await put(Q)
    mine.mockResolvedValue(done(ANSWER))
    await wait(1500)
    expect(flow().textContent).toContain(ANSWER.answer)
  })
})

describe('AC-13005.3: 개인정보 모양', () => {
  it.each(['010-0000-0000 환자에게 전화해도 돼요?', '900101-1000000 환자 접수는 어떻게 해요?', 'abc@example.com으로 보내도 돼요?'])(
    'AC-13005.3: %s — 보내지 않고 빨간 글을 보인다',
    async (text) => {
      await show()
      await put(text)
      const alert = screen.getByRole('alert')
      expect(alert.textContent).toBe(PRIVATE)
      expect(alert.className).toContain('text-negative')
      expect(box().getAttribute('aria-invalid')).toBe('true')
      expect(box().getAttribute('aria-describedby')!.split(' ')).toContain(alert.id)
      expect(box().value).toBe(text)
      expect(send).not.toHaveBeenCalled()
      fireEvent.change(box(), { target: { value: '환자에게 전화해도 돼요?' } })
      expect(screen.queryByRole('alert')).toBeNull()
      expect(box().getAttribute('aria-invalid')).toBeNull()
    },
  )
})

describe('AC-13005.4: 담당자에게 남기기', () => {
  const keep = () => button('담당자에게 남기기')

  async function none() {
    mine.mockResolvedValue(done(NONE))
    await show()
    await put(Q_MRI)
  }

  it('AC-13005.4: 없음이면 글과 단추가 보이고, 누르면 남겼어요.로 바뀌고 다시 눌리지 않는다', async () => {
    await none()
    expect(flow().textContent).toBe(`${Q_MRI}메뉴얼에 없어요. 담당자에게 확인해 주세요.담당자에게 남기기답이 적히면 다음부터 AI가 답해요.`)
    expect(within(paper()).getByText(NOT_FOUND)).toBeTruthy()
    keep().focus()
    fireEvent.click(keep())
    fireEvent.click(keep())
    await flush()
    expect(screen.getByText('남겼어요.')).toBeTruthy()
    expect(screen.queryByText('답이 적히면 다음부터 AI가 답해요.')).toBeNull()
    expect(keep().getAttribute('aria-disabled')).toBe('true')
    expect(document.activeElement).toBe(keep())
    fireEvent.click(keep())
    expect(vi.mocked(leaveQuestion).mock.calls).toEqual([['q1', Q_MRI]])
  })

  it('AC-13005.4: 남기지 못하면 저장 실패 글을 보이고 다시 누를 수 있다', async () => {
    vi.mocked(leaveQuestion).mockRejectedValueOnce(new MediaiError('E-MEDIAI-SAVE'))
    await none()
    fireEvent.click(keep())
    await flush()
    expect(screen.getByText('저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.')).toBeTruthy()
    fireEvent.click(keep())
    await flush()
    expect(screen.getByText('남겼어요.')).toBeTruthy()
  })
})

describe('AC-13005.5: AI가 답할 수 없을 때', () => {
  it('AC-13005.5: 꺼져 있으면 바로 질문을 거두고, 맞는 원문이 없으면 그 글을 보인다', async () => {
    mine.mockResolvedValue(waiting(0, false))
    await show()
    await put(Q_MRI)
    expect(vi.mocked(dropQuestion).mock.calls).toEqual([['q1']])
    expect(onPower).toHaveBeenLastCalledWith(false)
    expect(flow().textContent).toBe(`${Q_MRI}${OFF_NOTHING}`)
    expect(within(paper()).getByText(NOT_FOUND)).toBeTruthy()
    expect(screen.queryByRole('button', { name: '담당자에게 남기기' })).toBeNull()
  })

  it('AC-13005.5: 글자가 겹치는 꼭지가 있으면 그 원문을 칠 없이 보이고 찾았다고 알린다', async () => {
    mine.mockResolvedValue(waiting(0, false))
    await show()
    await put('환불은 같은 카드로 취소하나요?')
    expect(flow().textContent).toBe(`환불은 같은 카드로 취소하나요?${OFF_FOUND}찾은 곳 데스크 업무 메뉴얼.hwp > 수납과 환불`)
    expect(papers()).toEqual(['수납과 환불'])
    expect(paper().textContent).toContain(REFUND.body)
    expect(marks()).toEqual([])
    expect(vi.mocked(dropQuestion).mock.calls).toEqual([['q1']])
  })

  describe('가격 질문', () => {
    const FLU: Section = { ...DOC, id: 'p1', title: '독감 주사', body: '독감 주사는 4만 원이다.' }
    const LUNG: Section = { ...DOC, id: 'p2', title: '폐렴 주사', body: '폐렴 주사는 13만 원이다. 주사는 전화로 먼저 물어본다.' }
    beforeEach(() => mine.mockResolvedValue(waiting(0, false)))

    it('AC-13005.5: 꺼져 있어도 물은 항목의 값과 그 원문만 보인다', async () => {
      sections.mockResolvedValue([FLU, LUNG])
      await show()
      await put('독감 주사 값?')
      expect(flow().textContent).toBe('독감 주사 값?메뉴얼에는 이렇게 적혀 있어요: “독감 주사는 4만 원이다.”찾은 곳 데스크 업무 메뉴얼.hwp > 독감 주사근거 독감 주사는 4만 원이다.')
      expect(papers()).toEqual(['독감 주사'])
      expect(marks()).toEqual(['독감 주사는 4만 원이다.'])
      expect(vi.mocked(dropQuestion).mock.calls).toEqual([['q1']])
    })

    it('AC-13005.5: 물은 항목의 값이 없으면 없다고 하고 다른 항목의 금액은 어디에도 없다', async () => {
      sections.mockResolvedValue([LUNG])
      await show()
      await put('독감 주사 값?')
      expect(flow().textContent).toBe('독감 주사 값?현재 매뉴얼에서 독감 주사 가격을 확인하지 못했습니다.')
      expect(document.body.textContent).not.toContain('13만')
      expect(screen.queryByRole('button', { name: '담당자에게 남기기' })).toBeNull()
    })

    it('AC-13005.5: 종류를 안 밝혔으면 되묻고 금액은 보이지 않는다', async () => {
      sections.mockResolvedValue([FLU, LUNG])
      await show()
      await put('주사 얼마예요?')
      expect(flow().textContent).toContain('어떤 주사인지 함께 적어 다시 물어봐 주세요.')
      expect(document.body.textContent).not.toMatch(/\d+만 원/)
    })
  })

  it('AC-13005.5: 찾을 때 쓰는 원문은 받아 두고, 받은 지 5분이 넘었으면 다시 받는다', async () => {
    mine.mockResolvedValue(waiting(0, false))
    await show()
    await put('환불은 같은 카드로 취소하나요?')
    await wait(4 * 60_000)
    await put('카드 환불은 어떻게 하나요?')
    expect(sections).toHaveBeenCalledTimes(1)
    await wait(60_000)
    sections.mockResolvedValue([{ ...REFUND, body: '환불은 데스크에서만 한다.' }, HOURS_1])
    await put('환불은 같은 카드로 취소하나요?')
    expect(sections).toHaveBeenCalledTimes(2)
    expect(paper().textContent).toContain('환불은 데스크에서만 한다.')
  })

  it.each([
    [0, 90_000],
    [1, 170_000],
  ])('AC-13005.5: 물을 때 앞에 %i명이면 %i밀리초까지 기다린 뒤 거두고 원문을 찾는다', async (ahead, limit) => {
    send.mockResolvedValue({ id: 'q1', ahead })
    await show()
    await put(Q_MRI)
    await wait(limit - 1000)
    expect(dropQuestion).not.toHaveBeenCalled()
    expect(flow().textContent).toContain(LOOKING)
    await wait(2500)
    expect(dropQuestion).toHaveBeenCalledWith('q1')
    expect(flow().textContent).toContain(OFF_NOTHING)
  })

  it('AC-13005.5: 답을 묻는 연결이 멈춰 있어도 정한 시간에 거둔다', async () => {
    mine.mockReturnValue(new Promise(() => {}))
    await show()
    await put(Q_MRI)
    await wait(90_000)
    expect(dropQuestion).toHaveBeenCalledWith('q1')
    expect(flow().textContent).toContain(OFF_NOTHING)
  })

  it('AC-13005.5: 원문을 못 받으면 실패 글을 보이고 질문을 입력칸에 되돌려 준다', async () => {
    sections.mockRejectedValue(new MediaiError('E-MEDIAI-READ'))
    mine.mockResolvedValue(waiting(0, false))
    await show()
    await put(Q)
    expect(flow().textContent).toBe(`${Q}${FAILED}`)
    expect(box().value).toBe(Q)
  })
})

describe('AC-13005.6: 자주 묻는 것', () => {
  it('AC-13005.6: 누르면 그 제목으로 묻고 그 단추가 눌린 모양이 되며, 적던 글은 그대로다', async () => {
    await show()
    fireEvent.change(box(), { target: { value: '적던 글' } })
    fireEvent.click(button('진료 시간'))
    await flush()
    expect(send).toHaveBeenCalledWith('진료 시간', true, [])
    expect(button('진료 시간').getAttribute('aria-pressed')).toBe('true')
    expect(button('수납과 환불').getAttribute('aria-pressed')).toBe('false')
    expect(box().value).toBe('적던 글')
    await put(Q)
    expect(send).toHaveBeenLastCalledWith(Q, false, ['진료 시간'])
    expect(button('진료 시간').getAttribute('aria-pressed')).toBe('false')
  })

  it('AC-13005.6: 관리자가 넣은 제목에 병원 전화번호가 있어도 묻는다', async () => {
    const title = '대표번호 02-000-0000 안내'
    vi.mocked(topTitles).mockResolvedValue([{ id: 's1', title }])
    await show()
    fireEvent.click(button(title))
    await flush()
    expect(send).toHaveBeenCalledWith(title, true, [])
    expect(screen.queryByText(PRIVATE)).toBeNull()
  })
})

describe('AC-13005.7: 새로 묻거나 떠나기', () => {
  it('AC-13005.7 · AC-13910.2: 기다리는 중 새로 물으면 앞 질문을 거두고 늦게 온 앞 답은 버리며, 앞 차례는 답을 받지 않았다고 남는다', async () => {
    const late = deferred<Mine | null>()
    mine.mockReturnValueOnce(late.promise)
    await show()
    await put(Q)
    send.mockResolvedValue({ id: 'q2', ahead: 0 })
    await put(Q_LUNCH)
    expect(vi.mocked(dropQuestion).mock.calls).toEqual([['q1']])
    await act(async () => late.resolve(done(ANSWER)))
    expect(turns().map((turn) => turn.textContent)).toEqual([`${Q}답을 받지 않았어요`, `${Q_LUNCH}${LOOKING}`])
    await wait(1500)
    expect(mine).toHaveBeenLastCalledWith('q2')
  })

  it('AC-13005.7: 보내는 중에 새로 물으면 늦게 접수된 앞 질문도 거둔다', async () => {
    const late = deferred<{ id: string; ahead: number }>()
    send.mockReturnValueOnce(late.promise)
    await show()
    await put(Q)
    send.mockResolvedValue({ id: 'q2', ahead: 0 })
    await put(Q_LUNCH)
    await act(async () => late.resolve({ id: 'q1', ahead: 0 }))
    expect(vi.mocked(dropQuestion).mock.calls).toEqual([['q1']])
    expect(turns().map((turn) => turn.textContent)).toEqual([`${Q}답을 받지 않았어요`, `${Q_LUNCH}${LOOKING}`])
  })

  it('AC-13005.7: 탭을 떠나면 기다리던 질문을 거두고 더 보지 않는다', async () => {
    const { unmount } = await show()
    await put(Q)
    unmount()
    expect(vi.mocked(dropQuestion).mock.calls).toEqual([['q1']])
    const times = mine.mock.calls.length
    await wait(10_000)
    expect(mine).toHaveBeenCalledTimes(times)
  })

  it('AC-13005.7: 답을 받은 뒤 떠나면 거두지 않는다', async () => {
    mine.mockResolvedValue(done(ANSWER))
    const { unmount } = await show()
    await put(Q)
    unmount()
    expect(dropQuestion).not.toHaveBeenCalled()
  })
})

describe('AC-13404: 병원 숫자 묻기', () => {
  beforeEach(() => {
    vi.setSystemTime(new Date('2026-12-13T03:00:00Z'))
  })

  it('AC-13404.1: 질문을 보내지 않고 저장된 숫자로 바로 답하며 원문 칸은 비고 남기기 단추가 없다', async () => {
    await show()
    await put(`  ${Q_NEW}  `)
    expect(numbers.mock.calls).toEqual([[asked(OWN, ['new'])]])
    expect(flow().textContent).toBe(`${Q_NEW}하이튼튼의원 · 12월 12일 토요일\n신환 9명${WHERE}`)
    expect(paper().textContent).toBe('메뉴얼 원문')
    expect(screen.queryByRole('button', { name: '담당자에게 남기기' })).toBeNull()
    expect(box().value).toBe('')
    for (const call of [send, mine, sections, clinics, onPower]) expect(call).not.toHaveBeenCalled()
    await wait(100_000)
    expect(numbers).toHaveBeenCalledTimes(1)
  })

  it('AC-13404.1: 관리자는 병원 목록을 화면을 열 때 한 번 읽고 적은 병원의 숫자를 본다', async () => {
    await show(true)
    expect(clinics).toHaveBeenCalledTimes(1)
    await put('물금 어제 환자 몇 명 왔어')
    await put('어제 재진 몇 명')
    expect(numbers.mock.calls).toEqual([[asked({ id: 'h-b', name: '물금바른의원', mine: false }, ['visits'])], [asked({ id: 'h-a', name: '하이튼튼의원', mine: true }, ['returning'])]])
    expect(last().textContent).toBe(`어제 재진 몇 명하이튼튼의원 · 12월 12일 토요일\n재진 74건${WHERE}`)
    expect(clinics).toHaveBeenCalledTimes(1)
  })

  it('AC-13404.1: 정해 둔 글로 답할 때는 숫자를 읽지 않고 찾은 곳도 없다', async () => {
    await show()
    await put('환자 몇 명 왔어?')
    expect(flow().textContent).toBe(`환자 몇 명 왔어?언제인지 함께 적어 다시 물어봐 주세요. 예: 12월 3일 환자 몇 명 왔어?${CHIPS}`)
    await put('물금 어제 환자 몇 명 왔어')
    expect(flow().textContent).toContain('‘물금’은 아직 답하지 못해요.')
    expect(numbers).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })

  it('AC-13404.2: 통계 탭이 숨겨졌으면 숫자를 읽지 않고 볼 수 없다고 하며, 메뉴얼 질문은 그대로 묻는다', async () => {
    await show(false, ['/stats'])
    for (const text of [Q_NEW, '환자 몇 명 왔어?']) {
      await put(text)
      expect(last().textContent).toBe(`${text}병원 숫자는 관리자만 물어볼 수 있어요.`)
    }
    expect(numbers).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    await put(Q)
    expect(send.mock.calls).toEqual([[Q, false, []]])
  })

  it('AC-14009.5: 체험판에서는 통계 탭을 꺼도 병원 숫자를 물으면 숫자로 답한다(관리자만 글 없음)', async () => {
    render(
      <DemoContext.Provider value={true}>
        <HiddenTabsProvider hidden={['/stats']}>
          <AskView isAdmin={false} hospitalName="하이튼튼의원" onPower={onPower} />
        </HiddenTabsProvider>
      </DemoContext.Provider>,
    )
    await flush()
    await put(Q_NEW)
    expect(numbers).toHaveBeenCalledTimes(1)
    expect(flow().textContent).not.toContain('관리자만')
  })

  it('AC-13404.3: 못 불러오면 오류 글을 보이고 질문을 되돌리며 저절로 다시 부르지 않는다', async () => {
    numbers.mockRejectedValueOnce(new MediaiError('E-MEDIAI-NUMBERS'))
    await show()
    await put(Q_NEW)
    expect(flow().textContent).toBe(`${Q_NEW}${NUMBERS_FAILED}`)
    expect(box().value).toBe(Q_NEW)
    await wait(100_000)
    expect(numbers).toHaveBeenCalledTimes(1)
    expect(send).not.toHaveBeenCalled()
    fireEvent.submit(box().form!)
    await flush()
    expect(flow().textContent).toContain('신환 9명')
  })

  it('AC-13404.3: 30초 동안 답이 없으면 실패로 보고, 기다리는 중에는 같은 질문을 또 읽지 않는다', async () => {
    numbers.mockReturnValue(new Promise(() => {}))
    await show()
    await put(Q_NEW)
    expect(flow().textContent).toBe(`${Q_NEW}${LOOKING}`)
    await put(Q_NEW)
    expect(numbers).toHaveBeenCalledTimes(1)
    await wait(30_000)
    expect(flow().textContent).toBe(`${Q_NEW}${NUMBERS_FAILED}`)
  })

  it('AC-13404.3: 기다리는 중 새로 묻거나 떠나면 늦은 답은 버린다', async () => {
    const late = deferred<Map<AskHospital, NumberRows>>()
    numbers.mockReturnValueOnce(late.promise)
    const { unmount } = await show()
    await put(Q_NEW)
    await put('어제 재진 몇 명')
    const shown = flow().textContent
    expect(shown).toContain('재진 74건')
    late.resolve(new Map([[OWN, ROWS]]))
    await flush()
    expect(flow().textContent).toBe(shown)

    const gone = deferred<Map<AskHospital, NumberRows>>()
    numbers.mockReturnValueOnce(gone.promise)
    await put(Q_NEW)
    unmount()
    gone.resolve(new Map())
    await flush()
    expect(dropQuestion).not.toHaveBeenCalled()
  })

  it('AC-13404.3: 병원 목록을 못 읽었으면 물을 때 한 번 더 읽고, 그래도 안 되면 실패 글이다', async () => {
    clinics.mockRejectedValueOnce(new Error('목록'))
    await show(true)
    await put('물금 어제 환자 몇 명 왔어')
    expect(clinics).toHaveBeenCalledTimes(2)
    expect(flow().textContent).toContain('물금바른의원 · 12월 12일 토요일')
    cleanup()

    clinics.mockReset().mockRejectedValue(new Error('목록'))
    numbers.mockClear()
    await show(true)
    await put('물금 어제 환자 몇 명 왔어')
    expect(flow().textContent).toBe(`물금 어제 환자 몇 명 왔어${NUMBERS_FAILED}`)
    expect(numbers).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    await put(Q)
    expect(send.mock.calls).toEqual([[Q, false, []]]) // 메뉴얼은 병원 목록 없이도 묻는다
  })

  it('AC-13404.4: 숫자 질문이 아닌 글과 자주 묻는 것은 지금처럼 AI 컴퓨터로 가고, 개인정보 모양은 먼저 막는다', async () => {
    vi.mocked(topTitles).mockResolvedValue([{ id: 's1', title: Q_NEW }])
    await show()
    await put('토요일 환자 몇 명까지 받아요')
    fireEvent.click(button(Q_NEW))
    await flush()
    expect(send.mock.calls).toEqual([
      ['토요일 환자 몇 명까지 받아요', false, []],
      [Q_NEW, true, []],
    ])
    await put('010-0000-0000 어제 신환 몇 명')
    expect(screen.getByRole('alert').textContent).toBe(PRIVATE)
    expect(numbers).not.toHaveBeenCalled()
  })
})

describe('AC-13505: 통계 89개와 인사', () => {
  const TODAY = '2026-12-13'
  const [MINE, OTHERS] = [
    { id: 'h-a', name: '하이튼튼의원', mine: true },
    { id: 'h-b', name: '물금바른의원', mine: false },
  ]
  const Q_WEEK = '지난달 요일별 내원'
  const WEEK: Told = { text: '하이튼튼의원 · 11월 1일 ~ 11월 30일\n요일별 내원\n월: 12명\n화: 9명', found: '통계 탭 ‘요일별 내원’' }
  const ADMIN_ONLY = '이 통계는 아직 관리자만 물어볼 수 있어요. 통계 탭에서 봐 주세요.'
  const answer = vi.fn<(ask: StatsAsk, today: string) => Promise<Told | null>>()
  const create = vi.mocked(createAnswer)
  /** 묻고, 처음 물을 때 import()로 불러오는 코드까지 기다린다 */
  async function putStats(text: string) {
    await put(text)
    await act(() => vi.dynamicImportSettled())
    await flush()
  }
  const quiet = () => {
    for (const call of [send, mine, sections, dropQuestion, onPower]) expect(call).not.toHaveBeenCalled()
  }

  beforeEach(() => {
    vi.setSystemTime(new Date('2026-12-13T03:00:00Z'))
    mine.mockResolvedValue(waiting(0, false)) // AI 컴퓨터는 꺼져 있다
    create.mockReturnValue(answer)
    answer.mockResolvedValue(WEEK)
  })

  it('AC-13505.1: 통계를 물으면 질문을 보내지 않고 AI 컴퓨터가 꺼져 있어도 화면에서 답하며 찾은 곳에 통계 이름이 보인다', async () => {
    await show(true)
    await putStats(`  ${Q_WEEK}  `)
    expect(answer.mock.calls).toEqual([
      [{ kind: 'stats', hospitals: [MINE], card: 'c69', days: { from: '2026-11-01', to: '2026-11-30' }, recent: null, cmp: 'prev', than: null, words: [], daily: false, heard: [] }, TODAY],
    ])
    expect(flow().textContent).toBe(`${Q_WEEK}${WEEK.text}찾은 곳 ${WEEK.found}`)
    expect(paper().textContent).toBe('메뉴얼 원문')
    expect(screen.queryByRole('button', { name: '담당자에게 남기기' })).toBeNull()
    expect(box().value).toBe('')
    expect(numbers).not.toHaveBeenCalled()
    quiet()
    await wait(200_000)
    expect(answer).toHaveBeenCalledTimes(1)
    quiet()
  })

  it('AC-13505.1: 이어서 물으면 같은 답하는 함수를 써 이미 읽은 것을 다시 읽지 않고, 적은 병원의 통계를 본다', async () => {
    await show(true)
    await putStats(Q_WEEK)
    await putStats('물금 지난달 요일별 매출')
    expect(create).toHaveBeenCalledTimes(1)
    expect(answer.mock.calls[1]![0].hospitals).toEqual([OTHERS])
    expect(clinics).toHaveBeenCalledTimes(1)
    quiet()
  })

  it('AC-13505.1: 답은 글자로만 그린다', async () => {
    answer.mockResolvedValue({ text: '하이튼튼의원 · 11월 1일 ~ 11월 30일\n<img src=x onerror=alert(1)>: 3건', found: '통계 탭 ‘<b>처방</b>’' })
    await show(true)
    await putStats(Q_WEEK)
    expect(flow().textContent).toContain('<img src=x onerror=alert(1)>: 3건찾은 곳 통계 탭 ‘<b>처방</b>’')
    expect(document.querySelector('img, b')).toBeNull()
  })

  it('AC-13505.1: 목록 · 되묻는 글이면 병원 자료를 읽지 않고 찾은 곳도 없다', async () => {
    await show(true)
    await putStats('매출 통계 뭐 있어')
    expect(flow().textContent).toContain('매출 통계 뭐 있어매출에서 물어볼 수 있는 통계예요.\n· ')
    expect(flow().textContent).not.toContain('찾은 곳')
    expect(create).not.toHaveBeenCalled()
    answer.mockResolvedValue({ text: '‘충격’은 이 병원 통계에 없어요. 처방이나 원장님 이름이면 통계 탭에 적힌 이름으로 다시 물어봐 주세요.', found: null })
    await putStats(Q_WEEK)
    expect(last().textContent).toBe(`${Q_WEEK}‘충격’은 이 병원 통계에 없어요. 처방이나 원장님 이름이면 통계 탭에 적힌 이름으로 다시 물어봐 주세요.`)
    quiet()
  })

  it('AC-13502.2: 날짜 없는 누적 신환은 숫자나 AI를 부르지 않고 기간을 되묻는다', async () => {
    await show(true)
    await putStats('누적 신환 몇 명')
    expect(flow().textContent).toBe(`누적 신환 몇 명언제인지 함께 적어 다시 물어봐 주세요. 예: 12월 3일 환자 몇 명 왔어?${CHIPS}`)
    expect(flow().textContent).not.toContain('찾은 곳')
    expect(paper().textContent).toBe('메뉴얼 원문')
    for (const call of [create, answer, numbers]) expect(call).not.toHaveBeenCalled()
    quiet()
  })

  it.each([true, false])('AC-13505.1 · AC-13501.5: 다섯 숫자만 물은 글은 지금 답과 지금 되묻는 글 그대로다(관리자 %s)', async (isAdmin) => {
    await show(isAdmin)
    await putStats(Q_NEW)
    expect(flow().textContent).toBe(`${Q_NEW}하이튼튼의원 · 12월 12일 토요일\n신환 9명${WHERE}`)
    for (const text of ['환자 몇 명 왔어?', '매출 얼마야']) {
      await putStats(text)
      expect(last().textContent).toBe(`${text}언제인지 함께 적어 다시 물어봐 주세요. 예: 12월 3일 환자 몇 명 왔어?${CHIPS}`)
    }
    expect(create).not.toHaveBeenCalled()
    quiet()
  })

  it('AC-13505.1: 메뉴얼 질문과 자주 묻는 것은 지금처럼 AI 컴퓨터로 간다', async () => {
    vi.mocked(topTitles).mockResolvedValue([{ id: 's1', title: Q_WEEK }, { id: 's2', title: '안녕하세요' }])
    await show(true)
    const manual = ['도수 얼마예요', '예약 취소하면 어떻게 해요', '신환 접수 방법', Q]
    for (const text of manual) await putStats(text)
    for (const title of [Q_WEEK, '안녕하세요']) {
      fireEvent.click(button(title))
      await flush()
    }
    // 앞 메뉴얼 · 가격 차례가 최근 것부터 앞 대화로 간다(AC-13904.1). 자주 묻는 것은 그 제목만 묻는다
    expect(send.mock.calls).toEqual([
      ['도수 얼마예요', false, []],
      ['예약 취소하면 어떻게 해요', false, ['도수 얼마예요']],
      ['신환 접수 방법', false, ['예약 취소하면 어떻게 해요', '도수 얼마예요']],
      [Q, false, ['신환 접수 방법', '예약 취소하면 어떻게 해요', '도수 얼마예요']],
      [Q_WEEK, true, []],
      ['안녕하세요', true, []],
    ])
    expect(create).not.toHaveBeenCalled()
    expect(numbers).not.toHaveBeenCalled()
  })

  it('AC-13505.1: 개인정보 모양 글은 통계를 물어도 먼저 막는다', async () => {
    await show(true)
    await putStats(`010-0000-0000 ${Q_WEEK}`)
    expect(screen.getByRole('alert').textContent).toBe(PRIVATE)
    expect(create).not.toHaveBeenCalled()
    quiet()
  })

  it('AC-13503.4: 원장 계정이 통계를 물으면 병원 자료를 읽지 않고 관리자만 된다는 글이며 보내지도 않는다', async () => {
    await show()
    await putStats(Q_WEEK)
    expect(flow().textContent).toBe(`${Q_WEEK}${ADMIN_ONLY}`)
    for (const call of [create, numbers, clinics]) expect(call).not.toHaveBeenCalled()
    quiet()
  })

  it('AC-13505.1: 통계 탭이 숨겨진 계정에는 통계도 관리자만이라는 지금 글이다', async () => {
    await show(false, ['/stats'])
    await putStats(Q_WEEK)
    expect(flow().textContent).toBe(`${Q_WEEK}병원 숫자는 관리자만 물어볼 수 있어요.`)
    expect(create).not.toHaveBeenCalled()
    quiet()
  })

  it.each(['ㅎㅇ', '안녕', '안녕하세요', '하이'])('AC-13501.8: 인사(%s)면 인사 글이고 AI 컴퓨터로 보내지 않는다', async (text) => {
    clinics.mockReturnValue(new Promise(() => {})) // 병원 목록을 기다리지 않는다
    await show(true)
    await put(text)
    expect(flow().textContent).toBe(`${text}안녕하세요. 이렇게 물어보세요.\n· 어제 신환 몇 명\n· 지난달 요일별 매출\n· 지난달 도수 몇 건\n· 독감 주사 얼마`)
    expect(box().value).toBe('')
    cleanup()
    await show()
    await put(text)
    expect(flow().textContent).toBe(`${text}안녕하세요. 이렇게 물어보세요.\n· 어제 신환 몇 명\n· 지난달 매출 얼마\n· 독감 주사 얼마`)
    for (const call of [create, numbers]) expect(call).not.toHaveBeenCalled()
    quiet()
  })

  it('AC-13501.8: 인사 뒤에 질문이 이어지면 그 질문에 답한다', async () => {
    await show(true)
    await putStats('안녕하세요 어제 신환 몇 명이에요')
    expect(flow().textContent).toContain('신환 9명')
    await putStats(`안녕하세요 ${Q_WEEK}`)
    expect(flow().textContent).toContain(WEEK.text)
    quiet()
  })

  it('AC-13501.8: 인사 글에 적힌 본보기를 그대로 물으면 저마다 답하는 길로 간다', async () => {
    await show(true)
    await putStats('지난달 요일별 매출')
    await putStats('지난달 도수 몇 건')
    expect(answer.mock.calls.map(([{ card, words }]) => [itemById(card)?.title, words])).toEqual([
      ['무슨 요일에 매출이 많나요?', []],
      ['치료 건수', ['도수']],
    ])
    quiet()
    await putStats('독감 주사 얼마')
    expect(send.mock.calls).toEqual([['독감 주사 얼마', false, []]])
  })

  it.each([
    ['자료를 모두 못 불러옴', () => answer.mockResolvedValueOnce(null)],
    ['셈하는 코드를 못 불러옴', () => create.mockImplementationOnce(() => {
      throw new Error('불러오기')
    })],
    ['셈하다 실패', () => answer.mockRejectedValueOnce(new Error('셈'))],
  ])('AC-13505.2: %s — 오류 글을 보이고 질문을 되돌리며, 다시 누르면 답한다', async (_, fail) => {
    fail()
    await show(true)
    await putStats(Q_WEEK)
    expect(flow().textContent).toBe(`${Q_WEEK}${NUMBERS_FAILED}`)
    expect(box().value).toBe(Q_WEEK)
    quiet()
    await putStats(Q_WEEK)
    expect(flow().textContent).toContain(WEEK.text)
    quiet()
  })

  it('AC-13505.2: 병원이 여럿이면 30초가 넘어도 끊지 않고(병원 셋마다 안에서 끊는다) 기다리며, 그동안 같은 질문을 또 읽지 않는다', async () => {
    const slow = deferred<Told | null>()
    answer.mockReturnValueOnce(slow.promise)
    await show(true)
    await putStats('병원별 지난달 요일별 내원')
    await put('병원별 지난달 요일별 내원')
    await wait(45_000)
    expect(flow().textContent).toContain(LOOKING)
    await act(async () => slow.resolve(WEEK))
    expect(flow().textContent).toContain(WEEK.text)
    expect(answer.mock.calls.map(([{ hospitals }]) => hospitals)).toEqual([[MINE, OTHERS]])
  })

  it('AC-13505.2: 기다리는 중 새로 묻거나 떠나면 늦은 답은 버린다', async () => {
    const [late, gone] = [deferred<Told | null>(), deferred<Told | null>()]
    answer.mockReturnValueOnce(late.promise)
    const { unmount } = await show(true)
    await putStats(Q_WEEK)
    await put(Q_NEW)
    const shown = flow().textContent
    expect(shown).toContain('신환 9명')
    await act(async () => late.resolve(WEEK))
    expect(flow().textContent).toBe(shown)

    answer.mockReturnValueOnce(gone.promise)
    await putStats(Q_WEEK)
    unmount()
    await act(async () => gone.resolve(null))
    quiet()
  })

  it('AC-13505.2: 셈하는 코드를 불러오는 사이 떠나면 병원 자료를 읽지 않는다', async () => {
    const { unmount } = await show(true)
    fireEvent.change(box(), { target: { value: Q_WEEK } })
    fireEvent.submit(box().form!)
    unmount()
    await act(() => vi.dynamicImportSettled())
    await flush()
    expect(answer).not.toHaveBeenCalled()
  })

  it('AC-13505.2: 병원 목록을 못 읽었으면 짐작해 답하지 않고 실패 글이며, 인사와 메뉴얼은 그대로다', async () => {
    clinics.mockReset().mockRejectedValue(new Error('목록'))
    await show(true)
    await putStats(Q_WEEK)
    expect(flow().textContent).toBe(`${Q_WEEK}${NUMBERS_FAILED}`)
    expect(create).not.toHaveBeenCalled()
    await put('안녕')
    expect(flow().textContent).toContain('안녕하세요. 이렇게 물어보세요.')
    quiet()
    await put(Q)
    expect(send.mock.calls).toEqual([[Q, false, []]])
  })

  it('AC-13505.3: 질문 칸 아래 글은 관리자면 통계 본보기가 들고 원장 계정은 지금 글 그대로다', async () => {
    const REST = ' 답이 나오기까지 20초쯤 걸려요. 이어서 물어봐도 돼요(예: 그럼 지난달은?). 환자 이름이나 주민번호는 적지 마세요.'
    await show(true)
    expect(screen.getByText(`병원 숫자는 ‘어제 신환 몇 명’, ‘지난달 요일별 매출’처럼 물어보세요.${REST}`)).toBeTruthy()
    cleanup()
    await show()
    expect(screen.getByText(`병원 숫자는 ‘어제 신환 몇 명’처럼 날짜와 함께 물어보세요.${REST}`)).toBeTruthy()
  })
})

describe('AC-13604: 처방별 상병 묻기', () => {
  const Q_TPI = 'TPI 상병 뭐 있어야 해'
  const TPI = '통증유발점 주사에 맞는 상병이에요. 이 가운데 하나는 있어야 해요.\n· M791 근통\n환자에게 실제로 있는 상병일 때만 넣어 주세요.'
  const FROM = '찾은 곳 SAM점검 ‘처방별 상병’'
  const DX_FAILED = '처방별 상병 표를 불러오지 못했어요. 잠시 뒤 다시 물어봐 주세요.'
  const book = { find: vi.fn<(word: string) => Promise<string>>(), close: vi.fn() }
  const create = vi.mocked(createDxBook)
  const statsAnswer = vi.mocked(createAnswer)
  async function putDx(text: string) {
    await put(text)
    await act(() => vi.dynamicImportSettled())
    await flush()
  }
  const quiet = () => {
    for (const call of [send, mine, sections, dropQuestion, onPower, numbers, statsAnswer]) expect(call).not.toHaveBeenCalled()
  }

  beforeEach(() => {
    vi.setSystemTime(new Date('2026-12-13T03:00:00Z'))
    mine.mockResolvedValue(waiting(0, false)) // AI 컴퓨터는 꺼져 있다
    create.mockReturnValue(book)
    book.find.mockResolvedValue(TPI)
  })

  it.each([
    ['관리자', true, []],
    ['원장 계정', false, []],
    ['통계 탭이 숨겨진 원장 계정', false, ['/stats']],
  ] as const)('AC-13604.1: %s — 질문을 보내지 않고 AI 컴퓨터가 꺼져 있어도 답하며 찾은 곳이 SAM점검이다', async (_, isAdmin, hidden) => {
    await show(isAdmin, hidden)
    await putDx(`  ${Q_TPI}  `)
    expect(book.find.mock.calls).toEqual([['TPI']])
    expect(flow().textContent).toBe(`${Q_TPI}${TPI}${FROM}`)
    expect(paper().textContent).toBe('메뉴얼 원문')
    expect(screen.queryByRole('button', { name: '담당자에게 남기기' })).toBeNull()
    expect(box().value).toBe('')
    await wait(200_000)
    expect(book.find).toHaveBeenCalledTimes(1)
    quiet()
  })

  it('AC-13604.1: 거꾸로 묻거나 처방을 안 적었으면 정해 둔 글이고 표를 불러오지 않으며 찾은 곳도 없다', async () => {
    await show(true)
    await putDx('S83이면 어떤 처방 넣어')
    expect(flow().textContent).toBe('S83이면 어떤 처방 넣어상병을 보고 처방을 권해 드리지는 않아요. 처방 이름으로 물으면 있어야 할 상병을 알려 드려요. 예: 도수치료 상병 뭐 있어야 해')
    await putDx('상병 뭐 있어야 해')
    expect(last().textContent).toBe('상병 뭐 있어야 해어느 처방인지 함께 적어 주세요. 예: 도수치료 상병 뭐 있어야 해')
    expect(create).not.toHaveBeenCalled()
    quiet()
  })

  it('AC-13604.1: 통계로도 읽히는 글(재방문 상병)은 처방별 상병이 먼저다', async () => {
    await show(true)
    await putDx('재방문 상병 알려줘')
    expect(book.find.mock.calls).toEqual([['재방문']])
    quiet()
  })

  it('AC-13604.1: 병원 목록을 못 읽어도 답한다', async () => {
    clinics.mockReset().mockRejectedValue(new Error('목록'))
    await show(true)
    await putDx('도수치료 상병 알려줘')
    expect(book.find.mock.calls).toEqual([['도수치료']])
    expect(flow().textContent).toContain(TPI)
    quiet()
  })

  it('AC-13604.1: 답은 글자로만 그린다', async () => {
    book.find.mockResolvedValue('<img src=x onerror=alert(1)>에 맞는 상병이에요.\n· <b>M17</b> 무릎관절증')
    await show()
    await putDx(Q_TPI)
    expect(flow().textContent).toContain('· <b>M17</b> 무릎관절증')
    expect(document.querySelector('img, b')).toBeNull()
  })

  it('AC-13604.1: 숫자 · 통계 · 메뉴얼 질문과 자주 묻는 것은 지금 길 그대로고, 개인정보 모양은 먼저 막는다', async () => {
    const told: Told = { text: '하이튼튼의원 · 11월 1일 ~ 11월 30일\n요일별 내원', found: '통계 탭 ‘요일별 내원’' }
    statsAnswer.mockReturnValue(async () => told)
    vi.mocked(topTitles).mockResolvedValue([{ id: 's1', title: Q_TPI }])
    await show(true)
    await putDx(Q_NEW)
    expect(flow().textContent).toContain('신환 9명')
    await putDx('지난달 요일별 내원')
    expect(flow().textContent).toContain(told.text)
    expect(send).not.toHaveBeenCalled()
    const manual = ['상병 코드 어떻게 입력해', '진단서 얼마야', '도수치료 얼마야', '주상병이 뭐야', Q]
    for (const text of manual) await putDx(text)
    fireEvent.click(button(Q_TPI))
    await flush()
    expect(send.mock.calls).toEqual([
      ['상병 코드 어떻게 입력해', false, []],
      ['진단서 얼마야', false, ['상병 코드 어떻게 입력해']],
      ['도수치료 얼마야', false, ['진단서 얼마야', '상병 코드 어떻게 입력해']],
      ['주상병이 뭐야', false, ['도수치료 얼마야', '진단서 얼마야', '상병 코드 어떻게 입력해']],
      [Q, false, ['주상병이 뭐야', '도수치료 얼마야', '진단서 얼마야']],
      [Q_TPI, true, []],
    ])
    await putDx(`010-0000-0000 ${Q_TPI}`)
    expect(screen.getByRole('alert').textContent).toBe(PRIVATE)
    expect(create).not.toHaveBeenCalled()
  })

  it.each([Q_TPI, 'S83이면 어떤 처방 넣어', '도수치료 상병 알려줘', 'MM131 상병'])('AC-13604.2: 청구 탭이 가려진 계정이면 지금처럼 메뉴얼로 간다(%s)', async (text) => {
    await show(false, ['/claim'])
    await putDx(text)
    expect(send.mock.calls).toEqual([[text, false, []]])
    expect(create).not.toHaveBeenCalled()
  })

  it('AC-14009.5: 체험판에서는 청구 탭을 꺼도 처방별 상병을 답한다', async () => {
    render(
      <DemoContext.Provider value={true}>
        <HiddenTabsProvider hidden={['/claim']}>
          <AskView isAdmin={false} hospitalName="하이튼튼의원" onPower={onPower} />
        </HiddenTabsProvider>
      </DemoContext.Provider>,
    )
    await flush()
    await putDx(Q_TPI)
    expect(flow().textContent).toBe(`${Q_TPI}${TPI}${FROM}`)
    expect(send).not.toHaveBeenCalled()
  })

  it.each([
    ['표를 못 불러오거나 30초가 넘음', () => book.find.mockRejectedValueOnce(new Error('표')), 1],
    ['답하는 코드를 못 불러옴', () => create.mockImplementationOnce(() => {
      throw new Error('불러오기')
    }), 2],
  ])('AC-13604.3: %s — 실패 글을 보이고 질문을 되돌리며, 다시 누르면 답한다', async (_, fail, times) => {
    fail()
    await show()
    await putDx(Q_TPI)
    expect(flow().textContent).toBe(`${Q_TPI}${DX_FAILED}`)
    expect(box().value).toBe(Q_TPI)
    await wait(100_000)
    await putDx(Q_TPI)
    expect(last().textContent).toBe(`${Q_TPI}${TPI}${FROM}`)
    expect(create).toHaveBeenCalledTimes(times)
    quiet()
  })

  it('AC-13604.4: 표와 Worker는 처음 물을 때 하나만 만들고, 떠나면 닫는다', async () => {
    const { unmount } = await show()
    await act(() => vi.dynamicImportSettled())
    expect(create).not.toHaveBeenCalled()
    await putDx(Q_TPI)
    await putDx('관절 MRI 상병은')
    expect(create).toHaveBeenCalledTimes(1)
    expect(book.find.mock.calls).toEqual([['TPI'], ['관절 MRI']])
    expect(book.close).not.toHaveBeenCalled()
    unmount()
    expect(book.close).toHaveBeenCalledTimes(1)
    quiet()
  })

  it('AC-13604.4: 불러오는 사이 떠나면 Worker를 만들지 않는다', async () => {
    const { unmount } = await show()
    fireEvent.change(box(), { target: { value: Q_TPI } })
    fireEvent.submit(box().form!)
    unmount()
    await act(() => vi.dynamicImportSettled())
    await flush()
    expect(create).not.toHaveBeenCalled()
  })

  it('AC-13604.4: 기다리는 중 새로 물으면 늦은 답은 버리고 표는 그대로 쓴다', async () => {
    const late = deferred<string>()
    book.find.mockReturnValueOnce(late.promise)
    await show()
    await putDx(Q_TPI)
    expect(flow().textContent).toBe(`${Q_TPI}${LOOKING}`)
    book.find.mockResolvedValue('관절 MRI 글')
    await putDx('관절 MRI 상병은')
    await act(async () => late.resolve(TPI))
    expect(turns().map((turn) => turn.textContent)).toEqual([`${Q_TPI}답을 받지 않았어요`, `관절 MRI 상병은관절 MRI 글${FROM}`])
    expect(book.close).not.toHaveBeenCalled()
  })
})

describe('specs/mediai-chat: 대화', () => {
  // 오늘은 2026-12-13 일요일, 어제는 12월 12일 토요일. 숫자 · 메뉴얼 글은 지어낸 것이다
  const PAPERS: Section = { ...DOC, id: 'c1', title: '진단서와 소견서 발급', body: '진단서는 2만 원이고 같은 진단서를 한 장 더 뽑으면 1천 원이다. 소견서는 1만 원이다.' }
  const LINE = '진단서는 2만 원이고 같은 진단서를 한 장 더 뽑으면 1천 원이다.'
  const CALC = `2만 원 + 1천 원 × 2 = 22,000원\n메뉴얼 문장: “${LINE}”\n계산은 메뉴얼 금액으로 한 거예요. 할인 · 감면은 넣지 않았어요.`
  const HOURS: Verdict = { kind: 'answer', answer: '평일은 오후 6시 30분까지예요.', cites: [{ id: 's2', quotes: ['평일은 오전 9시부터 오후 6시 30분까지다.'] }] }
  const NEW_TALK = '새 대화'
  const heardLine = (turn: HTMLElement) => Array.from(turn.querySelectorAll('p')).find((p) => p.textContent?.endsWith('보고 답했어요.'))?.textContent ?? null

  beforeEach(() => {
    vi.setSystemTime(new Date('2026-12-13T03:00:00Z'))
  })

  it('AC-13901.1: 이어서 셋을 물으면 질문과 답이 차례로 쌓이고 맨 아래로 내려가 있다', async () => {
    await show(true)
    Object.defineProperty(flow(), 'scrollHeight', { configurable: true, value: 900 })
    await put(Q_NEW)
    await put('재진은?')
    mine.mockResolvedValue(done(ANSWER))
    await put(Q)
    expect(turns().map((turn) => turn.querySelector('p')!.textContent)).toEqual([Q_NEW, '재진은?', Q])
    expect(turns()[0]!.textContent).toBe(`${Q_NEW}하이튼튼의원 · 12월 12일 토요일\n신환 9명${WHERE}`)
    expect(last().textContent).toContain(ANSWER.answer)
    expect(flow().scrollTop).toBe(900)
  })

  it('AC-21704.6: 바깥이 밀리는 폰 · 태블릿에서도 새 답과 질문 칸, 누른 메뉴얼 원문이 보이는 데까지 간다', async () => {
    await show(true)
    const frame = flow().parentElement!.parentElement!.parentElement!
    // 폰 배치를 지어낸다: 보이는 칸은 0 ~ 600, 질문 칸은 1200에서, 원문은 1250에서 끝나고 시작한다(민 만큼 올라간다)
    const at = (top: number, bottom: number) => ({ top: top - frame.scrollTop, bottom: bottom - frame.scrollTop }) as DOMRect
    frame.getBoundingClientRect = () => ({ top: 0, bottom: 600 }) as DOMRect
    frame.querySelector('form')!.getBoundingClientRect = () => at(1100, 1200)
    frame.querySelector('aside')!.getBoundingClientRect = () => at(1250, 2000)
    mine.mockResolvedValue(done(ANSWER))
    expect(frame.scrollTop).toBe(0)
    await put(Q)
    expect(frame.scrollTop).toBe(600)
    fireEvent.click(within(last()).getByRole('button', { name: /수납과 환불/ }))
    expect(frame.scrollTop).toBe(1250)
  })

  it('AC-21704.6: 원문 칸에서 [다시 불러오기]를 누르면 보던 자리에 그대로 있고, 새로 물으면 다시 답으로 간다', async () => {
    await show(true)
    const frame = flow().parentElement!.parentElement!.parentElement!
    frame.getBoundingClientRect = () => ({ top: 0, bottom: 600 }) as DOMRect
    frame.querySelector('form')!.getBoundingClientRect = () => ({ top: 1100 - frame.scrollTop, bottom: 1200 - frame.scrollTop }) as DOMRect
    mine.mockResolvedValue(done(ANSWER))
    sections.mockRejectedValueOnce(new MediaiError('E-MEDIAI-READ'))
    await put(Q)
    frame.scrollTop = 1250
    fireEvent.click(within(paper()).getByRole('button', { name: '다시 불러오기' }))
    await flush()
    expect(papers()).toEqual(['수납과 환불'])
    expect(frame.scrollTop).toBe(1250)
    await put(Q_NEW)
    expect(frame.scrollTop).toBe(600)
  })

  it('AC-13902.1 · AC-13902.3 · AC-13906.2: 짧은 이어 묻기는 앞 질문에 이어 코드가 답하고 알아들은 말 줄을 보인다(보내지 않음)', async () => {
    await show(true)
    await put(Q_NEW)
    expect(heardLine(last())).toBeNull()
    await put('재진은?')
    expect(numbers.mock.calls.at(-1)).toEqual([asked({ id: 'h-a', name: '하이튼튼의원', mine: true }, ['returning'])])
    expect(last().textContent).toBe(`재진은?하이튼튼의원 · 12월 12일 토요일\n재진 74건‘어제 재진’으로 보고 답했어요.${WHERE}`)
    await put('물금은?')
    expect(numbers.mock.calls.at(-1)).toEqual([asked({ id: 'h-b', name: '물금바른의원', mine: false }, ['returning'])])
    expect(heardLine(last())).toBe('‘물금 어제 재진’으로 보고 답했어요.')
    expect(send).not.toHaveBeenCalled()
  })

  it('AC-13903.2 · AC-13906.2: 초성 때(ㅇㅈ 신환)도 알아들은 말 줄이 있다', async () => {
    await show(true)
    await put('ㅇㅈ 신환')
    expect(numbers.mock.calls).toEqual([[asked({ id: 'h-a', name: '하이튼튼의원', mine: true }, ['new'])]])
    expect(heardLine(last())).toBe('‘어제 신환’으로 보고 답했어요.')
  })

  it('AC-13906.2: 오타를 고친 줄이 함께 있으면 알아들은 말 줄 하나만 보인다', async () => {
    await show(true)
    await put('어제 신한 몇 명')
    expect(last().textContent).toContain('신환 9명\n‘신한’을 ‘신환’으로 보고 답했어요.')
    await put('그저께는?')
    expect(Array.from(last().querySelectorAll('p')).map((p) => p.textContent).filter((text) => text?.includes('보고 답했어요'))).toEqual(['‘그저께 신한 몇 명’으로 보고 답했어요.'])
    expect(last().textContent).not.toContain('‘신한’을')
  })

  it('AC-13907.2 · AC-13907.3 · AC-13902.7: 언제 되묻기 아래 때 단추가 있고, 누르면 그 말을 친 것과 같이 앞 질문에 넣어 답한다', async () => {
    await show(true)
    await put('신환 몇 명 왔어')
    const chips = within(last()).getAllByRole('button').map((chip) => chip.textContent)
    expect(chips).toEqual(['오늘', '어제', '이번 주', '지난주', '이번 달', '지난달'])
    expect(numbers).not.toHaveBeenCalled()
    fireEvent.click(within(last()).getByRole('button', { name: '어제' }))
    await flush()
    expect(turns().map((turn) => turn.querySelector('p')!.textContent)).toEqual(['신환 몇 명 왔어', '어제'])
    expect(last().textContent).toBe(`어제하이튼튼의원 · 12월 12일 토요일\n신환 9명‘어제 신환 몇 명 왔어’로 보고 답했어요.${WHERE}`)
    // 단추는 마지막 차례의 되묻기에만 있다
    expect(within(turns()[0]!).queryAllByRole('button')).toEqual([])
    expect(send).not.toHaveBeenCalled()
  })

  it('AC-13901.3: [새 대화]는 대화가 있을 때만 있고, 누르면 대화가 비고 다음 질문은 앞 대화 없이 읽는다', async () => {
    await show(true)
    expect(screen.queryByRole('button', { name: NEW_TALK })).toBeNull()
    await put(Q_NEW)
    mine.mockResolvedValue(done(ANSWER))
    await put(Q)
    fireEvent.click(button(NEW_TALK))
    await flush()
    expect(turns()).toEqual([])
    expect(screen.queryByRole('button', { name: NEW_TALK })).toBeNull()
    expect(paper().textContent).toContain(ASK_PAPER_BEFORE)
    // 앞 대화가 없으니 `재진은?`은 앞 숫자 질문에 잇지 않고 친 글 그대로 앞 대화 없이 보낸다
    await put('재진은?')
    expect(numbers).toHaveBeenCalledTimes(1)
    expect(send.mock.calls.at(-1)).toEqual(['재진은?', false, []])
  })

  it('AC-13901.3: 기다리는 중 [새 대화]를 누르면 질문을 거두고 늦은 답은 버린다', async () => {
    const late = deferred<Mine | null>()
    mine.mockReturnValueOnce(late.promise)
    await show()
    await put(Q)
    fireEvent.click(button(NEW_TALK))
    await flush()
    expect(vi.mocked(dropQuestion).mock.calls).toEqual([['q1']])
    await act(async () => late.resolve(done(ANSWER)))
    expect(flow().textContent).toBe('')
  })

  it('AC-13904.1: 메뉴얼 차례 뒤 짧은 글은 앞 질문을 앞 대화로 함께 보낸다', async () => {
    mine.mockResolvedValue(done(ANSWER))
    await show()
    await put(Q)
    await put('카드면?')
    expect(send.mock.calls).toEqual([
      [Q, false, []],
      ['카드면?', false, [Q]],
    ])
  })

  it('AC-13902.6 · AC-13910.3: 가격 뒤 다른 항목 이름은 코드가 이은 질문을 앞 대화 없이 보내고, 없음이면 남기기는 알아들은 질문을 남긴다', async () => {
    mine.mockResolvedValue(done({ kind: 'answer', answer: '진단서는 2만 원이에요.', cites: [{ id: 'c1', quotes: [LINE] }] }))
    sections.mockResolvedValue([PAPERS, ...SECTIONS])
    await show()
    await put('진단서 얼마예요')
    send.mockResolvedValue({ id: 'q2', ahead: 0 })
    mine.mockResolvedValue(done(NONE))
    await put('영문 진단서는?')
    expect(send.mock.calls.at(-1)).toEqual(['영문 진단서 얼마', false, []])
    expect(heardLine(last())).toBe('‘영문 진단서 얼마’로 보고 답했어요.')
    fireEvent.click(button('담당자에게 남기기'))
    await flush()
    expect(vi.mocked(leaveQuestion).mock.calls).toEqual([['q2', '영문 진단서 얼마']])
  })

  it('AC-13906.2 · AC-13910.3: AI 컴퓨터가 바꿔 알아들은 질문은 알아들은 말 줄을 보이고 남기기도 그 글이다', async () => {
    mine.mockResolvedValue(done({ ...NONE, heard: 'MRI 예약 잡는 방법' }))
    await show()
    await put('엠알아이 예약 어케')
    expect(heardLine(last())).toBe('‘MRI 예약 잡는 방법’으로 보고 답했어요.')
    fireEvent.click(button('담당자에게 남기기'))
    await flush()
    expect(vi.mocked(leaveQuestion).mock.calls).toEqual([['q1', 'MRI 예약 잡는 방법']])
  })

  it('AC-13904.3 · AC-13906.1: AI 컴퓨터가 숫자 질문으로 돌려주면 화면 코드가 읽어 답하고 알아들은 말과 찾은 곳을 보인다', async () => {
    mine.mockResolvedValue(done({ kind: 'route', answer: '어제 신환 몇 명', cites: [], heard: '어제 신환 몇 명' }))
    await show(true)
    await put('어저께 첫 방문 손님')
    expect(numbers.mock.calls).toEqual([[asked({ id: 'h-a', name: '하이튼튼의원', mine: true }, ['new'])]])
    expect(last().textContent).toBe(`어저께 첫 방문 손님하이튼튼의원 · 12월 12일 토요일\n신환 9명‘어제 신환 몇 명’으로 보고 답했어요.${WHERE}`)
    // 돌려준 질문에 이어 물을 수 있다
    await put('재진은?')
    expect(numbers.mock.calls.at(-1)).toEqual([asked({ id: 'h-a', name: '하이튼튼의원', mine: true }, ['returning'])])
  })

  it('AC-13901.1: 찾은 곳 · 근거 줄이 늦게 붙어도 맨 아래로 내려가 있다', async () => {
    const later = deferred<typeof SECTIONS>()
    sections.mockReturnValue(later.promise)
    mine.mockResolvedValue(done(ANSWER))
    await show(true)
    Object.defineProperty(flow(), 'scrollHeight', { configurable: true, value: 900 })
    await put(Q)
    expect(flow().scrollTop).toBe(900)
    Object.defineProperty(flow(), 'scrollHeight', { configurable: true, value: 1300 })
    await act(async () => later.resolve(SECTIONS))
    expect(last().textContent).toContain('근거')
    expect(flow().scrollTop).toBe(1300)
  })

  it('AC-13904.3: 숫자 탭이 가려진 계정도 돌려준 글을 읽지 못하면 무엇을 물었는지 되묻는다', async () => {
    mine.mockResolvedValue(done({ kind: 'route', answer: '바람이 분다', cites: [], heard: '바람이 분다' }))
    await show(false, ['/stats'])
    await put('그거 뭐였지')
    expect(last().textContent).toBe('그거 뭐였지무엇을 물으셨는지 조금 더 적어 주세요. 예: 진단서 얼마예요?')
  })

  it('AC-13906.2: 알아들은 말 줄의 조사는 받침을 따르고, 한글이 아닌 끝 글자에는 시안처럼 로를 붙인다', () => {
    expect(ASK.heard('진단서 얼마')).toBe('‘진단서 얼마’로 보고 답했어요.')
    expect(ASK.heard('어제 신환')).toBe('‘어제 신환’으로 보고 답했어요.')
    expect(ASK.heard('지난달 매출')).toBe('‘지난달 매출’로 보고 답했어요.')
    expect(ASK.heard('초음파 CT')).toBe('‘초음파 CT’로 보고 답했어요.')
    expect(ASK.heard('도수 40분 x2')).toBe('‘도수 40분 x2’로 보고 답했어요.')
  })

  it('AC-13904.3: 돌려준 글을 읽지 못하면 무엇을 물었는지 되묻는다', async () => {
    mine.mockResolvedValue(done({ kind: 'route', answer: '바람이 분다', cites: [], heard: '바람이 분다' }))
    await show(true)
    await put('그거 뭐였지')
    expect(last().textContent).toBe('그거 뭐였지무엇을 물으셨는지 조금 더 적어 주세요. 예: 진단서 얼마예요?')
    expect(numbers).not.toHaveBeenCalled()
  })

  it('AC-13905.1 · AC-13910.1: 셈만 있는 글은 보내지 않고 식 = 값을 굵게 보인다', async () => {
    await show()
    await put('3만5천원 곱하기 12')
    expect(send).not.toHaveBeenCalled()
    expect(last().textContent).toBe('3만5천원 곱하기 123만5천원 × 12 = 420,000원')
    const line = within(last()).getByText('3만5천원 × 12 = 420,000원')
    expect(line.className).toContain('font-semibold')
    await put('5만 ÷ 0')
    expect(last().textContent).toBe('5만 ÷ 00으로 나누는 셈은 하지 않아요.')
  })

  it('AC-13906.1 · AC-13910.1: 계산 답은 식 · 메뉴얼 문장 · 안내 줄과 찾은 곳을 보이고 근거 줄을 겹쳐 보이지 않는다', async () => {
    mine.mockResolvedValue(done({ kind: 'answer', answer: CALC, cites: [{ id: 'c1', quotes: [LINE] }] }))
    sections.mockResolvedValue([PAPERS, ...SECTIONS])
    await show()
    await put('진단서 3장 떼면 얼마')
    expect(last().textContent).toBe(`진단서 3장 떼면 얼마${CALC.replace(/\n/g, '')}찾은 곳 데스크 업무 메뉴얼.hwp > 진단서와 소견서 발급`)
    expect(within(last()).getByText('2만 원 + 1천 원 × 2 = 22,000원').className).toContain('font-semibold')
    expect(within(last()).getByText('계산은 메뉴얼 금액으로 한 거예요. 할인 · 감면은 넣지 않았어요.').className).toContain('text-muted')
    expect(marks()).toEqual([LINE])
  })

  it('AC-13906.3: 앞 답의 찾은 곳을 누르면 원문 칸이 그 답의 근거로 바뀐다', async () => {
    mine.mockResolvedValue(done(ANSWER))
    await show()
    await put(Q)
    send.mockResolvedValue({ id: 'q2', ahead: 0 })
    mine.mockResolvedValue(done(HOURS))
    await put('평일은 몇 시까지 해요?')
    expect(papers()).toEqual(['진료 시간'])
    const first = within(turns()[0]!).getByRole('button', { name: '데스크 업무 메뉴얼.hwp > 수납과 환불' })
    const second = within(last()).getByRole('button', { name: '데스크 업무 메뉴얼.hwp > 진료 시간' })
    expect([first, second].map((one) => one.getAttribute('aria-pressed'))).toEqual(['false', 'true'])
    fireEvent.click(first)
    expect(papers()).toEqual(['수납과 환불'])
    expect(marks()).toEqual(['5만 원이 넘으면 실장 확인을 받고 한다.'])
    expect([first, second].map((one) => one.getAttribute('aria-pressed'))).toEqual(['true', 'false'])
  })

  it('AC-13904.7: AI 컴퓨터가 꺼져 있고 잇지 못한 이어 묻기면 다시 적어 달라고 한다', async () => {
    mine.mockResolvedValue(done(ANSWER))
    await show()
    await put(Q)
    send.mockResolvedValue({ id: 'q2', ahead: 0 })
    mine.mockResolvedValue(waiting(0, false))
    await put('카드면?')
    expect(last().textContent).toBe('카드면?앞 질문에 이어서 물으신 말을 알아듣지 못했어요. 한 문장으로 다시 적어 주세요.')
  })

  it('AC-13901.4: 쌓인 대화는 저장소에 쓰지 않는다', async () => {
    const put1 = vi.spyOn(Storage.prototype, 'setItem')
    mine.mockResolvedValue(done(ANSWER))
    await show(true)
    await put(Q_NEW)
    await put(Q)
    expect(put1).not.toHaveBeenCalled()
    put1.mockRestore()
  })
})
