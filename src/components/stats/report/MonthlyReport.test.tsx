// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nestedBoxes } from '@/testing/boxes'
import { MonthlyReport } from './MonthlyReport'
import type { MonthlyReportData, ReportBar } from './reportData'

// 월간 보고서 종이 (stats-insights REQ-6108 AC-6108.1·AC-6108.2, 시안 docs/mockups/stats-insights ⑧). 숫자·이름은 시험 안에서 지은 가짜다

const MONTHS = ['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']
const BARS: ReportBar[] = MONTHS.map((month, i) => ({
  month,
  label: `${Number(month.slice(5))}월`,
  value: i === 1 ? null : 1000 + i * 100,
  picked: month === '2026-10',
}))

const DATA: MonthlyReportData = {
  title: '2026년 10월 통계 보고',
  sub: '튼튼의원 · 11월 13일 뽑음',
  blocks: [
    {
      key: 'summary',
      title: '한 달 요약',
      cells: [
        { name: '내원', value: '1,500' },
        { name: '신환', value: '100' },
      ],
    },
    { key: 'goal', title: '목표', items: ['내원 1,500명 / 목표 2,000명 · 75%'] },
    {
      key: 'changes',
      title: '달라진 것',
      changes: [
        { dir: 'up', text: '내원 · 9월보다 20% 많아요 (1,250명 → 1,500명)' },
        { dir: 'down', text: '도수 · 9월보다 10% 적어요 (40건 → 36건)' },
      ],
    },
    { key: 'trend', title: '내원 흐름 (최근 12달)', bars: BARS },
    { key: 'treatments', title: '치료별', items: ['도수 36건', '충격파 18건'] },
  ],
}

const draw = (data: MonthlyReportData = DATA) => render(<MonthlyReport data={data} />)
const paper = () => screen.getByRole('article', { name: DATA.title })
const block = (title: string) => screen.getByRole('heading', { level: 5, name: title }).closest('section')!

afterEach(cleanup)

describe('AC-6108.2: 보고서 종이', () => {
  it('AC-6108.2: 같은 글자 줄이 둘이어도(이름·숫자가 같은 시행자) 둘 다 그리고 React 열쇠가 겹치지 않는다', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const same = '김선생 3건 · 안 옴 33.3%'
      draw({ ...DATA, blocks: [{ key: 'staff', title: '시행자별', items: [same, same, '박선생 1건 · 안 옴 0.0%'] }] })
      expect([...block('시행자별').querySelectorAll('li')].map((li) => li.textContent)).toEqual([same, same, '박선생 1건 · 안 옴 0.0%'])
      expect(errors.mock.calls.flat().some((arg) => String(arg).includes('same key'))).toBe(false)
    } finally {
      errors.mockRestore()
    }
  })

  it('AC-6108.2: 종이 하나(인쇄 표시)에 제목 h4 · 병원 이름과 뽑은 날 줄 · 칸 제목 h5가 받은 차례대로다', () => {
    draw()
    expect(paper().hasAttribute('data-print-report')).toBe(true)
    expect(within(paper()).getByRole('heading', { level: 4 }).textContent).toContain('2026년 10월 통계 보고')
    expect(within(paper()).getByText('튼튼의원 · 11월 13일 뽑음')).toBeTruthy()
    expect(within(paper()).getAllByRole('heading', { level: 5 }).map((h) => h.textContent)).toEqual(['한 달 요약', '목표', '달라진 것', '내원 흐름 (최근 12달)', '치료별'])
  })

  it('AC-6108.2: 칸(값 · 이름)과 줄 목록이 받은 글자 그대로다', () => {
    draw()
    const summary = block('한 달 요약')
    expect(within(summary).getByText('1,500')).toBeTruthy()
    expect(within(summary).getByText('내원')).toBeTruthy()
    expect(within(block('치료별')).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['도수 36건', '충격파 18건'])
    expect(within(block('목표')).getByText('내원 1,500명 / 목표 2,000명 · 75%')).toBeTruthy()
  })

  it('AC-6108.2: 달라진 것은 ▲(positive)·▼(negative) 표시 + 문장이고 표시는 화면 읽기에서 뺀다(문장이 뜻을 말한다)', () => {
    draw()
    const items = within(block('달라진 것')).getAllByRole('listitem')
    expect(items.map((li) => li.textContent)).toEqual(['▲내원 · 9월보다 20% 많아요 (1,250명 → 1,500명)', '▼도수 · 9월보다 10% 적어요 (40건 → 36건)'])
    const marks = items.map((li) => li.querySelector('[aria-hidden="true"]')!)
    expect(marks.map((mark) => mark.className)).toEqual([expect.stringContaining('text-positive'), expect.stringContaining('text-negative')])
  })

  it("AC-6108.2: 견줄 수 있는데 달라진 것이 없으면 '지난달과 비슷해요' 한 줄이다", () => {
    draw({ ...DATA, blocks: [{ key: 'changes', title: '달라진 것', changes: [] }] })
    expect(within(block('달라진 것')).getByText('지난달과 비슷해요')).toBeTruthy()
    expect(within(block('달라진 것')).queryAllByRole('listitem')).toHaveLength(0)
  })

  it('AC-6108.2: 내원 흐름은 달마다 한 줄(달 · 숫자, 줄 없는 달은 –)이고 고른 달 막대만 accent다', () => {
    draw()
    const items = within(block('내원 흐름 (최근 12달)')).getAllByRole('listitem')
    expect(items).toHaveLength(12)
    expect(items[1].textContent).toContain('–')
    expect(items[10].textContent).toContain('2,000')
    expect(items[10].textContent).toContain('10월')
    const bars = items.map((li) => li.querySelector('[data-bar]')!)
    expect(bars.filter((bar) => bar.className.includes('bg-accent'))).toEqual([bars[10]])
    expect(bars[0]!.className).toContain('bg-st-line-2')
  })

  it('AC-6108.2: 종이 안에 상자(네 변 테두리) 안 상자가 없다', () => {
    draw()
    expect(nestedBoxes(paper())).toEqual([])
  })
})

