import { describe, expect, it } from 'vitest'
import type { ReportBody, ReportItem } from '@/types/consulting'
import { PAPER, reportPages, TooTall, type Mark } from './reportPages'

// 보고서 쪽 짜기(spec consult-report-all REQ-21603). 숫자와 이름은 지어낸 것이다

/** 한글 한 글자 = 글자 크기, 나머지는 그 반 */
const measure = (text: string, size: number) => [...text].reduce((sum, c) => sum + (/[가-힣]/.test(c) ? size : size / 2), 0)
const man = (n: number) => `${n}`
const item = (id: string, over: Partial<ReportItem> = {}): ReportItem => ({ id, text: `${id} 글이에요`, refs: [], ...over })
const body = (over: Partial<ReportBody> = {}): ReportBody => ({
  v: 1, title: '가나정형외과 2026년 11월 경영 보고서', clinicName: '가나정형외과', month: '2026-11', audience: 'internal', madeOn: '2026-12-26', ai: false,
  sections: [
    { id: 'summary', kind: 'summary', title: '핵심 요약', items: [item('요약', { sub: '덧붙임이에요', refs: ['E1', 'E2'] })] },
    { id: 'kpi', kind: 'kpi', title: '11월 숫자', items: ['매출', '내원', '신환', '재진'].map((id) => item(id, { refs: ['E1'] })) },
  ],
  evidence: [{ id: 'E1', label: '11월 매출', value: '1억 2,000만 원', basis: 'actual' }, { id: 'E2', label: '예상', value: '3명', basis: 'estimate', note: '어림이에요' }],
  trend: [{ month: '2026-10', revenue: 100_000_000, visits: 10 }, { month: '2026-11', revenue: 120_000_000, visits: 12 }],
  ...over,
})
const texts = (marks: readonly Mark[]) => marks.flatMap((m) => (m.kind === 'text' ? [m] : []))
const inside = PAPER.height - PAPER.bottom

