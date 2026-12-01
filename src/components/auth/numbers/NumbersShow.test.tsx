// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ds } from '@/components/ui/classes'
import { nestedBoxes } from '@/testing/boxes'
import { NumbersShow } from './NumbersShow'

// 로그인 오른쪽 '숫자로 보는 우리 의원' 슬라이드쇼 (login-numbers REQ-9802~REQ-9805, design.md '상태와 시간'·'움직임'·'색·글자').
// 짜임·글자·값은 승인 시안 docs/mockups/login-numbers/index.html 그대로다.
// jsdom에는 matchMedia가 없다 → 흉내 낸다. 시간은 가짜 시계(requestAnimationFrame·performance·setTimeout)로 민다(design.md '위험')

const NAMES = ['내원 환자', '신환과 재진', '매출', '처방 비중', '붐비는 시간', '재방문']
const REDUCE = '(prefers-reduced-motion: reduce)'
const GRAPH_PARTS = ['ln-line', 'ln-dot', 'ln-tip', 'ln-bar', 'ln-val', 'ln-fill', 'ln-seg', 'ln-cell', 'ln-fade']
const MOTION_VARS = ['--h', '--w', '--p', '--a', '--d']

let lessMotion = false
const asked: string[] = []

beforeEach(() => {
  lessMotion = false
  asked.length = 0
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => {
      asked.push(query)
      return { matches: query === REDUCE && lessMotion, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }
    },
  })
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout', 'Date'] })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  Reflect.deleteProperty(window, 'matchMedia')
  Reflect.deleteProperty(document, 'hidden')
  document.body.innerHTML = ''
})

const tick = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms)
  })

const tokens = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const hasAll = (el: Element, classes: string) => expect(tokens(el)).toEqual(expect.arrayContaining(classes.split(/\s+/).filter(Boolean)))
const isBefore = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