// 의사랑 의원 칸 셋(uisarang-upload AC-8817.2~AC-8817.4, 시안 ?s=monthly): 새 모양 없이 지금 줄 목록(items) 그림 그대로다
describe('AC-8817.2·AC-8817.3·AC-8817.4: 의사랑 칸 셋', () => {
  const UIS_DATA: MonthlyReportData = {
    ...DATA,
    blocks: [
      DATA.blocks[0]!,
      { key: 'uisRx', title: '묶음별 처방량', items: ['도수 처방량 186 · 총액 13,020,000원', '주사 처방량 233.5 · 총액 2,101,500원'] },
      { key: 'ages', title: '나이대 (내원)', items: ['40대 436건 · 16.4%', '아래쪽 표가 없는 진료한 날 1일은 빼고 셌어요.'] },
      { key: 'uisCannot', title: '의사랑 엑셀로는 셀 수 없어요', items: ['몇 번까지 받나 · 환자마다 다시 온 날을 알 수 없어요.', '신환 1명당 매출 · 환자마다 낸 돈을 알 수 없어요.'] },
    ],
  }
  const itemsOf = (title: string) => within(block(title)).getAllByRole('listitem').map((li) => li.textContent)

  it('AC-8817.2·AC-8817.3·AC-8817.4: 칸 제목 h5가 받은 차례이고 줄은 받은 글자 그대로 목록이다(치료별 칸과 같은 모양)', () => {
    draw(UIS_DATA)
    expect(within(paper()).getAllByRole('heading', { level: 5 }).map((h) => h.textContent)).toEqual(['한 달 요약', '묶음별 처방량', '나이대 (내원)', '의사랑 엑셀로는 셀 수 없어요'])
    expect(itemsOf('묶음별 처방량')).toEqual(['도수 처방량 186 · 총액 13,020,000원', '주사 처방량 233.5 · 총액 2,101,500원'])
    expect(itemsOf('나이대 (내원)')).toEqual(['40대 436건 · 16.4%', '아래쪽 표가 없는 진료한 날 1일은 빼고 셌어요.'])
    expect(itemsOf('의사랑 엑셀로는 셀 수 없어요')).toEqual(['몇 번까지 받나 · 환자마다 다시 온 날을 알 수 없어요.', '신환 1명당 매출 · 환자마다 낸 돈을 알 수 없어요.'])
  })

  it('AC-8817.2: 새 칸 셋의 목록 모양은 치료별 칸 목록과 같다(새 모양 없음)', () => {
    draw({ ...UIS_DATA, blocks: [...UIS_DATA.blocks, DATA.blocks[4]!] })
    const shape = block('치료별').querySelector('ul')!.className
    for (const title of ['묶음별 처방량', '나이대 (내원)', '의사랑 엑셀로는 셀 수 없어요']) expect(block(title).querySelector('ul')!.className).toBe(shape)
  })

  it('AC-8817.2: 의사랑 칸도 종이 안(인쇄 표시)이고 상자 안 상자·폰 폭 클래스가 없다', () => {
    draw(UIS_DATA)
    expect(paper().contains(block('묶음별 처방량'))).toBe(true)
    expect(nestedBoxes(paper())).toEqual([])
    expect(paper().outerHTML).not.toMatch(/max-md:|max-sm:/)
  })
})

