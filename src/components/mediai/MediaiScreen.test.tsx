// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listViewHospitals } from '@/lib/auth/adminView'
import { ask, dropQuestion, isOn, listDocs, listLeft, listSections, MediaiError, readMine, topTitles } from '@/lib/storage/mediai'
import { MediaiScreen } from './MediaiScreen'

// MediAi 화면 틀(specs/mediai AC-13005.1 · AC-13006.1, design.md 7절 MediaiScreen): 제목 · 안 메뉴(관리자만) · 켜짐 글. 저장 함수는 흉내다

vi.mock('@/lib/storage/mediai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/mediai')>()),
  isOn: vi.fn(),
  topTitles: vi.fn(),
  listSections: vi.fn(),
  listDocs: vi.fn(),
  listLeft: vi.fn(),
  ask: vi.fn(),
  readMine: vi.fn(),
  dropQuestion: vi.fn(),
}))
vi.mock('@/lib/auth/adminView', () => ({ listViewHospitals: vi.fn() }))

const ON = 'AI 컴퓨터가 켜져 있어요'
const OFF = 'AI 컴퓨터가 꺼져 있어요'
const power = vi.mocked(isOn)
const flush = () => act(async () => {})
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

async function show(isAdmin: boolean) {
  const view = render(<MediaiScreen isAdmin={isAdmin} hospitalName="하이튼튼의원" />)
  await flush()
  return view
}

beforeEach(() => {
  vi.useFakeTimers()
  power.mockResolvedValue(true)
  vi.mocked(topTitles).mockResolvedValue([{ id: 's1', title: '수납과 환불' }])
  vi.mocked(listSections).mockResolvedValue([])
  vi.mocked(listDocs).mockResolvedValue([])
  vi.mocked(listLeft).mockResolvedValue([])
  vi.mocked(dropQuestion).mockResolvedValue(undefined)
  vi.mocked(listViewHospitals).mockResolvedValue([])
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.resetAllMocks()
})

describe('AC-13005.1: 켜짐 글', () => {
  it('AC-13005.1: 열면 켜짐을 묻고 20초마다 다시 본다', async () => {
    await show(false)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('MediAi')
    expect(screen.getByText(ON)).toBeTruthy()
    expect(power).toHaveBeenCalledTimes(1)
    power.mockResolvedValue(false)
    await wait(19_900)
    expect(screen.getByText(ON)).toBeTruthy()
    await wait(200)
    expect(screen.getByText(OFF)).toBeTruthy()
    expect(power).toHaveBeenCalledTimes(2)
    await wait(20_000)
    expect(power).toHaveBeenCalledTimes(3)
  })

  it('AC-13005.1: 켜짐을 모르면(못 읽음) 글을 쓰지 않고 다음 차례에 다시 본다', async () => {
    power.mockRejectedValueOnce(new MediaiError('E-MEDIAI-READ'))
    await show(false)
    expect(screen.queryByText(/AI 컴퓨터가/)).toBeNull()
    await wait(20_000)
    expect(screen.getByText(ON)).toBeTruthy()
  })

  it('AC-13005.1: 질문의 답을 보다가 꺼진 것을 알면 켜짐 글도 바로 바뀐다', async () => {
    vi.mocked(ask).mockResolvedValue({ id: 'q1', ahead: 0 })
    vi.mocked(readMine).mockResolvedValue({ state: 'wait', verdict: null, ahead: 0, on: false })
    await show(false)
    fireEvent.click(screen.getByRole('button', { name: '수납과 환불' }))
    await flush()
    expect(screen.getByText(OFF)).toBeTruthy()
  })

  it('AC-13005.1: 화면을 떠나면 더 묻지 않는다', async () => {
    const { unmount } = await show(false)
    unmount()
    await wait(60_000)
    expect(power).toHaveBeenCalledTimes(1)
  })
})

