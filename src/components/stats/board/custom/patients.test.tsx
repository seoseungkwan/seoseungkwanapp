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
  it('AC-10004.7: 21 · 84 부품은 data 모양이 다르면 fallback 표를 그린다', () => {
    for (const key of ['c21', 'c84']) {
      const { container, unmount } = draw(key, { wrong: true })
      expect(screen.getByRole('table')).toBeTruthy()
      expect(screen.getByText('58.3%')).toBeTruthy()
      expect(container.textContent).not.toMatch(/NaN|undefined|Infinity/)
      unmount()
    }
  })
})