describe('AC-6108.1: 인쇄', () => {
  const printCss = () => document.querySelector('style')?.textContent ?? ''

  it('AC-6108.1: 인쇄 규칙은 A4 세로 쪽이고 인쇄 때만이다', () => {
    draw()
    expect(printCss()).toMatch(/^@media print \{/)
    expect(printCss()).toMatch(/@page \{ size: A4 portrait; margin: 12mm; \}/)
  })

  it('AC-6108.1: 인쇄 때는 보고서 종이와 그 안, 종이를 품은 바깥 틀 밖을 모두 가리고(다른 칸·단추·앱 틀), 바깥 틀의 여백·테두리·바탕을 없앤다', () => {
    draw()
    const css = printCss()
    expect(css).toContain(':has([data-print-report]) *:not([data-print-report], [data-print-report] *, :has([data-print-report])) { display: none !important; }')
    expect(css).toMatch(/:has\(\[data-print-report\]\) :has\(\[data-print-report\]\) \{[^}]*margin: 0;[^}]*padding: 0;[^}]*border: 0;[^}]*box-shadow: none;[^}]*background: none;/)
  })

  it('AC-6108.1: 인쇄 규칙 글자에는 HTML로 바뀌는 글자(<·>·&)가 없다(서버 그림에서도 그대로 읽힌다)', () => {
    draw()
    expect(printCss()).not.toMatch(/[<>&]/)
  })
})

describe('AC-8404.2: 주차별 주사치료 현황 인쇄 때 비키기', () => {
  const printCss = () => document.querySelector('style')?.textContent ?? ''
  const SKIP = 'html:not([data-print-mode="inj-week"]) body:not(.board-print)'
  // '@media print { … }' 안의 규칙마다 '{' 앞 선택자
  const selectors = (css: string) =>
    css
      .replace(/^@media print \{/, '')
      .replace(/\}\s*$/, '')
      .split('}')
      .map((rule) => rule.split('{')[0].trim())
      .filter(Boolean)

  afterEach(() => {
    delete document.documentElement.dataset.printMode
  })

  it('AC-8404.2: 감추기 · 바깥 틀 · 종이 규칙 셋 앞에 주사치료 현황 인쇄 표시가 없을 때만이라는 선택자가 붙는다', () => {
    draw()
    const css = printCss()
    expect(css).toContain(`${SKIP}:has([data-print-report]) *:not([data-print-report], [data-print-report] *, :has([data-print-report])) { display: none !important; }`)
    expect(css).toContain(`${SKIP}:has([data-print-report]) :has([data-print-report]) {`)
    expect(css).toContain(`${SKIP} [data-print-report] {`)
    expect(selectors(css).filter((s) => s !== '@page')).toEqual([
      `${SKIP}:has([data-print-report]) *:not([data-print-report], [data-print-report] *, :has([data-print-report]))`,
      `${SKIP}:has([data-print-report]) :has([data-print-report])`,
      `${SKIP} [data-print-report]`,
    ])
  })

  it('AC-8404.2: 기본 쪽 @page A4 세로 규칙은 선택자 없이 그대로 남는다(새 종이는 이름 있는 쪽이 덮음)', () => {
    draw()
    const css = printCss()
    expect(css).toMatch(/^@media print \{/)
    expect(css).toContain('@page { size: A4 portrait; margin: 12mm; }')
    expect(selectors(css)).toContain('@page')
    expect(css).not.toContain(`${SKIP} @page`)
  })

  it('AC-8404.2: 표시가 없으면 종이 규칙이 월간 보고서 종이에 걸리고, 표시가 있으면 걸리지 않는다', () => {
    draw()
    // 인쇄 규칙 글자 안 마지막 규칙(종이 규칙)의 선택자를 그대로 화면에 대 본다
    const paperRule = selectors(printCss()).at(-1)!
    expect(paperRule.endsWith('[data-print-report]')).toBe(true)
    expect([...document.querySelectorAll(paperRule)]).toEqual([paper()])
    document.documentElement.dataset.printMode = 'inj-week'
    expect(document.querySelectorAll(paperRule)).toHaveLength(0)
  })
})

describe('AC-10023.2: 통계 보고 탭 PDF(body.board-print)와 겹치지 않기', () => {
  const printCss = () => document.querySelector('style')?.textContent ?? ''
  const selectors = (css: string) =>
    css
      .replace(/^@media print \{/, '')
      .replace(/\}\s*$/, '')
      .split('}')
      .map((rule) => rule.split('{')[0].trim())
      .filter((s) => s !== '' && s !== '@page')

  afterEach(() => {
    document.body.classList.remove('board-print')
  })

  it('AC-10023.2: 감추기 · 바깥 틀 · 종이 규칙 셋은 모두 body:not(.board-print)일 때만 걸린다', () => {
    draw()
    const rules = selectors(printCss())
    expect(rules).toHaveLength(3)
    for (const rule of rules) expect(rule).toContain('body:not(.board-print)')
  })

  it('AC-10023.2: body에 board-print가 붙으면(보고 탭 [PDF로 받기] 인쇄 중) 월간 보고서 종이 규칙이 그 종이에 걸리지 않는다', () => {
    draw()
    const paperRule = selectors(printCss()).at(-1)!
    expect([...document.querySelectorAll(paperRule)]).toEqual([paper()])
    document.body.classList.add('board-print')
    expect(document.querySelectorAll(paperRule)).toHaveLength(0)
    const hideRule = selectors(printCss())[0]!
    expect(document.querySelectorAll(hideRule)).toHaveLength(0)
  })
})
