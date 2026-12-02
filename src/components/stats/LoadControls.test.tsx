// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BridgeState } from '@/types/bridge'
import { LoadControls, LoadHints, WorkingLine } from './LoadControls'
import { loadHint, planLoad, REVENUE_HINT } from './loadPlan'
import type { StatsJob } from './SourcePicker'
import { statsRange } from './view'

// 기간 카드의 불러오기 칸 (stats-tabs REQ-9105 AC-9105.3 ~ 9105.8, REQ-9110 AC-9110.1, design.md §5 'LoadControls.tsx', 시안 docs/mockups/stats-tabs notes.md §4).
// ready = 오늘 진료 끝 · [이 기간 불러오기] · [더 불러오기 ▾](넓은 불러오기 셋 · 파일 · 매출 줄 · 개인정보 줄), 아니면 지금 연결 안내 + [더 불러오기 ▾](파일 · 개인정보 줄).
// 연결 안내·파일 칸·개인정보 줄·안내 글은 지금 SourcePicker 글 그대로이고, 글 안 [비트에서 불러오기]만 [이 기간 불러오기]다.
// 시험의 오늘은 2026-11-13이고 지금 보는 기간은 최근 30일이다. 파일 이름·글은 모두 지어낸 것이다

const TODAY = '2026-11-13'
const RANGE = statsRange(TODAY, '30d') // 불러올 범위 2026-09-01 ~ 11-13
const LOAD = '이 기간 불러오기'
const MORE = '더 불러오기'
const ITEMS = ['최근 1년 불러오기', '최근 2년 불러오기', '전체 기간 불러오기']
// 지금 SourcePicker 시험의 안내 줄 그대로(지금 보는 기간 · 1년 · 2년 · 전체 기간)
const HINTS = [
  '지금 보는 기간(최근 30일)과 비교할 지난 30일이 든 9월 1일 – 11월 13일의 환자·처방·매출을 함께 읽어요. 빨리 끝나요.',
  '2025년 12월 1일 – 2026년 11월 13일(1년)의 환자·처방·매출을 함께 읽어요. 30초쯤 걸려요.',
  '2024년 12월 1일 – 2026년 11월 13일(2년)의 환자·처방·매출을 함께 읽어요. 1분쯤 걸려요.',
  '2020년 1월 1일 – 2026년 11월 13일의 환자·처방·매출을 2년씩 4번에 나눠 읽어요. 4분쯤 걸려요. 한 번 저장한 달은 남으니 처음 한 번만 하면 돼요.',
]
const REVENUE_LINE = '매출은 이 가운데 아직 가져오지 않은 날만 읽어요. 처음 한 번은 한 달에 10초쯤 더 걸려요.'
const PRIVACY = '환자 개인정보는 의원 PC 밖으로 나가지 않아요. 서버에는 숫자만 저장해요.'
const DROP_TEXT = '또는 비트에서 내보낸 파일을 여기에 끌어다 놓아요'
const CLOSE_OFF = '꺼 두면 오늘(11월 13일)은 진료 중이라, 어제까지만 끝난 날로 저장해요.'
const CLOSE_ON = '켜고 불러오면 오늘(11월 13일) 숫자도 끝난 날로 저장해요. 진료가 다 끝난 뒤에 켜 주세요.'
const NO_BIT = '이 PC에서는 아직 비트에서 불러올 수 없어요'

const onLoad = vi.fn()
const onFiles = vi.fn()
const onRetry = vi.fn()
const onCloseToday = vi.fn()

type Over = { job?: StatsJob | null; helloError?: string | null; closeToday?: boolean }

// 오늘 진료 끝은 화면 상태다(빈 자리 단추도 같은 값을 쓴다). 시험 바깥이 값을 들고 바꿔 그린다
function Harness({ state, over }: { state: BridgeState; over: Over }) {
  const [closeToday, setCloseToday] = useState(over.closeToday ?? false)
  return (
    <div>
      <p>카드 밖 글</p>
      <LoadControls
        state={state}
        helloError={over.helloError ?? null}
        today={TODAY}
        range={RANGE}
        job={over.job ?? null}
        closeToday={closeToday}
        onCloseToday={(on) => {
          onCloseToday(on)
          setCloseToday(on)
        }}
        onLoad={onLoad}
        onFiles={onFiles}
        onRetry={onRetry}
      />
    </div>
  )
}

