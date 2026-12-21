// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { GroupChart } from '@/types/statsBoard'
import { GroupTrend } from './GroupTrend'

// 42 묶음 그래프(stats-restore AC-17705.2 · AC-17705.3, 시안 docs/mockups/stats-restore #f5): 제목 · [건수]/[총환자 대비 %] · 요약 줄 · 범례 · 막대 + 비교 막대 + 추세선 ·
// 추세 글 · 아래 글 · [숫자로 보기] 표. 숫자는 모두 지어낸 값이다 — 한 달 2026년 11월 · 주별(월요일 시작, 첫 칸 11/1은 일요일 하루 · 끝 칸 11/30은 월요일 하루)

afterEach(cleanup)

type Cell = GroupChart['cells'][number]
const cell = (label: string, long: string, newCount: number, returning: number, patients: number, before: number | null, partial = false): Cell => ({ label, long, newCount, returning, patients, before, partial })

// 건수 0 · 70 · 72 · 76 · 77 · 17 = 312건(신환 41 · 재진 271), 총환자 2,256명, 진료한 날 25일. 추세선은 일부가 아니고 총환자 > 0인 가운데 넷 칸(기울기 2.5)
const WEEKS: GroupChart = {
  grain: 'week',
  cells: [
    cell('11/1', '11월 1일', 0, 0, 0, 30, true),
    cell('11/2', '11월 2일 – 11월 8일', 9, 61, 500, 66),
    cell('11/9', '11월 9일 – 11월 15일', 10, 62, 520, 70),
    cell('11/16', '11월 16일 – 11월 22일', 11, 65, 540, 71),
    cell('11/23', '11월 23일 – 11월 29일', 9, 68, 560, 68),
    cell('11/30', '11월 30일', 2, 15, 136, null, true),
  ],
  openDays: 25,
  name: '2026년 11월',
  prevName: '10월',
}

const draw = (chart: GroupChart = WEEKS, name = '도수치료') => render(<GroupTrend chart={chart} name={name} />)

describe('AC-17705.2 도수치료 · 한 달 2026년 11월 · 주별', () => {
  it('AC-17705.2: 제목 · 모양 단추 · 요약 줄 세 칸', () => {
    draw()
    expect(screen.getByText('도수치료 · 주별 건수')).toBeTruthy()
    const group = screen.getByRole('group', { name: '그래프 모양' })
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['건수', '총환자 대비 %'])
    expect(within(group).getByRole('button', { name: '건수' }).getAttribute('aria-pressed')).toBe('true')
    const sum = screen.getByTestId('group-trend-sum')
    expect([...sum.children].map((span) => span.textContent)).toEqual(['2026년 11월 합계 312건', '총환자 2,256명 중 13.8%', '하루 평균 12.4건 (진료한 날 25일)'])
  })

  it('AC-17705.2: 범례 신환 · 재진 · 비교 기간 · 일부 기간 · 추세선, 추세 글 · 아래 글', () => {
    const { container } = draw()
    const legend = container.querySelector('ul')!
    expect([...legend.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['신환', '재진', '비교 기간', '일부 기간', '추세선'])
    expect(screen.getByText('추세선으로 보면 한 주에 약 2.5건씩 늘어나는 흐름이에요.')).toBeTruthy()
    expect(screen.getByText('추세선은 쉬는 날(총환자 0명)과 빗금 칸을 빼고 그었어요. 회색 막대는 10월 같은 차례 주예요.')).toBeTruthy()
  })

  it('AC-17705.2: 막대 그림의 화면 읽기 표에 칸마다 신환 · 재진 · 비교 기간 값이 있다', () => {
    const { container } = draw()
    const sr = container.querySelector('table')!
    expect(sr.textContent).toContain('비교 기간')
    expect([...sr.querySelectorAll('tbody tr')]).toHaveLength(6)
  })

  it('AC-17705.2: [총환자 대비 %]를 누르면 제목이 총환자 대비이고 범례는 꺾은선 · 추세선이다', () => {
    const { container } = draw()
    fireEvent.click(screen.getByRole('button', { name: '총환자 대비 %' }))
    expect(screen.getByText('도수치료 · 주별 총환자 대비')).toBeTruthy()
    expect(screen.getByRole('button', { name: '총환자 대비 %' }).getAttribute('aria-pressed')).toBe('true')
    expect([...container.querySelector('ul')!.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['총환자 대비 %', '추세선'])
    expect(screen.getByText('총환자 대비 = 그 주의 도수치료 건수 ÷ 그 주의 총환자예요. 추세선은 쉬는 날(총환자 0명)과 빗금 칸을 빼고 그었어요.')).toBeTruthy()
  })

  it('AC-17705.2: [숫자로 보기] → 숫자 표(주 · 건수 · 총환자 · 총환자 대비 · 신환 · 재진 · 10월), [접기]로 닫힌다', () => {
    draw()
    expect(screen.queryByRole('table', { name: '도수치료 주별 건수' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '숫자로 보기' }))
    const table = screen.getByRole('table', { name: '도수치료 주별 건수' })
    expect([...table.querySelectorAll('th')].map((th) => th.textContent)).toEqual(['주', '건수', '총환자', '총환자 대비', '신환', '재진', '10월'])
    const rows = [...table.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent))
    expect(rows[1]).toEqual(['11월 2일 – 11월 8일', '70건', '500명', '14.0%', '9', '61', '66건'])
    expect(rows[0]).toEqual(['11월 1일일부 기간', '0건', '0명', '–', '0', '0', '30건'])
    expect(rows[5]).toEqual(['11월 30일일부 기간', '17건', '136명', '12.5%', '2', '15', '–'])
    fireEvent.click(screen.getByRole('button', { name: '접기' }))
    expect(screen.queryByRole('table', { name: '도수치료 주별 건수' })).toBeNull()
  })
})