describe('보고서 쪽 짜기', () => {
  it('AC-21603.2: 표지 뒤에서 쪽이 넘어가고 쪽마다 몇 쪽인지 있다', () => {
    const pages = reportPages(body(), measure, man)
    expect(pages.length).toBe(2)
    expect(texts(pages[0]!).map((t) => t.text)).toContain('가나정형외과 2026년 11월 경영 보고서')
    expect(texts(pages[0]!).map((t) => t.text)).not.toContain('핵심 요약')
    expect(texts(pages[1]!).map((t) => t.text)).toContain('핵심 요약')
    pages.forEach((page, i) => expect(texts(page).map((t) => t.text)).toContain(`${i + 1} / 2`))
  })
  it('AC-21603.2: 한 줄 묶음은 쪽 사이에서 잘리지 않고 제목이 쪽 끝에 혼자 남지 않는다', () => {
    const long = Array.from({ length: 60 }, (_, i) => item(`줄${i}`, { text: `줄${i} ${'가나다라 '.repeat(30)}끝${i}`, sub: `덧${i}`, refs: ['E1'] }))
    const sections = Array.from({ length: 6 }, (_, s) => ({ id: `s${s}`, kind: 'problems' as const, title: `제목${s}`, items: long.slice(s * 10, s * 10 + 10) }))
    const pages = reportPages(body({ sections }), measure, man)
    expect(pages.length).toBeGreaterThan(5)
    for (let i = 0; i < 60; i++) {
      const at = pages.findIndex((p) => texts(p).some((t) => t.text.startsWith(`줄${i} `)))
      expect(texts(pages[at]!).some((t) => t.text.endsWith(`끝${i}`)), `줄${i}`).toBe(true)
      expect(texts(pages[at]!).some((t) => t.text === `덧${i}`), `덧${i}`).toBe(true)
    }
    for (let s = 0; s < 6; s++) {
      const at = pages.findIndex((p) => texts(p).some((t) => t.text === `제목${s}`))
      expect(texts(pages[at]!).some((t) => t.text.startsWith(`줄${s * 10} `)), `제목${s}`).toBe(true)
    }
  })
  it('AC-21603.2: 글과 네모가 종이 안에만 있다(빈칸 없는 긴 낱말도 나눈다)', () => {
    const pages = reportPages(body({ clinicName: '아주긴이름'.repeat(20), sections: [{ id: 'a', kind: 'kpi', title: '숫자'.repeat(60), items: [item('x', { text: '긴'.repeat(300) }), item('y', { text: 'A'.repeat(500), sub: '나'.repeat(200) })] }] }), measure, man)
    for (const page of pages)
      for (const mark of page) {
        const right = mark.kind === 'text' ? (mark.align === 'center' ? mark.x + measure(mark.text, mark.size) / 2 : mark.align === 'right' ? mark.x : mark.x + measure(mark.text, mark.size)) : mark.x + mark.w
        expect(right).toBeLessThanOrEqual(PAPER.width - PAPER.side + 0.5)
        expect(mark.x).toBeGreaterThanOrEqual(PAPER.side - 0.5)
        if (!(mark.kind === 'text' && mark.tone === 'muted' && / \/ /.test(mark.text))) expect(mark.y).toBeLessThanOrEqual(inside)
      }
    expect(pages.flatMap((p) => texts(p)).filter((t) => /^긴+$/.test(t.text)).reduce((n, t) => n + t.text.length, 0)).toBe(300)
  })
  it('AC-21602.4, AC-21603.2: 한 묶음이 종이 한 쪽보다 길면 잘린 종이를 만들지 않고 TooTall로 알린다', () => {
    const huge = '가나다라마바사 '.repeat(700)
    expect(() => reportPages(body({ sections: [{ id: 'a', kind: 'problems', title: '문제', items: [item('x', { text: huge })] }] }), measure, man)).toThrow(TooTall)
    expect(() => reportPages(body({ evidence: [{ id: 'E1', label: '하나', value: '1명', basis: 'actual' }, { id: 'E2', label: huge, value: '1명', basis: 'actual' }] }), measure, man)).toThrow(TooTall)
  })
  it('AC-21603.2: 근거 표가 다음 쪽으로 넘어가면 표 머리가 다시 나오고 줄이 잘리지 않는다', () => {
    const evidence = Array.from({ length: 90 }, (_, i) => ({ id: `E${i + 1}`, label: `근거줄${i + 1}`, value: `${i + 1}명`, basis: 'actual' as const, note: `곁글${i + 1}` }))
    const pages = reportPages(body({ evidence }), measure, man)
    const withRows = pages.filter((p) => texts(p).some((t) => t.text.startsWith('근거줄')))
    expect(withRows.length).toBeGreaterThan(1)
    for (const page of withRows) expect(texts(page).map((t) => t.text)).toEqual(expect.arrayContaining(['번호', '무엇', '숫자', '꼬리표']))
    for (let i = 1; i <= 90; i++) {
      const page = pages.find((p) => texts(p).some((t) => t.text === `근거줄${i}`))!
      expect(texts(page).some((t) => t.text === `곁글${i}`)).toBe(true)
    }
  })
  it('AC-21603.2: 그래프는 아는 달이 둘보다 적으면 없고, 모르는 달은 이름표만 있다', () => {
    const words = (over: Partial<ReportBody>) => reportPages(body(over), measure, man).flatMap((p) => texts(p).map((t) => t.text))
    expect(words({})).toEqual(expect.arrayContaining(['열두 달 매출(만 원)', '10월', '11월', '10000', '12000']))
    expect(words({ trend: [{ month: '2026-10', revenue: null, visits: null }, { month: '2026-11', revenue: 5, visits: 1 }] })).not.toContain('열두 달 매출(만 원)')
    const some = words({ trend: [{ month: '2026-09', revenue: null, visits: null }, { month: '2026-10', revenue: 20_000, visits: 1 }, { month: '2026-11', revenue: 30_000, visits: 1 }] })
    expect(some).toEqual(expect.arrayContaining(['9월', '2', '3']))
  })
})