describe('AC-13006.1: 안 메뉴', () => {
  it('AC-13006.1: 관리자는 [물어보기] [메뉴얼 관리]를 오가고 [메뉴얼 관리]에서 두 표를 본다', async () => {
    await show(true)
    const nav = screen.getByRole('navigation', { name: 'MediAi 안 메뉴' })
    const [toAsk, toBook] = Array.from(nav.querySelectorAll('button'))
    expect([toAsk!.textContent, toBook!.textContent]).toEqual(['물어보기', '메뉴얼 관리'])
    expect(toAsk!.getAttribute('aria-current')).toBe('page')
    expect(screen.queryByRole('heading', { name: '넣은 메뉴얼' })).toBeNull()
    fireEvent.click(toBook!)
    await flush()
    expect(toBook!.getAttribute('aria-current')).toBe('page')
    expect(toAsk!.getAttribute('aria-current')).toBeNull()
    expect(screen.getByRole('heading', { name: '넣은 메뉴얼' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '답을 못 찾은 질문' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '자주 묻는 것' })).toBeNull()
    fireEvent.click(toAsk!)
    await flush()
    expect(screen.getByRole('heading', { name: '자주 묻는 것' })).toBeTruthy()
  })

  it('AC-13006.1: 관리자가 아니면 단추도 표도 없고 관리 목록을 부르지 않는다', async () => {
    await show(false)
    expect(screen.queryByRole('navigation')).toBeNull()
    expect(screen.queryByText('메뉴얼 관리')).toBeNull()
    expect(screen.queryByRole('table')).toBeNull()
    expect(listDocs).not.toHaveBeenCalled()
    expect(listLeft).not.toHaveBeenCalled()
  })

  it('AC-13006.1: 그려진 화면에 폰 전용 모양(화면 폭 앞말)이 없다', async () => {
    const { container } = await show(true)
    const look = () => Array.from(container.querySelectorAll('[class]')).flatMap((el) => el.getAttribute('class')!.split(/\s+/))
    // 물어보기 세 칸을 위아래로 접는 규칙(not-print:max-lg:, specs/phone-text AC-21704.6)과 화면 틀의 폰 자리 둘만 예외(specs/phone-app AC-19301.7)
    const phoneOnly = () => look().filter((c) => narrow.test(c) && !c.startsWith('not-print:max-lg:'))
    const narrow = /(^|:)(?:max-|min-)?(?:sm|md|lg|\d*xl):|(^|:)(?:min|max)-\[[^\]]*\]:/
    expect(phoneOnly()).toEqual(['not-print:max-md:-mt-4', 'not-print:max-md:h-[calc(100dvh-48px-var(--phone-bar))]'])
    fireEvent.click(screen.getByRole('button', { name: '메뉴얼 관리' }))
    await flush()
    expect(phoneOnly()).toEqual(['not-print:max-md:-mt-4'])
  })
})

describe('AC-13404.1: 병원 숫자 묻기', () => {
  it('AC-13404.1: 자기 병원 이름을 물어보기로 넘겨, 다른 병원을 적은 원장에게 자기 병원 숫자를 말하지 않는다', async () => {
    await show(false)
    const box = screen.getByRole('textbox', { name: '질문' }) as HTMLInputElement
    const askFor = async (text: string) => {
      fireEvent.change(box, { target: { value: text } })
      fireEvent.submit(box.form!)
      await flush()
    }
    await askFor('하이튼튼 환자 몇 명 왔어')
    expect(screen.getByText(/^언제인지 함께 적어 다시 물어봐 주세요\./)).toBeTruthy()
    await askFor('물금 어제 환자 몇 명 왔어')
    expect(screen.getByText(/^‘물금’은 아직 답하지 못해요\./)).toBeTruthy()
    expect(listViewHospitals).not.toHaveBeenCalled()
    expect(ask).not.toHaveBeenCalled()
  })
})

describe('AC-13505.3: 질문 칸 아래 글', () => {
  it.each([
    [true, '병원 숫자는 ‘어제 신환 몇 명’, ‘지난달 요일별 매출’처럼 물어보세요.'],
    [false, '병원 숫자는 ‘어제 신환 몇 명’처럼 날짜와 함께 물어보세요.'],
  ])('AC-13505.3: 관리자인지(%s)를 물어보기로 넘겨 저마다의 글이 보인다', async (isAdmin, text) => {
    await show(isAdmin)
    expect(screen.getByText(`${text} 답이 나오기까지 20초쯤 걸려요. 이어서 물어봐도 돼요(예: 그럼 지난달은?). 환자 이름이나 주민번호는 적지 마세요.`)).toBeTruthy()
  })
})

describe('AC-13901.3: 탭을 떠났다 돌아오면 대화가 빈다', () => {
  it('AC-13901.3: [메뉴얼 관리]에 갔다 [물어보기]로 돌아오면 쌓인 대화와 [새 대화]가 없다', async () => {
    await show(true)
    const box = () => screen.getByRole('textbox', { name: '질문' }) as HTMLInputElement
    fireEvent.change(box(), { target: { value: '안녕' } })
    fireEvent.submit(box().form!)
    await flush()
    expect(screen.getByText(/^안녕하세요\. 이렇게 물어보세요\./)).toBeTruthy()
    expect(screen.getByRole('button', { name: '새 대화' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '메뉴얼 관리' }))
    await flush()
    fireEvent.click(screen.getByRole('button', { name: '물어보기' }))
    await flush()
    expect(screen.queryByText(/^안녕하세요\. 이렇게 물어보세요\./)).toBeNull()
    expect(screen.queryByRole('button', { name: '새 대화' })).toBeNull()
  })
})