const draw = (state: BridgeState = 'ready', over: Over = {}) => render(<Harness state={state} over={over} />)

const loadButton = () => screen.getByRole('button', { name: LOAD })
const moreButton = () => screen.getByRole('button', { name: MORE })
const panel = () => document.getElementById(moreButton().getAttribute('aria-controls') ?? '') as HTMLElement
const item = (name: string) => within(panel()).getByRole('button', { name })
const fileButton = () => within(panel()).getByRole('button', { name: '파일 고르기' })
const fileInputs = (root: Element) => Array.from(root.querySelectorAll('input[type="file"]')) as HTMLInputElement[]
const checkbox = () => screen.getByRole('checkbox', { name: '오늘 진료 끝' }) as HTMLInputElement
const fileNamed = (name: string) => new File(['가짜'], name)
const openMore = () => fireEvent.click(moreButton())

beforeEach(() => {
  onLoad.mockReset()
  onFiles.mockReset()
  onRetry.mockReset()
  onCloseToday.mockReset()
})

afterEach(cleanup)

describe('AC-9105.3: ready — 오늘 진료 끝 · [이 기간 불러오기] · [더 불러오기]', () => {
  it('AC-9105.3: 체크 상자 "오늘 진료 끝"(처음 꺼짐) → 주 단추 "이 기간 불러오기"(모니터 그림) → 글자 단추 "더 불러오기"(꺾쇠, aria-expanded·aria-controls)가 차례로 있다', () => {
    draw()
    expect(checkbox().checked).toBe(false)
    const load = loadButton()
    expect(load.querySelector('svg')).toBeTruthy()
    const more = moreButton()
    expect(more.getAttribute('aria-expanded')).toBe('false')
    expect(panel()).toBeTruthy()
    expect(more.querySelector('svg')).toBeTruthy()
    expect(checkbox().compareDocumentPosition(load) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(load.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // 비트에서 불러오기 이름은 없다(REQ-9110)
    expect(screen.queryByRole('button', { name: '비트에서 불러오기' })).toBeNull()
  })

  it("AC-9105.3: [이 기간 불러오기]를 누르면 onLoad('view')이다(오늘 진료 끝은 화면이 들고 있는 값)", () => {
    draw()
    fireEvent.click(loadButton())
    expect(onLoad).toHaveBeenCalledTimes(1)
    expect(onLoad).toHaveBeenLastCalledWith('view')
  })

  it('AC-9105.3: 오늘 진료 끝을 누르면 onCloseToday(켬/끔)이고 체크가 바뀐다', () => {
    draw()
    fireEvent.click(checkbox())
    expect(onCloseToday).toHaveBeenLastCalledWith(true)
    expect(checkbox().checked).toBe(true)
    fireEvent.click(checkbox())
    expect(onCloseToday).toHaveBeenLastCalledWith(false)
    expect(checkbox().checked).toBe(false)
  })

  it('AC-9105.3: 처음에 판은 닫혀 있고 넓은 불러오기·파일 단추는 보이지 않는다', () => {
    draw()
    expect(panel().hidden).toBe(true)
    for (const name of [...ITEMS, '파일 고르기']) expect(screen.queryByRole('button', { name })).toBeNull()
  })
})

describe('AC-9105.5: [더 불러오기] 판', () => {
  it('AC-9105.5: 누르면 판이 열리고(aria-expanded="true") 항목 셋 → 가는 선 → 파일 고르기 + 끌어다 놓기 글 → 가는 선 → 매출 줄 · 방패 + 개인정보 줄 차례다', () => {
    draw()
    openMore()
    expect(moreButton().getAttribute('aria-expanded')).toBe('true')
    expect(panel().hidden).toBe(false)
    expect(within(panel()).getAllByRole('button')).toEqual([...ITEMS.map(item), fileButton()])
    const text = panel().textContent ?? ''
    const at = (piece: string) => text.indexOf(piece)
    expect(at(ITEMS[2]!)).toBeLessThan(at('파일 고르기'))
    expect(at('파일 고르기')).toBeLessThan(at(DROP_TEXT))
    expect(at(DROP_TEXT)).toBeLessThan(at(REVENUE_LINE))
    expect(at(REVENUE_LINE)).toBeLessThan(at(PRIVACY))
    // 가는 선 둘(항목 | 파일 | 아래 줄)
    expect(panel().querySelectorAll('[data-divider]')).toHaveLength(2)
    expect(REVENUE_LINE).toBe(REVENUE_HINT)
    // 개인정보 줄 앞 방패 그림
    const privacy = within(panel()).getByText(PRIVACY)
    expect(privacy.parentElement?.querySelector('svg')).toBeTruthy()
  })

  it("AC-9105.5: 항목 이름은 '최근 1년 불러오기' · '최근 2년 불러오기' · '전체 기간 불러오기'이고 이름 아래 그 기간의 loadHint 글이 있다(설명으로 이어짐)", () => {
    draw()
    openMore()
    ITEMS.forEach((name, i) => {
      const button = item(name)
      expect(button.textContent).toBe(`${name}${HINTS[i + 1]}`)
      expect(screen.getByRole('button', { name, description: HINTS[i + 1] })).toBe(button)
    })
    // 글은 loadHint 그대로다(지금 보는 기간 것은 판에 없다)
    const spans = ['1y', '2y', 'all'] as const
    spans.forEach((span, i) => expect(loadHint(TODAY, RANGE, planLoad(TODAY, RANGE, span))).toBe(HINTS[i + 1]))
    expect(within(panel()).queryByText(HINTS[0]!)).toBeNull()
  })

  it('AC-9105.5: [더 불러오기]를 다시 누르면 닫힌다', () => {
    draw()
    openMore()
    openMore()
    expect(moreButton().getAttribute('aria-expanded')).toBe('false')
    expect(panel().hidden).toBe(true)
  })

  it('AC-9105.5: 판 밖을 누르면 닫히고, 판 안을 누르면 닫히지 않는다', () => {
    draw()
    openMore()
    fireEvent.mouseDown(within(panel()).getByText(PRIVACY))
    expect(panel().hidden).toBe(false)
    fireEvent.mouseDown(screen.getByText('카드 밖 글'))
    expect(panel().hidden).toBe(true)
    expect(moreButton().getAttribute('aria-expanded')).toBe('false')
  })

  it('AC-9105.5: Esc를 누르면 닫히고 초점이 [더 불러오기]로 돌아온다', () => {
    draw()
    openMore()
    item(ITEMS[0]!).focus()
    fireEvent.keyDown(item(ITEMS[0]!), { key: 'Escape' })
    expect(panel().hidden).toBe(true)
    expect(document.activeElement).toBe(moreButton())
  })

  it('AC-9105.5: 닫힌 채 Esc·다른 키는 아무 일도 하지 않는다', () => {
    draw()
    loadButton().focus()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(document.activeElement).toBe(loadButton())
    openMore()
    fireEvent.keyDown(document.body, { key: 'Enter' })
    expect(panel().hidden).toBe(false)
  })

  it('AC-9105.5: 열었는지는 기억하지 않는다 — 다시 그리면 닫힌 채이고 브라우저 저장소에 쓰지 않는다', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const first = draw()
    openMore()
    first.unmount()
    draw()
    expect(moreButton().getAttribute('aria-expanded')).toBe('false')
    expect(setItem).not.toHaveBeenCalled()
    setItem.mockRestore()
  })
})

describe('AC-9105.6: 판 항목은 누르자마자 그 기간으로 불러오고 판을 닫는다', () => {
  it.each([
    [ITEMS[0]!, '1y'],
    [ITEMS[1]!, '2y'],
    [ITEMS[2]!, 'all'],
  ] as const)("AC-9105.6: '%s'를 누르면 바로 onLoad('%s')이고 판이 닫힌다", (name, span) => {
    draw()
    openMore()
    fireEvent.click(item(name))
    expect(onLoad).toHaveBeenCalledTimes(1)
    expect(onLoad).toHaveBeenLastCalledWith(span)
    expect(panel().hidden).toBe(true)
    expect(moreButton().getAttribute('aria-expanded')).toBe('false')
  })
})

describe('AC-9105.5·AC-514.4: 파일 칸 — 숨은 input은 판이 닫혀도 늘 하나', () => {
  it.each(['ready', 'no-extension', 'no-helper', 'busy', 'connecting'] as const)('AC-9105.5: %s에서 판이 닫혀 있어도 숨은 input[type="file"]이 하나 있고 판 밖이다', (state) => {
    const { container } = draw(state)
    expect(moreButton().getAttribute('aria-expanded')).toBe('false')
    const inputs = fileInputs(container)
    expect(inputs).toHaveLength(1)
    const input = inputs[0]!
    expect(input.hidden).toBe(true)
    expect(input.multiple).toBe(true)
    expect(input.accept).toBe('.xlsx,.xls,.csv')
    expect(panel().contains(input)).toBe(false)
    openMore()
    expect(fileInputs(container)).toHaveLength(1)
  })

  it('AC-9105.5: 판을 열지 않고 input에 파일을 넣으면 onFiles(그 파일)이다(E2E setInputFiles 길)', () => {
    const { container } = draw()
    const file = fileNamed('가짜환자.xlsx')
    fireEvent.change(fileInputs(container)[0]!, { target: { files: [file] } })
    expect(onFiles).toHaveBeenCalledWith([file])
  })

  it('AC-9105.5·AC-514.4: 판 안 [파일 고르기]는 그 input을 누르고, 고른 파일을 넘긴다', () => {
    const { container } = draw('no-extension')
    const input = fileInputs(container)[0]!
    const click = vi.spyOn(input, 'click')
    openMore()
    fireEvent.click(fileButton())
    expect(click).toHaveBeenCalledTimes(1)
    const file = fileNamed('가짜환자.xlsx')
    fireEvent.change(input, { target: { files: [file] } })
    expect(onFiles).toHaveBeenCalledWith([file])
  })

  it('AC-514.4: 고른 뒤 input을 비워 같은 파일을 다시 고를 수 있다', () => {
    const { container } = draw()
    const input = fileInputs(container)[0]!
    const setValue = vi.fn()
    Object.defineProperty(input, 'value', { configurable: true, get: () => '가짜 경로', set: setValue })
    fireEvent.change(input, { target: { files: [fileNamed('가짜환자.xlsx')] } })
    expect(setValue).toHaveBeenCalledWith('')
  })

  it('AC-514.4: 파일 없이 바뀌면(고르기 취소) 부르지 않는다', () => {
    const { container } = draw()
    fireEvent.change(fileInputs(container)[0]!, { target: { files: [] } })
    expect(onFiles).not.toHaveBeenCalled()
  })
})

describe('AC-9105.8: 일이 있으면 막힘', () => {
  it.each(['bit', 'file', 'save'] as const)('AC-9105.8: 일(%s) 중 [이 기간 불러오기]·판 항목 셋·[파일 고르기]는 aria-disabled이고 눌러도 아무 일도 없으며 오늘 진료 끝은 disabled다', (job) => {
    const { container } = draw('ready', { job })
    const load = screen.getByRole('button', { name: job === 'bit' ? '불러오는 중' : LOAD })
    expect(load.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(load)
    expect(checkbox().disabled).toBe(true)
    const input = fileInputs(container)[0]!
    const click = vi.spyOn(input, 'click')
    openMore()
    for (const name of ITEMS) {
      expect(item(name).getAttribute('aria-disabled')).toBe('true')
      fireEvent.click(item(name))
    }
    expect(panel().hidden).toBe(false) // 막힌 항목은 판도 닫지 않는다
    expect(fileButton().getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(fileButton())
    expect(click).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { files: [fileNamed('가짜환자.xlsx')] } })
    expect(onLoad).not.toHaveBeenCalled()
    expect(onFiles).not.toHaveBeenCalled()
  })

  it("AC-9105.8: 비트 불러오기 중이면 [이 기간 불러오기] 글은 '불러오는 중'이고, 파일 읽기·다시 저장 중에는 글이 그대로다", () => {
    const first = draw('ready', { job: 'bit' })
    expect(screen.getByRole('button', { name: '불러오는 중' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: LOAD })).toBeNull()
    first.unmount()
    for (const job of ['file', 'save'] as const) {
      const view = draw('ready', { job })
      expect(loadButton()).toBeTruthy()
      view.unmount()
    }
  })

  it('AC-9105.8: 일이 없으면 모두 눌리고 오늘 진료 끝을 바꿀 수 있다', () => {
    draw()
    expect(loadButton().getAttribute('aria-disabled')).toBeNull()
    expect(checkbox().disabled).toBe(false)
    openMore()
    for (const name of ITEMS) expect(item(name).getAttribute('aria-disabled')).toBeNull()
    expect(fileButton().getAttribute('aria-disabled')).toBeNull()
  })

  it('AC-9105.8: 일이 있어도 [더 불러오기]는 열고 닫을 수 있다(안은 막힘)', () => {
    draw('ready', { job: 'bit' })
    openMore()
    expect(panel().hidden).toBe(false)
    openMore()
    expect(panel().hidden).toBe(true)
  })
})

describe('AC-9105.7·AC-9110.1: ready가 아니면 [이 기간 불러오기] 자리에 지금 연결 안내', () => {
  const noLoadParts = () => {
    expect(screen.queryByRole('button', { name: LOAD })).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
  }

  it('AC-9105.7·AC-9110.1: 도우미가 없으면 제목 · 새 글([이 기간 불러오기]) · [비트 PC 연결] 링크(/claim/setup)이다', () => {
    draw('no-helper')
    noLoadParts()
    expect(screen.getByText(NO_BIT)).toBeTruthy()
    expect(screen.getByText('도우미 프로그램이 없어요. 비트 PC 연결 화면에서 설치하면 [이 기간 불러오기]가 생겨요.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '비트 PC 연결' }).getAttribute('href')).toBe('/claim/setup')
    expect(document.body.textContent).not.toContain('[비트에서 불러오기]')
  })

  it.each([
    ['update-helper', '도우미 프로그램을 업데이트해야 해요. 비트 PC 연결 화면에서 업데이트하면 [이 기간 불러오기]가 다시 생겨요.'],
    ['update-extension', '크롬 확장 프로그램을 업데이트해야 해요. 비트 PC 연결 화면에서 업데이트하면 [이 기간 불러오기]가 다시 생겨요.'],
  ] as const)('AC-9105.7·AC-9110.1: %s는 둘째 줄이 새 글이고 [비트 PC 연결] 링크가 있다', (state, line) => {
    draw(state)
    noLoadParts()
    expect(screen.getByText(NO_BIT)).toBeTruthy()
    expect(screen.getByText(line)).toBeTruthy()
    expect(screen.getByRole('link', { name: '비트 PC 연결' }).getAttribute('href')).toBe('/claim/setup')
  })

  it.each([
    ['busy', 'E-BRIDGE-BUSY'],
    ['disconnected', 'E-BRIDGE-DISCONNECTED'],
  ] as const)('AC-9105.7: %s면 오류 카드(오류 번호 %s)와 [다시 확인] → onRetry다', (state, code) => {
    draw(state)
    noLoadParts()
    expect(screen.getByText(`오류 번호 ${code}`)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '다시 확인' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('AC-9105.7: 연결을 확인하다 번호로 멈추면 그 번호와 [다시 확인]이고, 모르는 번호는 E-BRIDGE-BAD-REPLY다', () => {
    const first = draw('connecting', { helloError: 'E-BRIDGE-BUSY' })
    expect(screen.getByText('오류 번호 E-BRIDGE-BUSY')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '다시 확인' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
    first.unmount()
    draw('connecting', { helloError: '가짜-번호' })
    expect(screen.getByText('오류 번호 E-BRIDGE-BAD-REPLY')).toBeTruthy()
  })

  it("AC-9105.7: 연결을 확인하는 중(오류 없음)이면 '비트 PC 연결을 확인하는 중이에요.'뿐이다", () => {
    draw('connecting')
    noLoadParts()
    expect(screen.getByText('비트 PC 연결을 확인하는 중이에요.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '다시 확인' })).toBeNull()
  })

  it('AC-9105.7: 확장이 없으면 크롬 안내 두 줄이고 링크가 없다', () => {
    draw('no-extension')
    noLoadParts()
    expect(screen.getByText('비트 PC의 크롬에서 불러올 수 있어요')).toBeTruthy()
    expect(screen.getByText('이 기기에서는 저장된 숫자만 보여요. 처방별 신환·재진과 보고 문장은 비트 PC에서 볼 수 있어요.')).toBeTruthy()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it.each(['no-helper', 'update-helper', 'update-extension', 'busy', 'disconnected', 'connecting', 'no-extension'] as const)(
    'AC-9105.7: %s에도 [더 불러오기]가 있고 판에는 파일 칸과 개인정보 줄만 있다(항목 셋·매출 줄 없음)',
    (state) => {
      draw(state)
      openMore()
      expect(panel().hidden).toBe(false)
      expect(within(panel()).getAllByRole('button').map((button) => button.textContent)).toEqual(['파일 고르기'])
      expect(within(panel()).getByText(DROP_TEXT)).toBeTruthy()
      expect(within(panel()).getByText(PRIVACY)).toBeTruthy()
      expect(within(panel()).queryByText(REVENUE_LINE)).toBeNull()
      for (const name of ITEMS) expect(screen.queryByRole('button', { name })).toBeNull()
    },
  )

  it('AC-9105.7: 안내는 [더 불러오기] 앞(같은 자리)이다', () => {
    draw('no-helper')
    const link = screen.getByRole('link', { name: '비트 PC 연결' })
    expect(link.compareDocumentPosition(moreButton()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('AC-9105.4: 안내 줄(LoadHints) — 지금 보는 기간 loadHint · 오늘 진료 끝 글', () => {
  it("AC-9105.4: 첫 줄은 loadHint(today, range, planLoad(today, range, 'view')) 글, 둘째 줄은 꺼짐 글이다", () => {
    render(<LoadHints today={TODAY} range={RANGE} closeToday={false} />)
    const first = screen.getByText(HINTS[0]!)
    expect(loadHint(TODAY, RANGE, planLoad(TODAY, RANGE, 'view'))).toBe(HINTS[0])
    const second = screen.getByText(CLOSE_OFF)
    expect(first.nextElementSibling).toBe(second)
    expect(screen.queryByText(REVENUE_LINE)).toBeNull()
  })

  it('AC-9105.4: 오늘 진료 끝을 켜면 둘째 줄이 바로 켜짐 글이다', () => {
    const { rerender } = render(<LoadHints today={TODAY} range={RANGE} closeToday={false} />)
    rerender(<LoadHints today={TODAY} range={RANGE} closeToday={true} />)
    expect(screen.getByText(CLOSE_ON)).toBeTruthy()
    expect(screen.queryByText(CLOSE_OFF)).toBeNull()
  })

  it('AC-9105.4: 앞에 모니터 그림(화면 읽기에는 없음)이 있다', () => {
    const { container } = render(<LoadHints today={TODAY} range={RANGE} closeToday={false} />)
    const svg = container.querySelector('svg')
    expect(svg?.getAttribute('aria-hidden')).toBe('true')
    expect(svg!.compareDocumentPosition(screen.getByText(HINTS[0]!)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('AC-9105.8: 읽는 중 줄(WorkingLine) — 지금 글 그대로', () => {
  const PROGRESS = '비트 PC에서 읽는 중이에요 (2/4 · 2022년 12월 – 2024년 11월). 다 끝날 때까지 이 창을 닫지 마세요.'

  it('AC-9105.8: 비트 불러오기 중(진행 글 없음)은 지금 글이다', () => {
    render(<WorkingLine job="bit" progress={null} />)
    expect(screen.getByText('비트 PC에서 읽는 중이에요. 기간이 길면 1분쯤 걸려요.')).toBeTruthy()
  })

  it('AC-9105.8: 나눠 읽는 중(진행 글 있음)은 그 글이다', () => {
    render(<WorkingLine job="bit" progress={PROGRESS} />)
    expect(screen.getByText(PROGRESS)).toBeTruthy()
    expect(screen.queryByText('비트 PC에서 읽는 중이에요. 기간이 길면 1분쯤 걸려요.')).toBeNull()
  })

  it('AC-9105.8: 파일 읽는 중은 진행 글이 있어도 파일 글이다', () => {
    render(<WorkingLine job="file" progress={PROGRESS} />)
    expect(screen.getByText('파일을 이 PC 안에서 읽는 중이에요.')).toBeTruthy()
    expect(screen.queryByText(PROGRESS)).toBeNull()
  })

  it.each([null, 'save'] as const)('AC-9105.8: 일이 %s면 줄이 없다', (job) => {
    const { container } = render(<WorkingLine job={job} progress={PROGRESS} />)
    expect(container.innerHTML).toBe('')
  })

  it('AC-9105.8: 줄 앞에 시계 그림이 있다', () => {
    const { container } = render(<WorkingLine job="bit" progress={null} />)
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  })
})
