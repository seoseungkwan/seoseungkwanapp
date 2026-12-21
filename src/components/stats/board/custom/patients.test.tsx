// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { BoardCtx, TableModel } from '@/types/statsBoard'
import { CUSTOM } from './patients'

// 환자 탭 특수 부품(spec stats-board REQ-10012 · design.md §1 Viz 'custom'): 21 연령·보험·동네([전체 | 신환]) · 84 단골 등급(짝 막대).
// 숫자는 모두 지어낸 값이다

afterEach(cleanup)

const CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const FALLBACK: TableModel = { head: ['묶음', '값', '사람', '몫'], rows: [['연령대', '30대', 7, '58.3%']], lefts: [0, 1] }

const C21 = {
  all: { people: 12, age: [['30대', 7], ['40대', 5]], insurance: [['건강보험', 10], ['자동차보험', 2]], town: [['중앙동', 6], ['그 밖 2곳', 6]] },
  new: { people: 3, age: [['30대', 3]], insurance: [['건강보험', 3]], town: [['그 밖 1곳', 3]] },
}

const C84 = {
  rows: [
    { label: '1회', people: 4, peopleShare: 40, amountShare: 10.5 },
    { label: '2–5회', people: 3, peopleShare: 30, amountShare: 20 },
    { label: '6–20회', people: 2, peopleShare: 20, amountShare: 30 },
    { label: '21회 넘게', people: 1, peopleShare: 10, amountShare: 39.5 },
  ],
}

function draw(key: string, data: unknown, fallback: TableModel = FALLBACK) {
  const Part = CUSTOM[key]
  if (Part === undefined) throw new Error(`부품 없음: ${key}`)
  return render(<Part data={data} fallback={fallback} ctx={CTX} mode="stats" readOnly={false} />)
}