describe('AC-17705.3 칸 숫자 · 추세 규칙', () => {
  it('AC-17705.3: 추세선을 그을 칸(총환자 > 0 · 일부 아님)이 둘보다 적으면 선 · 범례 없이 모자란다는 글', () => {
    const { container } = draw({ ...WEEKS, cells: [WEEKS.cells[0]!, WEEKS.cells[1]!, WEEKS.cells[5]!] })
    expect(screen.getByText('추세선을 그을 칸이 모자라요.')).toBeTruthy()
    expect([...container.querySelector('ul')!.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['신환', '재진', '비교 기간', '일부 기간'])
  })

  it('AC-17705.3: 일부 칸이 없으면 범례에 일부 기간이 없다 · 일별이면 쉰 날 글을 덧붙인다', () => {
    const days: GroupChart = {
      grain: 'day',
      cells: [cell('11/2', '11월 2일 (월)', 1, 9, 40, 8), cell('11/3', '11월 3일 (화)', 2, 10, 42, 9), cell('11/4', '11월 4일 (수)', 1, 13, 41, null)],
      openDays: 3,
      name: '11월 2일 ~ 11월 4일',
      prevName: '지난주',
    }
    const { container } = draw(days, '물리치료')
    expect(screen.getByText('물리치료 · 일별 건수')).toBeTruthy()
    expect([...container.querySelector('ul')!.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['신환', '재진', '비교 기간', '추세선'])
    expect(screen.getByText('추세선은 쉬는 날(총환자 0명)과 빗금 칸을 빼고 그었어요. 회색 막대는 지난주 같은 차례 날이에요. 막대가 없는 날은 쉰 날이에요.')).toBeTruthy()
    expect([...screen.getByTestId('group-trend-sum').children].map((span) => span.textContent)).toEqual(['11월 2일 ~ 11월 4일 합계 36건', '총환자 123명 중 29.2%', '하루 평균 12.0건 (진료한 날 3일)'])
    fireEvent.click(screen.getByRole('button', { name: '숫자로 보기' }))
    expect([...screen.getByRole('table', { name: '물리치료 일별 건수' }).querySelectorAll('th')].map((th) => th.textContent)[0]).toBe('날짜')
  })

  it('AC-17705.3: 월별이면 달 칸 글 · 진료한 날이 없으면 하루 평균은 – · 총환자 0이면 총환자 대비는 – 다', () => {
    const months: GroupChart = {
      grain: 'month',
      cells: [cell('1월', '2026년 1월', 0, 0, 0, null), cell('2월', '2026년 2월', 0, 0, 0, null)],
      openDays: 0,
      name: '최근 12달',
      prevName: '작년 같은 때',
    }
    draw(months, '주사')
    expect(screen.getByText('주사 · 월별 건수')).toBeTruthy()
    expect(screen.getByText('추세선은 쉬는 날(총환자 0명)과 빗금 칸을 빼고 그었어요. 회색 막대는 작년 같은 때 같은 차례 달이에요.')).toBeTruthy()
    expect([...screen.getByTestId('group-trend-sum').children].map((span) => span.textContent)).toEqual(['최근 12달 합계 0건', '총환자 0명 중 –', '하루 평균 – (진료한 날 0일)'])
    fireEvent.click(screen.getByRole('button', { name: '숫자로 보기' }))
    const table = screen.getByRole('table', { name: '주사 월별 건수' })
    expect([...table.querySelectorAll('th')].map((th) => th.textContent)).toEqual(['달', '건수', '총환자', '총환자 대비', '신환', '재진', '작년 같은 때'])
    expect([...table.querySelectorAll('tbody tr')][0]!.textContent).toBe('2026년 1월0건0명–00–')
  })
})