const region = () => screen.getByRole('region', { name: '숫자로 보는 우리 의원' })
const slides = (root: ParentNode = document) => [...root.querySelectorAll<HTMLElement>('section[aria-roledescription="장"]')]
// 지금 장(ln-on)의 차례. 없으면 -1
const current = () => slides().findIndex((s) => s.classList.contains('ln-on'))
const segs = () => NAMES.map((name, i) => screen.getByRole('button', { name: `${i + 1}장: ${name}` }))
const fillOf = (seg: HTMLElement) => seg.firstElementChild!.firstElementChild as HTMLElement
const widthOf = (el: HTMLElement) => Number.parseFloat(el.style.width || '0')
const numbers = (slide: HTMLElement) => [...slide.querySelectorAll<HTMLElement>('[data-to]')].map((el) => el.textContent)
const status = () => screen.getByText((_, el) => el?.tagName === 'SPAN' && /^\d \/ 6$/.test([...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('')))

// 서버 그림(첫 HTML)을 문서에 붙인다
function staticShow() {
  const root = document.createElement('div')
  root.innerHTML = renderToStaticMarkup(<NumbersShow />)
  document.body.appendChild(root)
  return root
}

// 인라인 style의 속성 이름들
const styleProps = (el: Element) =>
  (el.getAttribute('style') ?? '')
    .split(';')
    .map((decl) => decl.split(':')[0]!.trim())
    .filter(Boolean)

describe('AC-9802.1: 상자와 머리 줄', () => {
  it('AC-9802.1: 상자는 surface·1px line·4px이고 role="region"·aria-roledescription="슬라이드쇼"·aria-label="숫자로 보는 우리 의원"이다', () => {
    render(<NumbersShow />)
    const box = region()
    expect(box.getAttribute('aria-roledescription')).toBe('슬라이드쇼')
    hasAll(box, 'rounded-control border border-line bg-surface overflow-clip')
  })

  it('AC-9802.1: 맨 위 줄 — 로고(18px) · "숫자로 보는 우리 의원"(small semibold) 왼쪽, "예시 숫자" 칩(ds.chip.accent) 오른쪽', () => {
    render(<NumbersShow />)
    const box = region()
    const head = box.firstElementChild as HTMLElement
    const logo = head.querySelector('svg[viewBox="0 0 30 30"]') as SVGElement
    expect(logo.getAttribute('width')).toBe('18')
    expect(logo.getAttribute('aria-hidden')).toBe('true')
    const title = within(head).getByText('숫자로 보는 우리 의원')
    hasAll(title, 'text-small font-semibold')
    expect(title.contains(logo)).toBe(true)
    const chip = within(head).getByText('예시 숫자')
    hasAll(chip, ds.chip.accent)
    expect(isBefore(logo, chip)).toBe(true)
    hasAll(head, 'flex h-11 items-center justify-between border-b border-line px-4')
    expect(within(box).getAllByText('예시 숫자')).toHaveLength(1)
  })

  it('AC-9802.1: 상자 안에 상자(네 변 테두리)가 없다', () => {
    const { container } = render(<NumbersShow />)
    expect(nestedBoxes(container)).toEqual([])
  })
})

describe('AC-9802.2: 진행 칸', () => {
  it('AC-9802.2: 머리 아래 진행 칸 단추 6개가 이 이름·차례이고, 지금 장(1장)의 칸만 aria-current="true"다', () => {
    render(<NumbersShow />)
    const all = segs()
    const head = region().firstElementChild as HTMLElement
    for (let i = 1; i < all.length; i++) expect(isBefore(all[i - 1]!, all[i]!)).toBe(true)
    expect(isBefore(head, all[0]!)).toBe(true)
    expect(isBefore(all[5]!, slides()[0]!)).toBe(true)
    expect(all.map((b) => b.getAttribute('aria-current'))).toEqual(['true', null, null, null, null, null])
    for (const b of all) expect(b.getAttribute('type')).toBe('button')
  })

  it('AC-9802.2: 장이 바뀌면 aria-current도 그 칸으로 간다', () => {
    render(<NumbersShow />)
    fireEvent.click(screen.getByRole('button', { name: '다음 장' }))
    expect(segs().map((b) => b.getAttribute('aria-current'))).toEqual([null, 'true', null, null, null, null])
  })
})

describe('AC-9802.3: 아래 줄', () => {
  it('AC-9802.3: 왼쪽은 "1 / 6" + 장 이름, 오른쪽은 [앞 장]·[멈추기]·[다음 장](아이콘, aria-label) 차례다', () => {
    render(<NumbersShow />)
    const line = status()
    expect(line.textContent).toBe('1 / 6내원 환자')
    const name = within(line).getByText('내원 환자')
    hasAll(name, 'ml-1.5 font-semibold text-ink')
    hasAll(line, 'text-caption text-muted')
    const buttons = ['앞 장', '멈추기', '다음 장'].map((label) => screen.getByRole('button', { name: label }))
    for (let i = 1; i < buttons.length; i++) expect(isBefore(buttons[i - 1]!, buttons[i]!)).toBe(true)
    expect(isBefore(line, buttons[0]!)).toBe(true)
    for (const b of buttons) {
      expect(b.getAttribute('aria-label')).not.toBeNull()
      expect(b.textContent).toBe('')
      expect(b.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    }
    expect(isBefore(slides()[5]!, line)).toBe(true)
  })

  it('AC-9802.3: 장이 바뀌면 "2 / 6 신환과 재진"이 된다', () => {
    render(<NumbersShow />)
    fireEvent.click(screen.getByRole('button', { name: '다음 장' }))
    expect(status().textContent).toBe('2 / 6신환과 재진')
  })
})

describe('AC-9803.1: 여섯 장의 글과 숫자(시안 그대로)', () => {
  const textsIn = (slide: HTMLElement, texts: string[]) => {
    for (const text of texts) expect(within(slide).getAllByText(text).length, text).toBeGreaterThan(0)
  }

  it('AC-9803.1: 1장 — 머리 글·제목·1,284 명 ▲ 7.3%·비교 문장, 기준선 1,000·1,150·1,300, 12달(12월~11월), 끝 점 글 "11월 1,284명"', () => {
    const [one] = slides(staticShow())
    textsIn(one!, ['2026년 11월 · 10월과 비교', '내원 환자', '1,284', '명', '▲ 7.3%', '10월 1,197명보다 87명 더 왔어요', '1,000', '1,150', '1,300', '11월 1,284명'])
    for (const month of ['12월', '1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월']) expect(within(one!).getAllByText(month), month).toHaveLength(1)
    hasAll(within(one!).getByText('▲ 7.3%'), ds.chip.positive)
    expect(one!.querySelectorAll('svg.ln-line path')).toHaveLength(2)
  })

  it('AC-9803.1: 1장 글자 — 작은 머리 caption muted, 제목 body semibold ink-2, 큰 숫자 display-m, 단위 lead semibold ink-2(시안 15px → 16px), 아래 글 small muted, 그래프 글 caption(시안 11px → 12px)', () => {
    const [one] = slides(staticShow())
    hasAll(within(one!).getByText('2026년 11월 · 10월과 비교'), 'text-caption text-muted')
    hasAll(within(one!).getByText('내원 환자'), 'text-body font-semibold text-ink-2')
    hasAll(within(one!).getByText('1,284'), 'text-display-m font-semibold')
    hasAll(within(one!).getByText('명'), 'text-lead font-semibold text-ink-2')
    hasAll(within(one!).getByText('10월 1,197명보다 87명 더 왔어요'), 'text-small text-muted')
    hasAll(within(one!).getByText('1,000'), 'text-caption text-muted')
    hasAll(within(one!).getByText('12월'), 'text-caption')
    hasAll(within(one!).getByText('11월'), 'font-semibold text-accent')
  })

  it('AC-9803.1: 2장 — 신환 96 명 ▼ 4.0% · 재진 1,188 명 ▲ 8.3%, 범례 신환·재진, 6달(6월~11월) 막대와 위 합계', () => {
    const two = slides(staticShow())[1]!
    textsIn(two, ['2026년 11월 · 10월과 비교', '신환과 재진', '96', '1,188', '▼ 4.0%', '▲ 8.3%'])
    expect(within(two).getAllByText('신환')).toHaveLength(2) // 숫자 이름 + 범례
    expect(within(two).getAllByText('재진')).toHaveLength(2)
    expect(within(two).getAllByText('명')).toHaveLength(2)
    hasAll(within(two).getByText('▼ 4.0%'), ds.chip.negative)
    hasAll(within(two).getByText('▲ 8.3%'), ds.chip.positive)
    for (const month of ['6월', '7월', '8월', '9월', '10월', '11월']) expect(within(two).getAllByText(month), month).toHaveLength(1)
    expect([...two.querySelectorAll('.ln-val')].map((el) => el.textContent)).toEqual(['1,102', '1,165', '1,140', '1,188', '1,197', '1,284'])
    expect(two.querySelectorAll('.ln-bar')).toHaveLength(6)
  })

  it('AC-9803.1: 3장 — 8,420 만 원 ▲ 5.1%·비교 문장, 6달 막대와 위 값, 비율 띠 급여 5,940만 원 · 비급여 2,480만 원', () => {
    const three = slides(staticShow())[2]!
    textsIn(three, ['2026년 11월 · 10월과 비교', '매출', '만 원', '▲ 5.1%', '10월 8,011만 원보다 409만 원 늘었어요', '급여', '5,940만 원', '비급여', '2,480만 원'])
    expect([...three.querySelectorAll('.ln-val')].map((el) => el.textContent)).toEqual(['7,650', '7,980', '7,720', '8,150', '8,011', '8,420'])
    expect(numbers(three)).toEqual(['8,420'])
    expect(three.querySelectorAll('.ln-fill')).toHaveLength(2)
  })

  it('AC-9803.1: 4장 — 41 % 물리치료 칩·비교 문장, 도넛 가운데 3,912 처방 건수, 범례 다섯 줄', () => {
    const four = slides(staticShow())[3]!
    textsIn(four, ['2026년 11월 · 처방 3,912건', '처방 비중', '41', '%', '물리치료가 가장 많고, 주사는 10월보다 3%p 늘었어요', '3,912', '처방 건수'])
    const chip = within(four).getAllByText('물리치료').find((el) => tokens(el).includes('rounded-control'))!
    hasAll(chip, ds.chip.accent)
    const rows = [...four.querySelectorAll('.ln-fade')].map((row) => [...row.children].map((c) => c.textContent))
    expect(rows).toEqual([
      ['', '물리치료', '41%', '1,604건'],
      ['', '주사', '24%', '939건'],
      ['', '체외충격파', '15%', '587건'],
      ['', '도수치료', '12%', '469건'],
      ['', '기타', '8%', '313건'],
    ])
    expect(four.querySelectorAll('circle.ln-seg')).toHaveLength(5)
  })

  it('AC-9803.1: 5장 — "월요일 오전 10시"·"한 시간에 평균 14명이 와요", 월~토 × 9시~17시 칸, 토 13시부터 휴진 빗금, 월 10시 칸 테두리, 적음~많음 띠', () => {
    const five = slides(staticShow())[4]!
    textsIn(five, ['2026년 11월 · 요일·시간별 평균', '붐비는 시간', '월요일 오전 10시', '한 시간에 평균 14명이 와요', '적음', '많음'])
    for (const hour of [9, 10, 11, 12, 13, 14, 15, 16, 17]) expect(within(five).getAllByText(`${hour}시`), `${hour}시`).toHaveLength(1)
    for (const day of ['월', '화', '수', '목', '금', '토']) expect(within(five).getAllByText(day), day).toHaveLength(1)
    const cells = [...five.querySelectorAll<HTMLElement>('.ln-cell')]
    expect(cells).toHaveLength(54)
    // 휴진 칸은 토(여섯째 줄) 13~17시(다섯째~아홉째)이고 빗금 svg가 있다
    const closed = cells.map((c, k) => (c.getAttribute('title') === '휴진' ? k : -1)).filter((k) => k >= 0)
    expect(closed).toEqual([49, 50, 51, 52, 53])
    for (const k of closed) expect(cells[k]!.querySelector('svg path')).not.toBeNull()
    // 가장 붐비는 칸(월 10시 = 첫 줄 둘째)만 테두리
    const marked = cells.map((c, k) => (tokens(c).includes('outline-ink') ? k : -1)).filter((k) => k >= 0)
    expect(marked).toEqual([1])
  })

  it('AC-9803.1: 6장 — 68 % ▲ 2.1%p·"도수치료 환자가 가장 많이 다시 와요", 가로 막대 넷과 점선 "의원 평균 68%"', () => {
    const six = slides(staticShow())[5]!
    textsIn(six, ['2026년 11월 · 10월과 비교', '한 달 안에 다시 온 환자', '68', '%', '▲ 2.1%p', '도수치료 환자가 가장 많이 다시 와요', '의원 평균 68%'])
    for (const [name, rate] of [['도수치료', '81%'], ['물리치료', '72%'], ['주사', '64%'], ['체외충격파', '58%']]) {
      expect(within(six).getByText(name!)).toBeTruthy()
      expect(within(six).getByText(rate!)).toBeTruthy()
    }
    hasAll(within(six).getByText('▲ 2.1%p'), ds.chip.positive)
    expect(six.querySelectorAll('.ln-fill')).toHaveLength(4)
  })
})

describe('AC-9803.3: 장·그림의 화면 읽기', () => {
  it('AC-9803.3: 장마다 aria-roledescription="장"·aria-label="{n} / 6 {이름}"이다', () => {
    render(<NumbersShow />)
    expect(slides().map((s) => s.getAttribute('aria-label'))).toEqual(NAMES.map((name, i) => `${i + 1} / 6 ${name}`))
    for (const s of slides()) expect(s.tagName).toBe('SECTION')
  })

  it('AC-9803.3: 그림(svg)은 모두 aria-hidden이다', () => {
    render(<NumbersShow />)
    const svgs = [...region().querySelectorAll('svg')]
    expect(svgs.length).toBeGreaterThan(10)
    for (const svg of svgs) expect(svg.getAttribute('aria-hidden')).toBe('true')
  })

  it('AC-9803.3: 지금 장이 아닌 장은 inert이고, 장이 바뀌면 따라 바뀐다', () => {
    render(<NumbersShow />)
    expect(slides().map((s) => s.hasAttribute('inert'))).toEqual([false, true, true, true, true, true])
    fireEvent.click(screen.getByRole('button', { name: '4장: 처방 비중' }))
    expect(slides().map((s) => s.hasAttribute('inert'))).toEqual([true, true, true, false, true, true])
  })

  it('AC-9803.3·AC-9805.2: 서버 그림(첫 HTML)은 1장이 ln-on ln-go인 끝 모습이고(숫자도 끝 값), 나머지 장은 inert다', () => {
    const root = staticShow()
    const all = slides(root)
    expect(all.map((s) => [tokens(s).includes('ln-on'), tokens(s).includes('ln-go'), s.hasAttribute('inert')])).toEqual([
      [true, true, false],
      [false, false, true],
      [false, false, true],
      [false, false, true],
      [false, false, true],
      [false, false, true],
    ])
    for (const s of all) expect(tokens(s)).toContain('ln-slide')
    expect(numbers(all[0]!)).toEqual(['1,284'])
    expect(root.querySelector('[aria-current="true"]')?.getAttribute('aria-label')).toBe('1장: 내원 환자')
  })
})

describe('AC-9804.1: 저절로 넘어가기', () => {
  it('AC-9804.1: 화면이 뜨면 1장이고 6.5초 뒤 2장이다', () => {
    render(<NumbersShow />)
    expect(asked).toContain(REDUCE)
    expect(current()).toBe(0)
    tick(6400)
    expect(current()).toBe(0)
    tick(200)
    expect(current()).toBe(1)
  })

  it('AC-9804.1: 6.5초마다 다음 장으로 가고 6장 다음은 1장이다', () => {
    render(<NumbersShow />)
    tick(6600)
    const seen = [current()]
    for (let i = 0; i < 5; i++) {
      tick(6550)
      seen.push(current())
    }
    expect(seen).toEqual([1, 2, 3, 4, 5, 0])
  })

  it('AC-9804.1: 지금 장 진행 칸은 시간만큼 차고, 지난 장 칸은 다 찬 모양이다', () => {
    render(<NumbersShow />)
    tick(3250)
    const half = widthOf(fillOf(segs()[0]!))
    expect(half).toBeGreaterThan(45)
    expect(half).toBeLessThan(55)
    hasAll(fillOf(segs()[0]!), 'bg-accent')
    tick(3400)
    expect(current()).toBe(1)
    const done = fillOf(segs()[0]!)
    hasAll(done, 'w-full bg-chart-3')
    expect(done.style.width).toBe('')
    tick(1625)
    const quarter = widthOf(fillOf(segs()[1]!))
    expect(quarter).toBeGreaterThan(20)
    expect(quarter).toBeLessThan(30)
    for (const later of segs().slice(2)) {
      hasAll(fillOf(later), 'w-0')
      expect(fillOf(later).style.width).toBe('')
    }
  })
})

describe('AC-9804.2: 단추로 넘기기', () => {
  it('AC-9804.2: [다음 장]은 다음 장으로 가고 6.5초를 처음부터 다시 센다', () => {
    render(<NumbersShow />)
    tick(5000)
    fireEvent.click(screen.getByRole('button', { name: '다음 장' }))
    expect(current()).toBe(1)
    tick(5000)
    expect(current()).toBe(1)
    tick(1600)
    expect(current()).toBe(2)
  })

  it('AC-9804.2: 1장에서 [앞 장]은 6장이고, 다시 누르면 5장이다', () => {
    render(<NumbersShow />)
    fireEvent.click(screen.getByRole('button', { name: '앞 장' }))
    expect(current()).toBe(5)
    expect(status().textContent).toBe('6 / 6재방문')
    fireEvent.click(screen.getByRole('button', { name: '앞 장' }))
    expect(current()).toBe(4)
  })

  it('AC-9804.2: 6장에서 [다음 장]은 1장이다', () => {
    render(<NumbersShow />)
    fireEvent.click(screen.getByRole('button', { name: '6장: 재방문' }))
    fireEvent.click(screen.getByRole('button', { name: '다음 장' }))
    expect(current()).toBe(0)
  })

  it('AC-9804.2: 진행 칸을 누르면 그 장으로 가고 6.5초를 처음부터 다시 센다', () => {
    render(<NumbersShow />)
    tick(4000)
    fireEvent.click(screen.getByRole('button', { name: '4장: 처방 비중' }))
    expect(current()).toBe(3)
    expect(status().textContent).toBe('4 / 6처방 비중')
    tick(6000)
    expect(current()).toBe(3)
    tick(600)
    expect(current()).toBe(4)
  })
})

describe('AC-9804.3: 멈추기', () => {
  it('AC-9804.3: [멈추기]를 누르면 넘어가지 않고 이름이 "다시 재생"이 되며, 다시 누르면 "멈추기"로 돌아와 남은 시간부터 이어서 넘어간다', () => {
    render(<NumbersShow />)
    tick(3000)
    fireEvent.click(screen.getByRole('button', { name: '멈추기' }))
    expect(screen.getByRole('button', { name: '다시 재생' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '멈추기' })).toBeNull()
    const stopped = widthOf(fillOf(segs()[0]!))
    tick(20000)
    expect(current()).toBe(0)
    expect(widthOf(fillOf(segs()[0]!))).toBe(stopped)
    fireEvent.click(screen.getByRole('button', { name: '다시 재생' }))
    expect(screen.getByRole('button', { name: '멈추기' })).toBeTruthy()
    tick(3400)
    expect(current()).toBe(0)
    tick(300)
    expect(current()).toBe(1)
  })

  it('AC-9804.3: 멈춘 동안에도 [다음 장]·진행 칸으로 넘길 수 있고, 멈춤은 그대로다', () => {
    render(<NumbersShow />)
    fireEvent.click(screen.getByRole('button', { name: '멈추기' }))
    fireEvent.click(screen.getByRole('button', { name: '다음 장' }))
    expect(current()).toBe(1)
    tick(20000)
    expect(current()).toBe(1)
    expect(screen.getByRole('button', { name: '다시 재생' })).toBeTruthy()
  })
})

describe('AC-9804.4: 마우스·키보드 초점·가려진 탭이면 멈춤', () => {
  it('AC-9804.4: 마우스가 상자 위에 있으면 넘어가지 않고, 벗어나면 남은 시간부터 이어 간다', () => {
    render(<NumbersShow />)
    tick(3000)
    fireEvent.mouseEnter(region())
    tick(20000)
    expect(current()).toBe(0)
    fireEvent.mouseLeave(region())
    tick(3400)
    expect(current()).toBe(0)
    tick(300)
    expect(current()).toBe(1)
  })

  it('AC-9804.4: 손가락으로 톡 친 뒤 따라오는 mouseenter로는 멈추지 않는다(마우스만 멈춤)', () => {
    render(<NumbersShow />)
    tick(3000)
    fireEvent.pointerDown(region(), { pointerType: 'touch' })
    fireEvent.mouseEnter(region())
    tick(3700)
    expect(current()).toBe(1)
    fireEvent.pointerDown(region(), { pointerType: 'mouse' })
    fireEvent.mouseEnter(region())
    tick(20000)
    expect(current()).toBe(1)
  })

  // 키보드(Tab)로 옮긴 초점 — jsdom도 Tab 키 다음의 초점만 :focus-visible로 본다
  const tabTo = (el: HTMLElement) =>
    act(() => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab' })
      el.focus()
      fireEvent.keyUp(el, { key: 'Tab' })
    })

  it('AC-9804.4: 상자 안에 키보드 초점이 있으면 넘어가지 않고(안에서 옮겨도), 나가면 남은 시간부터 이어 간다', () => {
    render(<NumbersShow />)
    tick(3000)
    tabTo(screen.getByRole('button', { name: '앞 장' }))
    tick(10000)
    tabTo(screen.getByRole('button', { name: '1장: 내원 환자' }))
    tick(10000)
    expect(current()).toBe(0)
    act(() => screen.getByRole('button', { name: '1장: 내원 환자' }).blur())
    tick(3400)
    expect(current()).toBe(0)
    tick(300)
    expect(current()).toBe(1)
  })

  it('AC-9804.4: 마우스로 누른 단추에 남은 초점은 멈추지 않는다(마우스가 상자를 벗어나면 이어 간다)', () => {
    render(<NumbersShow />)
    tabTo(screen.getByRole('button', { name: '앞 장' }))
    const next = screen.getByRole('button', { name: '다음 장' })
    fireEvent.mouseEnter(region())
    act(() => {
      fireEvent.pointerDown(next)
      next.focus()
    })
    fireEvent.click(next)
    expect(current()).toBe(1)
    fireEvent.mouseLeave(region())
    expect(document.activeElement).toBe(next)
    tick(6600)
    expect(current()).toBe(2)
  })

  it('AC-9804.4: 브라우저 탭이 가려지면 넘어가지 않고, 다시 보이면 남은 시간부터 이어 간다', () => {
    render(<NumbersShow />)
    tick(3000)
    let hidden = true
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    tick(20000)
    expect(current()).toBe(0)
    hidden = false
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    tick(3400)
    expect(current()).toBe(0)
    tick(300)
    expect(current()).toBe(1)
  })
})

describe('AC-9804.5: 모션 줄이기 기기', () => {
  it('AC-9804.5: 저절로 넘어가지 않고 [멈추기]가 없으며, 숫자는 처음부터 끝 값이다', () => {
    lessMotion = true
    render(<NumbersShow />)
    expect(screen.queryByRole('button', { name: '멈추기' })).toBeNull()
    expect(screen.queryByRole('button', { name: '다시 재생' })).toBeNull()
    expect(numbers(slides()[0]!)).toEqual(['1,284'])
    tick(40000)
    expect(current()).toBe(0)
    expect(numbers(slides()[0]!)).toEqual(['1,284'])
    expect(widthOf(fillOf(segs()[0]!))).toBe(0)
  })

  it('AC-9804.5: [앞 장]·[다음 장]·진행 칸으로만 넘기고, 넘긴 장은 곧바로 끝 모습(ln-go·끝 숫자)이다', () => {
    lessMotion = true
    render(<NumbersShow />)
    fireEvent.click(screen.getByRole('button', { name: '다음 장' }))
    expect(current()).toBe(1)
    expect(tokens(slides()[1]!)).toEqual(expect.arrayContaining(['ln-on', 'ln-go']))
    expect(numbers(slides()[1]!)).toEqual(['96', '1,188'])
    fireEvent.click(screen.getByRole('button', { name: '4장: 처방 비중' }))
    expect(numbers(slides()[3]!)).toEqual(['41', '3,912'])
    fireEvent.click(screen.getByRole('button', { name: '앞 장' }))
    expect(current()).toBe(2)
    expect(numbers(slides()[2]!)).toEqual(['8,420'])
    tick(40000)
    expect(current()).toBe(2)
  })
})

describe('AC-9805.1: 숫자 올리기', () => {
  it('AC-9805.1: 화면이 뜨면 1장 큰 숫자가 0에서 1.1초 동안 올라가 끝에서 정확히 1,284다', () => {
    render(<NumbersShow />)
    expect(numbers(slides()[0]!)).toEqual(['0'])
    tick(550)
    const mid = Number(numbers(slides()[0]!)[0]!.replace(/,/g, ''))
    expect(mid).toBeGreaterThan(0)
    expect(mid).toBeLessThan(1284)
    tick(600)
    expect(numbers(slides()[0]!)).toEqual(['1,284'])
    tick(3000)
    expect(numbers(slides()[0]!)).toEqual(['1,284'])
  })

  it('AC-9805.1: 장이 바뀌면 그 장의 큰 숫자와 4장 도넛 가운데 숫자도 0부터 올라 끝 값에서 멈춘다', () => {
    render(<NumbersShow />)
    fireEvent.click(screen.getByRole('button', { name: '2장: 신환과 재진' }))
    expect(numbers(slides()[1]!)).toEqual(['0', '0'])
    tick(1200)
    expect(numbers(slides()[1]!)).toEqual(['96', '1,188'])
    fireEvent.click(screen.getByRole('button', { name: '4장: 처방 비중' }))
    expect(numbers(slides()[3]!)).toEqual(['0', '0'])
    tick(400)
    const [share, total] = numbers(slides()[3]!).map((t) => Number(t!.replace(/,/g, '')))
    expect(share).toBeGreaterThan(0)
    expect(total).toBeGreaterThan(0)
    expect(total).toBeLessThan(3912)
    tick(800)
    expect(numbers(slides()[3]!)).toEqual(['41', '3,912'])
  })

  it('AC-9805.1: 올라가는 도중에 장을 떠나면 떠난 장의 숫자는 끝 값으로 둔다', () => {
    render(<NumbersShow />)
    tick(300)
    fireEvent.click(screen.getByRole('button', { name: '다음 장' }))
    expect(numbers(slides()[0]!)).toEqual(['1,284'])
  })
})

describe('AC-9805.2: 움직임은 이름(ln-*)과 값만, CSS가 한다', () => {
  it('AC-9805.2: 화면이 뜨면 1장을 다시 들이고(ln-on) 한 프레임 뒤 ln-go가 붙는다', () => {
    render(<NumbersShow />)
    expect(tokens(slides()[0]!)).toContain('ln-on')
    expect(tokens(slides()[0]!)).not.toContain('ln-go')
    tick(20)
    expect(tokens(slides()[0]!)).toContain('ln-go')
  })

  it('AC-9805.2: 장이 바뀌면 새 장은 ln-on 다음 한 프레임 뒤 ln-go, 앞 장은 ln-out(0.65초 뒤 뗌)이다', () => {
    render(<NumbersShow />)
    tick(20)
    fireEvent.click(screen.getByRole('button', { name: '다음 장' }))
    const [one, two] = slides()
    expect(tokens(two!)).toContain('ln-on')
    expect(tokens(two!)).not.toContain('ln-go')
    expect(tokens(one!)).toEqual(expect.arrayContaining(['ln-slide', 'ln-out']))
    expect(tokens(one!)).not.toContain('ln-on')
    expect(tokens(one!)).not.toContain('ln-go')
    tick(20)
    expect(tokens(two!)).toContain('ln-go')
    tick(700)
    expect(tokens(one!)).not.toContain('ln-out')
    expect(tokens(two!)).toEqual(expect.arrayContaining(['ln-on', 'ln-go']))
  })

  it('AC-9805.2: 그래프 부품의 인라인 style은 값(--h·--w·--p·--a·--d)뿐이고, 부품마다 제 값을 가진다', () => {
    const root = staticShow()
    const parts = [...root.querySelectorAll(GRAPH_PARTS.map((name) => `.${name}`).join(', '))]
    expect(parts.length).toBeGreaterThan(80)
    for (const part of parts) for (const prop of styleProps(part)) expect(MOTION_VARS, `${tokens(part).join(' ')} ${prop}`).toContain(prop)
    const want: Record<string, string[]> = {
      'ln-bar': ['--h', '--d'],
      'ln-val': ['--d'],
      'ln-fill': ['--w', '--d'],
      'ln-seg': ['--p', '--d'],
      'ln-cell': ['--a', '--d'],
      'ln-fade': ['--d'],
    }
    const count: Record<string, number> = { 'ln-bar': 12, 'ln-val': 12, 'ln-fill': 6, 'ln-seg': 5, 'ln-cell': 54, 'ln-fade': 6, 'ln-line': 1, 'ln-dot': 1, 'ln-tip': 1 }
    for (const [name, n] of Object.entries(count)) expect(root.querySelectorAll(`.${name}`).length, name).toBe(n)
    for (const [name, vars] of Object.entries(want)) {
      for (const part of root.querySelectorAll(`.${name}`)) expect(styleProps(part).sort(), name).toEqual([...vars].sort())
    }
  })

  it('AC-9805.2: 상자 안 어느 요소의 인라인 style에도 움직임 속성(transition·animation·opacity·transform·translate·scale·clip-path)이 없다', () => {
    const root = staticShow()
    const motion = /^(?:transition|animation|opacity|transform|translate|scale|rotate|clip-path)/
    for (const el of root.querySelectorAll('[style]')) expect(styleProps(el).filter((p) => motion.test(p)), el.outerHTML.slice(0, 80)).toEqual([])
  })
})