describe('AC-10012.1 21 연령·보험·동네 부품', () => {
  it('AC-10012.1: 연령대 · 보험 · 동네 세 목록을 몫(소수 첫째 버림)과 함께, [전체]가 먼저 골라져 있다', () => {
    const { container } = draw('c21', C21)
    for (const name of ['연령대', '보험', '동네']) expect(screen.getByRole('heading', { name })).toBeTruthy()
    expect(screen.getByRole('button', { name: '전체' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '신환' }).getAttribute('aria-pressed')).toBe('false')
    const age = screen.getByRole('list', { name: '연령대' })
    expect(within(age).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['30대58.3%', '40대41.6%'])
    expect(screen.getByText('환자 12명')).toBeTruthy()
    expect(container.textContent).not.toMatch(/NaN|undefined|Infinity/)
  })

  it('AC-10012.1: [신환]을 누르면 신환 목록으로 바뀐다', () => {
    draw('c21', C21)
    fireEvent.click(screen.getByRole('button', { name: '신환' }))
    expect(screen.getByRole('button', { name: '신환' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('신환 3명')).toBeTruthy()
    const town = screen.getByRole('list', { name: '동네' })
    expect(within(town).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['그 밖 1곳100.0%'])
  })

  it('AC-10012.1: 몫 글은 늘 소수 첫째 자리다(동네 "25%"와 연령대 "14.5%"가 섞이지 않게 — "25.0%")', () => {
    const { container } = draw('c21', C21)
    const shares = [...container.querySelectorAll('li')].map((li) => li.textContent ?? '').map((text) => /[\d.,]+%$/.exec(text)?.[0])
    expect(shares.length).toBeGreaterThan(0)
    for (const share of shares) expect(share).toMatch(/^\d+\.\d%$/)
  })

  it('AC-10004.7: 사람이 0명인 목록도 NaN 없이 빈 줄 안내다', () => {
    const { container } = draw('c21', { all: { people: 0, age: [], insurance: [], town: [] }, new: { people: 0, age: [], insurance: [], town: [] } })
    expect(container.textContent).not.toMatch(/NaN|undefined|Infinity/)
    expect(screen.getAllByText('없어요')).toHaveLength(3)
  })
})

describe('AC-10012.5 84 단골 등급 부품', () => {
  it('AC-10012.5 · AC-10034.2: 등급마다 사람 수 비율 · 매출 비율 짝 막대(범례 글)', () => {
    const { container } = draw('c84', C84)
    const rows = screen.getAllByRole('listitem')
    expect(rows.map((li) => li.getAttribute('aria-label'))).toEqual([
      '1회: 사람 40.0% · 매출 10.5%',
      '2–5회: 사람 30.0% · 매출 20.0%',
      '6–20회: 사람 20.0% · 매출 30.0%',
      '21회 넘게: 사람 10.0% · 매출 39.5%',
    ])
    expect(screen.getByText('사람 수 비율')).toBeTruthy()
    expect(screen.getByText('매출 비율')).toBeTruthy()
    expect(container.textContent).not.toMatch(/NaN|undefined|Infinity/)
  })

  it('AC-10034.6: 84 부품 글에 몫이 없다', () => {
    const { container } = draw('c84', C84)
    expect(container.textContent).not.toMatch(/몫|%p/)
  })

  it('AC-10012.5: 매출을 모르면 매출 몫은 – 이다', () => {
    draw('c84', { rows: C84.rows.map((row) => ({ ...row, amountShare: null })) })
    expect(screen.getAllByRole('listitem')[0]?.getAttribute('aria-label')).toBe('1회: 사람 40.0% · 매출 –')
  })
})

describe('AC-10004.7 모양이 다른 자료면 받은 표로', () => {
  it('AC-10004.7: 21 · 84 · 23 · 6 부품은 data 모양이 다르면 fallback 표를 그린다', () => {
    for (const key of ['c21', 'c84', 'c23:rsv', 'c6:care']) {
      const { container, unmount } = draw(key, { wrong: true })
      expect(screen.getByRole('table')).toBeTruthy()
      expect(screen.getByText('58.3%')).toBeTruthy()
      expect(container.textContent).not.toMatch(/NaN|undefined|Infinity/)
      unmount()
    }
  })
})

// ── stats-restore TASK-3: 23 신환 · 90일초진 예약률 · 6 받은 치료별 · 21 동네 구·시 / 동(숫자는 모두 지어낸 값이다) ──

const SUB = '예약률 ○ 종류 예약'
const C23 = {
  rows: [
    { label: '신환', sub: SUB, mid: '136/214명', value: '63.5%' },
    { label: '90일초진', sub: SUB, mid: '33/61명', value: '54.0%' },
  ],
  note: '수납일지 마감한 날만 · 마감 안 한 날 2일은 빼고 셈',
}

describe('AC-17706.1 · AC-17706.2 23 예약률 부품(c23:rsv)', () => {
  it('AC-17706.1: 두 줄 `신환 · 예약률 ○ 종류 예약` `136/214명` `63.5%` · `90일초진 …` `33/61명` `54.0%`와 아래 글', () => {
    const { container } = draw('c23:rsv', C23)
    const rows = screen.getAllByRole('listitem')
    expect(rows.map((li) => li.textContent)).toEqual(['신환 · 예약률 ○ 종류 예약136/214명63.5%', '90일초진 · 예약률 ○ 종류 예약33/61명54.0%'])
    expect(within(rows[0]!).getByText('136/214명')).toBeTruthy()
    expect(within(rows[0]!).getByText('63.5%')).toBeTruthy()
    expect(screen.getByText('수납일지 마감한 날만 · 마감 안 한 날 2일은 빼고 셈')).toBeTruthy()
    expect(container.textContent).not.toMatch(/NaN|undefined|Infinity/)
  })

  it('AC-17706.2: 90일초진 0명 줄은 0/0명 · –', () => {
    draw('c23:rsv', { ...C23, rows: [C23.rows[0], { label: '90일초진', sub: SUB, mid: '0/0명', value: '–' }] })
    expect(screen.getAllByRole('listitem')[1]?.textContent).toBe('90일초진 · 예약률 ○ 종류 예약0/0명–')
  })
})

const C6 = {
  rows: [
    { label: '진료만', value: 32_000, text: '3만 2,000원 · 72명', rest: false },
    { label: '진료 + 물리치료', value: 68_400, text: '6만 8,400원 · 53명', rest: false },
    { label: '도수치료 + 주사', value: 214_000, text: '21만 4,000원 · 12명', rest: false },
    { label: '그 밖', value: 156_000, text: '15만 6,000원 · 36명', rest: true },
  ],
}

describe('AC-17709.1 6 받은 치료별 부품(c6:care)', () => {
  it('AC-17709.1: 줄마다 이름 · 막대 · `{금액} · {n}명`, 막대 폭은 가장 큰 평균에 견주고 그 밖 줄은 회색 막대', () => {
    const { container } = draw('c6:care', C6)
    const rows = screen.getAllByRole('listitem')
    expect(rows.map((li) => li.textContent)).toEqual(['진료만3만 2,000원 · 72명', '진료 + 물리치료6만 8,400원 · 53명', '도수치료 + 주사21만 4,000원 · 12명', '그 밖15만 6,000원 · 36명'])
    const bars = [...container.querySelectorAll<HTMLElement>('[data-bar]')]
    expect(bars.map((bar) => bar.style.width)).toEqual(['14.95%', '31.96%', '100%', '72.9%'])
    expect(bars.map((bar) => bar.getAttribute('data-rest'))).toEqual(['false', 'false', 'false', 'true'])
    expect(bars[3]?.className).toContain('bg-line-strong')
    expect(bars[0]?.className).not.toContain('bg-line-strong')
    expect(container.textContent).not.toMatch(/NaN|undefined|Infinity/)
  })
})

const place = (label: string, people: number, visits: number, previous: number | null, kind = 'row') => ({ label, people, visits, share: 0, kind, previous })
const TOWNS = {
  all: {
    city: [place('가람구', 612, 1420, 600), place('새솔시', 400, 900, 400), place('그 밖 3곳', 9, 12, null, 'rest')],
    town: [place('가람동', 214, 498, 191), place('한빛동', 131, 297, 143), place('그 밖 14곳', 31, 70, null, 'rest'), place('주소 없음', 6, 9, null, 'none')],
  },
  new: { city: [place('가람구', 2, 2, 0)], town: [place('새솔동', 3, 3, 0)] },
}
const C21T = { ...C21, all: { ...C21.all, people: 1284 }, towns: TOWNS, note: '증감은 10월(10월 1일 – 10월 31일)의 명 수와 견줬어요.' }

describe('AC-17710.1 ~ AC-17710.3 21 동네 [구·시] · [동]', () => {
  it('AC-17710.1: 동네 머리 옆 [구·시] · [동](처음 [구·시]), 줄은 이름 | 막대 | {n}명 | {v}건 · {p}% | 증감(mixDelta)', () => {
    const { container } = draw('c21', C21T)
    expect(screen.getByRole('heading', { name: '동네' })).toBeTruthy()
    const unit = screen.getByRole('group', { name: '동네 단위' })
    expect(within(unit).getByRole('button', { name: '구·시' }).getAttribute('aria-pressed')).toBe('true')
    expect(within(unit).getByRole('button', { name: '동' }).getAttribute('aria-pressed')).toBe('false')
    const city = within(screen.getByRole('list', { name: '동네' })).getAllByRole('listitem')
    expect(city.map((li) => li.querySelector('[data-name]')?.textContent)).toEqual(['가람구', '새솔시', '그 밖 3곳'])
    expect(within(city[0]!).getByText('612명')).toBeTruthy()
    expect(within(city[0]!).getByText('1,420건 · 47.6%')).toBeTruthy()
    expect(city[0]?.querySelector('[data-delta]')?.textContent).toBe('▲2% 늘어남')
    expect(city[1]?.querySelector('[data-delta]')?.textContent).toBe('0% 변화 없음')
    expect(container.textContent).not.toMatch(/NaN|undefined|Infinity/)
  })

  it('AC-17710.1: [동]을 누르면 동 줄 — 그 밖 N곳 · 주소 없음 줄은 회색 막대 · 증감 칸 비움, 그 밖 줄도 {v}건 · {p}%', () => {
    draw('c21', C21T)
    fireEvent.click(screen.getByRole('button', { name: '동' }))
    expect(screen.getByRole('button', { name: '동' }).getAttribute('aria-pressed')).toBe('true')
    const town = within(screen.getByRole('list', { name: '동네' })).getAllByRole('listitem')
    expect(town.map((li) => li.querySelector('[data-name]')?.textContent)).toEqual(['가람동', '한빛동', '그 밖 14곳', '주소 없음'])
    expect(within(town[0]!).getByText('214명')).toBeTruthy()
    expect(within(town[0]!).getByText('498건 · 16.6%')).toBeTruthy()
    expect(town[0]?.querySelector('[data-delta]')?.textContent).toBe('▲12% 늘어남')
    expect(town[1]?.querySelector('[data-delta]')?.textContent).toBe('▼8% 줄어듦')
    expect(within(town[2]!).getByText('31명')).toBeTruthy()
    expect(within(town[2]!).getByText('70건 · 2.4%')).toBeTruthy()
    expect(town[2]?.querySelector('[data-delta]')).toBeNull()
    expect(town[2]?.querySelector('[data-bar]')?.className).toContain('bg-line-strong')
    expect(town[0]?.querySelector('[data-bar]')?.className).not.toContain('bg-line-strong')
    expect((town[0]?.querySelector('[data-bar]') as HTMLElement | null)?.style.width).toBe('100%')
  })

  it('AC-17710.1: [신환]을 누르면 동네 목록도 신환 무리(새로 생긴 줄은 새로)', () => {
    draw('c21', C21T)
    fireEvent.click(screen.getByRole('button', { name: '신환' }))
    const city = within(screen.getByRole('list', { name: '동네' })).getAllByRole('listitem')
    expect(city.map((li) => li.querySelector('[data-name]')?.textContent)).toEqual(['가람구'])
    expect(city[0]?.querySelector('[data-delta]')?.textContent).toBe('새로 지난 기간에 없던 줄')
    fireEvent.click(screen.getByRole('button', { name: '동' }))
    expect(within(screen.getByRole('list', { name: '동네' })).getAllByRole('listitem').map((li) => li.querySelector('[data-name]')?.textContent)).toEqual(['새솔동'])
  })

  it('AC-17710.2: 견줌 글이 있으면 동네 목록 아래에 보이고, 없으면 증감 칸 · 그 글이 없다', () => {
    const { unmount } = draw('c21', C21T)
    expect(screen.getByText('증감은 10월(10월 1일 – 10월 31일)의 명 수와 견줬어요.')).toBeTruthy()
    unmount()
    const { container } = draw('c21', { ...C21T, note: null })
    expect(container.querySelectorAll('[data-delta]')).toHaveLength(0)
    expect(screen.queryByText(/증감은/)).toBeNull()
    expect(within(screen.getByRole('list', { name: '동네' })).getAllByRole('listitem')).toHaveLength(3)
  })

  it('AC-17710.1: 연령대 · 보험 목록은 지금 그대로', () => {
    draw('c21', C21T)
    const age = screen.getByRole('list', { name: '연령대' })
    expect(within(age).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['30대0.5%', '40대0.3%'])
  })

  it('AC-17710.3: 동네 줄이 없는 자료(Worker 합계)면 [구·시] · [동]이 없고 지금 목록 모양이다', () => {
    draw('c21', C21)
    expect(screen.queryByRole('group', { name: '동네 단위' })).toBeNull()
    const town = screen.getByRole('list', { name: '동네' })
    expect(within(town).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['중앙동50.0%', '그 밖 2곳50.0%'])
  })
})
